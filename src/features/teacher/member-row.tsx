import { StyleSheet, View } from 'react-native';

import { formatShortDate } from './format';
import type { ClassMember } from './types';

import { AppText } from '@/design/components/app-text';
import { IconButton } from '@/design/components/icon-button';
import { CloseIcon } from '@/design/icons';
import { colors } from '@/design/tokens';

/** Üye listesi satırı: ad, kullanıcı adı, sınıf, katılma ve son okuma tarihi; sağda çıkar düğmesi. */
export function MemberRow({ member, onRemove }: { member: ClassMember; onRemove: () => void }) {
  const lastRead = member.lastReadAt ? formatShortDate(member.lastReadAt) : 'Henüz okumadı';
  const details = [
    member.grade != null ? `${member.grade}. sınıf` : null,
    `Katıldı: ${formatShortDate(member.joinedAt)}`,
    `Son okuma: ${lastRead}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.row}>
      <View style={styles.text} accessible accessibilityLabel={`${member.name}. ${details}`}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {member.name}{' '}
          <AppText variant="secondary" color={colors.textMuted}>
            @{member.username}
          </AppText>
        </AppText>
        <AppText variant="secondary" color={colors.textMuted}>
          {details}
        </AppText>
      </View>
      <IconButton
        accessibilityLabel={`${member.name} adlı öğrenciyi sınıftan çıkar`}
        onPress={onRemove}>
        <CloseIcon size={20} color={colors.textMuted} />
      </IconButton>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});
