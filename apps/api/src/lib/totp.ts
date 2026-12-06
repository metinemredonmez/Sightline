// Kaynak: Ornis Atlas (aynı yazarın deposu), RFC 6238 TOTP. Dış bağımlılık yok.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * TOTP (RFC 6238, HMAC-SHA1, 30 sn, 6 hane) — Google/Microsoft Authenticator ile uyumlu.
 * Dış kütüphane kullanılmaz; doğrulama sabit zamanlı karşılaştırma ile yapılır.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_PERIOD = 30;
export const TOTP_DIGITS = 6;

export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Geçersiz base32 karakteri.');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 160 bit rastgele sır (RFC 4226 önerisi) */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function timeStep(now: number = Date.now()): number {
  return Math.floor(now / 1000 / TOTP_PERIOD);
}

/** RFC 4226 HOTP; RFC test vektörleri için hane sayısı değiştirilebilir. */
export function hotp(secret: Buffer, counter: number, digits = TOTP_DIGITS): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', secret).update(message).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary = ((hmac[offset]! & 0x7f) << 24) | (hmac[offset + 1]! << 16) | (hmac[offset + 2]! << 8) | hmac[offset + 3]!;
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totp(secretBase32: string, step: number = timeStep()): string {
  return hotp(base32Decode(secretBase32), step);
}

/**
 * Kodu doğrular; telefon saat kayması için ±1 adım (±30 sn) kabul edilir.
 * Aynı veya daha eski bir adım tekrar kullanılamaz (ele geçirilen kodun tekrar oynatılması).
 * Başarılıysa kullanılan adımı döner; sonraki doğrulamada `lastStep` olarak verilmelidir.
 */
export function verifyTotp(secretBase32: string, code: string, options: { now?: number; lastStep?: number | null } = {}): number | null {
  const normalized = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(normalized)) return null;
  const secret = base32Decode(secretBase32);
  const current = timeStep(options.now);
  let matched: number | null = null;
  // Tüm pencere her zaman hesaplanır: eşleşen adım yanıt süresinden anlaşılmasın.
  for (const step of [current - 1, current, current + 1]) {
    const expected = Buffer.from(hotp(secret, step));
    if (timingSafeEqual(expected, Buffer.from(normalized)) && matched === null) matched = step;
  }
  if (matched === null) return null;
  if (options.lastStep !== null && options.lastStep !== undefined && matched <= options.lastStep) return null;
  return matched;
}

/** Doğrulayıcı uygulamaların QR kodunda okuduğu adres */
export function otpauthUri(issuer: string, account: string, secretBase32: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({ secret: secretBase32, issuer, algorithm: 'SHA1', digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD) });
  return `otpauth://totp/${label}?${params}`;
}

// ---- Yedek kodlar ---------------------------------------------------------

/** "K7Q2M-9XWPA" biçiminde, karışabilecek karakterler (0/O, 1/I) çıkarılmış 50 bit kod */
const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateBackupCode(): string {
  const bytes = randomBytes(10);
  const chars = [...bytes].map((b) => BACKUP_ALPHABET[b % BACKUP_ALPHABET.length]).join('');
  return `${chars.slice(0, 5)}-${chars.slice(5)}`;
}

/** Kullanıcının yazdığı yedek kodu karşılaştırma biçimine getirir; biçim dışıysa null. */
export function normalizeBackupCode(input: string): string | null {
  const clean = input.toUpperCase().replace(/[\s-]/g, '');
  if (clean.length !== 10 || ![...clean].every((c) => BACKUP_ALPHABET.includes(c))) return null;
  return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}
