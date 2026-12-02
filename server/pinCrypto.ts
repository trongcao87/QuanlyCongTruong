import crypto from 'crypto';

export const WEAK_PINS = new Set([
  '000000', '111111', '222222', '333333', '444444',
  '555555', '666666', '777777', '888888', '999999',
  '123456', '654321', '123123', '012345', '234567', '345678', '456789', '567890',
]);

export function isWeakPin(pin: string): boolean {
  if (WEAK_PINS.has(pin)) return true;
  if (/^(\d)\1{5}$/.test(pin)) return true;
  // dãy tăng/giảm liên tiếp
  const d = pin.split('').map(Number);
  const asc = d.every((v, i) => i === 0 || v === (d[i - 1] + 1) % 10);
  const desc = d.every((v, i) => i === 0 || v === (d[i - 1] + 9) % 10);
  return asc || desc;
}

/** Sinh PIN 6 số ngẫu nhiên bằng CSPRNG, loại PIN yếu. */
export function generatePin(): string {
  for (let i = 0; i < 100; i += 1) {
    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    if (!isWeakPin(pin)) return pin;
  }
  return '482917';
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(pin, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}
