export interface TaskAssignmentFileMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
}

export interface TaskHistoryItem {
  luc: string;
  nd?: string;
  td?: number;
  tt?: string;
  ttCu?: string;
  vb?: string;
}

export interface DriveEvidenceItem {
  fileId: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime: string;
  createdTime?: string;
  folderId: string;
  folderName: string;
  unitName: string;
  extractedCode: string;
  docSymbol?: string;
  docDate?: string;
  dateSource?: 'document' | 'filename' | 'modifiedTime';
  docDateRaw?: string;
  extractedDeadline?: string;
  docTitle?: string;
  aiSummary?: string;
  keyResults?: string;
  documentRole?: 'evidence' | 'assignment' | 'unknown';
  analyzedAt?: string;
  analysisError?: string;
  syncedAt: string;
}

export interface DriveFolderInfo {
  id: string;
  name: string;
  webViewLink: string;
  modifiedTime?: string;
}

export interface UnitDriveMapping {
  unitName: string;
  folderId: string;
  folderName: string;
  folderUrl: string;
  fileCount: number;
  matchedCount: number;
  matchType: 'auto' | 'manual' | 'unlinked';
}

export interface DriveScannedFile {
  fileId: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  modifiedTime: string;
  createdTime?: string;
  folderId: string;
  folderName: string;
  unitName: string;
  extractedCode: string;
  docSymbol?: string;
  docDate?: string;
  dateSource?: 'document' | 'filename' | 'modifiedTime';
  docDateRaw?: string;
  extractedDeadline?: string;
  docTitle?: string;
  aiSummary?: string;
  keyResults?: string;
  documentRole?: 'evidence' | 'assignment' | 'unknown';
  analyzedAt?: string;
  analysisError?: string;
  matchedTaskId?: string;
  matchedTaskMa?: string;
  status: 'matched' | 'unmatched';
}

export interface DriveSyncSummary {
  rootFolderId: string;
  rootFolderName: string;
  rootFolderUrl: string;
  lastSyncedAt: string;
  totalSubfolders: number;
  linkedUnits: number;
  totalFiles: number;
  matchedFiles: number;
  updatedTasks: number;
  createdTasks: number;
  unmatchedFiles: number;
}

export type LeadershipTitle =
  | 'Bí thư Đảng ủy'
  | 'Phó Bí thư Thường trực'
  | 'Phó Bí thư, Chủ tịch UBND xã';

export type LeadershipRole = 'direct' | 'monitor';

export interface LeadershipAssignment {
  chucDanh: LeadershipTitle;
  vaiTro: LeadershipRole;
}

export type TaskWeight = 1 | 2 | 3;

export interface Task {
  id: string;
  ma: string;
  nguon: string;
  vanBan: string;
  linhVuc: string;
  noiDung: string;
  donVi: string;
  phoiHop?: string;
  lanhDaoPhuTrach?: LeadershipAssignment[];
  trongSo?: number;
  hanGoc?: string;
  han?: string;
  hanLap?: boolean;
  dinhKy?: string;
  cvTheoDoi?: string;
  cvTay?: boolean;
  chuTriUB?: string;
  dauMoi?: string;
  vbPhanCong?: string;
  vbGiaoFile?: TaskAssignmentFileMeta;
  minhChungFile?: TaskAssignmentFileMeta;
  trangThai: string;
  tienDo?: number;
  ketQua?: string;
  ngayBanHanh?: string;
  ghiChu?: string;
  lichSu?: TaskHistoryItem[];
  minhChung?: DriveEvidenceItem[];
  taoLuc?: string;
  capNhat?: string;
}

export interface VanBanDoc {
  id: string;
  kyHieu: string;
  ngay?: string;
  nguon?: string;
  so?: string;
  soNhiemVu?: number;
  taoLuc?: string;
  trichYeu?: string;
  ghiChu?: string;
}

export interface DuLieuPayload {
  docLap?: boolean;
  luuLuc?: string;
  tasks: Task[];
  vanban?: VanBanDoc[];
  congKhai?: boolean;
}

export type StatusKey = 'quahan' | 'saphan' | 'dang' | 'xong';
export type StatusCssGroup = 'crit' | 'warn' | 'neutral' | 'good';

export interface StatusInfo {
  k: StatusKey;
  nhom: StatusCssGroup;
  l: string;
  d?: number;
  treHan?: number;
}

export interface DashboardCounts {
  tong: number;
  xong: number;
  dang: number;
  saphan: number;
  quahan: number;
  kq?: number;
}

export interface CommuneRow {
  hang: number;
  xa: string;
  loai: 'Xã' | 'Phường' | 'Đặc khu' | string;
  giao: number;
  ht: number;
  ht_tre: number;
  dth: number;
  qh: number;
  tl: number;
  diem: number;
  tru_tre?: number;
  tru_qh?: number;
  qh_ngay: number;
  tre_ngay: number;
  xep_loai: 'Tốt' | 'Khá' | string;
  ten_ngan?: string;
}

export interface CommuneTaskDetail {
  ht: string[];
  tre: string[];
  dth: string[];
  qh: string[];
  tn?: Record<string, number>;
  qn?: Record<string, number>;
  codes?: Record<string, string>;
}

export interface CommuneDataset {
  moc: string;
  rows: CommuneRow[];
  nv: Record<string, [string, string]>;
  unitNv?: Record<string, Record<string, [string, string]>>;
  ds: Record<string, CommuneTaskDetail>;
}

export type TabId =
  | 'tong-quan'
  | 'danh-sach'
  | 'xep-hang'
  | 'to-chuc-dang'
  | 'chi-tieu-ktxh'
  | 'chi-tieu-nq57'
  | 'chi-tieu-dang-vien'
  | 'theo-doi-dau-tu-cong'
  | 'lien-ket-drive'
  | 'quan-tri'
  | 'nhat-ky';
export type StatsGroupKey = 'nguon' | 'vanBan' | 'donVi' | 'linhVuc' | 'dauMoi' | 'lanhDao';
export type DateFilterType = 'han' | 'giao' | 'capnhat';
export type SortType = 'han' | 'ma' | 'moi' | 'dv';

export type AccountRole = 'admin' | 'editor' | 'viewer';

export interface AdminAccount {
  id: string;
  uid?: string;
  inviteId?: string;
  linkedUid?: string;
  email?: string;
  phone: string;
  fullName: string;
  role: AccountRole;
  unitName: string;
  active: boolean;
  authMethod?: 'google' | 'phone';
  viewerKey?: string;
  editorKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthStatusResponse {
  bootstrapRequired: boolean;
  envPasscodeConfigured: boolean;
  totalAccounts: number;
  suggestedAdmin: { phone: string; fullName: string } | null;
}

export type TaskMissingFieldKey =
  | ''
  | 'nguon'
  | 'vanBan'
  | 'donVi'
  | 'linhVuc'
  | 'dauMoi'
  | 'lanhDao'
  | 'han'
  | 'any';

export interface ListFilters {
  q: string;
  tt: string;
  nguon: string;
  vanBan: string;
  donVi: string;
  linhVuc: string;
  dauMoi: string;
  lanhDao?: string;
  lanhDaoVaiTro?: 'direct' | 'all';
  kq?: '' | 'co' | 'chua';
  thieu?: TaskMissingFieldKey;
  ngayloai: DateFilterType;
  tu: string;
  den: string;
  nhanh: string;
  sx: SortType;
}

export interface TooltipData {
  t: string;
  r: Array<[string, string, string | number]>;
  c?: string;
}

export interface SocioEconomicIndicator {
  id: string;
  stt: string;
  chiTieu: string;
  chiTieuKeHoach: string;
  chiTieuHoanThanh: string;
  tyLeDat: string;
  ghiChu: string;
}

export interface SocioEconomicDataset {
  nam: number;
  tieuDe: string;
  capNhatLuc?: string;
  tepNguon?: string;
  rows: SocioEconomicIndicator[];
}

export interface PublicInvestmentProject {
  id: string;
  stt: string;
  tenDuAn: string;
  nguonVonChuDauTu: string;
  keHoachVon: string;
  daGiaiNgan: string;
  tyLeGiaiNgan: string;
  tienDoThucHien: string;
  ghiChu: string;
}

export interface PublicInvestmentDataset {
  nam: number;
  tieuDe: string;
  capNhatLuc?: string;
  tepNguon?: string;
  rows: PublicInvestmentProject[];
}



