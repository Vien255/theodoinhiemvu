import type {
  DashboardCounts,
  DateFilterType,
  StatusInfo,
  StatusKey,
  Task,
  TaskHistoryItem,
  TooltipData,
  VanBanDoc,
} from '../types/mission';

export const OVERVIEW_NGUON_MODES = [
  'Ban Thường vụ Tỉnh ủy',
  'Ban Thường vụ Đảng ủy',
  'Bí thư Đảng ủy',
  'Phó Bí thư Đảng ủy',
] as const;

export const NGUON = [
  'Ban Thường vụ Tỉnh ủy',
  'Ban Thường vụ Đảng ủy',
  'Bí thư Đảng ủy',
  'Phó Bí thư Đảng ủy',
  'Thường trực Đảng ủy',
  'Bí thư Tỉnh ủy',
  'Phó Bí thư Tỉnh ủy',
  'Thường trực Tỉnh ủy',
  'Ban Chấp hành Đảng bộ tỉnh',
];

export const NGUON_NGAN: Record<string, string> = {
  'Bí thư Đảng ủy': 'Bí thư Đảng ủy',
  'Phó Bí thư Đảng ủy': 'Phó Bí thư Đảng ủy',
  'Thường trực Đảng ủy': 'Thường trực Đảng ủy',
  'Ban Thường vụ Đảng ủy': 'Ban Thường vụ Đảng ủy',
  'Bí thư Tỉnh ủy': 'Bí thư Tỉnh ủy',
  'Phó Bí thư Tỉnh ủy': 'Phó Bí thư Tỉnh ủy',
  'Thường trực Tỉnh ủy': 'Thường trực Tỉnh ủy',
  'Ban Thường vụ Tỉnh ủy': 'Ban Thường vụ Tỉnh ủy',
  'Ban Chấp hành Đảng bộ tỉnh': 'Ban Chấp hành Đảng bộ tỉnh',
};

export function canonicalNguon(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/uỷ/g, 'ủy')
    .replace(/UỶ/g, 'ỦY');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  const matched = NGUON.find((item) => item.toLowerCase() === lower);
  return matched || cleaned;
}

export const LINH_VUC = [
  'Xây dựng Đảng, kiểm tra, giám sát',
  'Kinh tế - xã hội',
  'Quốc phòng - An ninh',
  'Tổ chức - Cán bộ',
  'Giáo dục',
  'Hạ tầng - Giao thông',
  'Du lịch - Văn hóa',
  'Năng lượng',
  'Chuyển đổi số - CCHC',
  'Khu kinh tế - Đầu tư',
  'Tài chính - Ngân sách',
  'An ninh - Quốc phòng',
  'Đất đai - Môi trường',
  'Thanh tra - Tiếp dân',
  'Nông nghiệp - NTM',
  'Nước sạch',
  'Mặt trận - đoàn thể',
  'Y tế',
  'An sinh xã hội',
  'Đối ngoại',
];

export const CO_QUAN_DAU_MOI = [
  'Văn phòng HĐND-UBND',
  'Phòng Kinh tế',
  'Phòng Văn hóa - Xã hội',
  'Ban Xây dựng Đảng',
  'Văn phòng Đảng ủy',
  'Ủy ban kiểm tra',
];

export const CANH_BAO_NGAY = 7;
export const MOC_TUAN = 7;

export const TIEN_TO_MA: Record<string, string> = {
  'Bí thư Đảng ủy': 'NV-BTDU',
  'Phó Bí thư Đảng ủy': 'NV-PBTDU',
  'Thường trực Đảng ủy': 'NV-TTDU',
  'Ban Thường vụ Đảng ủy': 'NV-BTVDU',
  'Bí thư Tỉnh ủy': 'NV-BT',
  'Phó Bí thư Tỉnh ủy': 'NV-PBT',
  'Thường trực Tỉnh ủy': 'NV-TT',
  'Ban Thường vụ Tỉnh ủy': 'NV-BTV',
  'Ban Chấp hành Đảng bộ tỉnh': 'NV-BCH',
};

export const TT_TEN: Record<StatusKey, string> = {
  quahan: 'Quá hạn',
  saphan: 'Đến hạn trong 7 ngày',
  dang: 'Trong hạn',
  xong: 'Đã hoàn thành',
};

export const TT_LOP: Record<StatusKey, string> = {
  quahan: 'crit',
  saphan: 'warn',
  dang: 'neutral',
  xong: 'good',
};

export const TT_LOC: Record<StatusKey, string> = {
  quahan: 'quahan',
  saphan: 'saphan',
  dang: 'tronghan',
  xong: 'xong',
};

export const CHIEU_CL: Record<string, number> = {
  quahan: -1,
  saphan: -1,
  xong: 1,
  kq: 1,
};

export const TEN_NGAY: Record<DateFilterType, string> = {
  han: 'hạn hoàn thành',
  giao: 'ngày văn bản giao',
  capnhat: 'ngày cập nhật kết quả',
};

export const p2 = (n: number | string) => String(n).padStart(2, '0');

export const homNayUTC = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

export const isoHomNay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};

export const hopLeISO = (s?: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s!));

export function soNgay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - homNayUTC()) / 864e5);
}

export function ngayVN(iso?: string): string {
  if (!iso || !hopLeISO(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const THU = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export function thuVN(iso?: string): string {
  if (!iso || !hopLeISO(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return THU[new Date(y, m - 1, d).getDay()];
}

export function isoTuVN(s?: string): string {
  const raw = String(s || '').trim();
  const m =
    /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(raw) ||
    /^(\d{2})(\d{2})(\d{4})$/.exec(raw);
  if (!m) return '';
  const iso = `${m[3]}-${p2(m[2])}-${p2(m[1])}`;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return hopLeISO(iso) && d.getDate() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1
    ? iso
    : '';
}

export const ngayTep = (iso?: string) => ngayVN(iso || isoHomNay()).replace(/\//g, '.');

export const chuanNgayChu = (s?: string): string =>
  String(s ?? '').replace(
    /(^|[^\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/g,
    (m, a, d, mo, y) =>
      +d >= 1 && +d <= 31 && +mo >= 1 && +mo <= 12 ? `${a}${p2(d)}/${p2(mo)}/${y}` : m
  );

const TRUONG_CHU: Array<keyof Task> = [
  'noiDung',
  'vanBan',
  'hanGoc',
  'dinhKy',
  'ketQua',
  'ghiChu',
  'vbPhanCong',
];

export function chuanNgayNV(t: Task): Task {
  const copy: Task = { ...t };
  for (const f of TRUONG_CHU) {
    if (typeof copy[f] === 'string') {
      (copy[f] as unknown as string) = chuanNgayChu(copy[f] as string);
    }
  }
  if (Array.isArray(copy.lichSu)) {
    copy.lichSu = copy.lichSu.map((h) =>
      h && typeof h === 'object'
        ? { ...h, vb: chuanNgayChu(h.vb), nd: chuanNgayChu(h.nd) }
        : h
    );
  }
  return copy;
}

export function gioVN(isoTime?: string): string {
  if (!isoTime) return '';
  const d = new Date(isoTime);
  if (Number.isNaN(d.getTime())) return '';
  return `${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function demXa(t: Task): string {
  const d = String(t.ghiChu || '')
    .split('\n')[0]
    .trim();
  return /^Xã, phường(, đặc khu)? đã báo cáo:/.test(d) ? d : '';
}

export function demXaNgan(t: Task): string {
  const m = /đã báo cáo: (\d+(?:\/\d+)?)/.exec(demXa(t));
  return m ? m[1] : '';
}

export function diffDaysISO(laterISO: string, earlierISO: string): number {
  if (!hopLeISO(laterISO) || !hopLeISO(earlierISO)) return 0;
  const [y1, m1, d1] = laterISO.split('-').map(Number);
  const [y2, m2, d2] = earlierISO.split('-').map(Number);
  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 864e5);
}

export function ngayBanHanhCua(t: Task): string {
  if (t.ngayBanHanh && hopLeISO(t.ngayBanHanh)) return t.ngayBanHanh;
  const dates = (t.minhChung || [])
    .map((m) => m.docDate || '')
    .filter((d) => hopLeISO(d))
    .sort();
  return dates.length ? dates[dates.length - 1] : '';
}

export function tinhTrang(t: Task): StatusInfo {
  if (t.trangThai === 'Đã hoàn thành') {
    const banHanh = ngayBanHanhCua(t);
    if (t.han && hopLeISO(t.han) && banHanh && banHanh > t.han) {
      const daysLate = Math.max(1, diffDaysISO(banHanh, t.han));
      return {
        k: 'xong',
        nhom: 'warn',
        l: `Hoàn thành trễ ${daysLate} ngày`,
        d: daysLate,
        treHan: daysLate,
      };
    }
    if (t.han && hopLeISO(t.han) && banHanh) {
      return { k: 'xong', nhom: 'good', l: 'Hoàn thành đúng hạn' };
    }
    return { k: 'xong', nhom: 'good', l: 'Đã hoàn thành' };
  }
  if (t.han && hopLeISO(t.han)) {
    const d = soNgay(t.han);
    if (d < 0 && t.hanLap) {
      return { k: 'saphan', nhom: 'warn', l: `Đến kỳ báo cáo (${ngayVN(t.han)})`, d: 0 };
    }
    if (d < 0) {
      return { k: 'quahan', nhom: 'crit', l: `Quá hạn ${-d} ngày`, d };
    }
    if (d <= CANH_BAO_NGAY) {
      return {
        k: 'saphan',
        nhom: 'warn',
        l: d === 0 ? 'Đến hạn hôm nay' : `Còn ${d} ngày`,
        d,
      };
    }
  }
  return {
    k: 'dang',
    nhom: 'neutral',
    l: t.trangThai === 'Chưa thực hiện' ? 'Chưa thực hiện' : 'Đang thực hiện',
  };
}

export const tachMa = (ma?: string) => {
  const m = /^(NV-[A-Z]+)-(\d+)$/.exec(String(ma || '').trim());
  return m ? { tt: m[1], so: Number(m[2]) } : null;
};

export const soMa = (ma?: string): number => {
  const m = tachMa(ma);
  const thuTu = Object.values(TIEN_TO_MA);
  if (m) return (thuTu.indexOf(m.tt) + 1 || 8) * 1e6 + m.so;
  const c = /(\d+)\s*$/.exec(ma || '');
  return 9e6 + (c ? Number(c[1]) : 0);
};

export const khoaVB = (s?: string): string => {
  const m = /(\d+)\s*-\s*([A-Za-zĐđ]+)\s*\/\s*([A-Za-zĐđ]+)/.exec(s || '');
  const nam = (String(s || '').match(/\b20\d{2}\b/g) || []).pop();
  return m
    ? `${m[1].replace(/^0+/, '')}-${m[2]}/${m[3]}`.toUpperCase() + (nam ? `@${nam}` : '')
    : (s || '').trim().toUpperCase();
};

export function phanLoai(ds: Task[]): DashboardCounts {
  const r: DashboardCounts = { tong: ds.length, xong: 0, dang: 0, saphan: 0, quahan: 0 };
  for (const t of ds) {
    r[tinhTrang(t).k]++;
  }
  return r;
}

export function tinhTrangLuc(t: Task, moc: Date): StatusKey | '' {
  if (t.taoLuc && new Date(t.taoLuc) > moc) return '';
  if (t.trangThai === 'Đã hoàn thành') {
    const ls = Array.isArray(t.lichSu) ? t.lichSu : [];
    const h = ls.filter((x) => x && x.tt === 'Đã hoàn thành' && x.ttCu !== 'Đã hoàn thành').pop();
    const luc = h ? h.luc : t.capNhat;
    if (!luc || new Date(luc) <= moc) return 'xong';
  }
  if (t.han && hopLeISO(t.han)) {
    const [y, m, d] = t.han.split('-').map(Number);
    const n = Math.round(
      (new Date(y, m - 1, d).getTime() -
        new Date(moc.getFullYear(), moc.getMonth(), moc.getDate()).getTime()) /
        864e5
    );
    if (n < 0) return t.hanLap ? 'saphan' : 'quahan';
    if (n <= CANH_BAO_NGAY) return 'saphan';
  }
  return 'dang';
}

export function phanLoaiTruoc(ds: Task[]): Required<DashboardCounts> {
  const moc = new Date(Date.now() - MOC_TUAN * 864e5);
  const r = { tong: 0, xong: 0, dang: 0, saphan: 0, quahan: 0, kq: 0 };
  for (const t of ds) {
    const k = tinhTrangLuc(t, moc);
    if (!k) continue;
    r.tong++;
    r[k]++;
    const ls = Array.isArray(t.lichSu) ? t.lichSu : [];
    if (
      ls.some((h) => h && h.luc && new Date(h.luc) <= moc) ||
      (!ls.length &&
        (t.ketQua || '').trim() &&
        t.capNhat &&
        new Date(t.capNhat) <= moc)
    ) {
      r.kq++;
    }
  }
  return r;
}

export function getDeltaInfo(
  nay: number,
  truoc: number,
  k: string,
  chu?: string
): { text: string; cls: string; title?: string } {
  const d = nay - truoc;
  const c = CHIEU_CL[k] || 0;
  if (!d) return { text: '= tuần trước', cls: 'cl' };
  const lop = !c ? '' : (d > 0) === (c > 0) ? ' tot' : ' xau';
  const suffix = chu === undefined ? ' so với tuần trước' : chu;
  return {
    text: `${d > 0 ? '▲ ' : '▼ '}${Math.abs(d)}${suffix}`,
    cls: `cl${lop}`,
    title: `Tuần trước: ${truoc}`,
  };
}

export function sapHan(a: Task, b: Task): number {
  const ha = a.han || '9';
  const hb = b.han || '9';
  if (ha < hb) return -1;
  if (ha > hb) return 1;
  return soMa(a.ma) - soMa(b.ma);
}

export const phanTram = (n: number, tong: number): string => {
  if (!tong) return '0%';
  const p = (n / tong) * 100;
  return (p > 0 && p < 10 ? p.toFixed(1).replace('.', ',').replace(',0', '') : Math.round(p)) + '%';
};

export const tipAttr = (
  t: string,
  r: TooltipData['r'],
  c = ''
): string => JSON.stringify({ t, r, c });

const DV_DU = /^(Ban Thường vụ )?Đảng ủy UBND tỉnh$/i;
const DV_UBT = /^UBND tỉnh$/i;
export const TEN_DU = 'Ban Thường vụ Đảng ủy UBND tỉnh (nhiệm vụ lãnh đạo)';
export const TEN_UBT = 'UBND tỉnh (nhiệm vụ trực tiếp)';

export const gopUB = (x: string) => (DV_DU.test(x) ? TEN_DU : DV_UBT.test(x) ? TEN_UBT : x);

export const tachDV = (s?: string): string[] =>
  String(s || '')
    .split(';')
    .map((x) => x.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((x) => x[0].toUpperCase() + x.slice(1));

export const donViCua = (t: Task): string[] => [...new Set(tachDV(t.donVi).map(gopUB))];

export const boDau = (s?: string): string =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

export function ngayCua(
  t: Task,
  loai: DateFilterType,
  vanbanMap: Record<string, VanBanDoc>
): string {
  if (loai === 'giao') {
    const v = vanbanMap[khoaVB(t.vanBan)];
    if (v && hopLeISO(v.ngay)) return v.ngay!;
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t.vanBan || '');
    return m ? `${m[3]}-${p2(m[2])}-${p2(m[1])}` : '';
  }
  if (loai === 'capnhat') {
    const d = new Date(t.capNhat || '');
    return Number.isNaN(d.getTime())
      ? ''
      : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  }
  return hopLeISO(t.han) ? t.han! : '';
}

export function khoangNhanh(k: string): [string, string] {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  const iso = (x: Date) => `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`;
  if (k === '7toi') return [iso(d), iso(new Date(y, m, d.getDate() + 7))];
  if (k === 'thang') return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))];
  if (k === 'thangtruoc') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
  if (k === 'quy') {
    const q = Math.floor(m / 3) * 3;
    return [iso(new Date(y, q, 1)), iso(new Date(y, q + 3, 0))];
  }
  if (k === 'nam') return [`${y}-01-01`, `${y}-12-31`];
  return ['', ''];
}

export function extractReportingCommunesCount(t: Task): number {
  if (!t.ketQua) return 0;
  const d = String(t.ketQua)
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const X = new Set<string>();
  d.concat((t.lichSu || []).map((l) => String(l.nd || ''))).forEach((x) => {
    const g = x.match(/^((?:xã|phường|đặc khu)\s[^:]{1,200}):/i);
    if (!g) return;
    g[1].split(/,|;|\svà\s/).forEach((p) => {
      const n = p
        .trim()
        .replace(/^(xã|phường|đặc khu)\s+/i, '')
        .replace(/\s*\(.*$/, '')
        .trim()
        .toLowerCase();
      if (n && n.length < 40) X.add(n);
    });
  });
  return X.size;
}

export function formatHistoryLabel(h: TaskHistoryItem): {
  xong: boolean;
  label: string;
} {
  const xong = h.tt === 'Đã hoàn thành';
  const transition = h.ttCu && h.ttCu !== h.tt ? `${h.ttCu} → ` : '';
  const progress = h.td != null && !xong ? ` · ${Number(h.td)}%` : '';
  return {
    xong,
    label: `${transition}${h.tt || ''}${progress}`,
  };
}
