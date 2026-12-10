import { StyleSheet, View } from 'react-native';

import { formatDayKey, formatPercent } from './format';
import type { Assignment, AssignmentSummary, ClassAssignmentsResponse } from './types';

import { AppText } from '@/design/components/app-text';
import { Button } from '@/design/components/button';
import { Card } from '@/design/components/card';
import { colors } from '@/design/tokens';
import { Mascot } from '@/features/mascot/mascot';

/** Ödevin listede görünen adı: başlığı yoksa hikâyelerin adları. */
export function assignmentName(assignment: Pick<Assignment, 'title' | 'lessons'>): string {
  return assignment.title ?? assignment.lessons.map((lesson) => lesson.title).join(', ');
}

type AssignmentsTabProps = {
  data: ClassAssignmentsResponse;
  /** Arşivdeki sınıfa yeni ödev verilmez. */
  canCreate: boolean;
  onNew: () => void;
  onOpen: (assignmentId: string) => void;
};

/** Sınıfın Ödevler bölümü: etkin ve geçmiş ödevler, bitiren / başlayan / başlamayan sayılarıyla. */
export function AssignmentsTab({ data, canCreate, onNew, onOpen }: AssignmentsTabProps) {
  const newButton = canCreate ? (
    <Button title="YENİ ÖDEV" accessibilityLabel="Yeni ödev ver" onPress={onNew} />
  ) : null;

  if (data.active.length === 0 && data.past.length === 0) {
    return (
      <Card style={[styles.card, styles.empty]}>
        <Mascot pose="wave" size={96} decorative />
        <AppText color={colors.textMuted} align="center">
          Bu sınıfa henüz ödev vermediniz. Verdiğiniz hikâye ödevleri ve kimin bitirdiği burada
          görünür.
        </AppText>
        {newButton}
      </Card>
    );
  }

  return (
    <View style={styles.list}>
      {newButton}
      <Section
        title="Etkin ödevler"
        items={data.active}
        empty="Şu an etkin ödev yok."
        onOpen={onOpen}
      />
      {data.past.length > 0 ? (
        <Section title="Geçmiş ödevler" items={data.past} empty="" onOpen={onOpen} />
      ) : null}
    </View>
  );
}

function Section({
  title,
  items,
  empty,
  onOpen,
}: {
  title: string;
  items: AssignmentSummary[];
  empty: string;
  onOpen: (assignmentId: string) => void;
}) {
  return (
    <View style={styles.list}>
      <AppText variant="heading" accessibilityRole="header">
        {`${title} (${items.length})`}
      </AppText>
      {items.length === 0 ? <AppText color={colors.textMuted}>{empty}</AppText> : null}
      {items.map((item) => (
        <AssignmentRow key={item.id} item={item} onPress={() => onOpen(item.id)} />
      ))}
    </View>
  );
}

function AssignmentRow({ item, onPress }: { item: AssignmentSummary; onPress: () => void }) {
  const name = assignmentName(item);
  const meta = [
    `Son gün ${formatDayKey(item.dueOn)}`,
    `${item.lessons.length} hikâye`,
    item.wholeClass ? `bütün sınıf (${item.studentCount})` : `${item.studentCount} öğrenci`,
  ].join(' · ');
  const counts = `${item.counts.done} bitirdi · ${item.counts.started} başladı · ${item.counts.notStarted} başlamadı`;
  const comprehension = `Ödevdeki anlama ${formatPercent(item.comprehension)}`;

  return (
    <Card
      style={styles.card}
      onPress={onPress}
      accessibilityLabel={`${name}. ${meta}. ${counts}. ${comprehension}. Ayrıntıyı aç`}>
      <AppText variant="bodyStrong" numberOfLines={2}>
        {name}
      </AppText>
      <AppText variant="secondary" color={colors.textMuted}>
        {meta}
      </AppText>
      <AppText variant="secondary">{counts}</AppText>
      <AppText variant="secondary" color={colors.textMuted}>
        {comprehension}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 12,
  },
  card: {
    gap: 4,
  },
  empty: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 24,
  },
});
