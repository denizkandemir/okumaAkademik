/**
 * Yapay zekâya kişisel veri gitmez (docs/yapay-zeka/promptlar/A-kurallar.md). Girdiler yalnızca
 * görevlerin girdi şemalarıyla (src/ai/tasks.ts) kurulur: sınıf grubu, seviye ve sayılar. Bu koruma
 * ayrıca gönderilecek veride kullanıcının adı ya da kullanıcı adı geçiyor mu diye bakar.
 */

/** Çocuğun kendi yazdığı metnin (ör. özet) en fazla uzunluğu; yalnızca `acceptsChildText` görevlerinde. */
export const CHILD_TEXT_MAX_CHARS = 600;

export type PersonIdentity = { name: string; username: string };

/**
 * Türkçeye uygun karşılaştırma biçimi: tr-TR küçük harf, sonra ı → i ve birleşik nokta (İ'nin
 * varsayılan küçük harfi "i̇") silinir. Böylece "IŞIL", "Işıl", "ISIL" ve "işıl" aynı sayılır.
 */
export function foldTurkish(text: string): string {
  return text.toLocaleLowerCase('tr-TR').replaceAll('ı', 'i').replaceAll('̇', '');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `needle` metinde kelime olarak (önü ve arkası harf ya da rakam değilken) geçiyor mu? */
function containsWord(haystack: string, needle: string): boolean {
  if (!needle) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(needle)}(?![\\p{L}\\p{N}])`, 'u').test(
    haystack,
  );
}

/** Verideki bütün metinler (nesne anahtarları dahil), iç içe yapılar dahil. */
function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, inner]) => [key, ...collectStrings(inner)]);
  }
  return [];
}

/**
 * Veride kişinin adı ya da kullanıcı adı geçiyorsa hangisinin geçtiğini döner, geçmiyorsa null.
 * - Kullanıcı adı bütün olarak aranır ("demo.istanbul"); parçası ("istanbul") aranmaz, çünkü şehir
 *   adları içerikte geçer.
 * - Ad, kelime kelime aranır ("Ayşe Nur" → "ayşe", "nur"); tek harfli parçalar atlanır.
 * Tam kelime eşleşmesi kısa adların başka kelimelerin içinde yakalanmasını önler ("Ali" ≠ "alışveriş").
 */
export function findPersonalData(
  payload: unknown,
  person: PersonIdentity,
): 'name' | 'username' | null {
  const haystack = foldTurkish(collectStrings(payload).join('\n'));
  if (containsWord(haystack, foldTurkish(person.username.trim()))) return 'username';
  const nameParts = foldTurkish(person.name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part.length >= 2);
  if (nameParts.some((part) => containsWord(haystack, part))) return 'name';
  return null;
}
