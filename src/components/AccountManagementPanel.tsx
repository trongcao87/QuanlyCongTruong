import React, { useMemo, useState } from 'react';
import {
  UserPlus,
  ShieldCheck,
  Search,
  SlidersHorizontal,
  Lock,
  Unlock,
  X,
  RotateCcw,
  Eye,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  ROLE_LABELS,
  phoneSchema,
  type ManagementAccount,
  type ManagementRole,
  type Permission,
  type Site,
  type UserRole,
} from '../shared/types';
import {
  PERMISSION_CATALOG,
  getDefaultPermissionsForRole,
  hasEffectivePermission,
} from '../shared/rbac';

interface AccountManagementPanelProps {
  currentUser: {
    uid: string;
    email?: string | null;
    role: UserRole;
    permissions?: Permission[];
  };
  sites: Site[];
  accounts: ManagementAccount[];
  onCreateAccount: (
    draft: Omit<ManagementAccount, 'id' | 'createdAtIso' | 'updatedAtIso'>
  ) => void;
  onUpdateAccount: (account: ManagementAccount) => void;
  onToggleAccountStatus: (accountId: string) => void;
  onImpersonateAccount: (account: ManagementAccount) => void;
}

const MANAGEMENT_ROLES: ManagementRole[] = [
  'ADMIN',
  'ACCOUNTANT',
  'COMMANDER',
  'ENGINEER',
  'TEAM_LEADER',
];

const PERMISSION_GROUPS: Array<'Vận hành' | 'Công & Lương' | 'Quản trị hệ thống'> = [
  'Vận hành',
  'Công & Lương',
  'Quản trị hệ thống',
];

function isCustomizedPermissions(role: ManagementRole, permissions: Permission[]): boolean {
  const defaults = new Set(getDefaultPermissionsForRole(role).filter((p) => p !== 'attendance:self'));
  const current = new Set(permissions.filter((p) => p !== 'attendance:self'));
  if (defaults.size !== current.size) return true;
  for (const p of current) {
    if (!defaults.has(p)) return true;
  }
  return false;
}

export const AccountManagementPanel: React.FC<AccountManagementPanelProps> = ({
  currentUser,
  sites,
  accounts,
  onCreateAccount,
  onUpdateAccount,
  onToggleAccountStatus,
  onImpersonateAccount,
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | ManagementRole>('ALL');
  const [siteFilter, setSiteFilter] = useState<string>('ALL');
  const [notice, setNotice] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<ManagementAccount | null>(null);
  const [fullName, setFullName] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<ManagementRole>('COMMANDER');
  const [status, setStatus] = useState<'ACTIVE' | 'LOCKED'>('ACTIVE');
  const [allSitesAccess, setAllSitesAccess] = useState(false);
  const [assignedSiteIds, setAssignedSiteIds] = useState<string[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const canManageAccounts = hasEffectivePermission(currentUser, 'accounts:manage');

  const stats = useMemo(() => {
    const adminCount = accounts.filter((a) => a.role === 'ADMIN').length;
    const managerCount = accounts.filter((a) => a.role !== 'ADMIN').length;
    const activeCount = accounts.filter((a) => a.status === 'ACTIVE').length;
    const multiSiteCount = accounts.filter(
      (a) => a.allSitesAccess || a.assignedSiteIds.length >= 2
    ).length;
    return { adminCount, managerCount, activeCount, multiSiteCount };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (roleFilter !== 'ALL' && acc.role !== roleFilter) return false;
      if (siteFilter !== 'ALL') {
        if (!acc.allSitesAccess && !acc.assignedSiteIds.includes(siteFilter)) return false;
      }
      if (!q) return true;
      return (
        acc.fullName.toLowerCase().includes(q) ||
        acc.employeeCode.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.phone.includes(q)
      );
    });
  }, [accounts, search, roleFilter, siteFilter]);

  const openCreateModal = () => {
    setEditingAccount(null);
    setFullName('');
    setEmployeeCode(`QL-${String(accounts.length + 10).padStart(3, '0')}`);
    setEmail('');
    setPhone('');
    setRole('COMMANDER');
    setStatus('ACTIVE');
    setAllSitesAccess(false);
    setAssignedSiteIds(sites[0] ? [sites[0].id] : []);
    setPermissions(getDefaultPermissionsForRole('COMMANDER'));
    setNote('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (account: ManagementAccount) => {
    setEditingAccount(account);
    setFullName(account.fullName);
    setEmployeeCode(account.employeeCode);
    setEmail(account.email);
    setPhone(account.phone);
    setRole(account.role);
    setStatus(account.status);
    setAllSitesAccess(account.allSitesAccess);
    setAssignedSiteIds(account.assignedSiteIds);
    setPermissions(account.permissions);
    setNote(account.note || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleRoleChangeInModal = (nextRole: ManagementRole) => {
    setRole(nextRole);
    setPermissions(getDefaultPermissionsForRole(nextRole));
    if (nextRole === 'ADMIN' || nextRole === 'ACCOUNTANT') {
      setAllSitesAccess(true);
      setAssignedSiteIds(sites.map((s) => s.id));
    } else if (allSitesAccess) {
      setAllSitesAccess(false);
      setAssignedSiteIds(sites[0] ? [sites[0].id] : []);
    }
  };

  const toggleSiteAssignment = (siteId: string) => {
    setAssignedSiteIds((prev) =>
      prev.includes(siteId) ? prev.filter((id) => id !== siteId) : [...prev, siteId]
    );
  };

  const togglePermission = (perm: Permission) => {
    setPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = fullName.trim();
    const trimmedCode = employeeCode.trim().toUpperCase();
    const trimmedEmail = email.trim().toLowerCase();

    if (trimmedName.length < 2) {
      setFormError('Họ và tên phải có ít nhất 2 ký tự.');
      return;
    }
    if (!/^[A-Z0-9_-]{2,32}$/.test(trimmedCode)) {
      setFormError('Mã nhân sự chỉ gồm chữ in hoa, số và dấu gạch ngang (ví dụ: AD-002, CH-005).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Địa chỉ email đăng nhập không hợp lệ.');
      return;
    }
    const phoneCheck = phoneSchema.safeParse(phone);
    if (!phoneCheck.success) {
      setFormError(phoneCheck.error.issues[0]?.message || 'Số điện thoại không hợp lệ.');
      return;
    }
    const effectiveSiteIds = allSitesAccess ? sites.map((s) => s.id) : assignedSiteIds;
    if (!allSitesAccess && effectiveSiteIds.length === 0) {
      setFormError('Vui lòng chọn ít nhất 1 công trình được phép quản lý hoặc bật truy cập toàn bộ công trình.');
      return;
    }

    const duplicateCode = accounts.some(
      (a) => a.employeeCode.toUpperCase() === trimmedCode && a.id !== editingAccount?.id
    );
    if (duplicateCode) {
      setFormError(`Mã nhân sự ${trimmedCode} đã tồn tại trong danh sách tài khoản.`);
      return;
    }

    // Preserve attendance:self if role is non-accountant or already included
    const normalizedPermissions = Array.from(new Set(permissions));

    if (editingAccount) {
      onUpdateAccount({
        ...editingAccount,
        employeeCode: trimmedCode,
        fullName: trimmedName,
        email: trimmedEmail,
        phone: phoneCheck.data,
        role,
        status,
        allSitesAccess,
        assignedSiteIds: effectiveSiteIds,
        permissions: normalizedPermissions,
        note: note.trim() || undefined,
        updatedAtIso: new Date().toISOString(),
      });
      setNotice(`Đã cập nhật thông tin & phân quyền cho tài khoản ${trimmedName} (${trimmedCode}).`);
    } else {
      onCreateAccount({
        employeeCode: trimmedCode,
        fullName: trimmedName,
        email: trimmedEmail,
        phone: phoneCheck.data,
        role,
        status,
        allSitesAccess,
        assignedSiteIds: effectiveSiteIds,
        permissions: normalizedPermissions,
        note: note.trim() || undefined,
      });
      setNotice(`Đã tạo tài khoản ${ROLE_LABELS[role]} cho ${trimmedName} (${trimmedCode}).`);
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Tài khoản Admin &amp; Phân quyền quản lý
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tạo mới tài khoản Admin, Kế toán, Chỉ huy trưởng, Kỹ sư, Tổ trưởng; gán phạm vi công trình và tùy chỉnh quyền chi tiết theo từng người.
          </p>
        </div>

        {canManageAccounts && (
          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[42px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>Tạo tài khoản quản lý</span>
          </button>
        )}
      </div>

      {!canManageAccounts && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-sm text-amber-800 dark:text-amber-300"
        >
          Tài khoản hiện tại không có quyền <strong>Tạo tài khoản &amp; Phân quyền quản trị</strong>. Bạn chỉ có thể xem danh sách.
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-300"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Đóng thông báo"
            className="text-emerald-700 dark:text-emerald-300 hover:opacity-75 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tổng tài khoản quản trị</p>
          <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
            {accounts.length}
          </p>
          <p className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-400">
            {stats.activeCount} đang hoạt động · {accounts.length - stats.activeCount} tạm khóa
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tài khoản Admin hệ thống</p>
          <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-[#0B4A7D] dark:text-sky-300">
            {stats.adminCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Quản trị cấu hình &amp; phân quyền
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Cấp quản lý công trình</p>
          <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
            {stats.managerCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Chỉ huy, Kế toán, Kỹ sư, Tổ trưởng
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Phạm vi đa công trình</p>
          <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
            {stats.multiSiteCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Được gán từ 2 công trình trở lên ({sites.length} công trình hiện có)
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <label htmlFor="mgmt-account-search" className="sr-only">
            Tìm tài khoản quản lý
          </label>
          <input
            id="mgmt-account-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo họ tên, mã NV, email hoặc SĐT..."
            className="w-full min-h-[42px] pl-10 pr-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>

        <select
          aria-label="Lọc theo cấp quản lý"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as 'ALL' | ManagementRole)}
          className="min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Tất cả cấp quản lý</option>
          {MANAGEMENT_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo phạm vi công trình"
          value={siteFilter}
          onChange={(e) => setSiteFilter(e.target.value)}
          className="min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          <option value="ALL">Tất cả công trình</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} · {s.name}
            </option>
          ))}
        </select>
      </div>

      {/* Management Accounts Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-3 px-3 font-semibold">Tài khoản</th>
                <th className="py-3 px-2.5 font-semibold whitespace-nowrap">Cấp quản lý</th>
                <th className="py-3 px-2.5 font-semibold whitespace-nowrap">Phạm vi công trình</th>
                <th className="py-3 px-2.5 font-semibold whitespace-nowrap">Phân quyền</th>
                <th className="py-3 px-2.5 font-semibold whitespace-nowrap">Trạng thái</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredAccounts.map((acc) => {
                const isSelf =
                  acc.id === currentUser.uid ||
                  (Boolean(currentUser.email) && acc.email.toLowerCase() === currentUser.email?.toLowerCase());
                const assignedLabels = acc.allSitesAccess
                  ? 'Toàn bộ công trình'
                  : sites
                      .filter((s) => acc.assignedSiteIds.includes(s.id))
                      .map((s) => s.code)
                      .join(', ') || 'Chưa gán';
                const visiblePermCount = acc.permissions.filter((p) => p !== 'attendance:self').length;
                const customized = isCustomizedPermissions(acc.role, acc.permissions);

                return (
                  <tr key={acc.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 shrink-0">
                          {acc.employeeCode}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[180px]">
                          {acc.fullName}
                        </span>
                      </div>
                      <div
                        title={`${acc.email} · ${acc.phone}`}
                        className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums max-w-[225px] truncate"
                      >
                        {acc.email} · {acc.phone}
                      </div>
                    </td>

                    <td className="py-3 px-2.5 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {ROLE_LABELS[acc.role]}
                    </td>

                    <td className="py-3 px-2.5 text-xs text-slate-700 dark:text-slate-300">
                      <div className="font-medium text-slate-900 dark:text-white whitespace-nowrap">
                        {assignedLabels}
                      </div>
                      {acc.note && (
                        <div
                          title={acc.note}
                          className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[165px] truncate"
                        >
                          {acc.note}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-2.5 text-xs whitespace-nowrap">
                      <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                        {visiblePermCount}/{PERMISSION_CATALOG.length} quyền
                      </div>
                      <div
                        className={`text-[11px] ${
                          customized
                            ? 'text-[#0B4A7D] dark:text-sky-400 font-medium'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {customized ? 'Đã tùy chỉnh riêng' : 'Mặc định theo vai trò'}
                      </div>
                    </td>

                    <td className="py-3 px-2.5 text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          acc.status === 'ACTIVE'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }
                      >
                        {acc.status === 'ACTIVE' ? 'Hoạt động' : 'Tạm khóa'}
                      </span>
                    </td>

                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onImpersonateAccount(acc);
                            setNotice(
                              `Đang xem giao diện với quyền của ${acc.fullName} (${ROLE_LABELS[acc.role]} · ${assignedLabels}).`
                            );
                          }}
                          disabled={acc.status === 'LOCKED'}
                          title="Kiểm thử giao diện với đúng phạm vi công trình và quyền của tài khoản này"
                          className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>Thử quyền</span>
                        </button>

                        {canManageAccounts && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(acc)}
                              className="min-h-[30px] px-2 rounded-lg border border-[#0B4A7D]/30 text-xs font-semibold text-[#0B4A7D] dark:text-sky-300 hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25 inline-flex items-center gap-1 transition-colors"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                              <span>Phân quyền</span>
                            </button>

                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => {
                                onToggleAccountStatus(acc.id);
                                setNotice(
                                  acc.status === 'ACTIVE'
                                    ? `Đã tạm khóa tài khoản ${acc.fullName}.`
                                    : `Đã mở khóa tài khoản ${acc.fullName}.`
                                );
                              }}
                              title={isSelf ? 'Không thể tự khóa tài khoản đang đăng nhập' : undefined}
                              className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 transition-colors"
                            >
                              {acc.status === 'ACTIVE' ? (
                                <>
                                  <Lock className="w-3.5 h-3.5 shrink-0" />
                                  <span>Khóa</span>
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                                  <span>Mở</span>
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredAccounts.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Không tìm thấy tài khoản quản lý nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE / EDIT & GRANULAR PERMISSIONS MODAL */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-modal-title"
        >
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400 shrink-0" />
                <h2 id="account-modal-title" className="text-lg font-bold text-slate-900 dark:text-white">
                  {editingAccount
                    ? `Phân quyền & Sửa tài khoản — ${editingAccount.fullName}`
                    : 'Tạo tài khoản Admin / Cấp quản lý mới'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Đóng hộp thoại tài khoản"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-5">
              {/* Basic Profile */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="acc-fullname" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Họ và tên
                  </label>
                  <input
                    id="acc-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ví dụ: Nguyễn Minh Đức"
                    className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="acc-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Mã nhân sự
                  </label>
                  <input
                    id="acc-code"
                    type="text"
                    required
                    value={employeeCode}
                    onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                    placeholder="AD-002 / CH-025"
                    className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="acc-email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email đăng nhập (Google Admin)
                  </label>
                  <input
                    id="acc-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="quanly@viethung.vn"
                    className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="acc-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Số điện thoại (10 số VN)
                  </label>
                  <input
                    id="acc-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0909123456"
                    className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="acc-role" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Cấp quản lý (Vai trò)
                  </label>
                  <select
                    id="acc-role"
                    value={role}
                    onChange={(e) => handleRoleChangeInModal(e.target.value as ManagementRole)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    {MANAGEMENT_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="acc-status" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Trạng thái tài khoản
                  </label>
                  <select
                    id="acc-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'LOCKED')}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  >
                    <option value="ACTIVE">Đang hoạt động</option>
                    <option value="LOCKED">Tạm khóa đăng nhập</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="acc-note" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ghi chú phân công (tùy chọn)
                </label>
                <input
                  id="acc-note"
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Ví dụ: Phụ trách nghiệm thu & duyệt tăng ca công trình CT-02"
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>

              {/* Multi-Site Scope Assignment */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Phạm vi công trình được phép quản lý
                </h3>

                <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allSitesAccess}
                    onChange={(e) => {
                      setAllSitesAccess(e.target.checked);
                      if (e.target.checked) {
                        setAssignedSiteIds(sites.map((s) => s.id));
                      }
                    }}
                    className="w-4 h-4 rounded border-slate-300 accent-[#0B4A7D]"
                  />
                  <span className="font-medium">
                    Truy cập toàn bộ công trình (bao gồm công trình mở mới sau này)
                  </span>
                </label>

                {!allSitesAccess && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {sites.map((s) => {
                      const checked = assignedSiteIds.includes(s.id);
                      return (
                        <label
                          key={s.id}
                          className={`p-3 rounded-xl border text-xs cursor-pointer flex items-start gap-2.5 transition-colors ${
                            checked
                              ? 'border-[#0B4A7D] bg-[#EBF4FB]/60 dark:bg-[#0B4A7D]/20'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSiteAssignment(s.id)}
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 accent-[#0B4A7D]"
                          />
                          <div className="min-w-0">
                            <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                              {s.code}
                            </div>
                            <div className="text-slate-600 dark:text-slate-300 truncate">{s.name}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Granular Per-Account Permissions */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Phân quyền chi tiết theo tài khoản
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Bật/tắt từng quyền cụ thể cho tài khoản này (ưu tiên cao hơn mặc định của vai trò).
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPermissions(getDefaultPermissionsForRole(role))}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Mặc định vai trò</span>
                  </button>
                </div>

                <div className="space-y-4">
                  {PERMISSION_GROUPS.map((group) => {
                    const groupItems = PERMISSION_CATALOG.filter((item) => item.group === group);
                    return (
                      <div key={group} className="space-y-2">
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {group}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {groupItems.map((item) => {
                            const checked = permissions.includes(item.id);
                            return (
                              <label
                                key={item.id}
                                className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition-colors ${
                                  checked
                                    ? 'border-[#0B4A7D]/60 bg-[#EBF4FB]/50 dark:bg-[#0B4A7D]/20'
                                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePermission(item.id)}
                                  className="mt-0.5 w-4 h-4 rounded border-slate-300 accent-[#0B4A7D]"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                                    {item.label}
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                    {item.description}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="text-sm rounded-lg px-3.5 py-2.5 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861]"
                >
                  {editingAccount ? 'Lưu phân quyền' : 'Tạo tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
