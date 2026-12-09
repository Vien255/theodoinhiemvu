import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FileDown, FileUp, Plus, Save, Trash2, X } from 'lucide-react';
import type { PublicInvestmentDataset, PublicInvestmentProject } from '../types/mission';
import { boDau, gioVN } from '../utils/missionHelpers';
import {
  classifyProjectStatus,
  computeDisbursementRate,
  exportPublicInvestmentWord,
  formatMillionVnd,
  getDefaultPublicInvestmentTitle,
  isDisbursementMet100,
  parseCapitalAmountToMillion,
  parseDisbursementPercentage,
  parseWordPublicInvestmentFile,
} from '../utils/publicInvestment';

interface PublicInvestmentTabProps {
  dataset: PublicInvestmentDataset;
  loaded: boolean;
  canEdit: boolean;
  onSaveDataset: (next: PublicInvestmentDataset) => Promise<void>;
  onNotify: (msg: string) => void;
}

type InvestmentStatusFilter = 'all' | 'in-progress' | 'completed' | 'not-started' | 'issue';

const PROGRESS_SUGGESTIONS = [
  'Chưa triển khai',
  'Đang lập hồ sơ / Đấu thầu',
  'Đang thi công',
  'Nghiệm thu - Hoàn thành',
  'Đã quyết toán',
  'Vướng mắc GPMB / Chậm tiến độ',
];

export function PublicInvestmentTab({
  dataset,
  loaded,
  canEdit,
  onSaveDataset,
  onNotify,
}: PublicInvestmentTabProps) {
  const [draft, setDraft] = useState<PublicInvestmentDataset>(dataset);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<InvestmentStatusFilter>('all');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Quick-add project state
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newStt, setNewStt] = useState('');
  const [newTenDuAn, setNewTenDuAn] = useState('');
  const [newNguonVon, setNewNguonVon] = useState('');
  const [newKeHoach, setNewKeHoach] = useState('');
  const [newDaGiaiNgan, setNewDaGiaiNgan] = useState('');
  const [newTyLe, setNewTyLe] = useState('');
  const [newTienDo, setNewTienDo] = useState('');
  const [newGhiChu, setNewGhiChu] = useState('');
  const [addError, setAddError] = useState('');

  const [importNotice, setImportNotice] = useState<{
    fileName: string;
    totalParsed: number;
    matchedRows: number;
    warnings: string[];
    previousSnapshot: PublicInvestmentDataset;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const newProjectInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(dataset);
    }
  }, [dataset, dirty]);

  const stats = useMemo(() => {
    const rows = draft.rows;
    const total = rows.length;
    let totalPlan = 0;
    let totalDisbursed = 0;
    let numericPlanCount = 0;
    let completedCount = 0;
    let issueCount = 0;

    for (const r of rows) {
      const p = parseCapitalAmountToMillion(r.keHoachVon);
      const d = parseCapitalAmountToMillion(r.daGiaiNgan);
      if (p !== null) {
        totalPlan += p;
        numericPlanCount++;
      }
      if (d !== null) {
        totalDisbursed += d;
      }
      const bucket = classifyProjectStatus(r);
      if (bucket === 'completed') completedCount++;
      if (bucket === 'issue') issueCount++;
    }

    const overallRate =
      totalPlan > 0 ? Math.round((totalDisbursed / totalPlan) * 1000) / 10 : null;

    return {
      total,
      totalPlan,
      totalDisbursed,
      numericPlanCount,
      overallRate,
      completedCount,
      issueCount,
    };
  }, [draft.rows]);

  const filteredRows = useMemo(() => {
    const q = boDau(query.trim());
    return draft.rows.filter((row) => {
      if (q) {
        const hay = boDau(
          [
            row.stt,
            row.tenDuAn,
            row.nguonVonChuDauTu,
            row.keHoachVon,
            row.daGiaiNgan,
            row.tyLeGiaiNgan,
            row.tienDoThucHien,
            row.ghiChu,
          ].join(' ')
        );
        if (!hay.includes(q)) return false;
      }
      if (statusFilter === 'all') return true;
      return classifyProjectStatus(row) === statusFilter;
    });
  }, [draft.rows, query, statusFilter]);

  const handleCellChange = (
    rowId: string,
    field: keyof PublicInvestmentProject,
    value: string
  ) => {
    setDraft((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        if (r.id !== rowId) return r;
        const updated = { ...r, [field]: value };
        if (field === 'keHoachVon' || field === 'daGiaiNgan') {
          const prevAuto = computeDisbursementRate(r.keHoachVon, r.daGiaiNgan);
          if (!r.tyLeGiaiNgan.trim() || r.tyLeGiaiNgan === prevAuto) {
            updated.tyLeGiaiNgan = computeDisbursementRate(
              updated.keHoachVon,
              updated.daGiaiNgan
            );
          }
        }
        return updated;
      }),
    }));
    setDirty(true);
  };

  const handleYearChange = (nextYearRaw: string) => {
    const num = Number(nextYearRaw);
    if (!Number.isFinite(num) || num < 2020 || num > 2050) return;
    setDraft((prev) => {
      const oldYearPattern = new RegExp(`NĂM\\s+${prev.nam}`, 'i');
      const nextTitle = oldYearPattern.test(prev.tieuDe)
        ? prev.tieuDe.replace(oldYearPattern, `NĂM ${num}`)
        : getDefaultPublicInvestmentTitle(num);
      return {
        ...prev,
        nam: num,
        tieuDe: nextTitle,
      };
    });
    setDirty(true);
  };

  const openQuickAdd = () => {
    setAddError('');
    setNewStt(String(draft.rows.length + 1));
    setAddFormOpen(true);
    setTimeout(() => newProjectInputRef.current?.focus(), 30);
  };

  const handleNewCapitalChange = (field: 'kehoach' | 'giaingan', value: string) => {
    const nextKh = field === 'kehoach' ? value : newKeHoach;
    const nextGn = field === 'giaingan' ? value : newDaGiaiNgan;
    const prevAuto = computeDisbursementRate(newKeHoach, newDaGiaiNgan);
    if (field === 'kehoach') setNewKeHoach(value);
    else setNewDaGiaiNgan(value);
    if (!newTyLe.trim() || newTyLe === prevAuto) {
      setNewTyLe(computeDisbursementRate(nextKh, nextGn));
    }
  };

  const handleAddProjectSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;
    const ten = newTenDuAn.trim();
    if (!ten) {
      setAddError('Vui lòng nhập tên dự án hoặc công trình trước khi thêm.');
      newProjectInputRef.current?.focus();
      return;
    }
    setAddError('');

    const kh = newKeHoach.trim();
    const gn = newDaGiaiNgan.trim();
    const tl = newTyLe.trim() || computeDisbursementRate(kh, gn);
    const nextRow: PublicInvestmentProject = {
      id: `dtc-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      stt: newStt.trim() || String(draft.rows.length + 1),
      tenDuAn: ten,
      nguonVonChuDauTu: newNguonVon.trim(),
      keHoachVon: kh,
      daGiaiNgan: gn,
      tyLeGiaiNgan: tl,
      tienDoThucHien: newTienDo.trim(),
      ghiChu: newGhiChu.trim(),
    };

    const nextRows = [...draft.rows, nextRow].filter(
      (r) =>
        r.tenDuAn.trim() ||
        r.nguonVonChuDauTu.trim() ||
        r.keHoachVon.trim() ||
        r.daGiaiNgan.trim() ||
        r.tyLeGiaiNgan.trim() ||
        r.tienDoThucHien.trim() ||
        r.ghiChu.trim()
    );
    const payload: PublicInvestmentDataset = {
      ...draft,
      capNhatLuc: new Date().toISOString(),
      rows: nextRows,
    };

    setSaving(true);
    try {
      await onSaveDataset(payload);
      setDraft(payload);
      setDirty(false);
      setQuery('');
      setStatusFilter('all');
      setNewStt(String(nextRows.length + 1));
      setNewTenDuAn('');
      setNewNguonVon('');
      setNewKeHoach('');
      setNewDaGiaiNgan('');
      setNewTyLe('');
      setNewTienDo('');
      setNewGhiChu('');
      onNotify(`Đã thêm và lưu dự án "${ten}".`);
      setTimeout(() => newProjectInputRef.current?.focus(), 30);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thêm được dự án mới.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveRow = (rowId: string) => {
    setDraft((prev) => ({
      ...prev,
      rows: prev.rows.filter((r) => r.id !== rowId),
    }));
    setDirty(true);
  };

  const handleSaveManual = async () => {
    if (!canEdit || saving) return;
    const cleanedRows = draft.rows.filter(
      (r) =>
        r.tenDuAn.trim() ||
        r.nguonVonChuDauTu.trim() ||
        r.keHoachVon.trim() ||
        r.daGiaiNgan.trim() ||
        r.tyLeGiaiNgan.trim() ||
        r.tienDoThucHien.trim() ||
        r.ghiChu.trim()
    );
    const payload: PublicInvestmentDataset = {
      ...draft,
      capNhatLuc: new Date().toISOString(),
      rows: cleanedRows,
    };
    setSaving(true);
    try {
      await onSaveDataset(payload);
      setDraft(payload);
      setDirty(false);
      onNotify(`Đã lưu ${cleanedRows.length} dự án theo dõi đầu tư công.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không lưu được bảng theo dõi đầu tư công.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleClearAllRows = async () => {
    if (!canEdit || saving) return;
    const payload: PublicInvestmentDataset = {
      ...draft,
      capNhatLuc: new Date().toISOString(),
      tepNguon: undefined,
      rows: [],
    };
    setSaving(true);
    try {
      await onSaveDataset(payload);
      setDraft(payload);
      setDirty(false);
      setConfirmClearOpen(false);
      setImportNotice(null);
      setImportError(null);
      setQuery('');
      setStatusFilter('all');
      onNotify('Đã xóa toàn bộ danh sách dự án đầu tư công để nhập mới.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không xóa được danh sách dự án.');
    } finally {
      setSaving(false);
    }
  };

  const handleProcessWordFile = async (file: File) => {
    if (!canEdit || importing) return;
    setImporting(true);
    setImportError(null);
    const previousSnapshot = draft;
    try {
      const parsed = await parseWordPublicInvestmentFile(file, draft);
      await onSaveDataset(parsed.dataset);
      setDraft(parsed.dataset);
      setDirty(false);
      setImportNotice({
        fileName: file.name,
        totalParsed: parsed.totalParsed,
        matchedRows: parsed.matchedRows,
        warnings: parsed.warnings,
        previousSnapshot,
      });
      onNotify(
        `Đã đọc ${parsed.totalParsed} dự án từ tệp Word "${file.name}" và cập nhật trực tiếp.`
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không đọc được dữ liệu bảng từ tệp Word.';
      setImportError(msg);
      onNotify(msg);
    } finally {
      setImporting(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleUndoImport = async () => {
    if (!importNotice || !canEdit || saving) return;
    setSaving(true);
    try {
      await onSaveDataset(importNotice.previousSnapshot);
      setDraft(importNotice.previousSnapshot);
      setDirty(false);
      setImportNotice(null);
      onNotify('Đã hoàn tác về dữ liệu trước khi nhập từ tệp Word.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể hoàn tác dữ liệu.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async (mode: 'template' | 'report') => {
    if (exporting) return;
    setExporting(true);
    try {
      await exportPublicInvestmentWord(draft, mode);
      onNotify(
        mode === 'template'
          ? 'Đã tải tệp Word mẫu theo dõi đầu tư công (.docx).'
          : 'Đã xuất báo cáo theo dõi đầu tư công (.docx).'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể tạo tệp Word.');
    } finally {
      setExporting(false);
    }
  };

  const formattedUpdatedAt = useMemo(() => {
    const raw = draft.capNhatLuc;
    return raw ? gioVN(raw) : '';
  }, [draft.capNhatLuc]);

  const rateFormatted =
    stats.overallRate !== null
      ? `${String(stats.overallRate).replace('.', ',').replace(/,0$/, '')}%`
      : '—';

  return (
    <section id="tab-theo-doi-dau-tu-cong" className="tq">
      <div className="tq-dau">
        <div style={{ minWidth: 0 }}>
          <h2 className="tq-h">Theo dõi đầu tư công</h2>
          <p className="tq-phu">
            {!loaded
              ? 'Đang tải dữ liệu…'
              : stats.total === 0
                ? `Chưa có dự án đầu tư công nào cho năm ${draft.nam} · bấm "Thêm dự án mới" hoặc tải tệp Word để tạo danh mục`
                : `${stats.total} dự án · Kế hoạch vốn: ${formatMillionVnd(stats.totalPlan)} · Đã giải ngân: ${formatMillionVnd(stats.totalDisbursed)} (${rateFormatted})${
                    formattedUpdatedAt ? ` · Cập nhật ${formattedUpdatedAt}` : ''
                  }${draft.tepNguon ? ` · Nguồn: ${draft.tepNguon}` : ''}`}
          </p>
        </div>

        <div className="ktxh-actions">
          {canEdit && (
            <>
              <button
                type="button"
                className="btn chinh ktxh-btn-icon"
                disabled={saving}
                onClick={openQuickAdd}
              >
                <Plus size={15} aria-hidden="true" />
                <span>Thêm dự án mới</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.htm,.html,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleProcessWordFile(f);
                }}
              />
              <button
                type="button"
                className="btn ktxh-btn-icon"
                disabled={importing || saving}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp size={15} aria-hidden="true" />
                <span>{importing ? 'Đang đọc tệp Word…' : 'Tải file Word cập nhật'}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="btn ktxh-btn-icon"
            disabled={exporting}
            onClick={() => void handleExport('template')}
          >
            <FileDown size={15} aria-hidden="true" />
            <span>Tải file Word mẫu</span>
          </button>
          <button
            type="button"
            className="btn ktxh-btn-icon"
            disabled={exporting || draft.rows.length === 0}
            onClick={() => void handleExport('report')}
          >
            <FileDown size={15} aria-hidden="true" />
            <span>Xuất báo cáo Word</span>
          </button>
        </div>
      </div>

      <div className="dtc-kpi-grid" aria-label="Tổng hợp đầu tư công">
        <div className="dtc-kpi-cell">
          <span className="dtc-kpi-label">Tổng dự án / công trình</span>
          <strong className="dtc-kpi-value num">{stats.total}</strong>
          <span className="dtc-kpi-sub num">
            {stats.completedCount} hoàn thành / giải ngân ≥ 100%
          </span>
        </div>
        <div className="dtc-kpi-cell">
          <span className="dtc-kpi-label">Kế hoạch vốn năm {draft.nam}</span>
          <strong className="dtc-kpi-value num">
            {stats.numericPlanCount > 0 ? formatMillionVnd(stats.totalPlan) : '—'}
          </strong>
          <span className="dtc-kpi-sub num">
            {stats.numericPlanCount}/{stats.total} dự án đã nhập kế hoạch vốn
          </span>
        </div>
        <div className="dtc-kpi-cell">
          <span className="dtc-kpi-label">Vốn đã giải ngân</span>
          <strong className="dtc-kpi-value num">
            {stats.numericPlanCount > 0 || stats.totalDisbursed > 0
              ? formatMillionVnd(stats.totalDisbursed)
              : '—'}
          </strong>
          <span className="dtc-kpi-sub num">
            {stats.totalPlan > stats.totalDisbursed
              ? `Còn lại ${formatMillionVnd(stats.totalPlan - stats.totalDisbursed)}`
              : stats.totalPlan > 0
                ? 'Đã giải ngân đủ kế hoạch vốn'
                : 'Chưa có số liệu giải ngân'}
          </span>
        </div>
        <div className="dtc-kpi-cell">
          <span className="dtc-kpi-label">Tỷ lệ giải ngân chung</span>
          <strong
            className={`dtc-kpi-value num ${
              stats.overallRate === null
                ? ''
                : stats.overallRate >= 100
                  ? 'is-good'
                  : stats.overallRate >= 70
                    ? 'is-warn'
                    : 'is-crit'
            }`}
          >
            {rateFormatted}
          </strong>
          <span className="dtc-kpi-sub num">
            {stats.issueCount > 0
              ? `${stats.issueCount} dự án vướng mắc / chậm`
              : 'Chưa ghi nhận dự án vướng mắc'}
          </span>
        </div>
      </div>

      {canEdit && (
        <div
          className={`panel ktxh-upload-panel${dragOver ? ' is-drag' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleProcessWordFile(f);
          }}
        >
          <div className="than ktxh-upload-body">
            <div style={{ minWidth: 0, flex: '1 1 360px' }}>
              <h3 style={{ fontSize: '14px', margin: '0 0 3px' }}>
                Nhập liệu nhanh bằng tệp Word (.docx) hoặc chỉnh sửa trực tiếp bên dưới
              </h3>
              <p className="chuthich" style={{ margin: 0 }}>
                Nhập vốn theo đơn vị triệu đồng hoặc ghi rõ đơn vị (ví dụ: 1.500 triệu, 2,4 tỷ) để hệ thống tự cộng tổng và tính tỷ lệ giải ngân chính xác. Hỗ trợ kéo thả tệp Word mẫu 8 cột.
              </p>
            </div>
            <div className="ktxh-upload-controls">
              <label className="o" style={{ width: '110px' }}>
                <span>Năm kế hoạch</span>
                <select
                  value={draft.nam}
                  onChange={(e) => handleYearChange(e.target.value)}
                >
                  {[2025, 2026, 2027, 2028, 2029, 2030].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn"
                disabled={importing || saving}
                onClick={() => fileInputRef.current?.click()}
              >
                {importing ? 'Đang xử lý…' : 'Chọn file Word (.docx)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {canEdit && (addFormOpen || (loaded && draft.rows.length === 0)) && (
        <form className="panel ktxh-add-panel" onSubmit={handleAddProjectSubmit}>
          <header style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h2>Thêm dự án / công trình đầu tư công (Năm {draft.nam})</h2>
            </div>
            {draft.rows.length > 0 && (
              <button
                type="button"
                className="btn nho"
                onClick={() => {
                  setAddFormOpen(false);
                  setAddError('');
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </header>
          <div className="than">
            <div className="dtc-add-grid">
              <label className="o">
                <span>STT</span>
                <input
                  type="text"
                  value={newStt}
                  placeholder={String(draft.rows.length + 1)}
                  onChange={(e) => setNewStt(e.target.value)}
                />
              </label>
              <label className="o dtc-add-name">
                <span>Tên dự án / Công trình *</span>
                <input
                  ref={newProjectInputRef}
                  type="text"
                  value={newTenDuAn}
                  placeholder="Ví dụ: Đường giao thông nông thôn thôn Xa Đưng, Trường mầm non..."
                  onChange={(e) => {
                    setNewTenDuAn(e.target.value);
                    if (addError) setAddError('');
                  }}
                />
              </label>
              <label className="o">
                <span>Nguồn vốn / Chủ đầu tư</span>
                <input
                  type="text"
                  value={newNguonVon}
                  placeholder="VD: CTMTQG / UBND xã"
                  onChange={(e) => setNewNguonVon(e.target.value)}
                />
              </label>
              <label className="o">
                <span>Kế hoạch vốn năm {draft.nam}</span>
                <input
                  type="text"
                  value={newKeHoach}
                  placeholder="VD: 1.500 triệu hoặc 1,5 tỷ"
                  onChange={(e) => handleNewCapitalChange('kehoach', e.target.value)}
                />
              </label>
              <label className="o">
                <span>Đã giải ngân</span>
                <input
                  type="text"
                  value={newDaGiaiNgan}
                  placeholder="VD: 900 triệu"
                  onChange={(e) => handleNewCapitalChange('giaingan', e.target.value)}
                />
              </label>
              <label className="o">
                <span>Tỷ lệ giải ngân</span>
                <input
                  type="text"
                  value={newTyLe}
                  placeholder="Tự tính hoặc nhập"
                  onChange={(e) => setNewTyLe(e.target.value)}
                />
              </label>
              <label className="o">
                <span>Tiến độ thực hiện</span>
                <input
                  type="text"
                  list="dtc-progress-options"
                  value={newTienDo}
                  placeholder="VD: Đang thi công"
                  onChange={(e) => setNewTienDo(e.target.value)}
                />
              </label>
              <label className="o">
                <span>Ghi chú</span>
                <input
                  type="text"
                  value={newGhiChu}
                  placeholder="Khó khăn, kiến nghị (nếu có)"
                  onChange={(e) => setNewGhiChu(e.target.value)}
                />
              </label>
            </div>
            {addError && (
              <p style={{ color: 'var(--st-crit)', fontSize: '13px', margin: '8px 0 0' }}>
                {addError}
              </p>
            )}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '12px' }}>
              <button type="submit" className="btn chinh nho ktxh-btn-icon" disabled={saving}>
                <Plus size={14} aria-hidden="true" />
                <span>{saving ? 'Đang lưu…' : 'Thêm vào bảng & Lưu'}</span>
              </button>
              {addFormOpen && draft.rows.length > 0 && (
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => {
                    setAddFormOpen(false);
                    setAddError('');
                  }}
                >
                  Đóng khung thêm
                </button>
              )}
            </div>
          </div>
        </form>
      )}

      <datalist id="dtc-progress-options">
        {PROGRESS_SUGGESTIONS.map((item) => (
          <option key={item} value={item} />
        ))}
      </datalist>

      {importNotice && (
        <div className="admin-inline-confirm" role="status">
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px 14px',
            }}
          >
            <div>
              <h3>Đã cập nhật trực tiếp từ tệp Word: {importNotice.fileName}</h3>
              <p style={{ marginBottom: importNotice.warnings.length ? '6px' : 0 }}>
                Đã đọc {importNotice.totalParsed} dự án
                {importNotice.matchedRows > 0
                  ? ` (khớp ${importNotice.matchedRows} dự án hiện có)`
                  : ''}
                {importNotice.warnings.length > 0
                  ? ` · ${importNotice.warnings.join(' ')}`
                  : ''}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
              <button
                type="button"
                className="btn nho"
                disabled={saving}
                onClick={() => void handleUndoImport()}
              >
                Hoàn tác lần nhập này
              </button>
              <button
                type="button"
                className="btn nho"
                onClick={() => setImportNotice(null)}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {importError && (
        <div className="xh-canh do" role="alert">
          <h3>Không đọc được tệp Word</h3>
          <p style={{ margin: 0, fontSize: '13px' }}>{importError}</p>
        </div>
      )}

      {confirmClearOpen && canEdit && (
        <div
          className="admin-inline-confirm"
          role="alertdialog"
          aria-label="Xác nhận xóa toàn bộ dự án đầu tư công"
        >
          <h3>Xóa toàn bộ {draft.rows.length} dự án hiện có?</h3>
          <p>
            Thao tác này sẽ làm trống bảng theo dõi đầu tư công năm {draft.nam} để bạn tự thêm mới hoặc tải lên danh mục khác.
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn chinh nho"
              disabled={saving}
              onClick={() => void handleClearAllRows()}
            >
              Xác nhận xóa tất cả
            </button>
            <button
              type="button"
              className="btn nho"
              onClick={() => setConfirmClearOpen(false)}
            >
              Hủy
            </button>
          </div>
        </div>
      )}

      <div className="panel">
        <header style={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            {canEdit ? (
              <input
                type="text"
                className="ktxh-title-input"
                aria-label="Tiêu đề bảng theo dõi đầu tư công"
                value={draft.tieuDe}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, tieuDe: e.target.value }));
                  setDirty(true);
                }}
              />
            ) : (
              <h2>{draft.tieuDe}</h2>
            )}
          </div>
          <div className="chon" role="group" aria-label="Lọc tình trạng dự án">
            {(
              [
                ['all', 'Tất cả'],
                ['in-progress', 'Đang triển khai'],
                ['completed', 'Hoàn thành / ≥ 100%'],
                ['not-started', 'Chưa giải ngân'],
                ['issue', 'Vướng mắc / Chậm'],
              ] as Array<[InvestmentStatusFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={statusFilter === key}
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        <div className="than">
          <div className="congcu" style={{ marginTop: 0, marginBottom: '12px' }}>
            <label className="o" style={{ flex: '1 1 240px', maxWidth: '380px' }}>
              <input
                type="search"
                placeholder="Tìm theo tên dự án, nguồn vốn, tiến độ, ghi chú…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <span className="dem" style={{ marginRight: 'auto', fontSize: '13px' }}>
              Đang hiển thị {filteredRows.length}/{draft.rows.length} dự án
              {dirty ? ' · Có thay đổi chưa lưu' : ''}
            </span>

            {canEdit && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  className="btn nho ktxh-btn-icon"
                  onClick={openQuickAdd}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>Thêm dự án</span>
                </button>
                {draft.rows.length > 0 && (
                  <button
                    type="button"
                    className="btn nho ktxh-btn-icon"
                    style={{ color: 'var(--st-crit)' }}
                    onClick={() => setConfirmClearOpen(true)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Xóa tất cả</span>
                  </button>
                )}
                {dirty && (
                  <button
                    type="button"
                    className="btn nho"
                    disabled={saving}
                    onClick={() => {
                      setDraft(dataset);
                      setDirty(false);
                    }}
                  >
                    Hủy thay đổi
                  </button>
                )}
                <button
                  type="button"
                  className="btn chinh nho ktxh-btn-icon"
                  disabled={!dirty || saving}
                  onClick={() => void handleSaveManual()}
                >
                  <Save size={14} aria-hidden="true" />
                  <span>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="cuon">
            <table className="ktxh-table">
              <thead>
                <tr>
                  <th style={{ width: '58px', textAlign: 'center' }}>STT</th>
                  <th style={{ minWidth: '240px' }}>Tên dự án / Công trình</th>
                  <th style={{ minWidth: '160px' }}>Nguồn vốn / Chủ đầu tư</th>
                  <th style={{ width: '150px' }}>Kế hoạch vốn {draft.nam}</th>
                  <th style={{ width: '145px' }}>Đã giải ngân</th>
                  <th style={{ width: '110px' }}>Tỷ lệ</th>
                  <th style={{ minWidth: '165px' }}>Tiến độ thực hiện</th>
                  <th style={{ minWidth: '150px' }}>Ghi chú</th>
                  {canEdit && (
                    <th style={{ width: '54px', textAlign: 'center' }}>Xóa</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredRows.length > 0 ? (
                  filteredRows.map((row) => {
                    const pct = parseDisbursementPercentage(row.tyLeGiaiNgan);
                    const met = isDisbursementMet100(row.tyLeGiaiNgan);
                    const rateTone =
                      pct === null
                        ? met
                          ? 'is-good'
                          : ''
                        : pct >= 100
                          ? 'is-good'
                          : pct >= 70
                            ? 'is-warn'
                            : 'is-crit';

                    return (
                      <tr key={row.id}>
                        <td className="num" style={{ textAlign: 'center' }}>
                          {canEdit ? (
                            <input
                              type="text"
                              className="ktxh-cell-input is-editable is-center num"
                              aria-label="STT"
                              value={row.stt}
                              onChange={(e) =>
                                handleCellChange(row.id, 'stt', e.target.value)
                              }
                            />
                          ) : (
                            row.stt
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <input
                              type="text"
                              className="ktxh-cell-input is-editable"
                              aria-label="Tên dự án"
                              value={row.tenDuAn}
                              placeholder="Nhập tên dự án / công trình…"
                              onChange={(e) =>
                                handleCellChange(row.id, 'tenDuAn', e.target.value)
                              }
                            />
                          ) : (
                            <span style={{ fontWeight: 500 }}>{row.tenDuAn}</span>
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <input
                              type="text"
                              className="ktxh-cell-input is-editable"
                              aria-label="Nguồn vốn / Chủ đầu tư"
                              value={row.nguonVonChuDauTu}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(
                                  row.id,
                                  'nguonVonChuDauTu',
                                  e.target.value
                                )
                              }
                            />
                          ) : (
                            row.nguonVonChuDauTu || (
                              <span style={{ color: 'var(--ink-3)' }}>—</span>
                            )
                          )}
                        </td>
                        <td className="num">
                          {canEdit ? (
                            <input
                              type="text"
                              className="ktxh-cell-input is-editable is-right num"
                              aria-label={`Kế hoạch vốn năm ${draft.nam}`}
                              value={row.keHoachVon}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(row.id, 'keHoachVon', e.target.value)
                              }
                            />
                          ) : (
                            row.keHoachVon || (
                              <span style={{ color: 'var(--ink-3)' }}>—</span>
                            )
                          )}
                        </td>
                        <td className="num">
                          {canEdit ? (
                            <input
                              type="text"
                              className="ktxh-cell-input is-editable is-right num"
                              aria-label="Đã giải ngân"
                              value={row.daGiaiNgan}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(row.id, 'daGiaiNgan', e.target.value)
                              }
                            />
                          ) : (
                            row.daGiaiNgan || (
                              <span style={{ color: 'var(--ink-3)' }}>—</span>
                            )
                          )}
                        </td>
                        <td className={`num ktxh-rate ${rateTone}`}>
                          {canEdit ? (
                            <input
                              type="text"
                              className={`ktxh-cell-input is-editable is-right num ${rateTone}`}
                              aria-label="Tỷ lệ giải ngân"
                              value={row.tyLeGiaiNgan}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(row.id, 'tyLeGiaiNgan', e.target.value)
                              }
                            />
                          ) : (
                            row.tyLeGiaiNgan || (
                              <span style={{ color: 'var(--ink-3)' }}>—</span>
                            )
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <input
                              type="text"
                              list="dtc-progress-options"
                              className="ktxh-cell-input is-editable"
                              aria-label="Tiến độ thực hiện"
                              value={row.tienDoThucHien}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(
                                  row.id,
                                  'tienDoThucHien',
                                  e.target.value
                                )
                              }
                            />
                          ) : (
                            row.tienDoThucHien || (
                              <span style={{ color: 'var(--ink-3)' }}>—</span>
                            )
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <input
                              type="text"
                              className="ktxh-cell-input is-editable"
                              aria-label="Ghi chú"
                              value={row.ghiChu}
                              placeholder=""
                              onChange={(e) =>
                                handleCellChange(row.id, 'ghiChu', e.target.value)
                              }
                            />
                          ) : (
                            row.ghiChu || (
                              <span style={{ color: 'var(--ink-3)' }}>—</span>
                            )
                          )}
                        </td>
                        {canEdit && (
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="ktxh-row-del"
                              title="Xóa dòng dự án"
                              aria-label={`Xóa dự án ${row.tenDuAn || row.stt}`}
                              onClick={() => handleRemoveRow(row.id)}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td
                      colSpan={canEdit ? 9 : 8}
                      style={{ textAlign: 'left', color: 'var(--ink-2)', padding: '16px 8px' }}
                    >
                      {draft.rows.length === 0
                        ? canEdit
                          ? 'Chưa có dự án đầu tư công nào. Hãy nhập vào khung "Thêm dự án / công trình đầu tư công" ở trên hoặc chọn tệp Word (.docx) để tải lên.'
                          : 'Chưa có dự án đầu tư công nào được cập nhật.'
                        : 'Không có dự án nào khớp với điều kiện đang lọc.'}
                    </td>
                  </tr>
                )}
              </tbody>
              {draft.rows.length > 0 && stats.numericPlanCount > 0 && (
                <tfoot>
                  <tr className="dtc-total-row">
                    <td />
                    <td style={{ fontWeight: 700 }}>Tổng cộng toàn danh mục</td>
                    <td />
                    <td className="num" style={{ textAlign: 'right', fontWeight: 700 }}>
                      {formatMillionVnd(stats.totalPlan)}
                    </td>
                    <td className="num" style={{ textAlign: 'right', fontWeight: 700 }}>
                      {formatMillionVnd(stats.totalDisbursed)}
                    </td>
                    <td className="num" style={{ textAlign: 'right', fontWeight: 700 }}>
                      {rateFormatted}
                    </td>
                    <td />
                    <td />
                    {canEdit && <td />}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
