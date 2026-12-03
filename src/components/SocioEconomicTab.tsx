import { useEffect, useMemo, useRef, useState } from 'react';
import { FileDown, FileUp, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import type { SocioEconomicDataset, SocioEconomicIndicator } from '../types/mission';
import { boDau, gioVN } from '../utils/missionHelpers';
import {
  computeRateFromValues,
  createDefaultSocioEconomicDataset,
  exportSocioEconomicWord,
  isRateAchieved100,
  parseRatePercentage,
  parseWordSocioEconomicFile,
} from '../utils/socioEconomic';

interface SocioEconomicTabProps {
  dataset: SocioEconomicDataset;
  loaded: boolean;
  canEdit: boolean;
  onSaveDataset: (next: SocioEconomicDataset) => Promise<void>;
  onNotify: (msg: string) => void;
}

type StatusFilter = 'all' | 'done' | 'missing' | 'met' | 'unmet';

export function SocioEconomicTab({
  dataset,
  loaded,
  canEdit,
  onSaveDataset,
  onNotify,
}: SocioEconomicTabProps) {
  const [draft, setDraft] = useState<SocioEconomicDataset>(dataset);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [importNotice, setImportNotice] = useState<{
    fileName: string;
    totalParsed: number;
    matchedRows: number;
    warnings: string[];
    previousSnapshot: SocioEconomicDataset;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
        : `TỔNG HỢP CÁC CHỈ TIÊU PHÁT TRIỂN KINH TẾ - XÃ HỘI NĂM ${num}`;
      return {
        ...prev,
        nam: num,
        tieuDe: nextTitle,
      };
    });
    setDirty(true);
  };

  const handleAddRow = () => {
    const nextIdx = draft.rows.length + 1;
    setDraft((prev) => ({
      ...prev,
      rows: [
        ...prev.rows,
        {
          id: `ktxh-custom-${Date.now()}`,
          stt: String(nextIdx),
          chiTieu: '',
          chiTieuKeHoach: '',
          chiTieuHoanThanh: '',
          tyLeDat: '',
          ghiChu: '',
        },
      ],
    }));
    setDirty(true);
    setQuery('');
    setStatusFilter('all');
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
      onNotify(`Đã lưu ${cleanedRows.length} chỉ tiêu kinh tế - xã hội.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Không lưu được bảng chỉ tiêu kinh tế - xã hội.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetTemplate = async () => {
    if (!canEdit || saving) return;
    const fresh = createDefaultSocioEconomicDataset(draft.nam);
    fresh.capNhatLuc = new Date().toISOString();
    setSaving(true);
    try {
      await onSaveDataset(fresh);
      setDraft(fresh);
      setDirty(false);
      setConfirmResetOpen(false);
      setImportNotice(null);
      setImportError(null);
      onNotify('Đã khôi phục 21 chỉ tiêu theo mẫu chuẩn.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không khôi phục được mẫu chỉ tiêu.');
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
      const parsed = await parseWordSocioEconomicFile(file, draft);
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
      await exportSocioEconomicWord(draft, mode);
      onNotify(
        mode === 'template'
          ? 'Đã tải tệp Word mẫu chỉ tiêu kinh tế - xã hội (.docx).'
          : 'Đã xuất báo cáo chỉ tiêu kinh tế - xã hội (.docx).'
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
    <section id="tab-chi-tieu-ktxh" className="tq">
      <div className="tq-dau">
        <div style={{ minWidth: 0 }}>
          <h2 className="tq-h">Chỉ tiêu phát triển Kinh tế - Xã hội</h2>
          <p className="tq-phu">
            {!loaded
              ? 'Đang tải dữ liệu…'
              : `${stats.total} chỉ tiêu · ${stats.withTarget}/${stats.total} đã có chỉ tiêu năm ${draft.nam} · ${stats.withAchieved}/${stats.total} đã cập nhật hoàn thành · ${stats.met100} chỉ tiêu đạt ≥ 100%${
                  formattedUpdatedAt ? ` · Cập nhật ${formattedUpdatedAt}` : ''
                }${draft.tepNguon ? ` · Nguồn: ${draft.tepNguon}` : ''}`}
          </p>
        </div>

        <div className="ktxh-actions">
          {canEdit && (
            <>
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
                className="btn chinh ktxh-btn-icon"
                disabled={importing || saving}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp size={15} aria-hidden="true" />
                <span>
                  {importing
                    ? 'Đang đọc tệp Word…'
                    : 'Tải file Word cập nhật trực tiếp'}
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
            disabled={exporting}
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
                Nhập liệu nhanh bằng tệp Word theo mẫu (.docx)
              </h3>
              <p className="chuthich" style={{ margin: 0 }}>
                Tải tệp mẫu về để điền số liệu trên Word hoặc kéo thả trực tiếp tệp Word bảng tổng hợp chỉ tiêu vào đây. Hệ thống tự nhận diện 6 cột (STT, Chỉ tiêu, Chỉ tiêu năm, Chỉ tiêu hoàn thành, Tỷ lệ đạt, Ghi chú) và cập nhật thẳng vào bảng.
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
                  ? ` (khớp ${importNotice.matchedRows} chỉ tiêu theo mẫu)`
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

      {confirmResetOpen && canEdit && (
        <div className="admin-inline-confirm" role="alertdialog" aria-label="Xác nhận khôi phục mẫu">
          <h3>Khôi phục 21 chỉ tiêu theo mẫu chuẩn?</h3>
          <p>
            Thao tác này sẽ đưa bảng về 21 dòng chỉ tiêu mặc định của năm {draft.nam} và xóa các số liệu đã nhập.
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn chinh nho"
              disabled={saving}
              onClick={() => void handleResetTemplate()}
            >
              Xác nhận khôi phục
            </button>
            <button
              type="button"
              className="btn nho"
              onClick={() => setConfirmResetOpen(false)}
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
            <label className="o" style={{ flex: '1 1 260px', maxWidth: '380px' }}>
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
                  onClick={handleAddRow}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>Thêm chỉ tiêu</span>
                </button>
                <button
                  type="button"
                  className="btn nho ktxh-btn-icon"
                  onClick={() => setConfirmResetOpen(true)}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>Khôi phục mẫu</span>
                </button>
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
                              className="ktxh-cell-input is-center num"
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
                              className="ktxh-cell-input"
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
                              className="ktxh-cell-input is-right num"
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
                              className="ktxh-cell-input is-right num"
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
                              className={`ktxh-cell-input is-right num ${rateTone}`}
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
                              className="ktxh-cell-input"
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
                      Không có chỉ tiêu nào khớp với điều kiện đang lọc.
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
