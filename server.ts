import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import JSZip from 'jszip';

dotenv.config();

type AccountRole = 'admin' | 'editor' | 'viewer';

interface StoredAccount {
  id: string;
  phone: string;
  fullName: string;
  role: AccountRole;
  unitName: string;
  passwordHash: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface PublicAccount {
  id: string;
  phone: string;
  fullName: string;
  role: AccountRole;
  unitName: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface TokenPayload {
  sub: string;
  phone: string;
  fullName: string;
  role: AccountRole;
  iat: number;
  exp: number;
}

interface AppStateStore {
  tasks: unknown[];
  vanban: unknown[];
  luuLuc: string;
  driveUrl: string;
  customOverrides: Record<string, string>;
  discoveredFolders: unknown[];
  driveMappings: unknown[];
  scannedFiles: unknown[];
  driveSummary: unknown | null;
  socioEconomic?: unknown | null;
}

interface AuthenticatedRequest extends Request {
  authUser?: PublicAccount;
}

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Read SESSION_SECRET from env or generate an ephemeral per-process secret in memory
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const DEFAULT_DRIVE_URL =
  'https://drive.google.com/drive/folders/1smkgJn6tyCEofjvdfMqsdm7R31PlaU6a?usp=sharing';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const ACCOUNTS_FILE = resolveConfinedPath('auth-accounts.json');
const APP_STATE_FILE = resolveConfinedPath('app-state.json');
const VIDEOS_INDEX_FILE = resolveConfinedPath('videos-index.json');
const VIDEO_DRIVE_CONFIG_FILE = resolveConfinedPath('video-drive-config.json');
const VIDEOS_DIR = resolveConfinedPath('videos');
const VIDEOS_STAGING_DIR = resolveConfinedPath('videos-staging');

const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB video upload cap
const VIDEO_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB per upload chunk to stay well under proxy caps
const STREAM_RANGE_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB per HTTP 206 stream chunk (under Cloud Run 32 MB response cap)
const STALE_VIDEO_UPLOAD_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

interface VideoUploadSession {
  uploadId: string;
  userId: string;
  userName: string;
  title: string;
  fileName: string;
  declaredMime: string;
  totalSize: number;
  receivedBytes: number;
  createdAt: number;
  updatedAt: number;
}

const videoUploadSessions = new Map<string, VideoUploadSession>();

interface VideoDriveFolderConfig {
  folderId: string;
  folderName: string;
  folderUrl: string;
  rootFolderId: string;
  updatedAt: string;
  updatedByName: string;
}

interface StoredVideoItem {
  id: string;
  title: string;
  fileName: string;
  storageName: string;
  mimeType: string;
  size: number;
  uploadedById: string;
  uploadedByName: string;
  createdAt: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderId?: string;
  driveFolderUrl?: string;
}

interface PublicVideoItem {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedById: string;
  uploadedByName: string;
  createdAt: string;
  localAvailable?: boolean;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderId?: string;
  driveFolderUrl?: string;
}

function resolveConfinedPath(filename: string): string {
  const target = path.resolve(DATA_DIR, filename);
  if (!target.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path');
  }
  return target;
}

function ensureVideosDir(): void {
  ensureDataDir();
  if (!fs.existsSync(VIDEOS_DIR)) {
    fs.mkdirSync(VIDEOS_DIR, { recursive: true });
  }
  if (!fs.existsSync(VIDEOS_STAGING_DIR)) {
    fs.mkdirSync(VIDEOS_STAGING_DIR, { recursive: true });
  }
}

function resolveVideoFilePath(storageName: string): string {
  if (!/^[a-zA-Z0-9_-]+\.(mp4|m4v|webm|ogg|ogv|mov)$/.test(storageName)) {
    throw new Error('Invalid video storage filename');
  }
  const target = path.resolve(VIDEOS_DIR, storageName);
  if (!target.startsWith(VIDEOS_DIR + path.sep)) {
    throw new Error('Invalid video storage path');
  }
  return target;
}

function resolveStagingFilePath(uploadId: string): string {
  if (!/^upl-[a-zA-Z0-9-]{8,80}$/.test(uploadId)) {
    throw new Error('Invalid staging upload id');
  }
  const target = path.resolve(VIDEOS_STAGING_DIR, `${uploadId}.part`);
  if (!target.startsWith(VIDEOS_STAGING_DIR + path.sep)) {
    throw new Error('Invalid staging storage path');
  }
  return target;
}

function cleanupStaleVideoUploads(): void {
  const cutoff = Date.now() - STALE_VIDEO_UPLOAD_TTL_MS;
  for (const [uploadId, session] of videoUploadSessions.entries()) {
    if (session.updatedAt < cutoff) {
      try {
        const partPath = resolveStagingFilePath(uploadId);
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // ignore cleanup error
      }
      videoUploadSessions.delete(uploadId);
    }
  }
}

function isAllowedDeclaredVideoMeta(fileName: string, declaredMime: string): boolean {
  const lowerExt = path.extname(fileName || '').toLowerCase();
  const normalizedMime = declaredMime.split(';')[0].trim().toLowerCase();
  const allowedExts = new Set(['.mp4', '.m4v', '.webm', '.ogg', '.ogv', '.mov']);
  const allowedMimes = new Set([
    'video/mp4',
    'video/webm',
    'video/ogg',
    'video/quicktime',
    'video/x-m4v',
    'application/octet-stream',
    '',
  ]);
  return allowedExts.has(lowerExt) || (normalizedMime.startsWith('video/') && allowedMimes.has(normalizedMime));
}

function readFileHeaderBytes(filePath: string, length = 64): Buffer {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buf, 0, length, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

function readVideosIndex(): StoredVideoItem[] {
  ensureVideosDir();
  if (!fs.existsSync(VIDEOS_INDEX_FILE)) return [];
  try {
    const raw = fs.readFileSync(VIDEOS_INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredVideoItem[]) : [];
  } catch {
    return [];
  }
}

function saveVideosIndex(items: StoredVideoItem[]): void {
  ensureVideosDir();
  writeJsonAtomic(VIDEOS_INDEX_FILE, items);
}

function isValidDriveEntityId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^[a-zA-Z0-9_-]{8,140}$/.test(s) ? s : '';
}

function isSafeGoogleDriveUrl(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'drive.google.com' || parsed.hostname === 'docs.google.com')
    ) {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

function readVideoDriveConfig(): VideoDriveFolderConfig | null {
  ensureVideosDir();
  if (!fs.existsSync(VIDEO_DRIVE_CONFIG_FILE)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(VIDEO_DRIVE_CONFIG_FILE, 'utf8')) as Partial<VideoDriveFolderConfig>;
    const folderId = isValidDriveEntityId(parsed.folderId);
    const folderUrl = isSafeGoogleDriveUrl(parsed.folderUrl);
    if (!folderId || !folderUrl) return null;
    return {
      folderId,
      folderName: String(parsed.folderName || 'Video tải lên').slice(0, 140),
      folderUrl,
      rootFolderId: isValidDriveEntityId(parsed.rootFolderId),
      updatedAt: String(parsed.updatedAt || ''),
      updatedByName: String(parsed.updatedByName || '').slice(0, 120),
    };
  } catch {
    return null;
  }
}

function saveVideoDriveConfig(cfg: VideoDriveFolderConfig): void {
  ensureVideosDir();
  writeJsonAtomic(VIDEO_DRIVE_CONFIG_FILE, cfg);
}

function toPublicVideoItem(item: StoredVideoItem, localAvailable?: boolean): PublicVideoItem {
  return {
    id: item.id,
    title: item.title,
    fileName: item.fileName,
    mimeType: item.mimeType,
    size: item.size,
    uploadedById: item.uploadedById,
    uploadedByName: item.uploadedByName,
    createdAt: item.createdAt,
    ...(typeof localAvailable === 'boolean' ? { localAvailable } : {}),
    ...(item.driveFileId ? { driveFileId: item.driveFileId } : {}),
    ...(item.driveWebViewLink ? { driveWebViewLink: item.driveWebViewLink } : {}),
    ...(item.driveFolderId ? { driveFolderId: item.driveFolderId } : {}),
    ...(item.driveFolderUrl ? { driveFolderUrl: item.driveFolderUrl } : {}),
  };
}

function safeDecodeHeader(raw: string | string[] | undefined): string {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (!val) return '';
  try {
    return decodeURIComponent(val).trim();
  } catch {
    return val.trim();
  }
}

function resolveVideoFormat(
  fileName: string,
  declaredMime: string,
  buf: Buffer
): { ext: '.mp4' | '.m4v' | '.webm' | '.ogg' | '.mov'; mimeType: string } | null {
  const lowerExt = path.extname(fileName || '').toLowerCase();
  const normalizedMime = declaredMime.split(';')[0].trim().toLowerCase();

  const isEbml =
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3;
  const isOgg = buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS';
  const isIsoBmff =
    buf.length >= 8 &&
    (buf.includes(Buffer.from('ftyp', 'ascii')) ||
      buf.includes(Buffer.from('moov', 'ascii')) ||
      buf.includes(Buffer.from('mdat', 'ascii')) ||
      buf.includes(Buffer.from('wide', 'ascii')) ||
      buf.includes(Buffer.from('free', 'ascii')));

  if (lowerExt === '.webm' || normalizedMime === 'video/webm') {
    if (!isEbml) return null;
    return { ext: '.webm', mimeType: 'video/webm' };
  }
  if (lowerExt === '.ogg' || lowerExt === '.ogv' || normalizedMime === 'video/ogg') {
    if (!isOgg) return null;
    return { ext: '.ogg', mimeType: 'video/ogg' };
  }
  if (lowerExt === '.mov' || normalizedMime === 'video/quicktime') {
    if (!isIsoBmff) return null;
    return { ext: '.mov', mimeType: 'video/quicktime' };
  }
  if (
    lowerExt === '.mp4' ||
    lowerExt === '.m4v' ||
    normalizedMime === 'video/mp4' ||
    normalizedMime === 'video/x-m4v'
  ) {
    if (!isIsoBmff) return null;
    return { ext: lowerExt === '.m4v' ? '.m4v' : '.mp4', mimeType: 'video/mp4' };
  }
  if (normalizedMime === 'application/octet-stream' || !normalizedMime) {
    if (isEbml) return { ext: '.webm', mimeType: 'video/webm' };
    if (isOgg) return { ext: '.ogg', mimeType: 'video/ogg' };
    if (isIsoBmff) return { ext: '.mp4', mimeType: 'video/mp4' };
  }
  return null;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDataDir();
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temporary storage path');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readAccounts(): StoredAccount[] {
  ensureDataDir();
  if (!fs.existsSync(ACCOUNTS_FILE)) return [];
  try {
    const raw = fs.readFileSync(ACCOUNTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredAccount[]) : [];
  } catch {
    return [];
  }
}

function saveAccounts(accounts: StoredAccount[]): void {
  writeJsonAtomic(ACCOUNTS_FILE, accounts);
}

function loadDefaultSeedData(): { tasks: unknown[]; vanban: unknown[]; luuLuc: string } {
  const seedPath = path.resolve(process.cwd(), 'public', 'data', 'du-lieu.json');
  try {
    if (fs.existsSync(seedPath)) {
      const parsed = JSON.parse(fs.readFileSync(seedPath, 'utf8')) as {
        tasks?: unknown[];
        vanban?: unknown[];
        luuLuc?: string;
      };
      return {
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        vanban: Array.isArray(parsed.vanban) ? parsed.vanban : [],
        luuLuc: typeof parsed.luuLuc === 'string' ? parsed.luuLuc : '',
      };
    }
  } catch {
    // ignore
  }
  return { tasks: [], vanban: [], luuLuc: '' };
}

function readAppState(): AppStateStore {
  ensureDataDir();
  if (fs.existsSync(APP_STATE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(APP_STATE_FILE, 'utf8')) as Partial<AppStateStore>;
      return {
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
        vanban: Array.isArray(parsed.vanban) ? parsed.vanban : [],
        luuLuc: typeof parsed.luuLuc === 'string' ? parsed.luuLuc : '',
        driveUrl:
          typeof parsed.driveUrl === 'string' && isSafeHttpUrl(parsed.driveUrl)
            ? parsed.driveUrl
            : DEFAULT_DRIVE_URL,
        customOverrides:
          parsed.customOverrides && typeof parsed.customOverrides === 'object'
            ? parsed.customOverrides
            : {},
        discoveredFolders: Array.isArray(parsed.discoveredFolders) ? parsed.discoveredFolders : [],
        driveMappings: Array.isArray(parsed.driveMappings) ? parsed.driveMappings : [],
        scannedFiles: Array.isArray(parsed.scannedFiles) ? parsed.scannedFiles : [],
        driveSummary: parsed.driveSummary ?? null,
        socioEconomic:
          parsed.socioEconomic && typeof parsed.socioEconomic === 'object'
            ? parsed.socioEconomic
            : null,
      };
    } catch {
      // fall through to seed
    }
  }
  const seed = loadDefaultSeedData();
  return {
    tasks: seed.tasks,
    vanban: seed.vanban,
    luuLuc: seed.luuLuc,
    driveUrl: DEFAULT_DRIVE_URL,
    customOverrides: {},
    discoveredFolders: [],
    driveMappings: [],
    scannedFiles: [],
    driveSummary: null,
    socioEconomic: null,
  };
}

function saveAppState(state: AppStateStore): void {
  writeJsonAtomic(APP_STATE_FILE, state);
}

function normalizeAccountRole(raw: unknown): AccountRole {
  return raw === 'admin' ? 'admin' : 'viewer';
}

function toPublicAccount(acc: StoredAccount): PublicAccount {
  return {
    id: acc.id,
    phone: acc.phone,
    fullName: acc.fullName,
    role: normalizeAccountRole(acc.role),
    unitName: acc.unitName,
    active: acc.active,
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
  };
}

function normalizePhone(raw: unknown): string {
  const digits = String(raw || '')
    .trim()
    .replace(/[\s.\-()]/g, '');
  if (digits.startsWith('+84')) {
    return `0${digits.slice(3)}`;
  }
  if (digits.startsWith('84') && digits.length >= 11) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

function isValidVietnamesePhone(phone: string): boolean {
  return /^0\d{9,10}$/.test(phone);
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const ALLOWED_ANALYZE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/csv',
  'text/html',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const MAX_ANALYZE_BYTES = 15 * 1024 * 1024; // 15 MB decoded binary cap

function isValidISODate(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return '';
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return '';
  }
  return s;
}

function stripDocxRuns(xml: string): string {
  return xml
    .replace(/<w:tab\b[^>]*\/>/g, ' ')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function stripDocxXml(xml: string): string {
  // Replace tables row-by-row with pipe-separated cells so numeric/result tables stay readable
  const withTables = xml.replace(/<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g, (tblXml) => {
    const rowMatches = tblXml.match(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g) || [];
    const formattedRows: string[] = [];
    for (const rowXml of rowMatches) {
      const cellMatches = rowXml.match(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g) || [];
      const cells = cellMatches
        .map((cellXml) => {
          const pMatches = cellXml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [];
          const cellText =
            pMatches.length > 0
              ? pMatches
                  .map((p) => stripDocxRuns(p))
                  .filter(Boolean)
                  .join('; ')
              : stripDocxRuns(cellXml);
          return cellText.replace(/\s+/g, ' ').trim();
        })
        .filter(Boolean);
      if (cells.length > 0) {
        formattedRows.push(cells.join(' | '));
      }
    }
    return formattedRows.length > 0 ? `\n${formattedRows.join('\n')}\n` : '\n';
  });

  return withTables
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractDocxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const xmlNames = Object.keys(zip.files)
    .filter((name) => /^word\/(header\d*|document|footer\d*)\.xml$/i.test(name))
    .sort((a, b) => {
      const rank = (n: string) =>
        n.toLowerCase().includes('header') ? 0 : n.toLowerCase().includes('document') ? 1 : 2;
      return rank(a) - rank(b) || a.localeCompare(b);
    });

  const sections: string[] = [];
  for (const name of xmlNames) {
    const file = zip.file(name);
    if (!file) continue;
    const xml = await file.async('string');
    const clean = stripDocxXml(xml);
    if (clean) sections.push(clean);
  }
  return sections.join('\n\n').slice(0, 95000);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function excelColToIndex(cellRef: string): number {
  const letters = /^([A-Z]+)/i.exec(cellRef)?.[1]?.toUpperCase() || '';
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

async function extractXlsxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const sharedStrings: string[] = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = await ssFile.async('string');
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const tMatches = si.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
      const text = tMatches
        .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, '')))
        .join('')
        .trim();
      sharedStrings.push(text);
    }
  }

  const sheetNames = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const out: string[] = [];
  for (const sheetPath of sheetNames.slice(0, 6)) {
    const entry = zip.file(sheetPath);
    if (!entry) continue;
    const xml = await entry.async('string');
    const rowMatches = xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) || [];
    const lines: string[] = [];
    for (const rowXml of rowMatches.slice(0, 300)) {
      const cells: string[] = [];
      const cellMatches = rowXml.match(/<c\b[^>]*>[\s\S]*?<\/c>/g) || [];
      for (const cellXml of cellMatches) {
        const refMatch = /\br="([A-Z]+\d+)"/i.exec(cellXml);
        const typeMatch = /\bt="([^"]+)"/i.exec(cellXml);
        const colIdx = refMatch ? excelColToIndex(refMatch[1]) : cells.length;
        const cellType = typeMatch ? typeMatch[1] : '';
        let val = '';
        if (cellType === 'inlineStr') {
          const tMatches = cellXml.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
          val = tMatches.map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, ''))).join('');
        } else {
          const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cellXml);
          const rawVal = vMatch ? decodeXmlEntities(vMatch[1]) : '';
          if (cellType === 's') {
            const idx = Number(rawVal);
            val = Number.isInteger(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : rawVal;
          } else {
            val = rawVal;
          }
        }
        cells[colIdx] = val.replace(/\s+/g, ' ').trim();
      }
      const rowText = cells
        .map((c) => c || '')
        .join(' | ')
        .replace(/^(\s*\|\s*)+|(\s*\|\s*)+$/g, '')
        .trim();
      if (rowText) lines.push(rowText);
    }
    if (lines.length > 0) {
      out.push(`[${sheetPath.replace('xl/worksheets/', '')}]\n${lines.join('\n')}`);
    }
  }

  return out.join('\n\n').slice(0, 80000);
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function verifyEnvPasscode(candidate: string): boolean {
  const configured = (process.env.ADMIN_PASSCODE || '').trim();
  if (!configured) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(configured).digest();
  return crypto.timingSafeEqual(a, b);
}

function signToken(account: PublicAccount): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: TokenPayload = {
    sub: account.id,
    phone: account.phone,
    fullName: account.fullName,
    role: account.role,
    iat: nowSec,
    exp: nowSec + 12 * 60 * 60, // 12 hours
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as TokenPayload;
    if (!payload.sub || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

// Simple in-memory rate limiting for auth endpoints
const authAttempts = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = authAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 20) return false;
  entry.count++;
  return true;
}

const OWNER_ADMIN_EMAIL = 'hoanganhtuan.xc10@gmail.com';
const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedFirebaseCfg: { projectId: string; firestoreDatabaseId: string } | null = null;
function getFirebaseServerConfig(): { projectId: string; firestoreDatabaseId: string } {
  if (cachedFirebaseCfg) return cachedFirebaseCfg;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      cachedFirebaseCfg = {
        projectId: String(parsed.projectId || '').trim(),
        firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim(),
      };
      return cachedFirebaseCfg;
    }
  } catch {
    // ignore
  }
  cachedFirebaseCfg = { projectId: '', firestoreDatabaseId: '(default)' };
  return cachedFirebaseCfg;
}

let cachedGoogleCerts: { map: Record<string, string>; expiresAt: number } | null = null;
async function getSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && cachedGoogleCerts && cachedGoogleCerts.expiresAt > Date.now()) {
    return cachedGoogleCerts.map;
  }
  const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certs (${res.status})`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  const map = (await res.json()) as Record<string, string>;
  cachedGoogleCerts = { map, expiresAt: Date.now() + maxAgeSec * 1000 };
  return map;
}

async function verifyFirebaseUserAccount(idToken: string): Promise<PublicAccount | null> {
  const { projectId, firestoreDatabaseId } = getFirebaseServerConfig();
  if (!projectId) return null;

  const segments = idToken.split('.');
  if (segments.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = segments;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      return null;
    }

    let certs = await getSecureTokenCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      certs = await getSecureTokenCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigOk = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
    if (!sigOk) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== projectId ||
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      payload.sub.length > 128 ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      typeof payload.iat !== 'number' ||
      payload.iat > nowSec + 300 ||
      payload.email_verified !== true ||
      typeof payload.email !== 'string'
    ) {
      return null;
    }

    const email = payload.email.trim().toLowerCase();
    const uid = payload.sub;
    const nowISO = new Date().toISOString();

    if (email === OWNER_ADMIN_EMAIL) {
      return {
        id: uid,
        phone: '',
        fullName: String(payload.name || 'Hoàng Anh Tuấn').trim().slice(0, 120),
        role: 'admin',
        unitName: 'Đảng ủy xã Hướng Lập',
        active: true,
        createdAt: nowISO,
        updatedAt: nowISO,
      };
    }

    // Verify user profile & role directly in Firestore using the caller's Firebase ID token
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(
      uid
    )}`;
    const docRes = await fetch(docUrl, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!docRes.ok) return null;

    const docJson = (await docRes.json()) as {
      fields?: {
        active?: { booleanValue?: boolean };
        role?: { stringValue?: string };
        fullName?: { stringValue?: string };
        phone?: { stringValue?: string };
        unitName?: { stringValue?: string };
      };
    };
    const fields = docJson.fields;
    if (!fields || fields.active?.booleanValue !== true) {
      return null;
    }

    const rawRole = fields.role?.stringValue;
    const normalizedRole =
      rawRole === 'admin' ? 'admin' : rawRole === 'editor' ? 'editor' : 'viewer';

    return {
      id: uid,
      phone: String(fields.phone?.stringValue || ''),
      fullName: String(fields.fullName?.stringValue || payload.name || email),
      role: normalizedRole,
      unitName: String(fields.unitName?.stringValue || ''),
      active: true,
      createdAt: nowISO,
      updatedAt: nowISO,
    };
  } catch {
    return null;
  }
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để thực hiện thao tác này.' });
    return;
  }
  const token = authHeader.slice(7).trim();

  // 1. Check legacy HMAC token if present
  const payload = verifyToken(token);
  if (payload) {
    const accounts = readAccounts();
    const account = accounts.find((a) => a.id === payload.sub);
    if (account && account.active) {
      req.authUser = toPublicAccount(account);
      next();
      return;
    }
  }

  // 2. Verify Firebase ID Token (RS256 + Firestore users/{uid})
  const firebaseAccount = await verifyFirebaseUserAccount(token);
  if (firebaseAccount && firebaseAccount.active) {
    req.authUser = firebaseAccount;
    next();
    return;
  }

  res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn hoặc không có quyền truy cập.' });
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  void requireAuth(req, res, () => {
    if (!req.authUser || req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Chỉ quản trị viên mới có quyền thực hiện thao tác này.' });
      return;
    }
    next();
  });
}

function requireTaskEditor(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  void requireAuth(req, res, () => {
    if (!req.authUser || (req.authUser.role !== 'admin' && req.authUser.role !== 'editor')) {
      res.status(403).json({ error: 'Tài khoản này chưa được cấp quyền nhập hoặc phân rả nhiệm vụ.' });
      return;
    }
    next();
  });
}

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractGeminiErrorDetail(err: unknown): { code?: number; status?: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Lỗi không xác định.');
  const trimmed = raw.trim();
  const jsonStart = trimmed.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error) {
        return {
          code: typeof parsed.error.code === 'number' ? parsed.error.code : undefined,
          status: typeof parsed.error.status === 'string' ? parsed.error.status : undefined,
          message: typeof parsed.error.message === 'string' ? parsed.error.message : raw,
        };
      }
    } catch {
      // ignore JSON parse errors
    }
  }
  return { message: raw };
}

function isTransientGeminiError(err: unknown): boolean {
  const info = extractGeminiErrorDetail(err);
  const combined = `${info.code ?? ''} ${info.status ?? ''} ${info.message}`.toLowerCase();
  if (
    info.code === 503 ||
    info.code === 502 ||
    info.code === 504 ||
    combined.includes('unavailable') ||
    combined.includes('high demand') ||
    combined.includes('overloaded') ||
    combined.includes('try again later')
  ) {
    return true;
  }
  if (
    (info.code === 429 || combined.includes('resource_exhausted')) &&
    !combined.includes('exceeded your current quota')
  ) {
    return true;
  }
  return (
    combined.includes('fetch failed') ||
    combined.includes('econnreset') ||
    combined.includes('etimedout') ||
    combined.includes('socket hang up')
  );
}

function formatGeminiHttpError(err: unknown): { status: number; message: string } {
  const info = extractGeminiErrorDetail(err);
  const combined = `${info.code ?? ''} ${info.status ?? ''} ${info.message}`.toLowerCase();
  if (
    info.code === 503 ||
    combined.includes('unavailable') ||
    combined.includes('high demand') ||
    combined.includes('overloaded')
  ) {
    return {
      status: 503,
      message:
        'Dịch vụ AI đang quá tải tạm thời (503). Hệ thống đã tự động thử lại nhưng chưa thành công, vui lòng bấm thử lại sau vài giây.',
    };
  }
  if (info.code === 429 || combined.includes('429') || combined.includes('quota') || combined.includes('resource_exhausted')) {
    return {
      status: 429,
      message:
        'Hạn mức gọi AI hiện đã chạm ngưỡng tạm thời. Vui lòng thử lại sau ít phút hoặc kiểm tra GEMINI_API_KEY trong Settings > Secrets.',
    };
  }
  if (
    info.code === 403 ||
    info.code === 401 ||
    combined.includes('403') ||
    combined.includes('api key') ||
    combined.includes('permission_denied')
  ) {
    return {
      status: 403,
      message:
        'Khóa GEMINI_API_KEY không hợp lệ hoặc chưa đủ quyền truy cập. Vui lòng kiểm tra trong Settings > Secrets.',
    };
  }
  return {
    status: 500,
    message: info.message || 'Lỗi không xác định khi kết nối dịch vụ AI.',
  };
}

type GenerateContentRequest = Parameters<GoogleGenAI['models']['generateContent']>[0];

const geminiClientByKey = new Map<string, GoogleGenAI>();
function getGeminiClient(apiKey: string): GoogleGenAI {
  let client = geminiClientByKey.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    geminiClientByKey.set(apiKey, client);
  }
  return client;
}

const AI_DOC_CACHE_TTL_MS = 60 * 60 * 1000;
const AI_DOC_CACHE_MAX = 200;
const aiDocResponseCache = new Map<string, { expiresAt: number; payload: unknown }>();
const aiDocInFlight = new Map<string, Promise<unknown>>();

function makeAiDocCacheKey(parts: unknown[]): string {
  const hash = crypto.createHash('sha256');
  for (const part of parts) {
    if (Buffer.isBuffer(part) || part instanceof Uint8Array) {
      hash.update(part);
    } else {
      hash.update(String(part ?? ''));
    }
    hash.update('|');
  }
  return hash.digest('hex');
}

function readAiDocCache<T>(key: string): T | null {
  const hit = aiDocResponseCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    aiDocResponseCache.delete(key);
    return null;
  }
  // Refresh LRU order
  aiDocResponseCache.delete(key);
  aiDocResponseCache.set(key, hit);
  return hit.payload as T;
}

function writeAiDocCache(key: string, payload: unknown): void {
  if (aiDocResponseCache.size >= AI_DOC_CACHE_MAX) {
    const oldestKey = aiDocResponseCache.keys().next().value;
    if (oldestKey) aiDocResponseCache.delete(oldestKey);
  }
  aiDocResponseCache.set(key, {
    expiresAt: Date.now() + AI_DOC_CACHE_TTL_MS,
    payload,
  });
}

async function runCachedAiDocTask<T>(key: string, task: () => Promise<T>): Promise<T> {
  const cached = readAiDocCache<T>(key);
  if (cached) return cached;
  const inflight = aiDocInFlight.get(key) as Promise<T> | undefined;
  if (inflight) return inflight;
  const promise = task()
    .then((result) => {
      writeAiDocCache(key, result);
      return result;
    })
    .finally(() => {
      aiDocInFlight.delete(key);
    });
  aiDocInFlight.set(key, promise);
  return promise;
}

function condenseDocumentTextForAI(
  text: string,
  maxChars = 76000,
  priorityHints: string[] = []
): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;

  const headLen = Math.floor(maxChars * 0.28);
  const tailLen = Math.floor(maxChars * 0.18);
  const midBudget = Math.max(2000, maxChars - headLen - tailLen - 140);

  const headPart = clean.slice(0, headLen);
  const tailPart = clean.slice(clean.length - tailLen);
  const middleRaw = clean.slice(headLen, clean.length - tailLen);

  const hintTokens = priorityHints
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9à-ỹ]+/i)
    .filter((w) => w.length >= 3)
    .slice(0, 20);

  const paragraphs = middleRaw.split(/\n{2,}/);
  if (paragraphs.length <= 1) {
    return (
      headPart +
      '\n\n[... Đã lược bớt phần giữa tài liệu dài ...]\n\n' +
      middleRaw.slice(0, midBudget) +
      '\n\n[...]\n\n' +
      tailPart
    );
  }

  const scored = paragraphs.map((p, idx) => {
    const lower = p.toLowerCase();
    let score = 0;
    if (/kết quả|đạt được|tổng hợp|số liệu|hoàn thành|tỷ lệ|tỉ lệ|kinh phí|đánh giá/.test(lower)) {
      score += 5;
    }
    if (/\d+(?:[.,]\d+)?\s*%|\d+\s*\/\s*\d+|\|/.test(p)) score += 4;
    if (/\d/.test(p)) score += 1;
    for (const h of hintTokens) {
      if (lower.includes(h)) score += 3;
    }
    return { idx, p, score };
  });

  const selectedIndices = new Set<number>();
  let used = 0;
  for (const item of [...scored].sort((a, b) => b.score - a.score || a.idx - b.idx)) {
    if (used + item.p.length + 2 > midBudget) continue;
    selectedIndices.add(item.idx);
    used += item.p.length + 2;
  }

  const middleSelected = paragraphs
    .filter((_, idx) => selectedIndices.has(idx))
    .join('\n\n');

  return [
    headPart,
    '[... Lọc trọng tâm kết quả và số liệu từ phần giữa tài liệu dài ...]',
    middleSelected || middleRaw.slice(0, midBudget),
    '[... Phần cuối và ký ban hành ...]',
    tailPart,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function isModelFallbackEligibleError(err: unknown): boolean {
  const info = extractGeminiErrorDetail(err);
  const combined = `${info.code ?? ''} ${info.status ?? ''} ${info.message}`.toLowerCase();
  return (
    info.code === 429 ||
    info.code === 404 ||
    combined.includes('resource_exhausted') ||
    combined.includes('quota') ||
    isTransientGeminiError(err)
  );
}

async function generateContentWithRetry(
  ai: GoogleGenAI,
  request: Omit<GenerateContentRequest, 'model'> & { model?: string }
) {
  const primaryModel = request.model || 'gemini-4-hydrogen';
  const fallbackModel = 'gemini-3.5-flash-lite';
  const modelCandidates =
    primaryModel === fallbackModel ? [primaryModel] : [primaryModel, fallbackModel];

  let lastError: unknown;
  for (let mIdx = 0; mIdx < modelCandidates.length; mIdx++) {
    const modelName = modelCandidates[mIdx];
    const hasNextModel = mIdx < modelCandidates.length - 1;
    const baseConfig =
      request.config && typeof request.config === 'object'
        ? { ...(request.config as Record<string, unknown>) }
        : undefined;
    if (modelName === fallbackModel && baseConfig && 'thinkingConfig' in baseConfig) {
      delete baseConfig.thinkingConfig;
    }

    const maxAttempts = modelName === primaryModel ? 2 : 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await ai.models.generateContent({
          ...request,
          model: modelName,
          ...(baseConfig ? { config: baseConfig } : {}),
        } as GenerateContentRequest);
      } catch (err) {
        lastError = err;
        const transient = isTransientGeminiError(err);
        if (!transient) {
          if (hasNextModel && isModelFallbackEligibleError(err)) {
            break;
          }
          throw err;
        }
        if (attempt < maxAttempts) {
          const jitter = Math.floor(Math.random() * 150);
          await delayMs(250 * Math.pow(2, attempt - 1) + jitter);
        }
      }
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  const largeUploadPaths = new Set([
    '/api/socio-economic/parse-word',
    '/api/drive/analyze-document',
    '/api/tasks/decompose-document',
    '/api/videos/upload',
  ]);
  const standardJsonParser = express.json({ limit: '2mb' });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (largeUploadPaths.has(req.path) || req.path.startsWith('/api/videos/upload/chunk/')) {
      next();
      return;
    }
    standardJsonParser(req, res, next);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'task-tracker-api',
      timestamp: new Date().toISOString(),
    });
  });

  // Auth status
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const accounts = readAccounts();
    const envPasscodeConfigured = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    const bootstrapRequired = accounts.length === 0;
    res.json({
      bootstrapRequired,
      envPasscodeConfigured,
      totalAccounts: accounts.length,
      suggestedAdmin: bootstrapRequired
        ? { phone: '0969490777', fullName: 'Hoàng Anh Tuấn' }
        : null,
    });
  });

  // One-time atomic first-run admin bootstrap
  app.post('/api/auth/bootstrap', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkAuthRateLimit(`bootstrap:${clientIp}`)) {
      res.status(429).json({ error: 'Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.' });
      return;
    }

    const existing = readAccounts();
    if (existing.length > 0) {
      res.status(409).json({
        error: 'Hệ thống đã có tài khoản quản trị. Vui lòng đăng nhập bằng số điện thoại.',
      });
      return;
    }

    const body = req.body as {
      phone?: unknown;
      fullName?: unknown;
      password?: unknown;
      adminPasscode?: unknown;
    };

    const envPasscodeConfigured = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    if (envPasscodeConfigured) {
      const providedCode = typeof body.adminPasscode === 'string' ? body.adminPasscode : '';
      if (!verifyEnvPasscode(providedCode)) {
        res.status(403).json({ error: 'Mã bảo mật ADMIN_PASSCODE không chính xác.' });
        return;
      }
    }

    const phone = normalizePhone(body.phone);
    const fullName = String(body.fullName || '').trim();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!isValidVietnamesePhone(phone)) {
      res.status(400).json({ error: 'Số điện thoại không hợp lệ (ví dụ: 0969490777).' });
      return;
    }
    if (fullName.length < 2 || fullName.length > 120) {
      res.status(400).json({ error: 'Họ và tên phải từ 2 đến 120 ký tự.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Mật khẩu phải từ 6 đến 128 ký tự.' });
      return;
    }

    const nowISO = new Date().toISOString();
    const adminAccount: StoredAccount = {
      id: `acc-${crypto.randomUUID()}`,
      phone,
      fullName,
      role: 'admin',
      unitName: 'Đảng ủy xã Hướng Lập',
      passwordHash: hashPassword(password),
      active: true,
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    saveAccounts([adminAccount]);
    const publicAcc = toPublicAccount(adminAccount);
    const token = signToken(publicAcc);
    res.status(201).json({ token, account: publicAcc });
  });

  // Login with phone + password
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = req.body as { phone?: unknown; password?: unknown };
    const phone = normalizePhone(body.phone);
    const password = typeof body.password === 'string' ? body.password : '';
    const clientIp = req.ip || 'unknown';

    if (!checkAuthRateLimit(`login:${clientIp}:${phone}`)) {
      res.status(429).json({ error: 'Thử đăng nhập quá nhiều lần. Vui lòng thử lại sau 15 phút.' });
      return;
    }

    if (!isValidVietnamesePhone(phone) || !password) {
      res.status(400).json({ error: 'Vui lòng nhập đúng số điện thoại và mật khẩu.' });
      return;
    }

    const accounts = readAccounts();
    const account = accounts.find((a) => a.phone === phone);
    if (!account) {
      res.status(401).json({ error: 'Số điện thoại hoặc mật khẩu không đúng.' });
      return;
    }
    if (!account.active) {
      res.status(403).json({ error: 'Tài khoản này đang bị tạm khóa.' });
      return;
    }

    const validHash = verifyPasswordHash(password, account.passwordHash);
    const validEnv = account.role === 'admin' && verifyEnvPasscode(password);
    if (!validHash && !validEnv) {
      res.status(401).json({ error: 'Số điện thoại hoặc mật khẩu không đúng.' });
      return;
    }

    const publicAcc = toPublicAccount(account);
    const token = signToken(publicAcc);
    res.json({ token, account: publicAcc });
  });

  // Current user profile
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ account: req.authUser });
  });

  // Change own password
  app.post(
    '/api/auth/change-password',
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const body = req.body as { currentPassword?: unknown; newPassword?: unknown };
      const currentPassword =
        typeof body.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: 'Mật khẩu mới phải từ 6 đến 128 ký tự.' });
        return;
      }

      const accounts = readAccounts();
      const idx = accounts.findIndex((a) => a.id === req.authUser!.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }

      const validCurrent =
        verifyPasswordHash(currentPassword, accounts[idx].passwordHash) ||
        (accounts[idx].role === 'admin' && verifyEnvPasscode(currentPassword));
      if (!validCurrent) {
        res.status(401).json({ error: 'Mật khẩu hiện tại không đúng.' });
        return;
      }

      accounts[idx] = {
        ...accounts[idx],
        passwordHash: hashPassword(newPassword),
        updatedAt: new Date().toISOString(),
      };
      saveAccounts(accounts);
      res.json({ ok: true });
    }
  );

  // Admin: list accounts
  app.get('/api/auth/accounts', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    const accounts = readAccounts().map(toPublicAccount);
    res.json({ accounts });
  });

  // Admin: create new account by phone
  app.post('/api/auth/accounts', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as {
      phone?: unknown;
      fullName?: unknown;
      role?: unknown;
      unitName?: unknown;
      password?: unknown;
    };

    const phone = normalizePhone(body.phone);
    const fullName = String(body.fullName || '').trim();
    const role: AccountRole = body.role === 'admin' ? 'admin' : 'viewer';
    const unitName = String(body.unitName || '').trim().slice(0, 120);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!isValidVietnamesePhone(phone)) {
      res.status(400).json({ error: 'Số điện thoại không hợp lệ (ví dụ: 0969490777).' });
      return;
    }
    if (fullName.length < 2 || fullName.length > 120) {
      res.status(400).json({ error: 'Họ và tên phải từ 2 đến 120 ký tự.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Mật khẩu phải từ 6 đến 128 ký tự.' });
      return;
    }

    const accounts = readAccounts();
    if (accounts.some((a) => a.phone === phone)) {
      res.status(409).json({ error: `Số điện thoại ${phone} đã được đăng ký.` });
      return;
    }

    const nowISO = new Date().toISOString();
    const newAcc: StoredAccount = {
      id: `acc-${crypto.randomUUID()}`,
      phone,
      fullName,
      role,
      unitName,
      passwordHash: hashPassword(password),
      active: true,
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    accounts.push(newAcc);
    saveAccounts(accounts);
    res.status(201).json({ account: toPublicAccount(newAcc) });
  });

  // Admin: update account (active, role, unitName, fullName, password reset)
  app.patch(
    '/api/auth/accounts/:id',
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const targetId = String(req.params.id || '');
      const accounts = readAccounts();
      const idx = accounts.findIndex((a) => a.id === targetId);
      if (idx === -1) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }

      const body = req.body as {
        fullName?: unknown;
        role?: unknown;
        unitName?: unknown;
        active?: unknown;
        password?: unknown;
      };

      const target = accounts[idx];
      const currentTargetRole = normalizeAccountRole(target.role);
      const nextRole: AccountRole =
        body.role === 'admin' || body.role === 'viewer' ? body.role : currentTargetRole;
      const nextActive = typeof body.active === 'boolean' ? body.active : target.active;

      if (target.id === req.authUser!.id && (!nextActive || nextRole !== 'admin')) {
        res
          .status(400)
          .json({ error: 'Không thể tự khóa hoặc hạ quyền quản trị của chính mình.' });
        return;
      }

      const nextFullName =
        typeof body.fullName === 'string' && body.fullName.trim().length >= 2
          ? body.fullName.trim().slice(0, 120)
          : target.fullName;
      const nextUnitName =
        typeof body.unitName === 'string' ? body.unitName.trim().slice(0, 120) : target.unitName;

      let nextPasswordHash = target.passwordHash;
      if (typeof body.password === 'string' && body.password.length > 0) {
        if (body.password.length < 6 || body.password.length > 128) {
          res.status(400).json({ error: 'Mật khẩu đặt lại phải từ 6 đến 128 ký tự.' });
          return;
        }
        nextPasswordHash = hashPassword(body.password);
      }

      accounts[idx] = {
        ...target,
        fullName: nextFullName,
        role: nextRole,
        unitName: nextUnitName,
        active: nextActive,
        passwordHash: nextPasswordHash,
        updatedAt: new Date().toISOString(),
      };
      saveAccounts(accounts);
      res.json({ account: toPublicAccount(accounts[idx]) });
    }
  );

  // Admin: delete account
  app.delete(
    '/api/auth/accounts/:id',
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const targetId = String(req.params.id || '');
      if (targetId === req.authUser!.id) {
        res.status(400).json({ error: 'Không thể tự xóa tài khoản đang đăng nhập.' });
        return;
      }
      const accounts = readAccounts();
      const filtered = accounts.filter((a) => a.id !== targetId);
      if (filtered.length === accounts.length) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }
      saveAccounts(filtered);
      res.json({ ok: true });
    }
  );

  // Authenticated read of shared application state (requires login)
  app.get('/api/state', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const state = readAppState();
    res.json(state);
  });

  // Authenticated read of commune ranking dataset (requires login)
  app.get('/api/commune-data', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
    const communePath = path.resolve(process.cwd(), 'public', 'data', 'xh-du-lieu.json');
    try {
      if (!fs.existsSync(communePath)) {
        res.json(null);
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(communePath, 'utf8'));
      res.json(parsed);
    } catch {
      res.status(500).json({ error: 'Không thể đọc dữ liệu xếp hạng cấp xã.' });
    }
  });

  // Allow public read of static baseline unit list (contains no tasks or sensitive data)
  app.get('/data/xh-du-lieu.json', (_req: Request, res: Response) => {
    const communePath = path.resolve(process.cwd(), 'public', 'data', 'xh-du-lieu.json');
    if (!fs.existsSync(communePath)) {
      res.status(404).json({ error: 'Không tìm thấy dữ liệu đơn vị cấp xã.' });
      return;
    }
    res.sendFile(communePath);
  });

  // Block unauthenticated direct access to other static data JSON files
  app.use('/data', requireAuth);

  // Admin-only write for tasks
  app.put('/api/state/tasks', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as { tasks?: unknown };
    if (!Array.isArray(body.tasks) || body.tasks.length > 5000) {
      res.status(400).json({ error: 'Danh sách nhiệm vụ không hợp lệ.' });
      return;
    }
    const current = readAppState();
    const luuLuc = new Date().toISOString();
    const next: AppStateStore = {
      ...current,
      tasks: body.tasks,
      luuLuc,
    };
    saveAppState(next);
    res.json({ ok: true, luuLuc });
  });

  // Admin-only write for Drive sync state & URL mappings
  app.put('/api/state/drive', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as Partial<AppStateStore>;
    const current = readAppState();

    const driveUrl =
      typeof body.driveUrl === 'string' && isSafeHttpUrl(body.driveUrl)
        ? body.driveUrl
        : current.driveUrl;

    const customOverrides =
      body.customOverrides && typeof body.customOverrides === 'object' && !Array.isArray(body.customOverrides)
        ? Object.fromEntries(
            Object.entries(body.customOverrides)
              .filter(([k, v]) => typeof k === 'string' && typeof v === 'string')
              .slice(0, 100)
          )
        : current.customOverrides;

    const luuLuc = new Date().toISOString();
    const next: AppStateStore = {
      ...current,
      driveUrl,
      customOverrides,
      discoveredFolders: Array.isArray(body.discoveredFolders)
        ? body.discoveredFolders
        : current.discoveredFolders,
      driveMappings: Array.isArray(body.driveMappings)
        ? body.driveMappings
        : current.driveMappings,
      scannedFiles: Array.isArray(body.scannedFiles)
        ? body.scannedFiles
        : current.scannedFiles,
      driveSummary: body.driveSummary !== undefined ? body.driveSummary : current.driveSummary,
      tasks: Array.isArray(body.tasks) ? body.tasks.slice(0, 5000) : current.tasks,
      luuLuc,
    };
    saveAppState(next);
    res.json({ ok: true, luuLuc });
  });

  // Admin-only write for Socio-Economic Indicators
  app.put('/api/state/socio-economic', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as { socioEconomic?: unknown };
    const raw = body?.socioEconomic;
    if (!raw || typeof raw !== 'object') {
      res.status(400).json({ error: 'Dữ liệu chỉ tiêu kinh tế - xã hội không hợp lệ.' });
      return;
    }
    const obj = raw as {
      nam?: unknown;
      tieuDe?: unknown;
      tepNguon?: unknown;
      rows?: unknown;
    };
    if (!Array.isArray(obj.rows) || obj.rows.length > 500) {
      res.status(400).json({ error: 'Danh sách chỉ tiêu kinh tế - xã hội không hợp lệ.' });
      return;
    }
    const nam =
      typeof obj.nam === 'number' && obj.nam >= 2020 && obj.nam <= 2050
        ? Math.round(obj.nam)
        : 2027;
    const tieuDe =
      typeof obj.tieuDe === 'string' && obj.tieuDe.trim()
        ? obj.tieuDe.trim().slice(0, 260)
        : `TỔNG HỢP CÁC CHỈ TIÊU PHÁT TRIỂN KINH TẾ - XÃ HỘI NĂM ${nam}`;
    const tepNguon =
      typeof obj.tepNguon === 'string' && obj.tepNguon.trim()
        ? obj.tepNguon.trim().slice(0, 200)
        : undefined;

    const rows = obj.rows
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map((r, idx) => ({
        id: String(r.id || `ktxh-${idx + 1}`).trim().slice(0, 80),
        stt: String(r.stt ?? idx + 1).trim().slice(0, 30),
        chiTieu: String(r.chiTieu ?? '').trim().slice(0, 500),
        chiTieuKeHoach: String(r.chiTieuKeHoach ?? '').trim().slice(0, 200),
        chiTieuHoanThanh: String(r.chiTieuHoanThanh ?? '').trim().slice(0, 200),
        tyLeDat: String(r.tyLeDat ?? '').trim().slice(0, 120),
        ghiChu: String(r.ghiChu ?? '').trim().slice(0, 500),
      }));

    const luuLuc = new Date().toISOString();
    const socioEconomic = {
      nam,
      tieuDe,
      capNhatLuc: luuLuc,
      ...(tepNguon ? { tepNguon } : {}),
      rows,
    };

    const current = readAppState();
    saveAppState({
      ...current,
      socioEconomic,
      luuLuc,
    });
    res.json({ ok: true, luuLuc, socioEconomic });
  });

  // Admin-only legacy .doc text/table extraction fallback
  app.post(
    '/api/socio-economic/parse-word',
    express.json({ limit: '25mb' }),
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      const body = req.body as {
        fileName?: unknown;
        base64Data?: unknown;
        defaultYear?: unknown;
      };
      const fileName = String(body.fileName || '').trim().slice(0, 200);
      const b64 = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
      const defaultYear =
        typeof body.defaultYear === 'number' && body.defaultYear >= 2020 && body.defaultYear <= 2050
          ? Math.round(body.defaultYear)
          : 2027;

      if (!b64) {
        res.status(400).json({ error: 'Thiếu dữ liệu tệp Word.' });
        return;
      }

      const buf = Buffer.from(b64, 'base64');
      if (buf.byteLength === 0 || buf.byteLength > MAX_ANALYZE_BYTES) {
        res.status(400).json({ error: 'Kích thước tệp Word không hợp lệ (tối đa 15MB).' });
        return;
      }

      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        res.status(400).json({
          error:
            'Tệp định dạng .doc cũ (Word 97-2003) cần chuyển sang .docx để đọc trực tiếp. Vui lòng mở tệp trong Word và chọn Save As (.docx).',
        });
        return;
      }

      // Extract readable UTF-16LE / UTF-8 fragments from legacy .doc binary
      const utf16Text = buf
        .toString('utf16le')
        .replace(/[^\p{L}\p{N}\s.,:%/\-–()]/gu, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      const asciiText = buf
        .toString('latin1')
        .replace(/[^\x20-\x7E\r\n]/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      const extractedText = (utf16Text.length > 150 ? utf16Text : asciiText).slice(0, 50000);

      if (extractedText.length < 40) {
        res.status(400).json({
          error:
            'Không trích xuất được bảng từ tệp .doc cũ. Vui lòng mở bằng Word và lưu lại thành tệp .docx.',
        });
        return;
      }

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const response = await generateContentWithRetry(ai, {
          model: 'gemini-4-hydrogen',
          contents: [
            {
              text: [
                `Trích xuất bảng Tổng hợp các chỉ tiêu phát triển Kinh tế - Xã hội từ nội dung tệp "${fileName}" dưới đây.`,
                'Trả về JSON với các trường: nam (số năm, mặc định ' + defaultYear + '), tieuDe, và mảng rows gồm { stt, chiTieu, chiTieuKeHoach, chiTieuHoanThanh, tyLeDat, ghiChu }.',
                'Giữ nguyên số liệu gốc, ô trống trả về "".',
                extractedText,
              ].join('\n\n'),
            },
          ],
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                nam: { type: Type.INTEGER },
                tieuDe: { type: Type.STRING },
                rows: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      stt: { type: Type.STRING },
                      chiTieu: { type: Type.STRING },
                      chiTieuKeHoach: { type: Type.STRING },
                      chiTieuHoanThanh: { type: Type.STRING },
                      tyLeDat: { type: Type.STRING },
                      ghiChu: { type: Type.STRING },
                    },
                    required: [
                      'stt',
                      'chiTieu',
                      'chiTieuKeHoach',
                      'chiTieuHoanThanh',
                      'tyLeDat',
                      'ghiChu',
                    ],
                  },
                },
              },
              required: ['nam', 'tieuDe', 'rows'],
            },
          },
        });

        const parsed = JSON.parse(response.text || '{}') as {
          nam?: number;
          tieuDe?: string;
          rows?: unknown[];
        };
        if (!Array.isArray(parsed.rows) || parsed.rows.length === 0) {
          res.status(400).json({
            error:
              'Không đọc được bảng chỉ tiêu từ tệp .doc này. Vui lòng chuyển tệp sang định dạng .docx.',
          });
          return;
        }
        res.json(parsed);
      } catch {
        res.status(400).json({
          error:
            'Không đọc được tệp .doc cũ. Vui lòng mở bằng Word và lưu sang định dạng .docx rồi tải lên.',
        });
      }
    }
  );

  // Task-editor and admin AI document analysis for Drive evidence/official documents
  app.post(
    '/api/drive/analyze-document',
    express.json({ limit: '25mb' }),
    requireTaskEditor,
    async (req: AuthenticatedRequest, res: Response) => {
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        res.status(503).json({
          error:
            'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thiết lập GEMINI_API_KEY trong Settings > Secrets để phân tích tài liệu.',
        });
        return;
      }

      const body = req.body as {
        fileName?: unknown;
        mimeType?: unknown;
        base64Data?: unknown;
        textContent?: unknown;
        knownCodes?: unknown;
        includeContent?: unknown;
        taskContext?: {
          code?: unknown;
          content?: unknown;
          unit?: unknown;
          doc?: unknown;
        };
      };

      const fileName = String(body.fileName || '').trim().slice(0, 300);
      const mimeType = String(body.mimeType || '').trim().toLowerCase();
      const taskCtx =
        body.taskContext && typeof body.taskContext === 'object'
          ? {
              code: String(body.taskContext.code || '').trim().slice(0, 60),
              content: String(body.taskContext.content || '').trim().slice(0, 800),
              unit: String(body.taskContext.unit || '').trim().slice(0, 200),
              doc: String(body.taskContext.doc || '').trim().slice(0, 200),
            }
          : null;
      const hasTaskCtx = Boolean(taskCtx && (taskCtx.code || taskCtx.content || taskCtx.unit));

      if (!fileName) {
        res.status(400).json({ error: 'Thiếu tên tệp cần phân tích.' });
        return;
      }
      if (!ALLOWED_ANALYZE_MIMES.has(mimeType)) {
        res.status(400).json({
          error: `Định dạng tài liệu (${mimeType || 'không rõ'}) chưa được hỗ trợ phân tích nội dung.`,
        });
        return;
      }

      const includeContent = body.includeContent === true;
      const knownCodes = Array.isArray(body.knownCodes)
        ? body.knownCodes
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .slice(0, 120)
        : [];

      try {
        let directServerText = '';
        let binaryBuf: Buffer | null = null;

        const preExtractedText =
          typeof body.textContent === 'string' ? body.textContent.trim() : '';

        if (
          mimeType === 'text/plain' ||
          mimeType === 'text/csv' ||
          mimeType === 'text/html'
        ) {
          let textData = preExtractedText;
          if (!textData && typeof body.base64Data === 'string') {
            const buf = Buffer.from(body.base64Data, 'base64');
            if (buf.byteLength > MAX_ANALYZE_BYTES) {
              res.status(413).json({ error: 'Tài liệu vượt quá giới hạn 15MB.' });
              return;
            }
            textData = buf.toString('utf8').trim();
          }
          if (!textData) {
            res.status(400).json({ error: 'Tài liệu văn bản trống, không có nội dung để phân tích.' });
            return;
          }
          directServerText = textData;
        } else if (
          preExtractedText &&
          (mimeType ===
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
            mimeType ===
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
            mimeType === 'application/pdf')
        ) {
          directServerText = preExtractedText;
        } else {
          const b64 = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
          if (!b64) {
            res.status(400).json({ error: 'Thiếu dữ liệu nội dung tài liệu.' });
            return;
          }
          const buf = Buffer.from(b64, 'base64');
          if (buf.byteLength === 0) {
            res.status(400).json({ error: 'Dữ liệu tài liệu không hợp lệ.' });
            return;
          }
          if (buf.byteLength > MAX_ANALYZE_BYTES) {
            res.status(413).json({ error: 'Tài liệu vượt quá giới hạn 15MB để phân tích.' });
            return;
          }

          if (
            mimeType ===
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          ) {
            const docxText = await extractDocxText(buf);
            if (!docxText.trim()) {
              res.status(400).json({
                error: 'Không trích xuất được nội dung chữ từ tệp Word (.docx).',
              });
              return;
            }
            directServerText = docxText.trim();
          } else if (
            mimeType ===
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          ) {
            const xlsxText = await extractXlsxText(buf);
            if (!xlsxText.trim()) {
              res.status(400).json({
                error: 'Không trích xuất được bảng số liệu từ tệp Excel (.xlsx).',
              });
              return;
            }
            directServerText = xlsxText.trim();
          } else {
            binaryBuf = buf;
          }
        }

        // Only ask AI to emit extractedContent when we do NOT already have extracted text
        const askAiForFullContent = includeContent && !directServerText;
        const cacheKey = makeAiDocCacheKey([
          'analyze-v3',
          mimeType,
          fileName,
          askAiForFullContent ? '1' : '0',
          knownCodes.join(','),
          hasTaskCtx ? `${taskCtx?.code}|${taskCtx?.unit}|${taskCtx?.content}` : '',
          directServerText || binaryBuf || '',
        ]);

        const resultPayload = await runCachedAiDocTask(cacheKey, async () => {
          const promptLines = [
            'Bạn là chuyên viên tổng hợp văn bản hành chính Đảng và UBND cấp xã tại Việt Nam.',
            `Hãy đọc kỹ, chính xác toàn bộ tài liệu "${fileName}" (bao gồm cả bảng biểu, chữ viết/đóng dấu trên bản scan hoặc ảnh chụp nếu có) để trích xuất JSON chuẩn xác:`,
            ...(hasTaskCtx
              ? [
                  '',
                  'NGỮ CẢNH NHIỆM VỤ ĐANG ĐỐI CHIẾU MINH CHỨNG:',
                  ...(taskCtx?.code ? [`- Mã nhiệm vụ: ${taskCtx.code}`] : []),
                  ...(taskCtx?.unit ? [`- Đơn vị thực hiện: ${taskCtx.unit}`] : []),
                  ...(taskCtx?.doc ? [`- Văn bản giao liên quan: ${taskCtx.doc}`] : []),
                  ...(taskCtx?.content ? [`- Nội dung nhiệm vụ: ${taskCtx.content}`] : []),
                  '=> Khi trích xuất `summary` và `keyResults`, hãy ưu tiên nêu đậm kết quả, đầu việc, số liệu và sản phẩm trực tiếp chứng minh việc hoàn thành nhiệm vụ trên (nhưng vẫn đảm bảo trung thực tuyệt đối với tài liệu).',
                ]
              : []),
            '',
            'YÊU CẦU TỪNG TRƯỜNG JSON:',
            '1. docDate: Ngày ban hành chính thức của văn bản (định dạng YYYY-MM-DD, hoặc ""). Kiểm tra kỹ CẢ phần tiêu đề đầu trang ("..., ngày ... tháng ... năm ...") LẪN phần chữ ký/con dấu cuối văn bản; KHÔNG nhầm với ngày của các văn bản "Căn cứ" hay ngày trong năm báo cáo.',
            '2. docDateRaw: Cụm ngày ban hành nguyên văn đọc được (hoặc "").',
            '3. docSymbol: Số và ký hiệu văn bản chính thức (vd "12-BC/ĐU", "45/BC-UBND", "08/QĐ-UBND", hoặc ""). Đọc kỹ cả số viết tay hoặc đóng dấu mực đỏ trên bản scan.',
            `4. taskCode: Mã nhiệm vụ liên quan nếu nêu trong văn bản hoặc tên tệp (vd NV-BT-01${knownCodes.length ? `; danh sách mã gợi ý: ${knownCodes.slice(0, 40).join(', ')}` : ''}; không rõ -> "").`,
            '5. extractedDeadline: Thời hạn hoàn thành / nộp báo cáo mới được giao trong văn bản nếu có (YYYY-MM-DD, hoặc "").',
            '6. extractedDeadlineRaw: Cụm thời hạn nguyên văn nếu có (hoặc "").',
            '7. documentRole: "evidence" (báo cáo, minh chứng kết quả, biên bản, tờ trình, quyết định/kế hoạch do đơn vị ban hành để thực hiện nhiệm vụ), "assignment" (văn bản giao nhiệm vụ cấp trên), hoặc "unknown".',
            '8. docTitle: Tên loại văn bản và trích yếu ngắn gọn, rõ ràng (vd "Báo cáo kết quả thực hiện công tác chuyển đổi số tháng 11/2026", hoặc "").',
            '9. summary: Tóm tắt cốt lõi 1–2 câu tiếng Việt (<= 350 ký tự) về kết quả thực hiện, kết luận hoặc nội dung quyết định/triển khai thực chất của văn bản. KHÔNG lặp lại nguyên văn tiêu đề `docTitle`, KHÔNG viết chung chung.',
            '10. keyResults: Trích xuất cụ thể, đầy đủ KẾT QUẢ THỰC HIỆN & SẢN PHẨM CHÍNH thành 2–7 gạch đầu dòng ("- ...") súc tích, rõ nghĩa để ghi trực tiếp vào ô "Kết quả, văn bản đã ban hành":',
            '   - Với Báo cáo / Tổng hợp / Biên bản: nêu rõ từng kết quả đã hoàn thành, số lượng/khối lượng, tỷ lệ %, diện tích, kinh phí, số hộ/người/tổ chức tham gia, tiến độ đạt được, và kết luận/kiến nghị chính.',
            '   - Với Quyết định / Kế hoạch / Công văn / Chương trình / Tờ trình đã ban hành: nêu rõ tên văn bản/chủ trương đã ban hành, nội dung trọng tâm, đối tượng/phạm vi áp dụng, tổ chức bộ máy hoặc các chỉ tiêu/mốc thực hiện chính.',
            '   - Với Bảng số liệu Excel hoặc Ảnh chụp hoạt động: tổng hợp số liệu then chốt theo cột/dòng quan trọng nhất hoặc mô tả rõ sự kiện, địa điểm, thành phần, kết quả ghi nhận.',
            '   - Chỉ dùng thông tin có thật trong tài liệu, tuyệt đối không bịa số liệu.',
            '11. confidence: "high" (đọc rõ toàn văn và thông tin), "medium" (đọc được ý chính nhưng thiếu vài chi tiết/mờ nhẹ), hoặc "low".',
            ...(askAiForFullContent
              ? [
                  '12. extractedContent: Nội dung chữ đọc được từ bản scan/ảnh theo từng đoạn ngắn gọn để đối chiếu.',
                ]
              : []),
          ];

          const contentParts: Array<
            { text: string } | { inlineData: { mimeType: string; data: string } }
          > = [{ text: promptLines.join('\n') }];

          if (directServerText) {
            const hints = hasTaskCtx
              ? [taskCtx?.code || '', taskCtx?.unit || '', taskCtx?.content || '']
              : [];
            contentParts.push({
              text: `\n--- NỘI DUNG TÀI LIỆU ---\n${condenseDocumentTextForAI(directServerText, 76000, hints)}`,
            });
          } else if (binaryBuf) {
            contentParts.push({
              inlineData: {
                mimeType,
                data: binaryBuf.toString('base64'),
              },
            });
          }

          const ai = getGeminiClient(apiKey);
          const schemaProperties: Record<string, { type: Type; enum?: string[] }> = {
            docDate: { type: Type.STRING },
            docDateRaw: { type: Type.STRING },
            docSymbol: { type: Type.STRING },
            taskCode: { type: Type.STRING },
            extractedDeadline: { type: Type.STRING },
            extractedDeadlineRaw: { type: Type.STRING },
            documentRole: {
              type: Type.STRING,
              enum: ['evidence', 'assignment', 'unknown'],
            },
            docTitle: { type: Type.STRING },
            summary: { type: Type.STRING },
            keyResults: { type: Type.STRING },
            confidence: {
              type: Type.STRING,
              enum: ['high', 'medium', 'low'],
            },
          };
          const schemaRequired = [
            'docDate',
            'docDateRaw',
            'docSymbol',
            'taskCode',
            'extractedDeadline',
            'extractedDeadlineRaw',
            'documentRole',
            'docTitle',
            'summary',
            'keyResults',
            'confidence',
          ];
          if (askAiForFullContent) {
            schemaProperties.extractedContent = { type: Type.STRING };
            schemaRequired.push('extractedContent');
          }

          const response = await generateContentWithRetry(ai, {
            model: 'gemini-4-hydrogen',
            contents: contentParts,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: schemaProperties,
                required: schemaRequired,
              },
            },
          });

          const rawText = (response.text || '')
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
          const parsed = JSON.parse(rawText || '{}') as {
            docDate?: string;
            docDateRaw?: string;
            docSymbol?: string;
            taskCode?: string;
            extractedDeadline?: string;
            extractedDeadlineRaw?: string;
            documentRole?: string;
            docTitle?: string;
            summary?: string;
            keyResults?: string;
            confidence?: string;
            extractedContent?: string;
          };

          const role =
            parsed.documentRole === 'evidence' || parsed.documentRole === 'assignment'
              ? parsed.documentRole
              : 'unknown';
          const confidence =
            parsed.confidence === 'high' || parsed.confidence === 'medium'
              ? parsed.confidence
              : 'low';

          const resolvedContent = directServerText
            ? directServerText.slice(0, 12000)
            : String(parsed.extractedContent || '').trim().slice(0, 12000);

          return {
            docDate: isValidISODate(parsed.docDate),
            docDateRaw: String(parsed.docDateRaw || '').trim().slice(0, 160),
            docSymbol: String(parsed.docSymbol || '').trim().slice(0, 120),
            taskCode: String(parsed.taskCode || '').trim().toUpperCase().slice(0, 60),
            extractedDeadline: isValidISODate(parsed.extractedDeadline),
            extractedDeadlineRaw: String(parsed.extractedDeadlineRaw || '').trim().slice(0, 160),
            documentRole: role,
            docTitle: String(parsed.docTitle || '').trim().slice(0, 400),
            summary: String(parsed.summary || '').trim().slice(0, 500),
            keyResults: String(parsed.keyResults || '').trim().slice(0, 2500),
            confidence,
            ...(includeContent ? { extractedContent: resolvedContent } : {}),
            analyzedAt: new Date().toISOString(),
          };
        });

        res.json(resultPayload);
      } catch (err) {
        const formatted = formatGeminiHttpError(err);
        res.status(formatted.status).json({
          error: `Không thể phân tích tài liệu qua AI: ${formatted.message}`,
        });
      }
    }
  );

  // Full verbatim document reading & per-agency task decomposition endpoint
  app.post(
    '/api/tasks/decompose-document',
    express.json({ limit: '25mb' }),
    requireTaskEditor,
    async (req: AuthenticatedRequest, res: Response) => {
      const apiKey = (process.env.GEMINI_API_KEY || '').trim();
      if (!apiKey) {
        res.status(503).json({
          error:
            'Chưa cấu hình GEMINI_API_KEY trên máy chủ. Vui lòng thiết lập GEMINI_API_KEY trong Settings > Secrets để đọc nguyên văn và phân rả nhiệm vụ.',
        });
        return;
      }

      const body = req.body as {
        fileName?: unknown;
        mimeType?: unknown;
        base64Data?: unknown;
        textContent?: unknown;
        unitOptions?: unknown;
        linhVucOptions?: unknown;
        dauMoiOptions?: unknown;
        nguonOptions?: unknown;
      };

      const fileName = String(body.fileName || '').trim().slice(0, 300);
      const mimeType = String(body.mimeType || '').trim().toLowerCase();

      if (!fileName) {
        res.status(400).json({ error: 'Thiếu tên tệp văn bản cần đọc.' });
        return;
      }
      if (!ALLOWED_ANALYZE_MIMES.has(mimeType)) {
        res.status(400).json({
          error: `Định dạng tài liệu (${mimeType || 'không rõ'}) chưa được hỗ trợ đọc và phân rả nhiệm vụ.`,
        });
        return;
      }

      const sanitizeOptionList = (raw: unknown, max = 80): string[] =>
        Array.isArray(raw)
          ? raw
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim().slice(0, 140))
              .slice(0, max)
          : [];

      const unitOptions = sanitizeOptionList(body.unitOptions, 80);
      const linhVucOptions = sanitizeOptionList(body.linhVucOptions, 40);
      const dauMoiOptions = sanitizeOptionList(body.dauMoiOptions, 40);
      const nguonOptions = sanitizeOptionList(body.nguonOptions, 30);

      let directExtractedText = '';

      try {
        let binaryBuf: Buffer | null = null;
        const contentParts: Array<
          { text: string } | { inlineData: { mimeType: string; data: string } }
        > = [];

        const preExtractedText =
          typeof body.textContent === 'string' ? body.textContent.trim() : '';

        if (
          mimeType === 'text/plain' ||
          mimeType === 'text/csv' ||
          mimeType === 'text/html'
        ) {
          let textData = preExtractedText;
          if (!textData && typeof body.base64Data === 'string') {
            const buf = Buffer.from(body.base64Data, 'base64');
            if (buf.byteLength > MAX_ANALYZE_BYTES) {
              res.status(413).json({ error: 'Tài liệu vượt quá giới hạn 15MB.' });
              return;
            }
            textData = buf.toString('utf8').trim();
          }
          if (!textData) {
            res.status(400).json({ error: 'Tài liệu văn bản trống, không có nội dung để đọc.' });
            return;
          }
          directExtractedText = textData;
        } else if (
          preExtractedText &&
          (mimeType ===
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
            mimeType ===
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
            mimeType === 'application/pdf')
        ) {
          directExtractedText = preExtractedText;
        } else {
          const b64 = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
          if (!b64) {
            res.status(400).json({ error: 'Thiếu dữ liệu nội dung tài liệu.' });
            return;
          }
          const buf = Buffer.from(b64, 'base64');
          if (buf.byteLength === 0) {
            res.status(400).json({ error: 'Dữ liệu tài liệu không hợp lệ.' });
            return;
          }
          if (buf.byteLength > MAX_ANALYZE_BYTES) {
            res.status(413).json({ error: 'Tài liệu vượt quá giới hạn 15MB để đọc và phân rả.' });
            return;
          }

          if (
            mimeType ===
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          ) {
            directExtractedText = (await extractDocxText(buf)).trim();
            if (!directExtractedText) {
              res.status(400).json({
                error: 'Không trích xuất được nội dung chữ từ tệp Word (.docx).',
              });
              return;
            }
          } else if (
            mimeType ===
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          ) {
            directExtractedText = (await extractXlsxText(buf)).trim();
            if (!directExtractedText) {
              res.status(400).json({
                error: 'Không trích xuất được bảng số liệu từ tệp Excel (.xlsx).',
              });
              return;
            }
          } else {
            binaryBuf = buf;
            contentParts.push({
              inlineData: {
                mimeType,
                data: buf.toString('base64'),
              },
            });
          }
        }

        // Only require Gemini to emit fullText when no extracted text exists (e.g. scanned PDF / image)
        const needAiFullText = !directExtractedText;
        const decomposeCacheKey = makeAiDocCacheKey([
          'decompose-v3',
          mimeType,
          fileName,
          needAiFullText ? '1' : '0',
          unitOptions.join('|'),
          linhVucOptions.join('|'),
          dauMoiOptions.join('|'),
          nguonOptions.join('|'),
          directExtractedText || binaryBuf || '',
        ]);

        const responsePayload = await runCachedAiDocTask(decomposeCacheKey, async () => {
          const promptText = [
            'Bạn là chuyên viên văn phòng Đảng ủy và UBND cấp xã tại Việt Nam.',
            `Hãy đọc kỹ và phân tích toàn bộ văn bản "${fileName}", sau đó thực hiện ĐỒNG THỜI hai việc:`,
            '',
            needAiFullText
              ? 'VIỆC 1 — ĐỌC TOÀN VĂN VĂN BẢN (OCR) & THÔNG TIN ĐẦU VĂN BẢN:'
              : 'VIỆC 1 — TRÍCH XUẤT THÔNG TIN ĐẦU VĂN BẢN (ĐÃ CÓ NGUYÊN VĂN KÈM THEO):',
            needAiFullText
              ? '- Đọc (OCR nếu là bản scan/ảnh chụp) nội dung chính văn bản vào `fullText` (số ký hiệu, ngày tháng, trích yếu, các điều/mục, bảng phân công, người ký).'
              : '- Đã có phần chữ trích xuất thô kèm theo nên KHÔNG cần chép lại nguyên văn; chỉ cần trích xuất thông tin đầu văn bản.',
            '- Trích xuất `docSymbol` (số, ký hiệu, vd "12-CV/ĐU"), `docDate` (YYYY-MM-DD), `docDateRaw`, `docTitle` (tên loại + trích yếu), `nguonSuggested` (' +
              (nguonOptions.length
                ? nguonOptions.join(' | ')
                : 'Ban Thường vụ Tỉnh ủy | Ban Thường vụ Đảng ủy | Thường trực Đảng ủy | UBND xã') +
              '; không rõ thì "").',
            '',
            'VIỆC 2 — PHÂN RẢ NHIỆM VỤ CỤ THỂ CHO TỪNG ĐƠN VỊ (`tasks`):',
            '- Cùng một văn bản có thể giao NHIỀU NHIỆM VỤ KHÁC NHAU cho CÁC ĐƠN VỊ KHÁC NHAU. Hãy đọc từng điều, mục, gạch đầu dòng, hoặc từng dòng bảng phân công để phân rả thành danh sách các nhiệm vụ riêng biệt theo từng đơn vị.',
            '- NGUYÊN TẮC TÁCH:',
            '  1) Mỗi đơn vị được giao phần việc riêng biệt (hoặc mảng công việc/chỉ tiêu/thời hạn riêng) PHẢI là 1 phần tử riêng trong mảng `tasks` với `donVi` là tên đơn vị đó và `noiDung` mô tả cụ thể, đầy đủ nhiệm vụ của riêng đơn vị đó.',
            '  2) Nếu 1 đơn vị được giao nhiều đầu việc liên quan nhau trong cùng văn bản, có thể gộp các đầu việc của chính đơn vị đó thành 1 phần tử rõ ràng theo từng gạch đầu dòng (hoặc tách riêng nếu có hạn hoàn thành / lĩnh vực khác hẳn nhau).',
            '  3) Chỉ giữ nhiều đơn vị trong cùng 1 phần tử khi văn bản giao một nhiệm vụ chung giống hệt nhau (ví dụ: "Các cơ quan, đơn vị thực hiện..."), nhưng nếu sau đó có phân công cụ thể từng đơn vị thì ưu tiên tách riêng từng đơn vị.',
            unitOptions.length
              ? `- Chuẩn hóa tên cơ quan vào \`donVi\` và \`phoiHop\` theo danh sách sau nếu tương ứng: ${unitOptions.join(' | ')}. Nếu không có trong danh sách thì giữ tên gốc trong văn bản.`
              : '- Ghi rõ tên cơ quan chủ trì vào `donVi` và cơ quan phối hợp vào `phoiHop` (ngăn cách bởi "; " nếu có nhiều đơn vị phối hợp).',
            '- `phoiHop`: các cơ quan phối hợp cho riêng nhiệm vụ đó (ngăn cách bởi "; ", không trùng `donVi`).',
            linhVucOptions.length
              ? `- \`linhVuc\` chọn chính xác theo nội dung từng nhiệm vụ trong: ${linhVucOptions.join(' | ')} (không rõ -> "").`
              : '- `linhVuc` ghi lĩnh vực hoặc "".',
            dauMoiOptions.length
              ? `- \`dauMoi\` chọn cơ quan đầu mối cho nhiệm vụ đó trong: ${dauMoiOptions.join(' | ')} (không rõ -> "").`
              : '- `dauMoi` ghi "" nếu không có.',
            '- `noiDung`: mô tả rõ ràng, chi tiết nhiệm vụ cụ thể của đơn vị đó (giữ nguyên số liệu, chỉ tiêu, yêu cầu báo cáo, địa bàn nếu có).',
            '- `han`: hạn hoàn thành riêng của nhiệm vụ đó dạng YYYY-MM-DD (nếu không ghi riêng thì lấy hạn chung của văn bản; không có -> "").',
            '- `hanRaw`: cụm từ thời hạn nguyên văn (hoặc "").',
            '- `sourceQuote`: trích dẫn chính xác câu/điều/mục/dòng bảng làm căn cứ phân công cho đơn vị đó.',
          ].join('\n');

          const finalParts: Array<
            { text: string } | { inlineData: { mimeType: string; data: string } }
          > = [{ text: promptText }, ...contentParts];

          if (directExtractedText) {
            finalParts.push({
              text: `\n--- NGUYÊN VĂN TÀI LIỆU ĐÃ TRÍCH XUẤT ---\n${condenseDocumentTextForAI(directExtractedText, 48000)}`,
            });
          }

          const ai = getGeminiClient(apiKey);
          const schemaProps: Record<string, unknown> = {
            docSymbol: { type: Type.STRING },
            docDate: { type: Type.STRING },
            docDateRaw: { type: Type.STRING },
            docTitle: { type: Type.STRING },
            nguonSuggested: { type: Type.STRING },
            ...(needAiFullText ? { fullText: { type: Type.STRING } } : {}),
            tasks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  donVi: { type: Type.STRING },
                  phoiHop: { type: Type.STRING },
                  dauMoi: { type: Type.STRING },
                  noiDung: { type: Type.STRING },
                  linhVuc: { type: Type.STRING },
                  han: { type: Type.STRING },
                  hanRaw: { type: Type.STRING },
                  sourceQuote: { type: Type.STRING },
                },
                required: [
                  'donVi',
                  'phoiHop',
                  'dauMoi',
                  'noiDung',
                  'linhVuc',
                  'han',
                  'hanRaw',
                  'sourceQuote',
                ],
              },
            },
          };
          const schemaRequired = [
            'docSymbol',
            'docDate',
            'docDateRaw',
            'docTitle',
            'nguonSuggested',
            ...(needAiFullText ? ['fullText'] : []),
            'tasks',
          ];

          const response = await generateContentWithRetry(ai, {
            model: 'gemini-4-hydrogen',
            contents: finalParts,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: schemaProps,
                required: schemaRequired,
              },
            },
          });

          const rawText = (response.text || '')
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
          const parsed = JSON.parse(rawText || '{}') as {
            docSymbol?: string;
            docDate?: string;
            docDateRaw?: string;
            docTitle?: string;
            nguonSuggested?: string;
            fullText?: string;
            tasks?: Array<{
              donVi?: string;
              phoiHop?: string;
              dauMoi?: string;
              noiDung?: string;
              linhVuc?: string;
              han?: string;
              hanRaw?: string;
              sourceQuote?: string;
            }>;
          };

          const aiFullText = String(parsed.fullText || '').trim();
          const resolvedFullText =
            directExtractedText && directExtractedText.length >= aiFullText.length
              ? directExtractedText
              : aiFullText || directExtractedText;

          const rawTasks = (Array.isArray(parsed.tasks) ? parsed.tasks : [])
            .map((item) => ({
              donVi: String(item.donVi || '').trim().slice(0, 600),
              phoiHop: String(item.phoiHop || '').trim().slice(0, 600),
              dauMoi: String(item.dauMoi || '').trim().slice(0, 160),
              noiDung: String(item.noiDung || '').trim().slice(0, 2500),
              linhVuc: String(item.linhVuc || '').trim().slice(0, 120),
              han: isValidISODate(item.han),
              hanRaw: String(item.hanRaw || '').trim().slice(0, 160),
              sourceQuote: String(item.sourceQuote || '').trim().slice(0, 600),
            }))
            .filter((item) => Boolean(item.noiDung || item.donVi));

          const splitUnits = (raw: string) =>
            raw
              .split(/[;\n]+/)
              .map((s) => s.replace(/\s+/g, ' ').trim())
              .filter(Boolean);

          const cleanTasks = rawTasks.slice(0, 40).map((item) => {
            const donViList: string[] = [];
            const donViKeys = new Set<string>();
            for (const u of splitUnits(item.donVi)) {
              const k = u.toLowerCase();
              if (!donViKeys.has(k)) {
                donViKeys.add(k);
                donViList.push(u);
              }
            }
            const phoiHopList: string[] = [];
            const phoiHopKeys = new Set<string>();
            for (const u of splitUnits(item.phoiHop)) {
              const k = u.toLowerCase();
              if (!donViKeys.has(k) && !phoiHopKeys.has(k)) {
                phoiHopKeys.add(k);
                phoiHopList.push(u);
              }
            }
            return {
              ...item,
              donVi: donViList.join('; ').slice(0, 600),
              phoiHop: phoiHopList.join('; ').slice(0, 600),
            };
          });

          return {
            docSymbol: String(parsed.docSymbol || '').trim().slice(0, 120),
            docDate: isValidISODate(parsed.docDate),
            docDateRaw: String(parsed.docDateRaw || '').trim().slice(0, 160),
            docTitle: String(parsed.docTitle || '').trim().slice(0, 400),
            nguonSuggested: String(parsed.nguonSuggested || '').trim().slice(0, 140),
            fullText: resolvedFullText.slice(0, 60000),
            tasks: cleanTasks,
            analyzedAt: new Date().toISOString(),
          };
        });

        res.json(responsePayload);
      } catch (err) {
        const formatted = formatGeminiHttpError(err);
        res.status(formatted.status).json({
          error: `Không thể đọc nguyên văn và phân rả nhiệm vụ: ${formatted.message}`,
        });
      }
    }
  );

  // ── Video Library API (chunked upload up to 2 GB, range stream, list, delete) ──
  app.get('/api/videos', (_req: Request, res: Response) => {
    const items: PublicVideoItem[] = [];
    for (const item of readVideosIndex()) {
      let existsLocally = false;
      try {
        existsLocally = fs.existsSync(resolveVideoFilePath(item.storageName));
      } catch {
        existsLocally = false;
      }
      if (!existsLocally && !item.driveFileId) {
        continue;
      }
      items.push(toPublicVideoItem(item, existsLocally));
    }
    items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    res.json({ videos: items, driveFolder: readVideoDriveConfig() });
  });

  app.post('/api/videos/drive-folder', requireTaskEditor, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as {
      folderId?: unknown;
      folderName?: unknown;
      folderUrl?: unknown;
      rootFolderId?: unknown;
    };
    const folderId = isValidDriveEntityId(body.folderId);
    const folderUrl = isSafeGoogleDriveUrl(body.folderUrl);
    if (!folderId || !folderUrl) {
      res.status(400).json({ error: 'Thông tin thư mục Google Drive lưu video không hợp lệ.' });
      return;
    }
    const cfg: VideoDriveFolderConfig = {
      folderId,
      folderName:
        String(body.folderName || 'Video tải lên').replace(/[\x00-\x1f]/g, '').trim().slice(0, 140) ||
        'Video tải lên',
      folderUrl,
      rootFolderId: isValidDriveEntityId(body.rootFolderId),
      updatedAt: new Date().toISOString(),
      updatedByName: req.authUser?.fullName || 'Quản trị viên',
    };
    saveVideoDriveConfig(cfg);
    res.json({ driveFolder: cfg });
  });

  app.post('/api/videos/upload/init', requireTaskEditor, (req: AuthenticatedRequest, res: Response) => {
    cleanupStaleVideoUploads();
    const body = req.body as {
      title?: unknown;
      fileName?: unknown;
      mimeType?: unknown;
      totalSize?: unknown;
    };

    const totalSize = Number(body.totalSize);
    if (!Number.isFinite(totalSize) || totalSize <= 0 || !Number.isInteger(totalSize)) {
      res.status(400).json({ error: 'Kích thước tệp video không hợp lệ.' });
      return;
    }
    if (totalSize > MAX_VIDEO_BYTES) {
      res.status(413).json({
        error: 'Video vượt quá dung lượng tối đa cho phép (2 GB).',
      });
      return;
    }

    const rawFileName =
      typeof body.fileName === 'string' && body.fileName.trim()
        ? body.fileName.trim()
        : `video-${Date.now()}.mp4`;
    const sanitizedFileName =
      path.basename(rawFileName).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 160) ||
      'video.mp4';
    const declaredMime = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';

    if (!isAllowedDeclaredVideoMeta(sanitizedFileName, declaredMime)) {
      res.status(400).json({
        error: 'Định dạng video không được hỗ trợ. Chỉ chấp nhận tệp MP4, WebM, MOV, M4V hoặc OGG.',
      });
      return;
    }

    const rawTitle = typeof body.title === 'string' ? body.title : '';
    const fallbackTitle = sanitizedFileName.replace(/\.[^.]+$/, '') || 'Video mới';
    const title = (rawTitle || fallbackTitle).replace(/[\x00-\x1f]/g, '').trim().slice(0, 140);

    const uploadId = `upl-${crypto.randomUUID()}`;
    const stagingPath = resolveStagingFilePath(uploadId);
    ensureVideosDir();
    fs.writeFileSync(stagingPath, Buffer.alloc(0));

    const now = Date.now();
    videoUploadSessions.set(uploadId, {
      uploadId,
      userId: req.authUser?.id || '',
      userName: req.authUser?.fullName || 'Quản trị viên',
      title: title || 'Video mới',
      fileName: sanitizedFileName,
      declaredMime,
      totalSize,
      receivedBytes: 0,
      createdAt: now,
      updatedAt: now,
    });

    res.status(201).json({
      uploadId,
      chunkSize: VIDEO_CHUNK_BYTES,
      maxBytes: MAX_VIDEO_BYTES,
    });
  });

  app.post(
    '/api/videos/upload/chunk/:uploadId',
    requireTaskEditor,
    express.raw({
      type: ['application/octet-stream', 'video/*'],
      limit: '8mb',
    }),
    (req: AuthenticatedRequest, res: Response) => {
      const uploadId = String(req.params.uploadId || '').trim();
      if (!/^upl-[a-zA-Z0-9-]{8,80}$/.test(uploadId)) {
        res.status(400).json({ error: 'Mã phiên tải lên không hợp lệ.' });
        return;
      }

      const session = videoUploadSessions.get(uploadId);
      if (!session) {
        res.status(404).json({ error: 'Phiên tải video không tồn tại hoặc đã hết hạn.' });
        return;
      }
      if (session.userId !== (req.authUser?.id || '')) {
        res.status(403).json({ error: 'Bạn không có quyền ghi vào phiên tải video này.' });
        return;
      }

      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0) {
        res.status(400).json({ error: 'Đoạn dữ liệu tải lên bị rỗng.' });
        return;
      }

      const rawOffset = safeDecodeHeader(req.headers['x-chunk-offset']);
      const offset = Number(rawOffset);
      if (Number.isInteger(offset) && offset >= 0 && offset + buf.length <= session.receivedBytes) {
        res.json({
          ok: true,
          receivedBytes: session.receivedBytes,
          totalSize: session.totalSize,
        });
        return;
      }
      if (!Number.isInteger(offset) || offset !== session.receivedBytes) {
        res.status(409).json({
          error: 'Thứ tự dữ liệu tải lên không khớp. Vui lòng thử tải lại.',
          expectedOffset: session.receivedBytes,
        });
        return;
      }
      if (session.receivedBytes + buf.length > session.totalSize) {
        res.status(413).json({
          error: 'Dung lượng nhận được vượt quá kích thước tệp đã khai báo.',
        });
        return;
      }

      const stagingPath = resolveStagingFilePath(uploadId);
      fs.appendFileSync(stagingPath, buf);
      session.receivedBytes += buf.length;
      session.updatedAt = Date.now();

      res.json({
        ok: true,
        receivedBytes: session.receivedBytes,
        totalSize: session.totalSize,
      });
    }
  );

  app.post('/api/videos/upload/complete/:uploadId', requireTaskEditor, (req: AuthenticatedRequest, res: Response) => {
    const uploadId = String(req.params.uploadId || '').trim();
    if (!/^upl-[a-zA-Z0-9-]{8,80}$/.test(uploadId)) {
      res.status(400).json({ error: 'Mã phiên tải lên không hợp lệ.' });
      return;
    }

    const session = videoUploadSessions.get(uploadId);
    if (!session) {
      res.status(404).json({ error: 'Phiên tải video không tồn tại hoặc đã hết hạn.' });
      return;
    }
    if (session.userId !== (req.authUser?.id || '')) {
      res.status(403).json({ error: 'Bạn không có quyền hoàn tất phiên tải video này.' });
      return;
    }

    const stagingPath = resolveStagingFilePath(uploadId);
    const cleanupStaging = () => {
      try {
        if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
      } catch {
        // ignore
      }
      videoUploadSessions.delete(uploadId);
    };

    if (!fs.existsSync(stagingPath) || session.receivedBytes !== session.totalSize) {
      cleanupStaging();
      res.status(400).json({ error: 'Tệp video chưa tải lên đủ dữ liệu. Vui lòng thử lại.' });
      return;
    }

    const headerBuf = readFileHeaderBytes(stagingPath, 512);
    const detected = resolveVideoFormat(session.fileName, session.declaredMime, headerBuf);
    if (!detected) {
      cleanupStaging();
      res.status(400).json({
        error: 'Nội dung tệp không phải video hợp lệ (chỉ hỗ trợ MP4, WebM, MOV, M4V, OGG).',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      driveFileId?: unknown;
      driveWebViewLink?: unknown;
      driveFolderId?: unknown;
      driveFolderUrl?: unknown;
      driveFolderName?: unknown;
      rootFolderId?: unknown;
    };
    const driveFileId = isValidDriveEntityId(body.driveFileId);
    const driveWebViewLink = isSafeGoogleDriveUrl(body.driveWebViewLink);
    const driveFolderId = isValidDriveEntityId(body.driveFolderId);
    const driveFolderUrl = isSafeGoogleDriveUrl(body.driveFolderUrl);

    const id = `vid-${crypto.randomUUID()}`;
    const storageName = `${id}${detected.ext}`;
    const targetPath = resolveVideoFilePath(storageName);
    ensureVideosDir();
    fs.renameSync(stagingPath, targetPath);
    videoUploadSessions.delete(uploadId);

    if (driveFolderId && driveFolderUrl) {
      saveVideoDriveConfig({
        folderId: driveFolderId,
        folderName:
          String(body.driveFolderName || 'Video tải lên')
            .replace(/[\x00-\x1f]/g, '')
            .trim()
            .slice(0, 140) || 'Video tải lên',
        folderUrl: driveFolderUrl,
        rootFolderId: isValidDriveEntityId(body.rootFolderId),
        updatedAt: new Date().toISOString(),
        updatedByName: session.userName,
      });
    }

    const item: StoredVideoItem = {
      id,
      title: session.title || 'Video mới',
      fileName: session.fileName,
      storageName,
      mimeType: detected.mimeType,
      size: session.totalSize,
      uploadedById: session.userId,
      uploadedByName: session.userName,
      createdAt: new Date().toISOString(),
      ...(driveFileId ? { driveFileId } : {}),
      ...(driveWebViewLink ? { driveWebViewLink } : {}),
      ...(driveFolderId ? { driveFolderId } : {}),
      ...(driveFolderUrl ? { driveFolderUrl } : {}),
    };

    const existing = readVideosIndex();
    saveVideosIndex([item, ...existing]);
    res.status(201).json({ video: toPublicVideoItem(item, true) });
  });

  app.patch('/api/videos/:id', requireTaskEditor, (req: AuthenticatedRequest, res: Response) => {
    const rawId = String(req.params.id || '').trim();
    if (!/^vid-[a-zA-Z0-9-]{8,80}$/.test(rawId)) {
      res.status(400).json({ error: 'Mã video không hợp lệ.' });
      return;
    }

    const items = readVideosIndex();
    const idx = items.findIndex((v) => v.id === rawId);
    if (idx === -1) {
      res.status(404).json({ error: 'Không tìm thấy video yêu cầu.' });
      return;
    }

    const current = items[idx];
    const isAdminUser = req.authUser?.role === 'admin';
    const isUploader = Boolean(req.authUser?.id && current.uploadedById === req.authUser.id);
    if (!isAdminUser && !isUploader) {
      res.status(403).json({
        error: 'Chỉ quản trị viên hoặc người đã tải lên mới có quyền cập nhật video này.',
      });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      title?: unknown;
      driveFileId?: unknown;
      driveWebViewLink?: unknown;
      driveFolderId?: unknown;
      driveFolderUrl?: unknown;
    };

    const nextTitle =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.replace(/[\x00-\x1f]/g, '').trim().slice(0, 140)
        : current.title;
    const driveFileId = isValidDriveEntityId(body.driveFileId) || current.driveFileId;
    const driveWebViewLink = isSafeGoogleDriveUrl(body.driveWebViewLink) || current.driveWebViewLink;
    const driveFolderId = isValidDriveEntityId(body.driveFolderId) || current.driveFolderId;
    const driveFolderUrl = isSafeGoogleDriveUrl(body.driveFolderUrl) || current.driveFolderUrl;

    const updated: StoredVideoItem = {
      ...current,
      title: nextTitle,
      ...(driveFileId ? { driveFileId } : {}),
      ...(driveWebViewLink ? { driveWebViewLink } : {}),
      ...(driveFolderId ? { driveFolderId } : {}),
      ...(driveFolderUrl ? { driveFolderUrl } : {}),
    };

    items[idx] = updated;
    saveVideosIndex(items);

    if (driveFolderId && driveFolderUrl) {
      saveVideoDriveConfig({
        folderId: driveFolderId,
        folderName: 'Video tải lên',
        folderUrl: driveFolderUrl,
        rootFolderId: readVideoDriveConfig()?.rootFolderId || '',
        updatedAt: new Date().toISOString(),
        updatedByName: req.authUser?.fullName || 'Quản trị viên',
      });
    }

    res.json({ video: toPublicVideoItem(updated) });
  });

  app.delete('/api/videos/upload/:uploadId', requireTaskEditor, (req: AuthenticatedRequest, res: Response) => {
    const uploadId = String(req.params.uploadId || '').trim();
    if (!/^upl-[a-zA-Z0-9-]{8,80}$/.test(uploadId)) {
      res.status(400).json({ error: 'Mã phiên tải lên không hợp lệ.' });
      return;
    }
    const session = videoUploadSessions.get(uploadId);
    if (!session) {
      res.json({ ok: true });
      return;
    }
    if (session.userId !== (req.authUser?.id || '') && req.authUser?.role !== 'admin') {
      res.status(403).json({ error: 'Không có quyền hủy phiên tải này.' });
      return;
    }
    try {
      const stagingPath = resolveStagingFilePath(uploadId);
      if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
    } catch {
      // ignore
    }
    videoUploadSessions.delete(uploadId);
    res.json({ ok: true });
  });

  const handleVideoStreamRequest = (req: Request, res: Response) => {
    const rawId = String(req.params.id || '').trim();
    if (!/^vid-[a-zA-Z0-9-]{8,80}$/.test(rawId)) {
      res.status(400).json({ error: 'Mã video không hợp lệ.' });
      return;
    }

    const item = readVideosIndex().find((v) => v.id === rawId);
    if (!item) {
      res.status(404).json({ error: 'Không tìm thấy video yêu cầu.' });
      return;
    }

    let filePath = '';
    try {
      filePath = resolveVideoFilePath(item.storageName);
    } catch {
      res.status(404).json({ error: 'Tệp video không hợp lệ.' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Tệp video không còn tồn tại trên máy chủ.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    if (fileSize <= 0) {
      res.status(404).json({ error: 'Tệp video bị rỗng.' });
      return;
    }

    const isDownload = req.query.download === '1';
    const rawMime = item.mimeType || 'video/mp4';
    // Serve .mov inline as video/mp4 so Chromium/Edge/Firefox decode H.264 MOV streams reliably
    const streamMime = !isDownload && rawMime === 'video/quicktime' ? 'video/mp4' : rawMime;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', streamMime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (isDownload) {
      const safeName = item.fileName.replace(/["\\\r\n]/g, '_') || `${item.id}.mp4`;
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`
      );
    }

    if (req.method === 'HEAD') {
      res.status(200);
      res.setHeader('Content-Length', String(fileSize));
      res.end();
      return;
    }

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const rangeSpec = rangeHeader.replace(/^bytes=/, '').split(',')[0].trim();
      const dashIdx = rangeSpec.indexOf('-');
      const startStr = dashIdx >= 0 ? rangeSpec.slice(0, dashIdx).trim() : rangeSpec;
      const endStr = dashIdx >= 0 ? rangeSpec.slice(dashIdx + 1).trim() : '';

      let start: number;
      let requestedEnd: number;

      if (!startStr && endStr) {
        // Suffix range: bytes=-N
        const suffixLength = Number.parseInt(endStr, 10);
        if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
          res.status(416);
          res.setHeader('Content-Range', `bytes */${fileSize}`);
          res.end();
          return;
        }
        start = Math.max(0, fileSize - suffixLength);
        requestedEnd = fileSize - 1;
      } else {
        start = startStr ? Number.parseInt(startStr, 10) : 0;
        requestedEnd = endStr ? Number.parseInt(endStr, 10) : fileSize - 1;
      }

      if (
        !Number.isFinite(start) ||
        !Number.isFinite(requestedEnd) ||
        start < 0 ||
        requestedEnd < start ||
        start >= fileSize
      ) {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        res.end();
        return;
      }

      const maxWindowEnd = isDownload
        ? fileSize - 1
        : Math.min(fileSize - 1, start + STREAM_RANGE_CHUNK_BYTES - 1);
      const safeEnd = Math.min(requestedEnd, maxWindowEnd, fileSize - 1);
      const chunkSize = safeEnd - start + 1;

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${safeEnd}/${fileSize}`);
      res.setHeader('Content-Length', String(chunkSize));
      const stream = fs.createReadStream(filePath, { start, end: safeEnd });
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
      return;
    }

    if (!isDownload && fileSize > STREAM_RANGE_CHUNK_BYTES) {
      const safeEnd = Math.min(fileSize - 1, STREAM_RANGE_CHUNK_BYTES - 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes 0-${safeEnd}/${fileSize}`);
      res.setHeader('Content-Length', String(safeEnd + 1));
      const stream = fs.createReadStream(filePath, { start: 0, end: safeEnd });
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
      });
      stream.pipe(res);
      return;
    }

    res.status(200);
    if (fileSize <= 16 * 1024 * 1024) {
      res.setHeader('Content-Length', String(fileSize));
    }
    const stream = fs.createReadStream(filePath);
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
  };

  app.head('/api/videos/:id/stream', handleVideoStreamRequest);
  app.get('/api/videos/:id/stream', handleVideoStreamRequest);

  app.delete('/api/videos/:id', requireTaskEditor, (req: AuthenticatedRequest, res: Response) => {
    const rawId = String(req.params.id || '').trim();
    if (!/^vid-[a-zA-Z0-9-]{8,80}$/.test(rawId)) {
      res.status(400).json({ error: 'Mã video không hợp lệ.' });
      return;
    }

    const items = readVideosIndex();
    const target = items.find((v) => v.id === rawId);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy video cần xóa.' });
      return;
    }

    const isAdminUser = req.authUser?.role === 'admin';
    const isUploader = Boolean(req.authUser?.id && target.uploadedById === req.authUser.id);
    if (!isAdminUser && !isUploader) {
      res.status(403).json({
        error: 'Chỉ quản trị viên hoặc người đã tải lên mới có quyền xóa video này.',
      });
      return;
    }

    try {
      const filePath = resolveVideoFilePath(target.storageName);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // ignore invalid or missing file cleanup
    }

    saveVideosIndex(items.filter((v) => v.id !== rawId));
    res.json({ ok: true, id: rawId });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Không tìm thấy endpoint API yêu cầu.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (!req.path.startsWith('/api')) {
      next(err);
      return;
    }

    const errObj = err as { type?: string; status?: number; statusCode?: number; message?: string };
    const statusCode = Number(errObj?.statusCode || errObj?.status || 500);
    if (errObj?.type === 'entity.too.large' || statusCode === 413) {
      const isVideoUpload = req.path.startsWith('/api/videos/upload');
      res.status(413).json({
        error: isVideoUpload
          ? 'Video vượt quá dung lượng cho phép (tối đa 2 GB).'
          : 'Tài liệu vượt quá dung lượng truyền tải cho phép (tối đa 15 MB). Vui lòng nén nhỏ tệp hoặc chia bớt trang.',
      });
      return;
    }
    if (errObj?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      res.status(400).json({
        error: 'Dữ liệu gửi lên máy chủ không đúng định dạng JSON hợp lệ.',
      });
      return;
    }

    res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({
      error: errObj?.message || 'Lỗi máy chủ nội bộ khi xử lý yêu cầu API.',
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
