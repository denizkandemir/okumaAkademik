import { Stack } from 'expo-router';

/** Öğretmen alanı (Ö0). Her ekran kendi üst çubuğunu çizer (TeacherScreen). */
export default function TeacherLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
