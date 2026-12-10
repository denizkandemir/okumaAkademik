import { Modal, ScrollView, StyleSheet, View } from 'react-native';

import { JoinCodeCard } from './join-code-card';
import type { TeacherClass } from './types';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { IconButton } from '@/design/components/icon-button';
import { TextField } from '@/design/components/text-field';
import { CloseIcon } from '@/design/icons';
import { colors, radius } from '@/design/tokens';

type ClassSettingsDialogProps = {
  visible: boolean;
  item: TeacherClass;
  name: string;
  nameError?: string;
  busy: boolean;
  onChangeName: (value: string) => void;
  onRename: () => void;
  /** Onay isteyen işlemler: ekran pencereyi kapatıp onay penceresini açar. */
  onRegenerate: () => void;
  onArchive: () => void;
  onClose: () => void;
};

/**
 * Katılım kodu ve sınıf ayarları (Ö0'daki kartlar): sınıf ekranının başlığındaki düğmeyle açılır.
 * Android geri tuşu ve arka plan kapatır.
 */
export function ClassSettingsDialog({
  visible,
  item,
  name,
  nameError,
  busy,
  onChangeName,
  onRename,
  onRegenerate,
  onArchive,
  onClose,
}: ClassSettingsDialogProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <View style={styles.header}>
            <AppText variant="heading" accessibilityRole="header" style={styles.title}>
              Katılım kodu ve ayarlar
            </AppText>
            <IconButton accessibilityLabel="Kapat" onPress={onClose}>
              <CloseIcon size={20} />
            </IconButton>
          </View>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <JoinCodeCard
              className={item.name}
              code={item.joinCode}
              archived={item.archived}
              regenerating={busy}
              onRegenerate={onRegenerate}
            />
            <Card style={styles.card}>
              <AppText variant="heading" accessibilityRole="header">
                Sınıf ayarları
              </AppText>
              <TextField
                label="Sınıfın adı"
                maxLength={40}
                value={name}
                onChangeText={onChangeName}
                error={nameError}
                returnKeyType="done"
                onSubmitEditing={onRename}
              />
              <Button
                title="ADI KAYDET"
                accessibilityLabel="Sınıfın adını kaydet"
                onPress={onRename}
                disabled={busy || name.trim() === item.name}
              />
              <Button
                title={item.archived ? 'ARŞİVDEN ÇIKAR' : 'SINIFI ARŞİVLE'}
                accessibilityLabel={item.archived ? 'Sınıfı arşivden çıkar' : 'Sınıfı arşivle'}
                variant="secondary"
                disabled={busy}
                onPress={onArchive}
              />
            </Card>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  dialog: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '100%',
    backgroundColor: colors.background,
    borderRadius: radius.sheet,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    paddingTop: 12,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  title: {
    flex: 1,
  },
  content: {
    gap: 16,
    padding: 18,
  },
  card: {
    gap: 12,
  },
});
