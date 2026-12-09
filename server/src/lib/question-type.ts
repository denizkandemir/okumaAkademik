import { QuestionType } from '../generated/prisma/enums.js';

/**
 * Soru türlerinin panelde gösterilen Türkçe adları (docs/yapay-zeka/02-egzersiz-katalogu.md §3).
 * API türü anahtarıyla (ör. `ANA_FIKIR`) birlikte bu adı döner; dönüşüm yalnızca burada yapılır.
 */
export const QUESTION_TYPE_LABELS = {
  [QuestionType.BILGI]: 'Bilgi',
  [QuestionType.SIRALAMA]: 'Sıralama',
  [QuestionType.SOZCUK_ANLAMI]: 'Sözcük anlamı',
  [QuestionType.NEDEN_SONUC]: 'Neden-sonuç',
  [QuestionType.DUYGU_KARAKTER]: 'Duygu ve karakter',
  [QuestionType.ANA_FIKIR]: 'Ana fikir',
  [QuestionType.YARDIMCI_FIKIR]: 'Yardımcı fikir',
  [QuestionType.BASLIK]: 'Başlık',
  [QuestionType.CUMLEDE_ANLAM]: 'Cümlede anlam',
  [QuestionType.PARAGRAF_YAPISI]: 'Paragraf yapısı',
  [QuestionType.SOZEL_MANTIK]: 'Sözel mantık',
  [QuestionType.GORSEL_OKUMA]: 'Görsel okuma',
  [QuestionType.ONCULLU_YORUM]: 'Öncüllü yorum',
} as const satisfies Record<QuestionType, string>;

export function toQuestionTypeLabel(type: QuestionType): string {
  return QUESTION_TYPE_LABELS[type];
}
