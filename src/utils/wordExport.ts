import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import type { ListFilters, StatusKey, Task } from '../types/mission';
import {
  CANH_BAO_NGAY,
  NGUON,
  TEN_NGAY,
  demXa,
  demXaNgan,
  hopLeISO,
  isoHomNay,
  ngayTep,
  ngayVN,
  p2,
  phanLoai,
  tinhTrang,
} from './missionHelpers';

export function moTaLoc(filters: ListFilters): string {
  const m: string[] = [];
  const ten = TEN_NGAY[filters.ngayloai];
  if (filters.tu && filters.den) {
    m.push(`Nhiệm vụ có ${ten} từ ngày ${ngayVN(filters.tu)} đến ngày ${ngayVN(filters.den)}`);
  } else if (filters.tu) {
    m.push(`Nhiệm vụ có ${ten} từ ngày ${ngayVN(filters.tu)}`);
  } else if (filters.den) {
    m.push(`Nhiệm vụ có ${ten} đến ngày ${ngayVN(filters.den)}`);
  }

  const ttLabels: Record<string, string> = {
    quahan: 'quá hạn',
    saphan: 'đến hạn trong 7 ngày',
    canchuy: 'quá hạn và sắp đến hạn',
    tronghan: 'trong hạn',
    xong: 'đã hoàn thành',
    dunghan: 'hoàn thành đúng hạn',
    trehan: 'hoàn thành trễ hạn',
    khonghan: 'chưa có hạn cụ thể',
  };

  if (filters.tt) m.push(`tình trạng: ${ttLabels[filters.tt] || filters.tt}`);
  if (filters.nguon) m.push(`nguồn giao: ${filters.nguon}`);
  if (filters.vanBan) m.push(`văn bản giao: ${filters.vanBan}`);
  if (filters.donVi) m.push(`đơn vị chủ trì: ${filters.donVi}`);
  if (filters.linhVuc) m.push(`lĩnh vực: ${filters.linhVuc}`);
  if (filters.dauMoi) m.push(`cơ quan đầu mối: ${filters.dauMoi}`);
  if (filters.q.trim()) m.push(`từ khóa: “${filters.q.trim()}”`);
  return m.length ? m.join('; ') : 'Toàn bộ nhiệm vụ đang theo dõi';
}

export async function exportWordReport(ds: Task[], filters: ListFilters): Promise<void> {
  const F = 'Times New Roman';
  const c = phanLoai(ds);
  const homNay = new Date();
  const GIUA = AlignmentType.CENTER;
  const KHONG = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } as const;
  const khongVien = { top: KHONG, bottom: KHONG, left: KHONG, right: KHONG };

  const chu = (
    t: string | number,
    o: { co?: number; dam?: boolean; nghieng?: boolean; gach?: boolean } = {}
  ) =>
    new TextRun({
      text: String(t ?? ''),
      font: F,
      size: o.co || 26,
      bold: !!o.dam,
      italics: !!o.nghieng,
      underline: o.gach ? {} : undefined,
    });

  const doan = (
    con: TextRun | TextRun[],
    o: {
      can?: (typeof AlignmentType)[keyof typeof AlignmentType];
      truoc?: number;
      sau?: number;
      dong?: number;
      thut?: boolean;
    } = {}
  ) =>
    new Paragraph({
      children: Array.isArray(con) ? con : [con],
      alignment: o.can || AlignmentType.LEFT,
      spacing: { before: o.truoc || 0, after: o.sau ?? 60, line: o.dong || 276 },
      indent: o.thut ? { firstLine: 567 } : undefined,
    });

  const cell = (
    t: string | number,
    rong: number,
    kieu: { dau?: boolean; nen?: string; giua?: boolean; dam?: boolean } = {}
  ) =>
    new TableCell({
      width: { size: rong, type: WidthType.DXA },
      margins: { top: 30, bottom: 30, left: 60, right: 60 },
      verticalAlign: VerticalAlign.CENTER,
      shading:
        kieu.dau || kieu.nen
          ? { fill: kieu.dau ? 'EDEDED' : kieu.nen!, type: ShadingType.CLEAR, color: 'auto' }
          : undefined,
      children: String(t ?? '')
        .split('\n')
        .map((d) =>
          doan(chu(d, { co: 21, dam: kieu.dau || kieu.dam }), {
            can: kieu.giua || kieu.dau ? GIUA : AlignmentType.LEFT,
            sau: 0,
            dong: 240,
          })
        ),
    });

  const bang = (
    rongCot: number[],
    dau: string[],
    hang: Array<Array<string | number>>,
    giuaCot: number[] = [],
    nenHang: Array<string | undefined> = []
  ) =>
    new Table({
      width: { size: rongCot.reduce((a, b) => a + b, 0), type: WidthType.DXA },
      columnWidths: rongCot,
      layout: TableLayoutType.FIXED,
      rows: [
        new TableRow({
          tableHeader: true,
          children: dau.map((t, i) => cell(t, rongCot[i], { dau: true })),
        }),
        ...hang.map(
          (h, r) =>
            new TableRow({
              children: h.map((t, i) =>
                cell(t, rongCot[i], { giua: giuaCot.includes(i), nen: nenHang[r] })
              ),
            })
        ),
      ],
    });

  const theThuc = new Table({
    width: { size: 14854, type: WidthType.DXA },
    columnWidths: [5200, 4854, 4800],
    layout: TableLayoutType.FIXED,
    borders: { ...khongVien, insideHorizontal: KHONG, insideVertical: KHONG },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 5200, type: WidthType.DXA },
            borders: khongVien,
            children: [
              doan(chu('ĐẢNG BỘ XÃ HƯỚNG LẬP'), { can: GIUA, sau: 0 }),
              doan(chu('VĂN PHÒNG', { dam: true }), { can: GIUA, sau: 0 }),
              doan(chu('*'), { can: GIUA, sau: 0 }),
            ],
          }),
          new TableCell({
            width: { size: 4854, type: WidthType.DXA },
            borders: khongVien,
            children: [doan(chu(''), { sau: 0 })],
          }),
          new TableCell({
            width: { size: 4800, type: WidthType.DXA },
            borders: khongVien,
            children: [
              doan(chu('ĐẢNG CỘNG SẢN VIỆT NAM', { dam: true, gach: true }), {
                can: GIUA,
                sau: 40,
              }),
              doan(
                chu(
                  `Hướng Lập, ngày ${p2(homNay.getDate())} tháng ${p2(homNay.getMonth() + 1)} năm ${homNay.getFullYear()}`,
                  { nghieng: true }
                ),
                { can: GIUA, sau: 0 }
              ),
            ],
          }),
        ],
      }),
    ],
  });

  const nhom = new Map<string, Task[]>();
  for (const t of ds) {
    const k = t.nguon || 'Chưa ghi';
    const arr = nhom.get(k);
    if (arr) arr.push(t);
    else nhom.set(k, [t]);
  }
  const hangNguon: Array<Array<string | number>> = [...nhom]
    .sort((a, b) => ((NGUON.indexOf(a[0]) + 99) % 99) - ((NGUON.indexOf(b[0]) + 99) % 99))
    .map(([ten, l]) => {
      const x = phanLoai(l);
      return [ten, x.tong, x.xong, x.dang, x.saphan, x.quahan];
    });
  hangNguon.push(['Cộng', c.tong, c.xong, c.dang, c.saphan, c.quahan]);

  const tl = c.tong ? ((c.xong / c.tong) * 100).toFixed(1).replace('.', ',').replace(',0', '') : '0';
  const oDonVi = (t: Task) => (t.donVi || '') + (t.phoiHop ? `\nPhối hợp: ${t.phoiHop}` : '');
  const oPhanCong = (t: Task) =>
    [t.chuTriUB && `Chủ trì: ${t.chuTriUB}`, t.dauMoi && `Đầu mối: ${t.dauMoi}`]
      .filter(Boolean)
      .join('\n');
  const oHan = (t: Task) =>
    (hopLeISO(t.han) ? ngayVN(t.han) : t.hanGoc || 'Chưa ấn định') +
    (t.dinhKy ? `\n(${t.dinhKy})` : '');
  const oTinhTrang = (t: Task) =>
    tinhTrang(t).l +
    (t.tienDo && t.tienDo > 0 && t.trangThai !== 'Đã hoàn thành' ? `\n(${Number(t.tienDo)}%)` : '') +
    (demXaNgan(t) ? `\n(${demXaNgan(t)} xã, phường báo cáo)` : '');

  const NEN: Partial<Record<StatusKey, string>> = {
    xong: 'E2EFDA',
    quahan: 'FFC7CE',
    saphan: 'FFEB9C',
  };

  const trinhTu = (t: Task) => {
    const dong = String(t.ketQua || '')
      .split('\n')
      .map((s) => s.trim().replace(/^[-–•]\s*/, ''))
      .filter(Boolean);
    const xa = demXa(t);
    if (!dong.length) return (xa ? `${xa}\n` : '') + 'Chưa có báo cáo kết quả.';
    const ls = Array.isArray(t.lichSu) ? t.lichSu : [];
    const ngay = (s: string) => {
      const h = ls.find(
        (x) =>
          x &&
          x.nd &&
          String(x.nd).trim() &&
          s.startsWith(String(x.nd).trim().replace(/^[-–•]\s*/, '').slice(0, 50))
      );
      const d = h ? new Date(h.luc) : null;
      return d && !Number.isNaN(d.getTime())
        ? `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`
        : '';
    };
    return (
      (xa ? `${xa}\n` : '') +
      dong
        .map((s, i) => {
          const n = ngay(s);
          return (dong.length > 1 ? `${i + 1}. ` : '') + (n ? `[${n}] ` : '') + s;
        })
        .join('\n')
    );
  };

  const NHOM_TT: Array<[StatusKey, string]> = [
    ['quahan', 'Nhiệm vụ quá hạn, chưa có kết quả hoàn thành'],
    ['saphan', `Nhiệm vụ đến hạn trong ${CANH_BAO_NGAY} ngày tới`],
    ['dang', 'Nhiệm vụ đang thực hiện, còn trong hạn hoặc chưa ấn định thời hạn'],
    ['xong', 'Nhiệm vụ đã hoàn thành'],
  ];

  let stt = 0;
  const hangCua = (t: Task): Array<string | number> => {
    stt++;
    return [
      stt,
      t.ma || '',
      t.noiDung || '',
      t.vanBan || '',
      oDonVi(t),
      oPhanCong(t),
      oHan(t),
      oTinhTrang(t),
      trinhTu(t),
    ];
  };

  const bangNV = (hang: Array<Array<string | number>>, nen: Array<string | undefined>) =>
    bang(
      [420, 1150, 3400, 1250, 1350, 1350, 1150, 1000, 3784],
      [
        'TT',
        'Mã',
        'Nhiệm vụ',
        'Văn bản giao',
        'Đơn vị chủ trì',
        'Cơ quan đầu mối',
        'Hạn hoàn thành',
        'Tình trạng',
        'Tình hình thực hiện (theo trình tự cập nhật)',
      ],
      hang,
      [0, 1, 6, 7],
      nen
    );

  const phanDS = NHOM_TT.map(([k, ten]) => [
    k,
    ten,
    ds.filter((t) => tinhTrang(t).k === k),
  ] as const)
    .filter((x) => x[2].length > 0)
    .flatMap(([k, ten, l], i) => [
      doan(chu(`${i + 1}. ${ten} (${l.length} nhiệm vụ)`, { dam: true }), {
        truoc: 200,
        sau: 80,
      }),
      bangNV(
        l.map(hangCua),
        l.map(() => NEN[k])
      ),
    ]);

  const doc = new Document({
    creator: 'Văn phòng Đảng ủy xã Hướng Lập',
    title: 'Báo cáo tình hình thực hiện nhiệm vụ',
    styles: { default: { document: { run: { font: F, size: 26 } } } },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906,
              height: 16838,
              orientation: PageOrientation.LANDSCAPE,
            },
            margin: { top: 850, bottom: 850, left: 1134, right: 850, footer: 400 },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: GIUA,
                children: [new TextRun({ children: [PageNumber.CURRENT], font: F, size: 22 })],
              }),
            ],
          }),
        },
        children: [
          theThuc,
          doan(chu('BÁO CÁO', { dam: true, co: 30 }), { can: GIUA, truoc: 300, sau: 0 }),
          doan(
            chu(
              'tình hình thực hiện nhiệm vụ do đồng chí Ban Thường vụ Tỉnh ủy, Bí thư Đảng uỷ, Phó Bí thư Đảng uỷ giao',
              {
                dam: true,
                co: 26,
              }
            ),
            { can: GIUA, sau: 0 }
          ),
          doan(chu(`(${moTaLoc(filters)}; số liệu tính đến ngày ${ngayVN(isoHomNay())})`, { nghieng: true }), {
            can: GIUA,
            sau: 0,
          }),
          doan(chu('-----'), { can: GIUA, sau: 200 }),
          doan(chu('I. TỔNG HỢP', { dam: true }), { truoc: 120, sau: 100 }),
          doan(
            chu(
              `Tổng số ${c.tong} nhiệm vụ, trong đó: đã hoàn thành ${c.xong} nhiệm vụ (${tl}%); đang thực hiện, còn trong hạn ${c.dang} nhiệm vụ; đến hạn trong ${CANH_BAO_NGAY} ngày tới ${c.saphan} nhiệm vụ; quá hạn chưa có kết quả hoàn thành ${c.quahan} nhiệm vụ.`
            ),
            { thut: true, can: AlignmentType.JUSTIFIED, sau: 140 }
          ),
          bang(
            [5654, 1800, 1800, 1800, 2000, 1800],
            ['Nguồn giao', 'Tổng số', 'Đã hoàn thành', 'Trong hạn', 'Đến hạn trong 7 ngày', 'Quá hạn'],
            hangNguon,
            [1, 2, 3, 4, 5]
          ),
          doan(chu('II. DANH SÁCH NHIỆM VỤ', { dam: true }), { truoc: 300, sau: 60 }),
          doan(
            chu(
              `Ghi chú: dòng tô đỏ là nhiệm vụ quá hạn; dòng tô vàng là nhiệm vụ đến hạn trong ${CANH_BAO_NGAY} ngày tới; dòng tô xanh nhạt là nhiệm vụ đã hoàn thành. Cột tình hình thực hiện ghi các lần cập nhật theo trình tự thời gian, [ngày] là ngày cập nhật vào hệ thống, trong ngoặc là văn bản làm căn cứ.`,
              { nghieng: true, co: 22 }
            ),
            { sau: 100 }
          ),
          ...phanDS,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const filename = `bao-cao-nhiem-vu_${
    filters.tu || filters.den
      ? `${filters.tu ? ngayTep(filters.tu) : 'dau'}-den-${filters.den ? ngayTep(filters.den) : 'nay'}`
      : ngayTep()
  }.docx`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
