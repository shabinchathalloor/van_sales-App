/** A selling price, with the list price struck through when a pricing rule lowered it. */

import React from 'react';
import { Text, View } from 'react-native';

import { money } from './format';
import { Mono } from './kit';
import { colors } from './theme';

export function Price({
  rate,
  listRate,
  size = 14,
  color,
}: {
  rate: number;
  /** The price before pricing rules; shown only when higher than `rate`. */
  listRate?: number | null;
  size?: number;
  color?: string;
}) {
  const discounted = !!listRate && listRate > rate + 0.004;
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Mono size={size} color={discounted ? colors.success : color}>
        {money(rate)}
      </Mono>
      {discounted && (
        <Text
          style={{
            fontSize: Math.max(10.5, size - 4),
            color: colors.faint,
            textDecorationLine: 'line-through',
            marginTop: 1,
          }}
        >
          {money(listRate)}
        </Text>
      )}
    </View>
  );
}
