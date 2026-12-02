import React, { useState } from 'react';
import { X, UserPlus } from 'lucide-react';
import type { Site, Team, UserRole, WorkerProfile } from '../shared/types';

interface Props {
  site: Site;
  teams: Team[];
  existingWorkers: WorkerProfile[];
  onClose: () => void;
  onSubmit: (worker: WorkerProfile) => void;
  /** Có giá trị = chế độ sửa thông tin nhân sự đã có. */
  initial?: WorkerProfile;
}

const FIELD =
  'w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm';
const LABEL = 'block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1';

const ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'WORKER', label: 'Công nhân' },
  { value: 'TEAM_LEADER', label: 'Tổ trưởng' },
  { value: 'ENGINEER', label: 'Kỹ sư / Giám sát' },
];

export const AddWorkerModal: React.FC<Props> = ({ site, teams, existingWorkers, onClose, onSubmit, initial }) => {
  const isEdit = Boolean(initial);
  const siteTeams = teams.filter((t) => t.siteId === site.id);
  const [code, setCode] = useState(initial?.employeeCode || '');
  const [fullName, setFullName] = useState(initial?.fullName || '');
  const [phone, setPhone] = useState(initial?.phone || '');
  const [role, setRole] = useState<UserRole>(initial?.role || 'WORKER');
  const [teamId, setTeamId] = useState(isEdit ? initial?.teamId || '' : siteTeams[0]?.id || '');
  const [trade, setTrade] = useState(initial?.trade || '');
  const [dailyRate, setDailyRate] = useState(initial ? String(initial.dailyRate) : '');
  const [dailyAllowance, setDailyAllowance] = useState(initial ? String(initial.dailyAllowance ?? 0) : '0');
  const [status, setStatus] = useState<'ACTIVE' | 'LOCKED'>(initial?.status || 'ACTIVE');
  const [error, setError] = useState<string | null>(null);
  // Vai trò ngoài nhóm cấp PIN (Admin, Kế toán, Chỉ huy…) đăng nhập bằng Google: giữ nguyên, không cho đổi.
  const roleLocked = Boolean(initial) && !ROLE_OPTIONS.some((o) => o.value === initial?.role);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    const cleanName = fullName.trim();
    const cleanPhone = phone.trim().replace(/[\s.-]/g, '').replace(/^\+84/, '0');
    const rate = Number(dailyRate);
    const allowance = Number(dailyAllowance || 0);

    if (!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(cleanCode)) return setError('Mã nhân sự gồm 2–20 ký tự chữ/số (VD: CN-101).');
    if (cleanName.length < 2 || cleanName.length > 100) return setError('Họ và tên phải từ 2 đến 100 ký tự.');
    if (!/^0\d{9}$/.test(cleanPhone)) return setError('Số điện thoại phải gồm đúng 10 chữ số, bắt đầu bằng 0.');
    if (!Number.isFinite(rate) || rate < 100000 || rate > 50000000) return setError('Đơn giá ngày công phải từ 100.000đ đến 50.000.000đ.');
    if (!Number.isFinite(allowance) || allowance < 0 || allowance > 10000000) return setError('Phụ cấp ngày không hợp lệ.');
    const others = existingWorkers.filter((w) => w.id !== initial?.id);
    if (others.some((w) => w.employeeCode.toUpperCase() === cleanCode)) {
      return setError(`Mã nhân sự ${cleanCode} đã tồn tại.`);
    }
    if (others.some((w) => w.phone === cleanPhone)) {
      return setError('Số điện thoại này đã thuộc một nhân sự khác (đăng nhập chỉ bằng SĐT nên không được trùng).');
    }

    if (initial) {
      const { teamId: _oldTeam, ...rest } = initial;
      onSubmit({
        ...rest,
        employeeCode: cleanCode,
        fullName: cleanName,
        role,
        ...(teamId ? { teamId } : {}),
        trade: trade.trim() || initial.trade,
        status,
        dailyRate: rate,
        dailyAllowance: allowance,
        phone: cleanPhone,
      });
      return;
    }

    onSubmit({
      id: `usr-man-${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now().toString().slice(-5)}`,
      employeeCode: cleanCode,
      fullName: cleanName,
      role,
      siteId: site.id,
      ...(teamId ? { teamId } : {}),
      trade: trade.trim() || 'Công nhân xây dựng',
      status: 'ACTIVE',
      dailyRate: rate,
      dailyAllowance: allowance,
      mustChangePin: false,
      deviceBound: false,
      phone: cleanPhone,
    });
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="add-worker-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60">
      <form onSubmit={submit} className="w-full max-w-lg max-h-[92vh] overflow-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 id="add-worker-title" className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400" /> {isEdit ? 'Sửa thông tin nhân sự' : 'Thêm nhân sự'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {isEdit
                ? 'Đổi số điện thoại sẽ cấp lại PIN mới cho nhân sự (PIN cũ hết hiệu lực).'
                : `Công trường ${site.code}. Hệ thống tự sinh mã PIN 6 số để nhân sự đăng nhập bằng số điện thoại.`}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="aw-code" className={LABEL}>Mã nhân sự</label>
            <input id="aw-code" className={FIELD} readOnly={isEdit} title={isEdit ? 'Mã nhân sự không đổi được sau khi tạo' : undefined} value={code} onChange={(e) => setCode(e.target.value)} placeholder="CN-101" />
          </div>
          <div>
            <label htmlFor="aw-role" className={LABEL}>Vai trò</label>
            <select id="aw-role" className={FIELD} value={role} disabled={roleLocked} onChange={(e) => setRole(e.target.value as UserRole)}>
              {roleLocked && <option value={role}>{role} (đăng nhập Google)</option>}
              {ROLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <label htmlFor="aw-name" className={LABEL}>Họ và tên</label>
            <input id="aw-name" className={FIELD} value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="aw-phone" className={LABEL}>Số điện thoại (đăng nhập)</label>
            <input id="aw-phone" type="tel" inputMode="tel" className={`${FIELD} font-mono`} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="09xxxxxxxx" />
          </div>
          <div>
            <label htmlFor="aw-team" className={LABEL}>Tổ đội</label>
            <select id="aw-team" className={FIELD} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">— Không thuộc tổ —</option>
              {siteTeams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="col-span-2">
            <label htmlFor="aw-trade" className={LABEL}>Bậc thợ / Chuyên môn</label>
            <input id="aw-trade" className={FIELD} value={trade} onChange={(e) => setTrade(e.target.value)} placeholder="Thợ cốp pha bậc 4" />
          </div>
          <div>
            <label htmlFor="aw-rate" className={LABEL}>Đơn giá ngày (đ)</label>
            <input id="aw-rate" type="number" inputMode="numeric" className={`${FIELD} font-mono`} value={dailyRate} onChange={(e) => setDailyRate(e.target.value)} />
          </div>
          <div>
            <label htmlFor="aw-allow" className={LABEL}>Phụ cấp ngày (đ)</label>
            <input id="aw-allow" type="number" inputMode="numeric" className={`${FIELD} font-mono`} value={dailyAllowance} onChange={(e) => setDailyAllowance(e.target.value)} />
          </div>

          {isEdit && (
            <div className="col-span-2">
              <label htmlFor="aw-status" className={LABEL}>Trạng thái</label>
              <select id="aw-status" className={FIELD} value={status} onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'LOCKED')}>
                <option value="ACTIVE">Hoạt động</option>
                <option value="LOCKED">Tạm khóa (không đăng nhập được)</option>
              </select>
            </div>
          )}

          {error && (
            <p role="alert" className="col-span-2 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 p-5 border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className="min-h-[42px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800">
            Hủy
          </button>
          <button type="submit" className="min-h-[42px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861]">
            {isEdit ? 'Lưu thay đổi' : 'Tạo và cấp PIN'}
          </button>
        </div>
      </form>
    </div>
  );
};
