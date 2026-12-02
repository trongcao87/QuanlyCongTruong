/** Quy tắc PIN yếu (khớp server/pinCrypto.ts). */
export function isWeakPinClient(pin: string): boolean {
  if (/^(\d)\1{5}$/.test(pin)) return true;
  const d = pin.split('').map(Number);
  const asc = d.every((v, i) => i === 0 || v === (d[i - 1] + 1) % 10);
  const desc = d.every((v, i) => i === 0 || v === (d[i - 1] + 9) % 10);
  return asc || desc || pin === '123456' || pin === '654321' || pin === '123123';
}
