import { Pressable, StyleSheet, View } from 'react-native';

import { formatChange, formatPercent, formatWpm } from './format';
import { questionTypeExplanation } from './question-types';
import type { ClassSummaryResponse, QuestionTypeResult } from './types';

import { AppText } from '@/design/components/app-text';
import { Card } from '@/design/components/card';
import { StatTile } from '@/design/components/stat-tile';
import { colors, size } from '@/design/tokens';
import { Mascot } from '@/features/mascot/mascot';

type SummaryTabProps = {
  summary: ClassSummaryResponse;
  isWide: boolean;
  onOpenStudent: (userId: string) => void;
};

/**
 * Sınıfın Özet bölümü: dönemin sayıları (önceki döneme göre farkıyla), en zayıf üç soru türü ve
 * dönemde hiç girmeyenler. Hız her zaman anlamayla aynı kartta.
 */
export function SummaryTab({ summary, isWide, onOpenStudent }: SummaryTabProps) {
  const { current, previous, memberCount } = summary;
  const versus = summary.period === 'week' ? 'geçen haftaya göre' : 'geçen aya göre';
  const periodName = summary.period === 'week' ? 'bu hafta' : 'bu ay';

  if (memberCount === 0) {
    return (
      <EmptyCard text="Sınıfta henüz öğrenci yok. Katılım kodunu öğrencilerinizle paylaşın; okumaya başladıklarında özet burada görünür." />
    );
  }
  if (
    current.activeCount === 0 &&
    current.textsRead === 0 &&
    current.inactiveCount === memberCount
  ) {
    return (
      <EmptyCard
        text={`Öğrencileriniz ${periodName} henüz okuma ya da egzersiz yapmadı. İlk okumalar geldikçe sayılar burada görünür.`}
      />
    );
  }

  const note = (change: string | null) => (change ? `${versus}: ${change}` : undefined);
  const speedChange = formatChange(current.medianWpm, previous.medianWpm, 'wpm');
  const comprehensionChange = formatChange(
    current.comprehension,
    previous.comprehension,
    'percent',
  );
  const speedNote = [speedChange, comprehensionChange && `anlama ${comprehensionChange}`]
    .filter(Boolean)
    .join(', ');

  const tiles = (
    <View style={styles.tiles}>
      <StatTile
        style={styles.tile}
        value={`${current.activeCount}/${memberCount}`}
        label="aktif öğrenci"
        note={note(formatChange(current.activeCount, previous.activeCount, 'count'))}
      />
      <StatTile
        style={styles.tile}
        value={Math.round(current.readMinutes)}
        label="dakika okuma"
        note={note(formatChange(current.readMinutes, previous.readMinutes, 'count'))}
      />
      <StatTile
        style={styles.tile}
        value={current.textsRead}
        label="biten hikâye"
        note={note(formatChange(current.textsRead, previous.textsRead, 'count'))}
      />
      <StatTile
        style={styles.tile}
        value={current.rushedCount}
        label="aceleyle okuma"
        note={note(formatChange(current.rushedCount, previous.rushedCount, 'count'))}
      />
      {/* Hız tek başına gösterilmez: ortanca hız ve ortalama anlama aynı kartta. */}
      <StatTile
        style={styles.wideTile}
        value={`${formatWpm(current.medianWpm)} · ${formatPercent(current.comprehension)}`}
        label="ortanca okuma hızı · ortalama anlama"
        note={speedNote ? `${versus}: ${speedNote}` : undefined}
      />
    </View>
  );

  const details = (
    <>
      <WeakestTypes types={current.weakestTypes} />
      <Card style={styles.card}>
        <AppText variant="heading" accessibilityRole="header">
          {`${summary.period === 'week' ? 'Bu hafta' : 'Bu ay'} hiç girmeyenler (${current.inactive.length})`}
        </AppText>
        {current.inactive.length === 0 ? (
          <AppText color={colors.textMuted}>
            Herkes en az bir kez okudu ya da egzersiz yaptı.
          </AppText>
        ) : (
          current.inactive.map((student) => (
            <Pressable
              key={student.id}
              accessibilityRole="button"
              accessibilityLabel={`${student.name}, ayrıntıyı aç`}
              onPress={() => onOpenStudent(student.id)}
              style={({ pressed }) => [styles.nameRow, pressed && styles.pressed]}>
              <AppText>{student.name}</AppText>
            </Pressable>
          ))
        )}
      </Card>
    </>
  );

  return (
    <View style={[styles.columns, isWide && styles.columnsWide]}>
      <View style={[styles.column, isWide && styles.flex]}>{tiles}</View>
      <View style={[styles.column, isWide && styles.flex]}>{details}</View>
    </View>
  );
}

/** En düşük ilk deneme oranlı üç soru türü, bir satırlık açıklamasıyla. */
function WeakestTypes({ types }: { types: QuestionTypeResult[] }) {
  return (
    <Card style={styles.card}>
      <AppText variant="heading" accessibilityRole="header">
        En çok zorlanılan soru türleri
      </AppText>
      {types.length === 0 ? (
        <AppText color={colors.textMuted}>
          Bu dönemde en az 5 cevabı olan soru türü yok. Okumalar arttıkça burada görünür.
        </AppText>
      ) : (
        types.map((item) => {
          const explanation = questionTypeExplanation(item.type);
          return (
            <View
              key={item.type}
              style={styles.typeRow}
              accessible
              accessibilityLabel={`${item.label}: ilk denemede ${formatPercent(item.rate)} doğru, ${item.answered} cevap. ${explanation ?? ''}`}>
              <View style={styles.typeHead}>
                <AppText variant="bodyStrong" style={styles.flex}>
                  {item.label}
                </AppText>
                <AppText variant="bodyStrong" color={colors.accent}>
                  {formatPercent(item.rate)}
                </AppText>
              </View>
              <AppText variant="secondary" color={colors.textMuted}>
                {`İlk denemede ${item.firstTryCorrect}/${item.answered} doğru.`}
                {explanation ? ` ${explanation}` : ''}
              </AppText>
            </View>
          );
        })
      )}
    </Card>
  );
}

function EmptyCard({ text }: { text: string }) {
  return (
    <Card style={[styles.card, styles.empty]}>
      <Mascot pose="wave" size={96} decorative />
      <AppText color={colors.textMuted} align="center">
        {text}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  columns: {
    gap: 16,
  },
  columnsWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  column: {
    gap: 16,
  },
  // Yalnızca yan yana iken; dar ekranda kaydırılan içerikte flex yüksekliği sıfırlayabilir.
  flex: {
    flex: 1,
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  tile: {
    flexBasis: '40%',
    flexGrow: 1,
  },
  wideTile: {
    flexBasis: '100%',
  },
  card: {
    gap: 12,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  typeRow: {
    gap: 2,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  typeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nameRow: {
    minHeight: size.touch,
    justifyContent: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  pressed: {
    opacity: 0.7,
  },
});
