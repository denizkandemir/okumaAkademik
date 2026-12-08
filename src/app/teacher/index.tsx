import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { Eyebrow } from '@/design/components/eyebrow';
import { StateView } from '@/design/components/state-view';
import { TextLink } from '@/design/components/text-link';
import { colors } from '@/design/tokens';
import { Mascot } from '@/features/mascot/mascot';
import { ClassCard } from '@/features/teacher/class-card';
import { NewClassForm } from '@/features/teacher/new-class-form';
import { TeacherScreen, useIsWide } from '@/features/teacher/teacher-screen';
import type { ClassListResponse } from '@/features/teacher/types';
import { useApiQuery } from '@/hooks/use-api-query';

/** Öğretmen: Sınıflarım. Liste, yeni sınıf formu ve ilk sınıftan önce boş durum (Pırıl). */
export default function TeacherClassesScreen() {
  const isWide = useIsWide();
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  // Sınıf ayrıntısında yapılan değişiklikler (ad, arşiv, üye) dönüşte görünsün.
  const { data, error, isLoading, refetch } = useApiQuery<ClassListResponse>(
    showArchived ? '/teacher/classes?archived=1' : '/teacher/classes',
    { refetchOnFocus: true },
  );

  const classes = data?.classes ?? [];
  const isEmpty = data !== undefined && classes.length === 0 && !showArchived;

  return (
    <TeacherScreen>
      <View style={[styles.head, isWide && styles.headWide]}>
        <View style={styles.headText}>
          <Eyebrow>ÖĞRETMEN PANELİ</Eyebrow>
          <AppText variant="title" accessibilityRole="header">
            Sınıflarım
          </AppText>
        </View>
        {!creating ? (
          <Button
            title="YENİ SINIF"
            accessibilityLabel="Yeni sınıf oluştur"
            fullWidth={!isWide}
            onPress={() => setCreating(true)}
          />
        ) : null}
      </View>

      {creating ? (
        <NewClassForm
          onCancel={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            // Kodu hemen paylaşabilsin diye yeni sınıfın ayrıntısı açılır.
            router.push(`/teacher/class/${created.id}`);
          }}
        />
      ) : null}

      <StateView
        isLoading={isLoading}
        error={data ? undefined : error}
        onRetry={refetch}
        loadingLabel="Sınıflar yükleniyor…"
        mascot={false}
      />

      {isEmpty && !creating ? (
        <Card style={styles.empty}>
          <Mascot pose="wave" size={120} decorative />
          <AppText variant="heading" align="center">
            Henüz sınıfınız yok
          </AppText>
          <AppText color={colors.textMuted} align="center">
            Bir sınıf oluşturun; her sınıfın 6 karakterlik bir katılım kodu olur. Öğrencileriniz
            uygulamada Profil &gt; Sınıfa katıl bölümüne bu kodu yazarak katılır.
          </AppText>
        </Card>
      ) : null}

      {classes.length > 0 ? (
        <View style={styles.grid}>
          {classes.map((item) => (
            <View key={item.id} style={isWide ? styles.cellWide : styles.cell}>
              <ClassCard item={item} onPress={() => router.push(`/teacher/class/${item.id}`)} />
            </View>
          ))}
        </View>
      ) : null}

      {data && (classes.length > 0 || showArchived) ? (
        <TextLink
          title={showArchived ? 'Arşivlenen sınıfları gizle' : 'Arşivlenen sınıfları göster'}
          accessibilityRole="button"
          onPress={() => setShowArchived((value) => !value)}
        />
      ) : null}
    </TeacherScreen>
  );
}

const styles = StyleSheet.create({
  head: {
    gap: 16,
  },
  headWide: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  headText: {
    gap: 8,
  },
  empty: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 24,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  cell: {
    width: '100%',
  },
  // İki sütun: aradaki 16 dp boşlukla birlikte satıra sığar; tek kalan kart yarım genişlikte kalır.
  cellWide: {
    width: '48.5%',
  },
});
