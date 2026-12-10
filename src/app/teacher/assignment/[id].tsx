import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { ConfirmDialog } from '@/design/components/confirm-dialog';
import { Eyebrow } from '@/design/components/eyebrow';
import { FeedbackPanel } from '@/design/components/feedback-panel';
import { IconButton } from '@/design/components/icon-button';
import { StateView } from '@/design/components/state-view';
import { TextField } from '@/design/components/text-field';
import { BackIcon } from '@/design/icons';
import { colors } from '@/design/tokens';
import { pickFieldErrors } from '@/features/auth/validation';
import { assignmentName } from '@/features/teacher/assignments-tab';
import { DueDatePicker } from '@/features/teacher/due-date-picker';
import { STATUS_LABELS, formatDayKeyLong, formatPercent } from '@/features/teacher/format';
import { StatusIcon } from '@/features/teacher/status-icon';
import { deleteAssignment, updateAssignment } from '@/features/teacher/teacher-service';
import { TeacherScreen, useIsWide } from '@/features/teacher/teacher-screen';
import type { AssignmentDetailResponse, AssignmentSummary } from '@/features/teacher/types';
import { WarnTag } from '@/features/teacher/warn-tag';
import { useApiQuery } from '@/hooks/use-api-query';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

const TITLE_MAX = 60;
const NOTE_MAX = 200;
const FIELDS = ['title', 'note', 'dueOn'] as const;

type Student = AssignmentDetailResponse['students'][number];

/**
 * Öğretmen: ödev ayrıntısı. Öğrenci × hikâye tablosu (dar ekranda öğrenci başına kart), geç
 * bitirme ve anlama; başlık, not ve son gün düzenlenir; ödev onayla silinir.
 */
export default function AssignmentDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isWide = useIsWide();
  const { data, error, isLoading, refetch } = useApiQuery<AssignmentDetailResponse>(
    id ? `/teacher/assignments/${id}` : null,
    { refetchOnFocus: true },
  );
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'right' | 'wrong'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/teacher');
  };

  const handleDelete = async () => {
    if (!id || busy) return;
    setConfirmDelete(false);
    setBusy(true);
    setNotice(null);
    try {
      await deleteAssignment(id);
      goBack();
    } catch (deleteError) {
      setNotice({ tone: 'wrong', text: getErrorMessage(deleteError) });
    } finally {
      setBusy(false);
    }
  };

  const assignment = data?.assignment;

  return (
    <TeacherScreen>
      <IconButton accessibilityLabel="Geri" onPress={goBack} style={styles.back}>
        <BackIcon />
      </IconButton>

      <StateView
        isLoading={isLoading}
        error={data ? undefined : error}
        onRetry={refetch}
        loadingLabel="Ödev yükleniyor…"
        mascot={false}
      />

      {assignment && data ? (
        <>
          <View style={styles.heading}>
            <Eyebrow>
              {/* Büyük harf elle: textTransform Türkçe i'yi I yapar. */}
              {`ÖDEV · SON GÜN ${formatDayKeyLong(assignment.dueOn).toLocaleUpperCase('tr')}`}
            </Eyebrow>
            <AppText variant="title" accessibilityRole="header">
              {assignmentName(assignment)}
            </AppText>
            <AppText color={colors.textMuted}>
              {[
                `Başlangıç ${formatDayKeyLong(assignment.startsOn)}`,
                assignment.wholeClass
                  ? `bütün sınıf (${assignment.studentCount})`
                  : `${assignment.studentCount} öğrenci`,
                `${assignment.counts.done} bitirdi · ${assignment.counts.started} başladı · ${assignment.counts.notStarted} başlamadı`,
                `anlama ${formatPercent(assignment.comprehension)}`,
              ].join(' · ')}
            </AppText>
            {assignment.note ? <AppText>{`Not: ${assignment.note}`}</AppText> : null}
          </View>

          {notice ? (
            <FeedbackPanel
              tone={notice.tone}
              title={notice.tone === 'right' ? 'Tamam' : 'Olmadı'}
              text={notice.text}
            />
          ) : null}

          {editing ? (
            <EditCard
              assignment={assignment}
              onCancel={() => setEditing(false)}
              onSaved={() => {
                setEditing(false);
                setNotice({ tone: 'right', text: 'Ödev kaydedildi.' });
                refetch();
              }}
            />
          ) : (
            <View style={[styles.actions, isWide && styles.actionsWide]}>
              <Button
                title="DÜZENLE"
                accessibilityLabel="Başlığı, notu ve son günü düzenle"
                variant="secondary"
                fullWidth={!isWide}
                disabled={busy}
                onPress={() => {
                  setNotice(null);
                  setEditing(true);
                }}
              />
              <Button
                title="ÖDEVİ SİL"
                accessibilityLabel="Ödevi sil"
                variant="secondary"
                fullWidth={!isWide}
                disabled={busy}
                onPress={() => setConfirmDelete(true)}
              />
            </View>
          )}

          <Card style={styles.card}>
            <AppText variant="heading" accessibilityRole="header">
              Öğrenciler
            </AppText>
            <AppText variant="secondary" color={colors.textMuted}>
              Durum okumalardan kendiliğinden hesaplanır: tik bitti, saat başladı, çizgi başlamadı.
            </AppText>
            {data.students.length === 0 ? (
              <AppText color={colors.textMuted}>
                Bu ödevin şu an sınıfta olan öğrencisi yok.
              </AppText>
            ) : isWide ? (
              <ProgressTable assignment={assignment} students={data.students} />
            ) : (
              data.students.map((student) => <StudentCard key={student.id} student={student} />)
            )}
          </Card>
        </>
      ) : null}

      <ConfirmDialog
        visible={confirmDelete}
        mascot={false}
        title="Ödev silinsin mi?"
        message="Ödev öğrencilerin kartından ve bu listeden kalkar. Öğrencilerin okumaları silinmez."
        stayLabel="VAZGEÇ"
        leaveLabel="SİL"
        onStay={() => setConfirmDelete(false)}
        onLeave={handleDelete}
      />
    </TeacherScreen>
  );
}

/** Öğrencinin bir hikâyedeki durumu, ekran okuyucu için. */
function lessonLabel(lesson: Student['lessons'][number]) {
  return `${lesson.title}: ${STATUS_LABELS[lesson.status]}${lesson.late ? ', geç' : ''}`;
}

function studentLabel(student: Student) {
  return `${student.name}. ${STATUS_LABELS[student.status]}${student.late ? ', geç bitirdi' : ''}. ${student.lessons.map(lessonLabel).join('. ')}. Anlama ${formatPercent(student.comprehension)}`;
}

/** Geniş ekran: satırlar öğrenci, sütunlar hikâyeler ve anlama. */
function ProgressTable({
  assignment,
  students,
}: {
  assignment: AssignmentSummary;
  students: Student[];
}) {
  return (
    <View>
      <View
        style={[styles.tableRow, styles.tableHead]}
        importantForAccessibility="no-hide-descendants">
        <AppText variant="secondary" color={colors.textMuted} style={styles.nameCell}>
          Öğrenci
        </AppText>
        {assignment.lessons.map((lesson) => (
          <AppText
            key={lesson.id}
            variant="secondary"
            color={colors.textMuted}
            numberOfLines={2}
            align="center"
            style={styles.cell}>
            {lesson.title}
          </AppText>
        ))}
        <AppText variant="secondary" color={colors.textMuted} align="center" style={styles.cell}>
          Anlama
        </AppText>
      </View>
      {students.map((student) => (
        <View
          key={student.id}
          style={styles.tableRow}
          accessible
          accessibilityLabel={studentLabel(student)}>
          <View style={[styles.nameCell, styles.nameLine]}>
            <AppText variant="bodyStrong" numberOfLines={1} style={styles.shrink}>
              {student.name}
            </AppText>
            {student.late ? <WarnTag text="geç" /> : null}
          </View>
          {student.lessons.map((lesson) => (
            <View key={lesson.id} style={[styles.cell, styles.center]}>
              <StatusIcon status={lesson.status} />
            </View>
          ))}
          <AppText align="center" style={styles.cell}>
            {formatPercent(student.comprehension)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** Dar ekran: öğrenci başına kart, hikâyeler alt alta (yatay kaydırma yok). */
function StudentCard({ student }: { student: Student }) {
  return (
    <View style={styles.studentCard} accessible accessibilityLabel={studentLabel(student)}>
      <View style={styles.nameLine}>
        <AppText variant="bodyStrong" style={styles.shrink}>
          {student.name}
        </AppText>
        {student.late ? <WarnTag text="geç" /> : null}
        <AppText variant="secondary" color={colors.textMuted} style={styles.push}>
          {`anlama ${formatPercent(student.comprehension)}`}
        </AppText>
      </View>
      {student.lessons.map((lesson) => (
        <View key={lesson.id} style={styles.lessonLine}>
          <StatusIcon status={lesson.status} />
          <AppText variant="secondary" style={styles.shrink}>
            {lesson.title}
          </AppText>
          {lesson.late ? <WarnTag text="geç" /> : null}
        </View>
      ))}
    </View>
  );
}

/** Başlık, not ve son gün düzenleme; boş başlık ya da not silinir. */
function EditCard({
  assignment,
  onCancel,
  onSaved,
}: {
  assignment: AssignmentSummary;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(assignment.title ?? '');
  const [note, setNote] = useState(assignment.note ?? '');
  const [dueOn, setDueOn] = useState(assignment.dueOn);
  const [errors, setErrors] = useState<Partial<Record<(typeof FIELDS)[number], string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setErrors({});
    setFailure(null);
    try {
      await updateAssignment(assignment.id, { title: title.trim(), note: note.trim(), dueOn });
      onSaved();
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

  return (
    <Card style={styles.card}>
      <AppText variant="heading" accessibilityRole="header">
        Ödevi düzenle
      </AppText>
      <AppText variant="secondary" color={colors.textMuted}>
        Hikâyeler ve öğrenciler değişmez; değiştirmek için ödevi silip yeniden verin.
      </AppText>
      <TextField
        label="Başlık"
        maxLength={TITLE_MAX}
        value={title}
        onChangeText={setTitle}
        error={errors.title}
        helper={`${title.length}/${TITLE_MAX}`}
      />
      <TextField
        label="Öğrencilere not"
        maxLength={NOTE_MAX}
        multiline
        value={note}
        onChangeText={setNote}
        error={errors.note}
        helper={`${note.length}/${NOTE_MAX}`}
        style={styles.note}
      />
      <DueDatePicker
        start={assignment.startsOn}
        value={dueOn}
        onChange={setDueOn}
        error={errors.dueOn}
      />
      {failure ? <FeedbackPanel tone="wrong" title="Olmadı" text={failure} /> : null}
      <Button
        title="KAYDET"
        accessibilityLabel="Ödevi kaydet"
        loading={saving}
        disabled={saving}
        onPress={save}
      />
      <Button
        title="VAZGEÇ"
        accessibilityLabel="Vazgeç"
        variant="secondary"
        disabled={saving}
        onPress={onCancel}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  back: {
    alignSelf: 'flex-start',
  },
  heading: {
    gap: 8,
  },
  actions: {
    gap: 10,
  },
  actionsWide: {
    flexDirection: 'row',
  },
  card: {
    gap: 12,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  tableHead: {
    borderTopWidth: 0,
  },
  nameCell: {
    flex: 2,
  },
  cell: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  shrink: {
    flexShrink: 1,
  },
  push: {
    marginLeft: 'auto',
  },
  studentCard: {
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  lessonLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  note: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
});
