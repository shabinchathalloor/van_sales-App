/**
 * Customer check-in and check-out, the Van Sales Checkin flow from the
 * Emeron `vansales` ERPNext app brought into the mobile app.
 *
 * The rules are the server's, and this screen only mirrors them:
 * - a Van Sales user must be checked in at a customer today before an
 *   invoice for that customer will save;
 * - only one visit can be open at a time, so an open check-in elsewhere has
 *   to be checked out first;
 * - users without the Van Sales role are not asked to check in at all.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError } from '../api/client';
import type { Api, OpenCheckin } from '../api/endpoints';
import { visitLocation } from '../state/posting';
import { timeOfDay } from './format';
import { Banner, Button, Card, Pill, Row } from './kit';
import { colors, radius, space } from './theme';

interface CheckinData {
  applicable: boolean;
  current: { name: string; checkin_time: string } | null;
  pending: OpenCheckin | null;
}

export interface Checkin {
  data: CheckinData | null;
  loading: boolean;
  error: string | null;
  offline: boolean;
  busy: 'in' | 'out' | null;
  notice: string | null;
  /**
   * True only when the server has said this user must check in here and
   * has not. A failed lookup never blocks: the invoice hook still enforces
   * the rule, and a rep in a dead zone should not be stopped by the phone.
   */
  blocksInvoice: boolean;
  reload: () => Promise<void>;
  /** Resolves true once the server has recorded it. */
  checkIn: (remarks: string) => Promise<boolean>;
  checkOut: (checkinName: string) => Promise<boolean>;
}

export function useCheckin(api: Api, customer: string): Checkin {
  const [data, setData] = useState<CheckinData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<'in' | 'out' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!customer) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [status, pending] = await Promise.all([
        api.checkinStatus(customer),
        api.checkinPending(customer),
      ]);
      if (!alive.current) return;
      setData({
        applicable: status.status !== 'not_applicable',
        current:
          status.status === 'checked_in'
            ? { name: status.name, checkin_time: status.checkin_time }
            : null,
        pending: pending.pending_checkout ?? null,
      });
      setOffline(false);
    } catch (e) {
      if (!alive.current) return;
      setData(null);
      setOffline(e instanceof ApiError && e.offline);
      setError(e instanceof Error ? e.message : 'Could not load the check-in status.');
    } finally {
      if (alive.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer]);

  useEffect(() => {
    reload();
  }, [reload]);

  async function act(
    kind: 'in' | 'out',
    run: (location: string | null) => Promise<unknown>,
  ): Promise<boolean> {
    setBusy(kind);
    setNotice(null);
    try {
      const location = await visitLocation();
      await run(location);
      if (!alive.current) return true;
      if (!location) {
        setNotice(
          `Checked ${kind} without a location: location is off or no GPS fix was available.`,
        );
      }
      await reload();
      return true;
    } catch (e) {
      Alert.alert(
        kind === 'in' ? 'Check-in failed' : 'Check-out failed',
        e instanceof Error ? e.message : 'Something went wrong.',
      );
      return false;
    } finally {
      if (alive.current) setBusy(null);
    }
  }

  return {
    data,
    loading,
    error,
    offline,
    busy,
    notice,
    blocksInvoice: !!data && data.applicable && !data.current,
    reload,
    checkIn: (remarks) =>
      act('in', (location) => api.checkIn({ customer, location, remarks: remarks.trim() })),
    checkOut: (checkinName) =>
      act('out', (location) => api.checkOut({ checkin_name: checkinName, location })),
  };
}

export function CheckinCard({
  checkin,
  customerName,
}: {
  checkin: Checkin;
  customerName: string;
}) {
  const [remarks, setRemarks] = useState('');
  const { data, loading, error, offline, busy, notice } = checkin;

  function confirmCheckOut(name: string, customerName: string) {
    Alert.alert('Check out?', `Close your visit at ${customerName}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Check out', onPress: () => checkin.checkOut(name) },
    ]);
  }

  if (loading && !data) {
    return (
      <Card style={s.card}>
        <Text style={s.muted}>Checking visit status…</Text>
      </Card>
    );
  }

  if (error) {
    return (
      <Banner
        tone="warning"
        title={offline ? 'Check-in status unavailable offline' : 'Check-in unavailable'}
        body={error}
      >
        <Button
          label="Retry"
          tone="ghost"
          compact
          onPress={checkin.reload}
          style={{ marginTop: space.sm }}
        />
      </Banner>
    );
  }

  if (!data || !data.applicable) return null;

  const noticeBanner = notice ? <Banner tone="info" title="No location recorded" body={notice} /> : null;

  if (data.current) {
    return (
      <>
        <Card style={s.card}>
          <Row style={s.head}>
            <Pill label="Checked in" tone="success" />
            <Text style={s.since}>since {timeOfDay(data.current.checkin_time)}</Text>
          </Row>
          <Button
            label={busy === 'out' ? 'Getting location…' : 'Check out'}
            tone="dark"
            compact
            loading={busy === 'out'}
            disabled={!!busy}
            onPress={() => confirmCheckOut(data.current!.name, customerName)}
            style={{ marginTop: space.md }}
          />
        </Card>
        {noticeBanner}
      </>
    );
  }

  if (data.pending) {
    const p = data.pending;
    return (
      <>
        <Banner
          tone="warning"
          title={`Still checked in at ${p.customer_name}`}
          body={`Checked in at ${timeOfDay(p.checkin_time)}. Check out there before checking in here.`}
        >
          <Button
            label={busy === 'out' ? 'Getting location…' : `Check out of ${p.customer_name}`}
            tone="ghost"
            compact
            loading={busy === 'out'}
            disabled={!!busy}
            onPress={() => confirmCheckOut(p.name, p.customer_name)}
            style={{ marginTop: space.sm }}
          />
        </Banner>
        {noticeBanner}
      </>
    );
  }

  return (
    <>
      <Card style={s.card}>
        <Row style={s.head}>
          <Pill label="Not checked in" tone="warning" />
        </Row>
        <Text style={[s.muted, { marginTop: space.sm }]}>
          Check in before raising an invoice for this customer. Your location is recorded with
          the visit.
        </Text>
        <TextInput
          value={remarks}
          onChangeText={setRemarks}
          placeholder="Remarks (optional)"
          placeholderTextColor={colors.placeholder}
          multiline
          style={s.input}
        />
        <Button
          label={busy === 'in' ? 'Getting location…' : 'Check in'}
          compact
          loading={busy === 'in'}
          disabled={!!busy}
          onPress={async () => {
            if (await checkin.checkIn(remarks)) setRemarks('');
          }}
          style={{ marginTop: space.md }}
        />
      </Card>
      {noticeBanner}
    </>
  );
}

const s = StyleSheet.create({
  card: { padding: space.md },
  head: { alignItems: 'center' },
  since: { fontSize: 13, color: colors.muted, fontWeight: '600' },
  muted: { fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  input: {
    marginTop: space.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: 13,
    paddingVertical: 10,
    minHeight: 48,
    fontSize: 15,
    color: colors.text,
    textAlignVertical: 'top',
  },
});
