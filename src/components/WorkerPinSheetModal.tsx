import React, { useState } from 'react';
import { X, Printer, Download, Copy, KeyRound, AlertTriangle } from 'lucide-react';
import {
  ISSUE_STATUS_LABELS,
  buildCredentialsCsv,
  buildShareMessage,
  type IssuedCredential,
} from '../lib/workerCredentials';

interface Props {
  title: string;
  rows: IssuedCredential[];
  error?: string | null;
  onClose: () => void;
}

export const WorkerPinSheetModal: React.FC<Props> = ({ title, rows, error, onClose }) => {
  const [copied, setCopied] = useState<string | null>(null);
  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const issued = rows.filter((r) => r.status === 'ISSUED' && r.pin);
  const others = rows.filter((r) => r.status !== 'ISSUED');

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 1800);
    } catch {
      setCopied(null);
    }
  };

  const downloadCsv = () => {
    const blob = new Blob([buildCredentialsCsv(issued)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phieu-tai-khoan-cong-nhan-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-sheet-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 print:bg-white print:p-0"
    >
      <div className="w-full max-w-3xl max-h-[90vh] overflow-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 print:max-h-none print:border-0 print:rounded-none">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200 dark:border-slate-800 print:border-0">
          <div>
            <h2 id="pin-sheet-title" className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400 print:hidden" />
              {title}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Đăng nhập tại: <span className="font-mono">{appUrl}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng phiếu tài khoản"
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 print:hidden"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-3.5 py-2.5">
              {error}
            </p>
          )}

          {issued.length > 0 && (
            <>
              <p className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg px-3.5 py-2.5 print:hidden">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Mã PIN chỉ hiển thị <strong>một lần</strong> tại đây và không được lưu dạng đọc được. Hãy in, tải
                  CSV hoặc gửi ngay cho công nhân trước khi đóng. Nếu lỡ mất, dùng nút <strong>Cấp lại PIN</strong>.
                </span>
              </p>

              <div className="flex flex-wrap gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[38px] px-3.5 rounded-lg bg-[#0B4A7D] text-white text-xs font-semibold hover:bg-[#083861] inline-flex items-center gap-2"
                >
                  <Printer className="w-4 h-4" /> In phiếu
                </button>
                <button
                  type="button"
                  onClick={downloadCsv}
                  className="min-h-[38px] px-3.5 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 text-xs font-semibold hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25 inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" /> Tải CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void copy(issued.map((r) => buildShareMessage(r, appUrl)).join('\n\n'), 'all')
                  }
                  className="min-h-[38px] px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2"
                >
                  <Copy className="w-4 h-4" /> {copied === 'all' ? 'Đã sao chép' : 'Sao chép tin nhắn (tất cả)'}
                </button>
              </div>

              <table className="w-full text-sm text-left">
                <thead className="text-xs text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">Họ và tên</th>
                    <th className="py-2 pr-3 font-semibold">SĐT đăng nhập</th>
                    <th className="py-2 pr-3 font-semibold">Mã PIN</th>
                    <th className="py-2 font-semibold print:hidden">Gửi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {issued.map((r) => (
                    <tr key={r.workerId}>
                      <td className="py-2 pr-3 font-medium text-slate-900 dark:text-white">{r.fullName}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums">{r.phone}</td>
                      <td className="py-2 pr-3 font-mono tabular-nums tracking-widest font-bold text-[#0B4A7D] dark:text-sky-300">
                        {r.pin}
                      </td>
                      <td className="py-2 print:hidden">
                        <button
                          type="button"
                          onClick={() => void copy(buildShareMessage(r, appUrl), r.workerId)}
                          className="text-xs font-semibold text-[#0B4A7D] dark:text-sky-300 hover:underline"
                        >
                          {copied === r.workerId ? 'Đã sao chép' : 'Sao chép tin nhắn'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}

          {others.length > 0 && (
            <div className="print:hidden">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Không cấp PIN ({others.length})</p>
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                {others.map((r) => (
                  <li key={r.workerId}>
                    <span className="font-medium text-slate-800 dark:text-slate-200">{r.fullName}</span> ({r.phone || '—'}):{' '}
                    {ISSUE_STATUS_LABELS[r.status]}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {rows.length === 0 && !error && (
            <p className="text-sm text-slate-500 dark:text-slate-400">Không có tài khoản nào cần cấp.</p>
          )}
        </div>
      </div>
    </div>
  );
};
