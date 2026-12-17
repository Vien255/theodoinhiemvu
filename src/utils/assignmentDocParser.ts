import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { getFirebaseIdToken } from '../services/firebaseAuth';
import { boDau, hopLeISO, ngayVN, p2 } from './missionHelpers';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedSpreadsheetSheet {
  name: string;
  rows: string[][];
}

export interface ExtractedAssignmentDocInfo {
  docSymbol: string;
  docDate: string;
  docDateRaw: string;
  formattedVanBan: string;
  extractedDeadline: string;
  docTitle: string;
  summary: string;
  keyResults: string;
  extractedText: string;
  hasTextLayer: boolean;
  source: 'local-text' | 'ai' | 'filename' | 'none';
}

export interface AssignmentDocAiAnalysis {
  docSymbol: string;
  docDate: string;
  docDateRaw: string;
  formattedVanBan: string;
  extractedDeadline: string;
  extractedDeadlineRaw: string;
  docTitle: string;
  summary: string;
  keyResults: string;
  extractedContent: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface DecomposedTaskCandidate {
  donVi: string;
  phoiHop: string;
  dauMoi: string;
  noiDung: string;
  linhVuc: string;
  han: string;
  hanRaw: string;
  sourceQuote: string;
}

export interface DecomposedAssignmentDocResult {
  docSymbol: string;
  docDate: string;
  docDateRaw: string;
  formattedVanBan: string;
  docTitle: string;
  nguonSuggested: string;
  fullText: string;
  tasks: DecomposedTaskCandidate[];
  analyzedAt: string;
  usedLocalFallback?: boolean;
}

export const MAX_DECOMPOSE_FILE_BYTES = 15 * 1024 * 1024;

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const AI_SUPPORTED_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'text/html',
  DOCX_MIME,
  XLSX_MIME,
]);

export function formatVanBanSymbolAndDate(docSymbol: string, docDate?: string): string {
  const sym = docSymbol.trim();
  if (!sym) return '';
  if (docDate && hopLeISO(docDate)) {
    return `${sym} ${ngayVN(docDate)}`;
  }
  return sym;
}

function cleanDocSymbolCandidate(raw: string): string {
  let cleaned = raw
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
    .replace(/\s*([-/–—])\s*/g, '$1')
    .replace(/[–—]/g, '-')
    .replace(/[,.;:)\]]+$/g, '')
    .trim();

  cleaned = cleaned.replace(/\s+/g, '');
  if (!cleaned || cleaned.length < 3 || cleaned.length > 50) return '';
  if (/^\d{1,2}[-/]\d{1,2}[-/](?:19|20)\d{2}$/.test(cleaned)) return '';
  if (!/[A-ZĐÂĂÊÔƠƯa-zđâăêôơư]/.test(cleaned)) return '';
  if (!/\d/.test(cleaned)) return '';
  return cleaned;
}

function normalizeTextForRegex(text: string): string {
  return text
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]{2,}/g, ' ');
}

function extractDocSymbolFromText(text: string): string {
  const normalized = normalizeTextForRegex(text);
  const head = normalized.slice(0, 4500);
  const searchPool = [head, normalized];

  for (const chunk of searchPool) {
    const labelRegex =
      /(?:^|[\n\r\s(])(?:S[ốôổo]|So)\s*[:.]?\s*\n?\s*([0-9]{1,5}(?:\s*\/\s*20\d{2})?\s*[-/–—]\s*[A-ZĐÂĂÊÔƠƯa-zđâăêôơư0-9./\-–—]{2,45})/gmu;
    let m: RegExpExecArray | null;
    while ((m = labelRegex.exec(chunk)) !== null) {
      const candidate = cleanDocSymbolCandidate(m[1]);
      if (candidate) return candidate;
    }

    const docTypeRegex =
      /(?:^|[\n\r\s(])(\d{1,5}(?:\/20\d{2})?\s*[-/]\s*(?:CV|QĐ|KH|TB|BC|CTr|CT|NQ|KL|HD|GM|TTr|ĐA|QC|PA|VB|TT|NĐ|QD|BCHD|ĐU|UBND|HĐND|MTTQ|UBKT|HPN|CCB|HND|ĐTN)\s*(?:[-/]\s*[A-ZĐÂĂÊÔƠƯa-z0-9.]{1,20})+)(?=$|[\s,.;:)\n])/gmu;
    while ((m = docTypeRegex.exec(chunk)) !== null) {
      const candidate = cleanDocSymbolCandidate(m[1]);
      if (candidate) return candidate;
    }
  }

  return '';
}

function extractIssuedDateFromText(text: string): { docDate: string; docDateRaw: string } {
  const normalized = normalizeTextForRegex(text);
  const head = normalized.slice(0, 4500);
  const tail = normalized.length > 4500 ? normalized.slice(-3000) : '';
  const pools = tail ? [head, tail] : [head];

  for (const pool of pools) {
    const placeDateRe =
      /(?:^|[\n,])\s*[A-ZĐÂĂÊÔƠƯa-zđâăêôơư\s]{2,40},?\s*ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/imu;
    const mPlace = placeDateRe.exec(pool);
    if (mPlace) {
      const iso = `${mPlace[3]}-${p2(mPlace[2])}-${p2(mPlace[1])}`;
      if (hopLeISO(iso)) {
        return {
          docDate: iso,
          docDateRaw: `ngày ${mPlace[1]} tháng ${mPlace[2]} năm ${mPlace[3]}`,
        };
      }
    }
  }

  for (const pool of pools) {
    const lines = pool.split('\n');
    for (const line of lines) {
      if (/^\s*Căn cứ\b/i.test(line)) continue;
      const longDateRe = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/iu;
      const mLong = longDateRe.exec(line);
      if (mLong) {
        const iso = `${mLong[3]}-${p2(mLong[2])}-${p2(mLong[1])}`;
        if (hopLeISO(iso)) {
          return { docDate: iso, docDateRaw: mLong[0].trim() };
        }
      }
    }

    const shortHeaderRe =
      /(?:^|[\n,])\s*[A-ZĐÂĂÊÔƠƯa-zđâăêôơư\s]{0,40},?\s*ngày\s+(\d{1,2})[./-](\d{1,2})[./-](20\d{2})/imu;
    const mShort = shortHeaderRe.exec(pool);
    if (mShort) {
      const iso = `${mShort[3]}-${p2(mShort[2])}-${p2(mShort[1])}`;
      if (hopLeISO(iso)) {
        return {
          docDate: iso,
          docDateRaw: `ngày ${mShort[1]}/${mShort[2]}/${mShort[3]}`,
        };
      }
    }
  }

  return { docDate: '', docDateRaw: '' };
}

function extractDeadlineFromText(text: string): string {
  const normalized = normalizeTextForRegex(text);
  const cueRegex =
    /(?:hoàn thành|báo cáo|gửi về|thực hiện|nộp về|trình)[^.\n]{0,60}?(?:trước|chậm nhất(?:\s+là)?|đến hết|hạn)\s+ngày\s+(\d{1,2})(?:\s+tháng\s+(\d{1,2})\s+năm\s+|[./-])(20\d{2})/imu;
  const m = cueRegex.exec(normalized);
  if (m) {
    const fullMatch = m[0];
    const longInner = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(20\d{2})/i.exec(fullMatch);
    if (longInner) {
      const iso = `${longInner[3]}-${p2(longInner[2])}-${p2(longInner[1])}`;
      if (hopLeISO(iso)) return iso;
    }
    const shortInner = /ngày\s+(\d{1,2})[./-](\d{1,2})[./-](20\d{2})/i.exec(fullMatch);
    if (shortInner) {
      const iso = `${shortInner[3]}-${p2(shortInner[2])}-${p2(shortInner[1])}`;
      if (hopLeISO(iso)) return iso;
    }
  }
  return '';
}

function extractSubjectFromText(text: string): string {
  const head = normalizeTextForRegex(text).slice(0, 3500);
  const lines = head
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(?:V\/v|Về việc)\b/i.test(line)) {
      const combined = [line];
      if (
        lines[i + 1] &&
        lines[i + 1].length < 110 &&
        !/^(?:Kính gửi|Căn cứ|Số\b)/i.test(lines[i + 1])
      ) {
        combined.push(lines[i + 1]);
      }
      return combined.join(' ').slice(0, 260);
    }
    if (
      /^(?:KẾ HOẠCH|CÔNG VĂN|THÔNG BÁO|QUYẾT ĐỊNH|CHƯƠNG TRÌNH|CHỈ THỊ|NGHỊ QUYẾT|KẾT LUẬN|BÁO CÁO|GIẤY MỜI|TỜ TRÌNH)\b/.test(
        line
      )
    ) {
      const next = lines[i + 1];
      if (next && !/^(?:Kính gửi|Căn cứ|Số\b|-----)/i.test(next) && next.length < 160) {
        return `${line} ${next}`.slice(0, 260);
      }
      return line.slice(0, 260);
    }
  }

  return '';
}

const NOISE_LINE_RE =
  /^(?:CỘNG HÒA XÃ HỘI|Độc lập\s*-\s*Tự do|ĐẢNG CỘNG SẢN VIỆT NAM|Nơi nhận:|Lưu:|Kính gửi:|TM\.|KT\.|CHỦ TỊCH|BÍ THƯ|PHÓ BÍ THƯ|\[Trang\s+\d+\/\d+\]|Số\s*[:.]|Hướng Lập,\s*ngày|Thực hiện\s+(?:Công văn|Kế hoạch|Thông báo|Quyết định|Kết luận|Chương trình|Chỉ thị)\s+số|Căn cứ\s+(?:Luật|Nghị định|Thông tư|Quyết định|Kế hoạch|Công văn|Điều lệ)|Trên đây là\s+(?:báo cáo|kết quả)|-\s*Như trên\b|-\s*Lưu\b)/iu;

const METRIC_CUE_RE =
  /(?:\d+(?:[.,]\d+)?\s*(?:%|hộ|người|đồng chí|cán bộ|đảng viên|học sinh|lao động|gia đình|công trình|cuộc|lượt|hội nghị|lớp|tuyến|mô hình|sản phẩm|văn bản|nhiệm vụ|hồ sơ|giấy|ha|m2|km|m|kg|tấn|con|cây|đồng|nghìn|triệu|tỷ|tỉ|điểm|xã|thôn|bản|đơn vị|trường)|\b(?:tổng số|đạt|tỷ lệ|tỉ lệ|hoàn thành|thực hiện được|đã giải quyết|kinh phí|ngân sách|tổng thu|tổng chi|vượt|tăng|giảm)\b.*\d)/iu;

const RESULT_SECTION_RE =
  /^(?:I+\.|[1-9]\.|[a-z]\)|-\s|\*\s|•\s|Điều\s+\d+|Kết quả|Tình hình thực hiện|Đánh giá chung|Tổng hợp|Số liệu|Nội dung thực hiện)/iu;

const RESULT_SECTION_HEADING_RE =
  /(?:kết quả thực hiện|kết quả đạt được|tình hình thực hiện|nội dung đã thực hiện|đánh giá kết quả|số liệu tổng hợp)/iu;

export function extractKeyResultsAndMetricsFromText(text: string): string {
  const normalized = normalizeTextForRegex(text);
  if (!normalized || normalized.length < 15) return '';

  const rawLines = normalized
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 12 && l.length <= 480);

  const scored: Array<{ line: string; score: number; idx: number }> = [];
  const seen = new Set<string>();
  let inResultSection = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (RESULT_SECTION_HEADING_RE.test(line)) {
      inResultSection = true;
    }
    if (/^(?:Nơi nhận:|TM\.|KT\.|KIẾN NGHỊ VÀ ĐỀ XUẤT$)/i.test(line)) {
      inResultSection = false;
    }
    if (NOISE_LINE_RE.test(line)) continue;
    // Skip pure date header lines
    if (/^ngày\s+\d{1,2}\s+tháng\s+\d{1,2}\s+năm\s+\d{4}$/i.test(line)) continue;

    const dedupeKey = line.toLowerCase().replace(/[^a-z0-9à-ỹ]/g, '').slice(0, 80);
    if (!dedupeKey || seen.has(dedupeKey)) continue;

    let score = 0;
    if (inResultSection) score += 2;
    if (METRIC_CUE_RE.test(line)) score += 5;
    if (/\d+(?:[.,]\d+)?\s*%/.test(line)) score += 3;
    if (/\d+\s*\/\s*\d+/.test(line)) score += 2;
    if (line.includes(' | ') && /\d/.test(line)) score += 3;
    if (/\b(?:triệu|tỷ|tỉ|đồng|ha|km|hộ|người|đảng viên|công trình|hồ sơ|cuộc|lượt)\b/i.test(line)) {
      score += 2;
    }
    if (RESULT_SECTION_RE.test(line)) score += 2;
    if (
      /\b(?:hoàn thành|triển khai|ban hành|tổ chức|đã thực hiện|nghiệm thu|bàn giao|hỗ trợ|kiểm tra|giám sát|xây dựng|duy trì|đạt được|thành lập|phê duyệt|giải ngân)\b/i.test(
        line
      )
    ) {
      score += 2;
    }
    // Slight preference against early header metadata lines (top 5 lines) unless rich with metrics
    if (i < 5 && score < 5) score -= 3;

    if (score >= 4) {
      seen.add(dedupeKey);
      scored.push({ line, score, idx: i });
    }
  }

  // Fallback: if no strong metric lines, take meaningful body lines (skipping formal headers)
  if (scored.length === 0) {
    const fallbackLines: string[] = [];
    for (let i = 0; i < rawLines.length && fallbackLines.length < 5; i++) {
      const line = rawLines[i];
      if (NOISE_LINE_RE.test(line)) continue;
      if (i < 4 && line.length < 60 && !/\d/.test(line)) continue;
      if (line.length >= 25 && /[a-zà-ỹ]/i.test(line)) {
        fallbackLines.push(line.startsWith('-') ? line : `- ${line}`);
      }
    }
    return fallbackLines.join('\n').slice(0, 1200);
  }

  // Pick top 8 scored lines and preserve original document order
  const top = [...scored]
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, 8)
    .sort((a, b) => a.idx - b.idx)
    .map((item) =>
      item.line.startsWith('-') || item.line.startsWith('•') ? item.line : `- ${item.line}`
    );

  return top.join('\n').slice(0, 1600);
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function buildEvidenceResultText(options: {
  fileName: string;
  docSymbol?: string;
  docDate?: string;
  docTitle?: string;
  keyResults?: string;
  summary?: string;
  kind?: 'evidence' | 'task';
}): string {
  const { fileName, docSymbol, docDate, docTitle, keyResults, summary, kind = 'evidence' } = options;
  const headerParts: string[] = [];
  if (docSymbol) headerParts.push(`Số ${docSymbol}`);
  if (docDate && hopLeISO(docDate)) headerParts.push(`ngày ${ngayVN(docDate)}`);
  const headerMeta = headerParts.length > 0 ? headerParts.join(' ') : '';
  const tagPrefix = kind === 'task' ? 'Tóm tắt từ tệp nhiệm vụ' : 'Minh chứng';

  const cleanKeyResults = (keyResults || '').trim();
  const cleanSummary = (summary || '').trim();
  const cleanTitle = (docTitle || '').trim();

  const bodyParts: string[] = [];
  if (cleanSummary && (!cleanKeyResults || !cleanKeyResults.includes(cleanSummary.slice(0, 40)))) {
    bodyParts.push(cleanSummary);
  }
  if (cleanKeyResults) {
    bodyParts.push(cleanKeyResults);
  }
  if (bodyParts.length === 0 && cleanTitle) {
    bodyParts.push(cleanTitle);
  }

  const headerLabel = headerMeta ? `${headerMeta} · ${fileName}` : fileName;
  const body = bodyParts.join('\n').trim();
  if (!body) {
    return `[${tagPrefix}: ${headerLabel}]`;
  }
  return `[${tagPrefix}: ${headerLabel}]\n${body}`;
}

export function extractMetadataFromVietnameseText(
  text: string,
  fileName = ''
): ExtractedAssignmentDocInfo {
  const cleanText = text
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const docSymbol = extractDocSymbolFromText(cleanText);
  const { docDate, docDateRaw } = extractIssuedDateFromText(cleanText);
  const extractedDeadline = extractDeadlineFromText(cleanText);
  const docTitle = extractSubjectFromText(cleanText);
  const keyResults = extractKeyResultsAndMetricsFromText(cleanText);

  let resolvedSymbol = docSymbol;
  let source: ExtractedAssignmentDocInfo['source'] = cleanText.length >= 20 ? 'local-text' : 'none';

  if (!resolvedSymbol && fileName) {
    const baseName = fileName.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
    const fnSymbol = extractDocSymbolFromText(baseName);
    if (fnSymbol) {
      resolvedSymbol = fnSymbol;
      source = 'filename';
    }
  }

  const resolvedFormatted = formatVanBanSymbolAndDate(resolvedSymbol, docDate);

  return {
    docSymbol: resolvedSymbol,
    docDate,
    docDateRaw,
    formattedVanBan: resolvedFormatted,
    extractedDeadline,
    docTitle,
    summary: docTitle,
    keyResults,
    extractedText: cleanText,
    hasTextLayer: cleanText.length >= 20,
    source: resolvedSymbol ? source : cleanText.length >= 20 ? 'local-text' : 'none',
  };
}

function computeBytesFingerprint(bytes: Uint8Array): string {
  const len = bytes.length;
  let h = 2166136261 ^ len;
  const step = Math.max(1, Math.floor(len / 64));
  for (let i = 0; i < len; i += step) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  if (len > 0) {
    h ^= bytes[len - 1];
    h = Math.imul(h, 16777619);
  }
  return `${len}:${(h >>> 0).toString(36)}`;
}

function hasBrokenLegacyVietnameseEncoding(text: string): boolean {
  const legacyGlyphs = (text.match(/[§¸¹»¼½¾ÆÇÈËÌÍÎÏÐÑÒÓÕÖ×ØÙÛÜÞßæçëîïðñòö÷øûüþ]/g) || []).length;
  if (legacyGlyphs >= 6) return true;
  if (text.length > 200 && legacyGlyphs / text.length > 0.015) return true;
  return false;
}

function isReadableExtractedText(text: string, expectedPages = 1): boolean {
  const clean = text.trim();
  if (clean.length < 140) return false;
  const replacementCount = (clean.match(/\uFFFD/g) || []).length;
  if (replacementCount > clean.length * 0.04) return false;
  if (hasBrokenLegacyVietnameseEncoding(clean)) return false;
  const words = clean.match(/[A-Za-zÀ-ỹà-ỹ]{2,}/g);
  if (!words || words.length < 22) return false;
  // For multi-page PDFs, reject sparse text layers (e.g. only stamp/watermark/cover text on a scanned PDF)
  if (expectedPages >= 2) {
    const minTotalChars = Math.min(expectedPages * 160, 650);
    if (clean.length < minTotalChars) return false;
  }
  return true;
}

const MAX_CLIENT_CACHE_ENTRIES = 60;
const localExtractCache = new Map<string, Promise<ExtractedAssignmentDocInfo>>();
const aiAnalyzeCache = new Map<string, Promise<AssignmentDocAiAnalysis | null>>();
const aiDecomposeCache = new Map<string, Promise<DecomposedAssignmentDocResult>>();

function setBoundedCache<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.size >= MAX_CLIENT_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

async function extractPdfPageText(
  doc: pdfjsLib.PDFDocumentProxy,
  pageNum: number
): Promise<string> {
  const page = await doc.getPage(pageNum);
  const textContent = await page.getTextContent();
  type TextItemLike = { str: string; transform?: number[]; width?: number; hasEOL?: boolean };
  const items = (textContent.items as unknown[]).filter(
    (it): it is TextItemLike =>
      Boolean(
        it &&
          typeof it === 'object' &&
          'str' in it &&
          typeof (it as TextItemLike).str === 'string'
      )
  );

  const lines: Array<{ y: number; parts: Array<{ x: number; w: number; text: string }> }> = [];
  for (const item of items) {
    const text = item.str;
    if (!text.trim()) continue;
    const x = Array.isArray(item.transform) ? Number(item.transform[4] || 0) : 0;
    const y = Array.isArray(item.transform) ? Number(item.transform[5] || 0) : 0;
    const w = typeof item.width === 'number' && item.width > 0 ? item.width : text.length * 4.2;

    let line = lines.find((l) => Math.abs(l.y - y) <= 3.5);
    if (!line) {
      line = { y, parts: [] };
      lines.push(line);
    }
    line.parts.push({ x, w, text });
  }

  lines.sort((a, b) => b.y - a.y);

  const renderedLines: string[] = [];
  for (const line of lines) {
    line.parts.sort((a, b) => a.x - b.x);
    let segment = '';
    let prevEndX: number | null = null;
    for (const part of line.parts) {
      if (prevEndX !== null) {
        const gap = part.x - prevEndX;
        if (gap > 28 && segment.trim()) {
          segment += ` | ${part.text.trim()}`;
        } else {
          segment +=
            segment && !segment.endsWith(' ') && !part.text.startsWith(' ')
              ? ` ${part.text}`
              : part.text;
        }
      } else {
        segment = part.text;
      }
      prevEndX = Math.max(prevEndX ?? 0, part.x + part.w);
    }
    if (segment.trim()) renderedLines.push(segment.trim());
  }

  if (renderedLines.length === 0) return '';
  return doc.numPages > 1
    ? `[Trang ${pageNum}/${doc.numPages}]\n${renderedLines.join('\n')}`
    : renderedLines.join('\n');
}

async function extractPdfTextWithStats(
  bytes: Uint8Array,
  maxPages = 24
): Promise<{ text: string; numPages: number; nonEmptyPages: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
  try {
    const doc = await loadingTask.promise;
    const pageLimit = Math.min(doc.numPages, maxPages);
    const pageTexts: string[] = new Array(pageLimit).fill('');
    const concurrency = 5;

    for (let start = 1; start <= pageLimit; start += concurrency) {
      const batchNums: number[] = [];
      for (let p = start; p < start + concurrency && p <= pageLimit; p++) {
        batchNums.push(p);
      }
      const results = await Promise.all(
        batchNums.map((p) => extractPdfPageText(doc, p).catch(() => ''))
      );
      batchNums.forEach((p, idx) => {
        pageTexts[p - 1] = results[idx];
      });
    }

    const nonEmptyPages = pageTexts.filter((p) => p.replace(/^\[Trang\s+\d+\/\d+\]\s*/i, '').trim().length >= 30).length;
    return {
      text: pageTexts.filter(Boolean).join('\n\n'),
      numPages: doc.numPages,
      nonEmptyPages,
    };
  } finally {
    void loadingTask.destroy();
  }
}

async function extractPdfTextFromBytes(bytes: Uint8Array, maxPages = 20): Promise<string> {
  const { text } = await extractPdfTextWithStats(bytes, maxPages);
  return text;
}

export async function extractReadablePdfTextIfAny(
  bytes: Uint8Array,
  maxPages = 24
): Promise<string> {
  try {
    const { text, numPages, nonEmptyPages } = await extractPdfTextWithStats(bytes, maxPages);
    const checkedPages = Math.min(numPages, maxPages);
    if (checkedPages >= 2 && nonEmptyPages < Math.ceil(checkedPages * 0.5)) {
      return '';
    }
    return isReadableExtractedText(text, checkedPages) ? text.trim() : '';
  } catch {
    return '';
  }
}

async function extractDocxTextFromBytes(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const xmlPaths = [
    'word/header1.xml',
    'word/header2.xml',
    'word/header3.xml',
    'word/document.xml',
    'word/footer1.xml',
  ];

  const readParagraphText = (pEl: Element): string => {
    const runs = Array.from(pEl.getElementsByTagName('w:t'));
    return runs
      .map((t) => t.textContent || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const segments: string[] = [];
  for (const xmlPath of xmlPaths) {
    const entry = zip.file(xmlPath);
    if (!entry) continue;
    const xmlStr = await entry.async('string');
    const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
    const body =
      doc.getElementsByTagName('w:body')[0] ||
      doc.getElementsByTagName('w:hdr')[0] ||
      doc.getElementsByTagName('w:ftr')[0] ||
      doc.documentElement;

    for (const child of Array.from(body.children)) {
      const tag = child.localName || child.tagName;
      if (tag === 'p' || tag === 'w:p') {
        const text = readParagraphText(child);
        if (text) segments.push(text);
      } else if (tag === 'tbl' || tag === 'w:tbl') {
        const trs = Array.from(child.children).filter(
          (el) => (el.localName || el.tagName) === 'tr' || el.tagName === 'w:tr'
        );
        for (const tr of trs) {
          const tcs = Array.from(tr.children).filter(
            (el) => (el.localName || el.tagName) === 'tc' || el.tagName === 'w:tc'
          );
          const rowCells: string[] = [];
          for (const tc of tcs) {
            const ps = Array.from(tc.getElementsByTagName('w:p'));
            const cellLines = ps.map((p) => readParagraphText(p)).filter(Boolean);
            if (cellLines.length > 0) {
              rowCells.push(cellLines.join(' '));
            }
          }
          if (rowCells.length > 0) {
            // If it looks like a 2-column formal header, keep lines separate; otherwise join table columns cleanly
            if (rowCells.length === 2 && /ĐẢNG|ỦY BAN|Số|ngày\s+\d+/i.test(rowCells.join(' '))) {
              segments.push(...rowCells);
            } else {
              segments.push(rowCells.join(' · '));
            }
          }
        }
      }
    }
  }

  return segments.join('\n');
}

function excelColIndex(cellRef: string): number {
  const letters = /^([A-Z]+)/i.exec(cellRef)?.[1]?.toUpperCase() || '';
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export async function parseXlsxSheetsFromBytes(
  bytes: Uint8Array
): Promise<ParsedSpreadsheetSheet[]> {
  const zip = await JSZip.loadAsync(bytes);
  const sharedStrings: string[] = [];
  const ssEntry = zip.file('xl/sharedStrings.xml');
  if (ssEntry) {
    const ssXml = await ssEntry.async('string');
    const ssDoc = new DOMParser().parseFromString(ssXml, 'application/xml');
    const sis = Array.from(ssDoc.getElementsByTagName('si'));
    for (const si of sis) {
      const ts = Array.from(si.getElementsByTagName('t'));
      sharedStrings.push(ts.map((t) => t.textContent || '').join('').trim());
    }
  }

  // Read sheet display names from workbook.xml if available
  const sheetTitleByRel = new Map<number, string>();
  const wbEntry = zip.file('xl/workbook.xml');
  if (wbEntry) {
    const wbXml = await wbEntry.async('string');
    const wbDoc = new DOMParser().parseFromString(wbXml, 'application/xml');
    const sheetEls = Array.from(wbDoc.getElementsByTagName('sheet'));
    sheetEls.forEach((el, idx) => {
      const name = el.getAttribute('name');
      if (name) sheetTitleByRel.set(idx + 1, name);
    });
  }

  const sheetPaths = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const sheets: ParsedSpreadsheetSheet[] = [];
  for (let i = 0; i < sheetPaths.length && i < 6; i++) {
    const sheetPath = sheetPaths[i];
    const entry = zip.file(sheetPath);
    if (!entry) continue;
    const xml = await entry.async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const rowEls = Array.from(doc.getElementsByTagName('row')).slice(0, 300);
    const rows: string[][] = [];

    for (const rowEl of rowEls) {
      const cellEls = Array.from(rowEl.getElementsByTagName('c'));
      const rowValues: string[] = [];
      for (const c of cellEls) {
        const ref = c.getAttribute('r') || '';
        const t = c.getAttribute('t') || '';
        const colIdx = ref ? excelColIndex(ref) : rowValues.length;
        let val = '';
        if (t === 'inlineStr') {
          const ts = Array.from(c.getElementsByTagName('t'));
          val = ts.map((el) => el.textContent || '').join('');
        } else {
          const vEl = c.getElementsByTagName('v')[0];
          const raw = vEl?.textContent || '';
          if (t === 's') {
            const sIdx = Number(raw);
            val = Number.isInteger(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : raw;
          } else {
            val = raw;
          }
        }
        rowValues[colIdx] = val.replace(/\s+/g, ' ').trim();
      }
      const trimmedRow = rowValues.map((v) => v || '');
      if (trimmedRow.some(Boolean)) {
        rows.push(trimmedRow);
      }
    }

    if (rows.length > 0) {
      // Normalize column count per sheet
      const maxCols = Math.min(20, Math.max(...rows.map((r) => r.length)));
      const normalizedRows = rows.map((r) => {
        const padded = r.slice(0, maxCols);
        while (padded.length < maxCols) padded.push('');
        return padded;
      });
      sheets.push({
        name: sheetTitleByRel.get(i + 1) || `Trang tính ${i + 1}`,
        rows: normalizedRows,
      });
    }
  }

  return sheets;
}

export function extractLegacyDocText(bytes: Uint8Array): string {
  const utf16 = new TextDecoder('utf-16le', { fatal: false }).decode(bytes);
  const utf16Matches = utf16.match(/[0-9A-Za-zÀ-ỹà-ỹ.,:;!?/()\-–—\s]{6,}/g) || [];
  const utf16Text = utf16Matches
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 6 && /[A-Za-zÀ-ỹà-ỹ]/.test(s))
    .join('\n');

  if (utf16Text.length >= 80) return utf16Text.slice(0, 40000);

  const latin = new TextDecoder('latin1', { fatal: false }).decode(bytes);
  const asciiMatches = latin.match(/[0-9A-Za-z.,:;!?/()\-\s]{6,}/g) || [];
  return asciiMatches
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 6 && /[A-Za-z]/.test(s))
    .join('\n')
    .slice(0, 40000);
}

export async function extractAssignmentDocDetails(input: {
  name: string;
  mimeType?: string;
  bytes: Uint8Array;
}): Promise<ExtractedAssignmentDocInfo> {
  const cacheKey = `${input.name}:${input.mimeType || ''}:${computeBytesFingerprint(input.bytes)}`;
  const cached = localExtractCache.get(cacheKey);
  if (cached) return cached;

  const task = (async (): Promise<ExtractedAssignmentDocInfo> => {
    const mime = (input.mimeType || '').toLowerCase();
    const ext = input.name.split('.').pop()?.toLowerCase() || '';
    const bytes = input.bytes;

    let extractedText = '';
    try {
      const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
      if (mime === 'application/pdf' || ext === 'pdf') {
        extractedText = await extractPdfTextFromBytes(bytes, 24);
      } else if (isZip && (ext === 'docx' || mime.includes('wordprocessingml'))) {
        extractedText = await extractDocxTextFromBytes(bytes);
      } else if (isZip && (ext === 'xlsx' || mime.includes('spreadsheetml'))) {
        const sheets = await parseXlsxSheetsFromBytes(bytes);
        extractedText = sheets
          .map(
            (s) =>
              `[${s.name}]\n` +
              s.rows
                .map((r) => r.filter(Boolean).join(' · '))
                .filter(Boolean)
                .join('\n')
          )
          .join('\n\n');
      } else if (mime.startsWith('text/') || ext === 'txt' || ext === 'csv' || ext === 'html') {
        extractedText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      } else if (ext === 'doc' || mime === 'application/msword') {
        extractedText = extractLegacyDocText(bytes);
      }
    } catch {
      extractedText = '';
    }

    return extractMetadataFromVietnameseText(extractedText, input.name);
  })();

  setBoundedCache(localExtractCache, cacheKey, task);
  return task;
}

export async function extractAssignmentDocFromFile(
  file: File
): Promise<ExtractedAssignmentDocInfo> {
  const buf = await file.arrayBuffer();
  return extractAssignmentDocDetails({
    name: file.name,
    mimeType: file.type,
    bytes: new Uint8Array(buf),
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function inferSupportedAnalyzeMime(fileName: string, rawMime?: string): string {
  const m = (rawMime || '').toLowerCase();
  if (AI_SUPPORTED_MIMES.has(m)) return m;
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'docx') return DOCX_MIME;
  if (ext === 'xlsx') return XLSX_MIME;
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'txt') return 'text/plain';
  if (ext === 'csv') return 'text/csv';
  return '';
}

async function extractPreprocessedTextForServer(options: {
  fileName: string;
  targetMime: string;
  bytes: Uint8Array;
  maxPdfPages?: number;
}): Promise<string> {
  const { fileName, targetMime, bytes, maxPdfPages = 40 } = options;
  try {
    if (targetMime === 'application/pdf') {
      const text = await extractPdfTextFromBytes(bytes, maxPdfPages);
      return text.trim();
    }
    const info = await extractAssignmentDocDetails({
      name: fileName,
      mimeType: targetMime,
      bytes,
    });
    return info.extractedText.trim();
  } catch {
    return '';
  }
}

type ServerFallbackReason =
  | 'auth-cookie'
  | 'unreachable'
  | 'quota'
  | 'service-unavailable'
  | 'forbidden';

class ApiServerUnavailableError extends Error {
  reason: ServerFallbackReason;

  constructor(reason: ServerFallbackReason, message: string) {
    super(message);
    this.name = 'ApiServerUnavailableError';
    this.reason = reason;
  }
}

async function runBrowserOcrFallback(
  targetMime: string,
  bytes: Uint8Array,
  maxPdfPages = 10
): Promise<string> {
  if (typeof document === 'undefined') return '';
  if (targetMime !== 'application/pdf' && !targetMime.startsWith('image/')) {
    return '';
  }

  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker(['vie', 'eng']).catch(() => createWorker('vie'));

  try {
    if (targetMime.startsWith('image/')) {
      const blob = new Blob([new Uint8Array(bytes)], { type: targetMime });
      const res = await worker.recognize(blob);
      return (res.data?.text || '').trim();
    }

    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
    try {
      const doc = await loadingTask.promise;
      const limit = Math.min(doc.numPages, maxPdfPages);
      const pageTexts: string[] = [];

      for (let p = 1; p <= limit; p++) {
        const page = await doc.getPage(p);
        const viewport = page.getViewport({ scale: 1.8 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const ocrRes = await worker.recognize(canvas);
        const txt = (ocrRes.data?.text || '').trim();
        if (txt) {
          pageTexts.push(doc.numPages > 1 ? `[Trang ${p}/${doc.numPages}]\n${txt}` : txt);
        }
        canvas.width = 0;
        canvas.height = 0;
      }

      return pageTexts.join('\n\n').trim();
    } finally {
      void loadingTask.destroy();
    }
  } catch {
    return '';
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}

function isCookieOrAuthRedirectUrl(url: string): boolean {
  const lower = (url || '').toLowerCase();
  return (
    lower.includes('__cookie_check') ||
    lower.includes('accounts.google.com') ||
    lower.includes('/_ah/')
  );
}

async function checkApiServerStatus(): Promise<{
  reachable: boolean;
  authCookieRedirect: boolean;
}> {
  try {
    const healthRes = await fetch('/api/health', {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (healthRes.redirected && isCookieOrAuthRedirectUrl(healthRes.url)) {
      return { reachable: false, authCookieRedirect: true };
    }
    const ct = healthRes.headers.get('content-type') || '';
    if (healthRes.ok && ct.includes('application/json')) {
      return { reachable: true, authCookieRedirect: false };
    }
    if (ct.includes('text/html')) {
      const bodySnippet = await healthRes.text().catch(() => '');
      if (isCookieOrAuthRedirectUrl(bodySnippet) || bodySnippet.includes('__cookie_check')) {
        return { reachable: false, authCookieRedirect: true };
      }
    }
    return { reachable: false, authCookieRedirect: false };
  } catch {
    return { reachable: false, authCookieRedirect: false };
  }
}

async function postDocumentAiEndpoint<T>(options: {
  endpoint: string;
  token: string;
  fileName: string;
  targetMime: string;
  bytes: Uint8Array;
  preExtractedText?: string;
  basePayload: Record<string, unknown>;
  fallbackErrorPrefix: string;
}): Promise<T> {
  const {
    endpoint,
    token,
    fileName,
    targetMime,
    bytes,
    preExtractedText,
    basePayload,
    fallbackErrorPrefix,
  } = options;

  const payload: Record<string, unknown> = { ...basePayload };
  let sentBinaryBase64 = false;
  const knownText = typeof preExtractedText === 'string' ? preExtractedText.trim() : '';

  if (targetMime === 'text/plain' || targetMime === 'text/csv' || targetMime === 'text/html') {
    payload.textContent = (
      knownText || new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    ).slice(0, 60000);
  } else if (targetMime === DOCX_MIME || targetMime === XLSX_MIME) {
    const extracted =
      knownText.length >= 20
        ? knownText
        : await extractPreprocessedTextForServer({
            fileName,
            targetMime,
            bytes,
          });
    if (extracted.length >= 20) {
      payload.textContent = extracted.slice(0, 60000);
    } else {
      payload.base64Data = bytesToBase64(bytes);
      sentBinaryBase64 = true;
    }
  } else if (targetMime === 'application/pdf') {
    const pdfText = isReadableExtractedText(knownText)
      ? knownText
      : await extractReadablePdfTextIfAny(bytes, 30);
    if (pdfText) {
      payload.textContent = pdfText.slice(0, 60000);
    } else {
      payload.base64Data = bytesToBase64(bytes);
      sentBinaryBase64 = true;
    }
  } else {
    payload.base64Data = bytesToBase64(bytes);
    sentBinaryBase64 = true;
  }

  const sendRequest = async (bodyPayload: Record<string, unknown>): Promise<Response> => {
    const bodyJson = JSON.stringify(bodyPayload);
    const maxAttempts = 3;
    let lastNetworkErr: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: bodyJson,
        });

        if (
          (res.status === 502 || res.status === 503 || res.status === 504) &&
          attempt < maxAttempts
        ) {
          await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
          continue;
        }
        return res;
      } catch (err) {
        lastNetworkErr = err;
        if (attempt < maxAttempts) {
          await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
          continue;
        }
      }
    }

    throw new ApiServerUnavailableError(
      'unreachable',
      lastNetworkErr instanceof Error && !/failed to fetch/i.test(lastNetworkErr.message)
        ? lastNetworkErr.message
        : 'Không kết nối được máy chủ xử lý AI trên địa chỉ hiện tại. Vui lòng tải lại trang hoặc mở đúng địa chỉ ứng dụng có máy chủ API đang hoạt động.'
    );
  };

  let res = await sendRequest(payload);

  // If an upstream gateway rejected a large PDF binary payload with 413, fall back to client-extracted PDF text layer
  if (res.status === 413 && sentBinaryBase64 && targetMime === 'application/pdf') {
    const pdfText = await extractPreprocessedTextForServer({
      fileName,
      targetMime,
      bytes,
      maxPdfPages: 60,
    });
    if (pdfText.length >= 40) {
      const textOnlyPayload = {
        ...basePayload,
        textContent: pdfText.slice(0, 85000),
      };
      res = await sendRequest(textOnlyPayload);
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (res.status === 413) {
      throw new Error(
        'Tệp tài liệu có dung lượng vượt ngưỡng truyền tải của máy chủ (413). Vui lòng nén nhỏ tệp hoặc chia bớt trang trước khi tải lên.'
      );
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new ApiServerUnavailableError(
        'unreachable',
        `Máy chủ đọc và phân rả văn bản đang quá tải hoặc phản hồi chậm (${res.status}). Vui lòng bấm thử lại sau vài giây.`
      );
    }
    if (res.redirected && isCookieOrAuthRedirectUrl(res.url)) {
      throw new ApiServerUnavailableError(
        'auth-cookie',
        'Phiên kết nối trình duyệt với máy chủ API vừa hết hạn hoặc bị chặn cookie xem trước. Vui lòng tải lại trang (F5) hoặc mở ứng dụng ở tab mới rồi thử lại.'
      );
    }
    const statusCheck = await checkApiServerStatus();
    if (statusCheck.authCookieRedirect) {
      throw new ApiServerUnavailableError(
        'auth-cookie',
        'Phiên kết nối trình duyệt với máy chủ API vừa hết hạn hoặc bị chặn cookie xem trước. Vui lòng tải lại trang (F5) hoặc mở ứng dụng ở tab mới rồi thử lại.'
      );
    }
    if (!statusCheck.reachable) {
      throw new ApiServerUnavailableError(
        'unreachable',
        'Không kết nối được máy chủ xử lý AI trên địa chỉ hiện tại. Vui lòng tải lại trang hoặc mở đúng địa chỉ ứng dụng có máy chủ API đang hoạt động.'
      );
    }
    throw new Error(
      `${fallbackErrorPrefix} (máy chủ trả về phản hồi không hợp lệ HTTP ${res.status}). Vui lòng thử lại.`
    );
  }

  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    const errMsg = data.error || `${fallbackErrorPrefix} (${res.status}).`;
    const isQuotaOrUnavailable =
      res.status === 429 ||
      res.status === 503 ||
      res.status === 502 ||
      res.status === 504 ||
      res.status === 403 ||
      /hạn mức|quota|resource_exhausted|gemini_api_key|quá tải|429|503/i.test(errMsg);
    if (isQuotaOrUnavailable) {
      const reason: ServerFallbackReason =
        res.status === 429 || /hạn mức|quota|resource_exhausted|429/i.test(errMsg)
          ? 'quota'
          : res.status === 403
            ? 'forbidden'
            : 'service-unavailable';
      throw new ApiServerUnavailableError(reason, errMsg);
    }
    throw new Error(errMsg);
  }
  return data;
}

export async function analyzeAssignmentDocWithAI(options: {
  fileName: string;
  mimeType?: string;
  bytes: Uint8Array;
  knownCodes?: string[];
  preExtractedText?: string;
  includeContent?: boolean;
  forceRefresh?: boolean;
  throwOnError?: boolean;
}): Promise<AssignmentDocAiAnalysis | null> {
  const {
    fileName,
    mimeType,
    bytes,
    knownCodes = [],
    preExtractedText,
    includeContent = true,
    forceRefresh = false,
    throwOnError = false,
  } = options;
  let targetMime = inferSupportedAnalyzeMime(fileName, mimeType);
  let effectiveBytes = bytes;

  if (!targetMime) {
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    if (ext === 'doc' || (mimeType || '').toLowerCase() === 'application/msword') {
      const legacyText = extractLegacyDocText(bytes).trim();
      if (legacyText.length >= 40) {
        targetMime = 'text/plain';
        effectiveBytes = new TextEncoder().encode(legacyText);
      }
    }
  }

  if (!targetMime) {
    if (throwOnError) {
      throw new Error(`Định dạng tệp "${fileName}" chưa hỗ trợ đọc phân tích bằng AI.`);
    }
    return null;
  }

  const adminToken = await getFirebaseIdToken();
  if (!adminToken) {
    if (throwOnError) {
      throw new Error(
        'Chỉ tài khoản Gmail được phân quyền (Quản trị viên hoặc Nhập nhiệm vụ) mới có quyền phân tích bằng AI.'
      );
    }
    return null;
  }

  const cacheKey = `${fileName}:${targetMime}:${computeBytesFingerprint(effectiveBytes)}:${
    includeContent ? 'full' : 'lite'
  }`;
  if (!forceRefresh) {
    const cached = aiAnalyzeCache.get(cacheKey);
    if (cached) {
      try {
        const hit = await cached;
        if (hit || !throwOnError) return hit;
      } catch (err) {
        if (throwOnError) throw err;
        return null;
      }
    }
  }

  const runPromise = (async (): Promise<AssignmentDocAiAnalysis | null> => {
    try {
      const data = await postDocumentAiEndpoint<Partial<AssignmentDocAiAnalysis>>({
        endpoint: '/api/drive/analyze-document',
        token: adminToken,
        fileName,
        targetMime,
        bytes: effectiveBytes,
        preExtractedText,
        basePayload: {
          fileName,
          mimeType: targetMime,
          includeContent,
          knownCodes: knownCodes.slice(0, 120),
        },
        fallbackErrorPrefix: 'Không phân tích được văn bản',
      });

      const docSymbol = String(data.docSymbol || '').trim();
      const docDate = String(data.docDate || '').trim();
      return {
        docSymbol,
        docDate,
        docDateRaw: String(data.docDateRaw || '').trim(),
        formattedVanBan: formatVanBanSymbolAndDate(docSymbol, docDate),
        extractedDeadline: String(data.extractedDeadline || '').trim(),
        extractedDeadlineRaw: String(data.extractedDeadlineRaw || '').trim(),
        docTitle: String(data.docTitle || '').trim(),
        summary: String(data.summary || '').trim(),
        keyResults: String(data.keyResults || '').trim(),
        extractedContent: String(data.extractedContent || preExtractedText || '').trim(),
        confidence:
          data.confidence === 'high' || data.confidence === 'medium' ? data.confidence : 'low',
      };
    } catch (err) {
      if (err instanceof ApiServerUnavailableError) {
        let fallbackText =
          (typeof preExtractedText === 'string' && preExtractedText.trim().length >= 40
            ? preExtractedText.trim()
            : await extractPreprocessedTextForServer({
                fileName,
                targetMime,
                bytes: effectiveBytes,
                maxPdfPages: 40,
              })) || '';
        if (
          fallbackText.length < 40 &&
          (targetMime === 'application/pdf' || targetMime.startsWith('image/'))
        ) {
          fallbackText = await runBrowserOcrFallback(targetMime, effectiveBytes, 5);
        }
        if (fallbackText.length >= 20) {
          const localInfo = extractMetadataFromVietnameseText(fallbackText, fileName);
          return {
            docSymbol: localInfo.docSymbol,
            docDate: localInfo.docDate,
            docDateRaw: localInfo.docDateRaw,
            formattedVanBan: localInfo.formattedVanBan,
            extractedDeadline: localInfo.extractedDeadline,
            extractedDeadlineRaw: localInfo.extractedDeadline ? ngayVN(localInfo.extractedDeadline) : '',
            docTitle: localInfo.docTitle,
            summary: localInfo.summary,
            keyResults: localInfo.keyResults,
            extractedContent: includeContent ? localInfo.extractedText : '',
            confidence: localInfo.docSymbol || localInfo.keyResults ? 'medium' : 'low',
          };
        }
      }
      throw err;
    }
  })();

  setBoundedCache(aiAnalyzeCache, cacheKey, runPromise);
  try {
    return await runPromise;
  } catch (err) {
    aiAnalyzeCache.delete(cacheKey);
    if (throwOnError) {
      throw err instanceof Error
        ? err
        : new Error('Không thể đọc văn bản bằng AI lúc này.');
    }
    return null;
  }
}

export interface TaskFileResultSummary {
  docSymbol: string;
  docDate: string;
  formattedVanBan: string;
  extractedDeadline: string;
  docTitle: string;
  summary: string;
  keyResults: string;
  resultSnippet: string;
  hasSummary: boolean;
  hasTextLayer: boolean;
  usedAI: boolean;
}

export async function readTaskFileAndSummarizeResult(options: {
  fileName: string;
  mimeType?: string;
  bytes: Uint8Array;
  knownCodes?: string[];
  kind?: 'evidence' | 'task';
  allowAI?: boolean;
}): Promise<TaskFileResultSummary> {
  const {
    fileName,
    mimeType,
    bytes,
    knownCodes = [],
    kind = 'task',
    allowAI = true,
  } = options;

  const localInfo = await extractAssignmentDocDetails({
    name: fileName,
    mimeType,
    bytes,
  });

  const aiRes = allowAI
    ? await analyzeAssignmentDocWithAI({
        fileName,
        mimeType,
        bytes,
        knownCodes,
        preExtractedText: localInfo.extractedText,
        includeContent: false,
        throwOnError: false,
      })
    : null;

  const docSymbol = aiRes?.docSymbol || localInfo.docSymbol;
  const docDate = aiRes?.docDate || localInfo.docDate;
  const docTitle = aiRes?.docTitle || localInfo.docTitle;
  const keyResults = aiRes?.keyResults || localInfo.keyResults;
  const summary = aiRes?.summary || localInfo.summary;
  const extractedDeadline = aiRes?.extractedDeadline || localInfo.extractedDeadline;
  const formattedVanBan = formatVanBanSymbolAndDate(docSymbol, docDate) || localInfo.formattedVanBan;
  const hasSummary = Boolean(keyResults.trim() || summary.trim() || docTitle.trim());

  const resultSnippet = buildEvidenceResultText({
    fileName,
    docSymbol,
    docDate,
    docTitle,
    keyResults,
    summary,
    kind,
  });

  return {
    docSymbol,
    docDate,
    formattedVanBan,
    extractedDeadline,
    docTitle,
    summary,
    keyResults,
    resultSnippet,
    hasSummary,
    hasTextLayer: localInfo.hasTextLayer,
    usedAI: Boolean(aiRes),
  };
}

const UNIT_ALIAS_RULES: Array<[RegExp, string]> = [
  [/\bubnd\s*xa\b|\buy ban nhan dan\s*xa\b/i, 'Ủy ban nhân dân xã'],
  [/\bvan phong hdnd|\bvp\s*hdnd|\bhdnd\s*va\s*ubnd/i, 'Văn phòng HĐND và UBND'],
  [/\bphong kinh te\b/i, 'Phòng Kinh tế'],
  [/\bphong van hoa|\bphong vh[\s-]*xh\b/i, 'Phòng Văn hóa - Xã hội'],
  [/\bpvhcc\b|\bhanh chinh cong\b/i, 'Trung tâm PVHCC'],
  [/\bmttq\b|\bmat tran to quoc\b/i, 'Ủy ban MTTQ Việt Nam xã'],
  [/\bdoan tncs|\bdoan thanh nien|\bdoan xa\b/i, 'Đoàn TNCS Hồ Chí Minh xã'],
  [/\bhoi phu nu|\bhoi lhpn\b/i, 'Hội Phụ nữ'],
  [/\bhoi cuu chien binh|\bhoi ccb\b/i, 'Hội Cựu chiến binh'],
  [/\bhoi nong dan\b/i, 'Hội Nông dân'],
  [/\bvan phong dang uy\b|\bvp\s*dang uy\b/i, 'Văn phòng Đảng ủy'],
  [/\bban xay dung dang\b/i, 'Ban Xây dựng Đảng'],
  [/\bubkt\b|\buy ban kiem tra\b/i, 'Ủy ban kiểm tra Đảng ủy'],
  [/\btram y te\b|\by te xa\b/i, 'Trạm Y tế'],
  [/\bcong an xa\b|\bcong an\b/i, 'Công an xã'],
];

export function matchCanonicalOption(raw: string, options: string[]): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (options.includes(cleaned)) return cleaned;

  const norm = boDau(cleaned);
  for (const opt of options) {
    if (boDau(opt) === norm) return opt;
  }

  for (const [pattern, target] of UNIT_ALIAS_RULES) {
    if (pattern.test(norm) && options.includes(target)) {
      return target;
    }
  }

  // Soft containment match for longer names (avoid matching short generic abbreviations incorrectly)
  if (norm.length >= 6) {
    for (const opt of options) {
      const optNorm = boDau(opt);
      if (optNorm === norm || (optNorm.length >= 8 && norm.includes(optNorm))) {
        return opt;
      }
    }
  }
  return cleaned;
}

export function matchCanonicalUnitList(raw: string, options: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw || '').split(/[;\n]+/)) {
    const clean = part.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const mapped = matchCanonicalOption(clean, options) || clean;
    const key = mapped.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(mapped);
    }
  }
  return out.join('; ');
}

function buildUnitMatchers(unitOptions: string[]): Array<{ canonical: string; patterns: RegExp[] }> {
  const aliasByTarget = new Map<string, RegExp[]>();
  for (const [re, target] of UNIT_ALIAS_RULES) {
    const list = aliasByTarget.get(target) || [];
    list.push(re);
    aliasByTarget.set(target, list);
  }

  return unitOptions
    .filter((u) => u.trim().length >= 3)
    .sort((a, b) => b.length - a.length)
    .map((canonical) => {
      const patterns: RegExp[] = [];
      const norm = boDau(canonical).replace(/[_\-.,/()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (norm.length >= 4) {
        const escaped = norm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
        patterns.push(new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i'));
      }
      const extra = aliasByTarget.get(canonical) || [];
      patterns.push(...extra);
      return { canonical, patterns };
    });
}

function findMatchingUnitsInClause(
  clauseNorm: string,
  matchers: Array<{ canonical: string; patterns: RegExp[] }>
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const m of matchers) {
    if (seen.has(m.canonical)) continue;
    // Prevent generic "Ủy ban nhân dân xã" from matching "Văn phòng HĐND và UBND"
    if (
      m.canonical === 'Ủy ban nhân dân xã' &&
      /\bvan phong hdnd\b|\bhdnd va ubnd\b|\bdang uy ubnd\b/i.test(clauseNorm) &&
      !/\bubnd xa\b|\buy ban nhan dan xa\b/i.test(
        clauseNorm.replace(/\bvan phong hdnd va ubnd\b/gi, '')
      )
    ) {
      continue;
    }
    if (m.patterns.some((re) => re.test(clauseNorm))) {
      seen.add(m.canonical);
      found.push(m.canonical);
    }
  }
  return found;
}

function extractClauseDeadlineInfo(text: string): { han: string; hanRaw: string } {
  const fromStandard = extractDeadlineFromText(text);
  if (fromStandard) {
    return { han: fromStandard, hanRaw: ngayVN(fromStandard) };
  }
  const normalized = normalizeTextForRegex(text);
  const inlineDateRe =
    /(?:trước|chậm nhất(?:\s+là)?|đến hết|hạn|hoàn thành|thời hạn)[^.\n]{0,36}?(\d{1,2})[./-](\d{1,2})[./-](20\d{2})/imu;
  const m = inlineDateRe.exec(normalized);
  if (m) {
    const iso = `${m[3]}-${p2(m[2])}-${p2(m[1])}`;
    if (hopLeISO(iso)) {
      return { han: iso, hanRaw: m[0].trim() };
    }
  }
  const tableEndDateRe = /(?:^|[·|\s])(\d{1,2})[./-](\d{1,2})[./-](20\d{2})(?:$|\s|[·|])/mu;
  const tm = tableEndDateRe.exec(normalized);
  if (tm) {
    const iso = `${tm[3]}-${p2(tm[2])}-${p2(tm[1])}`;
    if (hopLeISO(iso)) {
      return { han: iso, hanRaw: `${tm[1]}/${tm[2]}/${tm[3]}` };
    }
  }
  return { han: '', hanRaw: '' };
}

function inferLinhVucFromText(text: string, linhVucOptions: string[]): string {
  const norm = boDau(text);
  return (
    linhVucOptions.find((lv) =>
      boDau(lv)
        .split(/[\s\-–]+/)
        .filter((w) => w.length >= 4)
        .some((w) => norm.includes(w))
    ) || ''
  );
}

function decomposeAssignmentDocLocally(options: {
  fileName: string;
  extractedText: string;
  unitOptions: string[];
  linhVucOptions: string[];
  dauMoiOptions: string[];
  nguonOptions: string[];
}): DecomposedAssignmentDocResult {
  const { fileName, extractedText, unitOptions, linhVucOptions, dauMoiOptions, nguonOptions } =
    options;
  const info = extractMetadataFromVietnameseText(extractedText, fileName);
  const lines = normalizeTextForRegex(extractedText)
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Suggest nguon from header lines first, then full text
  const headerNorm = boDau(lines.slice(0, 15).join(' '));
  let nguonSuggested = '';
  for (const n of nguonOptions) {
    if (headerNorm.includes(boDau(n))) {
      nguonSuggested = n;
      break;
    }
  }
  if (!nguonSuggested) {
    const fullNormHead = boDau(lines.slice(0, 40).join(' '));
    for (const n of nguonOptions) {
      if (fullNormHead.includes(boDau(n))) {
        nguonSuggested = n;
        break;
      }
    }
  }

  // Filter out formal top header (first 4 lines) and "Noi nhan / Luu" footer when scanning assigned units
  const noiNhanIdx = lines.findIndex((l, idx) => idx > 4 && /^Nơi nhận\s*:/i.test(l));
  const bodyLines = (noiNhanIdx > 4 ? lines.slice(4, noiNhanIdx) : lines.slice(4)).filter(
    (l) => !NOISE_LINE_RE.test(l)
  );

  const matchers = buildUnitMatchers(unitOptions);
  const assignCueRe =
    /\b(?:giao|chu tri|thuc hien|tham muu|trien khai|to chuc|bao cao|don vi|chi dao|phan cong|nhiem vu|de nghi|phoi hop|kiem tra|ra soat|xay dung|ban hanh|chuan bi|tuyen truyen|dam bao|huong dan|tong hop)\b/i;
  const newClauseStartRe =
    /^(?:\d+[.)]\s*|[a-zđ][.)]\s*|[-+•*]\s+|(?:Điều|Khoản|Mục|Phần)\s+\d+|[IVX]+\.\s+)/iu;

  // Group wrapped PDF/DOCX lines into logical assignment clauses while keeping table rows separate
  const groupedBlocks: string[] = [];
  for (const line of bodyLines) {
    const lineNorm = boDau(line).replace(/[_\-.,/()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
    const startsWithUnitLabel =
      /^(?:giao\s+)?[^:.]{3,65}\s*:/i.test(line) &&
      findMatchingUnitsInClause(lineNorm.slice(0, 80), matchers).length > 0;
    const isTableRow = line.includes('·') || line.includes('|');
    const isNewStart = newClauseStartRe.test(line) || startsWithUnitLabel || isTableRow;

    if (groupedBlocks.length === 0 || isNewStart) {
      groupedBlocks.push(line);
    } else {
      const prev = groupedBlocks[groupedBlocks.length - 1];
      if (prev.includes('·') || prev.includes('|') || prev.length > 420) {
        groupedBlocks.push(line);
      } else {
        groupedBlocks[groupedBlocks.length - 1] = `${prev} ${line}`;
      }
    }
  }

  // Split semicolon-separated sub-clauses when different units appear in each sub-clause
  const candidateClauses: string[] = [];
  for (const block of groupedBlocks) {
    if (block.includes(';')) {
      const subParts = block
        .split(/\s*;\s*/)
        .map((p) => p.trim())
        .filter(Boolean);
      const unitHitsInParts = subParts.filter((p) => {
        const pNorm = boDau(p).replace(/[_\-.,/()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
        return findMatchingUnitsInClause(pNorm, matchers).length > 0;
      });
      if (subParts.length > 1 && unitHitsInParts.length >= 2) {
        candidateClauses.push(...subParts);
        continue;
      }
    }
    candidateClauses.push(block);
  }

  const docLinhVuc = inferLinhVucFromText(
    `${info.docTitle}\n${bodyLines.join('\n')}`,
    linhVucOptions
  );
  const docHan = info.extractedDeadline;
  const docHanRaw = docHan ? ngayVN(docHan) : '';
  const docDauMoi =
    dauMoiOptions.find((dm) =>
      boDau(`${info.docTitle}\n${bodyLines.join('\n')}`).includes(boDau(dm))
    ) || '';

  interface UnitAccumulator {
    donVi: string;
    phoiHopList: string[];
    phoiHopKeys: Set<string>;
    clauses: string[];
    quotes: string[];
    hans: string[];
    hanRaws: string[];
  }

  const perUnitMap = new Map<string, UnitAccumulator>();

  for (const clause of candidateClauses) {
    const clauseNorm = boDau(clause).replace(/[_\-.,/()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
    const isCue =
      assignCueRe.test(clauseNorm) ||
      clause.includes('·') ||
      clause.includes('|') ||
      newClauseStartRe.test(clause) ||
      /:\s*\S+/.test(clause);
    if (!isCue) continue;

    const phoiHopSplit = clauseNorm.split(/\bphoi hop(?:\s+voi)?\b/i);
    const leadPart = phoiHopSplit[0] || '';
    const coordPart = phoiHopSplit.slice(1).join(' ');

    const matchedLead = findMatchingUnitsInClause(leadPart, matchers);
    const matchedCoord = coordPart ? findMatchingUnitsInClause(coordPart, matchers) : [];

    if (matchedLead.length === 0) continue;

    const cleanClause = clause
      .replace(/^(?:\d+[.)]|[a-zđ][.)]|[-+•*])\s*/iu, '')
      .replace(/\s+/g, ' ')
      .trim();
    const clauseDate = extractClauseDeadlineInfo(clause);

    for (const unit of matchedLead) {
      const unitKey = unit.toLowerCase();
      let acc = perUnitMap.get(unitKey);
      if (!acc) {
        acc = {
          donVi: unit,
          phoiHopList: [],
          phoiHopKeys: new Set<string>(),
          clauses: [],
          quotes: [],
          hans: [],
          hanRaws: [],
        };
        perUnitMap.set(unitKey, acc);
      }

      for (const cu of matchedCoord) {
        const ck = cu.toLowerCase();
        if (ck !== unitKey && !acc.phoiHopKeys.has(ck)) {
          acc.phoiHopKeys.add(ck);
          acc.phoiHopList.push(cu);
        }
      }
      if (!acc.clauses.some((c) => c.toLowerCase() === cleanClause.toLowerCase())) {
        acc.clauses.push(cleanClause);
      }
      if (acc.quotes.length < 3) {
        acc.quotes.push(clause.slice(0, 220));
      }
      if (clauseDate.han) {
        acc.hans.push(clauseDate.han);
        if (clauseDate.hanRaw) acc.hanRaws.push(clauseDate.hanRaw);
      }
    }
  }

  const tasks: DecomposedTaskCandidate[] = [];
  for (const acc of perUnitMap.values()) {
    const bodyText = acc.clauses
      .map((c) => (acc.clauses.length > 1 && !c.startsWith('-') ? `- ${c}` : c))
      .join('\n')
      .trim()
      .slice(0, 3000);
    const clauseHan = acc.hans.sort()[0] || docHan;
    const clauseHanRaw = acc.hanRaws[0] || (clauseHan ? ngayVN(clauseHan) : docHanRaw);
    const unitLinhVuc =
      inferLinhVucFromText(`${bodyText}\n${info.docTitle}`, linhVucOptions) || docLinhVuc;
    const unitDauMoi = dauMoiOptions.includes(acc.donVi) ? acc.donVi : docDauMoi;

    tasks.push({
      donVi: acc.donVi,
      phoiHop: acc.phoiHopList.join('; '),
      dauMoi: unitDauMoi,
      noiDung: bodyText,
      linhVuc: unitLinhVuc,
      han: clauseHan,
      hanRaw: clauseHanRaw,
      sourceQuote: acc.quotes.join(' | ').slice(0, 600),
    });
  }

  // Fallback if no unit-specific clauses were matched
  if (tasks.length === 0) {
    const fallbackUnits: string[] = [];
    const seenFallback = new Set<string>();
    for (const line of bodyLines) {
      const lineNorm = boDau(line).replace(/[_\-.,/()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
      for (const u of findMatchingUnitsInClause(lineNorm, matchers)) {
        const k = u.toLowerCase();
        if (!seenFallback.has(k)) {
          seenFallback.add(k);
          fallbackUnits.push(u);
        }
      }
    }

    const fallbackContent = [info.docTitle, info.keyResults || bodyLines.slice(0, 4).join('\n')]
      .filter(Boolean)
      .join('\n')
      .trim()
      .slice(0, 3000);

    if (fallbackUnits.length > 1) {
      for (const unit of fallbackUnits) {
        tasks.push({
          donVi: unit,
          phoiHop: '',
          dauMoi: dauMoiOptions.includes(unit) ? unit : docDauMoi,
          noiDung: fallbackContent,
          linhVuc: docLinhVuc,
          han: docHan,
          hanRaw: docHanRaw,
          sourceQuote: '',
        });
      }
    } else {
      tasks.push({
        donVi: fallbackUnits[0] || '',
        phoiHop: '',
        dauMoi: docDauMoi,
        noiDung: fallbackContent,
        linhVuc: docLinhVuc,
        han: docHan,
        hanRaw: docHanRaw,
        sourceQuote: '',
      });
    }
  }

  return {
    docSymbol: info.docSymbol,
    docDate: info.docDate,
    docDateRaw: info.docDateRaw,
    formattedVanBan: info.formattedVanBan,
    docTitle: info.docTitle,
    nguonSuggested,
    fullText: info.extractedText.slice(0, 60000),
    tasks,
    analyzedAt: new Date().toISOString(),
    usedLocalFallback: true,
  };
}

export async function decomposeAssignmentDocWithAI(options: {
  fileName: string;
  mimeType?: string;
  bytes: Uint8Array;
  unitOptions: string[];
  linhVucOptions: string[];
  dauMoiOptions: string[];
  nguonOptions: string[];
  preExtractedText?: string;
  forceRefresh?: boolean;
}): Promise<DecomposedAssignmentDocResult> {
  const {
    fileName,
    mimeType,
    bytes,
    unitOptions,
    linhVucOptions,
    dauMoiOptions,
    nguonOptions,
    preExtractedText,
    forceRefresh = false,
  } = options;

  let targetMime = inferSupportedAnalyzeMime(fileName, mimeType);
  let effectiveBytes = bytes;

  if (!targetMime) {
    const ext = fileName.split('.').pop()?.toLowerCase() || '';
    if (ext === 'doc' || (mimeType || '').toLowerCase() === 'application/msword') {
      const legacyText = extractLegacyDocText(bytes).trim();
      if (legacyText.length >= 40) {
        targetMime = 'text/plain';
        effectiveBytes = new TextEncoder().encode(legacyText);
      }
    }
  }

  if (!targetMime) {
    throw new Error(
      `Định dạng tệp "${fileName}" chưa hỗ trợ đọc nguyên văn và phân rả nhiệm vụ (hỗ trợ PDF, DOCX, XLSX, PNG/JPG/WEBP, TXT).`
    );
  }
  if (effectiveBytes.byteLength > MAX_DECOMPOSE_FILE_BYTES) {
    throw new Error('Tệp vượt quá giới hạn 15 MB để đọc và phân rả nhiệm vụ.');
  }

  const token = await getFirebaseIdToken();
  if (!token) {
    throw new Error(
      'Vui lòng đăng nhập bằng tài khoản Google có quyền nhập/quản trị để đọc nguyên văn và phân rả nhiệm vụ từ tệp.'
    );
  }

  const cacheKey = `${fileName}:${targetMime}:${computeBytesFingerprint(effectiveBytes)}`;
  if (!forceRefresh) {
    const cached = aiDecomposeCache.get(cacheKey);
    if (cached) return cached;
  }

  const runPromise = (async (): Promise<DecomposedAssignmentDocResult> => {
    let data: Partial<DecomposedAssignmentDocResult>;
    try {
      data = await postDocumentAiEndpoint<Partial<DecomposedAssignmentDocResult>>({
        endpoint: '/api/tasks/decompose-document',
        token,
        fileName,
        targetMime,
        bytes: effectiveBytes,
        preExtractedText,
        basePayload: {
          fileName,
          mimeType: targetMime,
          unitOptions,
          linhVucOptions,
          dauMoiOptions,
          nguonOptions,
        },
        fallbackErrorPrefix: 'Không thể đọc nguyên văn và phân rả nhiệm vụ',
      });
    } catch (err) {
      if (err instanceof ApiServerUnavailableError) {
        let localText =
          (typeof preExtractedText === 'string' && preExtractedText.trim().length >= 40
            ? preExtractedText.trim()
            : await extractPreprocessedTextForServer({
                fileName,
                targetMime,
                bytes: effectiveBytes,
                maxPdfPages: 40,
              })) || '';
        if (
          localText.length < 40 &&
          (targetMime === 'application/pdf' || targetMime.startsWith('image/'))
        ) {
          localText = await runBrowserOcrFallback(targetMime, effectiveBytes, 10);
        }
        if (localText.length >= 20) {
          return decomposeAssignmentDocLocally({
            fileName,
            extractedText: localText,
            unitOptions,
            linhVucOptions,
            dauMoiOptions,
            nguonOptions,
          });
        }
      }
      throw err;
    }

    const docSymbol = String(data.docSymbol || '').trim();
    const docDate = String(data.docDate || '').trim();
    const nguonSuggested = data.nguonSuggested
      ? matchCanonicalOption(String(data.nguonSuggested), nguonOptions)
      : '';

    const tasks: DecomposedTaskCandidate[] = (Array.isArray(data.tasks) ? data.tasks : [])
      .map((item) => ({
        donVi: matchCanonicalUnitList(String(item.donVi || ''), unitOptions),
        phoiHop: matchCanonicalUnitList(String(item.phoiHop || ''), unitOptions),
        dauMoi: item.dauMoi ? matchCanonicalOption(String(item.dauMoi), dauMoiOptions) : '',
        noiDung: String(item.noiDung || '').trim(),
        linhVuc: item.linhVuc ? matchCanonicalOption(String(item.linhVuc), linhVucOptions) : '',
        han: hopLeISO(item.han) ? String(item.han) : '',
        hanRaw: String(item.hanRaw || '').trim(),
        sourceQuote: String(item.sourceQuote || '').trim(),
      }))
      .filter((item) => Boolean(item.noiDung || item.donVi));

    return {
      docSymbol,
      docDate,
      docDateRaw: String(data.docDateRaw || '').trim(),
      formattedVanBan: formatVanBanSymbolAndDate(docSymbol, docDate),
      docTitle: String(data.docTitle || '').trim(),
      nguonSuggested: nguonOptions.includes(nguonSuggested) ? nguonSuggested : '',
      fullText: String(data.fullText || preExtractedText || '').trim(),
      tasks,
      analyzedAt: String(data.analyzedAt || new Date().toISOString()),
    };
  })();

  setBoundedCache(aiDecomposeCache, cacheKey, runPromise);
  try {
    return await runPromise;
  } catch (err) {
    aiDecomposeCache.delete(cacheKey);
    throw err;
  }
}
