import { StyleSheet, View } from 'react-native';

import { AppText } from '@/design/components/app-text';
import { colors, radius } from '@/design/tokens';

/** Yumuşak uyarı etiketi (ör. "aceleyle", "7+ gündür yok"); ekran okuyucu satırın etiketiyle okur. */
export function WarnTag({ text }: { text: string }) {
  return (
    <View style={styles.tag}>
      <AppText variant="secondary" color={colors.feedback.wrong.text}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    paddingHorizontal: 8,
    borderRadius: radius.tag,
    backgroundColor: colors.feedback.wrong.background,
  },
});
