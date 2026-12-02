import { z } from 'zod';

export type UserRole =
  | 'WORKER'
  | 'ENGINEER'
  | 'TEAM_LEADER'
  | 'COMMANDER'
  | 'ACCOUNTANT'
  | 'ADMIN';

export type ManagementRole = Exclude<UserRole, 'WORKER'>;

export type Permission =
  | 'attendance:self'
  | 'team:live_view'
  | 'approval:level1'
  | 'approval:final'
  | 'timesheet:view'
  | 'timesheet:edit_lock'
  | 'payroll:manage'
  | 'documents:pii_view'
  | 'sites:configure'
  | 'holidays:configure'
  | 'audit:view'
  | 'accounts:manage'
  | 'web_admin:access';

export interface ManagementAccount {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  role: ManagementRole;
  status: 'ACTIVE' | 'LOCKED';
  allSitesAccess: boolean;
  assignedSiteIds: string[];
  permissions: Permission[];
  note?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export type WorkspaceMode = 'admin' | 'mobile';

export interface Company {
  id: string;
  name: string;
  taxCode: string;
  timezone: string;
}

export interface Site {
  id: string;
  companyId: string;
  code: string;
  name: string;
  investor: string;
  address: string;
  status: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  startDate: string;
  endDate: string;
  commanderUserId: string;
  shiftTemplateId: string;
  centerLat: number;
  centerLng: number;
  radiusM: number;
  toleranceM: number;
}

export interface ShiftTemplate {
  id: string;
  name: string;
  amIn: string;
  amOut: string;
  pmIn: string;
  pmOut: string;
  lateToleranceMin: number;
  earlyToleranceMin: number;
  otStart: string;
  absenceWarnWorkerMin: number;
  absenceAlertCommanderMin: number;
  absenceExplainThresholdMin: number;
}

export interface Team {
  id: string;
  siteId: string;
  name: string;
  leaderUserId: string;
  tradeFocus: string;
}

export interface WorkerProfile {
  id: string;
  ownerUid?: string;
  employeeCode: string;
  fullName: string;
  role: UserRole;
  siteId: string;
  teamId?: string;
  trade: string;
  status: 'ACTIVE' | 'LOCKED';
  dailyRate: number;
  dailyAllowance: number;
  customOtHourlyRate?: number | null;
  mustChangePin: boolean;
  deviceBound: boolean;
  // Optional isolated PII (only shown to owner / Admin / Accountant)
  phone?: string;
  address?: string;
  cccdMasked?: string;
  bankAccountMasked?: string;
}

export type OtDayType = 'WEEKDAY' | 'WEEKEND' | 'HOLIDAY';
export type OtOrderStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface OtRatePolicy {
  id: string;
  siteId: string;
  hoursPerWorkday: number;
  roundUnitMinutes: number;
  weekdayMultiplier: number;
  weekendMultiplier: number;
  holidayMultiplier: number;
}

export interface OtOrder {
  id: string;
  siteId: string;
  teamId?: string;
  workerId: string;
  date: string;
  fromTime: string;
  toTime: string;
  dayType: OtDayType;
  reason: string;
  status: OtOrderStatus;
  approvedByName?: string;
  createdAtIso: string;
}

export const OT_DAY_TYPE_LABELS: Record<OtDayType, string> = {
  WEEKDAY: 'Ngày thường',
  WEEKEND: 'Ngày nghỉ tuần',
  HOLIDAY: 'Ngày lễ, Tết',
};

export interface HolidayRecord {
  id: string;
  date: string;
  name: string;
  type: 'HOLIDAY' | 'COMPENSATORY' | 'MAKEUP_WORKDAY';
  scopeSiteId?: string;
  year: number;
  note?: string;
}

export interface ConsentRecord {
  id: string;
  userId: string;
  purpose: string;
  version: string;
  accepted: boolean;
  acceptedAtIso: string;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
  siteId?: string;
  atIso: string;
}

export interface ServerTimeInfo {
  isoUtc: string;
  timezone: string;
  dateStr: string;
  timeStr: string;
  epochMs: number;
}

// ---------------------------------------------------------------------------
// Sprint 1: Geofencing (MapLibre + Turf + VN-2000), 4-Slot Attendance & Excel Import
// ---------------------------------------------------------------------------
export type SiteZoneType = 'WORK' | 'CAMP' | 'YARD';
export type SiteZoneShape = 'POLYGON' | 'CIRCLE';

export interface SiteZone {
  id: string;
  siteId: string;
  name: string;
  zoneType: SiteZoneType;
  shape: SiteZoneShape;
  /** Array of [lng, lat] coordinates for polygon ring (closed or open) */
  polygonCoords?: Array<[number, number]>;
  centerLat: number;
  centerLng: number;
  radiusM: number;
  toleranceM: number;
  areaM2: number;
  perimeterM: number;
  version: number;
  status: 'DRAFT' | 'ACTIVE';
  effectiveFrom: string;
}

export type AttendanceSlot = 'AM_IN' | 'AM_OUT' | 'PM_IN' | 'PM_OUT';
export type AttendanceSource = 'AUTO_GPS' | 'ONE_TAP' | 'OFFLINE_SYNC';
export type AttendanceDaySymbol = 'X' | 'X/2' | 'P' | 'L' | 'KL' | 'V' | '?' | 'TC';
export type AttendanceDayStatus = 'AUTO_OK' | 'NEED_EXPLAIN' | 'CONFIRMED' | 'LOCKED';

export interface GpsFix {
  lat: number;
  lng: number;
  accuracyM: number;
  isMocked: boolean;
  capturedAtMs: number;
}

export interface AttendanceEvent {
  id: string;
  clientEventId: string;
  siteId: string;
  workerId: string;
  workerName: string;
  date: string; // YYYY-MM-DD (Asia/Ho_Chi_Minh)
  slot: AttendanceSlot;
  timeStr: string; // HH:mm
  source: AttendanceSource;
  lat: number;
  lng: number;
  accuracyM: number;
  distanceToEdgeM: number;
  insideZone: boolean;
  insideTolerance: boolean;
  isMocked: boolean;
  selfieDataUrl?: string;
  note?: string;
  synced: boolean;
  recordedAtIso: string;
}

export interface PresenceGapRecord {
  id: string;
  siteId: string;
  workerId: string;
  date: string;
  durationMin: number;
  severity: 'WARN_WORKER' | 'ALERT_COMMANDER' | 'EXPLAIN_REQUIRED';
  startedAtIso: string;
}

export interface AttendanceDaySummary {
  date: string;
  symbol: AttendanceDaySymbol;
  status: AttendanceDayStatus;
  workUnits: number; // 0 .. 1.0 in 0.125 increments
  lateMinutes: number;
  earlyMinutes: number;
  absenceGapMinutes: number;
  absenceDeductionUnits: number;
  missingSlots: AttendanceSlot[];
  outsideZoneEvents: number;
  slots: Record<AttendanceSlot, AttendanceEvent | null>;
  reasons: string[];
}

export interface WageRateSegment {
  effectiveFrom: string; // YYYY-MM-DD
  dailyRate: number;
  dailyAllowance: number;
}

export interface ImportBatchRecord {
  id: string;
  siteId: string;
  fileName: string;
  importedByName: string;
  createdCount: number;
  updatedCount: number;
  errorCount: number;
  skippedCount: number;
  createdAtIso: string;
  expiresUndoAtIso: string;
  reverted: boolean;
  /** Snapshot of workers array before this batch for 24h undo */
  previousWorkersSnapshot: WorkerProfile[];
}

export const ATTENDANCE_SLOT_LABELS: Record<AttendanceSlot, string> = {
  AM_IN: 'Vào ca sáng',
  AM_OUT: 'Ra về trưa',
  PM_IN: 'Vào ca chiều',
  PM_OUT: 'Ra về chiều',
};

// ---------------------------------------------------------------------------
// Sprint 2: Live Realtime Map, 2-Level Approvals, Leave Balances & Notifications
// ---------------------------------------------------------------------------
export type LivePresenceState =
  | 'IN_ZONE'
  | 'TOLERANCE'
  | 'OUT_OF_ZONE'
  | 'GPS_LOST'
  | 'NOT_ARRIVED';

export interface WorkerLocationPin {
  workerId: string;
  workerName: string;
  employeeCode: string;
  role: UserRole;
  siteId: string;
  teamId?: string;
  trade: string;
  lat: number;
  lng: number;
  accuracyM: number;
  distanceToEdgeM: number;
  presenceState: LivePresenceState;
  lastUpdatedIso: string;
  minutesSinceUpdate: number;
  batteryPct?: number;
  note?: string;
}

export type ApprovalWorkflowStatus =
  | 'PENDING_L1'
  | 'APPROVED_L1'
  | 'APPROVED_FINAL'
  | 'REJECTED';

export type ExplanationCategory =
  | 'FORGOT_PUNCH'
  | 'GPS_SIGNAL_LOSS'
  | 'OUTSIDE_ERRAND'
  | 'DEVICE_ISSUE'
  | 'WEATHER_SAFETY';

export interface ExplanationRequest {
  id: string;
  siteId: string;
  teamId?: string;
  workerId: string;
  workerName: string;
  employeeCode: string;
  date: string; // YYYY-MM-DD
  missingSlot?: AttendanceSlot | null;
  category: ExplanationCategory;
  reasonTemplate: string;
  detail: string;
  requestedTimeStr?: string; // e.g., '17:05' for missing PM_OUT
  photoDataUrl?: string;
  voiceNoteLabel?: string; // e.g., 'Ghi âm hiện trường (0:14)'
  status: ApprovalWorkflowStatus;
  level1ByName?: string;
  level1AtIso?: string;
  level1Note?: string;
  finalByName?: string;
  finalAtIso?: string;
  finalNote?: string;
  rejectReason?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export type LeaveType = 'ANNUAL_PAID' | 'UNPAID' | 'SICK_PAID';

export interface LeaveRequest {
  id: string;
  siteId: string;
  teamId?: string;
  workerId: string;
  workerName: string;
  employeeCode: string;
  leaveType: LeaveType;
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
  halfDay?: 'FULL' | 'AM' | 'PM';
  totalDays: number; // 0.5, 1, 2, ...
  reason: string;
  status: ApprovalWorkflowStatus;
  level1ByName?: string;
  level1AtIso?: string;
  level1Note?: string;
  finalByName?: string;
  finalAtIso?: string;
  finalNote?: string;
  rejectReason?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface LeaveBalance {
  workerId: string;
  year: number;
  annualEntitlementDays: number; // default 12 per BLLĐ 2019
  usedDays: number;
  pendingDays: number;
}

export type AppNotificationCategory =
  | 'APPROVAL'
  | 'ABSENCE_ALERT'
  | 'OT_ORDER'
  | 'ATTENDANCE'
  | 'SYSTEM';

export interface AppNotification {
  id: string;
  siteId: string;
  targetUserId: string; // workerId or 'ALL_SITE'
  title: string;
  body: string;
  category: AppNotificationCategory;
  read: boolean;
  createdAtIso: string;
  relatedEntityId?: string;
}

export const LIVE_PRESENCE_LABELS: Record<LivePresenceState, string> = {
  IN_ZONE: 'Đang trong vùng',
  TOLERANCE: 'Mép sai số (±30m)',
  OUT_OF_ZONE: 'Ngoài vùng / Rời vị trí',
  GPS_LOST: 'Mất GPS > 30 phút',
  NOT_ARRIVED: 'Chưa chấm công',
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalWorkflowStatus, string> = {
  PENDING_L1: 'Chờ Tổ trưởng (Cấp 1)',
  APPROVED_L1: 'Chờ Chỉ huy (Duyệt cuối)',
  APPROVED_FINAL: 'Đã duyệt hoàn tất',
  REJECTED: 'Từ chối',
};

export const EXPLANATION_REASON_TEMPLATES: Array<{
  category: ExplanationCategory;
  label: string;
}> = [
  { category: 'FORGOT_PUNCH', label: 'Quên chấm công khi tăng tốc đổ bê tông / nghiệm thu' },
  { category: 'GPS_SIGNAL_LOSS', label: 'Khu vực hầm / tầng kín mất sóng GPS cục bộ' },
  { category: 'OUTSIDE_ERRAND', label: 'Ra ngoài mua vật tư / nhận hàng theo lệnh Chỉ huy' },
  { category: 'DEVICE_ISSUE', label: 'Điện thoại hết pin hoặc lỗi ứng dụng tại hiện trường' },
  { category: 'WEATHER_SAFETY', label: 'Mưa lớn / sự cố an toàn phải sơ tán khỏi khu thi công' },
];

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  ANNUAL_PAID: 'Nghỉ phép năm (hưởng lương · P)',
  UNPAID: 'Nghỉ không lương (KL)',
  SICK_PAID: 'Nghỉ ốm / Việc riêng có giấy tờ (P)',
};

// ---------------------------------------------------------------------------
// Sprint 3: Monthly Timesheet Matrix (W-08), Wage History, Adjustments & Payroll (W-09/W-10/M-11)
// ---------------------------------------------------------------------------
export interface WageRateHistoryEntry {
  id: string;
  workerId: string;
  siteId: string;
  effectiveFrom: string; // YYYY-MM-DD
  dailyRate: number;
  dailyAllowance: number;
  customOtHourlyRate?: number | null;
  note?: string;
  createdByName: string;
  createdAtIso: string;
}

export interface TimesheetOverride {
  id: string;
  siteId: string;
  workerId: string;
  date: string; // YYYY-MM-DD
  symbol: AttendanceDaySymbol;
  workUnits: number; // 0 .. 1.0
  reason: string;
  editedByName: string;
  editedAtIso: string;
}

export type PayrollAdjustmentType = 'ALLOWANCE' | 'BONUS' | 'ADVANCE' | 'DEDUCTION';

export interface PayrollAdjustment {
  id: string;
  siteId: string;
  workerId: string;
  monthKey: string; // YYYY-MM
  type: PayrollAdjustmentType;
  title: string;
  amount: number; // always positive VND; sign determined by type
  date: string; // YYYY-MM-DD
  note?: string;
  createdByName: string;
  createdAtIso: string;
}

export type PayrollPeriodStatus = 'OPEN' | 'LOCKED';

export interface PayrollPeriodRecord {
  id: string; // `${siteId}_${monthKey}`
  siteId: string;
  monthKey: string; // YYYY-MM
  status: PayrollPeriodStatus;
  lockedByName?: string;
  lockedAtIso?: string;
  unlockedByName?: string;
  unlockedAtIso?: string;
  unlockReason?: string;
  updatedAtIso: string;
}

export interface TimesheetCell {
  date: string;
  dayNum: number;
  isSunday: boolean;
  isFuture: boolean;
  holiday?: HolidayRecord;
  summary: AttendanceDaySummary;
  override?: TimesheetOverride;
  approvedOtHours: number;
}

export interface WorkerTimesheetRow {
  worker: WorkerProfile;
  teamName: string;
  cells: TimesheetCell[];
  totalWorkUnits: number; // X + X/2 + TC + P + L paid units
  actualWorkedUnits: number; // physically worked units (X, X/2, TC)
  paidLeaveUnits: number; // P
  holidayUnits: number; // L
  unpaidLeaveDays: number; // KL
  absentDays: number; // V
  unresolvedCount: number; // ? or NEED_EXPLAIN
  approvedOtHours: number;
  overrideCount: number;
}

export interface WorkerPayrollSegment {
  effectiveFrom: string;
  fromDate: string;
  toDate: string;
  dailyRate: number;
  dailyAllowance: number;
  workUnits: number;
  actualWorkedUnits: number;
  wageAmount: number;
  allowanceAmount: number;
}

export interface WorkerPayrollLine {
  worker: WorkerProfile;
  teamName: string;
  monthKey: string;
  periodStatus: PayrollPeriodStatus;
  totalWorkUnits: number;
  actualWorkedUnits: number;
  paidLeaveUnits: number;
  holidayUnits: number;
  unresolvedCount: number;
  segments: WorkerPayrollSegment[];
  hasRateSplit: boolean;
  baseWagePay: number;
  dailyAllowancePay: number;
  approvedOtHours: number;
  approvedOtPay: number;
  otWeekdayHours: number;
  otWeekendHours: number;
  otHolidayHours: number;
  extraAllowances: number;
  bonuses: number;
  advances: number;
  deductions: number;
  adjustments: PayrollAdjustment[];
  grossPay: number;
  totalDeductions: number;
  netPay: number;
}

export const PAYROLL_ADJUSTMENT_LABELS: Record<PayrollAdjustmentType, string> = {
  ALLOWANCE: 'Phụ cấp bổ sung (+)',
  BONUS: 'Thưởng tiến độ / Chuyên cần (+)',
  ADVANCE: 'Tạm ứng lương (-)',
  DEDUCTION: 'Khấu trừ khác (-)',
};

export const TIMESHEET_SYMBOL_LABELS: Record<AttendanceDaySymbol, string> = {
  X: 'Đủ công (1,0)',
  'X/2': 'Nửa công (0,5)',
  P: 'Nghỉ phép hưởng lương (1,0)',
  L: 'Nghỉ lễ hưởng lương (1,0)',
  KL: 'Nghỉ không lương (0)',
  V: 'Vắng không phép (0)',
  '?': 'Thiếu mốc / Chờ giải trình',
  TC: 'Đủ công + Tăng ca',
};

// ---------------------------------------------------------------------------
// Sprint 4: Documents/CCCD (W-05), Broadcasts (W-11), Replay (W-20) & Security (W-12/M-14/M-16)
// ---------------------------------------------------------------------------
export type WorkerDocumentType =
  | 'CCCD_FRONT'
  | 'CCCD_BACK'
  | 'LABOR_CONTRACT'
  | 'SAFETY_CERT'
  | 'HEALTH_CERT';

export type DocumentExpiryState = 'EXPIRED' | 'EXPIRING_SOON' | 'VALID' | 'NO_EXPIRY';

export interface WorkerDocumentRecord {
  id: string;
  siteId: string;
  workerId: string;
  workerName: string;
  employeeCode: string;
  docType: WorkerDocumentType;
  title: string;
  documentNumberMasked: string;
  /** Server/vault encrypted ciphertext or protected reference (never raw PII in listings) */
  encryptedValue?: string;
  /** Unmasked demo/decrypted fallback for authorized reveal (strictly gated behind audit-logged reveal) */
  protectedPlaintextRef?: string;
  issuedDate: string; // YYYY-MM-DD
  expiryDate?: string; // YYYY-MM-DD
  issuer?: string;
  contractType?: 'PROBATION' | 'FIXED_TERM' | 'SEASONAL' | 'INDEFINITE';
  bankName?: string;
  bankAccountMasked?: string;
  bankAccountPlainRef?: string;
  imagePreviewUrl?: string;
  verifiedByName?: string;
  uploadedByName: string;
  uploadedAtIso: string;
}

export type BroadcastTargetScope = 'SITE' | 'TEAM' | 'WORKER';
export type BroadcastPriority = 'INFO' | 'WARNING' | 'URGENT';

export interface BroadcastMessageRecord {
  id: string;
  siteId: string;
  targetScope: BroadcastTargetScope;
  targetTeamId?: string;
  targetWorkerId?: string;
  targetLabel: string;
  priority: BroadcastPriority;
  title: string;
  body: string;
  recipientCount: number;
  readCount: number;
  sentByName: string;
  sentByRole: UserRole;
  sentAtIso: string;
}

export interface LocationHistoryPoint {
  id: string;
  workerId: string;
  siteId: string;
  date: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  capturedAtMs: number;
  lat: number;
  lng: number;
  accuracyM: number;
  insideZone: boolean;
  insideTolerance: boolean;
  distanceToEdgeM: number;
  speedKmh: number;
  isMocked: boolean;
  note?: string;
}

export interface DeviceBindingRecord {
  workerId: string;
  employeeCode: string;
  workerName: string;
  siteId: string;
  role: UserRole;
  deviceBound: boolean;
  deviceId: string | null;
  deviceLabel: string;
  osVersion: string;
  boundAtIso?: string;
  lastSeenIso?: string;
  failedPinAttempts: number;
  pinLocked: boolean;
}

export interface SecurityFlagRecord {
  id: string;
  siteId: string;
  workerId: string;
  workerName: string;
  employeeCode: string;
  flagType: 'MOCK_GPS' | 'TELEPORT_SPEED' | 'DEVICE_MISMATCH' | 'OUTSIDE_PUNCH' | 'PIN_LOCKOUT';
  severity: 'HIGH' | 'MEDIUM';
  detail: string;
  speedKmh?: number;
  distanceToEdgeM?: number;
  detectedAtIso: string;
  resolved: boolean;
}

export const WORKER_DOCUMENT_TYPE_LABELS: Record<WorkerDocumentType, string> = {
  CCCD_FRONT: 'CCCD (Mặt trước)',
  CCCD_BACK: 'CCCD (Mặt sau)',
  LABOR_CONTRACT: 'Hợp đồng lao động',
  SAFETY_CERT: 'Chứng chỉ An toàn lao động',
  HEALTH_CERT: 'Giấy khám sức khỏe',
};

export const BROADCAST_PRIORITY_LABELS: Record<BroadcastPriority, string> = {
  INFO: 'Thông tin chung',
  WARNING: 'Lưu ý quan trọng',
  URGENT: 'Khẩn cấp công trường',
};

// ---------------------------------------------------------------------------
// Zod schemas aligned with firebase-blueprint.json maxLength & regex patterns
// ---------------------------------------------------------------------------
export const phoneSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/[\s.-]/g, '').replace(/^\+84/, '0'))
  .refine((val) => /^0\d{9}$/.test(val), {
    message: 'Số điện thoại phải gồm 10 chữ số, bắt đầu bằng số 0.',
  });

export const WEAK_PINS = new Set([
  '000000', '111111', '222222', '333333', '444444',
  '555555', '666666', '777777', '888888', '999999',
  '123456', '654321', '123123', '012345',
]);

export const pinSchema = z
  .string()
  .regex(/^\d{6}$/, 'Mã PIN phải gồm đúng 6 chữ số.')
  .refine((val) => !WEAK_PINS.has(val), {
    message: 'Mã PIN quá dễ đoán (như 000000, 123456). Vui lòng chọn số khác.',
  });

export const ROLE_LABELS: Record<UserRole, string> = {
  WORKER: 'Công nhân',
  ENGINEER: 'Kỹ sư / Giám sát',
  TEAM_LEADER: 'Tổ trưởng',
  COMMANDER: 'Chỉ huy trưởng',
  ACCOUNTANT: 'Kế toán / Nhân sự',
  ADMIN: 'Admin hệ thống',
};

export const ROLE_CHANNELS: Record<UserRole, string> = {
  WORKER: 'App mobile',
  ENGINEER: 'App mobile + Web (xem)',
  TEAM_LEADER: 'App mobile',
  COMMANDER: 'Web + App',
  ACCOUNTANT: 'Web admin',
  ADMIN: 'Web admin',
};
