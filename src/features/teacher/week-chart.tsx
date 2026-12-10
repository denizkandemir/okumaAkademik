import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { formatDayKey, formatPercent, formatWpm } from './format';
import type { StudentDetailResponse } from './types';

import { AppText } from '@/design/components/app-text';
import { colors, fonts } from '@/design/tokens';

const WIDTH = 340;
const HEIGHT = 200;
const PAD = { left: 34, right: 40, top: 16, bottom: 26 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;

type Week = StudentDetailResponse['weeks'][number];
type Baseline = StudentDetailResponse['baseline'];

/**
 * Öğrencinin son 8 haftası: anlama çubuk (sol eksen, %), hız nokta ve çizgi (sağ eksen, k/dk).
 * Hız anlamasız gösterilmez; ikisi aynı grafikte. Başlangıç (seviye belirleme) hızı kesikli çizgi.
 * Boş haftada çubuk ve nokta yok, çizgi o haftada kesilir. Ekran okuyucu her haftayı tek cümleyle okur.
 */
export function WeekChart({ weeks, baseline }: { weeks: Week[]; baseline: Baseline }) {
  const speeds = weeks.map((week) => week.medianWpm).filter((v): v is number => v !== null);
  const top = Math.max(...speeds, baseline?.wordsPerMinute ?? 0, 40) * 1.15;
  const slot = PLOT_W / weeks.length;
  const x = (index: number) => PAD.left + slot * index + slot / 2;
  const yPercent = (value: number) => PAD.top + (1 - value) * PLOT_H;
  const ySpeed = (value: number) => PAD.top + (1 - value / top) * PLOT_H;
  const barWidth = slot * 0.5;

  // Hız çizgisi boş haftalarda kesilir: ardışık dolu haftalar bir parça.
  const segments: string[][] = [];
  let open: string[] = [];
  weeks.forEach((week, index) => {
    if (week.medianWpm === null) {
      if (open.length > 1) segments.push(open);
      open = [];
      return;
    }
    open.push(`${x(index)},${ySpeed(week.medianWpm)}`);
  });
  if (open.length > 1) segments.push(open);

  const label = weeks
    .map((week) =>
      week.medianWpm === null && week.comprehension === null
        ? `${formatDayKey(week.start)} haftası: okuma yok`
        : `${formatDayKey(week.start)} haftası: anlama ${formatPercent(week.comprehension)}, hız ${formatWpm(week.medianWpm)}`,
    )
    .join('. ');
  const baselineLabel = baseline
    ? `. Başlangıç: ${formatWpm(baseline.wordsPerMinute)}, anlama ${formatPercent(baseline.comprehension)}`
    : '';

  return (
    <View style={styles.wrap}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`Son 8 hafta. ${label}${baselineLabel}`}>
        <Svg width="100%" height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
          {[0, 0.5, 1].map((tick) => (
            <Line
              key={`g-${tick}`}
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={yPercent(tick)}
              y2={yPercent(tick)}
              stroke={colors.chart.grid}
              strokeWidth={1}
            />
          ))}
          {[0.5, 1].map((tick) => (
            <SvgText
              key={`lp-${tick}`}
              x={PAD.left - 6}
              y={yPercent(tick) + 4}
              textAnchor="end"
              fontSize={12}
              fontFamily={fonts.sansBold}
              fill={colors.textMuted}>
              {`%${tick * 100}`}
            </SvgText>
          ))}
          {[0.5, 1].map((tick) => (
            <SvgText
              key={`ls-${tick}`}
              x={WIDTH - PAD.right + 6}
              y={yPercent(tick) + 4}
              textAnchor="start"
              fontSize={12}
              fontFamily={fonts.sansBold}
              fill={colors.textMuted}>
              {String(Math.round(top * tick))}
            </SvgText>
          ))}

          {weeks.map((week, index) =>
            week.comprehension === null ? null : (
              <Rect
                key={`b-${week.start}`}
                x={x(index) - barWidth / 2}
                y={yPercent(week.comprehension)}
                width={barWidth}
                height={Math.max(1, week.comprehension * PLOT_H)}
                rx={3}
                fill={colors.chart.comprehension}
              />
            ),
          )}

          {baseline ? (
            <>
              <Line
                x1={PAD.left}
                x2={WIDTH - PAD.right}
                y1={ySpeed(baseline.wordsPerMinute)}
                y2={ySpeed(baseline.wordsPerMinute)}
                stroke={colors.chart.baseline}
                strokeWidth={2}
                strokeDasharray="6 5"
              />
              <SvgText
                x={PAD.left + 4}
                y={ySpeed(baseline.wordsPerMinute) - 6}
                fontSize={12}
                fontFamily={fonts.sansExtraBold}
                fill={colors.chart.baseline}>
                başlangıç
              </SvgText>
            </>
          ) : null}

          {segments.map((points, index) => (
            <Polyline
              key={`s-${index}`}
              points={points.join(' ')}
              fill="none"
              stroke={colors.chart.speed}
              strokeWidth={2.5}
            />
          ))}
          {weeks.map((week, index) =>
            week.medianWpm === null ? null : (
              <Circle
                key={`p-${week.start}`}
                cx={x(index)}
                cy={ySpeed(week.medianWpm)}
                r={5}
                fill={colors.chart.speed}
                stroke={colors.white}
                strokeWidth={2}
              />
            ),
          )}

          {/* Yer dar: bu hafta dahil iki haftada bir "7 Ara". */}
          {weeks.map((week, index) =>
            (weeks.length - 1 - index) % 2 === 0 ? (
              <SvgText
                key={`x-${week.start}`}
                x={x(index)}
                y={HEIGHT - 8}
                textAnchor="middle"
                fontSize={12}
                fontFamily={fonts.sansBold}
                fill={colors.textMuted}>
                {formatDayKey(week.start)}
              </SvgText>
            ) : null,
          )}
        </Svg>
      </View>
      <AppText variant="secondary" color={colors.textMuted} align="center">
        çubuk: anlama (sol, %) · nokta: hız (sağ, k/dk) · tarih: haftanın pazartesisi
      </AppText>
      {baseline ? (
        <AppText variant="secondary" color={colors.textMuted} align="center">
          {`Başlangıç: ${formatWpm(baseline.wordsPerMinute)}, anlama ${formatPercent(baseline.comprehension)} (seviye belirleme)`}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
});
