import type {
  CommuneDataset,
  CommuneRow,
  CommuneTaskDetail,
  DriveEvidenceItem,
  DriveFolderInfo,
  DriveScannedFile,
  DriveSyncSummary,
  Task,
  TaskHistoryItem,
  UnitDriveMapping,
} from '../types/mission';
import {
  COLLECTIVE_FRONT_MASS_ORG_UNIT,
  COLLECTIVE_PARTY_ADVISORY_UNIT,
  COLLECTIVE_PARTY_ORG_UNIT,
  DEFAULT_COMMUNE_UNIT_NAMES,
  FRONT_MASS_ORG_UNIT_NAMES,
  PARTY_ADVISORY_UNIT_NAMES,
  PARTY_ORG_NAMES,
  boDau,
  diffDaysISO,
  hopLeISO,
  isoHomNay,
  ngayVN,
  p2,
  tachDV,
  tinhTrang,
} from '../utils/missionHelpers';
import {
  extractMetadataFromVietnameseText,
  extractReadablePdfTextIfAny,
} from '../utils/assignmentDocParser';

export const DEFAULT_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1smkgJn6tyCEofjvdfMqsdm7R31PlaU6a?usp=sharing';
export const DEFAULT_DRIVE_FOLDER_ID = '1smkgJn6tyCEofjvdfMqsdm7R31PlaU6a';
export const DEFAULT_PARTY_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1HWr8qSxxRLW1f9H26xJL7dX0FCeLWAHo?usp=sharing';
export const DEFAULT_PARTY_DRIVE_FOLDER_ID = '1HWr8qSxxRLW1f9H26xJL7dX0FCeLWAHo';

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
export const DRIVE_VIDEO_FOLDER_NAME = 'Video tải lên';

export interface DriveVideoFolderInfo {
  folderId: string;
  folderName: string;
  folderUrl: string;
  rootFolderId: string;
}

export interface DriveUploadedVideoFile {
  fileId: string;
  name: string;
  mimeType: string;
  size: number;
  webViewLink: string;
  createdTime?: string;
  modifiedTime?: string;
  folderId: string;
  folderUrl: string;
}

interface RawDriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
  createdTime?: string;
  parents?: string[];
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Phiên truy cập Google Drive đã hết hạn. Vui lòng đăng nhập lại.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export interface DriveDocumentAnalysisResult {
  docDate: string;
  docDateRaw: string;
  docSymbol: string;
  taskCode: string;
  extractedDeadline: string;
  extractedDeadlineRaw: string;
  documentRole: 'evidence' | 'assignment' | 'unknown';
  summary: string;
  keyResults?: string;
  confidence: 'high' | 'medium' | 'low';
  analyzedAt: string;
}

export function analysisCacheKey(fileId: string, modifiedTime?: string): string {
  return `${fileId}:${modifiedTime || ''}`;
}

const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';
const GOOGLE_SLIDE_MIME = 'application/vnd.google-apps.presentation';
const GOOGLE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DIRECT_ANALYZABLE_MIMES = new Set([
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

export function isDriveFileAnalyzable(mimeType?: string): boolean {
  const m = String(mimeType || '').toLowerCase();
  return (
    m === GOOGLE_DOC_MIME ||
    m === GOOGLE_SLIDE_MIME ||
    m === GOOGLE_SHEET_MIME ||
    DIRECT_ANALYZABLE_MIMES.has(m)
  );
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function analyzeDriveFileWithAI(options: {
  accessToken: string;
  adminToken: string;
  fileId: string;
  fileName: string;
  mimeType: string;
  knownCodes?: string[];
}): Promise<DriveDocumentAnalysisResult> {
  const { accessToken, adminToken, fileId, fileName, mimeType, knownCodes = [] } = options;
  const normalizedMime = String(mimeType || '').toLowerCase();

  let downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    fileId
  )}?alt=media&supportsAllDrives=true`;
  let targetMime = normalizedMime;

  if (normalizedMime === GOOGLE_DOC_MIME || normalizedMime === GOOGLE_SLIDE_MIME) {
    targetMime = 'application/pdf';
    downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}/export?mimeType=${encodeURIComponent(targetMime)}`;
  } else if (normalizedMime === GOOGLE_SHEET_MIME) {
    targetMime = 'text/csv';
    downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      fileId
    )}/export?mimeType=${encodeURIComponent(targetMime)}`;
  } else if (!DIRECT_ANALYZABLE_MIMES.has(normalizedMime)) {
    throw new Error(`Định dạng tệp "${fileName}" chưa hỗ trợ phân tích nội dung.`);
  }

  const driveRes = await fetch(downloadUrl, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (driveRes.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!driveRes.ok) {
    let detail = '';
    try {
      const errJson = (await driveRes.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message || '';
    } catch {
      // ignore
    }
    throw new Error(detail || `Không tải được nội dung tệp từ Google Drive (${driveRes.status}).`);
  }

  const maxBytes = 15 * 1024 * 1024;
  let payload: Record<string, unknown>;
  if (targetMime === 'text/plain' || targetMime === 'text/csv' || targetMime === 'text/html') {
    const textContent = await driveRes.text();
    payload = {
      fileName,
      mimeType: targetMime,
      textContent: textContent.slice(0, 60000),
      knownCodes: knownCodes.slice(0, 120),
    };
  } else {
    const buf = await driveRes.arrayBuffer();
    if (buf.byteLength === 0) {
      throw new Error(`Tệp "${fileName}" trống, không có nội dung.`);
    }
    if (buf.byteLength > maxBytes) {
      throw new Error(`Tệp "${fileName}" vượt quá giới hạn 15MB để phân tích nội dung.`);
    }
    const pdfText =
      targetMime === 'application/pdf'
        ? await extractReadablePdfTextIfAny(new Uint8Array(buf), 24)
        : '';
    if (pdfText) {
      payload = {
        fileName,
        mimeType: targetMime,
        textContent: pdfText.slice(0, 60000),
        knownCodes: knownCodes.slice(0, 120),
      };
    } else {
      payload = {
        fileName,
        mimeType: targetMime,
        base64Data: arrayBufferToBase64(buf),
        knownCodes: knownCodes.slice(0, 120),
      };
    }
  }

  const bodyJson = JSON.stringify(payload);
  let apiRes: Response | null = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      apiRes = await fetch('/api/drive/analyze-document', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: bodyJson,
      });
      if (
        (apiRes.status === 502 || apiRes.status === 503 || apiRes.status === 504) &&
        attempt < 3
      ) {
        await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
        continue;
      }
      break;
    } catch {
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 450 * attempt));
        continue;
      }
    }
  }

  const localFallbackIfTextAvailable = (): DriveDocumentAnalysisResult | null => {
    const textContent = typeof payload.textContent === 'string' ? payload.textContent.trim() : '';
    if (textContent.length < 40) return null;
    const localInfo = extractMetadataFromVietnameseText(textContent, fileName);
    return {
      docDate: localInfo.docDate,
      docDateRaw: localInfo.docDateRaw,
      docSymbol: localInfo.docSymbol,
      taskCode: extractTaskCodeFromFilename(fileName, knownCodes),
      extractedDeadline: localInfo.extractedDeadline,
      extractedDeadlineRaw: localInfo.extractedDeadline ? ngayVN(localInfo.extractedDeadline) : '',
      documentRole: 'evidence',
      summary: localInfo.summary,
      keyResults: localInfo.keyResults,
      confidence: localInfo.docSymbol || localInfo.keyResults ? 'medium' : 'low',
      analyzedAt: new Date().toISOString(),
    };
  };

  if (!apiRes) {
    const fallback = localFallbackIfTextAvailable();
    if (fallback) return fallback;
    throw new Error('Không thể kết nối tới máy chủ phân tích tài liệu.');
  }

  const contentType = apiRes.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (apiRes.status === 413) {
      throw new Error(`Tệp "${fileName}" quá lớn vượt ngưỡng truyền tải của máy chủ.`);
    }
    const fallback = localFallbackIfTextAvailable();
    if (fallback) return fallback;
    if (apiRes.redirected && apiRes.url.toLowerCase().includes('__cookie_check')) {
      throw new Error(
        'Phiên kết nối trình duyệt với máy chủ API vừa hết hạn. Vui lòng tải lại trang (F5) rồi thử lại.'
      );
    }
    throw new Error(`Máy chủ phân tích tài liệu tạm thời không phản hồi hợp lệ (${apiRes.status}).`);
  }

  const data = (await apiRes.json().catch(() => ({}))) as Partial<DriveDocumentAnalysisResult> & {
    error?: string;
  };
  if (!apiRes.ok) {
    if (
      apiRes.status === 429 ||
      apiRes.status === 503 ||
      apiRes.status === 502 ||
      apiRes.status === 504 ||
      apiRes.status === 403
    ) {
      const fallback = localFallbackIfTextAvailable();
      if (fallback) return fallback;
    }
    throw new Error(data.error || `Lỗi phân tích tài liệu (${apiRes.status}).`);
  }

  return {
    docDate: data.docDate || '',
    docDateRaw: data.docDateRaw || '',
    docSymbol: data.docSymbol || '',
    taskCode: data.taskCode || '',
    extractedDeadline: data.extractedDeadline || '',
    extractedDeadlineRaw: data.extractedDeadlineRaw || '',
    documentRole: data.documentRole || 'unknown',
    summary: data.summary || '',
    keyResults: data.keyResults || '',
    confidence: data.confidence || 'low',
    analyzedAt: data.analyzedAt || new Date().toISOString(),
  };
}

export function extractDriveFolderId(
  urlOrId: string,
  fallbackId = DEFAULT_DRIVE_FOLDER_ID
): string {
  const trimmed = String(urlOrId || '').trim();
  if (!trimmed) return fallbackId;
  const folderMatch = /\/folders\/([a-zA-Z0-9_-]+)/.exec(trimmed);
  if (folderMatch) return folderMatch[1];
  const idParamMatch = /[?&]id=([a-zA-Z0-9_-]+)/.exec(trimmed);
  if (idParamMatch) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return fallbackId;
}

export function parseDriveFolderOverride(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const folderMatch = /\/folders\/([a-zA-Z0-9_-]+)/.exec(trimmed);
  if (folderMatch) return folderMatch[1];
  const idParamMatch = /[?&]id=([a-zA-Z0-9_-]+)/.exec(trimmed);
  if (idParamMatch) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return '';
}

export function buildDriveFolderUrl(folderId: string): string {
  return `https://drive.google.com/drive/folders/${folderId}`;
}

async function driveFetch<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (res.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message || '';
    } catch {
      // ignore
    }
    if (res.status === 403) {
      throw new Error(
        detail ||
          'Tài khoản Google chưa được cấp quyền xem thư mục Drive minh chứng này.'
      );
    }
    if (res.status === 404) {
      throw new Error('Không tìm thấy thư mục Google Drive. Vui lòng kiểm tra lại đường dẫn.');
    }
    throw new Error(detail || `Lỗi Google Drive API (${res.status}).`);
  }
  return (await res.json()) as T;
}

async function resolveTargetFolder(
  accessToken: string,
  folderId: string
): Promise<DriveFolderInfo> {
  const fields = 'id,name,mimeType,webViewLink,modifiedTime,shortcutDetails';
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    folderId
  )}?fields=${encodeURIComponent(fields)}&supportsAllDrives=true`;
  const meta = await driveFetch<RawDriveFile>(url, accessToken);
  if (meta.mimeType === SHORTCUT_MIME && meta.shortcutDetails?.targetId) {
    return resolveTargetFolder(accessToken, meta.shortcutDetails.targetId);
  }
  return {
    id: meta.id,
    name: meta.name,
    webViewLink: meta.webViewLink || buildDriveFolderUrl(meta.id),
    modifiedTime: meta.modifiedTime,
  };
}

async function listFolderChildren(
  accessToken: string,
  folderId: string
): Promise<RawDriveFile[]> {
  const all: RawDriveFile[] = [];
  let pageToken = '';
  const fields =
    'nextPageToken,files(id,name,mimeType,webViewLink,modifiedTime,createdTime,parents,shortcutDetails)';

  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields,
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      orderBy: 'folder,name',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const url = `https://www.googleapis.com/drive/v3/files?${params.toString()}`;
    const data = await driveFetch<{ nextPageToken?: string; files?: RawDriveFile[] }>(
      url,
      accessToken
    );
    if (Array.isArray(data.files)) {
      all.push(...data.files);
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return all;
}

export interface DriveFolderTreeResult {
  rootFolder: DriveFolderInfo;
  unitSubfolders: DriveFolderInfo[];
  filesByTopFolderId: Record<string, RawDriveFile[]>;
  rootDirectFiles: RawDriveFile[];
}

async function collectFolderFilesRecursive(
  accessToken: string,
  startFolderId: string,
  rootFolderId?: string
): Promise<RawDriveFile[]> {
  const collected: RawDriveFile[] = [];
  const visited = new Set<string>(rootFolderId ? [rootFolderId, startFolderId] : [startFolderId]);
  const queue: Array<{ id: string; depth: number }> = [{ id: startFolderId, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = await listFolderChildren(accessToken, current.id);
    for (const child of children) {
      if (child.mimeType === FOLDER_MIME) {
        if (current.depth < 3 && !visited.has(child.id)) {
          visited.add(child.id);
          queue.push({ id: child.id, depth: current.depth + 1 });
        }
      } else if (
        child.mimeType === SHORTCUT_MIME &&
        child.shortcutDetails?.targetId &&
        child.shortcutDetails?.targetMimeType === FOLDER_MIME
      ) {
        if (current.depth < 3 && !visited.has(child.shortcutDetails.targetId)) {
          visited.add(child.shortcutDetails.targetId);
          queue.push({ id: child.shortcutDetails.targetId, depth: current.depth + 1 });
        }
      } else {
        collected.push(child);
      }
    }
  }

  return collected;
}

export async function fetchDriveFolderTree(
  accessToken: string,
  rawFolderIdOrUrl: string,
  customOverrides: Record<string, string> = {},
  fallbackFolderId = DEFAULT_DRIVE_FOLDER_ID
): Promise<DriveFolderTreeResult> {
  const targetId = extractDriveFolderId(rawFolderIdOrUrl, fallbackFolderId);
  const rootFolder = await resolveTargetFolder(accessToken, targetId);
  const rootChildren = await listFolderChildren(accessToken, rootFolder.id);

  const unitSubfolders: DriveFolderInfo[] = [];
  const rootDirectFiles: RawDriveFile[] = [];
  const filesByTopFolderId: Record<string, RawDriveFile[]> = {};

  const folderEntries: Array<{ id: string; name: string; webViewLink: string; modifiedTime?: string }> =
    [];

  const overrideFolderIds = new Set(
    Object.values(customOverrides)
      .map((raw) => parseDriveFolderOverride(raw))
      .filter(Boolean)
  );

  for (const item of rootChildren) {
    if (item.mimeType === FOLDER_MIME) {
      if (
        normUnitText(item.name) === normUnitText(DRIVE_VIDEO_FOLDER_NAME) &&
        !overrideFolderIds.has(item.id)
      ) {
        continue;
      }
      if (
        rootFolder.id !== DEFAULT_PARTY_DRIVE_FOLDER_ID &&
        item.id === DEFAULT_PARTY_DRIVE_FOLDER_ID &&
        !overrideFolderIds.has(item.id)
      ) {
        continue;
      }
      folderEntries.push({
        id: item.id,
        name: item.name,
        webViewLink: item.webViewLink || buildDriveFolderUrl(item.id),
        modifiedTime: item.modifiedTime,
      });
    } else if (
      item.mimeType === SHORTCUT_MIME &&
      item.shortcutDetails?.targetId &&
      item.shortcutDetails?.targetMimeType === FOLDER_MIME
    ) {
      if (
        rootFolder.id !== DEFAULT_PARTY_DRIVE_FOLDER_ID &&
        item.shortcutDetails.targetId === DEFAULT_PARTY_DRIVE_FOLDER_ID &&
        !overrideFolderIds.has(item.shortcutDetails.targetId)
      ) {
        continue;
      }
      folderEntries.push({
        id: item.shortcutDetails.targetId,
        name: item.name,
        webViewLink: buildDriveFolderUrl(item.shortcutDetails.targetId),
        modifiedTime: item.modifiedTime,
      });
    } else {
      rootDirectFiles.push(item);
    }
  }

  for (const sub of folderEntries) {
    unitSubfolders.push(sub);
    filesByTopFolderId[sub.id] = await collectFolderFilesRecursive(
      accessToken,
      sub.id,
      rootFolder.id
    );
  }

  // Also scan any unit-specific Drive folder links outside the root folder
  const seenFolderIds = new Set(unitSubfolders.map((f) => f.id));
  for (const rawOverride of Object.values(customOverrides)) {
    const overrideId = parseDriveFolderOverride(rawOverride);
    if (!overrideId || overrideId === rootFolder.id || seenFolderIds.has(overrideId)) continue;
    try {
      const folderMeta = await resolveTargetFolder(accessToken, overrideId);
      if (seenFolderIds.has(folderMeta.id)) continue;
      seenFolderIds.add(folderMeta.id);
      unitSubfolders.push(folderMeta);
      filesByTopFolderId[folderMeta.id] = await collectFolderFilesRecursive(
        accessToken,
        folderMeta.id,
        rootFolder.id
      );
    } catch {
      // Skip inaccessible custom unit folder without breaking overall sync
    }
  }

  return {
    rootFolder,
    unitSubfolders,
    filesByTopFolderId,
    rootDirectFiles,
  };
}

const UNIT_ALIASES: Record<string, string[]> = {
  'uy ban kiem tra dang uy': [
    'uy ban kiem tra',
    'ubkt dang uy',
    'ubkt dang uy xa',
    'ubkt xa',
    'ubkt',
    'kiem tra dang uy',
    'uy ban kiem tra dang uy xa',
  ],
  'uy ban nhan dan xa': [
    'ubnd xa huong lap',
    'uy ban nhan dan xa huong lap',
    'ubnd xa',
    'uy ban nhan dan',
    'ubnd',
  ],
  'uy ban mttq viet nam xa': [
    'uy ban mttq viet nam xa huong lap',
    'mttq viet nam xa',
    'uy ban mttq',
    'mttq xa',
    'mttq',
    'mat tran to quoc',
    'mat tran xa',
  ],
  'doan tncs ho chi minh xa': [
    'doan tncs ho chi minh xa huong lap',
    'doan thanh nien cong san ho chi minh',
    'doan thanh nien cs hcm',
    'doan tncs ho chi minh',
    'doan tncs',
    'doan thanh nien xa',
    'doan thanh nien',
    'doan xa huong lap',
    'doan xa',
    'bch doan xa',
    'thanh nien',
  ],
  'hoi phu nu': [
    'hoi lien hiep phu nu xa huong lap',
    'hoi lien hiep phu nu xa',
    'hoi lien hiep phu nu',
    'hoi phu nu xa huong lap',
    'hoi phu nu xa',
    'hoi lhpn xa',
    'hoi lhpn',
    'phu nu xa',
    'phu nu',
    'lhpn',
  ],
  'hoi cuu chien binh': [
    'hoi cuu chien binh xa huong lap',
    'hoi cuu chien binh xa',
    'cuu chien binh xa',
    'cuu chien binh',
    'hoi ccb xa',
    'hoi ccb',
    'ccb xa',
    'ccb',
  ],
  'hoi nong dan': [
    'hoi nong dan xa huong lap',
    'hoi nong dan xa',
    'nong dan xa',
    'nong dan',
    'hoi nd xa',
    'hoi nd',
    'hnd',
  ],
  'van phong dang uy': [
    'van phong dang uy xa',
    'vp dang uy xa',
    'vp dang uy',
    'van phong du',
    'vpdu',
  ],
  'ban xay dung dang': [
    'ban xay dung dang xa',
    'xay dung dang',
    'ban xdd',
    'bxdd',
  ],
  'van phong hdnd va ubnd': [
    'van phong hdnd va ubnd xa',
    'van phong hdnd ubnd xa',
    'van phong hdnd ubnd',
    'vp hdnd va ubnd',
    'vp hdnd ubnd',
    'van phong hdnd',
    'van phong ubnd',
    'vp hdnd',
  ],
  'phong kinh te': [
    'phong kinh te xa',
    'phong kt',
    'kinh te xa',
    'kinh te',
  ],
  'phong van hoa xa hoi': [
    'phong van hoa va xa hoi',
    'phong van hoa xa hoi xa',
    'van hoa va xa hoi',
    'van hoa xa hoi',
    'phong vh xh',
    'vh xh',
    'vhxh',
    'phong vhxh',
  ],
  'trung tam pvhcc': [
    'trung tam phuc vu hanh chinh cong xa',
    'trung tam phuc vu hanh chinh cong',
    'phuc vu hanh chinh cong',
    'trung tam hanh chinh cong',
    'pvhcc',
    'bo phan mot cua',
    'mot cua',
    'hcc',
  ],
  'tram y te': [
    'tram y te xa huong lap',
    'tram y te xa',
    'tram y te',
    'y te xa',
    'y te',
    'tyt',
  ],
  'cong an xa': [
    'cong an xa huong lap',
    'cong an xa',
    'cong an',
    'cax',
  ],
  // 18 Tổ chức cơ sở Đảng
  'chi bo thon a xoc cha ly': [
    'thon a xoc cha ly',
    'a xoc cha ly',
    'chi bo a xoc cha ly',
    'chi bo thon a xoc',
    'a xoc',
  ],
  'chi bo thon cuoi tri': [
    'thon cuoi tri',
    'cuoi tri',
    'chi bo cuoi tri',
    'chi bo thon cuoi',
  ],
  'chi bo thon ta rung': [
    'thon ta rung',
    'ta rung',
    'chi bo ta rung',
  ],
  'chi bo thon cu bai': [
    'thon cu bai',
    'cu bai',
    'chi bo cu bai',
  ],
  'chi bo truong mam non huong lap': [
    'truong mam non huong lap',
    'mam non huong lap',
    'mn huong lap',
    'chi bo mam non',
  ],
  'chi bo truong tieu hoc va thcs huong viet': [
    'truong tieu hoc va thcs huong viet',
    'tieu hoc va thcs huong viet',
    'th va thcs huong viet',
    'th thcs huong viet',
    'truong huong viet',
    'huong viet',
  ],
  'chi bo truong ptdt ban tru tieu hoc va thcs huong lap': [
    'truong ptdt ban tru tieu hoc va thcs huong lap',
    'ptdt ban tru tieu hoc va thcs huong lap',
    'ptdtbt tieu hoc va thcs huong lap',
    'ptdtbt th va thcs huong lap',
    'ptdt bt th va thcs huong lap',
    'ptdtbt th thcs huong lap',
    'ptdtbt huong lap',
    'ban tru huong lap',
    'tieu hoc va thcs huong lap',
  ],
  'chi bo van phong dang uy': [
    'van phong dang uy',
    'vp dang uy',
    'vpdu',
  ],
  'chi bo ban xay dung dang': [
    'ban xay dung dang',
    'xay dung dang',
    'bxdd',
  ],
  'chi bo quan su': [
    'chi bo quan su xa',
    'quan su xa',
    'ban chqs',
    'chqs xa',
    'quan su',
  ],
  'chi bo uy ban kiem tra dang uy': [
    'uy ban kiem tra dang uy',
    'ubkt dang uy',
    'uy ban kiem tra',
    'ubkt',
  ],
  'chi bo uy ban mttq viet nam xa': [
    'uy ban mttq viet nam xa',
    'mttq viet nam xa',
    'uy ban mttq',
    'mttq xa',
    'mttq',
    'mat tran to quoc',
  ],
  'chi bo hoi dong nhan dan xa': [
    'hoi dong nhan dan xa',
    'hoi dong nhan dan',
    'hdnd xa',
    'hdnd',
  ],
  'chi bo phong van hoa xa hoi': [
    'phong van hoa xa hoi',
    'van hoa xa hoi',
    'phong vh xh',
    'vh xh',
    'vhxh',
  ],
  'chi bo phong kinh te': [
    'phong kinh te',
    'kinh te',
  ],
  'chi bo tram y te': [
    'tram y te xa',
    'tram y te',
    'y te xa',
    'tyt',
  ],
  'dang bo cong an xa': [
    'chi bo cong an xa',
    'dang bo cong an',
    'cong an xa',
    'cong an',
  ],
  'chi bo van phong hdnd va ubnd': [
    'chi bo van phong hdnd va ubnd xa',
    'van phong hdnd va ubnd xa',
    'van phong hdnd va ubnd',
    'van phong hdnd ubnd',
    'vp hdnd va ubnd',
    'vp hdnd ubnd',
    'van phong hdnd',
  ],
};

export const DEFAULT_UNIT_DRIVE_FOLDERS: Record<
  string,
  { folderId: string; folderName: string }
> = {
  // 15 Đơn vị cấp xã
  'Ủy ban nhân dân xã': {
    folderId: '1vo4AeUsdnJk9qoR9NTbGOFQ6ekID9BEW',
    folderName: 'Ủy ban nhân dân xã',
  },
  'Văn phòng HĐND và UBND': {
    folderId: '167lGVTc7h06SQC9BsZOIzql2JEoH4mVx',
    folderName: 'Văn phòng HĐND và UBND xã',
  },
  'Phòng Kinh tế': {
    folderId: '1ihe_sUgD29VzaO_KeZ7aGMDR8TnpN_9q',
    folderName: 'Phòng Kinh tế',
  },
  'Phòng Văn hóa - Xã hội': {
    folderId: '1HUu0VitZScIKqSH-JcycQ7uIWFYxVn80',
    folderName: 'Phòng Văn hóa - Xã hội',
  },
  'Trung tâm PVHCC': {
    folderId: '1WGXenAiMfpvQ2JSbQNIRH-D9eXJy9iEn',
    folderName: 'Trung tâm PVHCC',
  },
  'Ủy ban MTTQ Việt Nam xã': {
    folderId: '1DWDJxnw48dl_ln_oy5JRkNJCPl-39nfJ',
    folderName: 'Ủy ban MTTQ Việt Nam xã',
  },
  'Đoàn TNCS Hồ Chí Minh xã': {
    folderId: '1zGwdjo9JAyl_cRUXemRirdwuFt__CCdA',
    folderName: 'Đoàn TNCS Hồ Chí Minh xã',
  },
  'Hội Phụ nữ': {
    folderId: '1rxU9I2w-x7WQjgKXRiUCJslWadFZwH07',
    folderName: 'Hội Phụ Nữ',
  },
  'Hội Cựu chiến binh': {
    folderId: '1uTEY61kjJcCq7esheUyxBPJafRXF09BS',
    folderName: 'Hội Cựu chiến binh',
  },
  'Hội Nông dân': {
    folderId: '1hXSZoTRBmTdnazOW-NaVidOY90oaZC0Z',
    folderName: 'Hội Nông dân',
  },
  'Văn phòng Đảng ủy': {
    folderId: '1e3pHgH-nYEYNMACPHR3yzrNkY8-D6pxJ',
    folderName: 'Văn phòng Đảng ủy',
  },
  'Ban Xây dựng Đảng': {
    folderId: '1sACnJnPHPrJ8Bgs6ttRUY0s54pl6d3rC',
    folderName: 'Ban Xây dựng Đảng',
  },
  'Ủy ban kiểm tra Đảng ủy': {
    folderId: '1BxaXtt2p0TeKjHDwMzIPWvDYCGBmp-HG',
    folderName: 'Ủy ban kiểm tra Đảng ủy',
  },
  'Trạm Y tế': {
    folderId: '1ny2wqN198TKACabUR2k-QL7OiqegvXQW',
    folderName: 'Trạm Y tế',
  },
  'Công an xã': {
    folderId: '1sAaSWgB4pdf3PDmwoMi_X8VKuHCXO-7J',
    folderName: 'Công an xã',
  },
  // 18 Tổ chức cơ sở Đảng
  'Chi bộ Thôn A Xóc - Cha Lỳ': {
    folderId: '1MuY2bXD3os7DRB9kmyWCcmzfdFzCLo4-',
    folderName: 'Chi bộ Thôn A Xóc - Cha Lỳ',
  },
  'Chi bộ Thôn Cuôi - Tri': {
    folderId: '1gQ4EO3lZo79L1eHPS7R-sJBrKnaof4Bc',
    folderName: 'Chi bộ thôn Cuôi - Tri',
  },
  'Chi bộ Thôn Tà Rùng': {
    folderId: '1EjHYrOnQtNlYjLN6DblWvN9mrzYxAKBc',
    folderName: 'Chi bộ thôn Tà Rùng',
  },
  'Chi bộ Thôn Cù Bai': {
    folderId: '19U7lgoF2IZOytcXsnh0e-PJp73vDZ09Q',
    folderName: 'Chi bộ Thôn Cù Bai',
  },
  'Chi bộ Trường Mầm non Hướng Lập': {
    folderId: '1iumqJ_sxO0T7pq1O1lkMTMEZEXkEHyDb',
    folderName: 'Chi bộ Trường Mầm non Hướng Lập',
  },
  'Chi bộ Trường Tiểu học và THCS Hướng Việt': {
    folderId: '1smmIdx1E6zMKg2nIDxKfKPZ5xTgFJjwb',
    folderName: 'Chi bộ Trường Tiểu học và THCS Hướng Việt',
  },
  'Chi bộ Trường PTDT bán trú, Tiểu học và THCS Hướng Lập': {
    folderId: '1xtBlGQnVjNMdbpNfh3uL2AjXYMN0BcJu',
    folderName: 'Chi bộ Trường PTDT bán trú Tiểu học và THCS Hướng Lập',
  },
  'Chi bộ Văn phòng Đảng ủy': {
    folderId: '1MdvKSowNQJ_WcMh1am17XReng1RBJePL',
    folderName: 'Chi bộ Văn phòng Đảng ủy',
  },
  'Chi bộ Ban Xây dựng Đảng': {
    folderId: '16ca5DdCv575WR_aX1zx8XKKucok4TrjA',
    folderName: 'Chi bộ Ban Xây dựng Đảng',
  },
  'Chi bộ quân sự': {
    folderId: '1bWPUFFl9jLekwLesRduXGhqSkoD-daW6',
    folderName: 'Chi bộ quân sự',
  },
  'Chi bộ Ủy ban kiểm tra Đảng ủy': {
    folderId: '1Fmd2adFcAaagpLh4kPlOVwPI8G1yw2zm',
    folderName: 'Chi bộ Ủy ban kiểm tra Đảng ủy',
  },
  'Chi bộ Ủy ban MTTQ Việt Nam xã': {
    folderId: '1bzdrfjZPPq9yRUVbzgwfaCnnx-9HqPzF',
    folderName: 'Chi bộ Ủy ban MTTQ Việt Nam xã',
  },
  'Chi bộ Hội đồng nhân dân xã': {
    folderId: '1ChytdXoz2BhGERUpMsmvNj83pEV9gaRv',
    folderName: 'Chi bộ Hội đồng nhân dân xã',
  },
  'Chi bộ Phòng Văn hóa - Xã hội': {
    folderId: '1NM5TjEWeTPk3dybhSTihEgrUx3Gd7ZmJ',
    folderName: 'Chi bộ Phòng Văn hóa - Xã hội',
  },
  'Chi bộ Phòng Kinh tế': {
    folderId: '1YTGDVicFwK6ziXFTb75yFqJXkRU_OvEy',
    folderName: 'Chi bộ Phòng Kinh tế',
  },
  'Chi bộ Trạm Y tế': {
    folderId: '1aokpphvSLvBePGaLsHWiJ75Eh2YgeyFn',
    folderName: 'Chi bộ Trạm Y tế',
  },
  'Đảng bộ Công an xã': {
    folderId: '15NJvsw8lD0gml4BPCVzRDVAyqhlTLcsi',
    folderName: 'Đảng bộ Công an xã',
  },
  'Chi bộ Văn phòng HĐND và UBND': {
    folderId: '1JJMNbqYtQsIWPAb7InY4SUZ4CqJ1hWwu',
    folderName: 'Chi bộ Văn phòng HĐND và UBND xã',
  },
};

function normUnitText(s: string): string {
  return boDau(s)
    .replace(/[_\-.,/()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripUnitPrefix(normText: string): string {
  return normText
    .replace(/^(?:\d+\s*)+/, '')
    .replace(/^(?:chi bo|dang bo)\s+/, '')
    .trim();
}

function passesMutualExclusionGuard(candidateNorm: string, targetNorm: string): boolean {
  if (targetNorm === 'uy ban nhan dan xa') {
    if (candidateNorm.includes('van phong') || candidateNorm.includes('hdnd')) return false;
  }
  if (targetNorm === 'van phong hdnd va ubnd') {
    if (candidateNorm.includes('dang uy')) return false;
  }
  if (targetNorm === 'van phong dang uy' || targetNorm === 'chi bo van phong dang uy') {
    if (candidateNorm.includes('hdnd') || candidateNorm.includes('ubnd')) return false;
  }
  if (targetNorm === 'chi bo hoi dong nhan dan xa') {
    if (candidateNorm.includes('van phong') || candidateNorm.includes('ubnd')) return false;
  }
  if (targetNorm === 'chi bo truong mam non huong lap') {
    if (
      candidateNorm.includes('tieu hoc') ||
      candidateNorm.includes('thcs') ||
      candidateNorm.includes('ptdt')
    ) {
      return false;
    }
  }
  if (targetNorm === 'tram y te' || targetNorm === 'cong an xa') {
    if (candidateNorm.startsWith('chi bo ') || candidateNorm.startsWith('dang bo ')) {
      return false;
    }
  }
  if (targetNorm === 'chi bo tram y te' && candidateNorm === 'tram y te') {
    return false;
  }
  if (targetNorm === 'dang bo cong an xa' && candidateNorm === 'cong an xa') {
    return false;
  }
  return true;
}

function matchesAliasList(candidateNorm: string, targetNorm: string, aliases: string[]): boolean {
  if (!passesMutualExclusionGuard(candidateNorm, targetNorm)) return false;
  if (targetNorm === 'van phong dang uy' || targetNorm === 'chi bo van phong dang uy') {
    if (candidateNorm === 'van phong') return true;
  }
  return aliases.some((alias) => candidateNorm === alias || candidateNorm.includes(alias));
}

function scoreUnitFolderMatch(candidateName: string, targetUnitName: string): number {
  const fn = normUnitText(candidateName);
  const tn = normUnitText(targetUnitName);
  if (!fn || !tn || !passesMutualExclusionGuard(fn, tn)) return 0;

  if (fn === tn) return 100;

  const fnCore = stripUnitPrefix(fn);
  const tnCore = stripUnitPrefix(tn);
  if (fnCore && tnCore && fnCore === tnCore) return 95;

  const aliases = UNIT_ALIASES[tn] || [];
  if (aliases.some((a) => fn === a || fnCore === a)) return 90;

  if (fn.includes(tn) || (tn.length >= 8 && tn.includes(fn) && fn.length >= 6)) {
    return 80;
  }

  if (
    fnCore &&
    tnCore &&
    ((tnCore.length >= 5 && fnCore.includes(tnCore)) ||
      (fnCore.length >= 6 && tnCore.includes(fnCore)))
  ) {
    return 70;
  }

  if (matchesAliasList(fn, tn, aliases)) {
    return 60;
  }

  return 0;
}

export function matchUnitToFolder(
  unitName: string,
  subfolders: DriveFolderInfo[],
  customOverrides: Record<string, string> = {}
): { folder: DriveFolderInfo | null; matchType: 'auto' | 'manual' | 'unlinked' } {
  const manualId = parseDriveFolderOverride(customOverrides[unitName]);
  if (manualId) {
    const manualFolder = subfolders.find((f) => f.id === manualId);
    if (manualFolder) return { folder: manualFolder, matchType: 'manual' };
  }

  let bestFolder: DriveFolderInfo | null = null;
  let bestScore = 0;
  for (const folder of subfolders) {
    const score = scoreUnitFolderMatch(folder.name, unitName);
    if (score > bestScore) {
      bestScore = score;
      bestFolder = folder;
    }
  }
  if (bestFolder && bestScore > 0) {
    return { folder: bestFolder, matchType: 'auto' };
  }

  const def = DEFAULT_UNIT_DRIVE_FOLDERS[unitName];
  if (def) {
    const defaultFolder = subfolders.find((f) => f.id === def.folderId);
    if (defaultFolder) return { folder: defaultFolder, matchType: 'auto' };
  }

  return { folder: null, matchType: 'unlinked' };
}

export function buildEffectiveUnitMappings(
  unitNames: string[],
  savedMappings: UnitDriveMapping[] = [],
  customOverrides: Record<string, string> = {},
  discoveredFolders: DriveFolderInfo[] = []
): UnitDriveMapping[] {
  const savedByUnit = new Map<string, UnitDriveMapping>();
  for (const m of savedMappings) {
    if (m.unitName) savedByUnit.set(m.unitName, m);
  }
  const folderById = new Map<string, DriveFolderInfo>();
  for (const f of discoveredFolders) {
    if (f.id) folderById.set(f.id, f);
  }

  return unitNames.map((unitName) => {
    const overrideId = parseDriveFolderOverride(customOverrides[unitName]);
    const saved = savedByUnit.get(unitName);

    if (overrideId) {
      if (saved && saved.folderId === overrideId) {
        return {
          ...saved,
          matchType: 'manual',
          folderUrl: saved.folderUrl || buildDriveFolderUrl(overrideId),
        };
      }
      const discovered = folderById.get(overrideId);
      return {
        unitName,
        folderId: overrideId,
        folderName: discovered?.name || `Thư mục Drive (${unitName})`,
        folderUrl: discovered?.webViewLink || buildDriveFolderUrl(overrideId),
        fileCount: 0,
        matchedCount: 0,
        matchType: 'manual',
      };
    }

    if (saved && saved.folderId && saved.matchType !== 'unlinked') {
      return {
        ...saved,
        folderUrl: saved.folderUrl || buildDriveFolderUrl(saved.folderId),
      };
    }

    const defaultFolder = DEFAULT_UNIT_DRIVE_FOLDERS[unitName];
    if (defaultFolder) {
      return {
        unitName,
        folderId: defaultFolder.folderId,
        folderName: defaultFolder.folderName,
        folderUrl: buildDriveFolderUrl(defaultFolder.folderId),
        fileCount: saved?.fileCount || 0,
        matchedCount: saved?.matchedCount || 0,
        matchType: 'auto',
      };
    }

    return {
      unitName,
      folderId: '',
      folderName: '',
      folderUrl: '',
      fileCount: 0,
      matchedCount: 0,
      matchType: 'unlinked',
    };
  });
}

function normCode(s: string): string {
  return s
    .trim()
    .toUpperCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-');
}

export function extractTaskCodeFromFilename(filename: string, knownCodes: string[]): string {
  const baseName = filename.replace(/\.[^/.]+$/, '').trim();
  const baseNorm = normCode(baseName);

  // 1. Match against existing known task codes (longest first to avoid NV-1 matching NV-10)
  const sortedKnown = [...new Set(knownCodes.filter(Boolean))].sort(
    (a, b) => b.length - a.length
  );
  for (const code of sortedKnown) {
    const cNorm = normCode(code);
    const escaped = cNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^A-Z0-9])${escaped}(?:$|[^A-Z0-9])`, 'i');
    if (re.test(baseNorm) || re.test(baseName)) {
      return code.trim().toUpperCase();
    }
  }

  // 2. Match standard NV-* task code patterns (e.g., NV-BT-146, NV-UBKT-01, NV-01)
  const nvMatch = /(?:^|[^A-Z0-9])(NV[-_][A-ZĐ0-9]{1,12}(?:[-_][A-ZĐ0-9]{1,12})*)(?=$|[^A-Z0-9])/i.exec(
    baseName
  );
  if (nvMatch) {
    return normCode(nvMatch[1]);
  }

  // 3. Match leading code token before underscore (e.g., MA01_Bao_cao.pdf or UBKT-01_...)
  const parts = baseName.split('_').map((p) => p.trim());
  if (parts.length >= 2 && /^[A-ZĐ]{2,8}[-_]\d{1,5}$/i.test(parts[0])) {
    return normCode(parts[0]);
  }

  return '';
}

export function extractDocMetaFromFilename(
  filename: string,
  modifiedTime?: string
): { docSymbol: string; docDate: string; filenameDate: string } {
  const baseName = filename.replace(/\.[^/.]+$/, '').trim();

  let filenameDate = '';
  const dmyMatch = /(?:^|[^\d])(\d{1,2})[.\-/](\d{1,2})[.\-/](20\d{2})(?:$|[^\d])/.exec(
    baseName
  );
  if (dmyMatch) {
    const iso = `${dmyMatch[3]}-${p2(dmyMatch[2])}-${p2(dmyMatch[1])}`;
    if (hopLeISO(iso)) filenameDate = iso;
  } else {
    const ymdMatch = /(?:^|[^\d])(20\d{2})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:$|[^\d])/.exec(
      baseName
    );
    if (ymdMatch) {
      const iso = `${ymdMatch[1]}-${p2(ymdMatch[2])}-${p2(ymdMatch[3])}`;
      if (hopLeISO(iso)) filenameDate = iso;
    }
  }

  let docDate = filenameDate;
  if (!docDate && modifiedTime) {
    const fallback = modifiedTime.slice(0, 10);
    if (hopLeISO(fallback)) docDate = fallback;
  }

  let docSymbol = '';
  const parts = baseName
    .split('_')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const candidate = parts[1];
    if (!/^\d{1,2}[.\-/]\d{1,2}[.\-/]20\d{2}$/.test(candidate)) {
      docSymbol = candidate;
    }
  }

  return { docSymbol, docDate, filenameDate };
}

export interface ApplyDriveSyncInput {
  tree: DriveFolderTreeResult;
  tasks: Task[];
  unitNames: string[];
  customOverrides: Record<string, string>;
  autoCreateMissingTasks: boolean;
  analysisResults?: Record<string, DriveDocumentAnalysisResult>;
  analysisErrors?: Record<string, string>;
}

export interface ApplyDriveSyncOutput {
  updatedTasks: Task[];
  mappings: UnitDriveMapping[];
  scannedFiles: DriveScannedFile[];
  summary: DriveSyncSummary;
}

export function applyDriveSync({
  tree,
  tasks,
  unitNames,
  customOverrides,
  autoCreateMissingTasks,
  analysisResults = {},
  analysisErrors = {},
}: ApplyDriveSyncInput): ApplyDriveSyncOutput {
  const nowISO = new Date().toISOString();
  const knownCodes = tasks.map((t) => t.ma).filter(Boolean);

  // Clone tasks safely for immutable update
  const nextTasks: Task[] = tasks.map((t) => ({
    ...t,
    lichSu: Array.isArray(t.lichSu) ? [...t.lichSu] : [],
    minhChung: Array.isArray(t.minhChung) ? [...t.minhChung] : [],
  }));

  const mappings: UnitDriveMapping[] = [];
  const scannedFiles: DriveScannedFile[] = [];
  const mappedFolderIds = new Set<string>();

  const updatedTaskIds = new Set<string>();
  let createdTaskCount = 0;

  const processFile = (
    raw: RawDriveFile,
    unitName: string,
    folderId: string,
    folderName: string
  ): boolean => {
    const modifiedTime = raw.modifiedTime || nowISO;
    const cacheKey = analysisCacheKey(raw.id, modifiedTime);
    const analysis = analysisResults[cacheKey] || analysisResults[raw.id];
    const analysisError = analysisErrors[cacheKey] || analysisErrors[raw.id];

    const codeFromName = extractTaskCodeFromFilename(raw.name, knownCodes);
    const extractedCode =
      codeFromName || (analysis?.taskCode ? normCode(analysis.taskCode) : '');

    const { docSymbol: nameSymbol, docDate: fallbackDate, filenameDate } =
      extractDocMetaFromFilename(raw.name, raw.modifiedTime);

    const docSymbol = nameSymbol || analysis?.docSymbol || '';
    let docDate = fallbackDate;
    let dateSource: 'document' | 'filename' | 'modifiedTime' | undefined = filenameDate
      ? 'filename'
      : fallbackDate
        ? 'modifiedTime'
        : undefined;

    if (analysis?.docDate && hopLeISO(analysis.docDate)) {
      docDate = analysis.docDate;
      dateSource = 'document';
    }

    const webViewLink =
      raw.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(raw.id)}/view`;

    // Find matching task(s): prefer task whose donVi/phoiHop matches unitName, else match by code
    const normalizedCode = extractedCode ? normCode(extractedCode) : '';
    let matchedTask: Task | undefined;

    if (normalizedCode) {
      const codeMatches = nextTasks.filter((t) => normCode(t.ma) === normalizedCode);
      if (codeMatches.length > 0) {
        matchedTask =
          codeMatches.find(
            (t) =>
              unitName &&
              [...tachDV(t.donVi), ...tachDV(t.phoiHop)].some((o) =>
                unitMatchesTaskOwner(o, unitName)
              )
          ) || codeMatches[0];
      } else if (autoCreateMissingTasks && unitName) {
        const newDeadline =
          analysis?.extractedDeadline && hopLeISO(analysis.extractedDeadline)
            ? analysis.extractedDeadline
            : undefined;
        const newTask: Task = {
          id: `drive-${normalizedCode}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ma: extractedCode,
          nguon: 'Thường trực Đảng ủy',
          vanBan: docSymbol || 'Minh chứng Google Drive',
          linhVuc: '',
          noiDung:
            analysis?.summary ||
            `Nhiệm vụ ${extractedCode} (tự động ghi nhận từ minh chứng Google Drive: ${raw.name})`,
          donVi: unitName,
          han: newDeadline,
          hanGoc: newDeadline ? ngayVN(newDeadline) : undefined,
          trangThai: 'Đang thực hiện',
          tienDo: 0,
          ketQua: '',
          ghiChu: '',
          lichSu: [],
          minhChung: [],
          taoLuc: raw.createdTime || modifiedTime,
          capNhat: modifiedTime,
        };
        nextTasks.push(newTask);
        knownCodes.push(newTask.ma);
        matchedTask = newTask;
        createdTaskCount++;
      }
    }

    if (matchedTask) {
      const evidence: DriveEvidenceItem = {
        fileId: raw.id,
        name: raw.name,
        mimeType: raw.mimeType,
        webViewLink,
        modifiedTime,
        createdTime: raw.createdTime,
        folderId,
        folderName,
        unitName: unitName || matchedTask.donVi || folderName,
        extractedCode,
        docSymbol: docSymbol || undefined,
        docDate: docDate || undefined,
        dateSource,
        docDateRaw: analysis?.docDateRaw || undefined,
        extractedDeadline: analysis?.extractedDeadline || undefined,
        aiSummary: analysis?.summary || undefined,
        keyResults: analysis?.keyResults || undefined,
        documentRole: analysis?.documentRole || undefined,
        analyzedAt: analysis?.analyzedAt || undefined,
        analysisError: analysisError || undefined,
        syncedAt: nowISO,
      };

      const existingList = matchedTask.minhChung || [];
      const existingIdx = existingList.findIndex((m) => m.fileId === raw.id);
      const prevEvidence = existingIdx >= 0 ? existingList[existingIdx] : undefined;
      const isNewOrModified =
        existingIdx === -1 || prevEvidence?.modifiedTime !== modifiedTime;
      const analysisUpdatedDate = Boolean(
        analysis?.docDate && prevEvidence?.docDate !== analysis.docDate
      );
      const analysisUpdatedMetrics = Boolean(
        analysis?.keyResults && prevEvidence?.keyResults !== analysis.keyResults
      );

      if (existingIdx === -1) {
        existingList.push(evidence);
      } else {
        existingList[existingIdx] = evidence;
      }
      matchedTask.minhChung = existingList;

      if (!matchedTask.han && analysis?.extractedDeadline && hopLeISO(analysis.extractedDeadline)) {
        matchedTask.han = analysis.extractedDeadline;
        matchedTask.hanGoc = ngayVN(analysis.extractedDeadline);
        updatedTaskIds.add(matchedTask.id);
      }

      // Compute latest document issue date across evidences
      const docIssuedDates = existingList
        .filter((m) => m.dateSource === 'document' && hopLeISO(m.docDate))
        .map((m) => m.docDate!)
        .sort();
      const anyDates = existingList
        .map((m) => m.docDate || '')
        .filter((d) => hopLeISO(d))
        .sort();
      const latestBanHanh = docIssuedDates.pop() || anyDates.pop() || '';
      if (latestBanHanh && matchedTask.ngayBanHanh !== latestBanHanh) {
        matchedTask.ngayBanHanh = latestBanHanh;
        updatedTaskIds.add(matchedTask.id);
      }

      const prevStatus = matchedTask.trangThai || 'Đang thực hiện';
      if (
        isNewOrModified ||
        prevStatus !== 'Đã hoàn thành' ||
        analysisUpdatedDate ||
        analysisUpdatedMetrics
      ) {
        const labelUnit = unitName || folderName;
        const dateNote = docDate ? ngayVN(docDate) : '';
        const deadlineEval =
          matchedTask.han && hopLeISO(matchedTask.han) && docDate && hopLeISO(docDate)
            ? docDate > matchedTask.han
              ? ` · Trễ hạn ${Math.max(1, diffDaysISO(docDate, matchedTask.han))} ngày`
              : ' · Đúng hạn'
            : '';
        const sourceTag = dateSource === 'document' ? 'ngày ban hành VB' : '';
        const metricsNote = analysis?.keyResults || analysis?.summary || '';
        const summaryHeader = `[Minh chứng Drive · ${labelUnit}] ${raw.name}${
          dateNote ? ` (${sourceTag ? `${sourceTag}: ` : ''}${dateNote}${deadlineEval})` : ''
        }`;
        const summaryLine = metricsNote ? `${summaryHeader}\n${metricsNote}` : summaryHeader;

        const currentResult = String(matchedTask.ketQua || '').trim();
        if (!currentResult.includes(raw.name)) {
          matchedTask.ketQua = currentResult ? `${currentResult}\n${summaryLine}` : summaryLine;
        } else if (analysisUpdatedDate || analysisUpdatedMetrics) {
          // Replace older summary block for the same file with newly detected date/metrics
          const lines = currentResult.split('\n');
          const nextLines: string[] = [];
          let skippingOldBlock = false;
          for (const line of lines) {
            if (line.startsWith('[Minh chứng Drive') && line.includes(raw.name)) {
              nextLines.push(summaryLine);
              skippingOldBlock = true;
              continue;
            }
            if (skippingOldBlock) {
              if (line.startsWith('[Minh chứng')) {
                skippingOldBlock = false;
                nextLines.push(line);
              }
              continue;
            }
            nextLines.push(line);
          }
          matchedTask.ketQua = nextLines.join('\n').trim();
        }

        const history = matchedTask.lichSu || [];
        const alreadyLogged = history.some(
          (h) => h.nd && h.nd.includes(raw.name) && h.tt === 'Đã hoàn thành'
        );
        if (!alreadyLogged) {
          const item: TaskHistoryItem = {
            luc: modifiedTime,
            tt: 'Đã hoàn thành',
            ttCu: prevStatus !== 'Đã hoàn thành' ? prevStatus : undefined,
            td: 100,
            vb: docSymbol || `Drive: ${raw.name}`,
            nd: `Tự động cập nhật minh chứng từ Google Drive (${labelUnit}): ${raw.name}${
              dateNote ? ` — ban hành ${dateNote}${deadlineEval}` : ''
            }`,
          };
          history.push(item);
          matchedTask.lichSu = history;
        }

        matchedTask.trangThai = 'Đã hoàn thành';
        matchedTask.tienDo = 100;
        if (!matchedTask.capNhat || modifiedTime > matchedTask.capNhat) {
          matchedTask.capNhat = modifiedTime;
        }
        updatedTaskIds.add(matchedTask.id);
      }

      scannedFiles.push({
        fileId: raw.id,
        name: raw.name,
        mimeType: raw.mimeType,
        webViewLink,
        modifiedTime,
        createdTime: raw.createdTime,
        folderId,
        folderName,
        unitName: unitName || matchedTask.donVi || folderName,
        extractedCode,
        docSymbol: docSymbol || undefined,
        docDate: docDate || undefined,
        dateSource,
        docDateRaw: analysis?.docDateRaw || undefined,
        extractedDeadline: analysis?.extractedDeadline || undefined,
        aiSummary: analysis?.summary || undefined,
        keyResults: analysis?.keyResults || undefined,
        documentRole: analysis?.documentRole || undefined,
        analyzedAt: analysis?.analyzedAt || undefined,
        analysisError: analysisError || undefined,
        matchedTaskId: matchedTask.id,
        matchedTaskMa: matchedTask.ma,
        status: 'matched',
      });
      return true;
    }

    scannedFiles.push({
      fileId: raw.id,
      name: raw.name,
      mimeType: raw.mimeType,
      webViewLink,
      modifiedTime,
      createdTime: raw.createdTime,
      folderId,
      folderName,
      unitName: unitName || folderName,
      extractedCode,
      docSymbol: docSymbol || undefined,
      docDate: docDate || undefined,
      dateSource,
      docDateRaw: analysis?.docDateRaw || undefined,
      extractedDeadline: analysis?.extractedDeadline || undefined,
      aiSummary: analysis?.summary || undefined,
      keyResults: analysis?.keyResults || undefined,
      documentRole: analysis?.documentRole || undefined,
      analyzedAt: analysis?.analyzedAt || undefined,
      analysisError: analysisError || undefined,
      status: 'unmatched',
    });
    return false;
  };

  // 1. Process mapped units
  for (const unitName of unitNames) {
    const { folder, matchType } = matchUnitToFolder(
      unitName,
      tree.unitSubfolders,
      customOverrides
    );

    if (folder) {
      mappedFolderIds.add(folder.id);
      const files = tree.filesByTopFolderId[folder.id] || [];
      let matchedCount = 0;
      for (const f of files) {
        if (processFile(f, unitName, folder.id, folder.name)) {
          matchedCount++;
        }
      }
      mappings.push({
        unitName,
        folderId: folder.id,
        folderName: folder.name,
        folderUrl: folder.webViewLink,
        fileCount: files.length,
        matchedCount,
        matchType,
      });
    } else {
      mappings.push({
        unitName,
        folderId: '',
        folderName: '',
        folderUrl: '',
        fileCount: 0,
        matchedCount: 0,
        matchType: 'unlinked',
      });
    }
  }

  // 2. Process any remaining unmapped subfolders in root Drive folder
  for (const folder of tree.unitSubfolders) {
    if (mappedFolderIds.has(folder.id)) continue;
    const files = tree.filesByTopFolderId[folder.id] || [];
    for (const f of files) {
      processFile(f, folder.name, folder.id, folder.name);
    }
  }

  // 3. Process direct files in root Drive folder (fallback if any)
  for (const f of tree.rootDirectFiles) {
    processFile(f, '', tree.rootFolder.id, tree.rootFolder.name);
  }

  const matchedFiles = scannedFiles.filter((f) => f.status === 'matched').length;

  return {
    updatedTasks: nextTasks,
    mappings,
    scannedFiles,
    summary: {
      rootFolderId: tree.rootFolder.id,
      rootFolderName: tree.rootFolder.name,
      rootFolderUrl: tree.rootFolder.webViewLink,
      lastSyncedAt: nowISO,
      totalSubfolders: tree.unitSubfolders.length,
      linkedUnits: mappings.filter((m) => m.matchType !== 'unlinked').length,
      totalFiles: scannedFiles.length,
      matchedFiles,
      updatedTasks: updatedTaskIds.size,
      createdTasks: createdTaskCount,
      unmatchedFiles: scannedFiles.length - matchedFiles,
    },
  };
}

export function unitNamesMatch(ownerName: string, unitName: string): boolean {
  const on = normUnitText(ownerName);
  const un = normUnitText(unitName);
  if (!on || !un || !passesMutualExclusionGuard(on, un)) return false;
  if (on === un) return true;
  const onCore = stripUnitPrefix(on);
  const unCore = stripUnitPrefix(un);
  if (onCore && unCore && onCore === unCore) return true;
  if (on.includes(un) || (un.length >= 8 && un.includes(on) && on.length >= 6)) return true;
  const aliases = UNIT_ALIASES[un] || [];
  return matchesAliasList(on, un, aliases);
}

export function unitMatchesTaskOwner(ownerName: string, unitName: string): boolean {
  const on = normUnitText(ownerName);
  const un = normUnitText(unitName);
  if (!on || !un) return false;

  if (
    on === normUnitText(COLLECTIVE_PARTY_ORG_UNIT) ||
    on === 'cac to chuc co so dang'
  ) {
    return PARTY_ORG_NAMES.some((p) => normUnitText(p) === un);
  }

  if (
    on === normUnitText(COLLECTIVE_PARTY_ADVISORY_UNIT) ||
    on === 'co quan tham muu giup viec dang uy' ||
    on === 'co quan tham muu giup viec dang uy xa'
  ) {
    return PARTY_ADVISORY_UNIT_NAMES.some((p) => normUnitText(p) === un);
  }

  if (
    on === normUnitText(COLLECTIVE_FRONT_MASS_ORG_UNIT) ||
    on === 'uy ban mttq viet nam va cac to chuc chinh tri xa hoi' ||
    on === 'mttq va cac to chuc chinh tri xa hoi xa'
  ) {
    return FRONT_MASS_ORG_UNIT_NAMES.some((p) => normUnitText(p) === un);
  }

  const ownerIsPartyCell = on.startsWith('chi bo ') || on.startsWith('dang bo ');
  const unitIsPartyCell = un.startsWith('chi bo ') || un.startsWith('dang bo ');
  if (
    unitIsPartyCell &&
    !ownerIsPartyCell &&
    DEFAULT_COMMUNE_UNIT_NAMES.some((d) => normUnitText(d) === on)
  ) {
    return false;
  }
  if (
    ownerIsPartyCell &&
    !unitIsPartyCell &&
    DEFAULT_COMMUNE_UNIT_NAMES.some((d) => normUnitText(d) === un)
  ) {
    return false;
  }

  return unitNamesMatch(ownerName, unitName);
}

/**
 * Recompute CommuneDataset dynamically from base unit definitions + current tasks & Drive evidence.
 * If no tasks are assigned to any unit yet, preserves the baseline zeroed rows from baseData.
 */
export function computeLiveCommuneDataset(
  baseData: CommuneDataset | null,
  tasks: Task[]
): CommuneDataset | null {
  if (!baseData || !Array.isArray(baseData.rows)) return null;
  if (!tasks.length) return baseData;

  const todayISO = isoHomNay();
  const nv: Record<string, [string, string]> = { ...(baseData.nv || {}) };
  const ds: Record<string, CommuneTaskDetail> = {};

  for (const t of tasks) {
    const taskKey = (t.ma || '').trim() || t.id;
    if (taskKey) {
      nv[taskKey] = [t.noiDung || taskKey, t.han || ''];
    }
  }

  const computedRows: CommuneRow[] = baseData.rows.map((baseRow) => {
    const unitTasks = tasks.filter((t) => {
      const owners = [...tachDV(t.donVi), ...tachDV(t.phoiHop)];
      return owners.some((o) => unitMatchesTaskOwner(o, baseRow.xa));
    });

    if (!unitTasks.length) {
      const baseDetail = (baseData.ds || {})[baseRow.xa];
      ds[baseRow.xa] = {
        ht: Array.isArray(baseDetail?.ht) ? baseDetail.ht : [],
        tre: Array.isArray(baseDetail?.tre) ? baseDetail.tre : [],
        dth: Array.isArray(baseDetail?.dth) ? baseDetail.dth : [],
        qh: Array.isArray(baseDetail?.qh) ? baseDetail.qh : [],
        tn: baseDetail?.tn,
        qn: baseDetail?.qn,
      };
      return baseRow;
    }

    const detail: CommuneTaskDetail = { ht: [], tre: [], dth: [], qh: [], tn: {}, qn: {} };
    let ht = 0;
    let ht_tre = 0;
    let dth = 0;
    let qh = 0;
    let tre_ngay = 0;
    let qh_ngay = 0;
    let latePenaltyTasks = 0;
    let overduePenaltyTasks = 0;

    for (const t of unitTasks) {
      const ma = (t.ma || '').trim() || t.id;
      const st = tinhTrang(t);
      const unitEvidences = (t.minhChung || []).filter(
        (m) => !m.unitName || unitNamesMatch(m.unitName, baseRow.xa)
      );
      const docIssuedDate = unitEvidences
        .filter((m) => m.dateSource === 'document' && hopLeISO(m.docDate))
        .map((m) => m.docDate!)
        .sort()
        .pop();
      const evidenceDocDate = unitEvidences
        .map((m) => m.docDate || '')
        .filter((d) => hopLeISO(d))
        .sort()
        .pop();
      const explicitTaskDate = t.ngayBanHanh && hopLeISO(t.ngayBanHanh) ? t.ngayBanHanh : '';
      const uploadedDate = unitEvidences
        .map((m) => m.modifiedTime?.slice(0, 10) || '')
        .filter((d) => hopLeISO(d))
        .sort()
        .pop();
      const localEvDate =
        t.minhChungFile?.uploadedAt && hopLeISO(t.minhChungFile.uploadedAt.slice(0, 10))
          ? t.minhChungFile.uploadedAt.slice(0, 10)
          : '';
      const latestEvDate =
        docIssuedDate || evidenceDocDate || explicitTaskDate || uploadedDate || localEvDate || '';

      if (st.k === 'xong') {
        if (t.han && hopLeISO(t.han) && latestEvDate && latestEvDate > t.han) {
          const daysLate = Math.max(1, diffDaysISO(latestEvDate, t.han));
          ht_tre++;
          tre_ngay += daysLate;
          detail.tre.push(ma);
          if (detail.tn) detail.tn[ma] = daysLate;
          latePenaltyTasks += 2 + daysLate / 10;
        } else {
          ht++;
          detail.ht.push(ma);
        }
      } else if (st.k === 'quahan') {
        const daysOver = t.han && hopLeISO(t.han) ? Math.max(1, diffDaysISO(todayISO, t.han)) : 1;
        qh++;
        qh_ngay += daysOver;
        detail.qh.push(ma);
        if (detail.qn) detail.qn[ma] = daysOver;
        overduePenaltyTasks += 3 + daysOver / 10;
      } else {
        dth++;
        detail.dth.push(ma);
      }
    }

    const giao = unitTasks.length;
    const totalDone = ht + ht_tre;
    const tlRaw = giao > 0 ? (totalDone / giao) * 100 : 0;
    const truTreRaw = giao > 0 ? (latePenaltyTasks / giao) * 100 : 0;
    const truQhRaw = giao > 0 ? (overduePenaltyTasks / giao) * 100 : 0;
    const rawDiem = giao > 0 ? tlRaw - truTreRaw - truQhRaw : 0;

    const diem = Math.round(rawDiem * 10) / 10;
    const tru_tre = Math.round(truTreRaw * 10) / 10;
    const tru_qh = Math.round(truQhRaw * 10) / 10;
    const tl = Math.round(tlRaw * 10) / 10;
    const xep_loai = tlRaw >= 70 && qh < 3 ? 'Tốt' : tlRaw >= 50 ? 'Khá' : 'Cần cố gắng';

    ds[baseRow.xa] = detail;

    return {
      ...baseRow,
      giao,
      ht: totalDone,
      ht_tre,
      dth,
      qh,
      tl,
      diem,
      tru_tre,
      tru_qh,
      qh_ngay,
      tre_ngay,
      xep_loai,
    };
  });

  // Sort by diem desc, qh asc, ht_tre asc, giao desc
  const ranked = [...computedRows].sort((a, b) => {
    if (a.giao === 0 && b.giao === 0) return a.hang - b.hang;
    if (a.giao === 0) return 1;
    if (b.giao === 0) return -1;
    return (
      b.diem - a.diem ||
      a.qh - b.qh ||
      a.ht_tre - b.ht_tre ||
      b.giao - a.giao ||
      a.xa.localeCompare(b.xa, 'vi')
    );
  });

  // Assign ranks with đồng hạng when (diem, qh, ht_tre, giao) are all equal
  ranked.forEach((row, idx) => {
    if (idx === 0) {
      row.hang = 1;
      return;
    }
    const prev = ranked[idx - 1];
    const tied =
      row.giao === 0 && prev.giao === 0
        ? true
        : row.diem === prev.diem &&
          row.qh === prev.qh &&
          row.ht_tre === prev.ht_tre &&
          row.giao === prev.giao;
    row.hang = tied ? prev.hang : idx + 1;
  });

  return {
    moc: `${p2(new Date().getDate())}/${p2(new Date().getMonth() + 1)}/${new Date().getFullYear()}`,
    rows: ranked,
    nv,
    ds,
  };
}

function buildDriveVideoFileName(title: string, originalFileName: string): string {
  const extMatch = /(\.[a-zA-Z0-9]{2,5})$/.exec(originalFileName || '');
  const ext = extMatch ? extMatch[1].toLowerCase() : '.mp4';
  const cleanTitle = String(title || '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base =
    cleanTitle ||
    String(originalFileName || 'video')
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ')
      .trim() ||
    `Video_${Date.now()}`;
  const trimmedBase = base.slice(0, 140);
  if (trimmedBase.toLowerCase().endsWith(ext)) {
    return trimmedBase;
  }
  return `${trimmedBase}${ext}`;
}

export async function ensureDriveVideoFolder(
  accessToken: string,
  rootFolderUrlOrId: string = DEFAULT_DRIVE_FOLDER_URL
): Promise<DriveVideoFolderInfo> {
  const rootId = extractDriveFolderId(rootFolderUrlOrId, DEFAULT_DRIVE_FOLDER_ID);
  const rootFolder = await resolveTargetFolder(accessToken, rootId);
  const children = await listFolderChildren(accessToken, rootFolder.id);
  const targetNorm = normUnitText(DRIVE_VIDEO_FOLDER_NAME);

  const existing = children.find(
    (item) =>
      item.mimeType === FOLDER_MIME &&
      normUnitText(item.name) === targetNorm
  );
  if (existing) {
    return {
      folderId: existing.id,
      folderName: existing.name || DRIVE_VIDEO_FOLDER_NAME,
      folderUrl: existing.webViewLink || buildDriveFolderUrl(existing.id),
      rootFolderId: rootFolder.id,
    };
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink&supportsAllDrives=true',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({
        name: DRIVE_VIDEO_FOLDER_NAME,
        mimeType: FOLDER_MIME,
        parents: [rootFolder.id],
      }),
    }
  );

  if (createRes.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!createRes.ok) {
    let detail = '';
    try {
      const errJson = (await createRes.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message || '';
    } catch {
      // ignore
    }
    if (
      createRes.status === 403 &&
      /insufficient|permission|scope/i.test(detail)
    ) {
      throw new DriveAuthExpiredError(
        'Phiên Google Drive hiện tại chưa có quyền tạo thư mục lưu video. Vui lòng bấm "Kết nối Google Drive" để cấp quyền lưu tệp.'
      );
    }
    throw new Error(
      detail || `Không thể tạo thư mục "${DRIVE_VIDEO_FOLDER_NAME}" trên Google Drive (${createRes.status}).`
    );
  }

  const created = (await createRes.json()) as {
    id: string;
    name?: string;
    webViewLink?: string;
  };
  return {
    folderId: created.id,
    folderName: created.name || DRIVE_VIDEO_FOLDER_NAME,
    folderUrl: created.webViewLink || buildDriveFolderUrl(created.id),
    rootFolderId: rootFolder.id,
  };
}

export async function listDriveVideosInFolder(
  accessToken: string,
  videoFolderId: string
): Promise<DriveUploadedVideoFile[]> {
  const folderUrl = buildDriveFolderUrl(videoFolderId);
  const all: DriveUploadedVideoFile[] = [];
  let pageToken = '';
  const fields =
    'nextPageToken,files(id,name,mimeType,size,webViewLink,createdTime,modifiedTime)';

  do {
    const params = new URLSearchParams({
      q: `'${videoFolderId}' in parents and trashed = false and mimeType != '${FOLDER_MIME}'`,
      fields,
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
      orderBy: 'createdTime desc',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await driveFetch<{
      nextPageToken?: string;
      files?: Array<{
        id: string;
        name: string;
        mimeType?: string;
        size?: string;
        webViewLink?: string;
        createdTime?: string;
        modifiedTime?: string;
      }>;
    }>(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, accessToken);

    for (const f of data.files || []) {
      const mime = String(f.mimeType || '').toLowerCase();
      const lowerName = String(f.name || '').toLowerCase();
      const looksLikeVideo =
        mime.startsWith('video/') ||
        /\.(mp4|m4v|webm|mov|ogg|ogv)$/i.test(lowerName);
      if (!looksLikeVideo) continue;
      all.push({
        fileId: f.id,
        name: f.name,
        mimeType: f.mimeType || 'video/mp4',
        size: Number(f.size || 0),
        webViewLink:
          f.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`,
        createdTime: f.createdTime,
        modifiedTime: f.modifiedTime,
        folderId: videoFolderId,
        folderUrl,
      });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);

  return all;
}

function uploadDriveResumableChunk(
  uploadUrl: string,
  chunkBlob: Blob,
  start: number,
  endExclusive: number,
  totalSize: number,
  mimeType: string,
  onProgress?: (percent: number) => void
): Promise<{ done: boolean; file?: { id: string; name: string; mimeType?: string; size?: string; webViewLink?: string; createdTime?: string; modifiedTime?: string } }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType || 'video/mp4');
    xhr.setRequestHeader(
      'Content-Range',
      `bytes ${start}-${endExclusive - 1}/${totalSize}`
    );

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && totalSize > 0) {
        const uploaded = Math.min(totalSize, start + evt.loaded);
        const pct = Math.min(99, Math.round((uploaded / totalSize) * 100));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status === 308) {
        resolve({ done: false });
        return;
      }
      if (xhr.status === 200 || xhr.status === 201) {
        try {
          const parsed = JSON.parse(xhr.responseText || '{}') as {
            id: string;
            name: string;
            mimeType?: string;
            size?: string;
            webViewLink?: string;
            createdTime?: string;
            modifiedTime?: string;
          };
          resolve({ done: true, file: parsed });
          return;
        } catch {
          reject(new Error('Không đọc được thông tin tệp sau khi lưu lên Google Drive.'));
          return;
        }
      }
      if (xhr.status === 401) {
        reject(new DriveAuthExpiredError());
        return;
      }
      reject(new Error(`Lỗi tải video lên Google Drive (mã ${xhr.status}).`));
    };

    xhr.onerror = () => {
      reject(new Error('Kết nối tới Google Drive bị gián đoạn trong khi tải video lên.'));
    };

    xhr.send(chunkBlob);
  });
}

export async function uploadVideoToAdminDrive(options: {
  accessToken: string;
  rootFolderUrl?: string;
  file: File;
  title: string;
  onProgress?: (percent: number) => void;
}): Promise<{ folder: DriveVideoFolderInfo; file: DriveUploadedVideoFile }> {
  const {
    accessToken,
    rootFolderUrl = DEFAULT_DRIVE_FOLDER_URL,
    file,
    title,
    onProgress,
  } = options;

  const folder = await ensureDriveVideoFolder(accessToken, rootFolderUrl);
  const driveFileName = buildDriveVideoFileName(title, file.name);
  const mimeType = file.type || 'video/mp4';

  const initRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size,webViewLink,createdTime,modifiedTime',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify({
        name: driveFileName,
        parents: [folder.folderId],
      }),
    }
  );

  if (initRes.status === 401) {
    throw new DriveAuthExpiredError();
  }
  if (!initRes.ok) {
    let detail = '';
    try {
      const errJson = (await initRes.json()) as { error?: { message?: string } };
      detail = errJson?.error?.message || '';
    } catch {
      // ignore
    }
    if (
      initRes.status === 403 &&
      /insufficient|permission|scope/i.test(detail)
    ) {
      throw new DriveAuthExpiredError(
        'Phiên Google Drive chưa có quyền tải video lên. Vui lòng kết nối lại Google Drive để cấp quyền.'
      );
    }
    throw new Error(detail || `Không thể khởi tạo phiên lưu video lên Google Drive (${initRes.status}).`);
  }

  const uploadUrl = initRes.headers.get('location') || initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive không trả về đường dẫn phiên tải lên.');
  }

  const chunkSize = 8 * 1024 * 1024; // 8 MiB (multiple of 256 KiB per Drive resumable spec)
  let offset = 0;
  let uploadedFileMeta:
    | {
        id: string;
        name: string;
        mimeType?: string;
        size?: string;
        webViewLink?: string;
        createdTime?: string;
        modifiedTime?: string;
      }
    | undefined;

  while (offset < file.size) {
    const end = Math.min(file.size, offset + chunkSize);
    const chunk = file.slice(offset, end);
    const res = await uploadDriveResumableChunk(
      uploadUrl,
      chunk,
      offset,
      end,
      file.size,
      mimeType,
      onProgress
    );
    offset = end;
    if (res.done && res.file) {
      uploadedFileMeta = res.file;
      break;
    }
    onProgress?.(Math.min(99, Math.round((offset / file.size) * 100)));
  }

  if (!uploadedFileMeta?.id) {
    throw new Error('Chưa nhận được xác nhận tệp đã lưu từ Google Drive.');
  }

  onProgress?.(100);
  const webViewLink =
    uploadedFileMeta.webViewLink ||
    `https://drive.google.com/file/d/${encodeURIComponent(uploadedFileMeta.id)}/view`;

  return {
    folder,
    file: {
      fileId: uploadedFileMeta.id,
      name: uploadedFileMeta.name || driveFileName,
      mimeType: uploadedFileMeta.mimeType || mimeType,
      size: Number(uploadedFileMeta.size || file.size),
      webViewLink,
      createdTime: uploadedFileMeta.createdTime,
      modifiedTime: uploadedFileMeta.modifiedTime,
      folderId: folder.folderId,
      folderUrl: folder.folderUrl,
    },
  };
}

