import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import type { App } from 'firebase-admin/app';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { generatePin, hashPin, verifyPin, isWeakPin } from './pinCrypto.ts';

// ---------------------------------------------------------------------------
// Cấu hình
// ---------------------------------------------------------------------------
export const PIN_ROLES = ['WORKER', 'TEAM_LEADER', 'ENGINEER'] as const;
type PinRole = (typeof PIN_ROLES)[number];

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0434763254';
const FIRESTORE_DB_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-92f3928c-c37b-409b-b81e-379b830ed8e0';
const BOOTSTRAP_ADMIN_EMAIL = (process.env.ADMIN_BOOTSTRAP_EMAIL || 'giasuqsonline@gmail.com').toLowerCase();
/** Giai đoạn demo: không ép đổi PIN. Đặt FORCE_PIN_CHANGE=true để bật. */
const FORCE_PIN_CHANGE = process.env.FORCE_PIN_CHANGE === 'true';
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;

export interface CredentialRecord {
  workerId: string;
  phone: string;
  fullName: string;
  role: PinRole;
  siteId: string;
  teamId: string | null;
  pinHash: string;
  mustChangePin: boolean;
  failedAttempts: number;
  lockedUntilMs: number;
  deviceId: string | null;
  active: boolean;
  updatedAtMs: number;
}

// ---------------------------------------------------------------------------
// Firebase Admin (khởi tạo lười, chỉ khi có khóa dịch vụ)
// ---------------------------------------------------------------------------
let adminApp: App | null = null;

function readServiceAccount(): Record<string, unknown> | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function isAdminConfigured(): boolean {
  return readServiceAccount() !== null;
}

// Nạp firebase-admin bằng import() động: bản demo (không có khóa dịch vụ) không bao giờ
// nạp gói này, tránh lỗi ERR_REQUIRE_ESM (jwks-rsa → jose) khi hàm serverless khởi động.
async function getAdminApp(): Promise<App> {
  if (adminApp) return adminApp;
  const { cert, getApps, initializeApp } = await import('firebase-admin/app');
  const existing = getApps().find((a) => a.name === 'worker-auth');
  if (existing) {
    adminApp = existing;
    return existing;
  }
  const sa = readServiceAccount();
  if (!sa) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON chưa được cấu hình.');
  adminApp = initializeApp({ credential: cert(sa as never), projectId: FIREBASE_PROJECT_ID }, 'worker-auth');
  return adminApp;
}

async function getAdminAuth(): Promise<Auth> {
  const { getAuth } = await import('firebase-admin/auth');
  return getAuth(await getAdminApp());
}

async function getDb(): Promise<Firestore> {
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(await getAdminApp(), FIRESTORE_DB_ID);
}

// ---------------------------------------------------------------------------
// Kho thông tin đăng nhập: Firestore (thật) hoặc bộ nhớ (kiểm thử)
// ---------------------------------------------------------------------------
export interface CredentialStore {
  getById(workerId: string): Promise<CredentialRecord | null>;
  getByPhone(phone: string): Promise<CredentialRecord | null>;
  save(rec: CredentialRecord): Promise<void>;
}

class FirestoreCredentialStore implements CredentialStore {
  private async col() {
    return (await getDb()).collection('worker_credentials');
  }
  async getById(workerId: string) {
    const snap = await (await this.col()).doc(workerId).get();
    return snap.exists ? (snap.data() as CredentialRecord) : null;
  }
  async getByPhone(phone: string) {
    const q = await (await this.col()).where('phone', '==', phone).limit(1).get();
    return q.empty ? null : (q.docs[0].data() as CredentialRecord);
  }
  async save(rec: CredentialRecord) {
    await (await this.col()).doc(rec.workerId).set(rec);
  }
}

export class MemoryCredentialStore implements CredentialStore {
  private map = new Map<string, CredentialRecord>();
  async getById(id: string) {
    return this.map.get(id) ?? null;
  }
  async getByPhone(phone: string) {
    for (const r of this.map.values()) if (r.phone === phone) return r;
    return null;
  }
  async save(rec: CredentialRecord) {
    this.map.set(rec.workerId, { ...rec });
  }
}

let store: CredentialStore | null = null;
export function setCredentialStore(s: CredentialStore | null) {
  store = s;
}
function getStore(): CredentialStore {
  if (!store) store = new FirestoreCredentialStore();
  return store;
}

// ---------------------------------------------------------------------------
// Xác thực Admin (khớp luật Firestore: email bootstrap hoặc có trong admins/)
// ---------------------------------------------------------------------------
class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function bearer(req: Request): string {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : '';
}

async function requireAdmin(req: Request): Promise<void> {
  if (!isAdminConfigured()) {
    throw new HttpError(503, 'NOT_CONFIGURED', 'Máy chủ chưa cấu hình khóa dịch vụ Firebase (FIREBASE_SERVICE_ACCOUNT_JSON).');
  }
  const token = bearer(req);
  if (!token) throw new HttpError(401, 'UNAUTHORIZED', 'Thiếu thông tin đăng nhập quản trị.');
  let decoded;
  try {
    decoded = await (await getAdminAuth()).verifyIdToken(token);
  } catch {
    throw new HttpError(401, 'UNAUTHORIZED', 'Phiên đăng nhập quản trị không hợp lệ hoặc đã hết hạn.');
  }
  if (decoded.email_verified !== true) {
    throw new HttpError(403, 'FORBIDDEN', 'Tài khoản chưa xác minh email.');
  }
  if ((decoded.email || '').toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) return;
  const adminDoc = await (await getDb()).collection('admins').doc(decoded.uid).get();
  if (!adminDoc.exists) throw new HttpError(403, 'FORBIDDEN', 'Chỉ Admin mới được thực hiện thao tác này.');
}

function sendError(res: Response, err: unknown) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ code: err.code, message: err.message });
  }
  console.error('worker-auth error:', err);
  return res.status(500).json({ code: 'SERVER_ERROR', message: 'Lỗi máy chủ. Vui lòng thử lại.' });
}

// ---------------------------------------------------------------------------
// Cấp / cấp lại PIN
// ---------------------------------------------------------------------------
const issueSchema = z.object({
  reissue: z.boolean().optional(),
  workers: z
    .array(
      z.object({
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
        phone: z.string(),
        fullName: z.string().min(2).max(100),
        role: z.string(),
        siteId: z.string().min(1).max(128),
        teamId: z.string().max(128).nullable().optional(),
      })
    )
    .min(1)
    .max(500),
});

export type IssueStatus = 'ISSUED' | 'EXISTS' | 'ROLE_NO_PIN' | 'PHONE_TAKEN' | 'INVALID_PHONE';

export interface IssueResult {
  workerId: string;
  fullName: string;
  phone: string;
  status: IssueStatus;
  pin?: string;
}

export async function issueCredentials(
  input: z.infer<typeof issueSchema>,
  credStore: CredentialStore = getStore()
): Promise<IssueResult[]> {
  const results: IssueResult[] = [];
  for (const w of input.workers) {
    const base = { workerId: w.id, fullName: w.fullName, phone: w.phone };
    if (!PIN_ROLES.includes(w.role as PinRole)) {
      results.push({ ...base, status: 'ROLE_NO_PIN' });
      continue;
    }
    if (!/^0\d{9}$/.test(w.phone)) {
      results.push({ ...base, status: 'INVALID_PHONE' });
      continue;
    }
    const byPhone = await credStore.getByPhone(w.phone);
    if (byPhone && byPhone.workerId !== w.id) {
      results.push({ ...base, status: 'PHONE_TAKEN' });
      continue;
    }
    const existing = byPhone ?? (await credStore.getById(w.id));
    if (existing && !input.reissue) {
      results.push({ ...base, status: 'EXISTS' });
      continue;
    }
    const pin = generatePin();
    const rec: CredentialRecord = {
      workerId: w.id,
      phone: w.phone,
      fullName: w.fullName,
      role: w.role as PinRole,
      siteId: w.siteId,
      teamId: w.teamId ?? null,
      pinHash: hashPin(pin),
      mustChangePin: FORCE_PIN_CHANGE,
      failedAttempts: 0,
      lockedUntilMs: 0,
      deviceId: existing?.deviceId ?? null,
      active: true,
      updatedAtMs: Date.now(),
    };
    await credStore.save(rec);
    results.push({ ...base, status: 'ISSUED', pin });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Đăng nhập bằng PIN (trả null nếu không có tài khoản PIN thật với SĐT này)
// ---------------------------------------------------------------------------
export interface CredentialLoginResult {
  status: number;
  body: Record<string, unknown>;
}

const INVALID: CredentialLoginResult = {
  status: 401,
  body: { code: 'INVALID_CREDENTIALS', message: 'Số điện thoại hoặc mã PIN không đúng.' },
};

export async function tryCredentialLogin(
  input: { phone: string; pin: string; deviceId?: string },
  deps: {
    store?: CredentialStore;
    mintToken?: (rec: CredentialRecord) => Promise<string>;
    bootstrap?: (rec: CredentialRecord) => Promise<Record<string, unknown>>;
    now?: () => number;
  } = {}
): Promise<CredentialLoginResult | null> {
  const credStore = deps.store ?? getStore();
  const now = (deps.now ?? Date.now)();
  const rec = await credStore.getByPhone(input.phone);
  if (!rec) return null;
  if (!rec.active) return INVALID;

  if (rec.lockedUntilMs > now) {
    const min = Math.ceil((rec.lockedUntilMs - now) / 60000);
    return {
      status: 429,
      body: { code: 'PIN_LOCKED', message: `Tài khoản tạm khóa do nhập sai PIN. Thử lại sau ${min} phút.` },
    };
  }

  if (!verifyPin(input.pin, rec.pinHash)) {
    rec.failedAttempts += 1;
    let result: CredentialLoginResult;
    if (rec.failedAttempts >= MAX_FAILED) {
      rec.lockedUntilMs = now + LOCK_MS;
      rec.failedAttempts = 0;
      result = {
        status: 429,
        body: { code: 'PIN_LOCKED', message: 'Bạn đã nhập sai PIN 5 lần. Tài khoản bị khóa 15 phút.' },
      };
    } else {
      result = {
        status: 401,
        body: {
          code: 'INVALID_CREDENTIALS',
          message: `Số điện thoại hoặc mã PIN không đúng (còn ${MAX_FAILED - rec.failedAttempts} lần thử).`,
        },
      };
    }
    await credStore.save(rec);
    return result;
  }

  if (!input.deviceId || input.deviceId.length < 8) {
    return { status: 400, body: { code: 'DEVICE_REQUIRED', message: 'Thiếu mã thiết bị. Hãy tải lại trang.' } };
  }
  if (rec.deviceId && rec.deviceId !== input.deviceId) {
    return {
      status: 403,
      body: {
        code: 'DEVICE_MISMATCH',
        message: 'Tài khoản này đang gắn với điện thoại khác. Liên hệ Admin để mở khóa thiết bị.',
      },
    };
  }

  rec.failedAttempts = 0;
  if (!rec.deviceId) rec.deviceId = input.deviceId;
  rec.updatedAtMs = now;
  await credStore.save(rec);

  const bootstrap = deps.bootstrap ? await deps.bootstrap(rec) : await loadBootstrap(rec);
  // Hồ sơ nhân sự bị khóa/nghỉ việc (status != ACTIVE) thì không cho đăng nhập.
  const meStatus = (bootstrap.me as { status?: string } | null | undefined)?.status;
  if (meStatus && meStatus !== 'ACTIVE') {
    return {
      status: 403,
      body: { code: 'ACCOUNT_LOCKED', message: 'Tài khoản đang bị tạm khóa. Liên hệ Ban chỉ huy.' },
    };
  }
  const customToken = deps.mintToken
    ? await deps.mintToken(rec)
    : await (await getAdminAuth()).createCustomToken(rec.workerId, {
        workerPin: true,
        role: rec.role,
        siteId: rec.siteId,
      });

  return {
    status: 200,
    body: {
      customToken,
      user: {
        id: rec.workerId,
        phone: rec.phone,
        fullName: rec.fullName,
        role: rec.role,
        siteId: rec.siteId,
        teamId: rec.teamId,
        mustChangePin: rec.mustChangePin,
        deviceBound: true,
      },
      bootstrap,
    },
  };
}

// Dữ liệu tối thiểu công nhân cần để chấm công (đọc bằng Admin SDK, bỏ trường nhạy cảm)
function plain(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (k === 'createdAt' || k === 'updatedAt' || k === 'recordedAt') continue;
    out[k] = v;
  }
  return out;
}

async function loadBootstrap(rec: CredentialRecord): Promise<Record<string, unknown>> {
  const db = await getDb();
  const [siteSnap, zones, shifts, teams, meSnap] = await Promise.all([
    db.collection('sites').doc(rec.siteId).get(),
    db.collection('site_zones').where('siteId', '==', rec.siteId).get(),
    db.collection('shift_templates').where('siteId', '==', rec.siteId).get(),
    db.collection('teams').where('siteId', '==', rec.siteId).get(),
    db.collection('users').doc(rec.workerId).get(),
  ]);
  const withId = (d: FirebaseFirestore.QueryDocumentSnapshot) => ({ id: d.id, ...plain(d.data()) });
  const members: Array<Record<string, unknown>> = [];
  if (rec.teamId && (rec.role === 'TEAM_LEADER' || rec.role === 'ENGINEER')) {
    const team = await db.collection('users').where('teamId', '==', rec.teamId).get();
    for (const d of team.docs) {
      if (d.id === rec.workerId) continue;
      const { dailyRate: _r, dailyAllowance: _a, customOtHourlyRate: _o, ...safe } = plain(d.data()) as Record<string, unknown>;
      members.push({ id: d.id, ...safe, dailyRate: 0, dailyAllowance: 0 });
    }
  }
  return {
    site: siteSnap.exists ? { id: siteSnap.id, ...plain(siteSnap.data() as Record<string, unknown>) } : null,
    zones: zones.docs.map(withId),
    shifts: shifts.docs.map(withId),
    teams: teams.docs.map(withId),
    me: meSnap.exists ? { id: meSnap.id, ...plain(meSnap.data() as Record<string, unknown>) } : null,
    members,
  };
}

// ---------------------------------------------------------------------------
// Đăng ký các route
// ---------------------------------------------------------------------------
export function registerWorkerAuthRoutes(app: Express) {
  app.post('/api/v1/admin/worker-credentials/issue', async (req, res) => {
    try {
      await requireAdmin(req);
      const parsed = issueSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Dữ liệu cấp tài khoản không hợp lệ.' });
      }
      const results = await issueCredentials(parsed.data);
      res.set('Cache-Control', 'no-store');
      return res.json({ results });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/v1/admin/worker-credentials/set-active', async (req, res) => {
    try {
      await requireAdmin(req);
      const parsed = z
        .object({ workerId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/), active: z.boolean() })
        .safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ.' });
      const rec = await getStore().getById(parsed.data.workerId);
      if (!rec) return res.status(404).json({ code: 'NOT_FOUND', message: 'Công nhân chưa có tài khoản PIN.' });
      rec.active = parsed.data.active;
      rec.failedAttempts = 0;
      rec.lockedUntilMs = 0;
      rec.updatedAtMs = Date.now();
      await getStore().save(rec);
      return res.json({ ok: true });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/v1/admin/worker-credentials/reset-device', async (req, res) => {
    try {
      await requireAdmin(req);
      const parsed = z.object({ workerId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/) }).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Dữ liệu không hợp lệ.' });
      const rec = await getStore().getById(parsed.data.workerId);
      if (!rec) return res.status(404).json({ code: 'NOT_FOUND', message: 'Công nhân chưa có tài khoản PIN.' });
      rec.deviceId = null;
      rec.failedAttempts = 0;
      rec.lockedUntilMs = 0;
      rec.updatedAtMs = Date.now();
      await getStore().save(rec);
      return res.json({ ok: true });
    } catch (err) {
      return sendError(res, err);
    }
  });

  // Đổi PIN (công nhân đã đăng nhập bằng custom token → Firebase ID token)
  app.post('/api/v1/auth/change-pin-worker', async (req, res) => {
    try {
      const token = bearer(req);
      if (!token) return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Phiên đã hết hạn. Vui lòng đăng nhập lại.' });
      let decoded;
      try {
        decoded = await (await getAdminAuth()).verifyIdToken(token);
      } catch {
        return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Phiên đã hết hạn. Vui lòng đăng nhập lại.' });
      }
      if (decoded.workerPin !== true) {
        return res.status(403).json({ code: 'FORBIDDEN', message: 'Không có quyền đổi PIN.' });
      }
      const parsed = z
        .object({ currentPin: z.string().regex(/^\d{6}$/), newPin: z.string().regex(/^\d{6}$/) })
        .safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Mã PIN phải gồm đúng 6 chữ số.' });
      if (isWeakPin(parsed.data.newPin)) {
        return res.status(400).json({ code: 'WEAK_PIN', message: 'Mã PIN quá dễ đoán. Vui lòng chọn mã PIN khác.' });
      }
      const rec = await getStore().getById(decoded.uid);
      if (!rec || !verifyPin(parsed.data.currentPin, rec.pinHash)) {
        return res.status(400).json({ code: 'INVALID_CURRENT_PIN', message: 'Mã PIN hiện tại không chính xác.' });
      }
      rec.pinHash = hashPin(parsed.data.newPin);
      rec.mustChangePin = false;
      rec.updatedAtMs = Date.now();
      await getStore().save(rec);
      return res.json({ ok: true, message: 'Đổi mã PIN thành công.' });
    } catch (err) {
      return sendError(res, err);
    }
  });
}
