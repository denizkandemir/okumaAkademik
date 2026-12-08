import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppHeader } from '@/design/components/app-header';
import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { FeedbackPanel } from '@/design/components/feedback-panel';
import { IconButton } from '@/design/components/icon-button';
import { Screen } from '@/design/components/screen';
import { TextField } from '@/design/components/text-field';
import { ToggleRow } from '@/design/components/toggle-row';
import { BackIcon } from '@/design/icons';
import { colors, type } from '@/design/tokens';
import {
  JOIN_CODE_LENGTH,
  joinClass,
  normalizeJoinCode,
  type StudentClass,
} from '@/features/classes/classes';
import { Mascot } from '@/features/mascot/mascot';
import { ApiError } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

const CONSENT_LABEL = 'Öğretmenimin okuma istatistiklerimi görebileceğini biliyorum.';

/** Sunucunun hata koduna göre çocuğa gösterilen kısa açıklama. */
function joinErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_JOIN_CODE') {
      return 'Bu kodla bir sınıf bulamadım. Harfleri öğretmeninin verdiği kodla karşılaştır.';
    }
    if (error.code === 'CLASS_ARCHIVED') {
      return 'Bu sınıf artık yeni öğrenci almıyor. Öğretmeninden yeni bir kod iste.';
    }
    if (error.code === 'RATE_LIMITED') {
      return 'Çok fazla deneme oldu. Biraz dinlen, 15 dakika sonra yeniden dene.';
    }
  }
  return getErrorMessage(error);
}

/** Sınıfa katıl (Ö0): öğretmenin verdiği 6 karakterlik kod ve onay. Profil'den açılır. */
export default function JoinClassScreen() {
  const [code, setCode] = useState('');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState<StudentClass | null>(null);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/profile');
  };

  const canSubmit = code.length === JOIN_CODE_LENGTH && consent;

  const handleJoin = async () => {
    if (joining || !canSubmit) return;
    setJoining(true);
    setError(null);
    try {
      setJoined(await joinClass(code));
    } catch (joinError) {
      setError(joinErrorText(joinError));
    } finally {
      setJoining(false);
    }
  };

  if (joined) {
    return (
      <Screen header={<AppHeader />}>
        <View style={styles.success}>
          <Mascot pose="happy" size={150} decorative />
          <AppText variant="title" align="center" accessibilityRole="header">
            Sınıfa katıldın!
          </AppText>
          <Card style={styles.classCard}>
            <AppText variant="heading" align="center">
              {joined.name}
            </AppText>
            <AppText color={colors.textMuted} align="center">
              Öğretmenin: {joined.teacherName}
            </AppText>
          </Card>
          <AppText color={colors.textMuted} align="center">
            Okudukça öğretmenin ilerlemeni görecek. Kolay gelsin!
          </AppText>
        </View>
        <Button title="PROFİLE DÖN" accessibilityLabel="Profile dön" onPress={goBack} />
      </Screen>
    );
  }

  return (
    <Screen header={<AppHeader />}>
      <IconButton accessibilityLabel="Geri" onPress={goBack} style={styles.back}>
        <BackIcon />
      </IconButton>
      <View style={styles.heading}>
        <AppText variant="title" accessibilityRole="header">
          Sınıfa katıl
        </AppText>
        <AppText color={colors.textMuted}>Öğretmeninin verdiği 6 harfli kodu yaz.</AppText>
      </View>

      <TextField
        label="Sınıf kodu"
        placeholder="KTP4AA"
        value={code}
        onChangeText={(value) => {
          setCode(normalizeJoinCode(value));
          setError(null);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        returnKeyType="done"
        onSubmitEditing={handleJoin}
        helper="Büyük-küçük harf fark etmez; kodu yapıştırabilirsin."
        style={styles.codeInput}
      />

      <ToggleRow kind="checkbox" label={CONSENT_LABEL} value={consent} onValueChange={setConsent} />
      <AppText variant="secondary" color={colors.textMuted}>
        Veliler için: Katıldığınız sınıfın öğretmeni çocuğunuzun okuma istatistiklerini (okuma
        süresi, hız ve anlama) görebilir. Çocuğunuzu sınıftan çıkarması için öğretmenle
        konuşabilirsiniz.
      </AppText>

      {error ? <FeedbackPanel tone="wrong" title="Hımm, olmadı!" text={error} /> : null}

      <Button
        title="KATIL"
        accessibilityLabel="Sınıfa katıl"
        accessibilityHint={canSubmit ? undefined : 'Önce kodu yaz ve onay kutusunu işaretle'}
        loading={joining}
        disabled={!canSubmit}
        onPress={handleJoin}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: {
    alignSelf: 'flex-start',
  },
  heading: {
    gap: 8,
  },
  codeInput: {
    ...type.cityTitle,
    letterSpacing: 8,
    textAlign: 'center',
  },
  success: {
    alignItems: 'center',
    gap: 16,
  },
  classCard: {
    alignSelf: 'stretch',
    gap: 4,
  },
});
