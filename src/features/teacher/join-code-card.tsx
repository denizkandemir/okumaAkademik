import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';

import { formatJoinCode } from './format';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { Eyebrow } from '@/design/components/eyebrow';
import { TextLink } from '@/design/components/text-link';
import { colors } from '@/design/tokens';

/** Web'de paylaşım yalnızca tarayıcı destekliyorsa (Web Share API) gösterilir. */
const CAN_SHARE =
  Platform.OS !== 'web' || (typeof navigator !== 'undefined' && 'share' in navigator);

const COPIED_NOTICE_MS = 2500;

type JoinCodeCardProps = {
  className: string;
  code: string;
  archived: boolean;
  /** "Yeni kod oluştur" (onayı ekran sorar). */
  onRegenerate: () => void;
  regenerating: boolean;
};

/** Katılım kodu: büyük ve aralıklı; kopyala, paylaş ve yeni kod oluştur. */
export function JoinCodeCard({
  className,
  code,
  archived,
  onRegenerate,
  regenerating,
}: JoinCodeCardProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const showNotice = (text: string) => {
    setNotice(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(null), COPIED_NOTICE_MS);
  };

  const handleCopy = async () => {
    const copied = await Clipboard.setStringAsync(code).catch(() => false);
    showNotice(copied ? 'Kod kopyalandı.' : 'Kopyalanamadı; kodu elle yazabilirsiniz.');
  };

  const handleShare = async () => {
    try {
      await Share.share({
        message: `"${className}" sınıfına katılmak için okumatik uygulamasında Profil > Sınıfa katıl bölümüne bu kodu yaz: ${code}`,
      });
    } catch {
      // Paylaşım penceresi kapatıldı ya da desteklenmiyor; kopyalama her zaman var.
    }
  };

  // Ekran okuyucu kodu harf harf okusun.
  const spokenCode = code.split('').join(' ');

  return (
    <Card style={styles.card}>
      <Eyebrow>KATILIM KODU</Eyebrow>
      <AppText
        variant="joinCode"
        selectable
        accessibilityLabel={`Katılım kodu: ${spokenCode}`}
        maxFontSizeMultiplier={1.3}>
        {formatJoinCode(code)}
      </AppText>
      <AppText variant="secondary" color={colors.textMuted}>
        {archived
          ? 'Sınıf arşivde: bu kodla yeni öğrenci katılamaz.'
          : 'Öğrenciler uygulamada Profil > Sınıfa katıl bölümüne bu kodu yazar.'}
      </AppText>
      <View style={styles.buttons}>
        <Button
          title="KOPYALA"
          accessibilityLabel="Kodu kopyala"
          variant="secondary"
          onPress={handleCopy}
          style={styles.button}
        />
        {CAN_SHARE ? (
          <Button
            title="PAYLAŞ"
            accessibilityLabel="Kodu paylaş"
            variant="secondary"
            onPress={handleShare}
            style={styles.button}
          />
        ) : null}
      </View>
      {notice ? (
        <AppText variant="secondary" color={colors.textMuted} accessibilityLiveRegion="polite">
          {notice}
        </AppText>
      ) : null}
      <TextLink
        title="Yeni kod oluştur"
        accessibilityRole="button"
        accessibilityHint="Eski kod çalışmaz hâle gelir"
        disabled={regenerating}
        onPress={onRegenerate}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  button: {
    flexGrow: 1,
    flexBasis: 120,
  },
});
