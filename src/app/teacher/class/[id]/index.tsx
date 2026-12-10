import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { ConfirmDialog } from '@/design/components/confirm-dialog';
import { Eyebrow } from '@/design/components/eyebrow';
import { FeedbackPanel } from '@/design/components/feedback-panel';
import { IconButton } from '@/design/components/icon-button';
import { SegmentedControl } from '@/design/components/segmented-control';
import { StateView } from '@/design/components/state-view';
import { BackIcon } from '@/design/icons';
import { pickFieldErrors } from '@/features/auth/validation';
import { AssignmentsTab } from '@/features/teacher/assignments-tab';
import { ClassSettingsDialog } from '@/features/teacher/class-settings-dialog';
import { formatJoinCode } from '@/features/teacher/format';
import { StudentsTab } from '@/features/teacher/students-tab';
import { SummaryTab } from '@/features/teacher/summary-tab';
import { regenerateCode, removeMember, updateClass } from '@/features/teacher/teacher-service';
import { TeacherScreen, useIsWide } from '@/features/teacher/teacher-screen';
import type {
  ClassAssignmentsResponse,
  ClassDetailResponse,
  ClassPeriod,
  ClassSummaryResponse,
} from '@/features/teacher/types';
import { useApiQuery } from '@/hooks/use-api-query';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

type Tab = 'ozet' | 'ogrenciler' | 'odevler';

const TABS: readonly { value: Tab; label: string }[] = [
  { value: 'ozet', label: 'Özet' },
  { value: 'ogrenciler', label: 'Öğrenciler' },
  { value: 'odevler', label: 'Ödevler' },
];

const PERIODS: readonly { value: ClassPeriod; label: string }[] = [
  { value: 'week', label: 'Bu hafta' },
  { value: 'month', label: 'Bu ay' },
];

function isTab(value: unknown): value is Tab {
  return value === 'ozet' || value === 'ogrenciler' || value === 'odevler';
}

type PendingConfirm =
  | { kind: 'regenerate' }
  | { kind: 'archive' }
  | { kind: 'remove'; member: { id: string; name: string } };

/**
 * Öğretmen: sınıf ekranı. Özet, Öğrenciler ve Ödevler bölümleri; açık bölüm `?tab=` ile tutulur
 * (öğrenci ayrıntısından dönünce aynı bölüm açılır). Katılım kodu ve sınıf ayarları başlıktaki
 * düğmeyle açılan penceredir.
 */
export default function TeacherClassScreen() {
  const params = useLocalSearchParams<{ id: string; tab?: string }>();
  const id = params.id;
  const tab: Tab = isTab(params.tab) ? params.tab : 'ozet';
  const isWide = useIsWide();
  const [period, setPeriod] = useState<ClassPeriod>('week');

  const classQuery = useApiQuery<ClassDetailResponse>(id ? `/teacher/classes/${id}` : null);
  const summaryQuery = useApiQuery<ClassSummaryResponse>(
    id ? `/teacher/classes/${id}/summary?period=${period}` : null,
    { refetchOnFocus: true },
  );
  // Ödevler yalnızca o bölüm açılınca istenir.
  const assignmentsQuery = useApiQuery<ClassAssignmentsResponse>(
    id && tab === 'odevler' ? `/teacher/classes/${id}/assignments` : null,
    { refetchOnFocus: true },
  );

  // Düzenlenen ad; dokunulmadıysa sunucudaki ad gösterilir.
  const [name, setName] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ tone: 'right' | 'wrong'; text: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [busy, setBusy] = useState(false);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/teacher');
  };

  const refetchAll = () => {
    classQuery.refetch();
    summaryQuery.refetch();
  };

  /** İşlemi yapar, veriyi tazeler; hata olursa ekranda gösterir. Çift dokunmaya karşı korur. */
  const run = async (action: () => Promise<unknown>, success: string) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice({ tone: 'right', text: success });
      refetchAll();
    } catch (actionError) {
      setNotice({ tone: 'wrong', text: getErrorMessage(actionError) });
    } finally {
      setBusy(false);
    }
  };

  const item = classQuery.data?.class;
  const currentName = name ?? item?.name ?? '';

  const handleRename = async () => {
    if (!item || busy) return;
    const trimmed = currentName.trim();
    if (!trimmed) {
      setNameError('Sınıfın adını yazın.');
      return;
    }
    setNameError(undefined);
    setBusy(true);
    setNotice(null);
    try {
      await updateClass(item.id, { name: trimmed });
      setName(null);
      setSettingsOpen(false);
      setNotice({ tone: 'right', text: 'Sınıfın adı kaydedildi.' });
      classQuery.refetch();
    } catch (renameError) {
      const fieldErrors = pickFieldErrors(
        renameError instanceof ApiError ? renameError.fieldErrors : undefined,
        ['name'] as const,
      );
      if (fieldErrors?.name) setNameError(fieldErrors.name);
      else setNotice({ tone: 'wrong', text: getErrorMessage(renameError) });
    } finally {
      setBusy(false);
    }
  };

  /** Onay penceresi ayarlar penceresinin üstüne açılmaz: önce ayarlar kapanır. */
  const askConfirm = (pending: PendingConfirm) => {
    setSettingsOpen(false);
    setConfirm(pending);
  };

  const handleConfirm = () => {
    if (!item || !confirm) return;
    const pending = confirm;
    setConfirm(null);
    if (pending.kind === 'regenerate') {
      void run(() => regenerateCode(item.id), 'Yeni kod oluşturuldu. Eski kod artık çalışmaz.');
    } else if (pending.kind === 'archive') {
      void run(
        () => updateClass(item.id, { archived: !item.archived }),
        item.archived ? 'Sınıf arşivden çıkarıldı.' : 'Sınıf arşivlendi.',
      );
    } else {
      void run(
        () => removeMember(item.id, pending.member.id),
        `${pending.member.name} sınıftan çıkarıldı.`,
      );
    }
  };

  const openStudent = (userId: string) => {
    if (!id) return;
    router.push({
      pathname: '/teacher/class/[id]/student/[userId]',
      params: { id, userId },
    });
  };

  const dialog = confirmCopy(confirm, item?.archived ?? false);
  const periodName = period === 'week' ? 'bu hafta' : 'bu ay';
  const showPeriod = tab === 'ozet' || tab === 'ogrenciler';

  const tabContent = () => {
    if (tab === 'odevler') {
      const { data, error, isLoading, refetch } = assignmentsQuery;
      return data ? (
        <AssignmentsTab
          data={data}
          canCreate={!item?.archived}
          onNew={() =>
            id && router.push({ pathname: '/teacher/class/[id]/new-assignment', params: { id } })
          }
          onOpen={(assignmentId) =>
            router.push({ pathname: '/teacher/assignment/[id]', params: { id: assignmentId } })
          }
        />
      ) : (
        <StateView
          isLoading={isLoading}
          error={error}
          onRetry={refetch}
          loadingLabel="Ödevler yükleniyor…"
          mascot={false}
        />
      );
    }
    const { data, error, isLoading, refetch } = summaryQuery;
    if (!data) {
      return (
        <StateView
          isLoading={isLoading}
          error={error}
          onRetry={refetch}
          loadingLabel="Sınıf özeti yükleniyor…"
          mascot={false}
        />
      );
    }
    return tab === 'ozet' ? (
      <SummaryTab summary={data} isWide={isWide} onOpenStudent={openStudent} />
    ) : (
      <StudentsTab
        students={data.current.students}
        periodName={periodName}
        onOpenStudent={openStudent}
        onRemoveStudent={(member) => setConfirm({ kind: 'remove', member })}
      />
    );
  };

  return (
    <TeacherScreen>
      <IconButton accessibilityLabel="Sınıflarım" onPress={goBack} style={styles.back}>
        <BackIcon />
      </IconButton>

      <StateView
        isLoading={classQuery.isLoading}
        error={classQuery.data ? undefined : classQuery.error}
        onRetry={classQuery.refetch}
        loadingLabel="Sınıf yükleniyor…"
        mascot={false}
      />

      {item ? (
        <>
          <View style={[styles.heading, isWide && styles.headingWide]}>
            <View style={styles.headingText}>
              <Eyebrow>
                {/* Büyük harf elle: textTransform Türkçe i'yi I yapar. */}
                {[
                  item.gradeLevel != null ? `${item.gradeLevel}. SINIF` : null,
                  `${item.memberCount} ÖĞRENCİ`,
                  item.archived ? 'ARŞİVDE' : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Eyebrow>
              <AppText variant="title" accessibilityRole="header">
                {item.name}
              </AppText>
            </View>
            <Button
              title={`KOD: ${formatJoinCode(item.joinCode)}`}
              accessibilityLabel="Katılım kodu ve sınıf ayarları"
              variant="secondary"
              fullWidth={!isWide}
              onPress={() => setSettingsOpen(true)}
            />
          </View>

          {notice ? (
            <FeedbackPanel
              tone={notice.tone}
              title={notice.tone === 'right' ? 'Tamam' : 'Olmadı'}
              text={notice.text}
            />
          ) : null}

          <SegmentedControl
            accessibilityLabel="Sınıf bölümleri"
            options={TABS}
            value={tab}
            onChange={(value) => router.setParams({ tab: value })}
          />
          {showPeriod ? (
            <SegmentedControl
              accessibilityLabel="Dönem"
              options={PERIODS}
              value={period}
              onChange={setPeriod}
              style={[styles.period, isWide && styles.periodWide]}
            />
          ) : null}

          {tabContent()}

          <ClassSettingsDialog
            visible={settingsOpen}
            item={item}
            name={currentName}
            nameError={nameError}
            busy={busy}
            onChangeName={(value) => {
              setName(value);
              setNameError(undefined);
            }}
            onRename={handleRename}
            onRegenerate={() => askConfirm({ kind: 'regenerate' })}
            onArchive={() => askConfirm({ kind: 'archive' })}
            onClose={() => setSettingsOpen(false)}
          />
        </>
      ) : null}

      <ConfirmDialog
        visible={confirm !== null}
        mascot={false}
        title={dialog.title}
        message={dialog.message}
        stayLabel="VAZGEÇ"
        leaveLabel={dialog.action}
        onStay={() => setConfirm(null)}
        onLeave={handleConfirm}
      />
    </TeacherScreen>
  );
}

/** Onay penceresinin metni. */
function confirmCopy(confirm: PendingConfirm | null, archived: boolean) {
  if (confirm?.kind === 'remove') {
    return {
      title: `${confirm.member.name} sınıftan çıkarılsın mı?`,
      message:
        'Öğrencinin hesabı ve okumaları silinmez; yalnızca bu sınıfın listesinden çıkar. Kodla yeniden katılabilir.',
      action: 'ÇIKAR',
    };
  }
  if (confirm?.kind === 'archive') {
    return archived
      ? {
          title: 'Sınıf arşivden çıkarılsın mı?',
          message: 'Sınıf yeniden listenizde görünür ve kodla katılım açılır.',
          action: 'ARŞİVDEN ÇIKAR',
        }
      : {
          title: 'Sınıf arşivlensin mi?',
          message:
            'Sınıf listenizde gizlenir ve kodla yeni katılım kapanır. Öğrenciler ve verileri korunur; istediğiniz zaman arşivden çıkarabilirsiniz.',
          action: 'ARŞİVLE',
        };
  }
  return {
    title: 'Yeni kod oluşturulsun mu?',
    message:
      'Eski kod hemen çalışmaz olur. Sınıftaki öğrenciler sınıfta kalır; yeni katılacaklara yeni kodu verin.',
    action: 'YENİ KOD',
  };
}

const styles = StyleSheet.create({
  back: {
    alignSelf: 'flex-start',
  },
  heading: {
    gap: 12,
  },
  headingWide: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  headingText: {
    flexGrow: 1,
    flexShrink: 1,
    gap: 8,
  },
  period: {
    alignSelf: 'stretch',
  },
  periodWide: {
    alignSelf: 'flex-start',
    minWidth: 320,
  },
});
