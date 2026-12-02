import React, { useState } from 'react';
import { ShieldCheck, MapPin, Clock, Lock } from 'lucide-react';

interface ConsentModalProps {
  userName: string;
  onAccept: () => Promise<void> | void;
  submitting: boolean;
}

export const ConsentModal: React.FC<ConsentModalProps> = ({
  userName,
  onAccept,
  submitting,
}) => {
  const [checked, setChecked] = useState(false);

  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
    >
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[#EBF4FB] dark:bg-[#0B4A7D]/30 text-[#0B4A7D] dark:text-sky-300 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 · Nghị định 356/2025/NĐ-CP
            </p>
            <h1 id="consent-title" className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              Xác nhận đồng ý xử lý dữ liệu vị trí
            </h1>
          </div>
        </div>

        <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          Chào <strong>{userName}</strong>. Trước khi bắt đầu sử dụng <strong>Công trường ảo</strong>, vui lòng xem rõ phạm vi thu thập dữ liệu phục vụ chấm công:
        </p>

        <div className="mt-5 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
          <div className="p-4 flex items-start gap-3">
            <Clock className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Chỉ ghi nhận vị trí trong khung giờ ca làm việc
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Ứng dụng hoàn toàn không theo dõi vị trí ngoài giờ ca, ngày nghỉ phép hoặc ngày lễ.
              </p>
            </div>
          </div>

          <div className="p-4 flex items-start gap-3">
            <MapPin className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Mục đích và quyền xem dữ liệu
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Vị trí chỉ dùng để xác nhận 4 mốc chấm công và đảm bảo an toàn lao động. Công nhân chỉ thấy mình; Tổ trưởng thấy tổ; Chỉ huy trưởng thấy công trường được giao.
              </p>
            </div>
          </div>

          <div className="p-4 flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Thời hạn lưu trữ và bảo vệ
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Lịch sử vị trí trực tiếp tự động xóa sau 30 ngày; ảnh chấm công và điểm GPS thô lưu tối đa 13 tháng. Số CCCD và tài khoản ngân hàng được mã hóa riêng.
              </p>
            </div>
          </div>
        </div>

        <label className="mt-5 flex items-start gap-3 cursor-pointer select-none p-3 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/60">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            className="mt-1 h-5 w-5 rounded border-slate-300 text-[#0B4A7D] focus:ring-[#0B4A7D]"
          />
          <span className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
            Tôi đã đọc và đồng ý cho hệ thống <strong>Công trường ảo</strong> thu thập vị trí GPS trong khung giờ làm việc để phục vụ chấm công và tính lương.
          </span>
        </label>

        <button
          type="button"
          disabled={!checked || submitting}
          onClick={() => void onAccept()}
          className="mt-5 w-full min-h-[56px] rounded-xl bg-[#0B4A7D] text-white text-base font-semibold hover:bg-[#083861] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          {submitting ? 'Đang lưu xác nhận...' : 'Đồng ý và tiếp tục'}
        </button>
      </div>
    </div>
  );
};
