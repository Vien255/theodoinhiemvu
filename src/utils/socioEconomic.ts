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
import JSZip from 'jszip';
import type { SocioEconomicDataset, SocioEconomicIndicator } from '../types/mission';
import { getFirebaseIdToken } from '../services/firebaseAuth';
import { boDau, isoHomNay, ngayTep, p2, PARTY_ORG_NAMES } from './missionHelpers';

export const DEFAULT_SOCIO_ECONOMIC_YEAR = 2027;
export type IndicatorTabVariant = 'ktxh' | 'nq57' | 'dangvien';

export function getDefaultIndicatorTitle(
  nam = DEFAULT_SOCIO_ECONOMIC_YEAR,
  variant: IndicatorTabVariant = 'ktxh'
): string {
  if (variant === 'nq57') {
    return `TỔNG HỢP CÁC CHỈ TIÊU THỰC HIỆN NGHỊ QUYẾT 57-NQ/TW NĂM ${nam}`;
  }
  if (variant === 'dangvien') {
    return `TỔNG HỢP CHỈ TIÊU KẾT NẠP ĐẢNG VIÊN MỚI NĂM ${nam}`;
  }
  return `TỔNG HỢP CÁC CHỈ TIÊU PHÁT TRIỂN KINH TẾ - XÃ HỘI NĂM ${nam}`;
}

const TEMPLATE_INDICATORS: Array<{ stt: string; chiTieu: string }> = [
  { stt: '1', chiTieu: 'Tổng giá trị sản xuất nền kinh tế xã:' },
  { stt: '2', chiTieu: 'Thu nhập bình quân đầu người:' },
  { stt: '3', chiTieu: 'Tổng thu ngân sách nhà nước:' },
  { stt: '4', chiTieu: 'Thu ngân sách nhà nước trên địa bàn:' },
  { stt: '5', chiTieu: 'Thu bổ sung từ cấp trên:' },
  { stt: '6', chiTieu: 'Tổng diện tích cây hàng năm:' },
  { stt: '7', chiTieu: 'Tổng diện tích cây lâu năm:' },
  { stt: '8', chiTieu: 'Sản lượng lương thực cây có hạt:' },
  { stt: '9', chiTieu: 'Diện tích rừng trồng mới tập trung:' },
  { stt: '10', chiTieu: 'Tỷ lệ che phủ rừng:' },
  { stt: '11', chiTieu: 'Tỷ lệ trẻ đi học đúng độ tuổi Tiểu học – THCS:' },
  { stt: '12', chiTieu: 'Đào tạo nghề cho lao động nông thôn/năm' },
  { stt: '13', chiTieu: 'Duy trì 100% thôn đạt danh hiệu văn hóa' },
  { stt: '14', chiTieu: 'Nông thôn mới tăng 1 - 2 Tiêu chí/chỉ tiêu' },
  { stt: '15', chiTieu: 'Tỷ lệ tham gia BHYT toàn dân:' },
  { stt: '16', chiTieu: 'Tổng số lượt khám, chữa bệnh tại Trạm Y tế' },
  { stt: '17', chiTieu: 'Tỷ lệ trẻ suy dinh dưỡng cân nặng/tuổi:' },
  { stt: '18', chiTieu: 'Tỷ lệ trẻ suy dinh dưỡng chiều cao/tuổi:' },
  { stt: '19', chiTieu: 'Tỷ lệ dân số sử dụng nước hợp vệ sinh:' },
  { stt: '20', chiTieu: 'Tỷ lệ hộ nghèo phấn đấu giảm 5 - 7%/năm' },
  { stt: '21', chiTieu: 'Chỉ số hài lòng về phục vụ Hành chính công' },
];

export function buildDefaultSocioEconomicRows(): SocioEconomicIndicator[] {
  return TEMPLATE_INDICATORS.map((item, idx) => ({
    id: `ktxh-${idx + 1}`,
    stt: item.stt,
    chiTieu: item.chiTieu,
    chiTieuKeHoach: '',
    chiTieuHoanThanh: '',
    tyLeDat: '',
    ghiChu: '',
  }));
}

function isUntouchedLegacyTemplateRows(
  rows: SocioEconomicIndicator[],
  tepNguon?: string
): boolean {
  if (tepNguon && tepNguon.trim()) return false;
  if (rows.length !== TEMPLATE_INDICATORS.length) return false;
  return rows.every((r, idx) => {
    const tpl = TEMPLATE_INDICATORS[idx];
    return (
      r.chiTieu.trim() === tpl.chiTieu.trim() &&
      !r.chiTieuKeHoach.trim() &&
      !r.chiTieuHoanThanh.trim() &&
      !r.tyLeDat.trim() &&
      !r.ghiChu.trim()
    );
  });
}

export function createDefaultSocioEconomicDataset(
  nam = DEFAULT_SOCIO_ECONOMIC_YEAR,
  variant: IndicatorTabVariant = 'ktxh'
): SocioEconomicDataset {
  return {
    nam,
    tieuDe: getDefaultIndicatorTitle(nam, variant),
    rows: [],
  };
}

export function createDefaultNq57Dataset(
  nam = DEFAULT_SOCIO_ECONOMIC_YEAR
): SocioEconomicDataset {
  return createDefaultSocioEconomicDataset(nam, 'nq57');
}

export function createDefaultPartyDevelopmentDataset(
  nam = DEFAULT_SOCIO_ECONOMIC_YEAR
): SocioEconomicDataset {
  return createDefaultSocioEconomicDataset(nam, 'dangvien');
}

export function buildPartyOrgStarterRows(): SocioEconomicIndicator[] {
  const rows: SocioEconomicIndicator[] = [
    {
      id: `dangvien-starter-total-${Date.now()}`,
      stt: '1',
      chiTieu: 'Tổng số Đảng viên mới kết nạp toàn Đảng bộ xã',
      chiTieuKeHoach: '',
      chiTieuHoanThanh: '',
      tyLeDat: '',
      ghiChu: '',
    },
  ];
  PARTY_ORG_NAMES.forEach((name, idx) => {
    rows.push({
      id: `dangvien-starter-${idx + 1}-${Date.now()}`,
      stt: String(idx + 2),
      chiTieu: name,
      chiTieuKeHoach: '',
      chiTieuHoanThanh: '',
      tyLeDat: '',
      ghiChu: '',
    });
  });
  return rows;
}

export function normalizeSocioEconomicDataset(
  raw: unknown,
  variant: IndicatorTabVariant = 'ktxh'
): SocioEconomicDataset {
  if (!raw || typeof raw !== 'object') {
    return createDefaultSocioEconomicDataset(DEFAULT_SOCIO_ECONOMIC_YEAR, variant);
  }
  const obj = raw as Partial<SocioEconomicDataset>;
  const nam =
    typeof obj.nam === 'number' && obj.nam >= 2020 && obj.nam <= 2050
      ? Math.round(obj.nam)
      : DEFAULT_SOCIO_ECONOMIC_YEAR;
  const tieuDe =
    typeof obj.tieuDe === 'string' && obj.tieuDe.trim()
      ? obj.tieuDe.trim()
      : getDefaultIndicatorTitle(nam, variant);
  const tepNguon = typeof obj.tepNguon === 'string' ? obj.tepNguon : undefined;
  const rawRows: unknown[] = Array.isArray(obj.rows) ? obj.rows : [];
  const parsedRows: SocioEconomicIndicator[] = rawRows
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r, idx) => ({
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `${variant}-${idx + 1}`,
      stt: String(r.stt ?? idx + 1).trim(),
      chiTieu: String(r.chiTieu ?? '').trim(),
      chiTieuKeHoach: String(r.chiTieuKeHoach ?? '').trim(),
      chiTieuHoanThanh: String(r.chiTieuHoanThanh ?? '').trim(),
      tyLeDat: String(r.tyLeDat ?? '').trim(),
      ghiChu: String(r.ghiChu ?? '').trim(),
    }))
    .filter((r) => r.chiTieu || r.chiTieuKeHoach || r.chiTieuHoanThanh || r.tyLeDat || r.ghiChu);

  const rows =
    variant === 'ktxh' && isUntouchedLegacyTemplateRows(parsedRows, tepNguon) ? [] : parsedRows;

  return {
    nam,
    tieuDe,
    capNhatLuc: typeof obj.capNhatLuc === 'string' ? obj.capNhatLuc : undefined,
    tepNguon,
    rows,
  };
}

export function normalizeNq57Dataset(raw: unknown): SocioEconomicDataset {
  return normalizeSocioEconomicDataset(raw, 'nq57');
}

export function normalizePartyDevelopmentDataset(raw: unknown): SocioEconomicDataset {
  return normalizeSocioEconomicDataset(raw, 'dangvien');
}

/**
 * Extracts a single clean numeric value from Vietnamese indicator text like:
 * "120 tỷ đồng", "85,5%", "1.250 ha", "98.2 %", "42,5 triệu"
 * Returns null for ranges ("5 - 7%", "1 - 2") or non-numeric text.
 */
export function parseSingleNumericValue(raw: string): number | null {
  const s = (raw || '').trim();
  if (!s) return null;
  if (/\d\s*[-–~]\s*\d/.test(s)) return null;

  const matches = s.match(/\d[\d.,]*/g);
  if (!matches || matches.length !== 1) return null;

  let numStr = matches[0];
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(numStr)) {
    numStr = numStr.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(numStr)) {
    numStr = numStr.replace(/,/g, '');
  } else if (numStr.includes(',') && !numStr.includes('.')) {
    numStr = numStr.replace(',', '.');
  }
  const n = Number(numStr);
  return Number.isFinite(n) ? n : null;
}

export function computeRateFromValues(targetRaw: string, achievedRaw: string): string {
  const target = parseSingleNumericValue(targetRaw);
  const achieved = parseSingleNumericValue(achievedRaw);
  if (target === null || achieved === null || target <= 0) return '';
  const pct = (achieved / target) * 100;
  if (!Number.isFinite(pct) || pct < 0) return '';
  const rounded = Math.round(pct * 10) / 10;
  return `${String(rounded).replace('.', ',').replace(/,0$/, '')}%`;
}

export function parseRatePercentage(tyLeRaw: string): number | null {
  const n = parseSingleNumericValue(tyLeRaw);
  return n;
}

export function isRateAchieved100(tyLeRaw: string): boolean {
  const n = parseRatePercentage(tyLeRaw);
  if (n !== null) return n >= 100;
  const norm = boDau(tyLeRaw || '');
  return norm.includes('dat') && !norm.includes('chua dat') && !norm.includes('khong dat');
}

function normalizeIndicatorNameKey(name: string): string {
  return boDau(name)
    .replace(/[:.;,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectYearFromTexts(texts: string[]): number | null {
  for (const t of texts) {
    const m = /\bnam\s*(20[2-4]\d)\b/i.exec(boDau(t));
    if (m) return Number(m[1]);
  }
  for (const t of texts) {
    const m = /\b(20[2-4]\d)\b/.exec(t);
    if (m) return Number(m[1]);
  }
  return null;
}

function cleanCellText(raw: string): string {
  return raw
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

function isHeaderRow(cells: string[]): boolean {
  const joined = boDau(cells.join(' '));
  return (
    (joined.includes('stt') || joined.includes('tt')) &&
    (joined.includes('chi tieu') ||
      joined.includes('to chuc dang') ||
      joined.includes('chi bo')) &&
    (joined.includes('ty le') ||
      joined.includes('hoan thanh') ||
      joined.includes('ket nap') ||
      joined.includes('ghi chu'))
  );
}

interface ColumnMap {
  stt: number;
  chiTieu: number;
  chiTieuKeHoach: number;
  chiTieuHoanThanh: number;
  tyLeDat: number;
  ghiChu: number;
}

function detectColumnMap(headerRow: string[]): ColumnMap {
  const map: ColumnMap = {
    stt: 0,
    chiTieu: 1,
    chiTieuKeHoach: 2,
    chiTieuHoanThanh: 3,
    tyLeDat: 4,
    ghiChu: 5,
  };

  headerRow.forEach((cell, idx) => {
    const norm = boDau(cell);
    if (!norm) return;
    if (norm === 'stt' || norm === 'tt' || norm.startsWith('stt ')) {
      map.stt = idx;
    } else if (norm.includes('ghi chu')) {
      map.ghiChu = idx;
    } else if (norm.includes('ty le') || norm.includes('%')) {
      map.tyLeDat = idx;
    } else if (
      norm.includes('hoan thanh') ||
      norm.includes('thuc hien') ||
      norm.includes('ket qua') ||
      norm.includes('uoc dat') ||
      norm.includes('da ket nap')
    ) {
      map.chiTieuHoanThanh = idx;
    } else if (
      norm.includes('nam ') ||
      norm.includes('ke hoach') ||
      norm.includes('chi tieu nam') ||
      norm.includes('giao')
    ) {
      map.chiTieuKeHoach = idx;
    } else if (
      norm.includes('chi tieu') ||
      norm.includes('noi dung') ||
      norm.includes('to chuc dang') ||
      norm.includes('chi bo')
    ) {
      map.chiTieu = idx;
    }
  });

  return map;
}

function buildRowsFromTableMatrix(
  tables: string[][][],
  paragraphTexts: string[],
  currentDataset: SocioEconomicDataset,
  fileName: string,
  variant: IndicatorTabVariant = 'ktxh'
): {
  dataset: SocioEconomicDataset;
  matchedRows: number;
  totalParsed: number;
  warnings: string[];
} {
  // Pick the table most likely to be the indicators table
  let bestTable: string[][] | null = null;
  let bestScore = -1;

  for (const tbl of tables) {
    if (tbl.length < 2) continue;
    const maxCols = Math.max(...tbl.map((r) => r.length));
    if (maxCols < 3) continue;
    let score = tbl.length;
    const flat = boDau(tbl.slice(0, 3).flat().join(' '));
    if (flat.includes('chi tieu')) score += 40;
    if (flat.includes('hoan thanh')) score += 25;
    if (flat.includes('ty le')) score += 20;
    if (flat.includes('stt')) score += 15;
    if (score > bestScore) {
      bestScore = score;
      bestTable = tbl;
    }
  }

  if (!bestTable) {
    throw new Error(
      variant === 'nq57'
        ? 'Không tìm thấy bảng chỉ tiêu Nghị quyết 57 hợp lệ trong tệp Word.'
        : variant === 'dangvien'
          ? 'Không tìm thấy bảng chỉ tiêu kết nạp Đảng viên mới hợp lệ trong tệp Word.'
          : 'Không tìm thấy bảng chỉ tiêu kinh tế - xã hội hợp lệ trong tệp Word.'
    );
  }

  let headerIdx = bestTable.findIndex((r) => isHeaderRow(r));
  if (headerIdx === -1) {
    headerIdx = bestTable.findIndex((r) => {
      const joined = boDau(r.join(' '));
      return joined.includes('chi tieu') || joined.includes('to chuc dang');
    });
  }
  const headerRow = headerIdx >= 0 ? bestTable[headerIdx] : [];
  const colMap = detectColumnMap(headerRow);
  const dataRowsRaw = bestTable.slice(headerIdx >= 0 ? headerIdx + 1 : 0);

  const detectedYear =
    detectYearFromTexts([...headerRow, ...paragraphTexts]) || currentDataset.nam;

  const detectedTitleRaw = paragraphTexts.find((p) => {
    const norm = boDau(p);
    if (variant === 'nq57') {
      return norm.includes('chi tieu') || norm.includes('nghi quyet 57') || norm.includes('nq 57');
    }
    if (variant === 'dangvien') {
      return norm.includes('chi tieu') || norm.includes('dang vien') || norm.includes('ket nap');
    }
    return norm.includes('chi tieu');
  });
  const tieuDe =
    detectedTitleRaw && detectedTitleRaw.length >= 12
      ? detectedTitleRaw.trim()
      : getDefaultIndicatorTitle(detectedYear, variant);

  // Build index of existing rows by normalized name for ID preservation & matching
  const existingByName = new Map<string, SocioEconomicIndicator>();
  for (const row of currentDataset.rows) {
    const key = normalizeIndicatorNameKey(row.chiTieu);
    if (key) existingByName.set(key, row);
  }

  const parsedIndicators: SocioEconomicIndicator[] = [];
  let matchedRows = 0;

  for (let i = 0; i < dataRowsRaw.length; i++) {
    const cells = dataRowsRaw[i];
    const stt = cleanCellText(cells[colMap.stt] || '');
    const chiTieu = cleanCellText(cells[colMap.chiTieu] || '');
    const chiTieuKeHoach = cleanCellText(cells[colMap.chiTieuKeHoach] || '');
    const chiTieuHoanThanh = cleanCellText(cells[colMap.chiTieuHoanThanh] || '');
    let tyLeDat = cleanCellText(cells[colMap.tyLeDat] || '');
    const ghiChu = cleanCellText(cells[colMap.ghiChu] || '');

    if (!chiTieu && !chiTieuKeHoach && !chiTieuHoanThanh && !tyLeDat && !ghiChu) {
      continue;
    }
    // Skip accidental repeated header rows
    if (isHeaderRow(cells)) continue;

    if (!tyLeDat && chiTieuKeHoach && chiTieuHoanThanh) {
      tyLeDat = computeRateFromValues(chiTieuKeHoach, chiTieuHoanThanh);
    }

    const normKey = normalizeIndicatorNameKey(chiTieu);
    const matched = existingByName.get(normKey);
    if (matched) matchedRows++;

    parsedIndicators.push({
      id: matched?.id || `${variant}-word-${Date.now()}-${i + 1}`,
      stt: stt || String(parsedIndicators.length + 1),
      chiTieu: chiTieu || matched?.chiTieu || `Chỉ tiêu ${parsedIndicators.length + 1}`,
      chiTieuKeHoach,
      chiTieuHoanThanh,
      tyLeDat,
      ghiChu,
    });
  }

  if (parsedIndicators.length === 0) {
    throw new Error('Bảng trong tệp Word không có dòng dữ liệu chỉ tiêu nào.');
  }

  const warnings: string[] = [];
  if (parsedIndicators.length < 5 && currentDataset.rows.length >= 10) {
    // Partial update: merge parsed indicators directly into existing rows
    const nextRows = currentDataset.rows.map((row) => ({ ...row }));
    let mergedCount = 0;
    for (const p of parsedIndicators) {
      const pKey = normalizeIndicatorNameKey(p.chiTieu);
      const targetIdx = nextRows.findIndex(
        (r) =>
          normalizeIndicatorNameKey(r.chiTieu) === pKey ||
          (p.stt && r.stt === p.stt && pKey && normalizeIndicatorNameKey(r.chiTieu).includes(pKey.slice(0, 14)))
      );
      if (targetIdx >= 0) {
        nextRows[targetIdx] = {
          ...nextRows[targetIdx],
          chiTieuKeHoach: p.chiTieuKeHoach || nextRows[targetIdx].chiTieuKeHoach,
          chiTieuHoanThanh: p.chiTieuHoanThanh || nextRows[targetIdx].chiTieuHoanThanh,
          tyLeDat: p.tyLeDat || nextRows[targetIdx].tyLeDat,
          ghiChu: p.ghiChu || nextRows[targetIdx].ghiChu,
        };
        mergedCount++;
      } else {
        nextRows.push(p);
      }
    }
    warnings.push(
      `Tệp chỉ chứa ${parsedIndicators.length} chỉ tiêu nên hệ thống đã ghép cập nhật trực tiếp vào bảng hiện tại.`
    );
    return {
      dataset: {
        nam: detectedYear,
        tieuDe,
        capNhatLuc: new Date().toISOString(),
        tepNguon: fileName,
        rows: nextRows,
      },
      matchedRows: mergedCount,
      totalParsed: parsedIndicators.length,
      warnings,
    };
  }

  return {
    dataset: {
      nam: detectedYear,
      tieuDe,
      capNhatLuc: new Date().toISOString(),
      tepNguon: fileName,
      rows: parsedIndicators,
    },
    matchedRows,
    totalParsed: parsedIndicators.length,
    warnings,
  };
}

function extractParagraphTextFromXmlElement(pEl: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      const local = el.localName;
      if (local === 't' || local === 'delText') {
        parts.push(el.textContent || '');
        return;
      }
      if (local === 'tab') {
        parts.push(' ');
        return;
      }
      if (local === 'br' || local === 'cr') {
        parts.push('\n');
        return;
      }
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      walk(node.childNodes[i]);
    }
  };
  walk(pEl);
  return parts.join('');
}

function getDirectChildElementsByLocalName(parent: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) {
      out.push(child);
    }
  }
  return out;
}

function parseDocxXmlToTables(xmlString: string): {
  tables: string[][][];
  paragraphTexts: string[];
} {
  const doc = new DOMParser().parseFromString(xmlString, 'application/xml');
  const parserErr = doc.querySelector('parsererror');
  if (parserErr) {
    throw new Error('Không đọc được cấu trúc XML của tệp Word (.docx).');
  }

  const body =
    Array.from(doc.getElementsByTagName('*')).find((el) => el.localName === 'body') ||
    doc.documentElement;

  const paragraphTexts: string[] = [];
  const tables: string[][][] = [];

  for (const p of getDirectChildElementsByLocalName(body, 'p')) {
    const txt = cleanCellText(extractParagraphTextFromXmlElement(p));
    if (txt) paragraphTexts.push(txt);
  }

  const allTables = Array.from(doc.getElementsByTagName('*')).filter(
    (el) => el.localName === 'tbl'
  );

  for (const tbl of allTables) {
    const rows: string[][] = [];
    for (const tr of getDirectChildElementsByLocalName(tbl, 'tr')) {
      const rowCells: string[] = [];
      for (const tc of getDirectChildElementsByLocalName(tr, 'tc')) {
        const cellParagraphs = getDirectChildElementsByLocalName(tc, 'p')
          .map((p) => extractParagraphTextFromXmlElement(p))
          .filter((s) => s.trim().length > 0);
        const cellVal = cleanCellText(cellParagraphs.join('\n'));
        rowCells.push(cellVal);

        // Respect horizontal gridSpan so column alignment stays accurate
        const tcPr = getDirectChildElementsByLocalName(tc, 'tcPr')[0];
        const gridSpanEl = tcPr
          ? getDirectChildElementsByLocalName(tcPr, 'gridSpan')[0]
          : undefined;
        const span = gridSpanEl
          ? Number(
              gridSpanEl.getAttribute('w:val') || gridSpanEl.getAttribute('val') || 1
            )
          : 1;
        if (Number.isFinite(span) && span > 1 && span < 12) {
          for (let s = 1; s < span; s++) {
            rowCells.push('');
          }
        }
      }
      if (rowCells.length > 0) rows.push(rowCells);
    }
    if (rows.length > 0) tables.push(rows);
  }

  return { tables, paragraphTexts };
}

function parseHtmlDocToTables(htmlString: string): {
  tables: string[][][];
  paragraphTexts: string[];
} {
  const doc = new DOMParser().parseFromString(htmlString, 'text/html');
  const paragraphTexts = Array.from(doc.querySelectorAll('h1,h2,h3,h4,p'))
    .map((el) => cleanCellText(el.textContent || ''))
    .filter(Boolean);

  const tables: string[][][] = [];
  for (const tbl of Array.from(doc.querySelectorAll('table'))) {
    const rows: string[][] = [];
    for (const tr of Array.from(tbl.querySelectorAll('tr'))) {
      const cells: string[] = [];
      for (const cell of Array.from(tr.querySelectorAll('th,td'))) {
        cells.push(cleanCellText(cell.textContent || ''));
        const span = Number(cell.getAttribute('colspan') || 1);
        if (Number.isFinite(span) && span > 1 && span < 12) {
          for (let s = 1; s < span; s++) cells.push('');
        }
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) tables.push(rows);
  }
  return { tables, paragraphTexts };
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export async function parseWordSocioEconomicFile(
  file: File,
  currentDataset: SocioEconomicDataset,
  variant: IndicatorTabVariant = 'ktxh'
): Promise<{
  dataset: SocioEconomicDataset;
  matchedRows: number;
  totalParsed: number;
  warnings: string[];
}> {
  const name =
    file.name ||
    (variant === 'nq57'
      ? 'mau-chi-tieu-nq57.docx'
      : variant === 'dangvien'
        ? 'mau-chi-tieu-ket-nap-dang-vien.docx'
        : 'mau-chi-tieu.docx');
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);

  // Check ZIP header (PK\x03\x04) for .docx
  const isZipDocx = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;

  if (isZipDocx || ext === 'docx') {
    if (!isZipDocx) {
      throw new Error(
        'Tệp .docx không đúng định dạng OpenXML. Vui lòng mở bằng Word và chọn Save As (.docx).'
      );
    }
    const zip = await JSZip.loadAsync(buf);
    const docEntry = zip.file('word/document.xml');
    if (!docEntry) {
      throw new Error('Không tìm thấy nội dung word/document.xml trong tệp Word.');
    }
    const xmlStr = await docEntry.async('string');
    const { tables, paragraphTexts } = parseDocxXmlToTables(xmlStr);
    return buildRowsFromTableMatrix(tables, paragraphTexts, currentDataset, name, variant);
  }

  // Check HTML-based .doc / .html
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.slice(0, 2048)
  );
  if (
    ext === 'html' ||
    ext === 'htm' ||
    /<html|<table|<body/i.test(headText)
  ) {
    const fullHtml = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const { tables, paragraphTexts } = parseHtmlDocToTables(fullHtml);
    return buildRowsFromTableMatrix(tables, paragraphTexts, currentDataset, name, variant);
  }

  // Fallback to server endpoint for legacy binary .doc (OLE2) if Firebase ID token exists
  const token = await getFirebaseIdToken();
  if (token && ext === 'doc') {
    const res = await fetch('/api/socio-economic/parse-word', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        fileName: name,
        base64Data: arrayBufferToBase64(buf),
        defaultYear: currentDataset.nam,
      }),
    });
    const payload = (await res.json().catch(() => null)) as
      | {
          error?: string;
          nam?: number;
          tieuDe?: string;
          rows?: Array<{
            stt?: string;
            chiTieu?: string;
            chiTieuKeHoach?: string;
            chiTieuHoanThanh?: string;
            tyLeDat?: string;
            ghiChu?: string;
          }>;
        }
      | null;

    if (!res.ok || !payload || !Array.isArray(payload.rows)) {
      throw new Error(
        payload?.error ||
          'Định dạng .doc cũ chưa đọc được trực tiếp. Vui lòng mở tệp trong Word và lưu lại dưới dạng .docx.'
      );
    }

    const matrix: string[][][] = [
      [
        ['STT', 'Chỉ tiêu', `Chỉ tiêu năm ${payload.nam || currentDataset.nam}`, 'Chỉ tiêu hoàn thành', 'Tỷ lệ đạt', 'Ghi chú'],
        ...payload.rows.map((r, i) => [
          String(r.stt || i + 1),
          String(r.chiTieu || ''),
          String(r.chiTieuKeHoach || ''),
          String(r.chiTieuHoanThanh || ''),
          String(r.tyLeDat || ''),
          String(r.ghiChu || ''),
        ]),
      ],
    ];
    return buildRowsFromTableMatrix(
      matrix,
      payload.tieuDe ? [payload.tieuDe] : [],
      currentDataset,
      name,
      variant
    );
  }

  throw new Error(
    'Vui lòng chọn tệp Word định dạng .docx (hoặc tải tệp mẫu .docx từ hệ thống để nhập liệu).'
  );
}

export async function exportSocioEconomicWord(
  dataset: SocioEconomicDataset,
  mode: 'template' | 'report',
  variant: IndicatorTabVariant = 'ktxh'
): Promise<void> {
  const F = 'Times New Roman';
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
    } = {}
  ) =>
    new Paragraph({
      children: Array.isArray(con) ? con : [con],
      alignment: o.can || AlignmentType.LEFT,
      spacing: { before: o.truoc || 0, after: o.sau ?? 60, line: o.dong || 276 },
    });

  const cell = (
    t: string | number,
    rong: number,
    kieu: { dau?: boolean; giua?: boolean; dam?: boolean } = {}
  ) =>
    new TableCell({
      width: { size: rong, type: WidthType.DXA },
      margins: { top: 60, bottom: 60, left: 90, right: 90 },
      verticalAlign: VerticalAlign.CENTER,
      shading: kieu.dau
        ? { fill: 'F2F2F2', type: ShadingType.CLEAR, color: 'auto' }
        : undefined,
      children: String(t ?? '')
        .split('\n')
        .map((d) =>
          doan(chu(d, { co: 23, dam: kieu.dau || kieu.dam }), {
            can: kieu.giua || kieu.dau ? GIUA : AlignmentType.LEFT,
            sau: 0,
            dong: 240,
          })
        ),
    });

  // Portrait A4 usable width: 11906 - 1134 - 850 = 9922 dxa
  const rongCot = [650, 3572, 1650, 1650, 1150, 1250];
  const headers = [
    'STT',
    'Chỉ tiêu',
    `Chỉ tiêu năm ${dataset.nam}`,
    'Chỉ tiêu hoàn thành',
    'Tỷ lệ đạt',
    'Ghi chú',
  ];

  const exportRows: SocioEconomicIndicator[] =
    dataset.rows.length > 0
      ? dataset.rows
      : mode === 'template'
        ? [1, 2, 3, 4, 5].map((n) => ({
            id: `blank-${n}`,
            stt: String(n),
            chiTieu: '',
            chiTieuKeHoach: '',
            chiTieuHoanThanh: '',
            tyLeDat: '',
            ghiChu: '',
          }))
        : [];

  const table = new Table({
    width: { size: rongCot.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: rongCot,
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((h, i) => cell(h, rongCot[i], { dau: true })),
      }),
      ...exportRows.map(
        (r) =>
          new TableRow({
            children: [
              cell(r.stt, rongCot[0], { giua: true }),
              cell(r.chiTieu, rongCot[1]),
              cell(r.chiTieuKeHoach, rongCot[2], { giua: true }),
              cell(r.chiTieuHoanThanh, rongCot[3], { giua: true }),
              cell(r.tyLeDat, rongCot[4], { giua: true }),
              cell(r.ghiChu, rongCot[5]),
            ],
          })
      ),
    ],
  });

  const children: Array<Paragraph | Table> = [];

  if (mode === 'report') {
    children.push(
      new Table({
        width: { size: 9922, type: WidthType.DXA },
        columnWidths: [3800, 6122],
        layout: TableLayoutType.FIXED,
        borders: { ...khongVien, insideHorizontal: KHONG, insideVertical: KHONG },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 3800, type: WidthType.DXA },
                borders: khongVien,
                children: [
                  doan(chu('ĐẢNG ỦY XÃ HƯỚNG LẬP', { dam: true, co: 24 }), {
                    can: GIUA,
                    sau: 0,
                  }),
                  doan(chu('*'), { can: GIUA, sau: 0 }),
                ],
              }),
              new TableCell({
                width: { size: 6122, type: WidthType.DXA },
                borders: khongVien,
                children: [
                  doan(chu('ĐẢNG CỘNG SẢN VIỆT NAM', { dam: true, gach: true, co: 24 }), {
                    can: AlignmentType.RIGHT,
                    sau: 40,
                  }),
                  doan(
                    chu(
                      `Hướng Lập, ngày ${p2(homNay.getDate())} tháng ${p2(homNay.getMonth() + 1)} năm ${homNay.getFullYear()}`,
                      { nghieng: true, co: 24 }
                    ),
                    { can: AlignmentType.RIGHT, sau: 0 }
                  ),
                ],
              }),
            ],
          }),
        ],
      })
    );
  }

  children.push(
    doan(
      chu(
        dataset.tieuDe || getDefaultIndicatorTitle(dataset.nam, variant),
        { dam: true, co: 28 }
      ),
      { can: GIUA, truoc: mode === 'report' ? 240 : 60, sau: 120 }
    )
  );

  if (mode === 'report') {
    children.push(
      doan(
        chu(`(Số liệu tổng hợp đến ngày ${p2(homNay.getDate())}/${p2(homNay.getMonth() + 1)}/${homNay.getFullYear()})`, {
          nghieng: true,
          co: 24,
        }),
        { can: GIUA, sau: 180 }
      )
    );
  }

  children.push(table);

  const doc = new Document({
    creator: 'Đảng ủy xã Hướng Lập',
    title:
      variant === 'nq57'
        ? `Chỉ tiêu thực hiện Nghị quyết 57-NQ/TW năm ${dataset.nam}`
        : variant === 'dangvien'
          ? `Chỉ tiêu Kết nạp Đảng viên mới năm ${dataset.nam}`
          : `Chỉ tiêu phát triển Kinh tế - Xã hội năm ${dataset.nam}`,
    styles: { default: { document: { run: { font: F, size: 24 } } } },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906,
              height: 16838,
              orientation: PageOrientation.PORTRAIT,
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
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const baseSlug =
    variant === 'nq57'
      ? 'chi-tieu-nq57'
      : variant === 'dangvien'
        ? 'chi-tieu-ket-nap-dang-vien'
        : 'chi-tieu-kinh-te-xa-hoi';
  const filename =
    mode === 'template'
      ? `mau-${baseSlug}-${dataset.nam}.docx`
      : `${baseSlug}-${dataset.nam}_${ngayTep(isoHomNay())}.docx`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
