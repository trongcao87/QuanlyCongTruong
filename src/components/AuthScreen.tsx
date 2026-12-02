import React, { useState } from 'react';
import { HardHat, Phone, KeyRound, ShieldCheck, ArrowRight, Sun, Moon } from 'lucide-react';
import { ROLE_LABELS, type UserRole } from '../shared/types';
import { PWAInstallButton } from './PWAInstallButton';

/** Bản dùng thật: không điền sẵn tài khoản, không có nút tài khoản mẫu/demo. */
export const LIVE_MODE = import.meta.env.VITE_LIVE_MODE === 'true';

const DEVICE_ID_KEY = 'cta-device-id';

/** Mã thiết bị ngẫu nhiên, tạo một lần và lưu trong máy (dùng để khóa tài khoản vào 1 điện thoại). */
export function getOrCreateDeviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_ID_KEY);
    if (saved && saved.length >= 8) return saved;
    const fresh =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(DEVICE_ID_KEY, fresh);
    return fresh;
  } catch {
    return `session-${Math.random().toString(36).slice(2, 14)}`;
  }
}

export interface PinAuthSuccess {
  /** Bản demo: token phiên trong bộ nhớ server. */
  accessToken?: string;
  /** Bản dùng thật: Firebase custom token để đăng nhập Firebase Auth. */
  customToken?: string;
  /** Dữ liệu tối thiểu để chấm công (công trường, vùng, ca, tổ, hồ sơ). */
  bootstrap?: Record<string, unknown>;
  user: {
    id: string;
    phone: string;
    fullName: string;
    role: UserRole;
    siteId: string;
    teamId: string | null;
    mustChangePin: boolean;
    deviceBound: boolean;
  };
}

interface AuthScreenProps {
  onGoogleLogin: () => Promise<void>;
  onPinLoginSuccess: (data: PinAuthSuccess) => void;
  onDemoEnter: (role: UserRole) => void;
  /** Bản demo: đăng nhập bằng PIN vừa cấp cho nhân sự tạo trong phiên (trả true nếu đã xử lý). */
  onDemoPinLogin?: (phone: string, pin: string) => boolean;
  googleLoading: boolean;
  authError: string | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

const SAMPLE_PIN_PRESETS: Array<{ label: string; phone: string; role: UserRole }> = [
  { label: 'Admin hệ thống', phone: '0901000001', role: 'ADMIN' },
  { label: 'Chỉ huy trưởng', phone: '0901000002', role: 'COMMANDER' },
  { label: 'Tổ trưởng', phone: '0901000004', role: 'TEAM_LEADER' },
  { label: 'Công nhân test (CN-099)', phone: '0909888999', role: 'WORKER' },
];

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onGoogleLogin,
  onPinLoginSuccess,
  onDemoEnter,
  onDemoPinLogin,
  googleLoading,
  authError,
  darkMode,
  onToggleDarkMode,
}) => {
  const [authTab, setAuthTab] = useState<'pin' | 'google'>('pin');
  const [phone, setPhone] = useState(LIVE_MODE ? '' : '0901000001');
  const [pin, setPin] = useState(LIVE_MODE ? '' : '246810');
  const [pinLoading, setPinLoading] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    setPinLoading(true);
    try {
      const normalizedPhone = phone.trim().replace(/[\s.-]/g, '').replace(/^\+84/, '0');
      if (!LIVE_MODE && onDemoPinLogin?.(normalizedPhone, pin.trim())) return;
      const res = await fetch('/api/v1/auth/pin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizedPhone,
          pin: pin.trim(),
          // Bản demo giữ mã cố định để thử nhiều máy; bản dùng thật khóa theo từng điện thoại.
          deviceId: LIVE_MODE ? getOrCreateDeviceId() : 'web-browser-sprint0',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPinError(data.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại.');
        return;
      }
      onPinLoginSuccess(data);
    } catch {
      setPinError('Không thể kết nối máy chủ xác thực. Vui lòng thử lại.');
    } finally {
      setPinLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      {/* Minimal clean header */}
      <header className="w-full max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-6">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-9 h-9 rounded-lg bg-[#0B4A7D] text-white flex items-center justify-center">
            <HardHat className="w-5 h-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            Công trường ảo
          </span>
          {!LIVE_MODE && (
            <span className="ml-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-bold tracking-wide">
              BẢN DEMO
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main 2-column desktop / single-column mobile layout */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-8 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left: Clear operational value summary */}
        <section className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <p className="text-sm font-medium text-[#0B4A7D] dark:text-sky-400">
              Hệ thống chấm công GPS 4 mốc · Web Admin &amp; App Công nhân
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              Quản lý công trường minh bạch từ điểm chấm công đến bảng lương
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
              Chấm công tự động theo vùng ranh giới GPS, phát hiện rời vị trí, tổng hợp bảng công lưới Người × Ngày và xuất bảng lương Excel không cần nhập tay.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">4 mốc</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Vào/Ra sáng &amp; chiều</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">1 chạm</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Tối đa 1 thao tác/mốc</p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">6 vai trò</p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Phân quyền theo công trường</p>
            </div>
          </div>

          <div className={LIVE_MODE ? 'hidden' : 'pt-2'}>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-2.5">
              Vào nhanh chế độ xem trước dữ liệu mẫu (1 công trường · 2 tổ · 20 nhân sự):
            </p>
            <div className="flex flex-wrap gap-2">
              {(['ADMIN', 'COMMANDER', 'TEAM_LEADER', 'WORKER'] as UserRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onDemoEnter(r)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-[#0B4A7D] hover:text-[#0B4A7D] dark:hover:text-sky-300 transition-colors whitespace-nowrap"
                >
                  Thử vai {ROLE_LABELS[r]}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Right: Auth Card */}
        <section className="lg:col-span-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 max-w-md mx-auto lg:ml-auto lg:mr-0">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'pin'}
                onClick={() => setAuthTab('pin')}
                className={`flex-1 py-2.5 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  authTab === 'pin'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                SĐT &amp; Mã PIN 6 số
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'google'}
                onClick={() => setAuthTab('google')}
                className={`flex-1 py-2.5 px-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  authTab === 'google'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Google Cloud Admin
              </button>
            </div>

            {authTab === 'pin' ? (
              <form onSubmit={handlePinSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-phone" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Số điện thoại
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0901000001"
                      required
                      className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-pin" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Mã PIN 6 số (do Ban chỉ huy cấp)
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="••••••"
                      required
                      className="w-full min-h-[48px] pl-10 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-mono tabular-nums tracking-widest text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {pinError && (
                  <p role="alert" className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5">
                    {pinError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={pinLoading}
                  className="w-full min-h-[52px] rounded-xl bg-[#0B4A7D] text-white text-base font-semibold hover:bg-[#083861] disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                >
                  <span>{pinLoading ? 'Đang xác thực...' : 'Đăng nhập bằng mã PIN'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className={LIVE_MODE ? 'hidden' : 'pt-3 border-t border-slate-200 dark:border-slate-800'}>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                    Chọn nhanh tài khoản mẫu (mã PIN thử nghiệm: <span className="font-mono tabular-nums font-semibold">246810</span>):
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {SAMPLE_PIN_PRESETS.map((preset) => (
                      <button
                        key={preset.phone}
                        type="button"
                        onClick={() => {
                          setPhone(preset.phone);
                          setPin('246810');
                          setPinError(null);
                        }}
                        className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                      >
                        <div className="text-xs font-medium text-slate-900 dark:text-white truncate">{preset.label}</div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">{preset.phone}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </form>
            ) : (
              <div className="mt-6 space-y-4">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <ShieldCheck className="w-4 h-4 text-[#0B4A7D] dark:text-sky-400" />
                    <span>Đồng bộ trực tiếp Cloud Firestore</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Đăng nhập tài khoản Google quản trị để ghi dữ liệu thực tế vào cơ sở dữ liệu Firebase Firestore và kiểm chứng luật phân quyền bảo mật.
                  </p>
                </div>

                {authError && (
                  <p role="alert" className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5">
                    {authError}
                  </p>
                )}

                <button
                  type="button"
                  disabled={googleLoading}
                  onClick={() => void onGoogleLogin()}
                  className="w-full min-h-[52px] rounded-xl bg-[#0B4A7D] text-white text-base font-semibold hover:bg-[#083861] disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                >
                  <span>{googleLoading ? 'Đang kết nối Google...' : 'Đăng nhập với Google'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};
