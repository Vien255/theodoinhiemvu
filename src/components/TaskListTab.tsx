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
  LEADERSHIP_ROLE_LABELS,
  LINH_VUC,
  NGUON,
  OVERVIEW_NGUON_MODES,
  TASK_MISSING_LABELS,
  THUONG_TRUC_LEADERS,
  boDau,
  canonicalDauMoi,
  canonicalLinhVuc,
  canonicalNguon,
  coerceTaskText,
  demXa,
  donViCua,
  extractReportingCommunesCount,
  formatLeadershipSummary,
  getTaskChairLeaders,
  hasTaskMissingField,
  hopLeISO,
  isoTuVN,
  khoaVB,
  khoangNhanh,
  ngayBanHanhCua,
  ngayCua,
  ngayVN,
  normalizeLeadershipAssignments,
  normalizeTaskWeight,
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
  onOpenDecomposeDoc?: () => void;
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
  onOpenDecomposeDoc,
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

  const primaryNguonSet = useMemo(() => new Set<string>(OVERVIEW_NGUON_MODES), []);

  const uniqueVals = useMemo(() => {
    const extract = (k: keyof Task) =>
      [...new Set(tasks.map((t) => coerceTaskText(t[k]).trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'vi')
      );
    const withActive = (arr: string[], active: string) => {
      const cleaned = active.trim();
      return cleaned && cleaned !== '__OTHER__' && !arr.includes(cleaned) ? [...arr, cleaned] : arr;
    };

    const nguonBase = [
      ...new Set([...NGUON, ...extract('nguon').map((v) => canonicalNguon(v)).filter(Boolean)]),
    ];
    if (
      tasks.some((t) => !canonicalNguon(coerceTaskText(t.nguon))) &&
      !nguonBase.includes('Chưa phân loại')
    ) {
      nguonBase.push('Chưa phân loại');
    }
    const hasOtherNguon = tasks.some(
      (t) => !primaryNguonSet.has(canonicalNguon(coerceTaskText(t.nguon)))
    );

    const vanBanBase = extract('vanBan');
    if (tasks.some((t) => !coerceTaskText(t.vanBan).trim())) {
      vanBanBase.push('Chưa ghi');
    }

    const donViBase = [...new Set(tasks.flatMap((t) => donViCua(t)))].sort((a, b) =>
      a.localeCompare(b, 'vi')
    );
    if (tasks.some((t) => donViCua(t).length === 0)) {
      donViBase.push('Chưa ghi');
    }

    const linhVucBase = [
      ...new Set([
        ...LINH_VUC,
        ...tasks.map((t) => canonicalLinhVuc(coerceTaskText(t.linhVuc))).filter(Boolean),
      ]),
    ].sort((a, b) => a.localeCompare(b, 'vi'));
    if (tasks.some((t) => !canonicalLinhVuc(coerceTaskText(t.linhVuc)))) {
      linhVucBase.push('Chưa ghi');
    }

    const dauMoiBase = [
      'Chưa phân công',
      ...new Set([
        ...CO_QUAN_DAU_MOI,
        ...tasks.map((t) => canonicalDauMoi(coerceTaskText(t.dauMoi))).filter(Boolean),
      ]),
    ];

    return {
      hasOtherNguon,
      nguon: withActive(
        nguonBase,
        filters.nguon === '__OTHER__' ? '' : canonicalNguon(filters.nguon)
      ),
      vanBan: withActive(vanBanBase, filters.vanBan),
      donVi: withActive(donViBase, filters.donVi),
      linhVuc: withActive(linhVucBase, canonicalLinhVuc(filters.linhVuc)),
      dauMoi: withActive(dauMoiBase, canonicalDauMoi(filters.dauMoi)),
    };
  }, [
    tasks,
    primaryNguonSet,
    filters.nguon,
    filters.vanBan,
    filters.donVi,
    filters.linhVuc,
    filters.dauMoi,
  ]);

  const hasActiveFilters = Boolean(
    filters.q.trim() ||
      filters.tt ||
      filters.nguon ||
      filters.vanBan ||
      filters.donVi ||
      filters.linhVuc ||
      filters.dauMoi ||
      filters.lanhDao ||
      filters.lanhDaoVaiTro === 'direct' ||
      filters.kq ||
      filters.thieu ||
      filters.tu ||
      filters.den ||
      filters.nhanh
  );

  const activeUnitFilter = useMemo(() => {
    if (filters.donVi) return filters.donVi;
    const qTho = coerceTaskText(filters.q).trim();
    const mDV = /^Đơn vị:\s*(.+)$/.exec(qTho);
    return mDV ? mDV[1].trim() : '';
  }, [filters.donVi, filters.q]);

  const filteredTasks = useMemo(() => {
    const qTho = coerceTaskText(filters.q).trim();
    const mDV = /^Đơn vị:\s*(.+)$/.exec(qTho);
    const locDV = mDV ? mDV[1].trim() : '';
    const q = locDV ? '' : boDau(qTho);
    const isOtherNguon = filters.nguon === '__OTHER__';
    const targetNguon = isOtherNguon ? '' : canonicalNguon(filters.nguon);

    const matchesStatusFilter = (t: Task) => {
      if (!filters.tt) return true;
      const st = tinhTrang(t);
      const k = st.k;
      if (filters.tt === 'khonghan') return !hopLeISO(t.han) && k !== 'xong';
      if (filters.tt === 'canchuy') return k === 'quahan' || k === 'saphan';
      if (filters.tt === 'tronghan') return k === 'dang';
      if (filters.tt === 'trehan') return Boolean(st.treHan);
      if (filters.tt === 'dunghan') return k === 'xong' && !st.treHan;
      return k === filters.tt;
    };

    const matchesTask = (t: Task) => {
      if (isOtherNguon) {
        const taskNguon = canonicalNguon(coerceTaskText(t.nguon));
        if (primaryNguonSet.has(taskNguon)) return false;
      } else if (targetNguon) {
        const taskNguon = canonicalNguon(coerceTaskText(t.nguon));
        if (targetNguon === 'Chưa phân loại') {
          if (taskNguon) return false;
        } else if (taskNguon !== targetNguon) {
          return false;
        }
      }

      if (filters.vanBan) {
        const taskVB = coerceTaskText(t.vanBan).trim();
        if (filters.vanBan === 'Chưa ghi') {
          if (taskVB) return false;
        } else {
          const kTask = khoaVB(taskVB);
          const kFilter = khoaVB(filters.vanBan);
          if (taskVB !== filters.vanBan && !(kTask && kTask === kFilter)) {
            return false;
          }
        }
      }

      if (filters.donVi) {
        const dvs = donViCua(t);
        const taskDV = coerceTaskText(t.donVi).trim();
        if (filters.donVi === 'Chưa ghi' || filters.donVi === 'Chưa rõ đơn vị') {
          if (dvs.length > 0 || taskDV) return false;
        } else if (!dvs.includes(filters.donVi) && taskDV !== filters.donVi) {
          return false;
        }
      }

      if (filters.linhVuc) {
        const taskLV = canonicalLinhVuc(coerceTaskText(t.linhVuc));
        const targetLV = canonicalLinhVuc(filters.linhVuc);
        if (filters.linhVuc === 'Chưa ghi') {
          if (taskLV) return false;
        } else if (taskLV.toLowerCase() !== targetLV.toLowerCase()) {
          return false;
        }
      }

      if (filters.dauMoi) {
        const taskDM = canonicalDauMoi(coerceTaskText(t.dauMoi));
        const targetDM = canonicalDauMoi(filters.dauMoi);
        if (filters.dauMoi === 'Chưa phân công') {
          if (taskDM) return false;
        } else if (taskDM.toLowerCase() !== targetDM.toLowerCase()) {
          return false;
        }
      }

      if (filters.lanhDao) {
        const assigned = normalizeLeadershipAssignments(t.lanhDaoPhuTrach);
        const chairs = getTaskChairLeaders(t);
        if (filters.lanhDao === 'Chưa phân công') {
          if (filters.lanhDaoVaiTro === 'direct') {
            if (chairs.length > 0) return false;
          } else if (assigned.length > 0 || chairs.length > 0) {
            return false;
          }
        } else if (filters.lanhDaoVaiTro === 'direct') {
          if (!chairs.includes(filters.lanhDao as (typeof THUONG_TRUC_LEADERS)[number])) {
            return false;
          }
        } else if (
          !assigned.some((a) => a.chucDanh === filters.lanhDao) &&
          !chairs.includes(filters.lanhDao as (typeof THUONG_TRUC_LEADERS)[number])
        ) {
          return false;
        }
      }

      if (filters.kq) {
        const hasKq = Boolean(coerceTaskText(t.ketQua).trim());
        if (filters.kq === 'co' && !hasKq) return false;
        if (filters.kq === 'chua' && hasKq) return false;
      }

      if (filters.thieu && !hasTaskMissingField(t, filters.thieu)) {
        return false;
      }

      if (!matchesStatusFilter(t)) {
        return false;
      }

      if (filters.tu || filters.den) {
        const n = ngayCua(t, filters.ngayloai, vanbanMap);
        if (!n || (filters.tu && n < filters.tu) || (filters.den && n > filters.den)) {
          return false;
        }
      }

      if (locDV) {
        const dvs = donViCua(t);
        if (locDV === 'Chưa rõ đơn vị') {
          if (dvs.length > 0) return false;
        } else if (!dvs.includes(locDV)) {
          return false;
        }
      }

      if (q) {
        const ls = Array.isArray(t.lichSu) ? t.lichSu : [];
        const hay = boDau(
          [
            coerceTaskText(t.ma),
            coerceTaskText(t.noiDung),
            coerceTaskText(t.donVi),
            coerceTaskText(t.phoiHop),
            coerceTaskText(t.chuTriUB),
            coerceTaskText(t.dauMoi),
            coerceTaskText(t.vbPhanCong),
            formatLeadershipSummary(t.lanhDaoPhuTrach),
            coerceTaskText(t.vanBan),
            coerceTaskText(t.ketQua),
            coerceTaskText(t.ghiChu),
            ls
              .filter((e) => e && typeof e === 'object')
              .map((e) => coerceTaskText(e.nd))
              .join(' '),
          ].join(' ')
        );
        if (!hay.includes(q)) return false;
      }

      return true;
    };

    const ds = tasks.filter(matchesTask);
    const xong = (t: Task) => (t.trangThai === 'Đã hoàn thành' ? 1 : 0);
    const sorted = [...ds];
    if (filters.sx === 'ma') {
      sorted.sort((a, b) => soMa(a.ma) - soMa(b.ma));
    } else if (filters.sx === 'moi') {
      sorted.sort((a, b) =>
        coerceTaskText(b.capNhat).localeCompare(coerceTaskText(a.capNhat))
      );
    } else if (filters.sx === 'dv') {
      sorted.sort(
        (a, b) =>
          coerceTaskText(a.donVi).localeCompare(coerceTaskText(b.donVi), 'vi') ||
          sapHan(a, b)
      );
    } else {
      sorted.sort((a, b) => xong(a) - xong(b) || sapHan(a, b));
    }

    return sorted;
  }, [tasks, filters, vanbanMap, primaryNguonSet]);

  const visibleTasks = useMemo(() => filteredTasks.slice(0, limit), [filteredTasks, limit]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allVisibleSelected =
    visibleTasks.length > 0 && visibleTasks.every((t) => selectedSet.has(t.id));

  const toggleSelectTask = (taskId: string) => {
    if (selectedSet.has(taskId)) {
      setSelectedIds((prev) => prev.filter((id) => id !== taskId));
    } else {
      setSelectedIds((prev) => [...prev, taskId]);
    }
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
                value={
                  filters.nguon === '__OTHER__'
                    ? '__OTHER__'
                    : filters.nguon === 'Chưa phân loại'
                      ? 'Chưa phân loại'
                      : canonicalNguon(filters.nguon)
                }
                onChange={(e) => onChangeFilters((p) => ({ ...p, nguon: e.target.value }))}
              >
                <option value="">Tất cả</option>
                {(uniqueVals.hasOtherNguon || filters.nguon === '__OTHER__') && (
                  <option value="__OTHER__">Nguồn khác / Chưa phân loại</option>
                )}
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

              <label className="o">
                <span>Lãnh đạo phụ trách</span>
                <select
                  id="l-ld"
                  value={filters.lanhDao || ''}
                  onChange={(e) =>
                    onChangeFilters((p) => ({
                      ...p,
                      lanhDao: e.target.value,
                      ...(e.target.value ? {} : { lanhDaoVaiTro: undefined }),
                    }))
                  }
                >
                  <option value="">Tất cả</option>
                  <option value="Chưa phân công">Chưa gắn phụ trách</option>
                  {THUONG_TRUC_LEADERS.map((ld) => (
                    <option key={ld} value={ld}>
                      {ld}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="congcu">
            <span className="dem" id="l-dem">
              {loaded
                ? `Hiển thị ${filteredTasks.length}/${tasks.length} nhiệm vụ${
                    hasActiveFilters ? ' (đang lọc)' : ''
                  }`
                : ''}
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
              <>
                <button type="button" className="btn nho chinh" onClick={onOpenAddTask}>
                  + Thêm nhiệm vụ
                </button>
                {onOpenDecomposeDoc && (
                  <button type="button" className="btn nho" onClick={onOpenDecomposeDoc}>
                    Tách nhiệm vụ từ văn bản
                  </button>
                )}
              </>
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

          {(filters.nguon === '__OTHER__' ||
            (filters.lanhDao && filters.lanhDaoVaiTro === 'direct') ||
            filters.kq ||
            filters.thieu) && (
            <div className="ds-active-chips" role="region" aria-label="Bộ lọc bổ sung từ Tổng quan">
              {filters.nguon === '__OTHER__' && (
                <span className="ds-active-chip">
                  <span>Nguồn: Khác / Chưa phân loại</span>
                  <button
                    type="button"
                    aria-label="Xóa lọc nguồn khác"
                    onClick={() => onChangeFilters((p) => ({ ...p, nguon: '' }))}
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.lanhDao && filters.lanhDaoVaiTro === 'direct' && (
                <span className="ds-active-chip">
                  <span>Vai trò lãnh đạo: Chỉ đạo trực tiếp</span>
                  <button
                    type="button"
                    aria-label="Mở rộng gồm cả phối hợp theo dõi"
                    onClick={() => onChangeFilters((p) => ({ ...p, lanhDaoVaiTro: undefined }))}
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.kq && (
                <span className="ds-active-chip">
                  <span>
                    Kết quả: {filters.kq === 'co' ? 'Đã có cập nhật' : 'Chưa có cập nhật'}
                  </span>
                  <button
                    type="button"
                    aria-label="Xóa lọc kết quả"
                    onClick={() => onChangeFilters((p) => ({ ...p, kq: '' }))}
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.thieu && (
                <span className="ds-active-chip">
                  <span>
                    Kiểm tra dữ liệu:{' '}
                    {filters.thieu === 'any'
                      ? 'Còn thiếu thông tin triển khai'
                      : TASK_MISSING_LABELS[filters.thieu]}
                  </span>
                  <button
                    type="button"
                    aria-label="Xóa lọc thiếu thông tin"
                    onClick={() => onChangeFilters((p) => ({ ...p, thieu: '' }))}
                  >
                    ×
                  </button>
                </span>
              )}
            </div>
          )}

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
                const maText = coerceTaskText(t.ma).trim() || '?';
                const vanBanText = coerceTaskText(t.vanBan);
                const linhVucText = coerceTaskText(t.linhVuc);
                const nguonText = coerceTaskText(t.nguon);
                const chuTriUBText = coerceTaskText(t.chuTriUB);
                const dauMoiText = coerceTaskText(t.dauMoi);
                const vbPhanCongText = coerceTaskText(t.vbPhanCong);
                const hanGocText = coerceTaskText(t.hanGoc);
                const dinhKyText = coerceTaskText(t.dinhKy);
                const leadUnits = donViCua(t);
                const rawDonViText = coerceTaskText(t.donVi).trim();
                const coordinatingUnits = coerceTaskText(t.phoiHop)
                  .split(';')
                  .map((s) => s.trim())
                  .filter(Boolean);
                const driveEvidences = (Array.isArray(t.minhChung) ? t.minhChung : []).filter(
                  (mc): mc is NonNullable<typeof mc> => Boolean(mc && typeof mc === 'object')
                );
                const banHanhISO = ngayBanHanhCua(t);
                const leadershipList = normalizeLeadershipAssignments(t.lanhDaoPhuTrach);
                const weightVal = normalizeTaskWeight(t.trongSo);

                const unitFilterNorm = activeUnitFilter.trim().toLowerCase();
                const isSpecificUnitFiltered =
                  Boolean(unitFilterNorm) &&
                  activeUnitFilter !== 'Chưa ghi' &&
                  activeUnitFilter !== 'Chưa rõ đơn vị';

                return (
                  <tr key={t.id} onClick={() => onSelectTask(t.id)}>
                    {allowDelete && (
                      <td
                        style={{ textAlign: 'center', verticalAlign: 'middle' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Chọn nhiệm vụ ${maText || t.id}`}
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
                        {maText}
                      </button>
                      {weightVal > 1 ? (
                        <span
                          className={`ld-list-weight w-${weightVal}`}
                          title={`Trọng số nhiệm vụ ×${weightVal}`}
                        >
                          ×{weightVal}
                        </span>
                      ) : null}
                    </td>
                    <td className="c-nd">
                      <div className="nd">{coerceTaskText(t.noiDung)}</div>
                      <small>{[vanBanText, linhVucText, nguonText].filter(Boolean).join(' · ')}</small>
                      {t.vbGiaoFile && typeof t.vbGiaoFile === 'object' ? (
                        <button
                          type="button"
                          className="vb-inline-link"
                          onClick={(e) => {
                            e.stopPropagation();
                            onViewAssignmentFile?.(t);
                          }}
                        >
                          Đọc văn bản giao:{' '}
                          {coerceTaskText(t.vbGiaoFile.name) || 'Tệp đính kèm'}
                        </button>
                      ) : null}
                      {t.minhChungFile && typeof t.minhChungFile === 'object' ? (
                        <button
                          type="button"
                          className="vb-inline-link"
                          style={{ color: 'var(--st-good)' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onViewEvidenceFile?.(t);
                          }}
                        >
                          Đọc minh chứng:{' '}
                          {coerceTaskText(t.minhChungFile.name) || 'Tệp đính kèm'}
                        </button>
                      ) : null}
                      {xaText ? (
                        <small style={{ color: 'var(--ink)', fontWeight: 600 }}>
                          {xaText.length > 200 ? `${xaText.slice(0, 200)}…` : xaText}
                        </small>
                      ) : null}
                      {driveEvidences.length > 0 ? (
                        <small style={{ color: 'var(--st-good)', fontWeight: 600 }}>
                          Minh chứng Drive ({driveEvidences.length}):{' '}
                          {driveEvidences.map((mc) => coerceTaskText(mc.name)).filter(Boolean).join(', ')}
                        </small>
                      ) : null}
                      {renderResultSummary(t)}
                    </td>
                    <td className="c-dv">
                      {leadUnits.length > 0 ? (
                        <div>
                          {leadUnits.map((u, idx) => {
                            const isHighlighted =
                              isSpecificUnitFiltered && u.toLowerCase() === unitFilterNorm;
                            return (
                              <span key={`${u}-${idx}`}>
                                {idx > 0 ? '; ' : ''}
                                {isHighlighted ? <b>{u}</b> : u}
                              </span>
                            );
                          })}
                        </div>
                      ) : rawDonViText ? (
                        <div>{rawDonViText}</div>
                      ) : (
                        <span style={{ color: 'var(--ink-3)' }}>Chưa ghi</span>
                      )}
                      {coordinatingUnits.length > 0 ? (
                        <small>Phối hợp: {coordinatingUnits.join('; ')}</small>
                      ) : null}
                    </td>
                    <td
                      className={`c-dm${
                        dauMoiText || chuTriUBText || leadershipList.length > 0 ? '' : ' rong'
                      }`}
                    >
                      {dauMoiText || chuTriUBText || leadershipList.length > 0 ? (
                        <>
                          {chuTriUBText ? (
                            <div>
                              <span className="vai">Chủ trì: </span>
                              {chuTriUBText}
                            </div>
                          ) : null}
                          {dauMoiText ? (
                            <div>
                              <span className="vai">Đầu mối: </span>
                              {dauMoiText}
                            </div>
                          ) : null}
                          {leadershipList.length > 0 ? (
                            <div className="ld-list-tags">
                              {leadershipList.map((ld) => (
                                <span
                                  key={ld.chucDanh}
                                  className={`ld-list-chip${ld.vaiTro === 'direct' ? ' is-direct' : ''}`}
                                  title={`${ld.chucDanh} — ${LEADERSHIP_ROLE_LABELS[ld.vaiTro]}`}
                                >
                                  <b>{ld.chucDanh}</b>
                                  <span>
                                    ({ld.vaiTro === 'direct' ? 'Chỉ đạo' : 'Theo dõi'})
                                  </span>
                                </span>
                              ))}
                            </div>
                          ) : null}
                          {vbPhanCongText ? <small>{vbPhanCongText}</small> : null}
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
                      {hanGocText ? <small>{hanGocText}</small> : null}
                      {dinhKyText ? <small>Định kỳ: {dinhKyText}</small> : null}
                    </td>
                    <td className="c-tt">
                      <StatusPill status={tt} />
                      {banHanhISO ? (
                        <small className="num">Ban hành: {ngayVN(banHanhISO)}</small>
                      ) : null}
                      {Number(t.tienDo) > 0 && tt.k !== 'xong' ? (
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
              <div className="trong" id="ds-trong">
                <p style={{ margin: 0 }}>
                  {!loaded
                    ? 'Đang tải danh sách nhiệm vụ…'
                    : tasks.length
                      ? 'Không có nhiệm vụ nào khớp bộ lọc. Bấm Bỏ lọc để xem lại toàn bộ.'
                      : 'Chưa có nhiệm vụ nào.'}
                </p>
                {loaded && tasks.length > 0 && hasActiveFilters && (
                  <button
                    type="button"
                    className="btn nho chinh"
                    style={{ marginTop: '10px' }}
                    onClick={onClearFilters}
                  >
                    Bỏ lọc để xem toàn bộ ({tasks.length})
                  </button>
                )}
              </div>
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
