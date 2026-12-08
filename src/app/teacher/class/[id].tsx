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
import { Mascot } from '@/features/mascot/mascot';
import { JoinCodeCard } from '@/features/teacher/join-code-card';
import { MemberRow } from '@/features/teacher/member-row';
import { regenerateCode, removeMember, updateClass } from '@/features/teacher/teacher-service';
import { TeacherScreen, useIsWide } from '@/features/teacher/teacher-screen';
import type { ClassDetailResponse, ClassMember } from '@/features/teacher/types';
import { useApiQuery } from '@/hooks/use-api-query';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

type PendingConfirm =
  { kind: 'regenerate' } | { kind: 'archive' } | { kind: 'remove'; member: ClassMember };

/** Öğretmen: sınıf ayrıntısı. Katılım kodu, üyeler, ad değiştirme ve arşivleme. */
export default function TeacherClassScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isWide = useIsWide();
  const { data, error, isLoading, refetch } = useApiQuery<ClassDetailResponse>(
    id ? `/teacher/classes/${id}` : null,
  );

  // Düzenlenen ad; dokunulmadıysa sunucudaki ad gösterilir.
  const [name, setName] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ tone: 'right' | 'wrong'; text: string } | null>(null);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [busy, setBusy] = useState(false);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/teacher');
  };

  /** İşlemi yapar, veriyi tazeler; hata olursa ekranda gösterir. Çift dokunmaya karşı korur. */
  const run = async (action: () => Promise<unknown>, success: string) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice({ tone: 'right', text: success });
      refetch();
    } catch (actionError) {
      setNotice({ tone: 'wrong', text: getErrorMessage(actionError) });
    } finally {
      setBusy(false);
    }
  };

  const item = data?.class;
  const members = data?.members ?? [];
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
      setNotice({ tone: 'right', text: 'Sınıfın adı kaydedildi.' });
      refetch();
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

  const dialog = confirmCopy(confirm, item?.archived ?? false);

  const codeAndSettings = item ? (
    <View style={[styles.column, isWide && styles.columnWide]}>
      <JoinCodeCard
        className={item.name}
        code={item.joinCode}
        archived={item.archived}
        regenerating={busy}
        onRegenerate={() => setConfirm({ kind: 'regenerate' })}
      />
      <Card style={styles.card}>
        <AppText variant="heading" accessibilityRole="header">
          Sınıf ayarları
        </AppText>
        <TextField
          label="Sınıfın adı"
          maxLength={40}
          value={currentName}
          onChangeText={(value) => {
            setName(value);
            setNameError(undefined);
          }}
          error={nameError}
          returnKeyType="done"
          onSubmitEditing={handleRename}
        />
        <Button
          title="ADI KAYDET"
          accessibilityLabel="Sınıfın adını kaydet"
          onPress={handleRename}
          disabled={busy || currentName.trim() === item.name}
        />
        <Button
          title={item.archived ? 'ARŞİVDEN ÇIKAR' : 'SINIFI ARŞİVLE'}
          accessibilityLabel={item.archived ? 'Sınıfı arşivden çıkar' : 'Sınıfı arşivle'}
          variant="secondary"
          disabled={busy}
          onPress={() => setConfirm({ kind: 'archive' })}
        />
      </Card>
    </View>
  ) : null;

  const memberList = item ? (
    <Card style={[styles.card, isWide && styles.columnWide]}>
      <AppText variant="heading" accessibilityRole="header">
        Öğrenciler ({members.length})
      </AppText>
      {members.length === 0 ? (
        <View style={styles.empty}>
          <Mascot pose="wave" size={96} decorative />
          <AppText color={colors.textMuted} align="center">
            Henüz katılan öğrenci yok. Katılım kodunu öğrencilerinizle paylaşın; katılanlar burada
            görünür.
          </AppText>
        </View>
      ) : (
        members.map((member) => (
          <MemberRow
            key={member.id}
            member={member}
            onRemove={() => setConfirm({ kind: 'remove', member })}
          />
        ))
      )}
    </Card>
  ) : null;

  return (
    <TeacherScreen>
      <IconButton accessibilityLabel="Sınıflarım" onPress={goBack} style={styles.back}>
        <BackIcon />
      </IconButton>

      <StateView
        isLoading={isLoading}
        error={data ? undefined : error}
        onRetry={refetch}
        loadingLabel="Sınıf yükleniyor…"
        mascot={false}
      />

      {item ? (
        <>
          <View style={styles.heading}>
            <Eyebrow>
              {/* Büyük harf elle: textTransform Türkçe i'yi I yapar. */}
              {[
                item.gradeLevel != null ? `${item.gradeLevel}. SINIF` : null,
                item.archived ? 'ARŞİVDE' : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'SINIF'}
            </Eyebrow>
            <AppText variant="title" accessibilityRole="header">
              {item.name}
            </AppText>
          </View>

          {notice ? (
            <FeedbackPanel
              tone={notice.tone}
              title={notice.tone === 'right' ? 'Tamam' : 'Olmadı'}
              text={notice.text}
            />
          ) : null}

          <View style={[styles.columns, isWide && styles.columnsWide]}>
            {codeAndSettings}
            {memberList}
          </View>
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
  columnWide: {
    flex: 1,
  },
  card: {
    gap: 12,
  },
  empty: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
});
