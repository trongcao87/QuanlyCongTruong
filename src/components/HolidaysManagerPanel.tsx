import React, { useMemo, useState } from 'react';
import { CalendarDays, Plus, Pencil, Trash2, CheckCircle2, X } from 'lucide-react';
import type { HolidayRecord, Site } from '../shared/types';

interface HolidaysManagerPanelProps {
  holidays: HolidayRecord[];
  sites: Site[];
  canConfigure: boolean;
  onSaveHoliday: (holiday: HolidayRecord, isNew: boolean) => void;
  onDeleteHoliday: (holidayId: string) => void;
}

const HOLIDAY_TYPE_LABELS: Record<HolidayRecord['type'], string> = {
  HOLIDAY: 'Nghỉ lễ hưởng lương (L · 300% tăng ca)',
  COMPENSATORY: 'Nghỉ bù lễ',
  MAKEUP_WORKDAY: 'Ngày làm bù',
};

export const HolidaysManagerPanel: React.FC<HolidaysManagerPanelProps> = ({
  holidays,
  sites,
  canConfigure,
  onSaveHoliday,
  onDeleteHoliday,
}) => {
  const [yearFilter, setYearFilter] = useState<number>(2026);
  const [typeFilter, setTypeFilter] = useState<'ALL' | HolidayRecord['type']>('ALL');
  const [editing, setEditing] = useState<{
    isNew: boolean;
    id: string;
    date: string;
    name: string;
    type: HolidayRecord['type'];
    scopeSiteId: string;
    note: string;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const years = useMemo(() => {
    const set = new Set<number>([2026, 2027]);
    holidays.forEach((h) => set.add(h.year));
    return Array.from(set).sort();
  }, [holidays]);

  const filtered = useMemo(
    () =>
      holidays
        .filter((h) => h.year === yearFilter)
        .filter((h) => (typeFilter === 'ALL' ? true : h.type === typeFilter))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [holidays, yearFilter, typeFilter]
  );

  const openCreate = () => {
    setEditing({
      isNew: true,
      id: `hol-${Date.now()}`,
      date: `${yearFilter}-12-25`,
      name: '',
      type: 'HOLIDAY',
      scopeSiteId: '',
      note: '',
    });
  };

  const openEdit = (h: HolidayRecord) => {
    setEditing({
      isNew: false,
      id: h.id,
      date: h.date,
      name: h.name,
      type: h.type,
      scopeSiteId: h.scopeSiteId || '',
      note: h.note || '',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(editing.date)) return;
    const year = Number(editing.date.slice(0, 4)) || yearFilter;
    onSaveHoliday(
      {
        id: editing.id,
        date: editing.date,
        name: editing.name.trim(),
        type: editing.type,
        scopeSiteId: editing.scopeSiteId || undefined,
        year,
        note: editing.note.trim() || undefined,
      },
      editing.isNew
    );
    setNotice(
      editing.isNew
        ? `Đã thêm ngày "${editing.name.trim()}" (${editing.date}) vào danh mục lịch lễ.`
        : `Đã cập nhật ngày lễ "${editing.name.trim()}" (${editing.date}).`
    );
    setEditing(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Danh mục ngày lễ & Ngày nghỉ bù (W-07)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Chuẩn 11 ngày nghỉ lễ hưởng nguyên lương theo Điều 112 BLLĐ 2019 (ký hiệu L · tăng ca 300%). Hỗ trợ thêm ngày nghỉ bù hoặc làm bù theo công trường.
          </p>
        </div>

        {canConfigure && (
          <button
            type="button"
            onClick={openCreate}
            className="px-4 py-2 rounded-xl bg-[#0B4A7D] hover:bg-[#08385f] text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start"
          >
            <Plus className="w-4 h-4" />
            Thêm ngày lễ / nghỉ bù
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="hover:underline">
            Đóng
          </button>
        </div>
      )}

      {/* Filter strip */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
          {years.map((yr) => (
            <button
              key={yr}
              type="button"
              onClick={() => setYearFilter(yr)}
              className={`px-3 py-1 rounded-lg text-xs font-mono font-semibold ${
                yearFilter === yr
                  ? 'bg-[#0B4A7D] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Năm {yr}
            </button>
          ))}
        </div>

        <select
          aria-label="Lọc loại ngày lễ"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'ALL' | HolidayRecord['type'])}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200"
        >
          <option value="ALL">Tất cả loại ngày ({filtered.length})</option>
          <option value="HOLIDAY">Nghỉ lễ hưởng lương (L)</option>
          <option value="COMPENSATORY">Nghỉ bù</option>
          <option value="MAKEUP_WORKDAY">Làm bù</option>
        </select>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4 font-semibold">Ngày</th>
              <th className="py-3 px-4 font-semibold">Tên dịp lễ / sự kiện</th>
              <th className="py-3 px-4 font-semibold">Phân loại</th>
              <th className="py-3 px-4 font-semibold">Phạm vi</th>
              <th className="py-3 px-4 font-semibold">Ghi chú</th>
              {canConfigure && <th className="py-3 px-4 font-semibold text-right">Quản trị</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((h) => {
              const scopeSite = h.scopeSiteId ? sites.find((s) => s.id === h.scopeSiteId) : null;
              return (
                <tr key={h.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    {h.date}
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">
                    {h.name}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`font-semibold ${
                        h.type === 'HOLIDAY'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : h.type === 'COMPENSATORY'
                          ? 'text-[#0B4A7D] dark:text-sky-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {HOLIDAY_TYPE_LABELS[h.type]}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                    {scopeSite ? `${scopeSite.code} (${scopeSite.name})` : 'Toàn công ty'}
                  </td>
                  <td className="py-3 px-4 text-slate-500 max-w-xs">{h.note || '—'}</td>
                  {canConfigure && (
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(h)}
                          aria-label={`Sửa ${h.name}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#0B4A7D] hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteHoliday(h.id);
                            setNotice(`Đã xóa ngày "${h.name}" khỏi lịch lễ.`);
                          }}
                          aria-label={`Xóa ${h.name}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#0B4A7D]" />
                {editing.isNew ? 'Thêm ngày lễ / nghỉ bù' : 'Chỉnh sửa ngày lễ'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="holiday-date-input" className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ngày (YYYY-MM-DD)
                </label>
                <input
                  id="holiday-date-input"
                  type="date"
                  required
                  value={editing.date}
                  onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="holiday-name-input" className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Tên ngày lễ / sự kiện
                </label>
                <input
                  id="holiday-name-input"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="Ví dụ: Nghỉ bù Giỗ Tổ Hùng Vương"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="holiday-type-select" className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Phân loại
                  </label>
                  <select
                    id="holiday-type-select"
                    value={editing.type}
                    onChange={(e) =>
                      setEditing({ ...editing, type: e.target.value as HolidayRecord['type'] })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="HOLIDAY">Nghỉ lễ (L · 300%)</option>
                    <option value="COMPENSATORY">Nghỉ bù</option>
                    <option value="MAKEUP_WORKDAY">Làm bù</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="holiday-scope-select" className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Phạm vi áp dụng
                  </label>
                  <select
                    id="holiday-scope-select"
                    value={editing.scopeSiteId}
                    onChange={(e) => setEditing({ ...editing, scopeSiteId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-slate-900 dark:text-white"
                  >
                    <option value="">Toàn công ty</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        Riêng {s.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="holiday-note-input" className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Ghi chú (tùy chọn)
                </label>
                <input
                  id="holiday-note-input"
                  type="text"
                  maxLength={200}
                  value={editing.note}
                  onChange={(e) => setEditing({ ...editing, note: e.target.value })}
                  placeholder="Theo thông báo Bộ Nội vụ / Quy định công trường"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#0B4A7D] hover:bg-[#08385f] text-white text-xs font-semibold"
              >
                {editing.isNew ? 'Thêm mới' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
