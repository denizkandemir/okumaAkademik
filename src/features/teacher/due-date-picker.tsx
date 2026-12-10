import { StyleSheet, View } from 'react-native';

import { formatDayKeyLong } from './format';

import { AppText } from '@/design/components/app-text';
import { FilterChip } from '@/design/components/filter-chip';
import { IconButton } from '@/design/components/icon-button';
import { colors } from '@/design/tokens';
import { addDays, daysBetween } from '@/lib/turkey-day';

/** Başlangıçtan en fazla bu kadar gün sonrası seçilebilir. */
const MAX_DAYS = 90;

const SHORTCUTS = [
  { days: 3, label: '3 gün' },
  { days: 7, label: '1 hafta' },
  { days: 14, label: '2 hafta' },
];

type DueDatePickerProps = {
  /** Ödevin başlangıç günü; bitiş bundan önce olamaz. "YYYY-AA-GG". */
  start: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
};

/**
 * Bitiş günü: − / + ile gün gün, kısayollarla başlangıçtan 3 gün, 1 hafta ya da 2 hafta sonrası.
 * Tarih seçici paketi gerektirmez (Expo Go ve web aynı).
 */
export function DueDatePicker({ start, value, onChange, error }: DueDatePickerProps) {
  const offset = daysBetween(start, value);
  const set = (days: number) => onChange(addDays(start, Math.min(MAX_DAYS, Math.max(0, days))));
  const relative = offset === 0 ? 'başlangıç günü' : `başlangıçtan ${offset} gün sonra`;

  return (
    <View style={styles.container}>
      <AppText variant="bodyStrong" color={colors.formLabel}>
        Son gün
      </AppText>
      <View style={styles.stepper}>
        <IconButton
          accessibilityLabel="Son günü bir gün öne al"
          disabled={offset <= 0}
          accessibilityState={{ disabled: offset <= 0 }}
          style={offset <= 0 && styles.disabled}
          onPress={() => set(offset - 1)}>
          <AppText variant="heading">−</AppText>
        </IconButton>
        <View
          style={styles.value}
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Son gün ${formatDayKeyLong(value)}, ${relative}`}>
          <AppText variant="heading" align="center">
            {formatDayKeyLong(value)}
          </AppText>
          <AppText variant="secondary" color={colors.textMuted} align="center">
            {relative}
          </AppText>
        </View>
        <IconButton
          accessibilityLabel="Son günü bir gün ileri al"
          disabled={offset >= MAX_DAYS}
          accessibilityState={{ disabled: offset >= MAX_DAYS }}
          style={offset >= MAX_DAYS && styles.disabled}
          onPress={() => set(offset + 1)}>
          <AppText variant="heading">+</AppText>
        </IconButton>
      </View>
      <View style={styles.shortcuts}>
        {SHORTCUTS.map((shortcut) => (
          <FilterChip
            key={shortcut.days}
            label={shortcut.label}
            accessibilityLabel={`Son gün: başlangıçtan ${shortcut.label} sonra`}
            selected={offset === shortcut.days}
            onPress={() => set(shortcut.days)}
          />
        ))}
      </View>
      {error ? (
        <AppText variant="secondary" color={colors.danger}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 8,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  value: {
    flex: 1,
  },
  disabled: {
    opacity: 0.4,
  },
  shortcuts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
