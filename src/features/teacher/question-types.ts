/**
 * Soru türlerinin öğretmene bir satırlık açıklaması (docs/yapay-zeka/02-egzersiz-katalogu.md §3).
 * Türün adı sunucudan (`label`) gelir; burada yalnızca ne ölçtüğü anlatılır.
 */
const EXPLANATIONS: Record<string, string> = {
  BILGI: 'Metinde açıkça yazanı bulma: kim, ne, nerede, ne zaman.',
  SIRALAMA: 'Olayları oluş sırasına koyma.',
  SOZCUK_ANLAMI: 'Bilmediği bir sözcüğün anlamını cümleden çıkarma.',
  NEDEN_SONUC: 'Bir olayın nedenini ya da sonucunu metinden çıkarma.',
  DUYGU_KARAKTER: 'Kahramanın ne hissettiğini ve nasıl biri olduğunu anlama.',
  ANA_FIKIR: 'Metnin bütününde anlatılmak isteneni bulma.',
  YARDIMCI_FIKIR: 'Ana fikri destekleyen düşünceleri ayırt etme.',
  BASLIK: 'Metnin konusuna en uygun başlığı seçme.',
  CUMLEDE_ANLAM: 'Mecaz, deyim, amaç-sonuç ve koşul anlamlarını çözme.',
  PARAGRAF_YAPISI: 'Paragrafın akışını görme: akışı bozan cümle, boşluk tamamlama.',
  SOZEL_MANTIK: 'Verilen bilgilerden mantıklı bir sonuç çıkarma.',
  GORSEL_OKUMA: 'Grafik, tablo ya da görseldeki bilgiyi okuma.',
  ONCULLU_YORUM: 'Öncüllü (I, II, III) yargıları metne göre değerlendirme.',
};

export function questionTypeExplanation(type: string): string | null {
  return EXPLANATIONS[type] ?? null;
}
