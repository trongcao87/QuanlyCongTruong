import type { WorkerProfile } from '../shared/types';
import { isWeakPinClient } from './pinRules';
import { roleGetsPin, type IssuedCredential } from './workerCredentials';

/**
 * Kho PIN dành cho BẢN DEMO: nằm trong bộ nhớ trình duyệt (cùng vòng đời với dữ liệu mẫu),
 * để người xem thử trọn luồng "Thêm nhân sự → nhận PIN → công nhân đăng nhập → chấm công".
 * Bản dùng thật lưu PIN băm trên Firestore (xem server/workerAuth.ts).
 */
interface DemoCredential {
  workerId: string;
  phone: string;
  pin: string;
}

const store = new Map<string, DemoCredential>(); // key = số điện thoại

function randomPin(): string {
  for (let i = 0; i < 100; i += 1) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const pin = String(buf[0] % 1_000_000).padStart(6, '0');
    if (!isWeakPinClient(pin)) return pin;
  }
  return '482917';
}

export function issueDemoCredentials(
  workers: Array<Pick<WorkerProfile, 'id' | 'phone' | 'fullName' | 'role'>>,
  reissue = false
): IssuedCredential[] {
  return workers.map((w) => {
    const base = { workerId: w.id, fullName: w.fullName, phone: w.phone || '' };
    if (!roleGetsPin(w.role)) return { ...base, status: 'ROLE_NO_PIN' as const };
    if (!/^0\d{9}$/.test(base.phone)) return { ...base, status: 'INVALID_PHONE' as const };
    const owner = store.get(base.phone);
    if (owner && owner.workerId !== w.id) return { ...base, status: 'PHONE_TAKEN' as const };
    if (owner && !reissue) return { ...base, status: 'EXISTS' as const };
    const pin = randomPin();
    store.set(base.phone, { workerId: w.id, phone: base.phone, pin });
    return { ...base, status: 'ISSUED' as const, pin };
  });
}

/** PIN đang dùng của nhân sự (bản demo). Nhân sự mẫu có sẵn dùng PIN thử nghiệm chung. */
export function getDemoPin(workerId: string): string {
  for (const rec of store.values()) if (rec.workerId === workerId) return rec.pin;
  return '246810';
}

/** Thu hồi PIN của nhân sự (khi xóa, hoặc trước khi đổi số điện thoại). */
export function removeDemoCredential(workerId: string): void {
  for (const [phone, rec] of store.entries()) if (rec.workerId === workerId) store.delete(phone);
}

export function findDemoCredential(phone: string, pin: string): DemoCredential | null {
  const rec = store.get(phone);
  return rec && rec.pin === pin ? rec : null;
}
