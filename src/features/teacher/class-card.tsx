import { StyleSheet, View } from 'react-native';

import { gradeLevelLabel } from './format';
import type { TeacherClass } from './types';

import { AppText } from '@/design/components/app-text';
import { Card } from '@/design/components/card';
import { Chip } from '@/design/components/chip';
import { UserIcon } from '@/design/icons';
import { colors } from '@/design/tokens';

/** Sınıflarım listesindeki kart: ad, üye sayısı, sınıf düzeyi; dokununca ayrıntı açılır. */
export function ClassCard({ item, onPress }: { item: TeacherClass; onPress: () => void }) {
  const grade = gradeLevelLabel(item.gradeLevel);
  const members = `${item.memberCount} öğrenci`;
  const label = [item.name, members, grade, item.archived ? 'arşivde' : null]
    .filter(Boolean)
    .join(', ');

  return (
    <Card onPress={onPress} accessibilityLabel={label} style={styles.card}>
      <AppText variant="heading" numberOfLines={2}>
        {item.name}
      </AppText>
      <View style={styles.meta}>
        <Chip label={members} icon={<UserIcon size={16} color={colors.textMuted} />} />
        {grade ? <Chip label={grade} /> : null}
        {item.archived ? <Chip label="Arşivde" /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 12,
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
