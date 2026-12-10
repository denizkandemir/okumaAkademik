import { StyleSheet, View } from 'react-native';

import type { ProgressStatus } from './types';

import { AppText } from '@/design/components/app-text';
import { CheckIcon, ClockIcon } from '@/design/icons';
import { colors } from '@/design/tokens';

/**
 * Ödev durumunun ikonu: bitti (tik), başladı (saat), başlamadı (çizgi). Yalnız görseldir; durum
 * metni satırın ekran okuyucu etiketinde verilir.
 */
export function StatusIcon({ status }: { status: ProgressStatus }) {
  return (
    <View style={styles.box} importantForAccessibility="no-hide-descendants">
      {status === 'DONE' ? (
        <CheckIcon size={20} color={colors.node.done.lip} strokeWidth={3} />
      ) : status === 'STARTED' ? (
        <ClockIcon size={20} color={colors.accent} />
      ) : (
        <AppText variant="bodyStrong" color={colors.textMuted}>
          —
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
