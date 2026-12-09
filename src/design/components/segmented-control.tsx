import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors, radius, size } from '../tokens';
import { AppText } from './app-text';

export type SegmentedControlProps<T extends string> = {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Ekran okuyucunun grubu adlandırması (ör. "Sınıf bölümleri"). */
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * Bölüm seçici (ör. Özet / Öğrenciler / Ödevler, hafta / ay). Süzgeç hapının renkleriyle; seçili
 * bölüm adaçayı zeminlidir. Bölümler eşit genişlikte yan yana durur.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  style,
}: SegmentedControlProps<T>) {
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={[styles.row, style]}>
      {options.map((option) => {
        const selected = option.value === value;
        const palette = selected ? colors.filterChip.selected : colors.filterChip;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.segment,
              { backgroundColor: palette.background, borderColor: palette.border },
              pressed && styles.pressed,
            ]}>
            <AppText variant="bodyStrong" color={palette.text} align="center" numberOfLines={1}>
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  segment: {
    flex: 1,
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: radius.pill,
  },
  pressed: {
    opacity: 0.8,
  },
});
