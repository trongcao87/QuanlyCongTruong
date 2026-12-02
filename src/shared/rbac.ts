import type { Permission, UserRole } from './types';

export type { Permission };

export interface PermissionCatalogItem {
  id: Permission;
  label: string;
  description: string;
  group: 'Vận hành' | 'Công & Lương' | 'Quản trị hệ thống';
}

export const PERMISSION_CATALOG: PermissionCatalogItem[] = [
  {
    id: 'web_admin:access',
    label: 'Truy cập cổng Web Admin',
    description: 'Mở giao diện quản trị công trình trên trình duyệt máy tính.',
    group: 'Vận hành',
  },
  {
    id: 'team:live_view',
    label: 'Xem quân số & tổ đội',
    description: 'Theo dõi danh sách nhân sự, tổ đội và tình trạng có mặt.',
    group: 'Vận hành',
  },
  {
    id: 'approval:level1',
    label: 'Duyệt đơn cấp 1',
    description: 'Xác nhận sơ bộ giải trình, nghỉ phép của công nhân trong tổ.',
    group: 'Vận hành',
  },
  {
    id: 'approval:final',
    label: 'Duyệt cuối đơn từ & Lệnh tăng ca',
    description: 'Tạo, duyệt hoặc từ chối lệnh tăng ca và đơn từ cấp công trình.',
    group: 'Vận hành',
  },
  {
    id: 'timesheet:view',
    label: 'Xem bảng công tháng',
    description: 'Tra cứu bảng tổng hợp công theo ngày và theo công nhân.',
    group: 'Công & Lương',
  },
  {
    id: 'timesheet:edit_lock',
    label: 'Chỉnh sửa & Chốt bảng công',
    description: 'Điều chỉnh ngày công có lý do và khóa kỳ công hàng tháng.',
    group: 'Công & Lương',
  },
  {
    id: 'payroll:manage',
    label: 'Quản lý lương, đơn giá & Hệ số tăng ca',
    description: 'Cấu hình đơn giá ngày, đơn giá tăng ca riêng và hệ số 150%/200%/300%.',
    group: 'Công & Lương',
  },
  {
    id: 'documents:pii_view',
    label: 'Xem dữ liệu nhạy cảm (PII)',
    description: 'Xem số điện thoại, thông tin CCCD, tài khoản ngân hàng công nhân.',
    group: 'Công & Lương',
  },
  {
    id: 'sites:configure',
    label: 'Quản lý & Tạo mới công trình',
    description: 'Thêm công trình mới, cấu hình vùng GPS và phân công chỉ huy trưởng.',
    group: 'Quản trị hệ thống',
  },
  {
    id: 'holidays:configure',
    label: 'Cấu hình danh mục ngày lễ',
    description: 'Cập nhật lịch nghỉ lễ, Tết và ngày làm bù trong năm.',
    group: 'Quản trị hệ thống',
  },
  {
    id: 'audit:view',
    label: 'Xem nhật ký hoạt động hệ thống',
    description: 'Tra cứu lịch sử thao tác bất biến của toàn hệ thống.',
    group: 'Quản trị hệ thống',
  },
  {
    id: 'accounts:manage',
    label: 'Tạo tài khoản & Phân quyền quản trị',
    description: 'Thêm tài khoản Admin/Quản lý, gán công trình và tùy chỉnh quyền chi tiết.',
    group: 'Quản trị hệ thống',
  },
];

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  WORKER: new Set<Permission>(['attendance:self']),
  TEAM_LEADER: new Set<Permission>(['attendance:self', 'team:live_view', 'approval:level1']),
  ENGINEER: new Set<Permission>([
    'attendance:self',
    'team:live_view',
    'approval:level1',
    'timesheet:view',
    'web_admin:access',
  ]),
  COMMANDER: new Set<Permission>([
    'attendance:self',
    'team:live_view',
    'approval:level1',
    'approval:final',
    'timesheet:view',
    'timesheet:edit_lock',
    'web_admin:access',
  ]),
  ACCOUNTANT: new Set<Permission>([
    'timesheet:view',
    'payroll:manage',
    'documents:pii_view',
    'holidays:configure',
    'audit:view',
    'web_admin:access',
  ]),
  ADMIN: new Set<Permission>([
    'attendance:self',
    'team:live_view',
    'approval:level1',
    'approval:final',
    'timesheet:view',
    'timesheet:edit_lock',
    'payroll:manage',
    'documents:pii_view',
    'sites:configure',
    'holidays:configure',
    'audit:view',
    'accounts:manage',
    'web_admin:access',
  ]),
};

export function getDefaultPermissionsForRole(role: UserRole): Permission[] {
  return Array.from(ROLE_PERMISSIONS[role]);
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

/**
 * Checks effective permission for a session/account, honoring per-account
 * granular permission overrides when present.
 */
export function hasEffectivePermission(
  actor: { role: UserRole; permissions?: readonly Permission[] | null },
  permission: Permission
): boolean {
  if (actor.permissions) {
    return actor.permissions.includes(permission);
  }
  return ROLE_PERMISSIONS[actor.role].has(permission);
}

/**
 * Scope rule (Section 2 + Multi-Site Account Assignment):
 * - If allSitesAccess === true -> access all sites
 * - If assignedSiteIds is provided -> access listed sites only
 * - Fallback by role: ADMIN and ACCOUNTANT see all sites; others see assigned siteId
 */
export function canAccessSite(
  actor: {
    role: UserRole;
    siteId?: string | null;
    allSitesAccess?: boolean;
    assignedSiteIds?: readonly string[];
  },
  targetSiteId: string
): boolean {
  if (actor.allSitesAccess === true) {
    return true;
  }
  if (actor.assignedSiteIds && actor.assignedSiteIds.length > 0) {
    return actor.assignedSiteIds.includes(targetSiteId);
  }
  if (actor.allSitesAccess === false) {
    return false;
  }
  if (actor.role === 'ADMIN' || actor.role === 'ACCOUNTANT') {
    return true;
  }
  return Boolean(actor.siteId && actor.siteId === targetSiteId);
}

/**
 * Team visibility rule (Section 2 & 3.1 M-13):
 * Team leaders and engineers see the extra "Tổ của tôi" mobile tab.
 */
export function hasTeamTab(role: UserRole): boolean {
  return role === 'TEAM_LEADER' || role === 'ENGINEER' || role === 'COMMANDER' || role === 'ADMIN';
}

export function canViewWorkerPii(
  actor: { id: string; role: UserRole; permissions?: readonly Permission[] | null },
  targetWorkerId: string
): boolean {
  if (actor.id === targetWorkerId) return true;
  return hasEffectivePermission(actor, 'documents:pii_view');
}

export function normalizeVietnamesePhone(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s.-]/g, '').replace(/^\+84/, '0');
  return /^0\d{9}$/.test(cleaned) ? cleaned : null;
}

export function maskCccd(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return '***';
  return `${digits.slice(0, 3)}******${digits.slice(-3)}`;
}

export function maskBankAccount(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}
