import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatLastActivity, formatPercent, formatWpm, INACTIVE_DAYS, isInactive } from './format';
import type { StudentPeriodRow } from './types';
import { WarnTag } from './warn-tag';

import { AppText } from '@/design/components/app-text';
import { Card } from '@/design/components/card';
import { FilterChip } from '@/design/components/filter-chip';
import { IconButton } from '@/design/components/icon-button';
import { CloseIcon } from '@/design/icons';
import { colors } from '@/design/tokens';
import { Mascot } from '@/features/mascot/mascot';

type SortKey = 'name' | 'activity' | 'comprehension' | 'wpm';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Ad' },
  { key: 'activity', label: 'Son etkinlik' },
  { key: 'comprehension', label: 'Anlama' },
  { key: 'wpm', label: 'Hız' },
];

/**
 * Varsayılan yön: ad A-Z, son etkinlik en yeni önce; anlama ve hız en düşük önce (desteğe ihtiyacı
 * olan öğrenci üstte). Seçili sıralamaya yeniden dokunmak yönü çevirir.
 */
const DEFAULT_ASCENDING: Record<SortKey, boolean> = {
  name: true,
  activity: false,
  comprehension: true,
  wpm: true,
};

function sortValue(row: StudentPeriodRow, key: SortKey): number | null {
  if (key === 'activity') return row.lastActivityAt ? Date.parse(row.lastActivityAt) : null;
  if (key === 'comprehension') return row.comprehension;
  if (key === 'wpm') return row.medianWpm;
  return null;
}

/** Sıralanmış kopya; değeri olmayan öğrenci yön ne olursa olsun sonda, kendi içinde ad sırasıyla. */
function sortRows(rows: StudentPeriodRow[], key: SortKey, ascending: boolean) {
  const byName = (a: StudentPeriodRow, b: StudentPeriodRow) => a.name.localeCompare(b.name, 'tr');
  return [...rows].sort((a, b) => {
    if (key === 'name') return ascending ? byName(a, b) : byName(b, a);
    const left = sortValue(a, key);
    const right = sortValue(b, key);
    if (left == null || right == null) {
      if (left == null && right == null) return byName(a, b);
      return left == null ? 1 : -1;
    }
    return (ascending ? left - right : right - left) || byName(a, b);
  });
}

type StudentsTabProps = {
  students: StudentPeriodRow[];
  /** "bu hafta" ya da "bu ay": satırdaki hız ve anlamanın dönemi. */
  periodName: string;
  onOpenStudent: (userId: string) => void;
  onRemoveStudent: (student: { id: string; name: string }) => void;
};

/** Sınıfın Öğrenciler bölümü: sıralanabilir liste; 7 gündür girmeyen öğrenci soluk işaretlenir. */
export function StudentsTab({
  students,
  periodName,
  onOpenStudent,
  onRemoveStudent,
}: StudentsTabProps) {
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({
    key: 'name',
    ascending: true,
  });
  const rows = useMemo(
    () => sortRows(students, sort.key, sort.ascending),
    [students, sort.key, sort.ascending],
  );

  const choose = (key: SortKey) =>
    setSort((previous) =>
      previous.key === key
        ? { key, ascending: !previous.ascending }
        : { key, ascending: DEFAULT_ASCENDING[key] },
    );

  if (students.length === 0) {
    return (
      <Card style={[styles.card, styles.empty]}>
        <Mascot pose="wave" size={96} decorative />
        <AppText color={colors.textMuted} align="center">
          Henüz katılan öğrenci yok. Katılım kodunu öğrencilerinizle paylaşın; katılanlar burada
          görünür.
        </AppText>
      </Card>
    );
  }

  return (
    <Card style={styles.card}>
      <View style={styles.sorts} accessibilityLabel="Sıralama">
        {SORTS.map((option) => {
          const selected = sort.key === option.key;
          const arrow = selected ? (sort.ascending ? ' ↑' : ' ↓') : '';
          return (
            <FilterChip
              key={option.key}
              label={`${option.label}${arrow}`}
              accessibilityLabel={`${option.label} göre sırala${selected ? (sort.ascending ? ', artan' : ', azalan') : ''}`}
              selected={selected}
              onPress={() => choose(option.key)}
            />
          );
        })}
      </View>
      <AppText variant="secondary" color={colors.textMuted}>
        {`Hız ve anlama ${periodName} okumalarından.`}
      </AppText>

      {rows.map((student) => (
        <StudentRow
          key={student.id}
          student={student}
          onOpen={() => onOpenStudent(student.id)}
          onRemove={() => onRemoveStudent(student)}
        />
      ))}
    </Card>
  );
}

function StudentRow({
  student,
  onOpen,
  onRemove,
}: {
  student: StudentPeriodRow;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const inactive = isInactive(student.lastActivityAt);
  // Hız tek başına yazılmaz: anlama hemen yanında.
  const details = [
    formatLastActivity(student.lastActivityAt),
    `${formatWpm(student.medianWpm)} · anlama ${formatPercent(student.comprehension)}`,
    student.rushedCount > 0 ? `${student.rushedCount} aceleyle okuma` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${student.name}. ${details}${inactive ? `. ${INACTIVE_DAYS} gündür girmedi` : ''}. Ayrıntıyı aç`}
        onPress={onOpen}
        style={({ pressed }) => [styles.rowText, pressed && styles.pressed]}>
        <View style={styles.nameLine}>
          <AppText
            variant="bodyStrong"
            color={inactive ? colors.textMuted : colors.text}
            numberOfLines={1}
            style={styles.name}>
            {student.name}
          </AppText>
          {inactive ? <WarnTag text={`${INACTIVE_DAYS}+ gündür yok`} /> : null}
        </View>
        <AppText variant="secondary" color={colors.textMuted}>
          {details}
        </AppText>
      </Pressable>
      <IconButton
        accessibilityLabel={`${student.name} adlı öğrenciyi sınıftan çıkar`}
        onPress={onRemove}>
        <CloseIcon size={20} color={colors.textMuted} />
      </IconButton>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  sorts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  rowText: {
    flex: 1,
    gap: 2,
    paddingVertical: 4,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  name: {
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.7,
  },
});
