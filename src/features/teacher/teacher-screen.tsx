import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';

import { TeacherHeader } from './teacher-header';

import { Screen } from '@/design/components/screen';
import { size } from '@/design/tokens';

/** Geniş ekran (tablet yatay, bilgisayar): öğretmen alanında iki sütun. */
export function useIsWide(): boolean {
  return useWindowDimensions().width >= size.panelTwoColumn;
}

/** Öğretmen ekranlarının kabı: öğretmen üst çubuğu ve geniş ekranda daha geniş içerik. */
export function TeacherScreen({ children }: { children: ReactNode }) {
  return (
    <Screen header={<TeacherHeader />} contentStyle={styles.content}>
      {children}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    maxWidth: size.maxPanelWidth,
  },
});
