import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, Printer, X, Lock, Unlock } from 'lucide-react';
import type {
  Company,
  PayrollPeriodRecord,
  Site,
  WorkerPayrollLine,
  WorkerTimesheetRow,
} from '../shared/types';
import {
  downloadTimesheetAndPayrollExcel,
  formatMonthLabel,
} from '../shared/payrollEngine';

export type PrintReportMode = 'timesheet' | 'payroll';

interface PayrollPrintModalProps {
  initialMode: PrintReportMode;
  company: Company;
  site: Site;
  monthKey: string;
  period: PayrollPeriodRecord;
  dates: string[];
  timesheetRows: WorkerTimesheetRow[];
  payrollLines: WorkerPayrollLine[];
  preparedByName: string;
  onExportExcelSuccess?: (fileName: string) => void;
  onClose: () => void;
}

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

export const PayrollPrintModal: React.FC<PayrollPrintModalProps> = ({
  initialMode,
  company,
  site,
  monthKey,
  period,
  dates,
  timesheetRows,
  payrollLines,
  preparedByName,
  onExportExcelSuccess,
  onClose,
}) => {
  const [mode, setMode] = useState<PrintReportMode>(initialMode);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    document.body.classList.add('printing-report-modal');
    return () => {
      document.body.classList.remove('printing-report-modal');
    };
  }, []);

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadExcel = () => {
    const fileName = downloadTimesheetAndPayrollExcel({
      company,
      site,
      monthKey,
      periodStatus: period.status,
      dates,
      timesheetRows,
      payrollLines,
    });
    setExportNotice(`Đã tải xuống tệp Excel 3 sheet: ${fileName}`);
    onExportExcelSuccess?.(fileName);
  };

  const totals = payrollLines.reduce(
    (acc, line) => {
      acc.workUnits += line.totalWorkUnits;
      acc.baseWage += line.baseWagePay;
      acc.dailyAllowance += line.dailyAllowancePay;
      acc.otHours += line.approvedOtHours;
      acc.otPay += line.approvedOtPay;
      acc.extra += line.extraAllowances + line.bonuses;
      acc.deductions += line.totalDeductions;
      acc.netPay += line.netPay;
      return acc;
    },
    {
      workUnits: 0,
      baseWage: 0,
      dailyAllowance: 0,
      otHours: 0,
      otPay: 0,
      extra: 0,
      deductions: 0,
      netPay: 0,
    }
  );

  const monthLabel = formatMonthLabel(monthKey);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="print-modal-title"
      data-testid="payroll-print-modal"
    >
      <div className="w-full max-w-[1160px] max-h-[92vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col overflow-hidden">
        {/* Top Control Toolbar (hidden on print) */}
        <div className="no-print px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="print-modal-title" className="text-sm font-bold text-slate-900 dark:text-white">
              Xem trước bản in A4 ngang &amp; Xuất báo cáo ({monthLabel})
            </h2>
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-950">
              <button
                type="button"
                data-testid="print-mode-timesheet-btn"
                onClick={() => setMode('timesheet')}
                className={`min-h-[34px] px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'timesheet'
                    ? 'bg-[#0B4A7D] text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Bảng chấm công tháng
              </button>
              <button
                type="button"
                data-testid="print-mode-payroll-btn"
                onClick={() => setMode('payroll')}
                className={`min-h-[34px] px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'payroll'
                    ? 'bg-[#0B4A7D] text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Bảng thanh toán lương
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="print-modal-excel-btn"
              onClick={handleDownloadExcel}
              className="min-h-[36px] px-3.5 rounded-lg border border-emerald-700 text-emerald-800 dark:text-emerald-300 dark:border-emerald-600 bg-white dark:bg-slate-950 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Tải Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              data-testid="print-modal-pdf-btn"
              onClick={handlePrint}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#0B4A7D] text-white text-xs font-semibold hover:bg-[#083861] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>In / Lưu PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng bản xem trước in"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {exportNotice && (
          <div
            role="status"
            className="no-print px-5 py-2.5 bg-emerald-50 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300"
          >
            {exportNotice}
          </div>
        )}

        {/* Printable A4 Landscape Sheet */}
        <div className="flex-1 overflow-auto p-5 sm:p-8 bg-slate-100 dark:bg-slate-950">
          <article className="print-report-sheet bg-white text-slate-900 border border-slate-300 rounded-lg p-6 sm:p-8 space-y-5 min-w-[920px]">
            {/* Formal Vietnamese Administrative Header */}
            <div className="flex items-start justify-between gap-6 border-b border-slate-300 pb-4">
              <div className="space-y-0.5 text-xs">
                <p className="font-bold uppercase tracking-wide text-slate-900">{company.name}</p>
                <p className="text-slate-600">
                  Mã số thuế: <span className="font-mono tabular-nums">{company.taxCode}</span>
                </p>
                <p className="text-slate-600">
                  Công trình: <strong className="text-slate-900">{site.code} — {site.name}</strong>
                </p>
                <p className="text-slate-500">{site.address}</p>
              </div>

              <div className="text-center text-xs shrink-0">
                <p className="font-bold uppercase text-slate-900">
                  CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                </p>
                <p className="font-semibold text-slate-700 underline underline-offset-4">
                  Độc lập - Tự do - Hạnh phúc
                </p>
                <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold">
                  {period.status === 'LOCKED' ? (
                    <span className="text-emerald-700 inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      ĐÃ CHỐT KỲ {monthKey}
                    </span>
                  ) : (
                    <span className="text-amber-700 inline-flex items-center gap-1">
                      <Unlock className="w-3 h-3" />
                      ĐANG MỞ · TẠM TÍNH
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Sheet Title */}
            <div className="text-center space-y-1">
              <h1 className="text-lg font-bold uppercase tracking-tight text-slate-900">
                {mode === 'timesheet'
                  ? `BẢNG CHẤM CÔNG CHI TIẾT ${monthLabel.toUpperCase()}`
                  : `BẢNG THANH TOÁN TIỀN CÔNG & TĂNG CA ${monthLabel.toUpperCase()}`}
              </h1>
              <p className="text-xs text-slate-600">
                Đơn vị tính: {mode === 'timesheet' ? 'Ngày công (X=1,0 · X/2=0,5 · P=Phép · L=Lễ · KL=Không lương · V=Vắng · TC=Tăng ca)' : 'Việt Nam Đồng (VNĐ)'}
              </p>
            </div>

            {/* Table Body */}
            {mode === 'timesheet' ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[10px] leading-tight">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800">
                      <th className="border border-slate-300 px-1.5 py-1.5 text-center">STT</th>
                      <th className="border border-slate-300 px-1.5 py-1.5 text-left">Mã NV</th>
                      <th className="border border-slate-300 px-2 py-1.5 text-left min-w-[130px]">Họ và tên</th>
                      {dates.map((d) => {
                        const isSun = new Date(`${d}T00:00:00Z`).getUTCDay() === 0;
                        return (
                          <th
                            key={d}
                            className={`border border-slate-300 px-0.5 py-1.5 text-center font-mono tabular-nums ${
                              isSun ? 'bg-slate-200 text-slate-600' : ''
                            }`}
                          >
                            {Number(d.slice(8, 10))}
                          </th>
                        );
                      })}
                      <th className="border border-slate-300 px-1.5 py-1.5 text-right">Công</th>
                      <th className="border border-slate-300 px-1.5 py-1.5 text-right">TC(h)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timesheetRows.map((row, idx) => (
                      <tr key={row.worker.id}>
                        <td className="border border-slate-300 px-1.5 py-1 text-center font-mono tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="border border-slate-300 px-1.5 py-1 font-mono tabular-nums whitespace-nowrap">
                          {row.worker.employeeCode}
                        </td>
                        <td className="border border-slate-300 px-2 py-1 font-medium whitespace-nowrap">
                          {row.worker.fullName}
                        </td>
                        {row.cells.map((cell) => {
                          const sym =
                            cell.isFuture && cell.summary.symbol === 'V'
                              ? ''
                              : cell.isSunday && cell.summary.symbol === 'V'
                              ? 'CN'
                              : cell.summary.symbol;
                          return (
                            <td
                              key={cell.date}
                              className={`border border-slate-300 px-0.5 py-1 text-center font-mono ${
                                cell.isSunday ? 'bg-slate-100 text-slate-400' : ''
                              } ${sym === '?' ? 'bg-amber-100 font-bold text-amber-900' : ''}`}
                            >
                              {sym}
                            </td>
                          );
                        })}
                        <td className="border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums font-bold">
                          {row.totalWorkUnits.toLocaleString('vi-VN', {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums">
                          {row.approvedOtHours > 0
                            ? row.approvedOtHours.toLocaleString('vi-VN', {
                                minimumFractionDigits: 1,
                                maximumFractionDigits: 1,
                              })
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[11px] leading-snug">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800">
                      <th className="border border-slate-300 px-2 py-2 text-center">STT</th>
                      <th className="border border-slate-300 px-2 py-2 text-left">Mã NV</th>
                      <th className="border border-slate-300 px-2 py-2 text-left">Họ và tên / Tổ</th>
                      <th className="border border-slate-300 px-2 py-2 text-right">Tổng công</th>
                      <th className="border border-slate-300 px-2 py-2 text-right">Lương ngày công</th>
                      <th className="border border-slate-300 px-2 py-2 text-right">PC theo công</th>
                      <th className="border border-slate-300 px-2 py-2 text-right">Tăng ca (h / đ)</th>
                      <th className="border border-slate-300 px-2 py-2 text-right">PC khác &amp; Thưởng</th>
                      <th className="border border-slate-300 px-2 py-2 text-right">Tạm ứng / Trừ</th>
                      <th className="border border-slate-300 px-2 py-2 text-right font-bold">THỰC LĨNH</th>
                      <th className="border border-slate-300 px-2 py-2 text-center min-w-[72px]">Ký nhận</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payrollLines.map((line, idx) => (
                      <tr key={line.worker.id}>
                        <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 font-mono tabular-nums whitespace-nowrap">
                          {line.worker.employeeCode}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5">
                          <div className="font-semibold text-slate-900">{line.worker.fullName}</div>
                          <div className="text-[10px] text-slate-500">
                            {line.teamName}
                            {line.hasRateSplit && (
                              <span className="ml-1 text-[#0B4A7D] font-medium">
                                · Tách {line.segments.length} đoạn đơn giá
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums">
                          {line.totalWorkUnits.toLocaleString('vi-VN', {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums">
                          {formatVnd(line.baseWagePay)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums">
                          {formatVnd(line.dailyAllowancePay)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {line.approvedOtHours > 0
                            ? `${line.approvedOtHours.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}h / ${formatVnd(line.approvedOtPay)}`
                            : '0đ'}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums">
                          {formatVnd(line.extraAllowances + line.bonuses)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums text-red-700">
                          {line.totalDeductions > 0 ? `-${formatVnd(line.totalDeductions)}` : '0đ'}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums font-bold text-slate-900">
                          {formatVnd(line.netPay)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5" />
                      </tr>
                    ))}
                    <tr className="bg-slate-100 font-bold">
                      <td colSpan={3} className="border border-slate-300 px-2 py-2 text-right uppercase">
                        Tổng cộng ({payrollLines.length} nhân sự)
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                        {totals.workUnits.toLocaleString('vi-VN', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                        {formatVnd(totals.baseWage)}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                        {formatVnd(totals.dailyAllowance)}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                        {totals.otHours.toLocaleString('vi-VN', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}
                        h / {formatVnd(totals.otPay)}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                        {formatVnd(totals.extra)}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums text-red-700">
                        {totals.deductions > 0 ? `-${formatVnd(totals.deductions)}` : '0đ'}
                      </td>
                      <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums text-[#0B4A7D]">
                        {formatVnd(totals.netPay)}
                      </td>
                      <td className="border border-slate-300 px-2 py-2" />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {/* Formal 3-Role Vietnamese Signature Block */}
            <div
              data-testid="print-signature-blocks"
              className="grid grid-cols-3 gap-6 pt-6 text-center text-xs"
            >
              <div className="space-y-1">
                <p className="font-bold uppercase text-slate-900">Người lập biểu / Kế toán</p>
                <p className="italic text-slate-500">(Ký, ghi rõ họ tên)</p>
                <div className="h-16" />
                <p className="font-semibold text-slate-800">{preparedByName}</p>
              </div>

              <div className="space-y-1">
                <p className="font-bold uppercase text-slate-900">Chỉ huy trưởng công trường</p>
                <p className="italic text-slate-500">(Ký, ghi rõ họ tên)</p>
                <div className="h-16" />
                <p className="font-semibold text-slate-800">
                  {period.lockedByName || 'Trần Văn Hùng'}
                </p>
              </div>

              <div className="space-y-1">
                <p className="font-bold uppercase text-slate-900">Giám đốc phê duyệt</p>
                <p className="italic text-slate-500">(Ký, ghi rõ họ tên và đóng dấu)</p>
                <div className="h-16" />
                <p className="font-semibold text-slate-800">Nguyễn Trọng Cao</p>
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
};
