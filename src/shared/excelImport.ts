import * as XLSX from 'xlsx';
import { phoneSchema, type Team, type UserRole, type WorkerProfile } from './types';

export type ImportBucket = 'CREATE' | 'UPDATE' | 'ERROR' | 'SKIP';

export interface ColumnMapping {
  employeeCode: string;
  fullName: string;
  phone: string;
  role: string;
  teamName: string;
  trade: string;
  dailyRate: string;
  dailyAllowance: string;
}

export interface EvaluatedImportRow {
  rowIndex: number; // 1-based Excel row number (header is 1, first data row is 2)
  raw: Record<string, string>;
  bucket: ImportBucket;
  errors: string[];
  existingWorkerId?: string;
  normalized?: Omit<WorkerProfile, 'id'>;
}

export interface ImportPreviewSummary {
  rows: EvaluatedImportRow[];
  createCount: number;
  updateCount: number;
  errorCount: number;
  skipCount: number;
}

const ROLE_ALIASES: Record<string, UserRole> = {
  worker: 'WORKER',
  'công nhân': 'WORKER',
  'cong nhan': 'WORKER',
  cn: 'WORKER',
  team_leader: 'TEAM_LEADER',
  'tổ trưởng': 'TEAM_LEADER',
  'to truong': 'TEAM_LEADER',
  tt: 'TEAM_LEADER',
  engineer: 'ENGINEER',
  'kỹ sư': 'ENGINEER',
  'ky su': 'ENGINEER',
  'kỹ sư / giám sát': 'ENGINEER',
  ks: 'ENGINEER',
  commander: 'COMMANDER',
  'chỉ huy trưởng': 'COMMANDER',
  'chi huy truong': 'COMMANDER',
  accountant: 'ACCOUNTANT',
  'kế toán': 'ACCOUNTANT',
  'ke toan': 'ACCOUNTANT',
  admin: 'ADMIN',
};

function normalizeHeaderKey(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Automatically maps arbitrary Vietnamese/English spreadsheet column headers to worker fields.
 */
export function autoMapExcelColumns(headers: string[]): ColumnMapping {
  const findCol = (candidates: string[]): string => {
    for (const h of headers) {
      const norm = normalizeHeaderKey(h);
      if (candidates.some((c) => norm === c || norm.includes(c))) {
        return h;
      }
    }
    return '';
  };

  return {
    employeeCode: findCol(['manv', 'manhansu', 'employeecode', 'code', 'macn']),
    fullName: findCol(['hovaten', 'hoten', 'fullname', 'name', 'ten']),
    phone: findCol(['sdt', 'sodienthoai', 'dienthoai', 'phone', 'mobile']),
    role: findCol(['vaitro', 'chucvu', 'role']),
    teamName: findCol(['todoi', 'to', 'team']),
    trade: findCol(['bactho', 'nghe', 'chucdanh', 'trade', 'chuyenmon']),
    dailyRate: findCol(['dongiangay', 'luongngay', 'dongia', 'dailyrate', 'rate']),
    dailyAllowance: findCol(['phucap', 'allowance', 'dailyallowance']),
  };
}

/**
 * Parses an Excel (.xlsx/.xls) or CSV ArrayBuffer into headers + string row objects.
 */
export function parseSpreadsheetBuffer(buffer: ArrayBuffer | ArrayBufferLike | Uint8Array): {
  headers: string[];
  rows: Array<Record<string, string>>;
} {
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return { headers: [], rows: [] };
  const sheet = wb.Sheets[sheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rawObjects.length === 0) return { headers: [], rows: [] };

  const headers = Object.keys(rawObjects[0]);
  const rows = rawObjects.map((obj) => {
    const out: Record<string, string> = {};
    for (const h of headers) {
      out[h] = String(obj[h] ?? '').trim();
    }
    return out;
  });
  return { headers, rows };
}

/**
 * Classifies every spreadsheet row into CREATE / UPDATE / ERROR / SKIP against existing site workers.
 */
export function evaluateWorkerImportRows(params: {
  rows: Array<Record<string, string>>;
  mapping: ColumnMapping;
  siteId: string;
  teams: Team[];
  existingWorkers: WorkerProfile[];
}): ImportPreviewSummary {
  const { rows, mapping, siteId, teams, existingWorkers } = params;
  const seenCodesInFile = new Set<string>();
  const seenPhonesInFile = new Set<string>();

  const evaluated: EvaluatedImportRow[] = rows.map((raw, idx) => {
    const rowIndex = idx + 2;
    const errors: string[] = [];

    const code = (raw[mapping.employeeCode] || '').trim().toUpperCase();
    const fullName = (raw[mapping.fullName] || '').trim();
    const rawPhone = (raw[mapping.phone] || '').trim();
    const rawRole = (raw[mapping.role] || 'Công nhân').trim().toLowerCase();
    const rawTeam = (raw[mapping.teamName] || '').trim();
    const trade = (raw[mapping.trade] || 'Công nhân xây dựng').trim();
    const rawRate = (raw[mapping.dailyRate] || '450000').replace(/[^\d]/g, '');
    const rawAllowance = (raw[mapping.dailyAllowance] || '35000').replace(/[^\d]/g, '');

    if (!code || !/^[A-Z0-9_-]{2,32}$/.test(code)) {
      errors.push('Mã nhân sự không hợp lệ (2–32 ký tự chữ hoa, số, dấu gạch ngang).');
    } else if (seenCodesInFile.has(code)) {
      errors.push(`Trùng mã nhân sự ${code} ngay trong file nhập.`);
    }

    if (fullName.length < 2 || fullName.length > 100) {
      errors.push('Họ và tên phải từ 2 đến 100 ký tự.');
    }

    const phoneResult = phoneSchema.safeParse(rawPhone);
    let cleanPhone = '';
    if (!phoneResult.success) {
      errors.push('Số điện thoại phải gồm đúng 10 chữ số VN (bắt đầu bằng 0).');
    } else {
      cleanPhone = phoneResult.data;
      if (seenPhonesInFile.has(cleanPhone)) {
        errors.push(`Trùng số điện thoại ${cleanPhone} ngay trong file nhập.`);
      }
    }

    const parsedRole: UserRole = ROLE_ALIASES[rawRole] || 'WORKER';
    const dailyRate = Number(rawRate);
    const dailyAllowance = Number(rawAllowance || 0);
    if (!Number.isFinite(dailyRate) || dailyRate < 100000 || dailyRate > 50000000) {
      errors.push('Đơn giá ngày công phải từ 100.000đ đến 50.000.000đ.');
    }
    if (!Number.isFinite(dailyAllowance) || dailyAllowance < 0 || dailyAllowance > 10000000) {
      errors.push('Phụ cấp ngày không hợp lệ.');
    }

    if (errors.length > 0) {
      return { rowIndex, raw, bucket: 'ERROR', errors };
    }

    seenCodesInFile.add(code);
    seenPhonesInFile.add(cleanPhone);

    const matchedTeam = teams.find(
      (t) =>
        t.siteId === siteId &&
        (t.name.toLowerCase() === rawTeam.toLowerCase() ||
          t.name.toLowerCase().includes(rawTeam.toLowerCase()))
    );

    const normalized: Omit<WorkerProfile, 'id'> = {
      employeeCode: code,
      fullName,
      role: parsedRole,
      siteId,
      ...(matchedTeam ? { teamId: matchedTeam.id } : {}),
      trade: trade || 'Công nhân xây dựng',
      status: 'ACTIVE',
      dailyRate,
      dailyAllowance,
      mustChangePin: true,
      deviceBound: false,
      phone: cleanPhone,
    };

    const existing = existingWorkers.find(
      (w) => w.employeeCode.toUpperCase() === code || (w.phone && w.phone === cleanPhone)
    );

    if (!existing) {
      return { rowIndex, raw, bucket: 'CREATE', errors: [], normalized };
    }

    const isIdentical =
      existing.fullName === normalized.fullName &&
      existing.role === normalized.role &&
      existing.siteId === normalized.siteId &&
      existing.teamId === normalized.teamId &&
      existing.trade === normalized.trade &&
      existing.dailyRate === normalized.dailyRate &&
      existing.dailyAllowance === normalized.dailyAllowance &&
      existing.phone === normalized.phone;

    if (isIdentical) {
      return {
        rowIndex,
        raw,
        bucket: 'SKIP',
        errors: [],
        existingWorkerId: existing.id,
        normalized,
      };
    }

    return {
      rowIndex,
      raw,
      bucket: 'UPDATE',
      errors: [],
      existingWorkerId: existing.id,
      normalized,
    };
  });

  return {
    rows: evaluated,
    createCount: evaluated.filter((r) => r.bucket === 'CREATE').length,
    updateCount: evaluated.filter((r) => r.bucket === 'UPDATE').length,
    errorCount: evaluated.filter((r) => r.bucket === 'ERROR').length,
    skipCount: evaluated.filter((r) => r.bucket === 'SKIP').length,
  };
}

/**
 * Applies evaluated CREATE and UPDATE rows cleanly onto an existing WorkerProfile list.
 */
export function applyWorkerImportPreview(
  existingWorkers: WorkerProfile[],
  preview: ImportPreviewSummary
): WorkerProfile[] {
  const next = [...existingWorkers];
  const byId = new Map(next.map((w, i) => [w.id, i]));

  for (const row of preview.rows) {
    if (!row.normalized) continue;
    if (row.bucket === 'UPDATE' && row.existingWorkerId && byId.has(row.existingWorkerId)) {
      const idx = byId.get(row.existingWorkerId)!;
      next[idx] = {
        ...next[idx],
        ...row.normalized,
        id: next[idx].id,
      };
    } else if (row.bucket === 'CREATE') {
      const newWorker: WorkerProfile = {
        ...row.normalized,
        id: `usr-imp-${row.normalized.employeeCode.toLowerCase()}-${Date.now().toString().slice(-4)}`,
      };
      next.push(newWorker);
    }
  }
  return next;
}

/**
 * Generates a ready-to-use Excel (.xlsx) sample template buffer for download or instant browser testing.
 */
export function buildSampleWorkersWorkbook(siteCode: string, defaultTeamName: string): Uint8Array {
  const sampleRows = [
    {
      'Mã NV': `${siteCode}-901`,
      'Họ và tên': 'Nguyễn Minh Nhật',
      'Số điện thoại': '0918000901',
      'Vai trò': 'Công nhân',
      'Tổ đội': defaultTeamName,
      'Bậc thợ': 'Thợ cốp pha bậc 4',
      'Đơn giá ngày': 490000,
      'Phụ cấp': 40000,
    },
    {
      'Mã NV': `${siteCode}-902`,
      'Họ và tên': 'Trần Quốc Hưng',
      'Số điện thoại': '0918000902',
      'Vai trò': 'Công nhân',
      'Tổ đội': defaultTeamName,
      'Bậc thợ': 'Thợ sắt bậc 3',
      'Đơn giá ngày': 470000,
      'Phụ cấp': 35000,
    },
    {
      'Mã NV': 'CN-006',
      'Họ và tên': 'Nguyễn Văn Tùng',
      'Số điện thoại': '0901000006',
      'Vai trò': 'Công nhân',
      'Tổ đội': defaultTeamName,
      'Bậc thợ': 'Thợ cốp pha bậc 4 (tăng bậc)',
      'Đơn giá ngày': 510000,
      'Phụ cấp': 40000,
    },
    {
      'Mã NV': `${siteCode}-904`,
      'Họ và tên': 'Lê Văn Lỗi SĐT',
      'Số điện thoại': '09123',
      'Vai trò': 'Công nhân',
      'Tổ đội': defaultTeamName,
      'Bậc thợ': 'Phụ hồ',
      'Đơn giá ngày': 380000,
      'Phụ cấp': 30000,
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DanhSachNhanSu');
  const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(raw);
}

/**
 * Generates a downloadable .xlsx file containing only the ERROR rows with a Vietnamese reason column.
 */
export function buildImportErrorReportWorkbook(errorRows: EvaluatedImportRow[]): Uint8Array {
  const formatted = errorRows.map((r) => ({
    'Dòng Excel': r.rowIndex,
    ...r.raw,
    'Lý do lỗi': r.errors.join(' | '),
  }));
  const ws = XLSX.utils.json_to_sheet(formatted);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DongLoi');
  const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(raw);
}
