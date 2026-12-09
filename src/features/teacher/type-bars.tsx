import { StyleSheet, View } from 'react-native';

import { formatPercent } from './format';
import type { QuestionTypeResult } from './types';

import { AppText } from '@/design/components/app-text';
import { colors, radius } from '@/design/tokens';

/** Soru türlerine göre ilk denemede doğru oranı: Türkçe etiket, yatay çubuk ve sayılar. */
export function TypeBars({ types }: { types: QuestionTypeResult[] }) {
  if (types.length === 0) {
    return <AppText color={colors.textMuted}>Henüz cevaplanmış soru yok.</AppText>;
  }
  return (
    <View style={styles.list}>
      {types.map((item) => (
        <View
          key={item.type}
          style={styles.row}
          accessible
          accessibilityLabel={`${item.label}: ilk denemede ${formatPercent(item.rate)} doğru, ${item.firstTryCorrect} / ${item.answered}`}>
          <View style={styles.head}>
            <AppText variant="secondary" style={styles.label}>
              {item.label}
            </AppText>
            <AppText variant="secondary" color={colors.textMuted}>
              {`${formatPercent(item.rate)} · ${item.firstTryCorrect}/${item.answered}`}
            </AppText>
          </View>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.round((item.rate ?? 0) * 100)}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 10,
  },
  row: {
    gap: 4,
  },
  head: {
    flexDirection: 'row',
    gap: 8,
  },
  label: {
    flex: 1,
  },
  track: {
    height: 10,
    borderRadius: radius.full,
    backgroundColor: colors.chart.track,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.full,
    backgroundColor: colors.chart.comprehension,
  },
});
