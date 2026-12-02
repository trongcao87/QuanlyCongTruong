import express from 'express';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { z } from 'zod';
import { convertVn2000ToWgs84, convertWgs84ToVn2000 } from './src/shared/geo.ts';
import { validateGpsFixIntegrity } from './src/shared/attendanceEngine.ts';
import { isAdminConfigured, registerWorkerAuthRoutes, tryCredentialLogin } from './server/workerAuth.ts';

dotenv.config();

/** LIVE_MODE=true: bản dùng thật — tắt tài khoản mẫu. Mặc định (bản demo) vẫn dùng tài khoản mẫu. */
const LIVE_MODE = process.env.LIVE_MODE === 'true';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction =
  process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';

// ---------------------------------------------------------------------------
// Server-side AES-256-GCM Field-Level Encryption for CCCD & Bank Accounts (Section 9.2)
// Key stays strictly in server memory / process.env, never exposed to client.
// ---------------------------------------------------------------------------
const PII_KEY_RAW = process.env.PII_ENCRYPTION_KEY || 'cta-dev-ephemeral-aes256-vault-key-2026';
const PII_AES_KEY = crypto.createHash('sha256').update(PII_KEY_RAW).digest();

function encryptPiiField(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', PII_AES_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:aes256gcm:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptPiiField(ciphertext: string): string | null {
  const parts = ciphertext.split(':');
  if (parts.length !== 5 || parts[0] !== 'v1' || parts[1] !== 'aes256gcm') return null;
  try {
    const iv = Buffer.from(parts[2], 'base64');
    const authTag = Buffer.from(parts[3], 'base64');
    const data = Buffer.from(parts[4], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', PII_AES_KEY, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Server-side PIN hashing (scrypt) & lockout protection (M-01 / Section 9.2)
// ---------------------------------------------------------------------------
const WEAK_PINS = new Set([
  '000000', '111111', '222222', '333333', '444444',
  '555555', '666666', '777777', '888888', '999999',
  '123456', '654321', '123123', '012345',
]);

interface PinCredentialRecord {
  phone: string;
  userId: string;
  fullName: string;
  role: 'WORKER' | 'ENGINEER' | 'TEAM_LEADER' | 'COMMANDER' | 'ACCOUNTANT' | 'ADMIN';
  siteId: string;
  teamId?: string;
  pinHash: string;
  mustChangePin: boolean;
  failedAttempts: number;
  lockedUntilMs: number;
  deviceId: string | null;
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPin(pin: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(pin, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

// Seed worker/role credentials for Sprint 0 verification (non-weak 6-digit demo PINs)
const SEED_PIN_ACCOUNTS: Array<{
  phone: string;
  userId: string;
  fullName: string;
  role: PinCredentialRecord['role'];
  siteId: string;
  teamId?: string;
  pin: string;
  mustChangePin: boolean;
}> = [
  { phone: '0901000001', userId: 'usr-admin-01', fullName: 'Nguyễn Trọng Cao', role: 'ADMIN', siteId: 'site-ct01', pin: '246810', mustChangePin: false },
  { phone: '0901000002', userId: 'usr-cmd-01', fullName: 'Trần Văn Hùng', role: 'COMMANDER', siteId: 'site-ct01', pin: '246810', mustChangePin: false },
  { phone: '0901000003', userId: 'usr-acc-01', fullName: 'Lê Thị Minh Anh', role: 'ACCOUNTANT', siteId: 'site-ct01', pin: '246810', mustChangePin: false },
  { phone: '0901000004', userId: 'usr-lead-01', fullName: 'Phạm Quốc Bảo', role: 'TEAM_LEADER', siteId: 'site-ct01', teamId: 'team-coppha-01', pin: '246810', mustChangePin: false },
  { phone: '0901000005', userId: 'usr-eng-01', fullName: 'Đỗ Hoàng Nam', role: 'ENGINEER', siteId: 'site-ct01', teamId: 'team-cotthep-02', pin: '246810', mustChangePin: false },
  { phone: '0901000006', userId: 'usr-wrk-01', fullName: 'Nguyễn Văn Tùng', role: 'WORKER', siteId: 'site-ct01', teamId: 'team-coppha-01', pin: '246810', mustChangePin: false },
  { phone: '0909888999', userId: 'usr-wrk-test-01', fullName: 'Lê Minh Khang', role: 'WORKER', siteId: 'site-ct01', teamId: 'team-coppha-01', pin: '246810', mustChangePin: false },
  { phone: '0902000024', userId: 'usr-wrk-21', fullName: 'Trần Minh Khôi', role: 'WORKER', siteId: 'site-ct02', teamId: 'team-ct02-01', pin: '246810', mustChangePin: false },
];

const pinStore = new Map<string, PinCredentialRecord>();
for (const acc of SEED_PIN_ACCOUNTS) {
  pinStore.set(acc.phone, {
    phone: acc.phone,
    userId: acc.userId,
    fullName: acc.fullName,
    role: acc.role,
    siteId: acc.siteId,
    teamId: acc.teamId,
    pinHash: hashPin(acc.pin),
    mustChangePin: acc.mustChangePin,
    failedAttempts: 0,
    lockedUntilMs: 0,
    deviceId: null,
  });
}

// In-memory session tokens (Bearer token held in React memory, never localStorage)
const activeSessions = new Map<string, { phone: string; userId: string; role: PinCredentialRecord['role']; expiresAt: number }>();

const pinLoginSchema = z.object({
  phone: z.string().regex(/^0\d{9}$/, 'Số điện thoại phải gồm 10 chữ số, bắt đầu bằng 0.'),
  pin: z.string().regex(/^\d{6}$/, 'Mã PIN phải gồm đúng 6 chữ số.'),
  deviceId: z.string().min(4).max(128).optional(),
});

const changePinSchema = z.object({
  currentPin: z.string().regex(/^\d{6}$/, 'Mã PIN hiện tại phải gồm 6 chữ số.'),
  newPin: z.string().regex(/^\d{6}$/, 'Mã PIN mới phải gồm 6 chữ số.'),
});

function formatVietnamTime(date: Date) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    isoUtc: date.toISOString(),
    timezone: 'Asia/Ho_Chi_Minh',
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr: `${parts.hour}:${parts.minute}:${parts.second}`,
    epochMs: date.getTime(),
  };
}

// Photon OSM Geocoder in-memory TTL cache (10 min) + Vietnamese fallback landmarks
interface GeoSearchItem {
  label: string;
  address: string;
  lat: number;
  lng: number;
  source: 'photon-osm' | 'vietnam-catalog';
}

const geoSearchCache = new Map<string, { expiresAt: number; items: GeoSearchItem[] }>();
const processedClientEventIds = new Set<string>();

const VIETNAM_LANDMARKS: GeoSearchItem[] = [
  { label: 'Khu Đô Thị Đông Sài Gòn — Thủ Đức', address: 'Đường Nguyễn Xiển, TP. Thủ Đức, TP. Hồ Chí Minh', lat: 10.841127, lng: 106.835821, source: 'vietnam-catalog' },
  { label: 'Nút giao An Phú — Mai Chí Thọ', address: 'Nút giao Mai Chí Thọ – Đồng Văn Cống, TP. Thủ Đức, TP. HCM', lat: 10.788912, lng: 106.753418, source: 'vietnam-catalog' },
  { label: 'Khu Công Nghệ Cao TP.HCM (SHTP)', address: 'Xa lộ Hà Nội, Phường Tân Phú, TP. Thủ Đức, TP. HCM', lat: 10.854832, lng: 106.785942, source: 'vietnam-catalog' },
  { label: 'KCN Long Hậu — Cần Giuộc', address: 'Xã Long Hậu, Huyện Cần Giuộc, Tỉnh Long An', lat: 10.635214, lng: 106.716892, source: 'vietnam-catalog' },
  { label: 'KCN VSIP 1 — Thuận An', address: 'Đại lộ Hữu Nghị, TP. Thuận An, Tỉnh Bình Dương', lat: 10.927845, lng: 106.723912, source: 'vietnam-catalog' },
  { label: 'Khu Đô Thị Thủ Thiêm — Quận 2', address: 'Phường Thủ Thiêm, TP. Thủ Đức, TP. Hồ Chí Minh', lat: 10.774512, lng: 106.721854, source: 'vietnam-catalog' },
  { label: 'Khu Đô Thị Tây Hồ Tây — Starlake', address: 'Quận Bắc Từ Liêm, TP. Hà Nội', lat: 21.053912, lng: 105.792418, source: 'vietnam-catalog' },
  { label: 'Cầu Rồng — Trung tâm Đà Nẵng', address: 'Quận Hải Châu, TP. Đà Nẵng', lat: 16.061124, lng: 108.227512, source: 'vietnam-catalog' },
];

export function buildApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  registerWorkerAuthRoutes(app);

  // Authoritative server health & Vietnam timezone endpoint
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'cong-truong-ao-api',
      sprint: 4,
      piiVaultAlgorithm: 'AES-256-GCM',
      serverTime: formatVietnamTime(new Date()),
    });
  });

  app.get('/api/v1/time', (_req, res) => {
    res.json(formatVietnamTime(new Date()));
  });

  // Public map provider config (OpenFreeMap & Photon defaults)
  app.get('/api/v1/geo/config', (_req, res) => {
    res.json({
      mapStyleUrl: process.env.MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty',
      geocoderProvider: 'photon-osm',
      attribution: '© OpenStreetMap contributors',
    });
  });

  // Photon OSM Geocoder Proxy with 10-min TTL cache + Vietnam landmark fallback
  app.get('/api/v1/geo/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2 || q.length > 120) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Từ khóa tìm kiếm cần từ 2 đến 120 ký tự.' });
    }
    const cacheKey = q.toLowerCase();
    const cached = geoSearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ cached: true, results: cached.items });
    }

    const norm = cacheKey
      .replace(/đ/g, 'd')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const localMatches = VIETNAM_LANDMARKS.filter((item) => {
      const hay = `${item.label} ${item.address}`
        .toLowerCase()
        .replace(/đ/g, 'd')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return hay.includes(norm);
    });

    let remoteResults: GeoSearchItem[] = [];
    try {
      const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(`${q}, Vietnam`)}&limit=5`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      const upstream = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'CongTruongAo/1.0' },
      });
      clearTimeout(timeoutId);
      if (upstream.ok) {
        const json = (await upstream.json()) as {
          features?: Array<{
            geometry?: { coordinates?: [number, number] };
            properties?: { name?: string; street?: string; district?: string; city?: string; state?: string };
          }>;
        };
        remoteResults = (json.features || [])
          .filter((f) => Array.isArray(f.geometry?.coordinates))
          .map((f) => {
            const [lng, lat] = f.geometry!.coordinates!;
            const p = f.properties || {};
            const parts = [p.name, p.street, p.district, p.city || p.state].filter(Boolean);
            return {
              label: p.name || parts[0] || q,
              address: parts.join(', ') || 'Việt Nam',
              lat: Number(lat.toFixed(6)),
              lng: Number(lng.toFixed(6)),
              source: 'photon-osm' as const,
            };
          });
      }
    } catch {
      // Fall back cleanly to local Vietnam landmarks catalog
    }

    const combined = [...localMatches, ...remoteResults].slice(0, 6);
    geoSearchCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, items: combined });
    return res.json({ cached: false, results: combined });
  });

  // Giải link rút gọn Google Maps (maps.app.goo.gl...) -> link đầy đủ để lấy tọa độ.
  // Chỉ chấp nhận các tên miền Google, tối đa 5 lần chuyển hướng (chống SSRF).
  app.get('/api/v1/geo/resolve-link', async (req, res) => {
    const input = String(req.query.url || '').trim();
    const allowed = (host: string) =>
      host === 'maps.app.goo.gl' ||
      host === 'goo.gl' ||
      /^(www\.|maps\.)?google\.[a-z.]+$/i.test(host);
    try {
      let current = new URL(input);
      for (let hop = 0; hop < 5; hop += 1) {
        if (current.protocol !== 'https:' || !allowed(current.hostname)) {
          return res.status(400).json({ code: 'LINK_NOT_ALLOWED', message: 'Chỉ hỗ trợ link Google Maps.' });
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const upstream = await fetch(current.toString(), {
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CongTruongAo/1.0)' },
        });
        clearTimeout(timer);
        const location = upstream.headers.get('location');
        if (upstream.status >= 300 && upstream.status < 400 && location) {
          current = new URL(location, current);
          continue;
        }
        break;
      }
      return res.json({ resolvedUrl: current.toString() });
    } catch {
      return res.status(422).json({ code: 'RESOLVE_FAILED', message: 'Không đọc được link Google Maps này.' });
    }
  });

  // Server-side VN-2000 <-> WGS84 coordinate conversion endpoint
  app.post('/api/v1/geo/convert-vn2000', (req, res) => {
    const schema = z.object({
      direction: z.enum(['VN2000_TO_WGS84', 'WGS84_TO_VN2000']),
      centralMeridian: z.number().min(100).max(115).default(105.75),
      zoneWidth: z.union([z.literal(3), z.literal(6)]).default(3),
      northingX: z.number().optional(),
      eastingY: z.number().optional(),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Tham số tọa độ không hợp lệ.' });
    }
    const { direction, centralMeridian, zoneWidth, northingX, eastingY, lat, lng } = parsed.data;
    if (direction === 'VN2000_TO_WGS84') {
      if (northingX === undefined || eastingY === undefined) {
        return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Thiếu tọa độ X (Bắc) hoặc Y (Đông).' });
      }
      return res.json(convertVn2000ToWgs84(northingX, eastingY, centralMeridian, zoneWidth));
    }
    if (lat === undefined || lng === undefined) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Thiếu vĩ độ hoặc kinh độ WGS84.' });
    }
    return res.json(convertWgs84ToVn2000(lat, lng, centralMeridian, zoneWidth));
  });

  // Authoritative attendance event verification (idempotent by clientEventId + anti-spoofing)
  app.post('/api/v1/attendance/validate', (req, res) => {
    const schema = z.object({
      clientEventId: z.string().min(4).max(128),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      accuracyM: z.number().min(0).max(5000),
      isMocked: z.boolean(),
      capturedAtMs: z.number(),
      previousFix: z
        .object({
          lat: z.number(),
          lng: z.number(),
          accuracyM: z.number(),
          isMocked: z.boolean(),
          capturedAtMs: z.number(),
        })
        .optional()
        .nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Dữ liệu GPS chấm công không hợp lệ.' });
    }
    const { clientEventId, lat, lng, accuracyM, isMocked, capturedAtMs, previousFix } = parsed.data;
    const duplicate = processedClientEventIds.has(clientEventId);
    const check = validateGpsFixIntegrity(
      { lat, lng, accuracyM, isMocked, capturedAtMs },
      previousFix || null
    );
    if (!check.valid) {
      return res.status(422).json({
        accepted: false,
        duplicate,
        code: check.code,
        message: check.message,
        serverTime: formatVietnamTime(new Date()),
      });
    }
    processedClientEventIds.add(clientEventId);
    return res.json({
      accepted: true,
      duplicate,
      code: 'OK',
      message: duplicate ? 'Sự kiện đã được đồng bộ trước đó (chống trùng).' : 'Hợp lệ.',
      serverTime: formatVietnamTime(new Date()),
    });
  });

  // Phone + 6-digit PIN authentication with 5-attempt / 15-minute lockout
  app.post('/api/v1/auth/pin-login', async (req, res) => {
    const parsed = pinLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Dữ liệu đăng nhập không hợp lệ.',
      });
    }

    const { phone, pin, deviceId } = parsed.data;

    // Tài khoản PIN thật (lưu Firestore, cấp bởi Admin) được ưu tiên.
    if (isAdminConfigured()) {
      try {
        const real = await tryCredentialLogin({ phone, pin, deviceId });
        if (real) {
          res.set('Cache-Control', 'no-store');
          return res.status(real.status).json(real.body);
        }
      } catch (err) {
        console.error('credential login failed:', err);
        return res.status(500).json({ code: 'SERVER_ERROR', message: 'Không thể xác thực lúc này. Vui lòng thử lại.' });
      }
    }
    // Bản dùng thật (LIVE_MODE) không có tài khoản mẫu.
    if (LIVE_MODE) {
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        message: 'Số điện thoại hoặc mã PIN không đúng.',
      });
    }

    const record = pinStore.get(phone);
    if (!record) {
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        message: 'Số điện thoại hoặc mã PIN không đúng.',
      });
    }

    const now = Date.now();
    if (record.lockedUntilMs > now) {
      const remainingMin = Math.ceil((record.lockedUntilMs - now) / 60000);
      return res.status(429).json({
        code: 'PIN_LOCKED',
        message: `Tài khoản tạm khóa do nhập sai PIN 5 lần. Vui lòng thử lại sau ${remainingMin} phút.`,
      });
    }

    if (!verifyPin(pin, record.pinHash)) {
      record.failedAttempts += 1;
      if (record.failedAttempts >= 5) {
        record.lockedUntilMs = now + 15 * 60 * 1000;
        record.failedAttempts = 0;
        return res.status(429).json({
          code: 'PIN_LOCKED',
          message: 'Bạn đã nhập sai mã PIN 5 lần. Tài khoản bị khóa trong 15 phút.',
        });
      }
      return res.status(401).json({
        code: 'INVALID_CREDENTIALS',
        message: `Số điện thoại hoặc mã PIN không đúng (còn ${5 - record.failedAttempts} lần thử).`,
      });
    }

    // Bind first device if none bound yet
    if (deviceId) {
      if (record.deviceId && record.deviceId !== deviceId) {
        return res.status(403).json({
          code: 'DEVICE_MISMATCH',
          message: 'Tài khoản này đang gắn với thiết bị khác. Liên hệ Admin để mở khóa thiết bị.',
        });
      }
      if (!record.deviceId) {
        record.deviceId = deviceId;
      }
    }

    record.failedAttempts = 0;
    const token = crypto.randomBytes(32).toString('hex');
    activeSessions.set(token, {
      phone: record.phone,
      userId: record.userId,
      role: record.role,
      expiresAt: now + 15 * 60 * 1000,
    });

    return res.json({
      accessToken: token,
      expiresInSec: 900,
      user: {
        id: record.userId,
        phone: record.phone,
        fullName: record.fullName,
        role: record.role,
        siteId: record.siteId,
        teamId: record.teamId || null,
        mustChangePin: record.mustChangePin,
        deviceBound: Boolean(record.deviceId),
      },
      serverTime: formatVietnamTime(new Date()),
    });
  });

  app.post('/api/v1/auth/change-pin', (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
    const session = token ? activeSessions.get(token) : undefined;
    if (!session || session.expiresAt < Date.now()) {
      return res.status(401).json({
        code: 'UNAUTHORIZED',
        message: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.',
      });
    }

    const parsed = changePinSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Mã PIN mới không hợp lệ.',
      });
    }

    const { currentPin, newPin } = parsed.data;
    if (WEAK_PINS.has(newPin)) {
      return res.status(400).json({
        code: 'WEAK_PIN',
        message: 'Mã PIN quá dễ đoán (như 000000, 123456). Vui lòng chọn mã PIN khác.',
      });
    }

    const record = pinStore.get(session.phone);
    if (!record || !verifyPin(currentPin, record.pinHash)) {
      return res.status(400).json({
        code: 'INVALID_CURRENT_PIN',
        message: 'Mã PIN hiện tại không chính xác.',
      });
    }

    record.pinHash = hashPin(newPin);
    record.mustChangePin = false;
    return res.json({
      ok: true,
      message: 'Đổi mã PIN thành công.',
    });
  });

  app.post('/api/v1/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (token) activeSessions.delete(token);
    res.json({ ok: true });
  });

  // Sprint 4: Field-level AES-256-GCM PII Vault endpoints (CCCD / Bank account)
  app.post('/api/v1/security/encrypt-pii', (req, res) => {
    const schema = z.object({
      plaintext: z.string().min(3).max(160),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Dữ liệu cần mã hóa không hợp lệ.' });
    }
    return res.json({
      algorithm: 'AES-256-GCM',
      ciphertext: encryptPiiField(parsed.data.plaintext),
      encryptedAt: formatVietnamTime(new Date()),
    });
  });

  app.post('/api/v1/security/decrypt-pii', (req, res) => {
    const schema = z.object({
      ciphertext: z.string().min(10).max(600),
      actorRole: z.enum(['ADMIN', 'ACCOUNTANT', 'WORKER', 'COMMANDER', 'ENGINEER', 'TEAM_LEADER']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Bản mã PII không hợp lệ.' });
    }
    if (parsed.data.actorRole !== 'ADMIN' && parsed.data.actorRole !== 'ACCOUNTANT') {
      return res.status(403).json({ code: 'FORBIDDEN', message: 'Chỉ Admin hoặc Kế toán mới có quyền giải mã hồ sơ PII.' });
    }
    const plaintext = decryptPiiField(parsed.data.ciphertext);
    if (plaintext === null) {
      return res.status(422).json({ code: 'DECRYPT_FAILED', message: 'Không thể giải mã bản ghi PII.' });
    }
    return res.json({
      algorithm: 'AES-256-GCM',
      plaintext,
      decryptedAt: formatVietnamTime(new Date()),
    });
  });

  app.post('/api/v1/security/reset-device', (req, res) => {
    const schema = z
      .object({
        phone: z.string().regex(/^0\d{9}$/).optional(),
        workerId: z.string().min(2).max(128).optional(),
        actorRole: z.string().optional(),
        actorName: z.string().optional(),
      })
      .refine((v) => Boolean(v.phone || v.workerId), {
        message: 'Cần cung cấp số điện thoại hoặc mã nhân sự.',
      });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Thông tin mở khóa thiết bị không hợp lệ.' });
    }
    let record = parsed.data.phone ? pinStore.get(parsed.data.phone) : undefined;
    if (!record && parsed.data.workerId) {
      for (const item of pinStore.values()) {
        if (item.userId === parsed.data.workerId) {
          record = item;
          break;
        }
      }
    }
    if (record) {
      record.deviceId = null;
      record.failedAttempts = 0;
      record.lockedUntilMs = 0;
    }
    return res.json({ ok: true, message: 'Đã mở khóa thiết bị gắn kết trên máy chủ.' });
  });

  return app;
}

async function startServer() {
  const app = buildApp();
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cong truong ao server listening on http://0.0.0.0:${PORT}`);
  });
}

// On Vercel the app is exported via api/index.ts as a serverless function.
if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
