import React, { useMemo, useState } from 'react';
import {
  X,
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Sparkles,
} from 'lucide-react';
import {
  autoMapExcelColumns,
  buildImportErrorReportWorkbook,
  buildSampleWorkersWorkbook,
  evaluateWorkerImportRows,
  parseSpreadsheetBuffer,
  type ColumnMapping,
} from '../shared/excelImport';
import type { Site, Team, WorkerProfile } from '../shared/types';

interface WorkerImportModalProps {
  site: Site;
  teams: Team[];
  existingWorkers: WorkerProfile[];
  onClose: () => void;
  onConfirmImport: (payload: {
    fileName: string;
    preview: ReturnType<typeof evaluateWorkerImportRows>;
  }) => void;
}

function triggerBytesDownload(bytes: Uint8Array, fileName: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const MAPPING_FIELDS: Array<{ key: keyof ColumnMapping; label: string; required?: boolean }> = [
  { key: 'employeeCode', label: 'Mã nhân sự', required: true },
  { key: 'fullName', label: 'Họ và tên', required: true },
  { key: 'phone', label: 'Số điện thoại (10 số VN)', required: true },
  { key: 'role', label: 'Vai trò' },
  { key: 'teamName', label: 'Tổ đội' },
  { key: 'trade', label: 'Bậc thợ / Chức danh' },
  { key: 'dailyRate', label: 'Đơn giá ngày công', required: true },
  { key: 'dailyAllowance', label: 'Phụ cấp ngày' },
];

export const WorkerImportModal: React.FC<WorkerImportModalProps> = ({
  site,
  teams,
  existingWorkers,
  onClose,
  onConfirmImport,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({
    employeeCode: '',
    fullName: '',
    phone: '',
    role: '',
    teamName: '',
    trade: '',
    dailyRate: '',
    dailyAllowance: '',
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const defaultTeamName = teams.find((t) => t.siteId === site.id)?.name || 'Tổ Cốp pha 1';

  const loadFromBuffer = (buffer: ArrayBuffer | Uint8Array, name: string) => {
    setErrorMsg(null);
    const parsed = parseSpreadsheetBuffer(buffer);
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      setErrorMsg('Tệp không có dữ liệu hoặc thiếu dòng tiêu đề.');
      return;
    }
    setFileName(name);
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    setMapping(autoMapExcelColumns(parsed.headers));
    setStep(2);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    loadFromBuffer(buf, file.name);
  };

  const handleLoadQuickSample = () => {
    const bytes = buildSampleWorkersWorkbook(site.code, defaultTeamName);
    loadFromBuffer(bytes, `mau-nhap-nhan-su-${site.code}.xlsx`);
  };

  const handleDownloadTemplate = () => {
    const bytes = buildSampleWorkersWorkbook(site.code, defaultTeamName);
    triggerBytesDownload(bytes, `bieu-mau-nhan-su-${site.code}.xlsx`);
  };

  const preview = useMemo(() => {
    if (rows.length === 0) return null;
    return evaluateWorkerImportRows({
      rows,
      mapping,
      siteId: site.id,
      teams,
      existingWorkers,
    });
  }, [rows, mapping, site.id, teams, existingWorkers]);

  const handleDownloadErrors = () => {
    if (!preview) return;
    const errRows = preview.rows.filter((r) => r.bucket === 'ERROR');
    if (errRows.length === 0) return;
    const bytes = buildImportErrorReportWorkbook(errRows);
    triggerBytesDownload(bytes, `dong-loi-nhap-nhan-su-${site.code}.xlsx`);
  };

  const validImportCount = (preview?.createCount || 0) + (preview?.updateCount || 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="w-full max-w-4xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden my-6 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#0B4A7D] dark:text-sky-400 shrink-0" />
            <div>
              <h2 id="import-modal-title" className="text-lg font-bold text-slate-900 dark:text-white">
                Nhập danh sách nhân sự từ Excel / CSV ({site.code})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Quy trình 4 bước (W-21): Tải tệp → Tự ghép cột → Kiểm tra 4 nhóm &amp; tải file lỗi → Nhập &amp; Hoàn tác trong 24 giờ.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại nhập Excel"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs font-semibold">
          {['1. Tải tệp Excel / CSV', '2. Tự động ghép cột', '3. Kiểm tra 4 nhóm & Nhập'].map((lbl, idx) => {
            const num = (idx + 1) as 1 | 2 | 3;
            return (
              <div
                key={lbl}
                className={`px-3 py-2 rounded-lg ${
                  step === num
                    ? 'bg-[#0B4A7D] text-white'
                    : step > num
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                    : 'bg-white dark:bg-slate-900 text-slate-500 border border-slate-200 dark:border-slate-800'
                }`}
              >
                {lbl}
              </div>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-8 text-center space-y-4">
                <Upload className="w-10 h-10 mx-auto text-[#0B4A7D] dark:text-sky-400" />
                <div>
                  <p className="text-base font-bold text-slate-900 dark:text-white">
                    Chọn tệp bảng tính nhân sự (.xlsx, .xls, .csv)
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Hệ thống tự nhận diện tiêu đề tiếng Việt/Anh, kiểm tra SĐT 10 số VN và phát hiện trùng lặp trước khi ghi vào dữ liệu.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <label className="min-h-[42px] px-4 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] inline-flex items-center gap-2 cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>Chọn tệp từ máy</span>
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={(e) => void handleFileChange(e)}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleLoadQuickSample}
                    className="min-h-[42px] px-4 rounded-lg border border-[#0B4A7D] text-[#0B4A7D] dark:text-sky-300 text-sm font-semibold hover:bg-[#EBF4FB] dark:hover:bg-[#0B4A7D]/25 inline-flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Dùng file mẫu kiểm thử (4 dòng)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="min-h-[42px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>Tải biểu mẫu (.xlsx)</span>
                  </button>
                </div>
              </div>

              {errorMsg && (
                <p role="alert" className="text-sm rounded-lg px-3.5 py-2.5 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </p>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm text-slate-700 dark:text-slate-200">
                  Tệp đã đọc: <strong className="font-mono">{fileName}</strong> ({rows.length} dòng dữ liệu)
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {MAPPING_FIELDS.map((field) => (
                  <div
                    key={field.key}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <label htmlFor={`map-${field.key}`} className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {field.label}
                      {field.required && <span className="text-red-600 ml-0.5">*</span>}
                    </label>
                    <select
                      id={`map-${field.key}`}
                      value={mapping[field.key]}
                      onChange={(e) => setMapping({ ...mapping, [field.key]: e.target.value })}
                      className="min-h-[36px] max-w-[190px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    >
                      <option value="">-- Không ghép --</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && preview && (
            <div className="space-y-4">
              {/* 4 Classification Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30">
                  <p className="text-xs text-emerald-800 dark:text-emerald-300 font-medium">Tạo mới</p>
                  <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                    {preview.createCount}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30">
                  <p className="text-xs text-[#0B4A7D] dark:text-sky-300 font-medium">Cập nhật</p>
                  <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-[#0B4A7D] dark:text-sky-400">
                    {preview.updateCount}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30">
                  <p className="text-xs text-red-800 dark:text-red-300 font-medium">Dòng lỗi</p>
                  <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-red-600 dark:text-red-400">
                    {preview.errorCount}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">Bỏ qua (trùng khớp)</p>
                  <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-slate-700 dark:text-slate-200">
                    {preview.skipCount}
                  </p>
                </div>
              </div>

              {preview.errorCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-300">
                  <span>
                    Có <strong>{preview.errorCount} dòng lỗi</strong> sẽ tự động bỏ qua khi nhập. Bạn có thể tải file lỗi để chỉnh sửa sau.
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadErrors}
                    className="min-h-[32px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 font-semibold text-amber-800 dark:text-amber-300 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Tải file lỗi (.xlsx)</span>
                  </button>
                </div>
              )}

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Dòng</th>
                        <th className="py-2.5 px-3 font-semibold">Phân loại</th>
                        <th className="py-2.5 px-3 font-semibold">Mã NV</th>
                        <th className="py-2.5 px-3 font-semibold">Họ và tên</th>
                        <th className="py-2.5 px-3 font-semibold">SĐT</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Đơn giá ngày</th>
                        <th className="py-2.5 px-3 font-semibold">Chi tiết kiểm tra</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {preview.rows.map((r) => (
                        <tr key={r.rowIndex}>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">#{r.rowIndex}</td>
                          <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                            <span
                              className={
                                r.bucket === 'CREATE'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : r.bucket === 'UPDATE'
                                  ? 'text-[#0B4A7D] dark:text-sky-400'
                                  : r.bucket === 'ERROR'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-500'
                              }
                            >
                              {r.bucket === 'CREATE'
                                ? 'Tạo mới'
                                : r.bucket === 'UPDATE'
                                ? 'Cập nhật'
                                : r.bucket === 'ERROR'
                                ? 'Lỗi'
                                : 'Bỏ qua'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">
                            {r.raw[mapping.employeeCode] || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">
                            {r.raw[mapping.fullName] || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">
                            {r.raw[mapping.phone] || '—'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                            {r.normalized ? `${r.normalized.dailyRate.toLocaleString('vi-VN')}đ` : r.raw[mapping.dailyRate] || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                            {r.bucket === 'ERROR' ? (
                              <span className="text-red-600 dark:text-red-400">{r.errors.join(' ')}</span>
                            ) : r.bucket === 'CREATE' ? (
                              'Sẵn sàng tạo mới hồ sơ & cấp PIN mặc định'
                            ) : r.bucket === 'UPDATE' ? (
                              'Cập nhật thông tin bậc thợ / đơn giá mới'
                            ) : (
                              'Dữ liệu trùng khớp hoàn toàn, bỏ qua'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2) : onClose())}
            className="min-h-[40px] px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{step > 1 ? 'Quay lại' : 'Đóng'}</span>
          </button>

          {step === 2 && (
            <button
              type="button"
              onClick={() => setStep(3)}
              className="min-h-[40px] px-5 rounded-lg bg-[#0B4A7D] text-white text-sm font-semibold hover:bg-[#083861] inline-flex items-center gap-1.5"
            >
              <span>Kiểm tra dữ liệu</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          {step === 3 && preview && (
            <button
              type="button"
              disabled={validImportCount === 0}
              onClick={() => onConfirmImport({ fileName, preview })}
              className="min-h-[40px] px-5 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-40 inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Xác nhận nhập ({validImportCount} nhân sự)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
