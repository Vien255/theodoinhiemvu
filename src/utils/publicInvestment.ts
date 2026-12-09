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
import type { PublicInvestmentDataset, PublicInvestmentProject } from '../types/mission';
import { boDau, isoHomNay, ngayTep, p2 } from './missionHelpers';

export const DEFAULT_PUBLIC_INVESTMENT_YEAR = 2027;

export function getDefaultPublicInvestmentTitle(
  nam = DEFAULT_PUBLIC_INVESTMENT_YEAR
): string {
  return `THEO DÕI THỰC HIỆN VÀ GIẢI NGÂN VỐN ĐẦU TƯ CÔNG NĂM ${nam}`;
}

export function createDefaultPublicInvestmentDataset(
  nam = DEFAULT_PUBLIC_INVESTMENT_YEAR
): PublicInvestmentDataset {
  return {
    nam,
    tieuDe: getDefaultPublicInvestmentTitle(nam),
    rows: [],
  };
}

export function normalizePublicInvestmentDataset(raw: unknown): PublicInvestmentDataset {
  if (!raw || typeof raw !== 'object') {
    return createDefaultPublicInvestmentDataset(DEFAULT_PUBLIC_INVESTMENT_YEAR);
  }
  const obj = raw as Partial<PublicInvestmentDataset>;
  const nam =
    typeof obj.nam === 'number' && obj.nam >= 2020 && obj.nam <= 2050
      ? Math.round(obj.nam)
      : DEFAULT_PUBLIC_INVESTMENT_YEAR;
  const tieuDe =
    typeof obj.tieuDe === 'string' && obj.tieuDe.trim()
      ? obj.tieuDe.trim()
      : getDefaultPublicInvestmentTitle(nam);
  const tepNguon = typeof obj.tepNguon === 'string' ? obj.tepNguon : undefined;
  const rawRows: unknown[] = Array.isArray(obj.rows) ? obj.rows : [];
  const rows: PublicInvestmentProject[] = rawRows
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r, idx) => ({
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `dtc-${idx + 1}`,
      stt: String(r.stt ?? idx + 1).trim(),
      tenDuAn: String(r.tenDuAn ?? '').trim(),
      nguonVonChuDauTu: String(r.nguonVonChuDauTu ?? '').trim(),
      keHoachVon: String(r.keHoachVon ?? '').trim(),
      daGiaiNgan: String(r.daGiaiNgan ?? '').trim(),
      tyLeGiaiNgan: String(r.tyLeGiaiNgan ?? '').trim(),
      tienDoThucHien: String(r.tienDoThucHien ?? '').trim(),
      ghiChu: String(r.ghiChu ?? '').trim(),
    }))
    .filter(
      (r) =>
        r.tenDuAn ||
        r.nguonVonChuDauTu ||
        r.keHoachVon ||
        r.daGiaiNgan ||
        r.tyLeGiaiNgan ||
        r.tienDoThucHien ||
        r.ghiChu
    );

  return {
    nam,
    tieuDe,
    capNhatLuc: typeof obj.capNhatLuc === 'string' ? obj.capNhatLuc : undefined,
    tepNguon,
    rows,
  };
}

function parseSingleNumeric(raw: string): number | null {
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

/**
 * Parses Vietnamese public investment capital strings into million VND (triệu đồng).
 * Supports "1,5 tỷ", "850 triệu", "1.200 tr", raw VND (>= 10,000,000), or plain million values ("1500").
 */
export function parseCapitalAmountToMillion(raw: string): number | null {
  const s = (raw || '').trim();
  if (!s) return null;
  const base = parseSingleNumeric(s);
  if (base === null) return null;
  const norm = boDau(s);

  if (/\bty\b|ty\s*dong/.test(norm)) {
    return base * 1000;
  }
  if (/\btrieu\b|\btr\b|trieu\s*dong/.test(norm)) {
    return base;
  }
  if (/\bnghin\b|\bngan\b/.test(norm) && !/\bty\b|\btrieu\b/.test(norm)) {
    return base / 1000;
  }
  if (base >= 10_000_000) {
    return base / 1_000_000;
  }
  return base;
}

export function formatMillionVnd(millions: number): string {
  if (!Number.isFinite(millions) || millions === 0) return '0 triệu đ';
  const rounded = Math.round(millions * 100) / 100;
  return `${rounded.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} triệu đ`;
}

export function computeDisbursementRate(planRaw: string, disbursedRaw: string): string {
  const plan = parseCapitalAmountToMillion(planRaw);
  const disbursed = parseCapitalAmountToMillion(disbursedRaw);
  if (plan === null || disbursed === null || plan <= 0) return '';
  const pct = (disbursed / plan) * 100;
  if (!Number.isFinite(pct) || pct < 0) return '';
  const rounded = Math.round(pct * 10) / 10;
  return `${String(rounded).replace('.', ',').replace(/,0$/, '')}%`;
}

export function parseDisbursementPercentage(tyLeRaw: string): number | null {
  return parseSingleNumeric(tyLeRaw);
}

export function isDisbursementMet100(tyLeRaw: string): boolean {
  const n = parseDisbursementPercentage(tyLeRaw);
  if (n !== null) return n >= 100;
  const norm = boDau(tyLeRaw || '');
  return norm.includes('dat') || norm.includes('hoan thanh');
}

export type ProjectStatusBucket = 'completed' | 'in-progress' | 'issue' | 'not-started';

export function classifyProjectStatus(row: PublicInvestmentProject): ProjectStatusBucket {
  const statusNorm = boDau(row.tienDoThucHien || '');
  const noteNorm = boDau(row.ghiChu || '');
  const combined = `${statusNorm} ${noteNorm}`;
  const pct = parseDisbursementPercentage(row.tyLeGiaiNgan);

  if (
    combined.includes('vuong') ||
    combined.includes('cham') ||
    combined.includes('tam dung') ||
    combined.includes('gpmb') ||
    combined.includes('kho khan')
  ) {
    return 'issue';
  }
  if (
    (pct !== null && pct >= 100) ||
    statusNorm.includes('hoan thanh') ||
    statusNorm.includes('nghiem thu') ||
    statusNorm.includes('quyet toan') ||
    statusNorm.includes('ban giao')
  ) {
    return 'completed';
  }
  const disbursed = parseCapitalAmountToMillion(row.daGiaiNgan);
  if (
    (disbursed !== null && disbursed > 0) ||
    (pct !== null && pct > 0) ||
    statusNorm.includes('dang') ||
    statusNorm.includes('thi cong') ||
    statusNorm.includes('trien khai')
  ) {
    return 'in-progress';
  }
  return 'not-started';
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

function normalizeProjectKey(name: string): string {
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

function isHeaderRow(cells: string[]): boolean {
  const joined = boDau(cells.join(' '));
  return (
    (joined.includes('stt') || joined.includes('tt')) &&
    (joined.includes('du an') || joined.includes('cong trinh') || joined.includes('ten')) &&
    (joined.includes('ke hoach') || joined.includes('giai ngan') || joined.includes('von'))
  );
}

interface InvestmentColumnMap {
  stt: number;
  tenDuAn: number;
  nguonVonChuDauTu: number;
  keHoachVon: number;
  daGiaiNgan: number;
  tyLeGiaiNgan: number;
  tienDoThucHien: number;
  ghiChu: number;
}

function detectColumnMap(headerRow: string[]): InvestmentColumnMap {
  const map: InvestmentColumnMap = {
    stt: 0,
    tenDuAn: 1,
    nguonVonChuDauTu: 2,
    keHoachVon: 3,
    daGiaiNgan: 4,
    tyLeGiaiNgan: 5,
    tienDoThucHien: 6,
    ghiChu: 7,
  };

  if (headerRow.length === 0) return map;

  let matchedAnySpecific = false;
  headerRow.forEach((cell, idx) => {
    const norm = boDau(cell);
    if (!norm) return;
    if (norm === 'stt' || norm === 'tt' || norm.startsWith('stt ')) {
      map.stt = idx;
      matchedAnySpecific = true;
    } else if (norm.includes('ghi chu')) {
      map.ghiChu = idx;
      matchedAnySpecific = true;
    } else if (norm.includes('ty le') || norm.includes('%')) {
      map.tyLeGiaiNgan = idx;
      matchedAnySpecific = true;
    } else if (norm.includes('tien do') || norm.includes('tinh trang') || norm.includes('trang thai')) {
      map.tienDoThucHien = idx;
      matchedAnySpecific = true;
    } else if (
      norm.includes('da giai ngan') ||
      norm.includes('gia tri giai ngan') ||
      (norm.includes('giai ngan') && !norm.includes('ty le')) ||
      norm.includes('thuc hien')
    ) {
      map.daGiaiNgan = idx;
      matchedAnySpecific = true;
    } else if (
      norm.includes('ke hoach') ||
      norm.includes('tong muc') ||
      norm.includes('von giao') ||
      norm.includes('du toan')
    ) {
      map.keHoachVon = idx;
      matchedAnySpecific = true;
    } else if (norm.includes('nguon von') || norm.includes('chu dau tu') || norm.includes('don vi')) {
      map.nguonVonChuDauTu = idx;
      matchedAnySpecific = true;
    } else if (
      norm.includes('du an') ||
      norm.includes('cong trinh') ||
      norm.includes('hang muc') ||
      norm.includes('noi dung')
    ) {
      map.tenDuAn = idx;
      matchedAnySpecific = true;
    }
  });

  // Compact 6-column layout fallback (STT, Dự án, Kế hoạch vốn, Đã giải ngân, Tỷ lệ, Ghi chú)
  if (headerRow.length <= 6 && matchedAnySpecific) {
    const hasNguonCol = headerRow.some((c) => {
      const n = boDau(c);
      return n.includes('nguon von') || n.includes('chu dau tu');
    });
    const hasTienDoCol = headerRow.some((c) => {
      const n = boDau(c);
      return n.includes('tien do') || n.includes('tinh trang');
    });
    if (!hasNguonCol) map.nguonVonChuDauTu = -1;
    if (!hasTienDoCol) map.tienDoThucHien = -1;
  }

  return map;
}

function buildRowsFromTableMatrix(
  tables: string[][][],
  paragraphTexts: string[],
  currentDataset: PublicInvestmentDataset,
  fileName: string
): {
  dataset: PublicInvestmentDataset;
  matchedRows: number;
  totalParsed: number;
  warnings: string[];
} {
  let bestTable: string[][] | null = null;
  let bestScore = -1;

  for (const tbl of tables) {
    if (tbl.length < 2) continue;
    const maxCols = Math.max(...tbl.map((r) => r.length));
    if (maxCols < 4) continue;
    let score = tbl.length;
    const flat = boDau(tbl.slice(0, 3).flat().join(' '));
    if (flat.includes('du an') || flat.includes('cong trinh')) score += 40;
    if (flat.includes('giai ngan')) score += 30;
    if (flat.includes('ke hoach') || flat.includes('von')) score += 20;
    if (flat.includes('stt')) score += 15;
    if (score > bestScore) {
      bestScore = score;
      bestTable = tbl;
    }
  }

  if (!bestTable) {
    throw new Error('Không tìm thấy bảng theo dõi đầu tư công hợp lệ trong tệp Word.');
  }

  let headerIdx = bestTable.findIndex((r) => isHeaderRow(r));
  if (headerIdx === -1) {
    headerIdx = bestTable.findIndex((r) => {
      const n = boDau(r.join(' '));
      return n.includes('du an') || n.includes('cong trinh') || n.includes('giai ngan');
    });
  }
  const headerRow = headerIdx >= 0 ? bestTable[headerIdx] : [];
  const colMap = detectColumnMap(headerRow);
  const dataRowsRaw = bestTable.slice(headerIdx >= 0 ? headerIdx + 1 : 0);

  const detectedYear =
    detectYearFromTexts([...headerRow, ...paragraphTexts]) || currentDataset.nam;

  const detectedTitleRaw = paragraphTexts.find((p) => {
    const norm = boDau(p);
    return norm.includes('dau tu cong') || norm.includes('giai ngan');
  });
  const tieuDe =
    detectedTitleRaw && detectedTitleRaw.length >= 12
      ? detectedTitleRaw.trim()
      : getDefaultPublicInvestmentTitle(detectedYear);

  const existingByName = new Map<string, PublicInvestmentProject>();
  for (const row of currentDataset.rows) {
    const key = normalizeProjectKey(row.tenDuAn);
    if (key) existingByName.set(key, row);
  }

  const parsedRows: PublicInvestmentProject[] = [];
  let matchedRows = 0;

  for (let i = 0; i < dataRowsRaw.length; i++) {
    const cells = dataRowsRaw[i];
    const readCol = (idx: number) => (idx >= 0 ? cleanCellText(cells[idx] || '') : '');
    const stt = readCol(colMap.stt);
    const tenDuAn = readCol(colMap.tenDuAn);
    const nguonVonChuDauTu = readCol(colMap.nguonVonChuDauTu);
    const keHoachVon = readCol(colMap.keHoachVon);
    const daGiaiNgan = readCol(colMap.daGiaiNgan);
    let tyLeGiaiNgan = readCol(colMap.tyLeGiaiNgan);
    const tienDoThucHien = readCol(colMap.tienDoThucHien);
    const ghiChu = readCol(colMap.ghiChu);

    if (
      !tenDuAn &&
      !nguonVonChuDauTu &&
      !keHoachVon &&
      !daGiaiNgan &&
      !tyLeGiaiNgan &&
      !tienDoThucHien &&
      !ghiChu
    ) {
      continue;
    }
    if (isHeaderRow(cells)) continue;
    const nameNorm = boDau(tenDuAn);
    if (nameNorm === 'tong cong' || nameNorm.startsWith('tong cong ') || nameNorm === 'cong') {
      continue;
    }

    if (!tyLeGiaiNgan && keHoachVon && daGiaiNgan) {
      tyLeGiaiNgan = computeDisbursementRate(keHoachVon, daGiaiNgan);
    }

    const normKey = normalizeProjectKey(tenDuAn);
    const matched = existingByName.get(normKey);
    if (matched) matchedRows++;

    parsedRows.push({
      id: matched?.id || `dtc-word-${Date.now()}-${i + 1}`,
      stt: stt || String(parsedRows.length + 1),
      tenDuAn: tenDuAn || matched?.tenDuAn || `Dự án ${parsedRows.length + 1}`,
      nguonVonChuDauTu,
      keHoachVon,
      daGiaiNgan,
      tyLeGiaiNgan,
      tienDoThucHien,
      ghiChu,
    });
  }

  if (parsedRows.length === 0) {
    throw new Error('Bảng trong tệp Word không có dòng dữ liệu dự án nào.');
  }

  const warnings: string[] = [];
  if (parsedRows.length < 4 && currentDataset.rows.length >= 8) {
    const nextRows = currentDataset.rows.map((r) => ({ ...r }));
    let mergedCount = 0;
    for (const p of parsedRows) {
      const pKey = normalizeProjectKey(p.tenDuAn);
      const targetIdx = nextRows.findIndex(
        (r) =>
          normalizeProjectKey(r.tenDuAn) === pKey ||
          (p.stt &&
            r.stt === p.stt &&
            pKey &&
            normalizeProjectKey(r.tenDuAn).includes(pKey.slice(0, 14)))
      );
      if (targetIdx >= 0) {
        nextRows[targetIdx] = {
          ...nextRows[targetIdx],
          nguonVonChuDauTu: p.nguonVonChuDauTu || nextRows[targetIdx].nguonVonChuDauTu,
          keHoachVon: p.keHoachVon || nextRows[targetIdx].keHoachVon,
          daGiaiNgan: p.daGiaiNgan || nextRows[targetIdx].daGiaiNgan,
          tyLeGiaiNgan: p.tyLeGiaiNgan || nextRows[targetIdx].tyLeGiaiNgan,
          tienDoThucHien: p.tienDoThucHien || nextRows[targetIdx].tienDoThucHien,
          ghiChu: p.ghiChu || nextRows[targetIdx].ghiChu,
        };
        mergedCount++;
      } else {
        nextRows.push(p);
      }
    }
    warnings.push(
      `Tệp chỉ chứa ${parsedRows.length} dự án nên hệ thống đã ghép cập nhật trực tiếp vào bảng hiện tại.`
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
      totalParsed: parsedRows.length,
      warnings,
    };
  }

  return {
    dataset: {
      nam: detectedYear,
      tieuDe,
      capNhatLuc: new Date().toISOString(),
      tepNguon: fileName,
      rows: parsedRows,
    },
    matchedRows,
    totalParsed: parsedRows.length,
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

export async function parseWordPublicInvestmentFile(
  file: File,
  currentDataset: PublicInvestmentDataset
): Promise<{
  dataset: PublicInvestmentDataset;
  matchedRows: number;
  totalParsed: number;
  warnings: string[];
}> {
  const name = file.name || 'mau-theo-doi-dau-tu-cong.docx';
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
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
    return buildRowsFromTableMatrix(tables, paragraphTexts, currentDataset, name);
  }

  const headText = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.slice(0, 2048)
  );
  if (ext === 'html' || ext === 'htm' || /<html|<table|<body/i.test(headText)) {
    const fullHtml = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const { tables, paragraphTexts } = parseHtmlDocToTables(fullHtml);
    return buildRowsFromTableMatrix(tables, paragraphTexts, currentDataset, name);
  }

  throw new Error(
    'Vui lòng chọn tệp Word định dạng .docx (hoặc tải tệp mẫu .docx từ hệ thống để nhập liệu).'
  );
}

export async function exportPublicInvestmentWord(
  dataset: PublicInvestmentDataset,
  mode: 'template' | 'report'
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
      size: o.co || 24,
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
      margins: { top: 60, bottom: 60, left: 80, right: 80 },
      verticalAlign: VerticalAlign.CENTER,
      shading: kieu.dau
        ? { fill: 'F2F2F2', type: ShadingType.CLEAR, color: 'auto' }
        : undefined,
      children: String(t ?? '')
        .split('\n')
        .map((d) =>
          doan(chu(d, { co: 22, dam: kieu.dau || kieu.dam }), {
            can: kieu.giua || kieu.dau ? GIUA : AlignmentType.LEFT,
            sau: 0,
            dong: 240,
          })
        ),
    });

  // Landscape A4 usable width: 16838 - 1134 - 850 = 14854 dxa
  const rongCot = [650, 3554, 2150, 1750, 1750, 1200, 1950, 1850];
  const headers = [
    'STT',
    'Tên dự án / Công trình',
    'Nguồn vốn / Chủ đầu tư',
    `Kế hoạch vốn năm ${dataset.nam}`,
    'Đã giải ngân',
    'Tỷ lệ giải ngân',
    'Tiến độ thực hiện',
    'Ghi chú',
  ];

  const exportRows: PublicInvestmentProject[] =
    dataset.rows.length > 0
      ? dataset.rows
      : mode === 'template'
        ? [1, 2, 3, 4, 5].map((n) => ({
            id: `blank-${n}`,
            stt: String(n),
            tenDuAn: '',
            nguonVonChuDauTu: '',
            keHoachVon: '',
            daGiaiNgan: '',
            tyLeGiaiNgan: '',
            tienDoThucHien: '',
            ghiChu: '',
          }))
        : [];

  let totalPlan = 0;
  let totalDisbursed = 0;
  let hasNumericCapital = false;
  for (const r of exportRows) {
    const p = parseCapitalAmountToMillion(r.keHoachVon);
    const d = parseCapitalAmountToMillion(r.daGiaiNgan);
    if (p !== null) {
      totalPlan += p;
      hasNumericCapital = true;
    }
    if (d !== null) {
      totalDisbursed += d;
      hasNumericCapital = true;
    }
  }
  const totalRate =
    totalPlan > 0
      ? `${String(Math.round((totalDisbursed / totalPlan) * 1000) / 10)
          .replace('.', ',')
          .replace(/,0$/, '')}%`
      : '';

  const tableRows: TableRow[] = [
    new TableRow({
      tableHeader: true,
      children: headers.map((h, i) => cell(h, rongCot[i], { dau: true })),
    }),
    ...exportRows.map(
      (r) =>
        new TableRow({
          children: [
            cell(r.stt, rongCot[0], { giua: true }),
            cell(r.tenDuAn, rongCot[1]),
            cell(r.nguonVonChuDauTu, rongCot[2]),
            cell(r.keHoachVon, rongCot[3], { giua: true }),
            cell(r.daGiaiNgan, rongCot[4], { giua: true }),
            cell(r.tyLeGiaiNgan, rongCot[5], { giua: true }),
            cell(r.tienDoThucHien, rongCot[6]),
            cell(r.ghiChu, rongCot[7]),
          ],
        })
    ),
  ];

  if (mode === 'report' && exportRows.length > 0 && hasNumericCapital) {
    tableRows.push(
      new TableRow({
        children: [
          cell('', rongCot[0], { giua: true, dam: true }),
          cell('Tổng cộng', rongCot[1], { dam: true }),
          cell('', rongCot[2], { dam: true }),
          cell(formatMillionVnd(totalPlan), rongCot[3], { giua: true, dam: true }),
          cell(formatMillionVnd(totalDisbursed), rongCot[4], { giua: true, dam: true }),
          cell(totalRate, rongCot[5], { giua: true, dam: true }),
          cell('', rongCot[6], { dam: true }),
          cell('', rongCot[7], { dam: true }),
        ],
      })
    );
  }

  const table = new Table({
    width: { size: rongCot.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: rongCot,
    layout: TableLayoutType.FIXED,
    rows: tableRows,
  });

  const children: Array<Paragraph | Table> = [];

  if (mode === 'report') {
    children.push(
      new Table({
        width: { size: 14854, type: WidthType.DXA },
        columnWidths: [5400, 9454],
        layout: TableLayoutType.FIXED,
        borders: { ...khongVien, insideHorizontal: KHONG, insideVertical: KHONG },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 5400, type: WidthType.DXA },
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
                width: { size: 9454, type: WidthType.DXA },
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
        dataset.tieuDe || getDefaultPublicInvestmentTitle(dataset.nam),
        { dam: true, co: 28 }
      ),
      { can: GIUA, truoc: mode === 'report' ? 220 : 60, sau: 120 }
    )
  );

  if (mode === 'report') {
    children.push(
      doan(
        chu(
          `(Số liệu tổng hợp đến ngày ${p2(homNay.getDate())}/${p2(homNay.getMonth() + 1)}/${homNay.getFullYear()})`,
          { nghieng: true, co: 24 }
        ),
        { can: GIUA, sau: 180 }
      )
    );
  }

  children.push(table);

  const doc = new Document({
    creator: 'Đảng ủy xã Hướng Lập',
    title: `Theo dõi đầu tư công năm ${dataset.nam}`,
    styles: { default: { document: { run: { font: F, size: 24 } } } },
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
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const filename =
    mode === 'template'
      ? `mau-theo-doi-dau-tu-cong-${dataset.nam}.docx`
      : `theo-doi-dau-tu-cong-${dataset.nam}_${ngayTep(isoHomNay())}.docx`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
