import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { MyAssignment, MyAssignmentsResponse } from './types';

import { AppText } from '@/design/components/app-text';
import { Eyebrow } from '@/design/components/eyebrow';
import { BookIcon, CheckIcon } from '@/design/icons';
import { colors, radius, screenPadding, size } from '@/design/tokens';
import { Mascot } from '@/features/mascot/mascot';
import { useApiQuery } from '@/hooks/use-api-query';
import { getJSON, setJSON, StorageKeys } from '@/lib/storage';
import { daysBetween, turkeyDayKey } from '@/lib/turkey-day';

/** Bitiş kutlamasının ekranda kalma süresi. */
const CELEBRATION_MS = 6000;
/** Cihazda saklanan kutlanmış ödev kimliklerinin en fazla sayısı (eskiler atılır). */
const MAX_REMEMBERED = 100;

type AssignmentCardProps = {
  /** Harita kaydırılınca kart tek satırlık bir hapa küçülür (antrenman kartı gibi). */
  collapsed: boolean;
  onExpand: () => void;
};

/** "3 gün kaldı", "yarın son gün", "bugün son gün", "son gün geçti". */
function dueText(dueOn: string, today: string): string {
  const days = daysBetween(today, dueOn);
  if (days < 0) return 'son gün geçti';
  if (days === 0) return 'bugün son gün';
  if (days === 1) return 'yarın son gün';
  return `${days} gün kaldı`;
}

/**
 * "Öğretmeninden ödev" (Ö1): Yolculuk'ta antrenman kartının üstünde, bitmemiş ödevler varken.
 * Öğretmenin adı, notu, kalan gün ve her hikâye (bitenlerde tik); hikâyeye dokununca ders kartı
 * açılır (yolculukta açıksa normal akış, kilitliyse ödev modu). Biten ödev için Pırıl bir kez
 * sevinir (bu cihazda), sonra kart o ödevi göstermez. Yüklenemezse hiç görünmez.
 */
export function AssignmentCard({ collapsed, onExpand }: AssignmentCardProps) {
  const { data } = useApiQuery<MyAssignmentsResponse>('/me/assignments', { refetchOnFocus: true });
  /** Kart açılırken cihazdan okunan, daha önce kutlanmış ödevler; okunana kadar `null`. */
  const [celebrated, setCelebrated] = useState<string[] | null>(null);
  /** Bu oturumda kutlaması kapanan (dokunulan ya da süresi dolan) ödevler. */
  const [dismissed, setDismissed] = useState<string[]>([]);
  const today = turkeyDayKey(new Date());

  useEffect(() => {
    let active = true;
    getJSON<string[]>(StorageKeys.assignmentsCelebrated)
      .then((ids) => {
        if (active) setCelebrated(ids ?? []);
      })
      .catch(() => {
        if (active) setCelebrated([]);
      });
    return () => {
      active = false;
    };
  }, []);

  // Kutlanacaklar: yeni biten ve bu oturumda kapanmamış ödevler.
  const celebrating = useMemo(() => {
    if (!data || celebrated === null) return [];
    return data.assignments
      .filter(
        (assignment) =>
          assignment.status === 'DONE' &&
          !celebrated.includes(assignment.id) &&
          !dismissed.includes(assignment.id),
      )
      .map((assignment) => assignment.id);
  }, [data, celebrated, dismissed]);

  // Gösterilen kutlama hemen kaydedilir: kart yeniden açılınca o ödev görünmez.
  useEffect(() => {
    if (celebrating.length === 0 || celebrated === null) return;
    const remembered = [...new Set([...celebrated, ...dismissed, ...celebrating])].slice(
      -MAX_REMEMBERED,
    );
    setJSON(StorageKeys.assignmentsCelebrated, remembered).catch(() => {
      // Cihazda saklanamazsa kutlama bir dahaki açılışta yeniden görünebilir.
    });
    const timer = setTimeout(
      () => setDismissed((previous) => [...previous, ...celebrating]),
      CELEBRATION_MS,
    );
    return () => clearTimeout(timer);
  }, [celebrating, celebrated, dismissed]);

  const pending = useMemo(
    () => (data?.assignments ?? []).filter((assignment) => assignment.status !== 'DONE'),
    [data],
  );

  if (!data || celebrated === null) return null;

  if (celebrating.length > 0) {
    const text =
      celebrating.length > 1 ? 'Ödevlerini bitirdin! Harikasın.' : 'Ödevini bitirdin! Harikasın.';
    return (
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${text} Kapat`}
          accessibilityLiveRegion="polite"
          onPress={() => setDismissed((previous) => [...previous, ...celebrating])}
          style={[styles.card, styles.doneRow]}>
          <Mascot pose="happy" size={56} decorative />
          <View style={styles.grow}>
            <Eyebrow>ÖĞRETMENİNDEN ÖDEV</Eyebrow>
            <AppText variant="heading">{text}</AppText>
          </View>
        </Pressable>
      </View>
    );
  }

  if (pending.length === 0) return null;

  const lessons = pending.flatMap((assignment) => assignment.lessons);
  const doneCount = lessons.filter((lesson) => lesson.status === 'DONE').length;

  if (collapsed) {
    const label = `Öğretmeninden ödev: ${lessons.length} hikâyeden ${doneCount} tanesi bitti`;
    return (
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}. Kartı aç`}
          onPress={onExpand}
          hitSlop={6}
          style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
          <AppText variant="mapLabel" color={colors.accent}>
            {`Ödev · ${doneCount}/${lessons.length}`}
          </AppText>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.bar}>
      <View style={styles.card}>
        {pending.map((assignment, index) => (
          <AssignmentBlock
            key={assignment.id}
            assignment={assignment}
            today={today}
            separated={index > 0}
          />
        ))}
      </View>
    </View>
  );
}

function AssignmentBlock({
  assignment,
  today,
  separated,
}: {
  assignment: MyAssignment;
  today: string;
  separated: boolean;
}) {
  const due = dueText(assignment.dueOn, today);
  return (
    <View style={[styles.block, separated && styles.separated]}>
      <Eyebrow>{`Öğretmeninden ödev · ${due}`}</Eyebrow>
      <AppText variant="bodyStrong">
        {assignment.title
          ? `${assignment.teacherName} · ${assignment.title}`
          : assignment.teacherName}
      </AppText>
      {assignment.note ? (
        <AppText variant="secondary" color={colors.textMuted}>
          {`“${assignment.note}”`}
        </AppText>
      ) : null}
      {assignment.lessons.map((lesson) => {
        const done = lesson.status === 'DONE';
        return (
          <Pressable
            key={lesson.id}
            accessibilityRole="button"
            accessibilityLabel={`${lesson.title}${done ? ', bitti' : ''}. Hikâyeyi aç`}
            onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: lesson.id } })}
            style={({ pressed }) => [styles.lesson, pressed && styles.pressed]}>
            <View style={styles.icon}>
              {done ? (
                <CheckIcon size={18} color={colors.node.done.lip} strokeWidth={3} />
              ) : (
                <BookIcon size={18} color={colors.accent} />
              )}
            </View>
            <AppText
              variant="bodyStrong"
              color={done ? colors.textMuted : colors.text}
              style={[styles.grow, done && styles.doneText]}>
              {lesson.title}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingHorizontal: screenPadding,
    paddingTop: 8,
    backgroundColor: colors.background,
  },
  card: {
    width: '100%',
    maxWidth: size.maxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.bubble.border,
    borderRadius: radius.card,
  },
  doneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  block: {
    gap: 2,
  },
  separated: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  grow: {
    flex: 1,
  },
  lesson: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: size.touch,
  },
  icon: {
    width: 22,
    alignItems: 'center',
  },
  doneText: {
    textDecorationLine: 'line-through',
  },
  chip: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: size.touch - 12,
    paddingHorizontal: 14,
    borderRadius: radius.full,
    backgroundColor: colors.bubble.background,
    borderWidth: 1,
    borderColor: colors.bubble.border,
  },
  pressed: {
    opacity: 0.8,
  },
});
