import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { Eyebrow } from '@/design/components/eyebrow';
import { FeedbackPanel } from '@/design/components/feedback-panel';
import { FilterChip } from '@/design/components/filter-chip';
import { IconButton } from '@/design/components/icon-button';
import { SegmentedControl } from '@/design/components/segmented-control';
import { StateView } from '@/design/components/state-view';
import { TextField } from '@/design/components/text-field';
import { ToggleRow } from '@/design/components/toggle-row';
import { BackIcon } from '@/design/icons';
import { colors } from '@/design/tokens';
import { pickFieldErrors } from '@/features/auth/validation';
import { DueDatePicker } from '@/features/teacher/due-date-picker';
import { formatDayKeyLong } from '@/features/teacher/format';
import { StoryPicker } from '@/features/teacher/story-picker';
import { createAssignment } from '@/features/teacher/teacher-service';
import { TeacherScreen, useIsWide } from '@/features/teacher/teacher-screen';
import type { CatalogResponse, ClassDetailResponse } from '@/features/teacher/types';
import { useApiQuery } from '@/hooks/use-api-query';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import { addDays, daysBetween, turkeyDayKey } from '@/lib/turkey-day';

/** Sunucudaki `MAX_ASSIGNMENT_LESSONS` ve başlık / not sınırları. */
const MAX_LESSONS = 5;
const TITLE_MAX = 60;
const NOTE_MAX = 200;
/** Varsayılan süre: başlangıçtan 7 gün sonra. */
const DEFAULT_DAYS = 7;

const FIELDS = ['title', 'note', 'startsOn', 'dueOn', 'lessonIds', 'studentIds'] as const;
type FieldErrors = Partial<Record<(typeof FIELDS)[number], string>>;

type Audience = 'class' | 'students';
const AUDIENCES: readonly { value: Audience; label: string }[] = [
  { value: 'class', label: 'Bütün sınıf' },
  { value: 'students', label: 'Seçtiğim öğrenciler' },
];

/**
 * Öğretmen: yeni hikâye ödevi. 1-5 hikâye, bütün sınıf ya da seçilen öğrenciler, başlangıç (bugün
 * ya da yarın) ve son gün, isteğe bağlı başlık ve not. Kaydetmeden önce tek satırlık özet.
 */
export default function NewAssignmentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isWide = useIsWide();
  const classQuery = useApiQuery<ClassDetailResponse>(id ? `/teacher/classes/${id}` : null);
  const catalogQuery = useApiQuery<CatalogResponse>('/teacher/lessons');

  const today = useMemo(() => turkeyDayKey(new Date()), []);
  const [lessonIds, setLessonIds] = useState<string[]>([]);
  const [audience, setAudience] = useState<Audience>('class');
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [startsOn, setStartsOn] = useState(today);
  const [dueOn, setDueOn] = useState(addDays(today, DEFAULT_DAYS));
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else if (id)
      router.replace({ pathname: '/teacher/class/[id]', params: { id, tab: 'odevler' } });
    else router.replace('/teacher');
  };

  const item = classQuery.data?.class;
  const members = classQuery.data?.members ?? [];
  const lessons = catalogQuery.data?.lessons ?? [];
  const studentCount = audience === 'class' ? members.length : studentIds.length;

  const toggleLesson = (lessonId: string) => {
    setErrors((previous) => ({ ...previous, lessonIds: undefined }));
    setLessonIds((previous) =>
      previous.includes(lessonId)
        ? previous.filter((value) => value !== lessonId)
        : previous.length < MAX_LESSONS
          ? [...previous, lessonId]
          : previous,
    );
  };

  const toggleStudent = (userId: string) => {
    setErrors((previous) => ({ ...previous, studentIds: undefined }));
    setStudentIds((previous) =>
      previous.includes(userId)
        ? previous.filter((value) => value !== userId)
        : [...previous, userId],
    );
  };

  /** Başlangıç değişince süre (gün sayısı) korunur. */
  const changeStart = (value: string) => {
    setDueOn(addDays(value, daysBetween(startsOn, dueOn)));
    setStartsOn(value);
  };

  const validate = (): FieldErrors => {
    const found: FieldErrors = {};
    if (lessonIds.length === 0) found.lessonIds = 'En az bir hikâye seçin.';
    if (audience === 'students' && studentIds.length === 0) {
      found.studentIds = 'En az bir öğrenci seçin ya da ödevi bütün sınıfa verin.';
    }
    return found;
  };

  const save = async () => {
    if (!id || saving) return;
    const found = validate();
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      const created = await createAssignment(id, {
        title: title.trim() || undefined,
        note: note.trim() || undefined,
        startsOn,
        dueOn,
        lessonIds,
        studentIds: audience === 'students' ? studentIds : undefined,
      });
      router.replace({ pathname: '/teacher/assignment/[id]', params: { id: created.id } });
    } catch (saveError) {
      const fieldErrors = pickFieldErrors(
        saveError instanceof ApiError ? saveError.fieldErrors : undefined,
        FIELDS,
      );
      if (fieldErrors) setErrors(fieldErrors);
      else setFailure(getErrorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const loading = classQuery.isLoading || catalogQuery.isLoading;
  const loadError =
    (!classQuery.data && classQuery.error) || (!catalogQuery.data && catalogQuery.error);
  const summary = item
    ? [
        item.name,
        `${lessonIds.length} hikâye`,
        `${studentCount} öğrenci`,
        `son gün ${formatDayKeyLong(dueOn)}`,
      ].join(' · ')
    : '';

  return (
    <TeacherScreen>
      <IconButton accessibilityLabel="Sınıfa dön" onPress={goBack} style={styles.back}>
        <BackIcon />
      </IconButton>

      <StateView
        isLoading={loading}
        error={loadError || undefined}
        onRetry={() => {
          classQuery.refetch();
          catalogQuery.refetch();
        }}
        loadingLabel="Hikâyeler yükleniyor…"
        mascot={false}
      />

      {item && catalogQuery.data ? (
        <>
          <View style={styles.heading}>
            <Eyebrow>YENİ ÖDEV</Eyebrow>
            <AppText variant="title" accessibilityRole="header">
              {item.name}
            </AppText>
          </View>

          <View style={[styles.columns, isWide && styles.columnsWide]}>
            <Card style={[styles.card, isWide && styles.flex]}>
              <AppText variant="heading" accessibilityRole="header">
                Hikâyeler
              </AppText>
              <AppText variant="secondary" color={colors.textMuted}>
                Her öğrenci hikâyeyi kendi sınıf düzeyinin metniyle okur.
              </AppText>
              <StoryPicker
                lessons={lessons}
                selected={lessonIds}
                max={MAX_LESSONS}
                onToggle={toggleLesson}
                error={errors.lessonIds}
              />
            </Card>

            <View style={[styles.column, isWide && styles.flex]}>
              <Card style={styles.card}>
                <AppText variant="heading" accessibilityRole="header">
                  Kime
                </AppText>
                <SegmentedControl
                  accessibilityLabel="Ödev kime"
                  options={AUDIENCES}
                  value={audience}
                  onChange={(value) => {
                    setAudience(value);
                    setErrors((previous) => ({ ...previous, studentIds: undefined }));
                  }}
                />
                {audience === 'class' ? (
                  <AppText variant="secondary" color={colors.textMuted}>
                    {`Sınıftaki ${members.length} öğrencinin hepsi. Sonradan katılanlar da görür.`}
                  </AppText>
                ) : members.length === 0 ? (
                  <AppText color={colors.textMuted}>Sınıfta henüz öğrenci yok.</AppText>
                ) : (
                  <View>
                    {members.map((member) => (
                      <ToggleRow
                        key={member.id}
                        kind="checkbox"
                        label={member.name}
                        value={studentIds.includes(member.id)}
                        onValueChange={() => toggleStudent(member.id)}
                      />
                    ))}
                  </View>
                )}
                {errors.studentIds ? (
                  <AppText variant="secondary" color={colors.danger}>
                    {errors.studentIds}
                  </AppText>
                ) : null}
              </Card>

              <Card style={styles.card}>
                <AppText variant="heading" accessibilityRole="header">
                  Tarihler
                </AppText>
                <AppText variant="bodyStrong" color={colors.formLabel}>
                  Başlangıç
                </AppText>
                <View style={styles.chips}>
                  <FilterChip
                    label={`Bugün (${formatDayKeyLong(today)})`}
                    selected={startsOn === today}
                    onPress={() => changeStart(today)}
                  />
                  <FilterChip
                    label={`Yarın (${formatDayKeyLong(addDays(today, 1))})`}
                    selected={startsOn === addDays(today, 1)}
                    onPress={() => changeStart(addDays(today, 1))}
                  />
                </View>
                {errors.startsOn ? (
                  <AppText variant="secondary" color={colors.danger}>
                    {errors.startsOn}
                  </AppText>
                ) : null}
                <DueDatePicker
                  start={startsOn}
                  value={dueOn}
                  onChange={(value) => {
                    setDueOn(value);
                    setErrors((previous) => ({ ...previous, dueOn: undefined }));
                  }}
                  error={errors.dueOn}
                />
              </Card>

              <Card style={styles.card}>
                <AppText variant="heading" accessibilityRole="header">
                  Başlık ve not (isteğe bağlı)
                </AppText>
                <TextField
                  label="Başlık"
                  placeholder="Ör. Haftanın hikâyeleri"
                  maxLength={TITLE_MAX}
                  value={title}
                  onChangeText={(value) => {
                    setTitle(value);
                    setErrors((previous) => ({ ...previous, title: undefined }));
                  }}
                  error={errors.title}
                  helper={`${title.length}/${TITLE_MAX}`}
                />
                <TextField
                  label="Öğrencilere not"
                  placeholder="Ör. Okurken yeni kelimeleri not edin."
                  maxLength={NOTE_MAX}
                  multiline
                  value={note}
                  onChangeText={(value) => {
                    setNote(value);
                    setErrors((previous) => ({ ...previous, note: undefined }));
                  }}
                  error={errors.note}
                  helper={`${note.length}/${NOTE_MAX} · Öğrencinin ödev kartında görünür.`}
                  style={styles.note}
                />
              </Card>

              <Card style={styles.card}>
                <AppText variant="heading" accessibilityRole="header">
                  Özet
                </AppText>
                <AppText accessibilityLiveRegion="polite">{summary}</AppText>
                {failure ? <FeedbackPanel tone="wrong" title="Olmadı" text={failure} /> : null}
                <Button
                  title="ÖDEVİ VER"
                  accessibilityLabel={`Ödevi ver: ${summary}`}
                  loading={saving}
                  disabled={saving}
                  onPress={save}
                />
              </Card>
            </View>
          </View>
        </>
      ) : null}
    </TeacherScreen>
  );
}

const styles = StyleSheet.create({
  back: {
    alignSelf: 'flex-start',
  },
  heading: {
    gap: 8,
  },
  columns: {
    gap: 16,
  },
  columnsWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  column: {
    gap: 16,
  },
  // Yalnızca yan yana iken; dar ekranda kaydırılan içerikte flex yüksekliği sıfırlayabilir.
  flex: {
    flex: 1,
  },
  card: {
    gap: 12,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  note: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
});
