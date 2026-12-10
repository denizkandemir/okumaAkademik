import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { CITIES } from '@/design/cities';
import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { Eyebrow } from '@/design/components/eyebrow';
import { IconButton } from '@/design/components/icon-button';
import { StateView } from '@/design/components/state-view';
import { BackIcon } from '@/design/icons';
import { colors } from '@/design/tokens';
import { assignmentName } from '@/features/teacher/assignments-tab';
import {
  STATUS_LABELS,
  formatDayKey,
  formatLastActivity,
  formatPercent,
  formatShortDate,
  formatWpm,
} from '@/features/teacher/format';
import { TeacherScreen, useIsWide } from '@/features/teacher/teacher-screen';
import { TypeBars } from '@/features/teacher/type-bars';
import type { StudentDetailResponse } from '@/features/teacher/types';
import { WarnTag } from '@/features/teacher/warn-tag';
import { WeekChart } from '@/features/teacher/week-chart';
import { useApiQuery } from '@/hooks/use-api-query';
import { ApiError } from '@/lib/api';

/**
 * Öğretmen: öğrenci ayrıntısı. Son 8 haftanın hız ve anlama grafiği, soru türleri, son okumalar ve
 * ödevler. Öğrenci sınıftan çıkarıldıysa sunucu 404 döner.
 */
export default function TeacherStudentScreen() {
  const { id, userId } = useLocalSearchParams<{ id: string; userId: string }>();
  const isWide = useIsWide();
  const { data, error, isLoading, refetch } = useApiQuery<StudentDetailResponse>(
    id && userId ? `/teacher/classes/${id}/students/${userId}` : null,
    { refetchOnFocus: true },
  );

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else if (id)
      router.replace({ pathname: '/teacher/class/[id]', params: { id, tab: 'ogrenciler' } });
    else router.replace('/teacher');
  };

  const notMember = !data && error instanceof ApiError && error.status === 404;

  return (
    <TeacherScreen>
      <IconButton accessibilityLabel="Sınıfa dön" onPress={goBack} style={styles.back}>
        <BackIcon />
      </IconButton>

      {notMember ? (
        <Card style={styles.card}>
          <AppText variant="heading">Öğrenci bu sınıfta değil</AppText>
          <AppText color={colors.textMuted}>
            Öğrenci sınıftan çıkarılmış olabilir. Yalnızca sınıfınızdaki öğrencilerin verilerini
            görebilirsiniz.
          </AppText>
          <Button title="SINIFA DÖN" accessibilityLabel="Sınıfa dön" onPress={goBack} />
        </Card>
      ) : (
        <StateView
          isLoading={isLoading}
          error={data ? undefined : error}
          onRetry={refetch}
          loadingLabel="Öğrenci yükleniyor…"
          mascot={false}
        />
      )}

      {data ? <StudentDetail data={data} isWide={isWide} /> : null}
    </TeacherScreen>
  );
}

function StudentDetail({ data, isWide }: { data: StudentDetailResponse; isWide: boolean }) {
  const { student, weeks, baseline, questionTypes, recentReadings, assignments } = data;
  const hasWeeks = weeks.some((week) => week.medianWpm !== null || week.comprehension !== null);

  return (
    <>
      <View style={styles.heading}>
        <Eyebrow>
          {/* Büyük harf elle: textTransform Türkçe i'yi I yapar. */}
          {`${student.grade}. SINIF · SEVİYE ${student.level} · ${CITIES[student.city].name.toLocaleUpperCase('tr')}`}
        </Eyebrow>
        <AppText variant="title" accessibilityRole="header">
          {student.name}
        </AppText>
        <AppText color={colors.textMuted}>
          {[
            `Seri ${student.streak} gün`,
            `Son etkinlik: ${formatLastActivity(student.lastActivityAt)}`,
            `Katıldı: ${formatShortDate(student.joinedAt)}`,
          ].join(' · ')}
        </AppText>
      </View>

      <View style={[styles.columns, isWide && styles.columnsWide]}>
        <Card style={[styles.card, isWide && styles.flex]}>
          <AppText variant="heading" accessibilityRole="header">
            Son 8 hafta: anlama ve hız
          </AppText>
          {hasWeeks ? (
            <WeekChart weeks={weeks} baseline={baseline} />
          ) : (
            <AppText color={colors.textMuted}>
              {baseline
                ? `Son 8 haftada biten okuma yok. Başlangıç: ${formatWpm(baseline.wordsPerMinute)}, anlama ${formatPercent(baseline.comprehension)}.`
                : 'Son 8 haftada biten okuma yok.'}
            </AppText>
          )}
        </Card>
        <Card style={[styles.card, isWide && styles.flex]}>
          <AppText variant="heading" accessibilityRole="header">
            Soru türlerine göre ilk denemede doğru
          </AppText>
          <TypeBars types={questionTypes} />
        </Card>
      </View>

      <View style={[styles.columns, isWide && styles.columnsWide]}>
        <Card style={[styles.card, isWide && styles.flex]}>
          <AppText variant="heading" accessibilityRole="header">
            Son okumalar
          </AppText>
          {recentReadings.length === 0 ? (
            <AppText color={colors.textMuted}>Henüz biten okuma yok.</AppText>
          ) : (
            recentReadings.map((reading, index) => {
              // Hız tek başına yazılmaz; kitaplık okumasında anlama yoktur.
              const numbers = [
                formatWpm(reading.wordsPerMinute),
                reading.comprehension != null
                  ? `anlama ${formatPercent(reading.comprehension)}`
                  : 'kitaplık (soru yok)',
              ].join(' · ');
              return (
                <View
                  key={`${reading.startedAt}-${index}`}
                  style={styles.row}
                  accessible
                  accessibilityLabel={`${reading.title}, ${formatShortDate(reading.startedAt)}. ${numbers}${reading.rushed ? '. Aceleyle okundu' : ''}`}>
                  <View style={styles.rowHead}>
                    <AppText variant="bodyStrong" numberOfLines={1} style={styles.flexShrink}>
                      {reading.title}
                    </AppText>
                    {reading.rushed ? <WarnTag text="aceleyle" /> : null}
                  </View>
                  <AppText variant="secondary" color={colors.textMuted}>
                    {`${formatShortDate(reading.startedAt)} · ${numbers}`}
                  </AppText>
                </View>
              );
            })
          )}
        </Card>
        <Card style={[styles.card, isWide && styles.flex]}>
          <AppText variant="heading" accessibilityRole="header">
            Ödevleri
          </AppText>
          {assignments.length === 0 ? (
            <AppText color={colors.textMuted}>Bu sınıfta öğrenciye verilmiş ödev yok.</AppText>
          ) : (
            assignments.map((assignment) => {
              const lessons = assignment.lessons
                .map(
                  (lesson) =>
                    `${lesson.title}: ${STATUS_LABELS[lesson.status]}${lesson.late ? ' (geç)' : ''}`,
                )
                .join(' · ');
              const summary = [
                STATUS_LABELS[assignment.status],
                assignment.late ? 'geç bitirdi' : null,
                `son gün ${formatDayKey(assignment.dueOn)}`,
                `anlama ${formatPercent(assignment.comprehension)}`,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <View
                  key={assignment.id}
                  style={styles.row}
                  accessible
                  accessibilityLabel={`${assignmentName(assignment)}. ${summary}. ${lessons}`}>
                  <AppText variant="bodyStrong" numberOfLines={2}>
                    {assignmentName(assignment)}
                  </AppText>
                  <AppText variant="secondary">{summary}</AppText>
                  <AppText variant="secondary" color={colors.textMuted}>
                    {lessons}
                  </AppText>
                </View>
              );
            })
          )}
        </Card>
      </View>
    </>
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
  // Yalnızca yan yana iken; dar ekranda kaydırılan içerikte flex yüksekliği sıfırlayabilir.
  flex: {
    flex: 1,
  },
  flexShrink: {
    flexShrink: 1,
  },
  card: {
    gap: 12,
  },
  row: {
    gap: 2,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  rowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
