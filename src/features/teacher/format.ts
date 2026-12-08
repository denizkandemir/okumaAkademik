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
