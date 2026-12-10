import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { CatalogResponse } from './types';

import { CITIES, type CityId } from '@/design/cities';
import { AppText } from '@/design/components/app-text';
import { TextField } from '@/design/components/text-field';
import { ToggleRow } from '@/design/components/toggle-row';
import { colors } from '@/design/tokens';

type CatalogLesson = CatalogResponse['lessons'][number];

type StoryPickerProps = {
  lessons: CatalogLesson[];
  /** Seçilen hikâyeler, seçilme sırasıyla (ödevdeki sıra). */
  selected: string[];
  max: number;
  onToggle: (lessonId: string) => void;
  error?: string;
};

/** NFD'de harften ayrılan birleşik işaretler (U+0300-U+036F: şapka, çengel, nokta…). */
const COMBINING_MARKS = new RegExp(
  `[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`,
  'g',
);

/** Büyük/küçük harf, şapka ve Türkçe harf farkını (ş/s, ı/i…) yok sayan arama anahtarı. */
function searchKey(value: string): string {
  return value
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/ı/g, 'i');
}

/**
 * Ödev için hikâye seçimi: katalog şehre göre gruplu (yolculuk sırasıyla), başlığa göre aranır.
 * En fazla `max` hikâye; dolunca seçilmemişler kapanır.
 */
export function StoryPicker({ lessons, selected, max, onToggle, error }: StoryPickerProps) {
  const [query, setQuery] = useState('');

  const groups = useMemo(() => {
    const needle = searchKey(query.trim());
    const result: { city: CityId; lessons: CatalogLesson[] }[] = [];
    for (const lesson of lessons) {
      if (needle && !searchKey(lesson.title).includes(needle)) continue;
      const last = result[result.length - 1];
      if (last?.city === lesson.city) last.lessons.push(lesson);
      else result.push({ city: lesson.city, lessons: [lesson] });
    }
    return result;
  }, [lessons, query]);

  const full = selected.length >= max;

  return (
    <View style={styles.container}>
      <TextField
        label="Hikâye ara"
        placeholder="Başlıktan arayın"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        returnKeyType="search"
      />
      <AppText
        variant="secondary"
        color={error ? colors.danger : colors.textMuted}
        accessibilityLiveRegion="polite">
        {error ??
          `${selected.length}/${max} hikâye seçildi.${full ? ' Başka hikâye eklemek için birini çıkarın.' : ''}`}
      </AppText>

      {groups.length === 0 ? (
        <AppText color={colors.textMuted}>Bu aramaya uyan hikâye yok.</AppText>
      ) : (
        groups.map((group) => (
          <View key={group.city} style={styles.group}>
            <AppText variant="heading" accessibilityRole="header">
              {CITIES[group.city].name}
            </AppText>
            {group.lessons.map((lesson) => {
              const order = selected.indexOf(lesson.id);
              const isSelected = order >= 0;
              return (
                <ToggleRow
                  key={lesson.id}
                  kind="checkbox"
                  label={`${lesson.position}. ${lesson.title}${isSelected ? ` (${order + 1}. sırada)` : ''}`}
                  value={isSelected}
                  disabled={!isSelected && full}
                  onValueChange={() => onToggle(lesson.id)}
                />
              );
            })}
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  group: {
    gap: 2,
  },
});
