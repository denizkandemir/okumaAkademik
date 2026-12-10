const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

/** "7 Ara 2026" (Intl desteğine bağlı kalmadan; cihazın saat dilimiyle). */
export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** Katılım kodu okunaklı gösterilir: "KTP 4AA". */
export function formatJoinCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

/** "4. sınıf" ya da düzey verilmemişse `null`. */
export function gradeLevelLabel(gradeLevel: number | null): string | null {
  return gradeLevel == null ? null : `${gradeLevel}. sınıf`;
}

/** "YYYY-AA-GG" günü → "7 Ara" (saat dilimi kaydırmadan). */
export function formatDayKey(key: string): string {
  const [, month, day] = key.split('-').map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]}`;
}

/** Anlama 0-1 → "%67"; yoksa "—". */
export function formatPercent(value: number | null): string {
  return value == null ? '—' : `%${Math.round(value * 100)}`;
}

/** Dakikadaki kelime → "62 k/dk"; yoksa "—". */
export function formatWpm(value: number | null): string {
  return value == null ? '—' : `${Math.round(value)} k/dk`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Son etkinlikten bu yana geçen tam gün (cihazın takvim günüyle); hiç yoksa `null`. */
export function daysSince(iso: string | null, now: Date = new Date()): number | null {
  if (!iso) return null;
  const then = new Date(iso);
  const startOf = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((startOf(now) - startOf(then)) / DAY_MS);
}

/** "Bugün", "Dün", "5 gün önce", "Hiç girmedi". */
export function formatLastActivity(iso: string | null): string {
  const days = daysSince(iso);
  if (days == null) return 'Hiç girmedi';
  if (days <= 0) return 'Bugün';
  if (days === 1) return 'Dün';
  return `${days} gün önce`;
}

/** Bu kadar gündür etkin olmayan öğrenci listede soluk gösterilir. */
export const INACTIVE_DAYS = 7;

export function isInactive(iso: string | null): boolean {
  const days = daysSince(iso);
  return days == null || days >= INACTIVE_DAYS;
}

/**
 * İki dönem arasındaki fark: "+3", "−2 k/dk", "+5 puan" ya da "değişmedi". Anlama 0-1 olarak gelir,
 * fark yüzde puanıyla yazılır. Değerlerden biri yoksa `null`.
 */
export function formatChange(
  current: number | null,
  previous: number | null,
  unit: 'count' | 'wpm' | 'percent',
): string | null {
  if (current == null || previous == null) return null;
  const scale = unit === 'percent' ? 100 : 1;
  const diff = Math.round(current * scale) - Math.round(previous * scale);
  if (diff === 0) return 'değişmedi';
  const sign = diff > 0 ? '+' : '−';
  const suffix = unit === 'wpm' ? ' k/dk' : unit === 'percent' ? ' puan' : '';
  return `${sign}${Math.abs(diff)}${suffix}`;
}

/** Ödev durumunun Türkçe adı. */
export const STATUS_LABELS = {
  DONE: 'Bitti',
  STARTED: 'Başladı',
  NOT_STARTED: 'Başlamadı',
} as const;

const MONTHS_LONG = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];

/** "YYYY-AA-GG" günü → "15 Aralık". */
export function formatDayKeyLong(key: string): string {
  const [, month, day] = key.split('-').map(Number);
  return `${day} ${MONTHS_LONG[(month ?? 1) - 1]}`;
}
