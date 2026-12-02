import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-lg bg-[#0B4A7D] text-white font-medium hover:bg-[#083861] transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-2 text-xs min-h-[40px]' : 'w-full px-4 py-3 text-sm min-h-[48px]'
        }`}
      >
        <Download className="w-4 h-4" />
        <span>Cài đặt ứng dụng</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-2 text-xs min-h-[40px]' : 'w-full px-4 py-3 text-sm min-h-[48px]'
        }`}
      >
        <Smartphone className="w-4 h-4" />
        <span>{isIOS ? 'Cài lên iPhone' : 'Cài ứng dụng lên máy'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6">
            <div className="flex items-center justify-between gap-4">
              <h2 id="pwa-guide-title" className="text-base font-semibold text-slate-900 dark:text-white">
                Cài Công trường ảo lên màn hình chính
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Đóng hướng dẫn cài đặt"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
              {isIOS ? (
                <>
                  <li>Chạm nút <strong>Chia sẻ</strong> ở thanh dưới cùng trình duyệt Safari.</li>
                  <li>Cuộn xuống và chọn <strong>Thêm vào Màn hình chính</strong>.</li>
                  <li>Bấm <strong>Thêm</strong> để mở ứng dụng toàn màn hình như app gốc.</li>
                </>
              ) : (
                <>
                  <li>Mở trình đơn trình duyệt (Chrome / Edge) ở góc trên bên phải.</li>
                  <li>Chọn <strong>Cài đặt ứng dụng</strong> hoặc <strong>Thêm vào Màn hình chính</strong>.</li>
                  <li>Xác nhận để dùng nhanh ngay cả khi sóng yếu trên công trường.</li>
                </>
              )}
            </ol>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-lg bg-[#0B4A7D] text-white text-sm font-medium hover:bg-[#083861] transition-colors"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-4 left-4 right-4 md:right-auto z-50 flex items-center gap-2.5 rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-medium text-white shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Đang mất mạng — Dữ liệu tạm lưu trên máy và sẽ tự gửi khi có sóng.</span>
    </div>
  );
};
