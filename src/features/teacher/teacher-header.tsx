import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { ConfirmDialog } from '@/design/components/confirm-dialog';
import { colors, radius, size, type } from '@/design/tokens';
import { useAuth } from '@/features/auth/auth-context';

/**
 * Öğretmen alanının üst çubuğu: solda logo ve "Öğretmen"; sağda öğretmenin adı ve baş harfi.
 * Ada dokununca menü açılır: Ayarlar ve Çıkış yap (onaylı). Öğrencinin seri ve lokumu burada yoktur.
 */
export function TeacherHeader() {
  const { user, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const name = user?.name ?? '';
  const initial = name.trim().charAt(0).toLocaleUpperCase('tr-TR') || '?';

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setConfirmSignOut(false);
    await signOut();
  };

  return (
    <View style={styles.bar}>
      <View style={styles.brandRow}>
        <Text
          style={[type.brand, styles.brand]}
          maxFontSizeMultiplier={1.3}
          accessibilityRole="header"
          accessibilityLabel="okumatik öğretmen">
          oku<Text style={styles.brandAccent}>matik</Text>
        </Text>
        <AppText variant="eyebrow" color={colors.eyebrow} maxFontSizeMultiplier={1.3}>
          ÖĞRETMEN
        </AppText>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Menü, ${name}`}
        accessibilityState={{ expanded: menuOpen }}
        onPress={() => setMenuOpen(true)}
        style={({ pressed }) => [styles.account, pressed && styles.pressed]}>
        <AppText variant="bodyStrong" numberOfLines={1} style={styles.name}>
          {name}
        </AppText>
        <View style={styles.avatar}>
          <AppText variant="bodyStrong" color={colors.avatar.text} maxFontSizeMultiplier={1.3}>
            {initial}
          </AppText>
        </View>
      </Pressable>

      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}>
        <Pressable
          style={styles.backdrop}
          accessibilityLabel="Menüyü kapat"
          onPress={() => setMenuOpen(false)}>
          <View style={[styles.menu, { marginTop: insets.top + size.header }]}>
            <AppText variant="heading" numberOfLines={1}>
              {name}
            </AppText>
            <Button
              title="AYARLAR"
              accessibilityLabel="Ayarlar"
              variant="secondary"
              onPress={() => {
                setMenuOpen(false);
                router.push('/teacher/settings');
              }}
            />
            <Button
              title="ÇIKIŞ YAP"
              accessibilityLabel="Çıkış yap"
              variant="secondary"
              loading={signingOut}
              onPress={() => {
                setMenuOpen(false);
                setConfirmSignOut(true);
              }}
            />
          </View>
        </Pressable>
      </Modal>

      <ConfirmDialog
        visible={confirmSignOut}
        mascot={false}
        title="Çıkış yapılsın mı?"
        message="Yeniden girmek için kullanıcı adınız ve şifreniz gerekir."
        stayLabel="VAZGEÇ"
        leaveLabel="ÇIKIŞ YAP"
        onStay={() => setConfirmSignOut(false)}
        onLeave={() => void handleSignOut()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: size.header,
    paddingHorizontal: 20,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
  },
  brand: {
    color: colors.text,
  },
  brandAccent: {
    color: colors.logoAccent,
  },
  account: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: size.touch,
    paddingLeft: 8,
    borderRadius: radius.button,
  },
  pressed: {
    opacity: 0.7,
  },
  name: {
    flexShrink: 1,
  },
  avatar: {
    width: size.avatar,
    height: size.avatar,
    borderRadius: size.avatar / 2,
    backgroundColor: colors.avatar.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
    alignItems: 'flex-end',
    paddingHorizontal: 16,
  },
  menu: {
    width: 260,
    maxWidth: '100%',
    gap: 12,
    padding: 16,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
});
