import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  DateFilterType,
  ListFilters,
  SortType,
  Task,
  VanBanDoc,
} from '../types/mission';
import {
  CO_QUAN_DAU_MOI,
  NGUON,
  boDau,
  canonicalNguon,
  demXa,
  donViCua,
  extractReportingCommunesCount,
  hopLeISO,
  isoTuVN,
  khoangNhanh,
  ngayBanHanhCua,
  ngayCua,
  ngayVN,
  sapHan,
  soMa,
  tinhTrang,
} from '../utils/missionHelpers';
import { exportWordReport } from '../utils/wordExport';
import { StatusPill } from './StatusPill';

interface TaskListTabProps {
  tasks: Task[];
  vanbanMap: Record<string, VanBanDoc>;
  loaded: boolean;
  filters: ListFilters;
  onChangeFilters: (updater: (prev: ListFilters) => ListFilters) => void;
  onClearFilters: () => void;
  onSelectTask: (id: string) => void;
  onViewAssignmentFile?: (task: Task) => void;
  onViewEvidenceFile?: (task: Task) => void;
  onNotify: (msg: string) => void;
  onOpenAddTask: () => void;
  onDeleteTask?: (taskId: string) => void;
  onDeleteTasks?: (taskIds: string[]) => void;
  canEdit?: boolean;
  canDelete?: boolean;
}

export function TaskListTab({
  tasks,
  vanbanMap,
  loaded,
  filters,
  onChangeFilters,
  onClearFilters,
  onSelectTask,
  onViewAssignmentFile,
  onViewEvidenceFile,
  onNotify,
  onOpenAddTask,
  onDeleteTask,
  onDeleteTasks,
  canEdit = false,
  canDelete,
}: TaskListTabProps) {
  const allowDelete = canDelete ?? canEdit;
  const [limit, setLimit] = useState(200);
  const [tuInput, setTuInput] = useState(() => ngayVN(filters.tu));
  const [denInput, setDenInput] = useState(() => ngayVN(filters.den));
  const [tuInvalid, setTuInvalid] = useState(false);
  const [denInvalid, setDenInvalid] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuRight, setMenuRight] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    setTuInput(ngayVN(filters.tu));
    setTuInvalid(false);
  }, [filters.tu]);

  useEffect(() => {
    setDenInput(ngayVN(filters.den));
    setDenInvalid(false);
  }, [filters.den]);

  useEffect(() => {
    setLimit(200);
  }, [filters]);

  useEffect(() => {
    const validIds = new Set(tasks.map((t) => t.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    setPendingDeleteIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [tasks]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuOpen && detailsRef.current && !detailsRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const uniqueVals = useMemo(() => {
    const extract = (k: keyof Task) =>
      [...new Set(tasks.map((t) => String(t[k] || '').trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'vi')
      );
    return {
      nguon: [...new Set([...NGUON, ...extract('nguon').map((v) => canonicalNguon(v)).filter(Boolean)])],
      vanBan: extract('vanBan'),
      donVi: extract('donVi'),
      linhVuc: extract('linhVuc'),
      dauMoi: ['Chưa phân công', ...new Set([...CO_QUAN_DAU_MOI, ...extract('dauMoi')])],
    };
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const qTho = filters.q.trim();
    const mDV = /^Đơn vị:\s*(.+)$/.exec(qTho);
    const locDV = mDV ? mDV[1].trim() : '';
    const q = locDV ? '' : boDau(qTho);
    const targetNguon = canonicalNguon(filters.nguon);

    const ds = tasks.filter((t) => {
      if (targetNguon && canonicalNguon(t.nguon) !== targetNguon) return false;
      if (filters.vanBan && (t.vanBan || '').trim() !== filters.vanBan) return false;
      if (filters.donVi && (t.donVi || '').trim() !== filters.donVi) return false;
      if (filters.linhVuc && (t.linhVuc || '').trim() !== filters.linhVuc) return false;
      if (filters.dauMoi) {
        if (filters.dauMoi === 'Chưa phân công') {
          if ((t.dauMoi || '').trim()) return false;
        } else if ((t.dauMoi || '').trim() !== filters.dauMoi) {
          return false;
        }
      }

      if (filters.tt) {
        const st = tinhTrang(t);
        const k = st.k;
        if (filters.tt === 'khonghan') {
          if (hopLeISO(t.han) || k === 'xong') return false;
        } else if (filters.tt === 'canchuy') {
          if (k !== 'quahan' && k !== 'saphan') return false;
        } else if (filters.tt === 'tronghan') {
          if (k !== 'dang') return false;
        } else if (filters.tt === 'trehan') {
          if (!st.treHan) return false;
        } else if (filters.tt === 'dunghan') {
          if (!(k === 'xong' && !st.treHan)) return false;
        } else if (k !== filters.tt) {
          return false;
        }
      }

      if (filters.tu || filters.den) {
        const n = ngayCua(t, filters.ngayloai, vanbanMap);
        if (!n || (filters.tu && n < filters.tu) || (filters.den && n > filters.den)) {
          return false;
        }
      }

      if (locDV && !donViCua(t).includes(locDV)) return false;

      if (q) {
        const hay = boDau(
          [
            t.ma,
            t.noiDung,
            t.donVi,
            t.phoiHop,
            t.chuTriUB,
            t.dauMoi,
            t.vbPhanCong,
            t.vanBan,
            t.ketQua,
            t.ghiChu,
            (t.lichSu || []).map((e) => e && e.nd).join(' '),
          ].join(' ')
        );
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const xong = (t: Task) => (t.trangThai === 'Đã hoàn thành' ? 1 : 0);
    const sorted = [...ds];
    if (filters.sx === 'ma') sorted.sort((a, b) => soMa(a.ma) - soMa(b.ma));
    else if (filters.sx === 'moi')
      sorted.sort((a, b) => (b.capNhat || '').localeCompare(a.capNhat || ''));
    else if (filters.sx === 'dv')
      sorted.sort(
        (a, b) => (a.donVi || '').localeCompare(b.donVi || '', 'vi') || sapHan(a, b)
      );
    else sorted.sort((a, b) => xong(a) - xong(b) || sapHan(a, b));

    return sorted;
  }, [tasks, filters, vanbanMap]);

  const visibleTasks = useMemo(() => filteredTasks.slice(0, limit), [filteredTasks, limit]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected =
    visibleTasks.length > 0 && visibleTasks.every((t) => selectedSet.has(t.id));

  const toggleSelectTask = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleTasks.map((t) => t.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const t of visibleTasks) next.add(t.id);
      setSelectedIds([...next]);
    }
  };

  const confirmDelete = () => {
    if (pendingDeleteIds.length === 0) return;
    if (pendingDeleteIds.length === 1 && onDeleteTask) {
      onDeleteTask(pendingDeleteIds[0]);
    } else if (onDeleteTasks) {
      onDeleteTasks(pendingDeleteIds);
    } else if (onDeleteTask) {
      for (const id of pendingDeleteIds) onDeleteTask(id);
    }
    const deletedSet = new Set(pendingDeleteIds);
    setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
    setPendingDeleteIds([]);
  };

  const handleDateTextBlur = (which: 'tu' | 'den', val: string) => {
    const iso = isoTuVN(val);
    if (iso) {
      if (which === 'tu') {
        setTuInput(ngayVN(iso));
        setTuInvalid(false);
        onChangeFilters((p) => ({ ...p, tu: iso, nhanh: '' }));
      } else {
        setDenInput(ngayVN(iso));
        setDenInvalid(false);
        onChangeFilters((p) => ({ ...p, den: iso, nhanh: '' }));
      }
    } else if (!val.trim()) {
      if (which === 'tu') {
        setTuInvalid(false);
        onChangeFilters((p) => ({ ...p, tu: '', nhanh: '' }));
      } else {
        setDenInvalid(false);
        onChangeFilters((p) => ({ ...p, den: '', nhanh: '' }));
      }
    } else {
      if (which === 'tu') setTuInvalid(true);
      else setDenInvalid(true);
    }
  };

  const handleExportWord = async () => {
    setMenuOpen(false);
    if (!filteredTasks.length) {
      onNotify('Không có nhiệm vụ nào khớp bộ lọc để xuất');
      return;
    }
    setExporting(true);
    try {
      await exportWordReport(filteredTasks, filters);
      onNotify(`Đã xuất báo cáo ${filteredTasks.length} nhiệm vụ`);
    } catch (e) {
      onNotify(
        e instanceof Error && e.message
          ? e.message
          : 'Không xuất được báo cáo trong lần mở này'
      );
    } finally {
      setExporting(false);
    }
  };

  const renderResultSummary = (t: Task) => {
    if (!t.ketQua) return null;
    const communeCount = extractReportingCommunesCount(t);
    if (communeCount > 0) {
      return (
        <small style={{ color: 'var(--ink)' }}>
          Đã có {communeCount}/78 xã, phường, đặc khu báo cáo cập nhật
        </small>
      );
    }
    const lines = String(t.ketQua)
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
    const last = lines[lines.length - 1] || '';
    return (
      <small style={{ color: 'var(--ink)' }}>
        Kết quả mới nhất{lines.length > 1 ? ` (${lines.length} lần cập nhật)` : ''}:{' '}
        {last.length > 200 ? `${last.slice(0, 200)}…` : last}
      </small>
    );
  };

  return (
    <section id="tab-danh-sach">
      <div className="panel">
        <div className="than">
          <div className="loc">
            <label className="o rong">
              <span>Tìm trong nội dung, mã, đơn vị, phân công</span>
              <input
                type="search"
                id="l-q"
                placeholder="Ví dụ: Mỹ Thủy, giải ngân, NV-BT-010"
                value={filters.q}
                onChange={(e) => onChangeFilters((p) => ({ ...p, q: e.target.value }))}
              />
            </label>

            <label className="o">
              <span>Tình trạng</span>
              <select
                id="l-tt"
                value={filters.tt}
                onChange={(e) => onChangeFilters((p) => ({ ...p, tt: e.target.value }))}
              >
                <option value="">Tất cả</option>
                <option value="quahan">Quá hạn</option>
                <option value="saphan">Đến hạn trong 7 ngày</option>
                <option value="canchuy">Quá hạn và sắp đến hạn</option>
                <option value="tronghan">Trong hạn</option>
                <option value="xong">Đã hoàn thành (tất cả)</option>
                <option value="dunghan">Hoàn thành đúng hạn</option>
                <option value="trehan">Hoàn thành trễ hạn</option>
                <option value="khonghan">Chưa có hạn cụ thể</option>
              </select>
            </label>

            <label className="o">
              <span>Nguồn giao</span>
              <select
                id="l-nguon"
                value={canonicalNguon(filters.nguon)}
                onChange={(e) => onChangeFilters((p) => ({ ...p, nguon: e.target.value }))}
              >
                <option value="">Tất cả</option>
                {uniqueVals.nguon.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="o">
              <span>Văn bản giao</span>
              <select
                id="l-vb"
                value={filters.vanBan}
                onChange={(e) => onChangeFilters((p) => ({ ...p, vanBan: e.target.value }))}
              >
                <option value="">Tất cả</option>
                {uniqueVals.vanBan.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="o">
              <span>Đơn vị chủ trì</span>
              <select
                id="l-dv"
                value={filters.donVi}
                onChange={(e) => onChangeFilters((p) => ({ ...p, donVi: e.target.value }))}
              >
                <option value="">Tất cả</option>
                {uniqueVals.donVi.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="o">
              <span>Lĩnh vực</span>
              <select
                id="l-lv"
                value={filters.linhVuc}
                onChange={(e) => onChangeFilters((p) => ({ ...p, linhVuc: e.target.value }))}
              >
                <option value="">Tất cả</option>
                {uniqueVals.linhVuc.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="o">
              <span>Tên cơ quan đầu mối</span>
              <select
                id="l-dm"
                value={filters.dauMoi}
                onChange={(e) => onChangeFilters((p) => ({ ...p, dauMoi: e.target.value }))}
              >
                <option value="">Tất cả</option>
                {uniqueVals.dauMoi.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <div className="khoang">
              <label className="o">
                <span>Khoảng ngày tính theo</span>
                <select
                  id="l-ngayloai"
                  value={filters.ngayloai}
                  onChange={(e) =>
                    onChangeFilters((p) => ({
                      ...p,
                      ngayloai: e.target.value as DateFilterType,
                    }))
                  }
                >
                  <option value="han">Hạn hoàn thành</option>
                  <option value="giao">Ngày văn bản giao</option>
                  <option value="capnhat">Ngày cập nhật kết quả</option>
                </select>
              </label>

              <label className="o">
                <span>Từ ngày</span>
                <span className="o-ngay">
                  <input
                    type="text"
                    className="ngay"
                    inputMode="numeric"
                    maxLength={10}
                    autoComplete="off"
                    placeholder="dd/mm/yyyy"
                    id="l-tu"
                    aria-invalid={tuInvalid || undefined}
                    value={tuInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTuInput(val);
                      const iso = isoTuVN(val);
                      if (iso || !val.trim()) {
                        setTuInvalid(false);
                        onChangeFilters((p) => ({ ...p, tu: iso, nhanh: '' }));
                      }
                    }}
                    onBlur={(e) => handleDateTextBlur('tu', e.target.value)}
                  />
                  <i className="lich" aria-hidden="true">
                    <svg
                      viewBox="0 0 16 16"
                      width="15"
                      height="15"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    >
                      <rect x="2" y="3.2" width="12" height="10.8" rx="1.6" />
                      <path d="M2 6.6h12M5.2 1.8v2.6M10.8 1.8v2.6" />
                    </svg>
                  </i>
                  <input
                    type="date"
                    className="lich-an"
                    tabIndex={-1}
                    aria-hidden="true"
                    value={filters.tu}
                    onChange={(e) => {
                      const iso = e.target.value;
                      setTuInput(ngayVN(iso));
                      setTuInvalid(false);
                      onChangeFilters((p) => ({ ...p, tu: iso, nhanh: '' }));
                    }}
                  />
                </span>
              </label>

              <label className="o">
                <span>Đến ngày</span>
                <span className="o-ngay">
                  <input
                    type="text"
                    className="ngay"
                    inputMode="numeric"
                    maxLength={10}
                    autoComplete="off"
                    placeholder="dd/mm/yyyy"
                    id="l-den"
                    aria-invalid={denInvalid || undefined}
                    value={denInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDenInput(val);
                      const iso = isoTuVN(val);
                      if (iso || !val.trim()) {
                        setDenInvalid(false);
                        onChangeFilters((p) => ({ ...p, den: iso, nhanh: '' }));
                      }
                    }}
                    onBlur={(e) => handleDateTextBlur('den', e.target.value)}
                  />
                  <i className="lich" aria-hidden="true">
                    <svg
                      viewBox="0 0 16 16"
                      width="15"
                      height="15"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    >
                      <rect x="2" y="3.2" width="12" height="10.8" rx="1.6" />
                      <path d="M2 6.6h12M5.2 1.8v2.6M10.8 1.8v2.6" />
                    </svg>
                  </i>
                  <input
                    type="date"
                    className="lich-an"
                    tabIndex={-1}
                    aria-hidden="true"
                    value={filters.den}
                    onChange={(e) => {
                      const iso = e.target.value;
                      setDenInput(ngayVN(iso));
                      setDenInvalid(false);
                      onChangeFilters((p) => ({ ...p, den: iso, nhanh: '' }));
                    }}
                  />
                </span>
              </label>

              <label className="o">
                <span>Chọn nhanh</span>
                <select
                  id="l-nhanh"
                  value={filters.nhanh}
                  onChange={(e) => {
                    const nhanh = e.target.value;
                    const [a, b] = khoangNhanh(nhanh);
                    onChangeFilters((p) => ({ ...p, nhanh, tu: a, den: b }));
                  }}
                >
                  <option value="">Tự chọn ngày</option>
                  <option value="7toi">7 ngày tới</option>
                  <option value="thang">Tháng này</option>
                  <option value="thangtruoc">Tháng trước</option>
                  <option value="quy">Quý này</option>
                  <option value="nam">Năm nay</option>
                </select>
              </label>
            </div>
          </div>

          <div className="congcu">
            <span className="dem" id="l-dem">
              {loaded ? `Hiển thị ${filteredTasks.length}/${tasks.length} nhiệm vụ` : ''}
            </span>
            <label className="o" style={{ flexDirection: 'row', alignItems: 'center', gap: '8px' }}>
              <span>Sắp xếp</span>
              <select
                id="l-sx"
                style={{ width: 'auto' }}
                value={filters.sx}
                onChange={(e) =>
                  onChangeFilters((p) => ({ ...p, sx: e.target.value as SortType }))
                }
              >
                <option value="han">Hạn gần nhất</option>
                <option value="ma">Mã nhiệm vụ</option>
                <option value="moi">Cập nhật mới nhất</option>
                <option value="dv">Đơn vị chủ trì</option>
              </select>
            </label>

            <button type="button" className="btn nho" id="l-xoa" onClick={onClearFilters}>
              Bỏ lọc
            </button>

            {canEdit && (
              <button type="button" className="btn nho chinh" onClick={onOpenAddTask}>
                + Thêm nhiệm vụ
              </button>
            )}

            {allowDelete && selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  className="btn nho"
                  style={{ color: 'var(--st-crit)', borderColor: 'var(--st-crit)' }}
                  onClick={() => setPendingDeleteIds(selectedIds)}
                >
                  Xóa đã chọn ({selectedIds.length})
                </button>
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => setSelectedIds([])}
                >
                  Bỏ chọn
                </button>
              </>
            )}

            <details
              ref={detailsRef}
              className={`xuat${exporting ? ' ban' : ''}${menuRight ? ' phai' : ''}`}
              id="l-word"
              open={menuOpen}
              onToggle={(e) => {
                const open = (e.currentTarget as HTMLDetailsElement).open;
                setMenuOpen(open);
                if (open) {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenuRight(r.left + 330 > document.documentElement.clientWidth - 12);
                }
              }}
            >
              <summary className="btn nho" id="l-word-nut">
                {exporting ? 'Đang soạn báo cáo…' : 'Xuất báo cáo Word'}
              </summary>
              <div className="xuat-ds">
                <button type="button" onClick={handleExportWord}>
                  <b>Báo cáo lãnh đạo</b>
                  <small>
                    Thể thức Đảng bộ xã Hướng Lập (Ban Thường vụ Tỉnh ủy, Bí thư, Phó Bí thư Đảng ủy giao)
                  </small>
                </button>
              </div>
            </details>
          </div>

          {allowDelete && pendingDeleteIds.length > 0 && (
            <div className="xh-canh do" role="alert" style={{ marginTop: '12px', marginBottom: 0 }}>
              <h3>
                {pendingDeleteIds.length === 1
                  ? `Xác nhận xóa nhiệm vụ ${
                      tasks.find((t) => t.id === pendingDeleteIds[0])?.ma || ''
                    }?`
                  : `Xác nhận xóa ${pendingDeleteIds.length} nhiệm vụ đã chọn?`}
              </h3>
              <p className="ghi" style={{ margin: '4px 0 8px' }}>
                Thao tác này sẽ xóa nhiệm vụ khỏi danh sách và cập nhật lại số liệu xếp hạng.
              </p>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" className="btn nho chinh" onClick={confirmDelete}>
                  Xác nhận xóa
                </button>
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => setPendingDeleteIds([])}
                >
                  Hủy
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="cuon">
          <table className="ds">
            <thead>
              <tr>
                {allowDelete && (
                  <th style={{ width: '34px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả nhiệm vụ đang hiển thị"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                    />
                  </th>
                )}
                <th>Mã</th>
                <th>Nhiệm vụ</th>
                <th>Đơn vị chủ trì</th>
                <th>Cơ quan đầu mối</th>
                <th>Hạn hoàn thành</th>
                <th>Tình trạng</th>
                {allowDelete && <th style={{ width: '72px' }}>Thao tác</th>}
              </tr>
            </thead>
            <tbody id="ds">
              {visibleTasks.map((t) => {
                const tt = tinhTrang(t);
                const xaText = demXa(t);
                const isSelected = selectedSet.has(t.id);
                return (
                  <tr key={t.id} onClick={() => onSelectTask(t.id)}>
                    {allowDelete && (
                      <td
                        style={{ textAlign: 'center', verticalAlign: 'middle' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Chọn nhiệm vụ ${t.ma || t.id}`}
                          checked={isSelected}
                          onChange={() => toggleSelectTask(t.id)}
                        />
                      </td>
                    )}
                    <td className="c-ma">
                      <button
                        type="button"
                        className="ma"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTask(t.id);
                        }}
                      >
                        {t.ma || '?'}
                      </button>
                    </td>
                    <td className="c-nd">
                      <div className="nd">{t.noiDung}</div>
                      <small>{[t.vanBan, t.linhVuc, t.nguon].filter(Boolean).join(' · ')}</small>
                      {t.vbGiaoFile ? (
                        <button
                          type="button"
                          className="vb-inline-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            onViewAssignmentFile?.(t);
                          }}
                        >
                          Đọc văn bản giao: {t.vbGiaoFile.name}
                        </button>
                      ) : null}
                      {t.minhChungFile ? (
                        <button
                          type="button"
                          className="vb-inline-link"
                          style={{ color: 'var(--st-good)' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onViewEvidenceFile?.(t);
                          }}
                        >
                          Đọc minh chứng: {t.minhChungFile.name}
                        </button>
                      ) : null}
                      {xaText ? (
                        <small style={{ color: 'var(--ink)', fontWeight: 600 }}>
                          {xaText.length > 200 ? `${xaText.slice(0, 200)}…` : xaText}
                        </small>
                      ) : null}
                      {t.minhChung && t.minhChung.length > 0 ? (
                        <small style={{ color: 'var(--st-good)', fontWeight: 600 }}>
                          Minh chứng Drive ({t.minhChung.length}):{' '}
                          {t.minhChung.map((mc) => mc.name).join(', ')}
                        </small>
                      ) : null}
                      {renderResultSummary(t)}
                    </td>
                    <td className="c-dv">
                      {t.donVi || ''}
                      {t.phoiHop ? <small>Phối hợp: {t.phoiHop}</small> : null}
                    </td>
                    <td className={`c-dm${t.dauMoi || t.chuTriUB ? '' : ' rong'}`}>
                      {t.dauMoi || t.chuTriUB ? (
                        <>
                          {t.chuTriUB ? (
                            <div>
                              <span className="vai">Chủ trì: </span>
                              {t.chuTriUB}
                            </div>
                          ) : null}
                          {t.dauMoi ? (
                            <div>
                              <span className="vai">Đầu mối: </span>
                              {t.dauMoi}
                            </div>
                          ) : null}
                          {t.vbPhanCong ? <small>{t.vbPhanCong}</small> : null}
                        </>
                      ) : (
                        <span style={{ color: 'var(--ink-3)' }}>Chưa có</span>
                      )}
                    </td>
                    <td className="c-han">
                      {hopLeISO(t.han) ? (
                        <b className="num">{ngayVN(t.han)}</b>
                      ) : (
                        <span style={{ color: 'var(--ink-2)' }}>Chưa có hạn</span>
                      )}
                      {t.hanGoc ? <small>{t.hanGoc}</small> : null}
                      {t.dinhKy ? <small>Định kỳ: {t.dinhKy}</small> : null}
                    </td>
                    <td className="c-tt">
                      <StatusPill status={tt} />
                      {ngayBanHanhCua(t) ? (
                        <small className="num">Ban hành: {ngayVN(ngayBanHanhCua(t))}</small>
                      ) : null}
                      {t.tienDo && t.tienDo > 0 && tt.k !== 'xong' ? (
                        <small className="num">Tiến độ {Number(t.tienDo)}%</small>
                      ) : null}
                    </td>
                    {allowDelete && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn nho"
                          style={{ color: 'var(--st-crit)' }}
                          onClick={() => setPendingDeleteIds([t.id])}
                        >
                          Xóa
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {(filteredTasks.length === 0 || filteredTasks.length > limit) && (
          <div className="than" id="ds-chan">
            {filteredTasks.length === 0 && (
              <p className="trong" id="ds-trong">
                {!loaded
                  ? 'Đang tải danh sách nhiệm vụ…'
                  : tasks.length
                    ? 'Không có nhiệm vụ nào khớp bộ lọc. Bấm Bỏ lọc để xem lại toàn bộ.'
                    : 'Chưa có nhiệm vụ nào.'}
              </p>
            )}
            {filteredTasks.length > limit && (
              <button
                type="button"
                className="btn"
                id="ds-themdong"
                onClick={() => setLimit((prev) => prev + 200)}
              >
                Hiển thị thêm {Math.min(200, filteredTasks.length - limit)} nhiệm vụ
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
