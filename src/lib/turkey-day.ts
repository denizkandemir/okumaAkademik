/**
 * Türkiye günü (Europe/Istanbul). Türkiye 2016'dan beri yaz saati uygulamıyor, saat dilimi sabit
 * UTC+3; cihazın saat diliminden bağımsız hesaplanır (sunucudaki `APP_TIME_ZONE` ile aynı gün).
 */
const OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 1 Ocak 1970'ten bu yana geçen Türkiye günü sayısı. */
export function turkeyDayNumber(date: Date): number {
  return Math.floor((date.getTime() + OFFSET_MS) / DAY_MS);
}

/** Türkiye günü, ör. "2026-11-02". */
export function turkeyDayKey(date: Date): string {
  return new Date(turkeyDayNumber(date) * DAY_MS).toISOString().slice(0, 10);
}

/** "YYYY-AA-GG" gününe `days` gün ekler (eksi olabilir). */
export function addDays(key: string, days: number): string {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** `from` gününden `to` gününe kaç gün var (to önceyse eksi). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}
