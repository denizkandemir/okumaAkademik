import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { FeedbackPanel } from '@/design/components/feedback-panel';
import { IconButton } from '@/design/components/icon-button';
import { TextField } from '@/design/components/text-field';
import { BackIcon } from '@/design/icons';
import { colors } from '@/design/tokens';
import { useAuth } from '@/features/auth/auth-context';
import { hasErrors, pickFieldErrors, validateName } from '@/features/auth/validation';
import { TeacherScreen } from '@/features/teacher/teacher-screen';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

/**
 * Öğretmen ayarları: öğrencilerin gördüğü ad. Öğrenci Ayarlar'ındaki okuma hatırlatması burada
 * yoktur; çıkış üst çubuktaki menüdedir.
 */
export default function TeacherSettingsScreen() {
  const { user, updateName } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [nameError, setNameError] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ tone: 'right' | 'wrong'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  if (!user) return null;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/teacher');
  };

  const handleSave = async () => {
    if (saving) return;
    const errors = validateName(name);
    setNameError(errors.name ? 'Adınızı yazın.' : undefined);
    setNotice(null);
    if (hasErrors(errors)) return;

    setSaving(true);
    try {
      const trimmed = name.trim();
      await updateName(trimmed);
      setName(trimmed);
      setNotice({ tone: 'right', text: 'Adınız kaydedildi.' });
    } catch (error) {
      const fieldErrors = pickFieldErrors(
        error instanceof ApiError ? error.fieldErrors : undefined,
        ['name'] as const,
      );
      if (fieldErrors) setNameError(fieldErrors.name);
      else setNotice({ tone: 'wrong', text: getErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <TeacherScreen>
      <IconButton accessibilityLabel="Geri" onPress={goBack} style={styles.back}>
        <BackIcon />
      </IconButton>
      <View style={styles.heading}>
        <AppText variant="title" accessibilityRole="header">
          Ayarlar
        </AppText>
        <AppText color={colors.textMuted}>
          Öğrencileriniz sınıf listesinde bu adı görür (ör. “Ayten Öğretmen”).
        </AppText>
      </View>
      <View style={styles.form}>
        <TextField
          label="Adınız"
          placeholder="Adınızı yazın"
          maxLength={40}
          value={name}
          onChangeText={(value) => {
            setName(value);
            setNotice(null);
          }}
          error={nameError}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          returnKeyType="done"
          onSubmitEditing={handleSave}
        />
        <Button
          title="ADI KAYDET"
          accessibilityLabel="Adı kaydet"
          onPress={handleSave}
          loading={saving}
          disabled={name.trim() === user.name}
        />
        {notice ? (
          <FeedbackPanel
            tone={notice.tone}
            title={notice.tone === 'right' ? 'Kaydedildi' : 'Kaydedilemedi'}
            text={notice.text}
          />
        ) : null}
      </View>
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
  // Geniş ekranda form satırları uzayıp okunaksızlaşmasın.
  form: {
    gap: 16,
    maxWidth: 520,
  },
});
