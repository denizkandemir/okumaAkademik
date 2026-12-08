import { randomInt } from 'node:crypto';

/**
 * Sınıf katılım kodu: 6 karakter, büyük harf ve rakam. Birbirine benzeyen karakterler yoktur
 * (0/O, 1/I/L). Veritabanındaki `classes_join_code_format_check` ile aynı küme.
 */
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_LENGTH = 6;

export function generateJoinCode(): string {
  let code = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) {
    code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  }
  return code;
}

/** Öğrencinin yazdığı kodu karşılaştırılabilir hâle getirir: büyük harf, boşluk ve tire yok. */
export function normalizeJoinCode(input: string): string {
  return input.replace(/[\s-]+/g, '').toLocaleUpperCase('en-US');
}
