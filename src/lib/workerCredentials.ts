import { auth } from './firebase';
import type { WorkerProfile } from '../shared/types';

export type IssueStatus = 'ISSUED' | 'EXISTS' | 'ROLE_NO_PIN' | 'PHONE_TAKEN' | 'INVALID_PHONE';

export interface IssuedCredential {
  workerId: string;
  fullName: string;
  phone: string;
  status: IssueStatus;
  pin?: string;
}

/** Vai nào được cấp PIN (khớp server): Công nhân, Tổ trưởng, Kỹ sư. */
export const PIN_ROLES = ['WORKER', 'TEAM_LEADER', 'ENGINEER'] as const;

export function roleGetsPin(role: string): boolean {
  return (PIN_ROLES as readonly string[]).includes(role);
}

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  ISSUED: 'Đã cấp PIN',
  EXISTS: 'Đã có tài khoản (giữ PIN cũ)',
  ROLE_NO_PIN: 'Vai trò quản lý — dùng đăng nhập Google',
  PHONE_TAKEN: 'SĐT đã thuộc tài khoản khác',
  INVALID_PHONE: 'SĐT không hợp lệ',
};

async function adminFetch<T>(path: string, body: unknown): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Cần đăng nhập Google (Admin) để cấp hoặc quản lý PIN công nhân.');
  }
  const token = await user.getIdToken();
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { message?: string }).message || 'Máy chủ từ chối yêu cầu.');
  return data as T;
}

export async function issueWorkerCredentials(
  workers: Array<Pick<WorkerProfile, 'id' | 'phone' | 'fullName' | 'role' | 'siteId' | 'teamId'>>,
  reissue = false
): Promise<IssuedCredential[]> {
  const payload = workers
    .filter((w) => w.phone)
    .map((w) => ({
      id: w.id,
      phone: w.phone as string,
      fullName: w.fullName,
      role: w.role,
      siteId: w.siteId,
      teamId: w.teamId ?? null,
    }));
  if (payload.length === 0) return [];
  const out: IssuedCredential[] = [];
  // server giới hạn 500 người/lần
  for (let i = 0; i < payload.length; i += 400) {
    const data = await adminFetch<{ results: IssuedCredential[] }>(
      '/api/v1/admin/worker-credentials/issue',
      { workers: payload.slice(i, i + 400), reissue }
    );
    out.push(...data.results);
  }
  return out;
}

export async function resetWorkerDevice(workerId: string): Promise<void> {
  await adminFetch('/api/v1/admin/worker-credentials/reset-device', { workerId });
}

export async function setWorkerCredentialActive(workerId: string, active: boolean): Promise<void> {
  await adminFetch('/api/v1/admin/worker-credentials/set-active', { workerId, active });
}

export function buildCredentialsCsv(rows: IssuedCredential[]): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = ['Họ và tên,Số điện thoại,Mã PIN,Trạng thái'];
  for (const r of rows) {
    lines.push([esc(r.fullName), esc(r.phone), esc(r.pin || ''), esc(ISSUE_STATUS_LABELS[r.status])].join(','));
  }
  // BOM để Excel đọc đúng tiếng Việt
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildShareMessage(row: IssuedCredential, appUrl: string): string {
  return `Chào ${row.fullName}, tài khoản chấm công Công trường ảo của bạn:\nLink: ${appUrl}\nSĐT đăng nhập: ${row.phone}\nMã PIN: ${row.pin}\nKhông chia sẻ mã PIN cho người khác.`;
}
