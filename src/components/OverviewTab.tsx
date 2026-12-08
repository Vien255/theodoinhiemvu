import { useEffect, useMemo, useState } from 'react';
import type {
  DashboardCounts,
  LeadershipTitle,
  ListFilters,
  StatsGroupKey,
  StatusKey,
  Task,
  TaskHistoryItem,
  VanBanDoc,
} from '../types/mission';
import {
  CANH_BAO_NGAY,
  CO_QUAN_DAU_MOI,
  LINH_VUC,
  NGUON,
  OVERVIEW_NGUON_MODES,
  TASK_MISSING_LABELS,
  TEN_DU,
  TEN_UBT,
  THUONG_TRUC_LEADERS,
  TT_LOC,
  TT_LOP,
  TT_TEN,
  canonicalDauMoi,
  canonicalLinhVuc,
  canonicalNguon,
  donViCua,
  formatHistoryLabel,
  formatTaskVanBanWithDate,
  getDeltaInfo,
  getTaskChairLeaders,
  getTaskMissingFields,
  getTaskMonitorLeaders,
  gioVN,
  hopLeISO,
  isoHomNay,
  khoaVB,
  ngayVN,
  p2,
  phanLoai,
  phanLoaiTruoc,
  phanTram,
  sapHan,
  soNgay,
  tachDV,
  thuVN,
  tinhTrang,
  tipAttr,
  type TaskMissingKey,
} from '../utils/missionHelpers';
import { StatusPill } from './StatusPill';

interface OverviewTabProps {
  tasks: Task[];
  vanbanMap: Record<string, VanBanDoc>;
  loaded: boolean;
  selectedNguon: string;
  canEdit?: boolean;
  unitNames?: string[];
  onChangeNguon: (nguon: string) => void;
  onClassifyTaskNguon?: (taskId: string, nextNguon: string) => void;
  onJumpToList: (overrides: Partial<ListFilters>) => void;
  onSelectTask: (id: string) => void;
  onOpenLog: () => void;
}

const OTHER_NGUON_MODE = '__OTHER__';

const STATS_TABS: Array<[StatsGroupKey, string]> = [
  ['nguon', 'Nguồn giao'],
  ['lanhDao', 'Thường trực chủ trì'],
  ['vanBan', 'Văn bản giao'],
  ['donVi', 'Đơn vị chủ trì'],
  ['linhVuc', 'Lĩnh vực'],
  ['dauMoi', 'Tên cơ quan đầu mối'],
];

interface StatsRowItem {
  key: string;
  ten: string;
  filterVal: string;
  c: DashboardCounts;
  monitorCount: number;
  vbMeta?: VanBanDoc | null;
}

export function OverviewTab({
  tasks,
  vanbanMap,
  loaded,
  selectedNguon,
  canEdit = false,
  unitNames = [],
  onChangeNguon,
  onClassifyTaskNguon,
  onJumpToList,
  onSelectTask,
  onOpenLog,
}: OverviewTabProps) {
  const [statsKey, setStatsKey] = useState<StatsGroupKey>('nguon');
  const [statsShowAll, setStatsShowAll] = useState(false);
  const [statsShowEmptyCatalog, setStatsShowEmptyCatalog] = useState(false);
  const [chartTableOpen, setChartTableOpen] = useState(false);
  const [selectedChair, setSelectedChair] = useState<string>('');
  const [modeListStatus, setModeListStatus] = useState<'all' | StatusKey>('all');
  const [listNguonFilter, setListNguonFilter] = useState<string>('');
  const [listChairFilter, setListChairFilter] = useState<string>('');
  const [listLinhVucFilter, setListLinhVucFilter] = useState<string>('');
  const [modeListShowAll, setModeListShowAll] = useState(false);

  const primaryNguonSet = useMemo(() => new Set<string>(OVERVIEW_NGUON_MODES), []);

  const modeCounts = useMemo(() => {
    const byMode: Record<string, number> = {};
    for (const m of OVERVIEW_NGUON_MODES) byMode[m] = 0;
    let other = 0;
    for (const t of tasks) {
      const canon = canonicalNguon(t.nguon);
      if (primaryNguonSet.has(canon)) {
        byMode[canon] = (byMode[canon] || 0) + 1;
      } else {
        other++;
      }
    }
    return { all: tasks.length, byMode, other };
  }, [tasks, primaryNguonSet]);

  useEffect(() => {
    if (selectedNguon) {
      onChangeNguon('');
    }
  }, [selectedNguon, onChangeNguon]);

  useEffect(() => {
    setListChairFilter(selectedChair);
    setModeListShowAll(false);
  }, [selectedChair]);

  const chairModeCounts = useMemo(() => {
    const byChair: Record<string, number> = {};
    for (const ld of THUONG_TRUC_LEADERS) byChair[ld] = 0;
    let unassigned = 0;
    for (const t of tasks) {
      const chairs = getTaskChairLeaders(t);
      if (chairs.length === 0) {
        unassigned++;
      } else {
        for (const ch of chairs) {
          byChair[ch] = (byChair[ch] || 0) + 1;
        }
      }
    }
    return { all: tasks.length, byChair, unassigned };
  }, [tasks]);

  const ds = useMemo(() => {
    if (!selectedChair) return tasks;
    if (selectedChair === 'Chưa phân công') {
      return tasks.filter((t) => getTaskChairLeaders(t).length === 0);
    }
    return tasks.filter((t) =>
      getTaskChairLeaders(t).includes(selectedChair as LeadershipTitle)
    );
  }, [tasks, selectedChair]);

  const locScope = (): Partial<ListFilters> => ({
    ...(selectedChair ? { lanhDao: selectedChair, lanhDaoVaiTro: 'direct' } : {}),
  });

  const c = useMemo(() => phanLoai(ds), [ds]);
  const cTruoc = useMemo(() => phanLoaiTruoc(ds), [ds]);

  const listNguonOptions = useMemo(() => {
    const set = new Set<string>(NGUON);
    let hasUnclassified = false;
    for (const t of tasks) {
      const canon = canonicalNguon(t.nguon);
      if (canon) set.add(canon);
      else hasUnclassified = true;
    }
    const list = [...set];
    if (hasUnclassified) list.push('Chưa phân loại');
    return list;
  }, [tasks]);

  const listLinhVucOptions = useMemo(() => {
    const set = new Set<string>(LINH_VUC);
    let hasMissing = false;
    for (const t of tasks) {
      const lv = canonicalLinhVuc(t.linhVuc);
      if (lv) set.add(lv);
      else hasMissing = true;
    }
    const list = [...set].sort((a, b) => a.localeCompare(b, 'vi'));
    if (hasMissing) list.push('Chưa ghi');
    return list;
  }, [tasks]);

  const allListSourceTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (listNguonFilter) {
        if (listNguonFilter === OTHER_NGUON_MODE) {
          if (primaryNguonSet.has(canonicalNguon(t.nguon))) return false;
        } else if (listNguonFilter === 'Chưa phân loại') {
          if (canonicalNguon(t.nguon)) return false;
        } else if (canonicalNguon(t.nguon) !== listNguonFilter) {
          return false;
        }
      }
      if (listChairFilter) {
        const chairs = getTaskChairLeaders(t);
        if (listChairFilter === 'Chưa phân công') {
          if (chairs.length > 0) return false;
        } else if (!chairs.includes(listChairFilter as LeadershipTitle)) {
          return false;
        }
      }
      if (listLinhVucFilter) {
        const lv = canonicalLinhVuc(t.linhVuc);
        if (listLinhVucFilter === 'Chưa ghi') {
          if (lv) return false;
        } else if (lv.toLowerCase() !== canonicalLinhVuc(listLinhVucFilter).toLowerCase()) {
          return false;
        }
      }
      return true;
    });
  }, [tasks, listNguonFilter, listChairFilter, listLinhVucFilter, primaryNguonSet]);

  const allListCounts = useMemo(() => phanLoai(allListSourceTasks), [allListSourceTasks]);

  const modeFilteredTasks = useMemo(() => {
    const base =
      modeListStatus === 'all'
        ? allListSourceTasks
        : allListSourceTasks.filter((t) => tinhTrang(t).k === modeListStatus);
    return [...base].sort(sapHan);
  }, [allListSourceTasks, modeListStatus]);

  const visibleModeTasks =
    !modeListShowAll && modeFilteredTasks.length > 12
      ? modeFilteredTasks.slice(0, 12)
      : modeFilteredTasks;

  const extraClassifyOptions = useMemo(() => {
    const extras = new Set<string>();
    for (const n of NGUON) {
      if (!primaryNguonSet.has(n)) extras.add(n);
    }
    for (const t of tasks) {
      const canon = canonicalNguon(t.nguon);
      if (canon && !primaryNguonSet.has(canon)) extras.add(canon);
    }
    return [...extras];
  }, [tasks, primaryNguonSet]);

  const soVB = useMemo(
    () => new Set(ds.map((t) => khoaVB(t.vanBan)).filter(Boolean)).size,
    [ds]
  );

  const readinessSummary = useMemo(() => {
    const gapKeys: TaskMissingKey[] = [
      'nguon',
      'vanBan',
      'donVi',
      'linhVuc',
      'dauMoi',
      'lanhDao',
      'han',
    ];
    const counts: Record<TaskMissingKey, number> = {
      nguon: 0,
      vanBan: 0,
      donVi: 0,
      linhVuc: 0,
      dauMoi: 0,
      lanhDao: 0,
      han: 0,
    };
    let completeCount = 0;
    let incompleteCount = 0;
    for (const t of ds) {
      const missing = getTaskMissingFields(t);
      if (missing.length === 0) {
        completeCount++;
      } else {
        incompleteCount++;
        for (const k of missing) counts[k]++;
      }
    }
    const activeGaps = gapKeys
      .map((k) => ({ key: k, count: counts[k], label: TASK_MISSING_LABELS[k] }))
      .filter((g) => g.count > 0);
    return { completeCount, incompleteCount, activeGaps };
  }, [ds]);

  const now = new Date();
  const canDonDoc = c.quahan + c.saphan;
  const heroMuc = !loaded ? '' : c.quahan ? 'crit' : c.saphan ? 'warn' : 'good';

  const ganNhat = useMemo(
    () =>
      ds
        .filter((t) => {
          const k = tinhTrang(t).k;
          return (k === 'saphan' || k === 'dang') && hopLeISO(t.han);
        })
        .sort(sapHan)[0],
    [ds]
  );

  const soGan = useMemo(
    () =>
      ganNhat
        ? ds.filter((t) => t.han === ganNhat.han && tinhTrang(t).k !== 'xong').length
        : 0,
    [ds, ganNhat]
  );

  const khongHan = useMemo(
    () => ds.filter((t) => !hopLeISO(t.han) && t.trangThai !== 'Đã hoàn thành').length,
    [ds]
  );

  const daPhanCongCount = useMemo(
    () => ds.filter((t) => (t.dauMoi || t.chuTriUB || '').trim()).length,
    [ds]
  );

  const daCoKetQuaCount = useMemo(
    () => ds.filter((t) => (t.ketQua || '').trim()).length,
    [ds]
  );

  const treHanCount = useMemo(
    () => ds.filter((t) => Boolean(tinhTrang(t).treHan)).length,
    [ds]
  );

  const overdueList = useMemo(
    () => ds.filter((t) => tinhTrang(t).k === 'quahan').sort(sapHan),
    [ds]
  );

  const upcomingList = useMemo(
    () => ds.filter((t) => tinhTrang(t).k === 'saphan').sort(sapHan),
    [ds]
  );

  // Đơn vị chủ trì có nhiệm vụ quá hạn, đến hạn
  const unitRows = useMemo(() => {
    const nhom = new Map<
      string,
      { quahan: number; saphan: number; ub: Map<string, { quahan: number; saphan: number }> }
    >();
    for (const t of ds) {
      const k = tinhTrang(t).k;
      if (k !== 'quahan' && k !== 'saphan') continue;
      const dvs = donViCua(t);
      for (const dv of dvs.length ? dvs : ['Chưa rõ đơn vị']) {
        let g = nhom.get(dv);
        if (!g) {
          g = { quahan: 0, saphan: 0, ub: new Map() };
          nhom.set(dv, g);
        }
        g[k]++;
        if (dv === TEN_DU || dv === TEN_UBT) {
          for (const ch of tachDV(t.chuTriUB)) {
            let u = g.ub.get(ch);
            if (!u) {
              u = { quahan: 0, saphan: 0 };
              g.ub.set(ch, u);
            }
            u[k]++;
          }
        }
      }
    }
    return [...nhom].sort(
      (a, b) =>
        b[1].quahan - a[1].quahan ||
        b[1].saphan - a[1].saphan ||
        a[0].localeCompare(b[0], 'vi')
    );
  }, [ds]);

  // Hạn hoàn thành theo tháng
  const monthlyChart = useMemo(() => {
    const coHan = ds.filter((t) => hopLeISO(t.han));
    const nay = isoHomNay().slice(0, 7);
    const missingCount = ds.length - coHan.length;
    if (!coHan.length) {
      return { coHan, nay, missingCount, months: [], dem: {}, lon: 1, buoc: 1, dinh: 2, sau: 0 };
    }
    const thangCua = (t: Task) => t.han!.slice(0, 7);
    const cong = (ym: string, n: number) => {
      const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1);
      return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
    };
    const dau = coHan.reduce((a, t) => (thangCua(t) < a ? thangCua(t) : a), nay);
    const cuoi = coHan.reduce((a, t) => (thangCua(t) > a ? thangCua(t) : a), nay);
    const months: string[] = [];
    for (let ym = dau; ym <= cuoi && months.length < 18; ym = cong(ym, 1)) {
      months.push(ym);
    }
    const sau = coHan.filter((t) => thangCua(t) > months[months.length - 1]).length;
    const dem: Record<
      string,
      { quahan: number; saphan: number; dang: number; xong: number; tong: number }
    > = Object.fromEntries(
      months.map((ym) => [ym, { quahan: 0, saphan: 0, dang: 0, xong: 0, tong: 0 }])
    );
    for (const t of coHan) {
      const o = dem[thangCua(t)];
      if (o) {
        o[tinhTrang(t).k]++;
        o.tong++;
      }
    }
    const lon = Math.max(...months.map((ym) => dem[ym].tong), 1);
    const buoc =
      [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((b) => b * 2 >= lon * 1.12) ||
      Math.ceil((lon * 1.12) / 2);
    const dinh = buoc * 2;
    return { coHan, nay, missingCount, months, dem, lon, buoc, dinh, sau };
  }, [ds]);

  // Cập nhật gần đây
  const recentUpdates = useMemo(() => {
    const moi: Array<{ t: Task; h: TaskHistoryItem }> = [];
    for (const t of ds) {
      for (const h of Array.isArray(t.lichSu) ? t.lichSu : []) {
        moi.push({ t, h });
      }
    }
    moi.sort((a, b) => (b.h.luc || '').localeCompare(a.h.luc || ''));
    return moi.slice(0, 4);
  }, [ds]);

  // Thống kê nhiệm vụ
  const statsData = useMemo<StatsRowItem[]>(() => {
    if (statsKey === 'lanhDao') {
      const nhom = new Map<string, Task[]>();
      const monitorCounts = new Map<string, number>();
      for (const ld of THUONG_TRUC_LEADERS) {
        nhom.set(ld, []);
      }
      for (const t of ds) {
        const chairs = getTaskChairLeaders(t);
        if (chairs.length === 0) {
          const arr = nhom.get('Chưa phân công');
          if (arr) arr.push(t);
          else nhom.set('Chưa phân công', [t]);
        } else {
          for (const ch of chairs) {
            const arr = nhom.get(ch);
            if (arr) arr.push(t);
            else nhom.set(ch, [t]);
          }
        }
        for (const mon of getTaskMonitorLeaders(t)) {
          monitorCounts.set(mon, (monitorCounts.get(mon) || 0) + 1);
        }
      }
      const hang: StatsRowItem[] = [...nhom]
        .filter(([ten, list]) => ten !== 'Chưa phân công' || list.length > 0)
        .map(([ten, list]) => ({
          key: ten,
          ten,
          filterVal: ten,
          c: phanLoai(list),
          monitorCount: monitorCounts.get(ten) || 0,
        }));
      hang.sort((a, b) => {
        const ia = THUONG_TRUC_LEADERS.indexOf(a.ten as LeadershipTitle);
        const ib = THUONG_TRUC_LEADERS.indexOf(b.ten as LeadershipTitle);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.ten.localeCompare(b.ten, 'vi');
      });
      return hang;
    }

    if (statsKey === 'vanBan') {
      const nhom = new Map<string, { firstRaw: string; tasks: Task[]; vbMeta?: VanBanDoc | null }>();
      for (const t of ds) {
        const raw = String(t.vanBan || '').trim();
        const k = raw ? khoaVB(raw) : '__NONE__';
        const existing = nhom.get(k);
        if (existing) {
          existing.tasks.push(t);
        } else {
          nhom.set(k, {
            firstRaw: raw,
            tasks: [t],
            vbMeta: k === '__NONE__' ? null : vanbanMap[k] || null,
          });
        }
      }
      if (statsShowEmptyCatalog) {
        for (const [k, vb] of Object.entries(vanbanMap)) {
          if (!k || nhom.has(k)) continue;
          nhom.set(k, {
            firstRaw: vb.kyHieu || k,
            tasks: [],
            vbMeta: vb,
          });
        }
      }
      const hang: StatsRowItem[] = [...nhom.entries()].map(([k, entry]) => {
        const display =
          k === '__NONE__'
            ? 'Chưa ghi'
            : entry.vbMeta?.kyHieu?.trim() || entry.firstRaw || k;
        return {
          key: k,
          ten: display,
          filterVal: k === '__NONE__' ? 'Chưa ghi' : entry.vbMeta?.kyHieu?.trim() || entry.firstRaw || k,
          c: phanLoai(entry.tasks),
          monitorCount: 0,
          vbMeta: entry.vbMeta || null,
        };
      });
      hang.sort(
        (a, b) =>
          (b.vbMeta?.ngay || '').localeCompare(a.vbMeta?.ngay || '') ||
          b.c.tong - a.c.tong ||
          a.ten.localeCompare(b.ten, 'vi')
      );
      return hang;
    }

    if (statsKey === 'donVi') {
      const nhom = new Map<string, Task[]>();
      if (statsShowEmptyCatalog) {
        for (const u of unitNames) {
          const clean = String(u || '').trim();
          if (clean && !nhom.has(clean)) nhom.set(clean, []);
        }
      }
      for (const t of ds) {
        const dvs = donViCua(t);
        const list = dvs.length > 0 ? dvs : ['Chưa ghi'];
        for (const dv of list) {
          const arr = nhom.get(dv);
          if (arr) arr.push(t);
          else nhom.set(dv, [t]);
        }
      }
      const hang: StatsRowItem[] = [...nhom.entries()].map(([ten, list]) => ({
        key: ten,
        ten,
        filterVal: ten,
        c: phanLoai(list),
        monitorCount: 0,
      }));
      hang.sort((a, b) => b.c.tong - a.c.tong || a.ten.localeCompare(b.ten, 'vi'));
      return hang;
    }

    if (statsKey === 'linhVuc') {
      const nhom = new Map<string, Task[]>();
      if (statsShowEmptyCatalog) {
        for (const lv of LINH_VUC) {
          if (!nhom.has(lv)) nhom.set(lv, []);
        }
      }
      for (const t of ds) {
        const v = canonicalLinhVuc(t.linhVuc) || 'Chưa ghi';
        const arr = nhom.get(v);
        if (arr) arr.push(t);
        else nhom.set(v, [t]);
      }
      const hang: StatsRowItem[] = [...nhom.entries()].map(([ten, list]) => ({
        key: ten,
        ten,
        filterVal: ten,
        c: phanLoai(list),
        monitorCount: 0,
      }));
      hang.sort((a, b) => b.c.tong - a.c.tong || a.ten.localeCompare(b.ten, 'vi'));
      return hang;
    }

    if (statsKey === 'dauMoi') {
      const nhom = new Map<string, Task[]>();
      if (statsShowEmptyCatalog) {
        for (const dm of CO_QUAN_DAU_MOI) {
          if (!nhom.has(dm)) nhom.set(dm, []);
        }
      }
      for (const t of ds) {
        const v = canonicalDauMoi(t.dauMoi, unitNames) || 'Chưa phân công';
        const arr = nhom.get(v);
        if (arr) arr.push(t);
        else nhom.set(v, [t]);
      }
      const hang: StatsRowItem[] = [...nhom.entries()].map(([ten, list]) => ({
        key: ten,
        ten,
        filterVal: ten,
        c: phanLoai(list),
        monitorCount: 0,
      }));
      hang.sort((a, b) => b.c.tong - a.c.tong || a.ten.localeCompare(b.ten, 'vi'));
      return hang;
    }

    // statsKey === 'nguon'
    const nhom = new Map<string, Task[]>();
    if (statsShowEmptyCatalog) {
      for (const n of NGUON) {
        if (!nhom.has(n)) nhom.set(n, []);
      }
    }
    for (const t of ds) {
      const v = canonicalNguon(t.nguon) || 'Chưa phân loại';
      const arr = nhom.get(v);
      if (arr) arr.push(t);
      else nhom.set(v, [t]);
    }
    const hang: StatsRowItem[] = [...nhom.entries()].map(([ten, list]) => ({
      key: ten,
      ten,
      filterVal: ten,
      c: phanLoai(list),
      monitorCount: 0,
    }));
    hang.sort((a, b) => {
      const ia = NGUON.indexOf(a.ten);
      const ib = NGUON.indexOf(b.ten);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || b.c.tong - a.c.tong || a.ten.localeCompare(b.ten, 'vi');
    });
    return hang;
  }, [ds, statsKey, vanbanMap, statsShowEmptyCatalog, unitNames]);

  const thuTu: StatusKey[] = ['quahan', 'saphan', 'dang', 'xong'];
  const chartOrder: StatusKey[] = ['xong', 'dang', 'saphan', 'quahan'];
  const chartHeight = 224;

  const ngayCuoiThang = (ym: string) => {
    const d = new Date(+ym.slice(0, 4), +ym.slice(5), 0);
    return `${ym}-${p2(d.getDate())}`;
  };
  const tenThang = (ym: string) => `Tháng ${ym.slice(5)}/${ym.slice(0, 4)}`;

  const renderDelta = (nay: number, truoc: number, k: string, chu?: string) => {
    const d = getDeltaInfo(nay, truoc, k, chu);
    return (
      <span className={d.cls} title={d.title}>
        {d.text}
      </span>
    );
  };

  const renderAttentionItem = (t: Task) => {
    const tt = tinhTrang(t);
    const vbLabel = formatTaskVanBanWithDate(t.vanBan, vanbanMap);
    const chairs = getTaskChairLeaders(t);
    return (
      <li key={t.id}>
        <button type="button" onClick={() => onSelectTask(t.id)}>
          <span className="ngay">
            {ngayVN(t.han)}
            <small>{tt.k === 'quahan' ? tt.l : `${thuVN(t.han)}, ${tt.l.toLowerCase()}`}</small>
          </span>
          <span className="nd">
            <b className="num">{t.ma}</b> {t.noiDung}
          </span>
          <span className="dv">
            {[
              t.donVi || 'Chưa rõ đơn vị',
              t.dauMoi && `đầu mối: ${t.dauMoi}`,
              t.chuTriUB && `chủ trì: ${t.chuTriUB}`,
              chairs.length > 0 && chairs.join(', '),
              vbLabel,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </button>
      </li>
    );
  };

  const visibleStatsRows = !statsShowAll && statsData.length > 12 ? statsData.slice(0, 12) : statsData;
  const statsColName: Record<StatsGroupKey, string> = {
    nguon: 'Nguồn giao',
    lanhDao: 'Thường trực chủ trì',
    vanBan: 'Văn bản giao',
    donVi: 'Đơn vị chủ trì',
    linhVuc: 'Lĩnh vực',
    dauMoi: 'Tên cơ quan đầu mối',
  };

  return (
    <section id="tab-tong-quan" className="tq">
      {(!loaded || tasks.length === 0) && (
        <div className="canhbao" id="canhbao" role="status">
          <span className="bieu" aria-hidden="true">
            !
          </span>
          <p id="canhbao-chu">
            {!loaded ? 'Đang tải danh sách nhiệm vụ…' : 'Chưa có nhiệm vụ nào.'}
          </p>
        </div>
      )}

      <div className="tq-dau">
        <div style={{ minWidth: 0 }}>
          <h2 className="tq-h">Tình hình thực hiện nhiệm vụ</h2>
          <p className="tq-phu" id="tq-phu">
            {loaded
              ? `Số liệu lúc ${p2(now.getHours())}:${p2(now.getMinutes())} ngày ${ngayVN(
                  isoHomNay()
                )} · ${ds.length} nhiệm vụ từ ${soVB} văn bản giao${
                  selectedChair ? ` · Thường trực chủ trì: ${selectedChair}` : ''
                }`
              : ''}
          </p>
        </div>

        <div className="tq-loc tq-loc-stack">
          <div className="tq-loc-row">
            <span className="tq-loc-label">Thường trực chủ trì:</span>
            <div
              className="chon"
              id="tq-lanhdao"
              role="group"
              aria-label="Phân loại theo đồng chí Thường trực chủ trì"
            >
              <button
                type="button"
                aria-pressed={!selectedChair}
                onClick={() => {
                  setSelectedChair('');
                  setModeListShowAll(false);
                }}
              >
                Tất cả
                <span className="chon-dem num">{chairModeCounts.all}</span>
              </button>
              {THUONG_TRUC_LEADERS.map((ld) => (
                <button
                  key={ld}
                  type="button"
                  aria-pressed={selectedChair === ld}
                  onClick={() => {
                    setSelectedChair(ld);
                    setModeListShowAll(false);
                  }}
                >
                  {ld}
                  <span className="chon-dem num">{chairModeCounts.byChair[ld] || 0}</span>
                </button>
              ))}
              {chairModeCounts.unassigned > 0 && (
                <button
                  type="button"
                  aria-pressed={selectedChair === 'Chưa phân công'}
                  onClick={() => {
                    setSelectedChair('Chưa phân công');
                    setModeListShowAll(false);
                  }}
                >
                  Chưa gắn chủ trì
                  <span className="chon-dem num">{chairModeCounts.unassigned}</span>
                </button>
              )}
            </div>
          </div>
          {selectedChair && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                className="btn nho"
                onClick={() => {
                  setSelectedChair('');
                  setModeListShowAll(false);
                }}
              >
                Bỏ lọc Thường trực chủ trì
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="tq-luoi">
        {/* C4 Hero: Cần đôn đốc */}
        <div className={`hero c4 ${heroMuc}`} id="tq-hero" aria-live="polite">
          <span className="nhan">Cần đôn đốc</span>
          <div className="hero-so">
            <b>{loaded ? canDonDoc : '…'}</b>
            <span>nhiệm vụ</span>
          </div>
          <p>
            {!loaded
              ? 'Đang tải…'
              : !ds.length
                ? 'Chưa có nhiệm vụ nào trong phạm vi đang xem.'
                : canDonDoc
                  ? `Chưa có kết quả hoàn thành và đã quá hạn hoặc sẽ đến hạn trong ${CANH_BAO_NGAY} ngày tới.`
                  : `Không có nhiệm vụ nào quá hạn hoặc đến hạn trong ${CANH_BAO_NGAY} ngày tới.`}
          </p>
          <div className="hero-muc">
            <button
              type="button"
              className="hang"
              onClick={() => onJumpToList({ ...locScope(), tt: 'quahan' })}
            >
              <i className="cham crit" />
              <span>
                Quá hạn
                {loaded ? renderDelta(c.quahan, cTruoc.quahan, 'quahan', '') : null}
              </span>
              <b>{c.quahan}</b>
              <span className="mui" aria-hidden="true">
                ›
              </span>
            </button>

            <button
              type="button"
              className="hang"
              onClick={() => onJumpToList({ ...locScope(), tt: 'saphan' })}
            >
              <i className="cham warn" />
              <span>
                Đến hạn trong {CANH_BAO_NGAY} ngày
                {loaded ? renderDelta(c.saphan, cTruoc.saphan, 'saphan', '') : null}
              </span>
              <b>{c.saphan}</b>
              <span className="mui" aria-hidden="true">
                ›
              </span>
            </button>

            {ganNhat && (
              <button
                type="button"
                className="hang"
                onClick={() =>
                  onJumpToList({ ...locScope(), tu: ganNhat.han, den: ganNhat.han })
                }
              >
                <i className="cham neutral" />
                <span>
                  Hạn gần nhất {ngayVN(ganNhat.han)}
                  <small>
                    {thuVN(ganNhat.han)},{' '}
                    {soNgay(ganNhat.han!) === 0
                      ? 'hôm nay'
                      : `còn ${soNgay(ganNhat.han!)} ngày`}
                  </small>
                </span>
                <b>{soGan}</b>
                <span className="mui" aria-hidden="true">
                  ›
                </span>
              </button>
            )}
          </div>
        </div>

        {/* C8: Toàn bộ nhiệm vụ */}
        <div className="panel toan c8">
          <header>
            <h2>Toàn bộ nhiệm vụ</h2>
            <span className="chuthich">Bấm vào từng ô để mở danh sách tương ứng</span>
          </header>
          <div className="than" id="tq-toan">
            <div className="tong">
              <b>{c.tong}</b>
              <span>
                nhiệm vụ · đã hoàn thành {c.xong} ({phanTram(c.xong, c.tong)}){' '}
                {loaded
                  ? renderDelta(
                      c.tong,
                      cTruoc.tong,
                      'tong',
                      c.tong - cTruoc.tong > 0 ? ' nhiệm vụ mới so với tuần trước' : undefined
                    )
                  : null}
              </span>
            </div>

            <div
              className={`phanbo${c.tong ? '' : ' rong'}`}
              role="img"
              aria-label={`Cơ cấu ${c.tong} nhiệm vụ: ${thuTu
                .map((k) => `${c[k]} ${TT_TEN[k].toLowerCase()}`)
                .join(', ')}`}
            >
              {thuTu
                .filter((k) => c[k] > 0)
                .map((k) => (
                  <i
                    key={k}
                    className={TT_LOP[k]}
                    style={{ flex: `${c[k]} 1 0` }}
                    data-tip={tipAttr(TT_TEN[k], [
                      [TT_LOP[k], 'Số nhiệm vụ', c[k]],
                      ['', 'Tỷ lệ', phanTram(c[k], c.tong)],
                    ])}
                  />
                ))}
            </div>

            <div className="kpi">
              {thuTu.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onJumpToList({ ...locScope(), tt: TT_LOC[k] })}
                >
                  <span className="ten">
                    <i className={`cham ${TT_LOP[k]}`} />
                    {TT_TEN[k]}
                  </span>
                  <span className="so">{c[k]}</span>
                  <span className="them">{phanTram(c[k], c.tong)} tổng số</span>
                  {loaded ? renderDelta(c[k], cTruoc[k], k) : null}
                </button>
              ))}
            </div>

            <div className="sukien">
              <span>
                <b>
                  {daPhanCongCount}/{c.tong}
                </b>{' '}
                đã có phân công đầu mối / chủ trì
                {c.tong - daPhanCongCount > 0 && (
                  <>
                    {' '}
                    (
                    <button
                      type="button"
                      onClick={() => onJumpToList({ ...locScope(), thieu: 'dauMoi' })}
                    >
                      {c.tong - daPhanCongCount} thiếu đầu mối
                    </button>
                    )
                  </>
                )}
              </span>
              <span>
                <b>
                  {daCoKetQuaCount}/{c.tong}
                </b>{' '}
                <button
                  type="button"
                  onClick={() => onJumpToList({ ...locScope(), kq: 'co' })}
                >
                  đã có kết quả cập nhật
                </button>{' '}
                {loaded ? renderDelta(daCoKetQuaCount, cTruoc.kq, 'kq') : null}
              </span>
              <span>
                <b>{khongHan}</b>{' '}
                <button
                  type="button"
                  onClick={() => onJumpToList({ ...locScope(), tt: 'khonghan' })}
                >
                  chưa có hạn cụ thể
                </button>
              </span>
              {treHanCount > 0 && (
                <span>
                  <b>{treHanCount}</b>{' '}
                  <button
                    type="button"
                    onClick={() => onJumpToList({ ...locScope(), tt: 'trehan' })}
                  >
                    hoàn thành trễ hạn
                  </button>
                </span>
              )}
            </div>

            {loaded && ds.length > 0 && (
              <div className="tq-readiness" aria-label="Kiểm tra đầy đủ thông tin triển khai">
                <div className="tq-readiness-head">
                  <span>
                    Thông tin khi triển khai nhập nhiệm vụ:{' '}
                    <b>
                      {readinessSummary.completeCount}/{ds.length}
                    </b>{' '}
                    nhiệm vụ đã đủ thông tin (
                    <b>{phanTram(readinessSummary.completeCount, ds.length)}</b>)
                  </span>
                  {readinessSummary.incompleteCount > 0 ? (
                    <button
                      type="button"
                      className="lienket"
                      onClick={() => onJumpToList({ ...locScope(), thieu: 'any' })}
                    >
                      Cần bổ sung ({readinessSummary.incompleteCount}) ›
                    </button>
                  ) : (
                    <span className="tq-gap-ok">Đủ 100% thông tin triển khai</span>
                  )}
                </div>
                {readinessSummary.activeGaps.length > 0 && (
                  <div className="tq-readiness-gaps">
                    {readinessSummary.activeGaps.map((g) => (
                      <button
                        key={g.key}
                        type="button"
                        className="tq-gap-btn"
                        onClick={() => onJumpToList({ ...locScope(), thieu: g.key })}
                      >
                        <span>{g.label}</span>
                        <b>{g.count}</b>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* C12: Danh sách nhiệm vụ chung cho tất cả nguồn giao */}
        <div className="panel c12">
          <header>
            <h2>Danh sách nhiệm vụ</h2>
            <span className="chuthich">
              {loaded
                ? `${modeFilteredTasks.length}/${allListSourceTasks.length} nhiệm vụ${
                    canEdit ? ' · chọn lại cột Đối tượng giao để phân loại nhiệm vụ' : ''
                  }`
                : 'Đang tải…'}
            </span>
            <button
              type="button"
              className="lienket day-phai"
              onClick={() =>
                onJumpToList({
                  ...(listNguonFilter ? { nguon: listNguonFilter } : {}),
                  ...(listChairFilter
                    ? { lanhDao: listChairFilter, lanhDaoVaiTro: 'direct' }
                    : {}),
                  ...(listLinhVucFilter ? { linhVuc: listLinhVucFilter } : {}),
                  ...(modeListStatus !== 'all' ? { tt: TT_LOC[modeListStatus] } : {}),
                })
              }
            >
              Mở ở Danh sách nhiệm vụ ›
            </button>
          </header>
          <div className="than">
            <div className="tq-list-toolbar">
              <div
                className="chon"
                role="group"
                aria-label="Lọc tình trạng trong danh sách nhiệm vụ"
              >
                <button
                  type="button"
                  aria-pressed={modeListStatus === 'all'}
                  onClick={() => {
                    setModeListStatus('all');
                    setModeListShowAll(false);
                  }}
                >
                  Tất cả
                  <span className="chon-dem num">{allListCounts.tong}</span>
                </button>
                {thuTu.map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={modeListStatus === k}
                    onClick={() => {
                      setModeListStatus(k);
                      setModeListShowAll(false);
                    }}
                  >
                    {TT_TEN[k]}
                    <span className="chon-dem num">{allListCounts[k]}</span>
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <select
                  className="tq-classify-select"
                  aria-label="Lọc danh sách theo Thường trực chủ trì"
                  value={listChairFilter}
                  onChange={(e) => {
                    setListChairFilter(e.target.value);
                    setModeListShowAll(false);
                  }}
                >
                  <option value="">Tất cả Thường trực chủ trì</option>
                  {THUONG_TRUC_LEADERS.map((ld) => (
                    <option key={ld} value={ld}>
                      {ld}
                    </option>
                  ))}
                  <option value="Chưa phân công">Chưa gắn Thường trực chủ trì</option>
                </select>
                <select
                  className="tq-classify-select"
                  aria-label="Lọc danh sách theo nguồn giao"
                  value={listNguonFilter}
                  onChange={(e) => {
                    setListNguonFilter(e.target.value);
                    setModeListShowAll(false);
                  }}
                >
                  <option value="">Tất cả nguồn giao ({tasks.length})</option>
                  {(modeCounts.other > 0 || listNguonFilter === OTHER_NGUON_MODE) && (
                    <option value={OTHER_NGUON_MODE}>
                      Khác / Chưa phân loại ({modeCounts.other})
                    </option>
                  )}
                  {listNguonOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <select
                  className="tq-classify-select"
                  aria-label="Lọc danh sách theo lĩnh vực"
                  value={listLinhVucFilter}
                  onChange={(e) => {
                    setListLinhVucFilter(e.target.value);
                    setModeListShowAll(false);
                  }}
                >
                  <option value="">Tất cả lĩnh vực</option>
                  {listLinhVucOptions.map((lv) => (
                    <option key={lv} value={lv}>
                      {lv}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="cuon">
              <table className="tk">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', width: '96px' }}>Mã</th>
                    <th style={{ textAlign: 'left' }}>Nhiệm vụ & Văn bản giao</th>
                    <th style={{ textAlign: 'left' }}>Đơn vị chủ trì</th>
                    <th style={{ textAlign: 'left' }}>Đối tượng giao nhiệm vụ</th>
                    <th style={{ textAlign: 'left', width: '115px' }}>Hạn</th>
                    <th style={{ textAlign: 'left', width: '150px' }}>Tình trạng</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleModeTasks.length > 0 ? (
                    visibleModeTasks.map((t) => {
                      const tt = tinhTrang(t);
                      const canonNguon = canonicalNguon(t.nguon);
                      const chairLeaders = getTaskChairLeaders(t);
                      const vbFormatted = formatTaskVanBanWithDate(t.vanBan, vanbanMap);
                      const missingFields = getTaskMissingFields(t);
                      const metaParts = [
                        vbFormatted,
                        canonicalLinhVuc(t.linhVuc),
                        t.dauMoi ? `Đầu mối: ${t.dauMoi}` : '',
                        t.vbGiaoFile ? 'Có tệp VB' : '',
                        t.minhChungFile ? 'Có minh chứng' : '',
                      ].filter(Boolean);
                      return (
                        <tr
                          key={t.id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => onSelectTask(t.id)}
                        >
                          <td style={{ textAlign: 'left', minWidth: '96px' }}>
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
                          <td style={{ textAlign: 'left' }}>
                            <span style={{ fontWeight: 500 }}>{t.noiDung}</span>
                            {metaParts.length > 0 ? <small>{metaParts.join(' · ')}</small> : null}
                            {missingFields.length > 0 ? (
                              <small style={{ color: 'var(--st-warn)' }}>
                                Cần bổ sung:{' '}
                                {missingFields
                                  .map((k) =>
                                    TASK_MISSING_LABELS[k].replace(
                                      /^(Thiếu|Chưa gắn|Chưa có)\s+/i,
                                      ''
                                    )
                                  )
                                  .join(', ')}
                              </small>
                            ) : null}
                          </td>
                          <td style={{ textAlign: 'left' }}>
                            <div>
                              {t.donVi || <span style={{ color: 'var(--ink-3)' }}>Chưa rõ</span>}
                            </div>
                            {chairLeaders.length > 0 && (
                              <div className="ld-list-tags" style={{ marginTop: '4px' }}>
                                {chairLeaders.map((ld) => (
                                  <span
                                    key={ld}
                                    className="ld-list-chip is-direct"
                                    title={`Thường trực chủ trì: ${ld}`}
                                  >
                                    <b>{ld}</b>
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td
                            style={{ textAlign: 'left' }}
                            onClick={(e) => canEdit && e.stopPropagation()}
                          >
                            {canEdit && onClassifyTaskNguon ? (
                              <select
                                className="tq-classify-select"
                                aria-label={`Phân loại đối tượng giao cho nhiệm vụ ${t.ma || t.id}`}
                                value={canonNguon}
                                onChange={(e) => onClassifyTaskNguon(t.id, e.target.value)}
                              >
                                <option value="">— Chưa phân loại —</option>
                                {OVERVIEW_NGUON_MODES.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                                {extraClassifyOptions.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span>{canonNguon || 'Chưa phân loại'}</span>
                            )}
                          </td>
                          <td className="num" style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
                            {hopLeISO(t.han) ? ngayVN(t.han) : 'Chưa có hạn'}
                          </td>
                          <td style={{ textAlign: 'left' }}>
                            <StatusPill status={tt} />
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                        {loaded
                          ? listChairFilter || listNguonFilter || listLinhVucFilter
                            ? 'Không có nhiệm vụ nào khớp bộ lọc đang chọn.'
                            : modeListStatus !== 'all'
                              ? 'Không có nhiệm vụ nào khớp tình trạng đang chọn.'
                              : 'Chưa có nhiệm vụ nào.'
                          : 'Đang tải…'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {modeFilteredTasks.length > 12 && (
              <p style={{ margin: '10px 0 0', display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="lienket"
                  onClick={() => setModeListShowAll((v) => !v)}
                >
                  {modeListShowAll
                    ? 'Thu gọn còn 12 nhiệm vụ'
                    : `Xem thêm ${modeFilteredTasks.length - 12} nhiệm vụ`}
                </button>
              </p>
            )}
          </div>
        </div>

        {/* C6: Quá hạn */}
        <div className="panel c6">
          <header>
            <h2>Quá hạn</h2>
            <span className="chuthich" id="qh-dem">
              {overdueList.length ? `${overdueList.length} nhiệm vụ` : ''}
            </span>
            {overdueList.length > 0 && (
              <button
                type="button"
                className="lienket day-phai"
                onClick={() => onJumpToList({ ...locScope(), tt: 'quahan' })}
              >
                Xem tất cả ›
              </button>
            )}
          </header>
          <div className="than">
            <ul className="muc" id="ds-quahan">
              {overdueList.length ? (
                <>
                  {overdueList.slice(0, 6).map(renderAttentionItem)}
                  {overdueList.length > 6 && (
                    <li>
                      <button
                        type="button"
                        style={{ display: 'block', color: 'var(--link)', fontWeight: 600 }}
                        onClick={() => onJumpToList({ ...locScope(), tt: 'quahan' })}
                      >
                        Xem tất cả {overdueList.length} nhiệm vụ
                      </button>
                    </li>
                  )}
                </>
              ) : (
                <li>
                  <p className="trong">
                    {loaded ? 'Không có nhiệm vụ quá hạn.' : 'Đang tải…'}
                  </p>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* C6: Đến hạn trong 7 ngày tới */}
        <div className="panel c6">
          <header>
            <h2>Đến hạn trong 7 ngày tới</h2>
            <span className="chuthich" id="sh-dem">
              {upcomingList.length ? `${upcomingList.length} nhiệm vụ` : ''}
            </span>
            {upcomingList.length > 0 && (
              <button
                type="button"
                className="lienket day-phai"
                onClick={() => onJumpToList({ ...locScope(), tt: 'saphan' })}
              >
                Xem tất cả ›
              </button>
            )}
          </header>
          <div className="than">
            <ul className="muc" id="ds-saphan">
              {upcomingList.length ? (
                <>
                  {upcomingList.slice(0, 6).map(renderAttentionItem)}
                  {upcomingList.length > 6 && (
                    <li>
                      <button
                        type="button"
                        style={{ display: 'block', color: 'var(--link)', fontWeight: 600 }}
                        onClick={() => onJumpToList({ ...locScope(), tt: 'saphan' })}
                      >
                        Xem tất cả {upcomingList.length} nhiệm vụ
                      </button>
                    </li>
                  )}
                </>
              ) : (
                <li>
                  <p className="trong">
                    {loaded ? 'Không có nhiệm vụ nào đến hạn trong 7 ngày tới.' : 'Đang tải…'}
                  </p>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* C12: Đơn vị chủ trì có nhiệm vụ quá hạn, đến hạn */}
        <div className="panel c12">
          <header>
            <h2>Đơn vị chủ trì có nhiệm vụ quá hạn, đến hạn</h2>
            <span className="chuthich" id="dv-dem">
              {unitRows.length
                ? `${unitRows.length} đơn vị · bấm vào đơn vị hoặc số để mở danh sách`
                : 'Bấm vào đơn vị hoặc số để mở danh sách nhiệm vụ tương ứng'}
            </span>
          </header>
          <div className="than">
            <div className="cuon">
              <table className="tk" id="tq-dv">
                <thead>
                  <tr>
                    <th>Đơn vị chủ trì</th>
                    <th>Quá hạn</th>
                    <th>Đến hạn 7 ngày</th>
                    <th>Cộng</th>
                  </tr>
                </thead>
                <tbody>
                  {unitRows.length ? (
                    unitRows.map(([ten, g]) => (
                      <tr key={ten}>
                        <td>
                          <button
                            type="button"
                            className="lienket"
                            style={{
                              textDecoration: 'none',
                              color: 'var(--ink)',
                              textAlign: 'left',
                              fontWeight: 500,
                            }}
                            onClick={() =>
                              onJumpToList({
                                ...locScope(),
                                donVi: ten === 'Chưa rõ đơn vị' ? 'Chưa ghi' : ten,
                              })
                            }
                          >
                            {ten}
                          </button>
                          {g.ub.size > 0 && (
                            <small>
                              Phân công chủ trì:{' '}
                              {[...g.ub]
                                .sort(
                                  (a, b) =>
                                    b[1].quahan + b[1].saphan - (a[1].quahan + a[1].saphan)
                                )
                                .map(
                                  ([ch, u]) =>
                                    `${ch} (${[
                                      u.quahan && `${u.quahan} quá hạn`,
                                      u.saphan && `${u.saphan} đến hạn`,
                                    ]
                                      .filter(Boolean)
                                      .join(', ')})`
                                )
                                .join('; ')}
                            </small>
                          )}
                        </td>
                        <td>
                          {g.quahan ? (
                            <button
                              type="button"
                              className="tk-num-btn"
                              style={{ color: 'var(--st-crit)' }}
                              onClick={() =>
                                onJumpToList({
                                  ...locScope(),
                                  donVi: ten === 'Chưa rõ đơn vị' ? 'Chưa ghi' : ten,
                                  tt: 'quahan',
                                })
                              }
                            >
                              {g.quahan}
                            </button>
                          ) : (
                            <span style={{ color: 'var(--ink-3)' }}>0</span>
                          )}
                        </td>
                        <td>
                          {g.saphan ? (
                            <button
                              type="button"
                              className="tk-num-btn"
                              style={{ color: 'var(--st-warn)' }}
                              onClick={() =>
                                onJumpToList({
                                  ...locScope(),
                                  donVi: ten === 'Chưa rõ đơn vị' ? 'Chưa ghi' : ten,
                                  tt: 'saphan',
                                })
                              }
                            >
                              {g.saphan}
                            </button>
                          ) : (
                            <span style={{ color: 'var(--ink-3)' }}>0</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="tk-num-btn"
                            onClick={() =>
                              onJumpToList({
                                ...locScope(),
                                donVi: ten === 'Chưa rõ đơn vị' ? 'Chưa ghi' : ten,
                                tt: 'canchuy',
                              })
                            }
                          >
                            {g.quahan + g.saphan}
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                        {loaded
                          ? 'Không có đơn vị nào có nhiệm vụ quá hạn hoặc đến hạn trong 7 ngày tới.'
                          : 'Đang tải…'}
                      </td>
                    </tr>
                  )}
                </tbody>
                {unitRows.length > 0 && (
                  <tfoot>
                    <tr>
                      <td>
                        <b>Tổng số nhiệm vụ</b>
                        <small style={{ fontWeight: 400 }}>
                          Một nhiệm vụ do nhiều đơn vị cùng chủ trì được tính cho từng đơn vị
                        </small>
                      </td>
                      <td>
                        {overdueList.length > 0 ? (
                          <button
                            type="button"
                            className="tk-num-btn"
                            style={{ color: 'var(--st-crit)' }}
                            onClick={() => onJumpToList({ ...locScope(), tt: 'quahan' })}
                          >
                            {overdueList.length}
                          </button>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {upcomingList.length > 0 ? (
                          <button
                            type="button"
                            className="tk-num-btn"
                            style={{ color: 'var(--st-warn)' }}
                            onClick={() => onJumpToList({ ...locScope(), tt: 'saphan' })}
                          >
                            {upcomingList.length}
                          </button>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {overdueList.length + upcomingList.length > 0 ? (
                          <button
                            type="button"
                            className="tk-num-btn"
                            onClick={() => onJumpToList({ ...locScope(), tt: 'canchuy' })}
                          >
                            {overdueList.length + upcomingList.length}
                          </button>
                        ) : (
                          0
                        )}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>

        {/* C8: Hạn hoàn thành theo tháng */}
        <div className="panel c8">
          <header>
            <h2>Hạn hoàn thành theo tháng</h2>
            <span className="chuthich">
              Số nhiệm vụ đến hạn trong từng tháng; bấm vào cột để mở danh sách của tháng đó
            </span>
          </header>
          <div className="than">
            <div className="chugiai" style={{ marginTop: 0 }}>
              <span>
                <i className="cham crit" />
                Quá hạn
              </span>
              <span>
                <i className="cham warn" />
                Đến hạn trong 7 ngày
              </span>
              <span>
                <i className="cham neutral" />
                Trong hạn
              </span>
              <span>
                <i className="cham good" />
                Đã hoàn thành
              </span>
            </div>

            <div className="bd-cuon">
              <div className="bd" id="tq-bd">
                {monthlyChart.months.length > 0 ? (
                  <>
                    <div className="bd-truc" aria-hidden="true">
                      {[0, monthlyChart.buoc, monthlyChart.dinh].map((v) => (
                        <span key={v} style={{ bottom: `${(v / monthlyChart.dinh) * 100}%` }}>
                          {v}
                        </span>
                      ))}
                    </div>
                    <div className="bd-ve">
                      {[0, monthlyChart.buoc, monthlyChart.dinh].map((v) => (
                        <i key={v} style={{ bottom: `${(v / monthlyChart.dinh) * 100}%` }} />
                      ))}
                      <div className="bd-cot">
                        {monthlyChart.months.map((ym) => {
                          const o = monthlyChart.dem[ym];
                          const h = Math.round((o.tong / monthlyChart.dinh) * chartHeight);
                          const showLabel =
                            o.tong > 0 && (o.tong === monthlyChart.lon || ym === monthlyChart.nay);
                          const labelTip = tipAttr(
                            tenThang(ym),
                            thuTu
                              .filter((k) => o[k] > 0)
                              .map((k) => [TT_LOP[k], TT_TEN[k], o[k]]),
                            o.tong ? `${o.tong} nhiệm vụ đến hạn` : 'Không có nhiệm vụ đến hạn'
                          );
                          return (
                            <button
                              key={ym}
                              type="button"
                              className="bcot"
                              aria-label={`${tenThang(ym)}: ${o.tong} nhiệm vụ đến hạn, ${thuTu
                                .map((k) => `${o[k]} ${TT_TEN[k].toLowerCase()}`)
                                .join(', ')}`}
                              data-tip={labelTip}
                              onClick={() =>
                                onJumpToList({
                                  ...locScope(),
                                  tu: `${ym}-01`,
                                  den: ngayCuoiThang(ym),
                                })
                              }
                            >
                              {showLabel ? <span className="gt">{o.tong}</span> : null}
                              {o.tong > 0 ? (
                                <span
                                  className="chong"
                                  style={{ height: `${Math.max(h, 3)}px` }}
                                >
                                  {chartOrder
                                    .filter((k) => o[k] > 0)
                                    .map((k) => (
                                      <i
                                        key={k}
                                        className={TT_LOP[k]}
                                        style={{ flex: `${o[k]} 1 0` }}
                                      />
                                    ))}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="bd-nhan" aria-hidden="true">
                      {monthlyChart.months.map((ym, i) => (
                        <span key={ym} className={ym === monthlyChart.nay ? 'nay' : undefined}>
                          T{+ym.slice(5)}
                          <small>{i === 0 || ym.slice(5) === '01' ? ym.slice(0, 4) : ''}</small>
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="trong" style={{ gridColumn: '1 / -1' }}>
                    {loaded
                      ? 'Chưa có nhiệm vụ nào có hạn cụ thể trong phạm vi đang xem.'
                      : 'Đang tải…'}
                  </p>
                )}
              </div>
            </div>

            <div className="bd-chan">
              <span id="tq-bd-ghichu">
                {loaded && monthlyChart.missingCount > 0
                  ? `${monthlyChart.missingCount} nhiệm vụ chưa có hạn cụ thể không nằm trên biểu đồ.`
                  : ''}
                {monthlyChart.sau > 0
                  ? `${monthlyChart.missingCount ? ' ' : ''}${monthlyChart.sau} nhiệm vụ có hạn sau tháng ${monthlyChart.months[
                      monthlyChart.months.length - 1
                    ].slice(5)}/${monthlyChart.months[monthlyChart.months.length - 1].slice(
                      0,
                      4
                    )} chưa hiện trên biểu đồ.`
                  : ''}
              </span>
              {monthlyChart.months.length > 0 && (
                <button
                  type="button"
                  className="lienket day-phai"
                  id="tq-bd-nut"
                  aria-expanded={chartTableOpen}
                  aria-controls="tq-bd-bang"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => setChartTableOpen((v) => !v)}
                >
                  {chartTableOpen ? 'Ẩn bảng số liệu' : 'Xem bảng số liệu'}
                </button>
              )}
            </div>

            {chartTableOpen && monthlyChart.months.length > 0 && (
              <div className="cuon" id="tq-bd-bang">
                <table className="bd-bang">
                  <thead>
                    <tr>
                      <th>Tháng</th>
                      <th>Đến hạn</th>
                      <th>Quá hạn</th>
                      <th>Đến hạn 7 ngày</th>
                      <th>Trong hạn</th>
                      <th>Đã hoàn thành</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyChart.months
                      .filter((ym) => monthlyChart.dem[ym].tong > 0)
                      .map((ym) => {
                        const o = monthlyChart.dem[ym];
                        const tu = `${ym}-01`;
                        const den = ngayCuoiThang(ym);
                        return (
                          <tr key={ym}>
                            <td>
                              <button
                                type="button"
                                className="lienket"
                                style={{ textDecoration: 'none', color: 'var(--ink)', fontWeight: 600 }}
                                onClick={() => onJumpToList({ ...locScope(), tu, den })}
                              >
                                {ym.slice(5)}/{ym.slice(0, 4)}
                              </button>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="tk-num-btn"
                                onClick={() => onJumpToList({ ...locScope(), tu, den })}
                              >
                                {o.tong}
                              </button>
                            </td>
                            <td>
                              {o.quahan > 0 ? (
                                <button
                                  type="button"
                                  className="tk-num-btn"
                                  style={{ color: 'var(--st-crit)' }}
                                  onClick={() =>
                                    onJumpToList({ ...locScope(), tu, den, tt: 'quahan' })
                                  }
                                >
                                  {o.quahan}
                                </button>
                              ) : (
                                0
                              )}
                            </td>
                            <td>
                              {o.saphan > 0 ? (
                                <button
                                  type="button"
                                  className="tk-num-btn"
                                  style={{ color: 'var(--st-warn)' }}
                                  onClick={() =>
                                    onJumpToList({ ...locScope(), tu, den, tt: 'saphan' })
                                  }
                                >
                                  {o.saphan}
                                </button>
                              ) : (
                                0
                              )}
                            </td>
                            <td>
                              {o.dang > 0 ? (
                                <button
                                  type="button"
                                  className="tk-num-btn"
                                  onClick={() =>
                                    onJumpToList({ ...locScope(), tu, den, tt: 'tronghan' })
                                  }
                                >
                                  {o.dang}
                                </button>
                              ) : (
                                0
                              )}
                            </td>
                            <td>
                              {o.xong > 0 ? (
                                <button
                                  type="button"
                                  className="tk-num-btn"
                                  style={{ color: 'var(--st-good)' }}
                                  onClick={() =>
                                    onJumpToList({ ...locScope(), tu, den, tt: 'xong' })
                                  }
                                >
                                  {o.xong}
                                </button>
                              ) : (
                                0
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>
                        <b>Tổng có hạn</b>
                      </td>
                      <td>
                        <b>{monthlyChart.coHan.length}</b>
                      </td>
                      <td>
                        <b>{c.quahan}</b>
                      </td>
                      <td>
                        <b>{c.saphan}</b>
                      </td>
                      <td>
                        <b>{c.dang}</b>
                      </td>
                      <td>
                        <b>{monthlyChart.coHan.filter((t) => tinhTrang(t).k === 'xong').length}</b>
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* C4: Cập nhật gần đây */}
        <div className="panel moi c4">
          <header>
            <h2>Cập nhật gần đây</h2>
            <button type="button" className="lienket day-phai" id="tq-nk" onClick={onOpenLog}>
              Xem nhật ký
            </button>
          </header>
          <div className="than">
            <ol id="tq-moi">
              {recentUpdates.length > 0 ? (
                recentUpdates.map(({ t, h }, idx) => {
                  const info = formatHistoryLabel(h);
                  return (
                    <li key={`${t.id}-${idx}`}>
                      <div className="dong1">
                        <button
                          type="button"
                          className="ma"
                          onClick={() => onSelectTask(t.id)}
                        >
                          {t.ma}
                        </button>
                        <time>{gioVN(h.luc)}</time>
                      </div>
                      <p>{h.nd || t.ketQua || t.noiDung}</p>
                      <div className="tthai">
                        <span className={`pill ${info.xong ? 'xong' : 'dang'}`}>
                          <i className={`cham ${info.xong ? 'good' : 'neutral'}`} />
                          {info.label}
                        </span>
                        <span className="nguonvb">
                          {h.vb ? `theo ${h.vb}` : 'cập nhật thủ công'}
                        </span>
                      </div>
                    </li>
                  );
                })
              ) : (
                <li>
                  <p className="trong" style={{ padding: '4px 0' }}>
                    {loaded
                      ? 'Chưa có lần cập nhật kết quả nào trong phạm vi đang xem.'
                      : 'Đang tải…'}
                  </p>
                </li>
              )}
            </ol>
          </div>
        </div>

        {/* C12: Thống kê nhiệm vụ */}
        <div className="panel c12">
          <header>
            <h2>Thống kê nhiệm vụ</h2>
            <div className="chon" id="tk-chon" role="group" aria-label="Thống kê theo">
              {STATS_TABS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={statsKey === k}
                  onClick={() => {
                    setStatsKey(k);
                    setStatsShowAll(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </header>
          <div className="than">
            <div className="chugiai">
              <span>
                <i className="cham crit" />
                Quá hạn
              </span>
              <span>
                <i className="cham warn" />
                Đến hạn trong 7 ngày
              </span>
              <span>
                <i className="cham neutral" />
                Trong hạn
              </span>
              <span>
                <i className="cham good" />
                Đã hoàn thành
              </span>
              {statsKey !== 'lanhDao' && (
                <label
                  style={{
                    marginLeft: 'auto',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '12.5px',
                    color: 'var(--ink-2)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={statsShowEmptyCatalog}
                    onChange={(e) => setStatsShowEmptyCatalog(e.target.checked)}
                  />
                  <span>Hiện cả danh mục chưa có nhiệm vụ</span>
                </label>
              )}
            </div>

            <div className="cuon">
              <table className="tk" id="tk">
                <thead>
                  <tr>
                    <th>{statsColName[statsKey]}</th>
                    <th style={{ textAlign: 'left' }}>Cơ cấu</th>
                    <th>Tổng</th>
                    <th>Quá hạn</th>
                    <th>Đến hạn 7 ngày</th>
                    <th>Trong hạn</th>
                    <th>Hoàn thành</th>
                    <th>% HT</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleStatsRows.length > 0 ? (
                    visibleStatsRows.map((h) => {
                      const rowC = h.c;
                      const vb = statsKey === 'vanBan' ? h.vbMeta : null;
                      const baseRowFilter: Partial<ListFilters> = {
                        ...locScope(),
                        [statsKey]: h.filterVal,
                        ...(statsKey === 'lanhDao' ? { lanhDaoVaiTro: 'direct' as const } : {}),
                      };
                      const vbSubLine = vb
                        ? [
                            vb.trichYeu,
                            hopLeISO(vb.ngay) ? `ngày ${ngayVN(vb.ngay)}` : '',
                            vb.nguon,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : '';
                      return (
                        <tr key={h.key}>
                          <td>
                            <button
                              type="button"
                              className="lienket"
                              style={{
                                textDecoration: 'none',
                                color: 'var(--ink)',
                                textAlign: 'left',
                              }}
                              onClick={() => onJumpToList(baseRowFilter)}
                            >
                              {h.ten}
                            </button>
                            {vbSubLine ? <small>{vbSubLine}</small> : null}
                            {statsKey === 'lanhDao' && h.monitorCount > 0 ? (
                              <small>
                                <button
                                  type="button"
                                  className="lienket"
                                  style={{ fontSize: 'inherit', padding: 0 }}
                                  onClick={() =>
                                    onJumpToList({
                                      ...locScope(),
                                      lanhDao: h.filterVal,
                                      lanhDaoVaiTro: 'all',
                                    })
                                  }
                                >
                                  Phối hợp theo dõi thêm {h.monitorCount} nhiệm vụ ›
                                </button>
                              </small>
                            ) : null}
                          </td>
                          <td className="thanh">
                            <div
                              className={`thanhchong${rowC.tong === 0 ? ' rong' : ''}`}
                              role="img"
                              aria-label={`${h.ten}: ${rowC.quahan} quá hạn, ${rowC.saphan} đến hạn trong 7 ngày, ${rowC.dang} trong hạn, ${rowC.xong} hoàn thành`}
                            >
                              {thuTu
                                .filter((k) => rowC[k] > 0)
                                .map((k) => (
                                  <i
                                    key={k}
                                    className={TT_LOP[k]}
                                    style={{ flex: `${rowC[k]} 1 0` }}
                                    data-tip={tipAttr(TT_TEN[k], [
                                      [TT_LOP[k], 'Số nhiệm vụ', `${rowC[k]}/${rowC.tong}`],
                                    ])}
                                  />
                                ))}
                            </div>
                          </td>
                          <td>
                            {rowC.tong > 0 ? (
                              <button
                                type="button"
                                className="tk-num-btn"
                                onClick={() => onJumpToList(baseRowFilter)}
                              >
                                {rowC.tong}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--ink-3)' }}>0</span>
                            )}
                          </td>
                          <td>
                            {rowC.quahan > 0 ? (
                              <button
                                type="button"
                                className="tk-num-btn"
                                style={{ color: 'var(--st-crit)' }}
                                onClick={() =>
                                  onJumpToList({ ...baseRowFilter, tt: 'quahan' })
                                }
                              >
                                {rowC.quahan}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--ink-3)' }}>0</span>
                            )}
                          </td>
                          <td>
                            {rowC.saphan > 0 ? (
                              <button
                                type="button"
                                className="tk-num-btn"
                                style={{ color: 'var(--st-warn)' }}
                                onClick={() =>
                                  onJumpToList({ ...baseRowFilter, tt: 'saphan' })
                                }
                              >
                                {rowC.saphan}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--ink-3)' }}>0</span>
                            )}
                          </td>
                          <td>
                            {rowC.dang > 0 ? (
                              <button
                                type="button"
                                className="tk-num-btn"
                                onClick={() =>
                                  onJumpToList({ ...baseRowFilter, tt: 'tronghan' })
                                }
                              >
                                {rowC.dang}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--ink-3)' }}>0</span>
                            )}
                          </td>
                          <td>
                            {rowC.xong > 0 ? (
                              <button
                                type="button"
                                className="tk-num-btn"
                                style={{ color: 'var(--st-good)' }}
                                onClick={() =>
                                  onJumpToList({ ...baseRowFilter, tt: 'xong' })
                                }
                              >
                                {rowC.xong}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--ink-3)' }}>0</span>
                            )}
                          </td>
                          <td className="num">{phanTram(rowC.xong, rowC.tong)}</td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                        {loaded ? 'Chưa có nhiệm vụ để thống kê.' : 'Đang tải…'}
                      </td>
                    </tr>
                  )}
                </tbody>
                {statsData.length > 0 && (
                  <tfoot>
                    <tr>
                      <td>
                        <b>Tổng cộng ({statsData.length} mục)</b>
                        {(statsKey === 'donVi' || statsKey === 'lanhDao') && (
                          <small style={{ fontWeight: 400 }}>
                            Nhiệm vụ giao nhiều{' '}
                            {statsKey === 'donVi' ? 'đơn vị' : 'đồng chí chủ trì'} được thống kê ở
                            từng dòng; số tổng theo phạm vi đang xem là {c.tong} nhiệm vụ.
                          </small>
                        )}
                      </td>
                      <td className="thanh">
                        <div className={`thanhchong${c.tong === 0 ? ' rong' : ''}`} aria-hidden="true">
                          {thuTu
                            .filter((k) => c[k] > 0)
                            .map((k) => (
                              <i
                                key={k}
                                className={TT_LOP[k]}
                                style={{ flex: `${c[k]} 1 0` }}
                              />
                            ))}
                        </div>
                      </td>
                      <td>
                        {c.tong > 0 ? (
                          <button
                            type="button"
                            className="tk-num-btn"
                            onClick={() => onJumpToList(locScope())}
                          >
                            {c.tong}
                          </button>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {c.quahan > 0 ? (
                          <button
                            type="button"
                            className="tk-num-btn"
                            style={{ color: 'var(--st-crit)' }}
                            onClick={() => onJumpToList({ ...locScope(), tt: 'quahan' })}
                          >
                            {c.quahan}
                          </button>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {c.saphan > 0 ? (
                          <button
                            type="button"
                            className="tk-num-btn"
                            style={{ color: 'var(--st-warn)' }}
                            onClick={() => onJumpToList({ ...locScope(), tt: 'saphan' })}
                          >
                            {c.saphan}
                          </button>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {c.dang > 0 ? (
                          <button
                            type="button"
                            className="tk-num-btn"
                            onClick={() => onJumpToList({ ...locScope(), tt: 'tronghan' })}
                          >
                            {c.dang}
                          </button>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {c.xong > 0 ? (
                          <button
                            type="button"
                            className="tk-num-btn"
                            style={{ color: 'var(--st-good)' }}
                            onClick={() => onJumpToList({ ...locScope(), tt: 'xong' })}
                          >
                            {c.xong}
                          </button>
                        ) : (
                          0
                        )}
                      </td>
                      <td className="num">{phanTram(c.xong, c.tong)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {statsData.length > 12 && (
              <p style={{ margin: '10px 0 0' }}>
                <button
                  type="button"
                  className="lienket"
                  id="tk-them"
                  onClick={() => setStatsShowAll((v) => !v)}
                >
                  {statsShowAll ? 'Thu gọn còn 12 dòng' : `Xem tất cả ${statsData.length} dòng`}
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
