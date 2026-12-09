import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FileDown, FileUp, Plus, Save, Trash2, X } from 'lucide-react';
import type { SocioEconomicDataset, SocioEconomicIndicator } from '../types/mission';
import { boDau, gioVN } from '../utils/missionHelpers';
import {
  buildPartyOrgStarterRows,
  computeRateFromValues,
  exportSocioEconomicWord,
  getDefaultIndicatorTitle,
  isRateAchieved100,
  parseRatePercentage,
  parseWordSocioEconomicFile,
  type IndicatorTabVariant,
} from '../utils/socioEconomic';

interface SocioEconomicTabProps {
  variant?: IndicatorTabVariant;
  dataset: SocioEconomicDataset;
  loaded: boolean;
  canEdit: boolean;
  onSaveDataset: (next: SocioEconomicDataset) => Promise<void>;
  onNotify: (msg: string) => void;
}

type StatusFilter = 'all' | 'done' | 'missing' | 'met' | 'unmet';

export function SocioEconomicTab({
  variant = 'ktxh',
  dataset,
  loaded,
  canEdit,
  onSaveDataset,
  onNotify,
}: SocioEconomicTabProps) {
  const isNq57 = variant === 'nq57';
  const isDangVien = variant === 'dangvien';
  const topicLabel = isNq57
    ? 'Nghị quyết 57'
    : isDangVien
      ? 'kết nạp Đảng viên mới'
      : 'kinh tế - xã hội';
  const shortLabel = isNq57 ? 'NQ 57' : isDangVien ? 'Kết nạp Đảng viên' : 'KT-XH';
  const [draft, setDraft] = useState<SocioEconomicDataset>(dataset);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Quick-add indicator form state
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [newStt, setNewStt] = useState('');
  const [newChiTieu, setNewChiTieu] = useState('');
  const [newKeHoach, setNewKeHoach] = useState('');
  const [newHoanThanh, setNewHoanThanh] = useState('');
  const [newTyLe, setNewTyLe] = useState('');
  const [newGhiChu, setNewGhiChu] = useState('');
  const [addError, setAddError] = useState('');

  const [importNotice, setImportNotice] = useState<{
    fileName: string;
    totalParsed: number;
    matchedRows: number;
    warnings: string[];
    previousSnapshot: SocioEconomicDataset;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const newChiTieuInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(dataset);
    }
  }, [dataset, dirty]);

  const stats = useMemo(() => {
    const rows = draft.rows;
    const total = rows.length;
    const withTarget = rows.filter((r) => r.chiTieuKeHoach.trim() !== '').length;
    const withAchieved = rows.filter((r) => r.chiTieuHoanThanh.trim() !== '').length;
    const met100 = rows.filter((r) => isRateAchieved100(r.tyLeDat)).length;
    return { total, withTarget, withAchieved, met100 };
  }, [draft.rows]);

  const filteredRows = useMemo(() => {
    const q = boDau(query.trim());
    return draft.rows.filter((row) => {
      if (q) {
        const hay = boDau(
          [row.stt, row.chiTieu, row.chiTieuKeHoach, row.chiTieuHoanThanh, row.tyLeDat, row.ghiChu].join(' ')
        );
        if (!hay.includes(q)) return false;
      }
      if (statusFilter === 'done') {
        return row.chiTieuHoanThanh.trim() !== '' || row.tyLeDat.trim() !== '';
      }
      if (statusFilter === 'missing') {
        return row.chiTieuHoanThanh.trim() === '' && row.tyLeDat.trim() === '';
      }
      if (statusFilter === 'met') {
        return isRateAchieved100(row.tyLeDat);
      }
      if (statusFilter === 'unmet') {
        const pct = parseRatePercentage(row.tyLeDat);
        return pct !== null && pct < 100;
      }
      return true;
    });
  }, [draft.rows, query, statusFilter]);

  const handleCellChange = (
    rowId: string,
    field: keyof SocioEconomicIndicator,
    value: string
  ) => {
    setDraft((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        if (r.id !== rowId) return r;
        const updated = { ...r, [field]: value };
        if (field === 'chiTieuKeHoach' || field === 'chiTieuHoanThanh') {
          const prevAuto = computeRateFromValues(r.chiTieuKeHoach, r.chiTieuHoanThanh);
          if (!r.tyLeDat.trim() || r.tyLeDat === prevAuto) {
            const nextAuto = computeRateFromValues(
              updated.chiTieuKeHoach,
              updated.chiTieuHoanThanh
            );
            updated.tyLeDat = nextAuto;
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
        : getDefaultIndicatorTitle(num, variant);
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
    setTimeout(() => newChiTieuInputRef.current?.focus(), 30);
  };

  const handleNewValueChange = (field: 'kehoach' | 'hoanthanh', value: string) => {
    const nextKh = field === 'kehoach' ? value : newKeHoach;
    const nextHt = field === 'hoanthanh' ? value : newHoanThanh;
    const prevAuto = computeRateFromValues(newKeHoach, newHoanThanh);
    if (field === 'kehoach') setNewKeHoach(value);
    else setNewHoanThanh(value);
    if (!newTyLe.trim() || newTyLe === prevAuto) {
      setNewTyLe(computeRateFromValues(nextKh, nextHt));
    }
  };

  const handleAddIndicatorSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;
    const ten = newChiTieu.trim();
    if (!ten) {
      setAddError('Vui lòng nhập tên chỉ tiêu trước khi thêm.');
      newChiTieuInputRef.current?.focus();
      return;
    }
    setAddError('');

    const kh = newKeHoach.trim();
    const ht = newHoanThanh.trim();
    const tl = newTyLe.trim() || computeRateFromValues(kh, ht);
    const nextRow: SocioEconomicIndicator = {
      id: `${variant}-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      stt: newStt.trim() || String(draft.rows.length + 1),
      chiTieu: ten,
      chiTieuKeHoach: kh,
      chiTieuHoanThanh: ht,
      tyLeDat: tl,
      ghiChu: newGhiChu.trim(),
    };

    const nextRows = [...draft.rows, nextRow].filter(
      (r) =>
        r.chiTieu.trim() ||
        r.chiTieuKeHoach.trim() ||
        r.chiTieuHoanThanh.trim() ||
        r.tyLeDat.trim() ||
        r.ghiChu.trim()
    );
    const payload: SocioEconomicDataset = {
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
      setNewChiTieu('');
      setNewKeHoach('');
      setNewHoanThanh('');
      setNewTyLe('');
      setNewGhiChu('');
      onNotify(`Đã thêm và lưu chỉ tiêu "${ten}".`);
      setTimeout(() => newChiTieuInputRef.current?.focus(), 30);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thêm được chỉ tiêu mới.');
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
        r.chiTieu.trim() ||
        r.chiTieuKeHoach.trim() ||
        r.chiTieuHoanThanh.trim() ||
        r.tyLeDat.trim() ||
        r.ghiChu.trim()
    );
    const payload: SocioEconomicDataset = {
      ...draft,
      capNhatLuc: new Date().toISOString(),
      rows: cleanedRows,
    };
    setSaving(true);
    try {
      await onSaveDataset(payload);
      setDraft(payload);
      setDirty(false);
      onNotify(`Đã lưu ${cleanedRows.length} chỉ tiêu ${topicLabel}.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : `Không lưu được bảng chỉ tiêu ${topicLabel}.`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleClearAllRows = async () => {
    if (!canEdit || saving) return;
    const payload: SocioEconomicDataset = {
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
      onNotify('Đã xóa toàn bộ danh sách chỉ tiêu để nhập mới.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không xóa được danh sách chỉ tiêu.');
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
      const parsed = await parseWordSocioEconomicFile(file, draft, variant);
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
        `Đã đọc ${parsed.totalParsed} chỉ tiêu từ tệp Word "${file.name}" và cập nhật trực tiếp.`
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
      await exportSocioEconomicWord(draft, mode, variant);
      onNotify(
        mode === 'template'
          ? `Đã tải tệp Word mẫu chỉ tiêu ${topicLabel} (.docx).`
          : `Đã xuất báo cáo chỉ tiêu ${topicLabel} (.docx).`
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không thể tạo tệp Word.'
      );
    } finally {
      setExporting(false);
    }
  };

  const formattedUpdatedAt = useMemo(() => {
    const raw = draft.capNhatLuc;
    return raw ? gioVN(raw) : '';
  }, [draft.capNhatLuc]);

  return (
    <section
      id={
        isNq57
          ? 'tab-chi-tieu-nq57'
          : isDangVien
            ? 'tab-chi-tieu-dang-vien'
            : 'tab-chi-tieu-ktxh'
      }
      className="tq"
    >
      <div className="tq-dau">
        <div style={{ minWidth: 0 }}>
          <h2 className="tq-h">
            {isNq57
              ? 'Chỉ tiêu thực hiện Nghị quyết 57-NQ/TW'
              : isDangVien
                ? 'Chỉ tiêu Kết nạp Đảng viên mới'
                : 'Chỉ tiêu phát triển Kinh tế - Xã hội'}
          </h2>
          <p className="tq-phu">
            {!loaded
              ? 'Đang tải dữ liệu…'
              : stats.total === 0
                ? `Chưa có chỉ tiêu nào cho năm ${draft.nam} · bấm "Thêm chỉ tiêu mới" hoặc tải tệp Word để tạo danh mục`
                : `${stats.total} chỉ tiêu · ${stats.withTarget}/${stats.total} đã có chỉ tiêu năm ${draft.nam} · ${stats.withAchieved}/${stats.total} đã cập nhật hoàn thành · ${stats.met100} chỉ tiêu đạt ≥ 100%${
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
                <span>Thêm chỉ tiêu mới</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".docx,.doc,.htm,.html,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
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
                <span>
                  {importing
                    ? 'Đang đọc tệp Word…'
                    : 'Tải file Word cập nhật'}
                </span>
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
                Có thể thêm mới, đổi tên, chỉnh sửa số lượng chỉ tiêu tùy ý trực tiếp trên bảng hoặc kéo thả tệp Word bảng tổng hợp chỉ tiêu vào đây (hỗ trợ 6 cột: STT, Chỉ tiêu, Chỉ tiêu năm, Chỉ tiêu hoàn thành, Tỷ lệ đạt, Ghi chú).
              </p>
            </div>
            <div className="ktxh-upload-controls">
              <label className="o" style={{ width: '110px' }}>
                <span>Năm chỉ tiêu</span>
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
        <form className="panel ktxh-add-panel" onSubmit={handleAddIndicatorSubmit}>
          <header style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h2>Thêm chỉ tiêu mới (Năm {draft.nam})</h2>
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
            <div className="ktxh-add-grid">
              <label className="o">
                <span>STT</span>
                <input
                  type="text"
                  value={newStt}
                  placeholder={String(draft.rows.length + 1)}
                  onChange={(e) => setNewStt(e.target.value)}
                />
              </label>
              <label className="o ktxh-add-name">
                <span>Tên chỉ tiêu *</span>
                <input
                  ref={newChiTieuInputRef}
                  type="text"
                  value={newChiTieu}
                  placeholder={
                    isNq57
                      ? 'Ví dụ: Tỷ lệ dịch vụ công trực tuyến toàn trình, Tỷ lệ hồ sơ xử lý qua môi trường số…'
                      : isDangVien
                        ? 'Ví dụ: Tổng số Đảng viên mới kết nạp toàn Đảng bộ, Chi bộ Thôn A Xóc - Cha Lỳ…'
                        : 'Ví dụ: Tổng thu ngân sách trên địa bàn, Tỷ lệ hộ nghèo giảm…'
                  }
                  onChange={(e) => {
                    setNewChiTieu(e.target.value);
                    if (addError) setAddError('');
                  }}
                />
              </label>
              <label className="o">
                <span>Chỉ tiêu năm {draft.nam}</span>
                <input
                  type="text"
                  value={newKeHoach}
                  placeholder={isDangVien ? 'Ví dụ: 15 đảng viên' : 'Ví dụ: 95%'}
                  onChange={(e) => handleNewValueChange('kehoach', e.target.value)}
                />
              </label>
              <label className="o">
                <span>Chỉ tiêu hoàn thành</span>
                <input
                  type="text"
                  value={newHoanThanh}
                  placeholder={isDangVien ? 'Ví dụ: 12 đảng viên' : 'Ví dụ: 96,5%'}
                  onChange={(e) => handleNewValueChange('hoanthanh', e.target.value)}
                />
              </label>
              <label className="o">
                <span>Tỷ lệ đạt</span>
                <input
                  type="text"
                  value={newTyLe}
                  placeholder="Tự tính hoặc nhập"
                  onChange={(e) => setNewTyLe(e.target.value)}
                />
              </label>
              <label className="o">
                <span>Ghi chú</span>
                <input
                  type="text"
                  value={newGhiChu}
                  placeholder="Tùy chọn"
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
              {isDangVien && draft.rows.length === 0 && (
                <button
                  type="button"
                  className="btn nho"
                  disabled={saving}
                  onClick={() => {
                    const starter = buildPartyOrgStarterRows();
                    setDraft((prev) => ({
                      ...prev,
                      rows: starter,
                    }));
                    setDirty(true);
                    onNotify(
                      'Đã tạo danh sách mẫu theo 18 tổ chức cơ sở Đảng. Hãy nhập số liệu và bấm "Lưu thay đổi".'
                    );
                  }}
                >
                  Tạo mẫu theo 18 tổ chức Đảng
                </button>
              )}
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
              <h3>
                Đã cập nhật trực tiếp từ tệp Word: {importNotice.fileName}
              </h3>
              <p style={{ marginBottom: importNotice.warnings.length ? '6px' : 0 }}>
                Đã đọc {importNotice.totalParsed} dòng chỉ tiêu
                {importNotice.matchedRows > 0
                  ? ` (khớp ${importNotice.matchedRows} chỉ tiêu hiện có)`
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
        <div className="admin-inline-confirm" role="alertdialog" aria-label="Xác nhận xóa toàn bộ chỉ tiêu">
          <h3>Xóa toàn bộ {draft.rows.length} chỉ tiêu hiện có?</h3>
          <p>
            Thao tác này sẽ làm trống bảng chỉ tiêu năm {draft.nam} để bạn tự thêm mới hoặc tải lên bảng chỉ tiêu khác.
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
                aria-label="Tiêu đề bảng chỉ tiêu"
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
          <div className="chon" role="group" aria-label="Lọc trạng thái chỉ tiêu">
            {(
              [
                ['all', 'Tất cả'],
                ['done', 'Đã nhập kết quả'],
                ['missing', 'Chưa nhập kết quả'],
                ['met', 'Đạt ≥ 100%'],
                ['unmet', 'Chưa đạt 100%'],
              ] as Array<[StatusFilter, string]>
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
            <label className="o" style={{ flex: '1 1 240px', maxWidth: '360px' }}>
              <input
                type="search"
                placeholder="Tìm theo tên chỉ tiêu, số liệu, ghi chú…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <span className="dem" style={{ marginRight: 'auto', fontSize: '13px' }}>
              Đang hiển thị {filteredRows.length}/{draft.rows.length} chỉ tiêu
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
                  <span>Thêm chỉ tiêu</span>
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
                  <th style={{ width: '64px', textAlign: 'center' }}>STT</th>
                  <th style={{ minWidth: '280px' }}>Chỉ tiêu</th>
                  <th style={{ width: '165px' }}>Chỉ tiêu năm {draft.nam}</th>
                  <th style={{ width: '175px' }}>Chỉ tiêu hoàn thành</th>
                  <th style={{ width: '125px' }}>Tỷ lệ đạt</th>
                  <th style={{ minWidth: '170px' }}>Ghi chú</th>
                  {canEdit && (
                    <th style={{ width: '56px', textAlign: 'center' }}>Xóa</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredRows.length > 0 ? (
                  filteredRows.map((row) => {
                    const pct = parseRatePercentage(row.tyLeDat);
                    const rateTone =
                      pct === null
                        ? ''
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
                              aria-label="Tên chỉ tiêu"
                              value={row.chiTieu}
                              placeholder="Nhập tên chỉ tiêu…"
                              onChange={(e) =>
                                handleCellChange(row.id, 'chiTieu', e.target.value)
                              }
                            />
                          ) : (
                            <span style={{ fontWeight: 500 }}>{row.chiTieu}</span>
                          )}
                        </td>
                        <td className="num">
                          {canEdit ? (
                            <input
                              type="text"
                              className="ktxh-cell-input is-editable is-right num"
                              aria-label={`Chỉ tiêu năm ${draft.nam}`}
                              value={row.chiTieuKeHoach}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(
                                  row.id,
                                  'chiTieuKeHoach',
                                  e.target.value
                                )
                              }
                            />
                          ) : (
                            row.chiTieuKeHoach || (
                              <span style={{ color: 'var(--ink-3)' }}>—</span>
                            )
                          )}
                        </td>
                        <td className="num">
                          {canEdit ? (
                            <input
                              type="text"
                              className="ktxh-cell-input is-editable is-right num"
                              aria-label="Chỉ tiêu hoàn thành"
                              value={row.chiTieuHoanThanh}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(
                                  row.id,
                                  'chiTieuHoanThanh',
                                  e.target.value
                                )
                              }
                            />
                          ) : (
                            row.chiTieuHoanThanh || (
                              <span style={{ color: 'var(--ink-3)' }}>—</span>
                            )
                          )}
                        </td>
                        <td className={`num ktxh-rate ${rateTone}`}>
                          {canEdit ? (
                            <input
                              type="text"
                              className={`ktxh-cell-input is-editable is-right num ${rateTone}`}
                              aria-label="Tỷ lệ đạt"
                              value={row.tyLeDat}
                              placeholder="—"
                              onChange={(e) =>
                                handleCellChange(row.id, 'tyLeDat', e.target.value)
                              }
                            />
                          ) : (
                            row.tyLeDat || (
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
                              title="Xóa dòng chỉ tiêu"
                              aria-label={`Xóa chỉ tiêu ${row.chiTieu || row.stt}`}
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
                      colSpan={canEdit ? 7 : 6}
                      style={{ textAlign: 'left', color: 'var(--ink-2)', padding: '16px 8px' }}
                    >
                      {draft.rows.length === 0
                        ? canEdit
                          ? `Chưa có chỉ tiêu ${shortLabel} nào. Hãy nhập vào khung "Thêm chỉ tiêu mới" ở trên hoặc chọn tệp Word (.docx) để tải lên.`
                          : `Chưa có chỉ tiêu ${shortLabel} nào được cập nhật.`
                        : 'Không có chỉ tiêu nào khớp với điều kiện đang lọc.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
