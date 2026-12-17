import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Award,
  ChevronDown,
  ClipboardList,
  Cpu,
  Flag,
  HardDrive,
  History,
  Landmark,
  LayoutDashboard,
  LogIn,
  Menu,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { AddTaskModal } from './components/AddTaskModal';
import { AdminTab } from './components/AdminTab';
import {
  AssignmentDocViewerModal,
  type DocViewerKind,
  type LocalAssignmentDocPreview,
} from './components/AssignmentDocViewerModal';
import { CommuneRankingTab } from './components/CommuneRankingTab';
import { formatUnitList, parseUnitList } from './components/CoordinatingUnitsField';
import { DongSonBackdrop } from './components/DongSonBackdrop';
import { DriveSyncTab } from './components/DriveSyncTab';
import { FloatingTooltip } from './components/FloatingTooltip';
import { OverviewTab } from './components/OverviewTab';
import { PublicInvestmentTab } from './components/PublicInvestmentTab';
import { SidebarVideoPanel } from './components/SidebarVideoPanel';
import { SocioEconomicTab } from './components/SocioEconomicTab';
import {
  TaskDetailModal,
  type ExternalKetQuaDraft,
} from './components/TaskDetailModal';
import { TaskListTab } from './components/TaskListTab';
import { UpdateLogTab } from './components/UpdateLogTab';
import {
  appGoogleSignIn,
  clearAccessToken,
  clearDriveTokenOnly,
  getAccessToken,
  getFirebaseIdToken,
  googleSignIn,
  logout,
  onAppAuthStateChanged,
} from './services/firebaseAuth';
import {
  createDefaultCommuneDataset,
  createDefaultPartyOrgDataset,
  deleteTaskAssignmentFile,
  ensureInitialWorkspaceSeed,
  formatFirestoreSyncError,
  loadCommuneSeedData,
  resolveAuthorizedUser,
  resolvePhoneAccess,
  saveFirestoreDriveState,
  saveFirestoreNq57,
  saveFirestorePartyDevelopment,
  saveFirestorePartyDriveState,
  saveFirestorePublicInvestment,
  saveFirestoreSocioEconomic,
  saveFirestoreTasks,
  subscribePhoneAccessStatus,
  subscribeWorkspace,
  type TaskWriterContext,
} from './services/firestoreSync';
import {
  DEFAULT_DRIVE_FOLDER_URL,
  DEFAULT_PARTY_DRIVE_FOLDER_ID,
  DEFAULT_PARTY_DRIVE_FOLDER_URL,
  DriveAuthExpiredError,
  analysisCacheKey,
  analyzeDriveFileWithAI,
  applyDriveSync,
  buildEffectiveUnitMappings,
  computeLiveCommuneDataset,
  ensureDriveVideoFolder,
  fetchDriveFolderTree,
  isDriveFileAnalyzable,
  listDriveVideosInFolder,
  type DriveDocumentAnalysisResult,
  type DriveFolderTreeResult,
  type DriveUploadedVideoFile,
} from './services/googleDrive';
import {
  persistVideoDriveFolderConfig,
  syncExistingVideoToDrive,
  type VideoDriveFolderConfig,
  type VideoItem,
} from './services/videoLibrary';
import type {
  AdminAccount,
  CommuneDataset,
  DriveEvidenceItem,
  DriveFolderInfo,
  DriveScannedFile,
  DriveSyncSummary,
  ListFilters,
  PublicInvestmentDataset,
  SocioEconomicDataset,
  TabId,
  Task,
  UnitDriveMapping,
  VanBanDoc,
} from './types/mission';
import {
  DEFAULT_COMMUNE_UNIT_NAMES,
  PARTY_ORG_NAMES,
  canonicalNguon,
  chuanNgayChu,
  chuanNgayNV,
  gioVN,
  khoaVB,
  p2,
} from './utils/missionHelpers';
import {
  createDefaultPublicInvestmentDataset,
  normalizePublicInvestmentDataset,
} from './utils/publicInvestment';
import {
  createDefaultNq57Dataset,
  createDefaultPartyDevelopmentDataset,
  createDefaultSocioEconomicDataset,
  normalizeNq57Dataset,
  normalizePartyDevelopmentDataset,
  normalizeSocioEconomicDataset,
} from './utils/socioEconomic';

const KHOA_TQ = 'theo-doi-nhiem-vu-tinh-uy:pham-vi';
const KHOA_DRIVE_URL = 'theo-doi-nhiem-vu-hl:drive-url';
const KHOA_DRIVE_OVERRIDES = 'theo-doi-nhiem-vu-hl:drive-overrides';
const KHOA_PARTY_DRIVE_URL = 'theo-doi-nhiem-vu-hl:party-drive-url';
const KHOA_PARTY_DRIVE_OVERRIDES = 'theo-doi-nhiem-vu-hl:party-drive-overrides';
const KHOA_DRIVE_AUTO_SYNC = 'theo-doi-nhiem-vu-hl:drive-auto-sync';
const KHOA_DRIVE_AUTO_CREATE = 'theo-doi-nhiem-vu-hl:drive-auto-create';
const KHOA_DRIVE_AUTO_ANALYZE = 'theo-doi-nhiem-vu-hl:drive-auto-analyze';

const VALID_TABS: TabId[] = [
  'tong-quan',
  'danh-sach',
  'xep-hang',
  'to-chuc-dang',
  'chi-tieu-ktxh',
  'chi-tieu-nq57',
  'chi-tieu-dang-vien',
  'theo-doi-dau-tu-cong',
  'lien-ket-drive',
  'quan-tri',
  'nhat-ky',
];

const DEFAULT_UNITS = DEFAULT_COMMUNE_UNIT_NAMES;

const EMPTY_FILTERS: ListFilters = {
  q: '',
  tt: '',
  nguon: '',
  vanBan: '',
  donVi: '',
  linhVuc: '',
  dauMoi: '',
  lanhDao: '',
  lanhDaoVaiTro: undefined,
  kq: '',
  thieu: '',
  ngayloai: 'han',
  tu: '',
  den: '',
  nhanh: '',
  sx: 'han',
};

function readStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function parseInitialHash(): {
  tab: TabId;
  xa?: string;
  listParams?: Partial<ListFilters>;
} {
  const raw = (window.location.hash || '').slice(1);
  const [tabRaw, qStr] = raw.split('?');
  const tab = VALID_TABS.includes(tabRaw as TabId) ? (tabRaw as TabId) : 'tong-quan';
  if (!qStr) return { tab };

  try {
    const sp = new URLSearchParams(qStr);
    if (tab === 'xep-hang' || tab === 'to-chuc-dang') {
      return { tab, xa: sp.get('xa') || undefined };
    }
    const listParams: Partial<ListFilters> = {};
    const keys: Array<keyof ListFilters> = [
      'q',
      'tt',
      'nguon',
      'vanBan',
      'donVi',
      'linhVuc',
      'dauMoi',
      'lanhDao',
      'tu',
      'den',
    ];
    for (const k of keys) {
      const val = sp.get(k);
      if (val) (listParams[k] as string) = val;
    }
    const vaiTro = sp.get('lanhDaoVaiTro');
    if (vaiTro === 'direct' || vaiTro === 'all') {
      listParams.lanhDaoVaiTro = vaiTro;
    }
    const kq = sp.get('kq');
    if (kq === 'co' || kq === 'chua') {
      listParams.kq = kq;
    }
    const thieu = sp.get('thieu');
    if (
      thieu === 'nguon' ||
      thieu === 'vanBan' ||
      thieu === 'donVi' ||
      thieu === 'linhVuc' ||
      thieu === 'dauMoi' ||
      thieu === 'lanhDao' ||
      thieu === 'han' ||
      thieu === 'any'
    ) {
      listParams.thieu = thieu;
    }
    if (listParams.tu || listParams.den) {
      listParams.ngayloai = 'han';
    }
    return { tab, listParams };
  } catch {
    return { tab };
  }
}

export default function App() {
  const initialHash = useMemo(() => parseInitialHash(), []);

  const [activeTab, setActiveTab] = useState<TabId>(initialHash.tab);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [vanbanMap, setVanbanMap] = useState<Record<string, VanBanDoc>>({});
  const [savedAt, setSavedAt] = useState<string>('');
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadErrorReason, setLoadErrorReason] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [baseCommuneData, setBaseCommuneData] = useState<CommuneDataset>(() =>
    createDefaultCommuneDataset()
  );
  const [basePartyOrgData, setBasePartyOrgData] = useState<CommuneDataset>(() =>
    createDefaultPartyOrgDataset()
  );
  const [socioEconomic, setSocioEconomic] = useState<SocioEconomicDataset>(() =>
    createDefaultSocioEconomicDataset()
  );
  const [nq57, setNq57] = useState<SocioEconomicDataset>(() =>
    createDefaultNq57Dataset()
  );
  const [partyDevelopment, setPartyDevelopment] = useState<SocioEconomicDataset>(() =>
    createDefaultPartyDevelopmentDataset()
  );
  const [publicInvestment, setPublicInvestment] = useState<PublicInvestmentDataset>(() =>
    createDefaultPublicInvestmentDataset()
  );
  const [deepLinkXa, setDeepLinkXa] = useState<string | undefined>(initialHash.xa);

  const [selectedNguon, setSelectedNguon] = useState<string>(() => {
    const saved = readStorageJson<{ nguon?: string } | null>(KHOA_TQ, null);
    const raw = saved && typeof saved === 'object' ? String(saved.nguon || '') : '';
    return raw === '__OTHER__' ? '__OTHER__' : canonicalNguon(raw);
  });

  const [filters, setFilters] = useState<ListFilters>(() => ({
    ...EMPTY_FILTERS,
    ...(initialHash.listParams || {}),
  }));

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [viewingDocTaskId, setViewingDocTaskId] = useState<string | null>(null);
  const [viewingDocKind, setViewingDocKind] = useState<DocViewerKind>('assignment');
  const [previewLocalDoc, setPreviewLocalDoc] = useState<LocalAssignmentDocPreview | null>(null);
  const [externalKetQuaDraft, setExternalKetQuaDraft] = useState<ExternalKetQuaDraft | null>(null);
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [addTaskDecomposeMode, setAddTaskDecomposeMode] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [expandedNavGroups, setExpandedNavGroups] = useState<{
    'chi-tieu': boolean;
    'he-thong': boolean;
  }>(() => ({
    'chi-tieu':
      initialHash.tab === 'chi-tieu-ktxh' ||
      initialHash.tab === 'chi-tieu-nq57' ||
      initialHash.tab === 'chi-tieu-dang-vien' ||
      initialHash.tab === 'theo-doi-dau-tu-cong',
    'he-thong':
      initialHash.tab === 'lien-ket-drive' ||
      initialHash.tab === 'nhat-ky' ||
      initialHash.tab === 'quan-tri',
  }));
  const [toast, setToast] = useState<string | null>(null);
  const [todayTick, setTodayTick] = useState(() => new Date());

  // Firebase Auth & RBAC states
  const [authReady, setAuthReady] = useState(false);
  const [authGateError, setAuthGateError] = useState<string | null>(null);
  const [currentAdmin, setCurrentAdmin] = useState<AdminAccount | null>(null);
  const [authUser, setAuthUser] = useState<User | null>(null);

  // Google Drive Sync states
  const [driveScope, setDriveScope] = useState<'commune' | 'party'>('commune');
  const [hasDriveToken, setHasDriveToken] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [driveSyncError, setDriveSyncError] = useState<string | null>(null);
  const [isSyncingPartyDrive, setIsSyncingPartyDrive] = useState(false);
  const [partySyncError, setPartySyncError] = useState<string | null>(null);

  const [driveUrl, setDriveUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(KHOA_DRIVE_URL) || DEFAULT_DRIVE_FOLDER_URL;
    } catch {
      return DEFAULT_DRIVE_FOLDER_URL;
    }
  });
  const [customOverrides, setCustomOverrides] = useState<Record<string, string>>(() =>
    readStorageJson<Record<string, string>>(KHOA_DRIVE_OVERRIDES, {})
  );
  const [partyDriveUrl, setPartyDriveUrl] = useState<string>(() => {
    try {
      return localStorage.getItem(KHOA_PARTY_DRIVE_URL) || DEFAULT_PARTY_DRIVE_FOLDER_URL;
    } catch {
      return DEFAULT_PARTY_DRIVE_FOLDER_URL;
    }
  });
  const [partyCustomOverrides, setPartyCustomOverrides] = useState<Record<string, string>>(() =>
    readStorageJson<Record<string, string>>(KHOA_PARTY_DRIVE_OVERRIDES, {})
  );
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() =>
    readStorageJson<boolean>(KHOA_DRIVE_AUTO_SYNC, true)
  );
  const [autoCreateMissingTasks, setAutoCreateMissingTasks] = useState<boolean>(() =>
    readStorageJson<boolean>(KHOA_DRIVE_AUTO_CREATE, true)
  );
  const [autoAnalyzeDocs, setAutoAnalyzeDocs] = useState<boolean>(() =>
    readStorageJson<boolean>(KHOA_DRIVE_AUTO_ANALYZE, true)
  );
  const [analyzingProgress, setAnalyzingProgress] = useState<{
    done: number;
    total: number;
    currentName: string;
  } | null>(null);
  const [analyzingFileId, setAnalyzingFileId] = useState<string | null>(null);

  const [discoveredFolders, setDiscoveredFolders] = useState<DriveFolderInfo[]>([]);
  const [driveMappings, setDriveMappings] = useState<UnitDriveMapping[]>([]);
  const [scannedFiles, setScannedFiles] = useState<DriveScannedFile[]>([]);
  const [driveSummary, setDriveSummary] = useState<DriveSyncSummary | null>(null);

  const [partyDiscoveredFolders, setPartyDiscoveredFolders] = useState<DriveFolderInfo[]>([]);
  const [partyDriveMappings, setPartyDriveMappings] = useState<UnitDriveMapping[]>([]);
  const [partyScannedFiles, setPartyScannedFiles] = useState<DriveScannedFile[]>([]);
  const [partyDriveSummary, setPartyDriveSummary] = useState<DriveSyncSummary | null>(null);

  const [appVideos, setAppVideos] = useState<VideoItem[]>([]);
  const [videoDriveFolder, setVideoDriveFolder] = useState<VideoDriveFolderConfig | null>(null);
  const [driveVideos, setDriveVideos] = useState<DriveUploadedVideoFile[]>([]);
  const [loadingDriveVideos, setLoadingDriveVideos] = useState(false);
  const [driveVideoError, setDriveVideoError] = useState<string | null>(null);
  const [syncingDriveVideoId, setSyncingDriveVideoId] = useState<string | null>(null);

  const lastTreeRef = useRef<DriveFolderTreeResult | null>(null);
  const lastPartyTreeRef = useRef<DriveFolderTreeResult | null>(null);
  const analysisCacheRef = useRef<Record<string, DriveDocumentAnalysisResult>>({});
  const analysisErrorsRef = useRef<Record<string, string>>({});
  const tasksRef = useRef<Task[]>(tasks);
  tasksRef.current = tasks;
  const vanbanListRef = useRef<VanBanDoc[]>([]);
  const seededRef = useRef(false);
  const isAdmin = currentAdmin?.role === 'admin';
  const canEditTasks = currentAdmin?.role === 'admin' || currentAdmin?.role === 'editor';
  const taskWriter = useMemo<TaskWriterContext | undefined>(() => {
    if (!currentAdmin) return undefined;
    return {
      uid: currentAdmin.uid || currentAdmin.id,
      authMethod: currentAdmin.authMethod,
      viewerKey: currentAdmin.viewerKey,
      editorKey: currentAdmin.editorKey,
    };
  }, [
    currentAdmin?.uid,
    currentAdmin?.id,
    currentAdmin?.authMethod,
    currentAdmin?.viewerKey,
    currentAdmin?.editorKey,
  ]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Refresh current date every 30 minutes
  useEffect(() => {
    const id = setInterval(() => setTodayTick(new Date()), 30 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const isIndicatorTabActive =
    activeTab === 'chi-tieu-ktxh' ||
    activeTab === 'chi-tieu-nq57' ||
    activeTab === 'chi-tieu-dang-vien' ||
    activeTab === 'theo-doi-dau-tu-cong';
  const isSystemTabActive =
    activeTab === 'lien-ket-drive' || activeTab === 'nhat-ky' || activeTab === 'quan-tri';

  useEffect(() => {
    if (isIndicatorTabActive) {
      setExpandedNavGroups((prev) => (prev['chi-tieu'] ? prev : { ...prev, 'chi-tieu': true }));
    }
  }, [isIndicatorTabActive]);

  useEffect(() => {
    if (isSystemTabActive) {
      setExpandedNavGroups((prev) => (prev['he-thong'] ? prev : { ...prev, 'he-thong': true }));
    }
  }, [isSystemTabActive]);

  const switchTab = useCallback((tab: TabId) => {
    setActiveTab(tab);
    setMobileNavOpen(false);
    if (
      tab === 'chi-tieu-ktxh' ||
      tab === 'chi-tieu-nq57' ||
      tab === 'chi-tieu-dang-vien' ||
      tab === 'theo-doi-dau-tu-cong'
    ) {
      setExpandedNavGroups((prev) => (prev['chi-tieu'] ? prev : { ...prev, 'chi-tieu': true }));
    } else if (tab === 'lien-ket-drive' || tab === 'nhat-ky' || tab === 'quan-tri') {
      setExpandedNavGroups((prev) => (prev['he-thong'] ? prev : { ...prev, 'he-thong': true }));
    }
    try {
      history.replaceState(null, '', `#${tab}`);
    } catch {
      // ignore
    }
  }, []);

  // Listen to Firebase Auth state & resolve authorized RBAC profile
  useEffect(() => {
    let active = true;
    const unsubscribe = onAppAuthStateChanged((user) => {
      if (!active) return;
      setAuthUser(user);
      if (!user) {
        clearDriveTokenOnly();
        setHasDriveToken(false);
        setCurrentAdmin((prev) => (prev?.authMethod === 'phone' ? prev : null));
        seededRef.current = false;
        setAuthReady(true);
        return;
      }

      void resolveAuthorizedUser(user)
        .then((res) => {
          if (!active) return;
          if (res.authorized) {
            setCurrentAdmin(res.account);
            setAuthGateError(null);
            if (res.account.role === 'admin' && !seededRef.current) {
              seededRef.current = true;
              void ensureInitialWorkspaceSeed(res.account.uid || res.account.id).catch((err) => {
                notify(err instanceof Error ? err.message : 'Không khởi tạo được dữ liệu mẫu.');
              });
            }
          } else {
            clearDriveTokenOnly();
            setHasDriveToken(false);
            setCurrentAdmin((prev) => (prev?.authMethod === 'phone' ? prev : null));
            setAuthGateError(res.reason);
          }
        })
        .catch((err) => {
          if (!active) return;
          clearDriveTokenOnly();
          setHasDriveToken(false);
          setCurrentAdmin((prev) => (prev?.authMethod === 'phone' ? prev : null));
          setAuthGateError(
            err instanceof Error
              ? err.message
              : 'Không xác minh được tài khoản với cơ sở dữ liệu Firebase.'
          );
        })
        .finally(() => {
          if (active) setAuthReady(true);
        });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [notify]);

  // Monitor active phone-access sessions for live lock/deletion or permission changes
  useEffect(() => {
    if (!currentAdmin || currentAdmin.authMethod !== 'phone') return;
    const unsubscribe = subscribePhoneAccessStatus(
      currentAdmin.id,
      (reason) => {
        setCurrentAdmin(null);
        setTasks([]);
        setVanbanMap({});
        vanbanListRef.current = [];
        setLoaded(false);
        setLoadError(false);
        setAuthGateError(reason);
        notify(reason);
      },
      (status) => {
        setCurrentAdmin((prev) => {
          if (!prev || prev.authMethod !== 'phone') return prev;
          const nextUnit = status.unitName || prev.unitName;
          const nextViewer = status.viewerKey || prev.viewerKey;
          const changed =
            prev.role !== status.role ||
            prev.editorKey !== status.editorKey ||
            prev.viewerKey !== nextViewer ||
            prev.unitName !== nextUnit;
          if (!changed) return prev;

          if (prev.role !== status.role) {
            notify(
              status.role === 'editor'
                ? 'Quản trị viên đã phân quyền Nhập nhiệm vụ cho số điện thoại này.'
                : 'Quản trị viên đã thu hồi quyền nhập nhiệm vụ (chuyển về Chỉ xem).'
            );
          }

          return {
            ...prev,
            role: status.role,
            viewerKey: nextViewer,
            editorKey: status.editorKey,
            unitName: nextUnit,
          };
        });
      }
    );
    return () => unsubscribe();
  }, [currentAdmin?.id, currentAdmin?.authMethod, notify]);

  // Subscribe to public read-only Firestore workspace immediately (or viewer mirror for phone sessions)
  useEffect(() => {
    let active = true;
    setLoaded(false);
    setLoadError(false);
    setLoadErrorReason(null);
    setSyncError(null);

    void loadCommuneSeedData().then((xh) => {
      if (active) setBaseCommuneData(xh);
    });

    const viewerKey =
      currentAdmin?.authMethod === 'phone' ? currentAdmin.viewerKey : undefined;

    const unsubscribe = subscribeWorkspace(
      {
      onTasks: (state) => {
        if (!active) return;
        const seenIds = new Set<string>();
        const normalizedTasks = (Array.isArray(state.tasks) ? state.tasks : [])
          .filter((t): t is Task => Boolean(t && typeof t === 'object'))
          .map((t, idx) => {
            const norm = chuanNgayNV(t, idx);
            let uid = norm.id;
            if (seenIds.has(uid)) {
              uid = `${uid}-${idx}`;
            }
            seenIds.add(uid);
            return uid === norm.id ? norm : { ...norm, id: uid };
          });
        const mergedMap = new Map<string, Task>();
        for (const t of normalizedTasks) mergedMap.set(t.id, t);

        const vbList = (Array.isArray(state.vanban) ? state.vanban : [])
          .filter((v): v is VanBanDoc => Boolean(v && typeof v === 'object'))
          .map((v) => ({
            ...v,
            kyHieu: chuanNgayChu(typeof v.kyHieu === 'string' ? v.kyHieu : String(v.kyHieu || '')),
            trichYeu: typeof v.trichYeu === 'string' ? chuanNgayChu(v.trichYeu) : v.trichYeu,
          }));
        vanbanListRef.current = vbList;
        const vbMap: Record<string, VanBanDoc> = {};
        for (const nv of vbList) {
          vbMap[khoaVB(nv.kyHieu)] = nv;
        }

        setTasks([...mergedMap.values()]);
        setVanbanMap(vbMap);
        setSavedAt(state.luuLuc || '');
        setLoaded(true);
        setLoadError(false);
        setLoadErrorReason(null);
      },
      onSocioEconomic: (dataset) => {
        if (!active) return;
        setSocioEconomic(normalizeSocioEconomicDataset(dataset));
      },
      onNq57: (dataset) => {
        if (!active) return;
        setNq57(normalizeNq57Dataset(dataset));
      },
      onPartyDevelopment: (dataset) => {
        if (!active) return;
        setPartyDevelopment(normalizePartyDevelopmentDataset(dataset));
      },
      onPublicInvestment: (dataset) => {
        if (!active) return;
        setPublicInvestment(normalizePublicInvestmentDataset(dataset));
      },
      onDrive: (drive) => {
        if (!active) return;
        if (drive.driveUrl) setDriveUrl(drive.driveUrl);
        setCustomOverrides(drive.customOverrides || {});
        setDiscoveredFolders(drive.discoveredFolders || []);
        setDriveMappings(drive.driveMappings || []);
        const loadedFiles = drive.scannedFiles || [];
        setScannedFiles(loadedFiles);

        const hydratedCache: Record<string, DriveDocumentAnalysisResult> = {
          ...analysisCacheRef.current,
        };
        for (const sf of loadedFiles) {
          if (sf && sf.fileId && sf.analyzedAt) {
            hydratedCache[analysisCacheKey(sf.fileId, sf.modifiedTime)] = {
              docDate: sf.docDate || '',
              docDateRaw: sf.docDateRaw || '',
              docSymbol: sf.docSymbol || '',
              taskCode: sf.extractedCode || '',
              extractedDeadline: sf.extractedDeadline || '',
              extractedDeadlineRaw: '',
              documentRole: sf.documentRole || 'unknown',
              summary: sf.aiSummary || '',
              confidence: 'high',
              analyzedAt: sf.analyzedAt,
            };
          }
        }
        analysisCacheRef.current = hydratedCache;
        setDriveSummary(drive.driveSummary || null);
      },
      onPartyDrive: (drive) => {
        if (!active) return;
        if (drive.driveUrl) setPartyDriveUrl(drive.driveUrl);
        setPartyCustomOverrides(drive.customOverrides || {});
        setPartyDiscoveredFolders(drive.discoveredFolders || []);
        setPartyDriveMappings(drive.driveMappings || []);
        const loadedFiles = drive.scannedFiles || [];
        setPartyScannedFiles(loadedFiles);

        const hydratedCache: Record<string, DriveDocumentAnalysisResult> = {
          ...analysisCacheRef.current,
        };
        for (const sf of loadedFiles) {
          if (sf && sf.fileId && sf.analyzedAt) {
            hydratedCache[analysisCacheKey(sf.fileId, sf.modifiedTime)] = {
              docDate: sf.docDate || '',
              docDateRaw: sf.docDateRaw || '',
              docSymbol: sf.docSymbol || '',
              taskCode: sf.extractedCode || '',
              extractedDeadline: sf.extractedDeadline || '',
              extractedDeadlineRaw: '',
              documentRole: sf.documentRole || 'unknown',
              summary: sf.aiSummary || '',
              confidence: 'high',
              analyzedAt: sf.analyzedAt,
            };
          }
        }
        analysisCacheRef.current = hydratedCache;
        setPartyDriveSummary(drive.driveSummary || null);
      },
      onError: (err) => {
        if (!active) return;
        const msg = formatFirestoreSyncError(err);
        setLoadError(true);
        setLoadErrorReason(msg);
        notify(msg);
      },
      },
      viewerKey
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [currentAdmin?.authMethod, currentAdmin?.viewerKey, notify]);

  // Redirect non-admin users away from admin-only Drive tab
  useEffect(() => {
    if ((!currentAdmin || currentAdmin.role !== 'admin') && activeTab === 'lien-ket-drive') {
      setActiveTab('tong-quan');
    }
  }, [currentAdmin, activeTab]);

  // Hash navigation listener
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseInitialHash();
      setActiveTab(parsed.tab);
      if (parsed.xa) setDeepLinkXa(parsed.xa);
      if (parsed.tab === 'danh-sach' && parsed.listParams) {
        setFilters({ ...EMPTY_FILTERS, ...parsed.listParams });
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const unitNames = useMemo(() => {
    const fromCommune = baseCommuneData?.rows?.length
      ? baseCommuneData.rows.map((r) => r.xa)
      : [];
    return [...new Set([...fromCommune, ...DEFAULT_UNITS])];
  }, [baseCommuneData]);

  const effectiveDriveMappings = useMemo(
    () =>
      buildEffectiveUnitMappings(
        unitNames,
        driveMappings,
        customOverrides,
        discoveredFolders
      ),
    [unitNames, driveMappings, customOverrides, discoveredFolders]
  );

  const effectivePartyDriveMappings = useMemo(
    () =>
      buildEffectiveUnitMappings(
        PARTY_ORG_NAMES,
        partyDriveMappings,
        partyCustomOverrides,
        partyDiscoveredFolders
      ),
    [partyDriveMappings, partyCustomOverrides, partyDiscoveredFolders]
  );

  const liveCommuneData = useMemo(
    () => computeLiveCommuneDataset(baseCommuneData, tasks),
    [baseCommuneData, tasks]
  );

  const livePartyOrgData = useMemo(
    () => computeLiveCommuneDataset(basePartyOrgData, tasks),
    [basePartyOrgData, tasks]
  );

  const persistTasks = useCallback(
    (nextTasks: Task[]) => {
      if (!canEditTasks || !taskWriter) return;
      setTasks(nextTasks);
      const nowISO = new Date().toISOString();
      void saveFirestoreTasks(taskWriter, nextTasks, vanbanListRef.current, nowISO)
        .then((savedIso) => {
          if (savedIso) setSavedAt(savedIso);
          setSyncError(null);
        })
        .catch((err) => {
          const msg = formatFirestoreSyncError(err);
          setSyncError(msg);
          notify(msg);
        });
    },
    [canEditTasks, taskWriter, notify]
  );

  const applyTreeAndUpdate = useCallback(
    (
      tree: DriveFolderTreeResult,
      currentTasks: Task[],
      overrides: Record<string, string>,
      allowAutoCreate: boolean
    ) => {
      const result = applyDriveSync({
        tree,
        tasks: currentTasks,
        unitNames,
        customOverrides: overrides,
        autoCreateMissingTasks: allowAutoCreate,
        analysisResults: analysisCacheRef.current,
        analysisErrors: analysisErrorsRef.current,
      });

      tasksRef.current = result.updatedTasks;
      setTasks(result.updatedTasks);
      setDiscoveredFolders(tree.unitSubfolders);
      setDriveMappings(result.mappings);
      setScannedFiles(result.scannedFiles);
      setDriveSummary(result.summary);

      if (currentAdmin && isAdmin) {
        const adminUid = currentAdmin.uid || currentAdmin.id;
        void saveFirestoreDriveState(adminUid, {
          driveUrl,
          customOverrides: overrides,
          discoveredFolders: tree.unitSubfolders,
          driveMappings: result.mappings,
          scannedFiles: result.scannedFiles,
          driveSummary: result.summary,
          tasks: result.updatedTasks,
          vanban: vanbanListRef.current,
        })
          .then((savedIso) => {
            if (savedIso) setSavedAt(savedIso);
            setSyncError(null);
          })
          .catch((err) => {
            const msg = formatFirestoreSyncError(err);
            setSyncError(msg);
            notify(msg);
          });
      }

      return result;
    },
    [unitNames, driveUrl, currentAdmin, isAdmin, notify]
  );

  const applyPartyTreeAndUpdate = useCallback(
    (
      tree: DriveFolderTreeResult,
      currentTasks: Task[],
      overrides: Record<string, string>,
      allowAutoCreate: boolean
    ) => {
      const result = applyDriveSync({
        tree,
        tasks: currentTasks,
        unitNames: PARTY_ORG_NAMES,
        customOverrides: overrides,
        autoCreateMissingTasks: allowAutoCreate,
        analysisResults: analysisCacheRef.current,
        analysisErrors: analysisErrorsRef.current,
      });

      tasksRef.current = result.updatedTasks;
      setTasks(result.updatedTasks);
      setPartyDiscoveredFolders(tree.unitSubfolders);
      setPartyDriveMappings(result.mappings);
      setPartyScannedFiles(result.scannedFiles);
      setPartyDriveSummary(result.summary);

      if (currentAdmin && isAdmin) {
        const adminUid = currentAdmin.uid || currentAdmin.id;
        void saveFirestorePartyDriveState(adminUid, {
          driveUrl: partyDriveUrl,
          customOverrides: overrides,
          discoveredFolders: tree.unitSubfolders,
          driveMappings: result.mappings,
          scannedFiles: result.scannedFiles,
          driveSummary: result.summary,
          tasks: result.updatedTasks,
          vanban: vanbanListRef.current,
        })
          .then((savedIso) => {
            if (savedIso) setSavedAt(savedIso);
            setSyncError(null);
          })
          .catch((err) => {
            const msg = formatFirestoreSyncError(err);
            setSyncError(msg);
            notify(msg);
          });
      }

      return result;
    },
    [partyDriveUrl, currentAdmin, isAdmin, notify]
  );

  const analyzeFilesBatch = useCallback(
    async (
      files: DriveScannedFile[],
      explicitToken?: string,
      forceReanalyze = false,
      silent = false,
      targetScope: 'commune' | 'party' = 'commune'
    ) => {
      if (!isAdmin) return;
      const adminToken = await getFirebaseIdToken();
      if (!adminToken) {
        if (!silent) {
          notify('Phiên đăng nhập chưa sẵn sàng để phân tích tài liệu.');
        }
        return;
      }

      const driveToken = explicitToken || (await getAccessToken());
      if (!driveToken) {
        setHasDriveToken(false);
        if (!silent) {
          notify('Vui lòng kết nối Google Drive để đọc nội dung tài liệu.');
        }
        return;
      }

      const targets = files.filter((f) => {
        if (!isDriveFileAnalyzable(f.mimeType)) return false;
        if (forceReanalyze) return true;
        return !analysisCacheRef.current[analysisCacheKey(f.fileId, f.modifiedTime)];
      });

      if (targets.length === 0) {
        if (!silent) {
          notify('Tất cả tài liệu hỗ trợ đã được phân tích nội dung.');
        }
        return;
      }

      const setActiveScopeError =
        targetScope === 'party' ? setPartySyncError : setDriveSyncError;
      setActiveScopeError(null);
      let successCount = 0;
      let fatalError: string | null = null;

      try {
        if (targetScope === 'party') {
          if (!lastPartyTreeRef.current) {
            lastPartyTreeRef.current = await fetchDriveFolderTree(
              driveToken,
              partyDriveUrl,
              partyCustomOverrides,
              DEFAULT_PARTY_DRIVE_FOLDER_ID
            );
          }
        } else if (!lastTreeRef.current) {
          lastTreeRef.current = await fetchDriveFolderTree(
            driveToken,
            driveUrl,
            customOverrides
          );
        }

        const knownCodes = tasksRef.current.map((t) => t.ma).filter(Boolean);
        let cursor = 0;
        let completedCount = 0;
        const workerCount = Math.min(4, targets.length);

        const runWorker = async () => {
          while (true) {
            if (fatalError) return;
            const idx = cursor++;
            if (idx >= targets.length) return;
            const f = targets[idx];
            const key = analysisCacheKey(f.fileId, f.modifiedTime);
            setAnalyzingProgress({
              done: completedCount,
              total: targets.length,
              currentName: f.name,
            });
            setAnalyzingFileId(f.fileId);

            try {
              const analysis = await analyzeDriveFileWithAI({
                accessToken: driveToken,
                adminToken,
                fileId: f.fileId,
                fileName: f.name,
                mimeType: f.mimeType,
                knownCodes,
              });
              analysisCacheRef.current[key] = analysis;
              delete analysisErrorsRef.current[key];
              successCount++;
            } catch (err) {
              if (err instanceof DriveAuthExpiredError) {
                throw err;
              }
              const msg =
                err instanceof Error ? err.message : 'Không thể phân tích tài liệu.';
              analysisErrorsRef.current[key] = msg;
              if (
                msg.includes('GEMINI_API_KEY') ||
                msg.includes('Settings > Secrets') ||
                msg.includes('403')
              ) {
                fatalError = msg;
              }
            } finally {
              completedCount++;
              setAnalyzingProgress({
                done: completedCount,
                total: targets.length,
                currentName: f.name,
              });
            }
          }
        };

        await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

        if (targetScope === 'party') {
          if (lastPartyTreeRef.current) {
            applyPartyTreeAndUpdate(
              lastPartyTreeRef.current,
              tasksRef.current,
              partyCustomOverrides,
              autoCreateMissingTasks
            );
          }
        } else if (lastTreeRef.current) {
          applyTreeAndUpdate(
            lastTreeRef.current,
            tasksRef.current,
            customOverrides,
            autoCreateMissingTasks
          );
        }

        if (fatalError) {
          setActiveScopeError(fatalError);
          if (!silent) notify(fatalError);
        } else if (!silent) {
          notify(
            `Đã phân tích ${successCount}/${targets.length} tài liệu và cập nhật ngày ban hành, hạn hoàn thành.`
          );
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearAccessToken();
          setHasDriveToken(false);
        }
        const message =
          err instanceof Error ? err.message : 'Không thể phân tích tài liệu từ Google Drive.';
        setActiveScopeError(message);
        if (!silent) notify(message);
      } finally {
        setAnalyzingProgress(null);
        setAnalyzingFileId(null);
      }
    },
    [
      isAdmin,
      driveUrl,
      customOverrides,
      partyDriveUrl,
      partyCustomOverrides,
      autoCreateMissingTasks,
      applyTreeAndUpdate,
      applyPartyTreeAndUpdate,
      notify,
    ]
  );

  const runDriveSync = useCallback(
    async (explicitToken?: string, silent = false) => {
      if (!isAdmin) return;
      const token = explicitToken || (await getAccessToken());
      if (!token) {
        setHasDriveToken(false);
        if (!silent) {
          notify('Vui lòng kết nối Google Drive để đồng bộ minh chứng.');
        }
        return;
      }

      setIsSyncingDrive(true);
      setDriveSyncError(null);
      try {
        const tree = await fetchDriveFolderTree(token, driveUrl, customOverrides);
        lastTreeRef.current = tree;
        const result = applyTreeAndUpdate(
          tree,
          tasksRef.current,
          customOverrides,
          autoCreateMissingTasks
        );

        if (!silent) {
          if (result.summary.updatedTasks > 0 || result.summary.createdTasks > 0) {
            notify(
              `Đã đồng bộ Drive: khớp ${result.summary.matchedFiles} tệp, cập nhật ${result.summary.updatedTasks} nhiệm vụ.`
            );
          } else {
            notify(
              `Đã quét ${result.summary.totalSubfolders} thư mục, ${result.summary.totalFiles} tệp minh chứng.`
            );
          }
        }

        if (autoAnalyzeDocs) {
          const unanalyzed = result.scannedFiles.filter(
            (f) =>
              isDriveFileAnalyzable(f.mimeType) &&
              !analysisCacheRef.current[analysisCacheKey(f.fileId, f.modifiedTime)]
          );
          if (unanalyzed.length > 0) {
            setIsSyncingDrive(false);
            await analyzeFilesBatch(unanalyzed, token, false, silent, 'commune');
          }
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearAccessToken();
          setHasDriveToken(false);
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Không thể đồng bộ dữ liệu từ Google Drive.';
        setDriveSyncError(message);
        if (!silent) {
          notify(message);
        }
      } finally {
        setIsSyncingDrive(false);
      }
    },
    [
      isAdmin,
      driveUrl,
      customOverrides,
      autoCreateMissingTasks,
      autoAnalyzeDocs,
      applyTreeAndUpdate,
      analyzeFilesBatch,
      notify,
    ]
  );

  const runPartyDriveSync = useCallback(
    async (explicitToken?: string, silent = false) => {
      if (!isAdmin) return;
      const token = explicitToken || (await getAccessToken());
      if (!token) {
        setHasDriveToken(false);
        if (!silent) {
          notify('Vui lòng kết nối Google Drive để đồng bộ minh chứng tổ chức Đảng.');
        }
        return;
      }

      setIsSyncingPartyDrive(true);
      setPartySyncError(null);
      try {
        const tree = await fetchDriveFolderTree(
          token,
          partyDriveUrl,
          partyCustomOverrides,
          DEFAULT_PARTY_DRIVE_FOLDER_ID
        );
        lastPartyTreeRef.current = tree;
        const result = applyPartyTreeAndUpdate(
          tree,
          tasksRef.current,
          partyCustomOverrides,
          autoCreateMissingTasks
        );

        if (!silent) {
          if (result.summary.updatedTasks > 0 || result.summary.createdTasks > 0) {
            notify(
              `Đã đồng bộ Drive tổ chức Đảng: liên kết ${result.summary.linkedUnits}/${PARTY_ORG_NAMES.length} tổ chức, khớp ${result.summary.matchedFiles} tệp.`
            );
          } else {
            notify(
              `Đã quét Drive tổ chức Đảng: liên kết ${result.summary.linkedUnits}/${PARTY_ORG_NAMES.length} tổ chức (${result.summary.totalFiles} tệp).`
            );
          }
        }

        if (autoAnalyzeDocs) {
          const unanalyzed = result.scannedFiles.filter(
            (f) =>
              isDriveFileAnalyzable(f.mimeType) &&
              !analysisCacheRef.current[analysisCacheKey(f.fileId, f.modifiedTime)]
          );
          if (unanalyzed.length > 0) {
            setIsSyncingPartyDrive(false);
            await analyzeFilesBatch(unanalyzed, token, false, silent, 'party');
          }
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearAccessToken();
          setHasDriveToken(false);
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Không thể đồng bộ dữ liệu tổ chức Đảng từ Google Drive.';
        setPartySyncError(message);
        if (!silent) {
          notify(message);
        }
      } finally {
        setIsSyncingPartyDrive(false);
      }
    },
    [
      isAdmin,
      partyDriveUrl,
      partyCustomOverrides,
      autoCreateMissingTasks,
      autoAnalyzeDocs,
      applyPartyTreeAndUpdate,
      analyzeFilesBatch,
      notify,
    ]
  );

  // Periodic auto-sync every 5 minutes when authenticated as admin with Drive token
  useEffect(() => {
    if (!isAdmin || !hasDriveToken || !autoSyncEnabled) return;
    const id = setInterval(() => {
      void (async () => {
        await runDriveSync(undefined, true);
        await runPartyDriveSync(undefined, true);
      })();
    }, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [isAdmin, hasDriveToken, autoSyncEnabled, runDriveSync, runPartyDriveSync]);

  const handleAppGoogleLogin = useCallback(async () => {
    try {
      setAuthGateError(null);
      await appGoogleSignIn();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      const rawMsg = err instanceof Error ? err.message : '';
      let msg = rawMsg || 'Đăng nhập Google không thành công. Vui lòng thử lại.';
      if (code === 'auth/unauthorized-domain' || rawMsg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'tên miền hiện tại';
        msg = `Tên miền "${host}" chưa được cấp phép trong Firebase Authentication (Authorized domains). Vào Firebase Console → Authentication → Settings → Authorized domains → Add domain để thêm "${host}".`;
      } else if (code === 'auth/popup-blocked' || rawMsg.includes('auth/popup-blocked')) {
        msg = 'Trình duyệt đang chặn cửa sổ bật lên (pop-up) đăng nhập Google. Vui lòng cho phép pop-up rồi thử lại.';
      }
      setAuthGateError(msg);
      notify(msg);
    }
  }, [notify]);

  const handlePhoneAccess = useCallback(
    async (phone: string) => {
      try {
        setAuthGateError(null);
        const res = await resolvePhoneAccess(phone);
        if (!res.authorized) {
          setAuthGateError(res.reason);
          notify(res.reason);
          return;
        }
        setCurrentAdmin(res.account);
        if (activeTab === 'quan-tri') {
          switchTab('tong-quan');
        }
        notify(`Đã mở quyền truy cập theo số điện thoại ${res.account.phone}.`);
      } catch (err) {
        const msg = formatFirestoreSyncError(err);
        setAuthGateError(msg);
        notify(msg);
      }
    },
    [activeTab, switchTab, notify]
  );

  const handleDriveTokenExpired = useCallback(() => {
    clearAccessToken();
    setHasDriveToken(false);
  }, []);

  const ensureAndLoadDriveVideoFolder = useCallback(
    async (explicitToken?: string, silent = false) => {
      const token = explicitToken || (await getAccessToken());
      if (!token) {
        setHasDriveToken(false);
        if (!silent) {
          notify('Vui lòng kết nối Google Drive để mở mục lưu video.');
        }
        return null;
      }

      setLoadingDriveVideos(true);
      setDriveVideoError(null);
      try {
        const folder = await ensureDriveVideoFolder(token, driveUrl);
        let savedConfig: VideoDriveFolderConfig = {
          ...folder,
          updatedAt: new Date().toISOString(),
        };
        if (canEditTasks && authUser) {
          try {
            savedConfig = await persistVideoDriveFolderConfig(folder);
          } catch {
            // Non-blocking if backend persistence fails
          }
        }
        setVideoDriveFolder(savedConfig);
        const files = await listDriveVideosInFolder(token, folder.folderId);
        setDriveVideos(files);
        if (!silent) {
          notify(`Đã mở mục "${folder.folderName}" trên Google Drive (${files.length} video).`);
        }
        return savedConfig;
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          handleDriveTokenExpired();
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể kết nối tới mục lưu video trên Google Drive.';
        setDriveVideoError(msg);
        if (!silent) {
          notify(msg);
        }
        return null;
      } finally {
        setLoadingDriveVideos(false);
      }
    },
    [driveUrl, canEditTasks, authUser, handleDriveTokenExpired, notify]
  );

  const handleConnectDriveForVideo = useCallback(async (): Promise<string | null> => {
    setIsLoggingIn(true);
    setDriveVideoError(null);
    try {
      const { user, accessToken } = await googleSignIn();
      setAuthUser(user);
      setHasDriveToken(true);
      void ensureAndLoadDriveVideoFolder(accessToken, true);
      return accessToken;
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Kết nối Google Drive không thành công. Vui lòng thử lại.';
      setDriveVideoError(message);
      notify(message);
      return null;
    } finally {
      setIsLoggingIn(false);
    }
  }, [ensureAndLoadDriveVideoFolder, notify]);

  const handleSyncAppVideoToDrive = useCallback(
    async (video: VideoItem) => {
      if (syncingDriveVideoId) return;
      try {
        setSyncingDriveVideoId(video.id);
        setDriveVideoError(null);
        let token = await getAccessToken();
        if (!token) {
          token = await handleConnectDriveForVideo();
        }
        if (!token) return;
        const { video: updated, driveFolder } = await syncExistingVideoToDrive(
          video,
          token,
          driveUrl
        );
        setAppVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
        setVideoDriveFolder({
          ...driveFolder,
          updatedAt: new Date().toISOString(),
        });
        const files = await listDriveVideosInFolder(token, driveFolder.folderId);
        setDriveVideos(files);
        notify(`Đã lưu video "${updated.title}" vào mục "${driveFolder.folderName}" trên Drive.`);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          handleDriveTokenExpired();
        }
        const msg =
          err instanceof Error ? err.message : 'Không thể lưu video lên Google Drive.';
        setDriveVideoError(msg);
        notify(msg);
      } finally {
        setSyncingDriveVideoId(null);
      }
    },
    [syncingDriveVideoId, handleConnectDriveForVideo, driveUrl, handleDriveTokenExpired, notify]
  );

  const handleGoogleSignInForScope = useCallback(
    async (targetScope: 'commune' | 'party') => {
      setIsLoggingIn(true);
      setDriveSyncError(null);
      setPartySyncError(null);
      try {
        const { user, accessToken } = await googleSignIn();
        setAuthUser(user);
        setHasDriveToken(true);
        if (targetScope === 'party') {
          await runPartyDriveSync(accessToken, false);
          await runDriveSync(accessToken, true);
        } else {
          await runDriveSync(accessToken, false);
          await runPartyDriveSync(accessToken, true);
        }
        void ensureAndLoadDriveVideoFolder(accessToken, true);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Đăng nhập Google Drive không thành công. Vui lòng thử lại.';
        if (targetScope === 'party') {
          setPartySyncError(message);
        } else {
          setDriveSyncError(message);
        }
        notify(message);
      } finally {
        setIsLoggingIn(false);
      }
    },
    [runDriveSync, runPartyDriveSync, ensureAndLoadDriveVideoFolder, notify]
  );

  const handleGoogleSignIn = useCallback(async () => {
    await handleGoogleSignInForScope(driveScope);
  }, [driveScope, handleGoogleSignInForScope]);

  const handleGoogleSignOut = useCallback(() => {
    clearDriveTokenOnly();
    setHasDriveToken(false);
    setDriveVideos([]);
    notify('Đã ngắt phiên kết nối Google Drive (tài khoản đăng nhập ứng dụng vẫn giữ nguyên).');
  }, [notify]);

  const handleChangeDriveUrl = useCallback(
    (url: string) => {
      if (!isAdmin || !currentAdmin) return;
      setDriveUrl(url);
      try {
        localStorage.setItem(KHOA_DRIVE_URL, url);
      } catch {
        // ignore
      }
      const adminUid = currentAdmin.uid || currentAdmin.id;
      void saveFirestoreDriveState(adminUid, { driveUrl: url })
        .then((savedIso) => {
          if (savedIso) setSavedAt(savedIso);
          setSyncError(null);
        })
        .catch((err) => {
          const msg = formatFirestoreSyncError(err);
          setSyncError(msg);
          notify(msg);
        });
    },
    [isAdmin, currentAdmin, notify]
  );

  const handleResetDriveUrl = useCallback(() => {
    if (!isAdmin) return;
    handleChangeDriveUrl(DEFAULT_DRIVE_FOLDER_URL);
    notify('Đã khôi phục đường dẫn thư mục Drive mặc định.');
  }, [isAdmin, handleChangeDriveUrl, notify]);

  const handleChangePartyDriveUrl = useCallback(
    (url: string) => {
      if (!isAdmin || !currentAdmin) return;
      setPartyDriveUrl(url);
      try {
        localStorage.setItem(KHOA_PARTY_DRIVE_URL, url);
      } catch {
        // ignore
      }
      const adminUid = currentAdmin.uid || currentAdmin.id;
      void saveFirestorePartyDriveState(adminUid, { driveUrl: url })
        .then((savedIso) => {
          if (savedIso) setSavedAt(savedIso);
          setSyncError(null);
        })
        .catch((err) => {
          const msg = formatFirestoreSyncError(err);
          setSyncError(msg);
          notify(msg);
        });
    },
    [isAdmin, currentAdmin, notify]
  );

  const handleResetPartyDriveUrl = useCallback(() => {
    if (!isAdmin) return;
    handleChangePartyDriveUrl(DEFAULT_PARTY_DRIVE_FOLDER_URL);
    notify('Đã khôi phục đường dẫn thư mục Drive tổ chức cơ sở Đảng mặc định.');
  }, [isAdmin, handleChangePartyDriveUrl, notify]);

  const handleToggleAutoSync = useCallback((enabled: boolean) => {
    setAutoSyncEnabled(enabled);
    try {
      localStorage.setItem(KHOA_DRIVE_AUTO_SYNC, JSON.stringify(enabled));
    } catch {
      // ignore
    }
  }, []);

  const handleToggleAutoCreate = useCallback((enabled: boolean) => {
    setAutoCreateMissingTasks(enabled);
    try {
      localStorage.setItem(KHOA_DRIVE_AUTO_CREATE, JSON.stringify(enabled));
    } catch {
      // ignore
    }
  }, []);

  const handleToggleAutoAnalyze = useCallback((enabled: boolean) => {
    setAutoAnalyzeDocs(enabled);
    try {
      localStorage.setItem(KHOA_DRIVE_AUTO_ANALYZE, JSON.stringify(enabled));
    } catch {
      // ignore
    }
  }, []);

  const handleAnalyzeAllDocs = useCallback(async () => {
    const scopeFiles = driveScope === 'party' ? partyScannedFiles : scannedFiles;
    const analyzable = scopeFiles.filter((f) => isDriveFileAnalyzable(f.mimeType));
    const pending = analyzable.filter(
      (f) => !analysisCacheRef.current[analysisCacheKey(f.fileId, f.modifiedTime)]
    );
    if (pending.length > 0) {
      await analyzeFilesBatch(pending, undefined, false, false, driveScope);
    } else {
      await analyzeFilesBatch(analyzable, undefined, true, false, driveScope);
    }
  }, [driveScope, partyScannedFiles, scannedFiles, analyzeFilesBatch]);

  const handleAnalyzeSingleFile = useCallback(
    async (file: DriveScannedFile) => {
      await analyzeFilesBatch([file], undefined, true, false, driveScope);
    },
    [driveScope, analyzeFilesBatch]
  );

  const handleAnalyzeSingleDriveEvidence = useCallback(
    async (task: Task, mc: DriveEvidenceItem) => {
      if (!isAdmin) return null;
      const adminToken = await getFirebaseIdToken();
      if (!adminToken) {
        notify('Phiên đăng nhập chưa sẵn sàng để đọc tệp minh chứng.');
        return null;
      }
      const driveToken = await getAccessToken();
      if (!driveToken) {
        setHasDriveToken(false);
        notify('Vui lòng kết nối Google Drive trong tab Liên kết Drive để đọc tệp.');
        return null;
      }
      try {
        const knownCodes = tasksRef.current.map((t) => t.ma).filter(Boolean);
        const analysis = await analyzeDriveFileWithAI({
          accessToken: driveToken,
          adminToken,
          fileId: mc.fileId,
          fileName: mc.name,
          mimeType: mc.mimeType,
          knownCodes: knownCodes.length ? knownCodes : task.ma ? [task.ma] : [],
        });
        const key = analysisCacheKey(mc.fileId, mc.modifiedTime);
        analysisCacheRef.current[key] = analysis;
        delete analysisErrorsRef.current[key];
        if (lastTreeRef.current) {
          applyTreeAndUpdate(
            lastTreeRef.current,
            tasksRef.current,
            customOverrides,
            autoCreateMissingTasks
          );
        }
        if (lastPartyTreeRef.current) {
          applyPartyTreeAndUpdate(
            lastPartyTreeRef.current,
            tasksRef.current,
            partyCustomOverrides,
            autoCreateMissingTasks
          );
        }
        return {
          keyResults: analysis.keyResults || '',
          aiSummary: analysis.summary || '',
          docDate: analysis.docDate || '',
          docSymbol: analysis.docSymbol || '',
        };
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearAccessToken();
          setHasDriveToken(false);
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Không thể đọc tệp minh chứng trên Google Drive.';
        notify(message);
        return null;
      }
    },
    [
      isAdmin,
      customOverrides,
      partyCustomOverrides,
      autoCreateMissingTasks,
      applyTreeAndUpdate,
      applyPartyTreeAndUpdate,
      notify,
    ]
  );

  const handleChangeUnitOverride = useCallback(
    (unitName: string, folderId: string) => {
      if (!isAdmin || !currentAdmin) return;
      const next = { ...customOverrides };
      if (folderId) {
        next[unitName] = folderId;
      } else {
        delete next[unitName];
      }
      setCustomOverrides(next);
      try {
        localStorage.setItem(KHOA_DRIVE_OVERRIDES, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (lastTreeRef.current) {
        applyTreeAndUpdate(
          lastTreeRef.current,
          tasksRef.current,
          next,
          autoCreateMissingTasks
        );
      } else {
        const nextMappings = buildEffectiveUnitMappings(
          unitNames,
          driveMappings,
          next,
          discoveredFolders
        );
        setDriveMappings(nextMappings);
        const adminUid = currentAdmin.uid || currentAdmin.id;
        void saveFirestoreDriveState(adminUid, {
          customOverrides: next,
          driveMappings: nextMappings,
        })
          .then((savedIso) => {
            if (savedIso) setSavedAt(savedIso);
            setSyncError(null);
            notify(
              folderId
                ? `Đã lưu liên kết Drive cho ${unitName}.`
                : `Đã gỡ liên kết Drive của ${unitName}.`
            );
          })
          .catch((err) => {
            const msg = formatFirestoreSyncError(err);
            setSyncError(msg);
            notify(msg);
          });
      }
    },
    [
      isAdmin,
      currentAdmin,
      customOverrides,
      unitNames,
      driveMappings,
      discoveredFolders,
      applyTreeAndUpdate,
      autoCreateMissingTasks,
      notify,
    ]
  );

  const handleChangePartyUnitOverride = useCallback(
    (unitName: string, folderId: string) => {
      if (!isAdmin || !currentAdmin) return;
      const next = { ...partyCustomOverrides };
      if (folderId) {
        next[unitName] = folderId;
      } else {
        delete next[unitName];
      }
      setPartyCustomOverrides(next);
      try {
        localStorage.setItem(KHOA_PARTY_DRIVE_OVERRIDES, JSON.stringify(next));
      } catch {
        // ignore
      }
      if (lastPartyTreeRef.current) {
        applyPartyTreeAndUpdate(
          lastPartyTreeRef.current,
          tasksRef.current,
          next,
          autoCreateMissingTasks
        );
      } else {
        const nextMappings = buildEffectiveUnitMappings(
          PARTY_ORG_NAMES,
          partyDriveMappings,
          next,
          partyDiscoveredFolders
        );
        setPartyDriveMappings(nextMappings);
        const adminUid = currentAdmin.uid || currentAdmin.id;
        void saveFirestorePartyDriveState(adminUid, {
          customOverrides: next,
          driveMappings: nextMappings,
        })
          .then((savedIso) => {
            if (savedIso) setSavedAt(savedIso);
            setSyncError(null);
          })
          .catch((err) => {
            const msg = formatFirestoreSyncError(err);
            setSyncError(msg);
            notify(msg);
          });
      }
    },
    [
      isAdmin,
      currentAdmin,
      partyCustomOverrides,
      partyDriveMappings,
      partyDiscoveredFolders,
      applyPartyTreeAndUpdate,
      autoCreateMissingTasks,
      notify,
    ]
  );

  const handleAddTask = useCallback(
    (newTask: Task) => {
      if (!canEditTasks) return;
      let nextTasks = [chuanNgayNV(newTask), ...tasksRef.current];
      let persistedViaDrive = false;
      if (isAdmin && lastTreeRef.current) {
        const res = applyTreeAndUpdate(
          lastTreeRef.current,
          nextTasks,
          customOverrides,
          autoCreateMissingTasks
        );
        nextTasks = res.updatedTasks;
        persistedViaDrive = true;
      }
      if (isAdmin && lastPartyTreeRef.current) {
        applyPartyTreeAndUpdate(
          lastPartyTreeRef.current,
          nextTasks,
          partyCustomOverrides,
          autoCreateMissingTasks
        );
        persistedViaDrive = true;
      }
      if (!persistedViaDrive) {
        persistTasks(nextTasks);
      }
      notify(`Đã thêm nhiệm vụ ${newTask.ma}.`);
    },
    [
      canEditTasks,
      isAdmin,
      applyTreeAndUpdate,
      applyPartyTreeAndUpdate,
      customOverrides,
      partyCustomOverrides,
      autoCreateMissingTasks,
      persistTasks,
      notify,
    ]
  );

  const handleAddTasks = useCallback(
    (newTasks: Task[]) => {
      if (!canEditTasks || newTasks.length === 0) return;
      const normalized = newTasks.map((t) => chuanNgayNV(t));
      let nextTasks = [...normalized, ...tasksRef.current];
      let persistedViaDrive = false;
      if (isAdmin && lastTreeRef.current) {
        const res = applyTreeAndUpdate(
          lastTreeRef.current,
          nextTasks,
          customOverrides,
          autoCreateMissingTasks
        );
        nextTasks = res.updatedTasks;
        persistedViaDrive = true;
      }
      if (isAdmin && lastPartyTreeRef.current) {
        applyPartyTreeAndUpdate(
          lastPartyTreeRef.current,
          nextTasks,
          partyCustomOverrides,
          autoCreateMissingTasks
        );
        persistedViaDrive = true;
      }
      if (!persistedViaDrive) {
        persistTasks(nextTasks);
      }
      notify(`Đã thêm ${normalized.length} nhiệm vụ phân rả từ văn bản.`);
    },
    [
      canEditTasks,
      isAdmin,
      applyTreeAndUpdate,
      applyPartyTreeAndUpdate,
      customOverrides,
      partyCustomOverrides,
      autoCreateMissingTasks,
      persistTasks,
      notify,
    ]
  );

  const handleCreateTaskFromFile = useCallback(
    (file: DriveScannedFile) => {
      if (!isAdmin || !file.extractedCode) return;
      const nowISO = new Date().toISOString();
      const docKey = khoaVB(file.docSymbol || '');
      const unitToAdd = file.unitName || file.folderName;
      const existingByDoc = docKey
        ? tasksRef.current.find((t) => khoaVB(t.vanBan) === docKey)
        : undefined;
      const existingByCode = tasksRef.current.find(
        (t) =>
          String(t.ma || '').trim().toUpperCase() ===
          file.extractedCode.trim().toUpperCase()
      );
      const existing = existingByDoc || existingByCode;

      let nextTasks: Task[];
      let notificationMsg: string;
      if (existing) {
        const mergedDonVi = formatUnitList([
          ...parseUnitList(existing.donVi),
          ...parseUnitList(unitToAdd),
        ]);
        const updatedTask = chuanNgayNV({
          ...existing,
          donVi: mergedDonVi || existing.donVi,
          capNhat: file.modifiedTime || nowISO,
          lichSu: [
            ...(Array.isArray(existing.lichSu) ? existing.lichSu : []),
            {
              luc: nowISO,
              tt: existing.trangThai || 'Đang thực hiện',
              td: Number(existing.tienDo ?? 0),
              nd: `Giữ 1 mã ${existing.ma} theo văn bản và bổ sung đơn vị thực hiện: ${unitToAdd}`,
            },
          ],
        });
        nextTasks = tasksRef.current.map((t) => (t.id === existing.id ? updatedTask : t));
        notificationMsg = `Văn bản đã có mã ${existing.ma} — đã bổ sung đơn vị thực hiện ${unitToAdd}.`;
      } else {
        const created: Task = {
          id: `drive-${file.extractedCode}-${Date.now()}`,
          ma: file.extractedCode,
          nguon: 'Thường trực Đảng ủy',
          vanBan: file.docSymbol || 'Minh chứng Google Drive',
          linhVuc: '',
          noiDung: `Nhiệm vụ ${file.extractedCode} (tạo từ minh chứng: ${file.name})`,
          donVi: unitToAdd,
          trangThai: 'Đang thực hiện',
          tienDo: 0,
          ketQua: '',
          lichSu: [],
          minhChung: [],
          taoLuc: nowISO,
          capNhat: file.modifiedTime || nowISO,
        };
        nextTasks = [created, ...tasksRef.current];
        notificationMsg = `Đã tạo và liên kết nhiệm vụ ${file.extractedCode}.`;
      }

      if (driveScope === 'party' && lastPartyTreeRef.current) {
        applyPartyTreeAndUpdate(
          lastPartyTreeRef.current,
          nextTasks,
          partyCustomOverrides,
          autoCreateMissingTasks
        );
      } else if (lastTreeRef.current) {
        applyTreeAndUpdate(
          lastTreeRef.current,
          nextTasks,
          customOverrides,
          autoCreateMissingTasks
        );
      } else {
        persistTasks(nextTasks);
      }
      notify(notificationMsg);
    },
    [
      isAdmin,
      driveScope,
      applyTreeAndUpdate,
      applyPartyTreeAndUpdate,
      customOverrides,
      partyCustomOverrides,
      autoCreateMissingTasks,
      persistTasks,
      notify,
    ]
  );

  const handleUpdateTask = useCallback(
    (updated: Task) => {
      if (!canEditTasks) return;
      const prevTask = tasksRef.current.find((t) => t.id === updated.id);
      const nextTasks = tasksRef.current.map((t) => (t.id === updated.id ? chuanNgayNV(updated) : t));
      if (prevTask) {
        const activeFileIds = new Set<string>();
        for (const t of nextTasks) {
          if (t.vbGiaoFile?.id) activeFileIds.add(t.vbGiaoFile.id);
          if (t.minhChungFile?.id) activeFileIds.add(t.minhChungFile.id);
        }
        if (
          prevTask.vbGiaoFile?.id &&
          prevTask.vbGiaoFile.id !== updated.vbGiaoFile?.id &&
          !activeFileIds.has(prevTask.vbGiaoFile.id)
        ) {
          void deleteTaskAssignmentFile(prevTask.vbGiaoFile.id);
        }
        if (
          prevTask.minhChungFile?.id &&
          prevTask.minhChungFile.id !== updated.minhChungFile?.id &&
          !activeFileIds.has(prevTask.minhChungFile.id)
        ) {
          void deleteTaskAssignmentFile(prevTask.minhChungFile.id);
        }
      }
      persistTasks(nextTasks);
      notify(`Đã cập nhật nhiệm vụ ${updated.ma}.`);
    },
    [canEditTasks, persistTasks, notify]
  );

  const handleClassifyTaskNguon = useCallback(
    (taskId: string, rawNextNguon: string) => {
      if (!canEditTasks) return;
      const nextNguon = canonicalNguon(rawNextNguon);
      const target = tasksRef.current.find((t) => t.id === taskId);
      if (!target) return;
      if (canonicalNguon(target.nguon) === nextNguon) return;

      const nowISO = new Date().toISOString();
      const label = nextNguon || 'Chưa phân loại';
      const updatedTask = chuanNgayNV({
        ...target,
        nguon: nextNguon,
        capNhat: nowISO,
        lichSu: [
          ...(Array.isArray(target.lichSu) ? target.lichSu : []),
          {
            luc: nowISO,
            tt: target.trangThai || 'Đang thực hiện',
            td: Number(target.tienDo ?? 0),
            nd: `Phân loại đối tượng giao nhiệm vụ: ${label}`,
          },
        ],
      });
      const nextTasks = tasksRef.current.map((t) => (t.id === taskId ? updatedTask : t));
      persistTasks(nextTasks);
      notify(`Đã phân loại nhiệm vụ ${target.ma || ''} → ${label}.`);
    },
    [canEditTasks, persistTasks, notify]
  );

  const handleDeleteTasks = useCallback(
    (taskIds: string[]) => {
      if (!isAdmin || !currentAdmin || taskIds.length === 0) return;
      const idSet = new Set(taskIds.filter(Boolean));
      const removed = tasksRef.current.filter((t) => idSet.has(t.id));
      if (removed.length === 0) return;

      const nextTasks = tasksRef.current.filter((t) => !idSet.has(t.id));
      if (selectedTaskId && idSet.has(selectedTaskId)) {
        setSelectedTaskId(null);
      }
      if (viewingDocTaskId && idSet.has(viewingDocTaskId)) {
        setViewingDocTaskId(null);
      }
      const activeFileIds = new Set<string>();
      for (const t of nextTasks) {
        if (t.vbGiaoFile?.id) activeFileIds.add(t.vbGiaoFile.id);
        if (t.minhChungFile?.id) activeFileIds.add(t.minhChungFile.id);
      }
      for (const rem of removed) {
        if (rem.vbGiaoFile?.id && !activeFileIds.has(rem.vbGiaoFile.id)) {
          void deleteTaskAssignmentFile(rem.vbGiaoFile.id);
        }
        if (rem.minhChungFile?.id && !activeFileIds.has(rem.minhChungFile.id)) {
          void deleteTaskAssignmentFile(rem.minhChungFile.id);
        }
      }

      const hasAffectedDriveFiles = scannedFiles.some(
        (f) => f.matchedTaskId && idSet.has(f.matchedTaskId)
      );
      const hasAffectedPartyDriveFiles = partyScannedFiles.some(
        (f) => f.matchedTaskId && idSet.has(f.matchedTaskId)
      );

      if (hasAffectedDriveFiles || hasAffectedPartyDriveFiles) {
        const adminUid = currentAdmin.uid || currentAdmin.id;
        setTasks(nextTasks);

        if (hasAffectedDriveFiles) {
          const nextScannedFiles: DriveScannedFile[] = scannedFiles.map((f) =>
            f.matchedTaskId && idSet.has(f.matchedTaskId)
              ? {
                  ...f,
                  status: 'unmatched',
                  matchedTaskId: undefined,
                  matchedTaskMa: undefined,
                }
              : f
          );
          const matchedCountByFolder = new Map<string, number>();
          for (const sf of nextScannedFiles) {
            if (sf.status === 'matched') {
              matchedCountByFolder.set(
                sf.folderId,
                (matchedCountByFolder.get(sf.folderId) || 0) + 1
              );
            }
          }
          const nextMappings = driveMappings.map((m) => ({
            ...m,
            matchedCount: m.folderId ? matchedCountByFolder.get(m.folderId) || 0 : 0,
          }));
          const nextMatchedFiles = nextScannedFiles.filter((f) => f.status === 'matched').length;
          const nextSummary = driveSummary
            ? {
                ...driveSummary,
                matchedFiles: nextMatchedFiles,
                unmatchedFiles: nextScannedFiles.length - nextMatchedFiles,
              }
            : null;

          setScannedFiles(nextScannedFiles);
          setDriveMappings(nextMappings);
          setDriveSummary(nextSummary);

          void saveFirestoreDriveState(adminUid, {
            driveUrl,
            customOverrides,
            discoveredFolders,
            driveMappings: nextMappings,
            scannedFiles: nextScannedFiles,
            driveSummary: nextSummary,
            tasks: nextTasks,
            vanban: vanbanListRef.current,
          })
            .then((savedIso) => {
              if (savedIso) setSavedAt(savedIso);
              setSyncError(null);
            })
            .catch((err) => {
              const msg = formatFirestoreSyncError(err);
              setSyncError(msg);
              notify(msg);
            });
        }

        if (hasAffectedPartyDriveFiles) {
          const nextPartyScannedFiles: DriveScannedFile[] = partyScannedFiles.map((f) =>
            f.matchedTaskId && idSet.has(f.matchedTaskId)
              ? {
                  ...f,
                  status: 'unmatched',
                  matchedTaskId: undefined,
                  matchedTaskMa: undefined,
                }
              : f
          );
          const matchedCountByFolder = new Map<string, number>();
          for (const sf of nextPartyScannedFiles) {
            if (sf.status === 'matched') {
              matchedCountByFolder.set(
                sf.folderId,
                (matchedCountByFolder.get(sf.folderId) || 0) + 1
              );
            }
          }
          const nextPartyMappings = partyDriveMappings.map((m) => ({
            ...m,
            matchedCount: m.folderId ? matchedCountByFolder.get(m.folderId) || 0 : 0,
          }));
          const nextMatchedFiles = nextPartyScannedFiles.filter(
            (f) => f.status === 'matched'
          ).length;
          const nextPartySummary = partyDriveSummary
            ? {
                ...partyDriveSummary,
                matchedFiles: nextMatchedFiles,
                unmatchedFiles: nextPartyScannedFiles.length - nextMatchedFiles,
              }
            : null;

          setPartyScannedFiles(nextPartyScannedFiles);
          setPartyDriveMappings(nextPartyMappings);
          setPartyDriveSummary(nextPartySummary);

          void saveFirestorePartyDriveState(adminUid, {
            driveUrl: partyDriveUrl,
            customOverrides: partyCustomOverrides,
            discoveredFolders: partyDiscoveredFolders,
            driveMappings: nextPartyMappings,
            scannedFiles: nextPartyScannedFiles,
            driveSummary: nextPartySummary,
            tasks: nextTasks,
            vanban: vanbanListRef.current,
          })
            .then((savedIso) => {
              if (savedIso) setSavedAt(savedIso);
              setSyncError(null);
            })
            .catch((err) => {
              const msg = formatFirestoreSyncError(err);
              setSyncError(msg);
              notify(msg);
            });
        }
      } else {
        persistTasks(nextTasks);
      }

      notify(
        removed.length === 1
          ? `Đã xóa nhiệm vụ ${removed[0].ma || ''}.`
          : `Đã xóa ${removed.length} nhiệm vụ.`
      );
    },
    [
      isAdmin,
      currentAdmin,
      selectedTaskId,
      viewingDocTaskId,
      scannedFiles,
      driveMappings,
      driveSummary,
      driveUrl,
      customOverrides,
      discoveredFolders,
      partyScannedFiles,
      partyDriveMappings,
      partyDriveSummary,
      partyDriveUrl,
      partyCustomOverrides,
      partyDiscoveredFolders,
      persistTasks,
      notify,
    ]
  );

  const handleDeleteTask = useCallback(
    (taskId: string) => {
      handleDeleteTasks([taskId]);
    },
    [handleDeleteTasks]
  );

  const handleAdminLogout = useCallback(async () => {
    await logout();
    setCurrentAdmin(null);
    setAuthUser(null);
    setHasDriveToken(false);
    setAuthGateError(null);
    setAddTaskOpen(false);
    setAddTaskDecomposeMode(false);
    setSyncError(null);
    seededRef.current = false;
    if (activeTab === 'lien-ket-drive') {
      switchTab('tong-quan');
    }
    notify('Đã đăng xuất (vẫn có thể xem nhiệm vụ qua liên kết).');
  }, [activeTab, switchTab, notify]);

  const handleChangeNguon = useCallback((nguon: string) => {
    const normalized = nguon === '__OTHER__' ? '__OTHER__' : canonicalNguon(nguon);
    setSelectedNguon(normalized);
    try {
      localStorage.setItem(KHOA_TQ, JSON.stringify({ nguon: normalized, cv: '' }));
    } catch {
      // ignore
    }
  }, []);

  const handleSaveSocioEconomic = useCallback(
    async (next: SocioEconomicDataset) => {
      if (!canEditTasks || !currentAdmin || !taskWriter) return;
      try {
        const res = await saveFirestoreSocioEconomic(taskWriter, next);
        setSocioEconomic(normalizeSocioEconomicDataset(res.socioEconomic));
        if (res.luuLuc) setSavedAt(res.luuLuc);
        setSyncError(null);
      } catch (err) {
        const msg = formatFirestoreSyncError(err);
        setSyncError(msg);
        throw new Error(msg);
      }
    },
    [canEditTasks, currentAdmin, taskWriter]
  );

  const handleSaveNq57 = useCallback(
    async (next: SocioEconomicDataset) => {
      if (!canEditTasks || !currentAdmin || !taskWriter) return;
      try {
        const res = await saveFirestoreNq57(taskWriter, next);
        setNq57(normalizeNq57Dataset(res.nq57));
        if (res.luuLuc) setSavedAt(res.luuLuc);
        setSyncError(null);
      } catch (err) {
        const msg = formatFirestoreSyncError(err);
        setSyncError(msg);
        throw new Error(msg);
      }
    },
    [canEditTasks, currentAdmin, taskWriter]
  );

  const handleSavePartyDevelopment = useCallback(
    async (next: SocioEconomicDataset) => {
      if (!canEditTasks || !currentAdmin || !taskWriter) return;
      try {
        const res = await saveFirestorePartyDevelopment(taskWriter, next);
        setPartyDevelopment(normalizePartyDevelopmentDataset(res.partyDevelopment));
        if (res.luuLuc) setSavedAt(res.luuLuc);
        setSyncError(null);
      } catch (err) {
        const msg = formatFirestoreSyncError(err);
        setSyncError(msg);
        throw new Error(msg);
      }
    },
    [canEditTasks, currentAdmin, taskWriter]
  );

  const handleSavePublicInvestment = useCallback(
    async (next: PublicInvestmentDataset) => {
      if (!canEditTasks || !currentAdmin || !taskWriter) return;
      try {
        const res = await saveFirestorePublicInvestment(taskWriter, next);
        setPublicInvestment(normalizePublicInvestmentDataset(res.publicInvestment));
        if (res.luuLuc) setSavedAt(res.luuLuc);
        setSyncError(null);
      } catch (err) {
        const msg = formatFirestoreSyncError(err);
        setSyncError(msg);
        throw new Error(msg);
      }
    },
    [canEditTasks, currentAdmin, taskWriter]
  );

  const handleJumpToList = useCallback(
    (overrides: Partial<ListFilters>) => {
      setFilters({
        ...EMPTY_FILTERS,
        ...overrides,
        ...(overrides.nguon
          ? {
              nguon:
                overrides.nguon === '__OTHER__' || overrides.nguon === 'Chưa phân loại'
                  ? overrides.nguon
                  : canonicalNguon(overrides.nguon),
            }
          : {}),
        ngayloai: overrides.tu || overrides.den ? 'han' : EMPTY_FILTERS.ngayloai,
      });
      switchTab('danh-sach');
      window.scrollTo(0, 0);
    },
    [switchTab]
  );

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) || null : null),
    [tasks, selectedTaskId]
  );

  const viewingDocTask = useMemo(
    () => (viewingDocTaskId ? tasks.find((t) => t.id === viewingDocTaskId) || null : null),
    [tasks, viewingDocTaskId]
  );

  const formattedSavedTime = useMemo(() => {
    if (!savedAt) return '';
    const s = gioVN(savedAt);
    return s ? ` lúc ${s}` : '';
  }, [savedAt]);

  return (
    <>
      <DongSonBackdrop />
      <header className="mast">
        <div className="mast-backdrop" aria-hidden="true">
          <div className="mast-waterfall-slot">
            <img
              src={`${import.meta.env.BASE_URL}assets/header-waterfall.jpg`}
              alt=""
              className="mast-waterfall-img"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
        </div>
        <div className="wrap mast-inner">
          <div className="thethuc" aria-hidden="true">
            <svg
              className="bualiem"
              viewBox="0 0 64 64"
              width="38"
              height="38"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              {/* Sickle blade and curved handle */}
              <path
                d="M35.5 11.2C45.8 14.3 51.6 24.4 48.8 34.8C46.5 43.2 38.6 48.8 29.7 48.2C25.9 47.9 22.3 46.5 19.3 44.3L16.5 47.2C14.7 49 11.9 49.1 10.2 47.4C8.6 45.8 8.7 43 10.4 41.2L13.8 37.8L16.4 40.3C19.3 42.5 22.8 43.9 26.7 44.1C34.2 44.5 40.8 39.5 42.7 32.3C44.8 24.4 40.8 16.3 33.4 12.9C30.4 11.5 27 11.1 23.7 11.6C27.5 9.7 31.7 10 35.5 11.2Z"
                fill="#F5C736"
              />
              {/* Hammer head & handle crossing diagonally */}
              <path
                d="M23.1 15.1L30.8 22.8L26.7 26.9L24.1 24.3L18.4 30L14.2 25.8L19.9 20.1L17.4 17.6C19 15.9 21.1 14.9 23.1 15.1Z"
                fill="#F5C736"
              />
              <path
                d="M27.4 23.2L49.5 45.3C50.9 46.7 50.9 49 49.5 50.4C48.1 51.8 45.8 51.8 44.4 50.4L22.3 28.3L27.4 23.2Z"
                fill="#F5C736"
              />
            </svg>
            <div className="thethuc-chu">
              <span>ĐẢNG ỦY</span>
              <span>XÃ HƯỚNG LẬP</span>
              <span className="sao">★</span>
            </div>
          </div>
          <div className="tieude">
            <h1>THEO DÕI NHIỆM VỤ</h1>
            <p className="phu">
              Nhiệm vụ do Ban Thường vụ Tỉnh ủy giao, Thường trực Đảng ủy, Ban Thường vụ Đảng ủy
            </p>
          </div>
          <div className="ben">
            <span className="diadanh" id="diadanh">
              Hướng Lập, ngày {p2(todayTick.getDate())} tháng {p2(todayTick.getMonth() + 1)} năm{' '}
              {todayTick.getFullYear()}
            </span>
            <span
              className={`dongbo ${loadError || syncError ? 'loi' : loaded ? 'ok' : ''}`}
              id="dongbo"
              title={loadErrorReason || syncError || undefined}
            >
              <i />
              <span>
                {loadError || syncError
                  ? 'Mất đồng bộ Firebase'
                  : loaded
                    ? driveSummary || partyDriveSummary
                      ? `Đã đồng bộ Firebase & Drive${formattedSavedTime}`
                      : tasks.length
                        ? `Đã đồng bộ Firebase${formattedSavedTime}`
                        : 'Đã kết nối Firebase (chưa có nhiệm vụ)'
                    : 'Đang tải kho dữ liệu Firebase…'}
              </span>
            </span>
            {currentAdmin ? (
              <div className="mast-user-row">
                <button
                  type="button"
                  className="mast-user-link"
                  onClick={() => switchTab('quan-tri')}
                >
                  {isAdmin
                    ? 'Quản trị'
                    : currentAdmin.role === 'editor'
                      ? 'Nhập nhiệm vụ'
                      : 'Chỉ xem'}
                  : {currentAdmin.fullName} ({currentAdmin.email || currentAdmin.phone})
                </button>
                <button
                  type="button"
                  className="mast-logout-btn"
                  onClick={() => void handleAdminLogout()}
                >
                  Đăng xuất
                </button>
              </div>
            ) : authUser?.email && authGateError ? (
              <div className="mast-user-row">
                <button
                  type="button"
                  className="mast-user-link"
                  onClick={() => switchTab('quan-tri')}
                  title={authGateError}
                >
                  {authUser.email} (chỉ xem liên kết)
                </button>
                <button
                  type="button"
                  className="mast-login-btn"
                  onClick={() => void handleAppGoogleLogin()}
                >
                  Đổi Gmail
                </button>
              </div>
            ) : (
              <div className="mast-user-row">
                <span className="mast-auth-hint">Chế độ xem theo liên kết</span>
                <button
                  type="button"
                  className="mast-login-btn"
                  onClick={() => void handleAppGoogleLogin()}
                >
                  Đăng nhập Gmail
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="workspace-shell">
        <nav className="tabs" aria-label="Các mục">
          <div className="tabs-mobile-bar">
            <span className="tabs-mobile-current">
              {activeTab === 'tong-quan'
                ? 'Tổng quan'
                : activeTab === 'danh-sach'
                  ? 'Danh sách nhiệm vụ'
                  : activeTab === 'xep-hang'
                    ? 'Chỉ số hoàn thành cấp xã'
                    : activeTab === 'to-chuc-dang'
                      ? 'Chỉ số tổ chức cơ sở Đảng'
                      : activeTab === 'chi-tieu-ktxh'
                        ? 'Chỉ tiêu KT-XH'
                        : activeTab === 'chi-tieu-nq57'
                          ? 'Chỉ tiêu NQ 57'
                          : activeTab === 'chi-tieu-dang-vien'
                            ? 'Kết nạp Đảng viên mới'
                            : activeTab === 'theo-doi-dau-tu-cong'
                              ? 'Theo dõi đầu tư công'
                              : activeTab === 'lien-ket-drive'
                                ? 'Liên kết Drive'
                                : activeTab === 'nhat-ky'
                                  ? 'Nhật ký cập nhật'
                                  : isAdmin
                                    ? 'Quản trị & Phân quyền'
                                    : currentAdmin
                                      ? 'Tài khoản'
                                      : 'Đăng nhập Gmail'}
            </span>
            <button
              type="button"
              className="tabs-mobile-toggle"
              aria-expanded={mobileNavOpen}
              aria-controls="sidebar-menu-list"
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? (
                <X className="tab-ico" aria-hidden="true" />
              ) : (
                <Menu className="tab-ico" aria-hidden="true" />
              )}
              <span>{mobileNavOpen ? 'Đóng menu' : 'Danh mục'}</span>
            </button>
          </div>

          <div
            id="sidebar-menu-list"
            className={`tabs-sticky${mobileNavOpen ? ' is-open' : ''}`}
          >
            <div className="tabs-heading">Danh mục chức năng</div>
            <div className="tabs-list" role="tablist" aria-orientation="vertical">
              <button
                type="button"
                className="tab"
                role="tab"
                data-tab="tong-quan"
                aria-selected={activeTab === 'tong-quan'}
                onClick={() => switchTab('tong-quan')}
              >
                <LayoutDashboard className="tab-ico" aria-hidden="true" />
                <span className="tab-label">Tổng quan</span>
              </button>
              <button
                type="button"
                className="tab"
                role="tab"
                data-tab="danh-sach"
                aria-selected={activeTab === 'danh-sach'}
                onClick={() => switchTab('danh-sach')}
              >
                <ClipboardList className="tab-ico" aria-hidden="true" />
                <span className="tab-label">Danh sách nhiệm vụ</span>
                <span className="dem num" id="dem-ds">
                  {tasks.length}
                </span>
              </button>
              <button
                type="button"
                className="tab"
                role="tab"
                data-tab="xep-hang"
                aria-selected={activeTab === 'xep-hang'}
                onClick={() => switchTab('xep-hang')}
              >
                <Award className="tab-ico" aria-hidden="true" />
                <span className="tab-label">Chỉ số hoàn thành cấp xã</span>
              </button>
              <button
                type="button"
                className="tab"
                role="tab"
                data-tab="to-chuc-dang"
                aria-selected={activeTab === 'to-chuc-dang'}
                onClick={() => switchTab('to-chuc-dang')}
              >
                <Flag className="tab-ico" aria-hidden="true" />
                <span className="tab-label">Chỉ số tổ chức cơ sở Đảng</span>
              </button>

              <div className="tab-group">
                <button
                  type="button"
                  className={`tab tab-menu-trigger${expandedNavGroups['chi-tieu'] ? ' is-open' : ''}`}
                  role="tab"
                  data-tab="chi-tieu"
                  aria-selected={isIndicatorTabActive}
                  aria-expanded={expandedNavGroups['chi-tieu']}
                  onClick={() =>
                    setExpandedNavGroups((prev) => ({
                      ...prev,
                      'chi-tieu': !prev['chi-tieu'],
                    }))
                  }
                >
                  {activeTab === 'theo-doi-dau-tu-cong' ? (
                    <Landmark className="tab-ico" aria-hidden="true" />
                  ) : activeTab === 'chi-tieu-dang-vien' ? (
                    <UserPlus className="tab-ico" aria-hidden="true" />
                  ) : activeTab === 'chi-tieu-nq57' ? (
                    <Cpu className="tab-ico" aria-hidden="true" />
                  ) : (
                    <TrendingUp className="tab-ico" aria-hidden="true" />
                  )}
                  <span className="tab-label">Chỉ tiêu</span>
                  <span className="dem num">
                    {socioEconomic.rows.length +
                      nq57.rows.length +
                      partyDevelopment.rows.length +
                      publicInvestment.rows.length}
                  </span>
                  <ChevronDown className="tab-caret" aria-hidden="true" />
                </button>
                {expandedNavGroups['chi-tieu'] && (
                  <div className="tab-submenu" role="group" aria-label="Danh mục chỉ tiêu">
                    <button
                      type="button"
                      className={`tab-subitem${activeTab === 'chi-tieu-ktxh' ? ' is-active' : ''}`}
                      role="tab"
                      aria-selected={activeTab === 'chi-tieu-ktxh'}
                      onClick={() => switchTab('chi-tieu-ktxh')}
                    >
                      <TrendingUp className="tab-subitem-ico" aria-hidden="true" />
                      <span className="tab-subitem-label">Chỉ tiêu KT-XH</span>
                      <span className="dem num">{socioEconomic.rows.length}</span>
                    </button>
                    <button
                      type="button"
                      className={`tab-subitem${activeTab === 'chi-tieu-nq57' ? ' is-active' : ''}`}
                      role="tab"
                      aria-selected={activeTab === 'chi-tieu-nq57'}
                      onClick={() => switchTab('chi-tieu-nq57')}
                    >
                      <Cpu className="tab-subitem-ico" aria-hidden="true" />
                      <span className="tab-subitem-label">Chỉ tiêu NQ 57</span>
                      <span className="dem num">{nq57.rows.length}</span>
                    </button>
                    <button
                      type="button"
                      className={`tab-subitem${activeTab === 'chi-tieu-dang-vien' ? ' is-active' : ''}`}
                      role="tab"
                      aria-selected={activeTab === 'chi-tieu-dang-vien'}
                      onClick={() => switchTab('chi-tieu-dang-vien')}
                    >
                      <UserPlus className="tab-subitem-ico" aria-hidden="true" />
                      <span className="tab-subitem-label">Kết nạp Đảng viên mới</span>
                      <span className="dem num">{partyDevelopment.rows.length}</span>
                    </button>
                    <button
                      type="button"
                      className={`tab-subitem${activeTab === 'theo-doi-dau-tu-cong' ? ' is-active' : ''}`}
                      role="tab"
                      aria-selected={activeTab === 'theo-doi-dau-tu-cong'}
                      onClick={() => switchTab('theo-doi-dau-tu-cong')}
                    >
                      <Landmark className="tab-subitem-ico" aria-hidden="true" />
                      <span className="tab-subitem-label">Theo dõi đầu tư công</span>
                      <span className="dem num">{publicInvestment.rows.length}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="tab-group">
                <button
                  type="button"
                  className={`tab tab-menu-trigger${expandedNavGroups['he-thong'] ? ' is-open' : ''}`}
                  role="tab"
                  data-tab="he-thong"
                  aria-selected={isSystemTabActive}
                  aria-expanded={expandedNavGroups['he-thong']}
                  onClick={() =>
                    setExpandedNavGroups((prev) => ({
                      ...prev,
                      'he-thong': !prev['he-thong'],
                    }))
                  }
                >
                  {activeTab === 'lien-ket-drive' && isAdmin ? (
                    <HardDrive className="tab-ico" aria-hidden="true" />
                  ) : activeTab === 'nhat-ky' ? (
                    <History className="tab-ico" aria-hidden="true" />
                  ) : isAdmin ? (
                    <ShieldCheck className="tab-ico" aria-hidden="true" />
                  ) : currentAdmin ? (
                    <UserCheck className="tab-ico" aria-hidden="true" />
                  ) : (
                    <LogIn className="tab-ico" aria-hidden="true" />
                  )}
                  <span className="tab-label">
                    {isAdmin ? 'Quản trị hệ thống' : 'Nhật ký & Tài khoản'}
                  </span>
                  <ChevronDown className="tab-caret" aria-hidden="true" />
                </button>
                {expandedNavGroups['he-thong'] && (
                  <div
                    className="tab-submenu"
                    role="group"
                    aria-label="Quản trị hệ thống và nhật ký"
                  >
                    {isAdmin && (
                      <button
                        type="button"
                        className={`tab-subitem${activeTab === 'lien-ket-drive' ? ' is-active' : ''}`}
                        role="tab"
                        aria-selected={activeTab === 'lien-ket-drive'}
                        onClick={() => switchTab('lien-ket-drive')}
                      >
                        <HardDrive className="tab-subitem-ico" aria-hidden="true" />
                        <span className="tab-subitem-label">Liên kết Drive</span>
                        {driveSummary || partyDriveSummary ? (
                          <span className="dem num">
                            {(driveSummary?.matchedFiles || 0) +
                              (partyDriveSummary?.matchedFiles || 0)}
                          </span>
                        ) : null}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`tab-subitem${activeTab === 'nhat-ky' ? ' is-active' : ''}`}
                      role="tab"
                      aria-selected={activeTab === 'nhat-ky'}
                      onClick={() => switchTab('nhat-ky')}
                    >
                      <History className="tab-subitem-ico" aria-hidden="true" />
                      <span className="tab-subitem-label">Nhật ký cập nhật</span>
                    </button>
                    <button
                      type="button"
                      className={`tab-subitem${activeTab === 'quan-tri' ? ' is-active' : ''}`}
                      role="tab"
                      aria-selected={activeTab === 'quan-tri'}
                      onClick={() => switchTab('quan-tri')}
                    >
                      {isAdmin ? (
                        <ShieldCheck className="tab-subitem-ico" aria-hidden="true" />
                      ) : currentAdmin ? (
                        <UserCheck className="tab-subitem-ico" aria-hidden="true" />
                      ) : (
                        <LogIn className="tab-subitem-ico" aria-hidden="true" />
                      )}
                      <span className="tab-subitem-label">
                        {isAdmin
                          ? 'Quản trị & Phân quyền'
                          : currentAdmin
                            ? 'Tài khoản'
                            : 'Đăng nhập Gmail'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <SidebarVideoPanel
              canUpload={canEditTasks && Boolean(authUser)}
              isAdmin={isAdmin}
              currentUserId={authUser?.uid || currentAdmin?.uid || currentAdmin?.id || ''}
              isPhoneOnlyEditor={canEditTasks && !authUser}
              hasDriveToken={hasDriveToken}
              driveRootFolderUrl={driveUrl}
              driveFolderConfig={videoDriveFolder}
              driveVideos={driveVideos}
              onConnectDrive={handleConnectDriveForVideo}
              onDriveAuthExpired={handleDriveTokenExpired}
              onVideosChange={setAppVideos}
              onDriveFolderChange={setVideoDriveFolder}
              onRequestGoogleLogin={() => void handleAppGoogleLogin()}
              onNotify={notify}
            />
          </div>
        </nav>

        <div className="workspace-main">
          <main className="wrap">
        {activeTab === 'tong-quan' && (
          <OverviewTab
            tasks={tasks}
            vanbanMap={vanbanMap}
            loaded={loaded}
            selectedNguon={selectedNguon}
            canEdit={canEditTasks}
            unitNames={unitNames}
            onChangeNguon={handleChangeNguon}
            onClassifyTaskNguon={handleClassifyTaskNguon}
            onJumpToList={handleJumpToList}
            onSelectTask={setSelectedTaskId}
            onOpenLog={() => switchTab('nhat-ky')}
          />
        )}

        {activeTab === 'danh-sach' && (
          <TaskListTab
            tasks={tasks}
            vanbanMap={vanbanMap}
            loaded={loaded}
            filters={filters}
            onChangeFilters={setFilters}
            onClearFilters={() => setFilters(EMPTY_FILTERS)}
            onSelectTask={setSelectedTaskId}
            onViewAssignmentFile={(t) => {
              setPreviewLocalDoc(null);
              setViewingDocKind('assignment');
              setViewingDocTaskId(t.id);
            }}
            onViewEvidenceFile={(t) => {
              setPreviewLocalDoc(null);
              setViewingDocKind('evidence');
              setViewingDocTaskId(t.id);
            }}
            onNotify={notify}
            onOpenAddTask={() => {
              if (!canEditTasks) return;
              setAddTaskDecomposeMode(false);
              setAddTaskOpen(true);
            }}
            onOpenDecomposeDoc={() => {
              if (!canEditTasks) return;
              setAddTaskDecomposeMode(true);
              setAddTaskOpen(true);
            }}
            onDeleteTask={handleDeleteTask}
            onDeleteTasks={handleDeleteTasks}
            canEdit={canEditTasks}
            canDelete={isAdmin}
          />
        )}

        {activeTab === 'xep-hang' && (
          <CommuneRankingTab
            data={liveCommuneData}
            deepLinkXa={deepLinkXa}
            driveMappings={effectiveDriveMappings}
            scannedFiles={scannedFiles}
            tasks={tasks}
            driveRootUrl={driveUrl}
            canSyncDrive={isAdmin && hasDriveToken}
            canManageDrive={isAdmin}
            hasDriveToken={hasDriveToken}
            isConnectingDrive={isLoggingIn}
            isSyncingDrive={isSyncingDrive}
            onSyncDriveNow={() => void runDriveSync(undefined, false)}
            onConnectDrive={() => void handleGoogleSignInForScope('commune')}
            onOpenDriveConfig={() => {
              setDriveScope('commune');
              switchTab('lien-ket-drive');
            }}
            discoveredFolders={discoveredFolders}
            customOverrides={customOverrides}
            onChangeUnitOverride={handleChangeUnitOverride}
          />
        )}

        {activeTab === 'to-chuc-dang' && (
          <CommuneRankingTab
            sectionId="tab-to-chuc-dang"
            title="Chỉ số hoàn thành nhiệm vụ của các tổ chức cơ sở Đảng"
            unitColumnLabel="Tổ chức cơ sở Đảng"
            searchPlaceholder="Tìm chi bộ, đảng bộ..."
            emptyMessage="Chưa có dữ liệu tổ chức cơ sở Đảng."
            data={livePartyOrgData}
            deepLinkXa={deepLinkXa}
            driveMappings={effectivePartyDriveMappings}
            scannedFiles={partyScannedFiles}
            tasks={tasks}
            driveRootUrl={partyDriveUrl}
            canSyncDrive={isAdmin && hasDriveToken}
            canManageDrive={isAdmin}
            hasDriveToken={hasDriveToken}
            isConnectingDrive={isLoggingIn}
            isSyncingDrive={isSyncingPartyDrive}
            onSyncDriveNow={() => void runPartyDriveSync(undefined, false)}
            onConnectDrive={() => void handleGoogleSignInForScope('party')}
            onOpenDriveConfig={() => {
              setDriveScope('party');
              switchTab('lien-ket-drive');
            }}
            discoveredFolders={partyDiscoveredFolders}
            customOverrides={partyCustomOverrides}
            onChangeUnitOverride={handleChangePartyUnitOverride}
          />
        )}

        {activeTab === 'chi-tieu-ktxh' && (
          <SocioEconomicTab
            key="ktxh"
            variant="ktxh"
            dataset={socioEconomic}
            loaded={loaded}
            canEdit={canEditTasks}
            onSaveDataset={handleSaveSocioEconomic}
            onNotify={notify}
          />
        )}

        {activeTab === 'chi-tieu-nq57' && (
          <SocioEconomicTab
            key="nq57"
            variant="nq57"
            dataset={nq57}
            loaded={loaded}
            canEdit={canEditTasks}
            onSaveDataset={handleSaveNq57}
            onNotify={notify}
          />
        )}

        {activeTab === 'chi-tieu-dang-vien' && (
          <SocioEconomicTab
            key="dangvien"
            variant="dangvien"
            dataset={partyDevelopment}
            loaded={loaded}
            canEdit={canEditTasks}
            onSaveDataset={handleSavePartyDevelopment}
            onNotify={notify}
          />
        )}

        {activeTab === 'theo-doi-dau-tu-cong' && (
          <PublicInvestmentTab
            dataset={publicInvestment}
            loaded={loaded}
            canEdit={canEditTasks}
            onSaveDataset={handleSavePublicInvestment}
            onNotify={notify}
          />
        )}

        {activeTab === 'lien-ket-drive' && isAdmin && (
          <DriveSyncTab
            scope={driveScope}
            onChangeScope={setDriveScope}
            communeUnitCount={unitNames.length}
            partyUnitCount={PARTY_ORG_NAMES.length}
            driveUrl={driveScope === 'party' ? partyDriveUrl : driveUrl}
            onChangeDriveUrl={
              driveScope === 'party' ? handleChangePartyDriveUrl : handleChangeDriveUrl
            }
            onResetDriveUrl={
              driveScope === 'party' ? handleResetPartyDriveUrl : handleResetDriveUrl
            }
            user={authUser}
            hasToken={hasDriveToken}
            isLoggingIn={isLoggingIn}
            isSyncing={driveScope === 'party' ? isSyncingPartyDrive : isSyncingDrive}
            syncError={driveScope === 'party' ? partySyncError : driveSyncError}
            autoSyncEnabled={autoSyncEnabled}
            onToggleAutoSync={handleToggleAutoSync}
            autoCreateMissingTasks={autoCreateMissingTasks}
            onToggleAutoCreateMissingTasks={handleToggleAutoCreate}
            autoAnalyzeDocs={autoAnalyzeDocs}
            onToggleAutoAnalyzeDocs={handleToggleAutoAnalyze}
            analyzingProgress={analyzingProgress}
            analyzingFileId={analyzingFileId}
            onSignIn={handleGoogleSignIn}
            onSignOut={handleGoogleSignOut}
            onSyncNow={() =>
              void (driveScope === 'party'
                ? runPartyDriveSync(undefined, false)
                : runDriveSync(undefined, false))
            }
            onAnalyzeAllDocs={() => void handleAnalyzeAllDocs()}
            onAnalyzeSingleFile={(file) => void handleAnalyzeSingleFile(file)}
            unitNames={driveScope === 'party' ? PARTY_ORG_NAMES : unitNames}
            discoveredFolders={
              driveScope === 'party' ? partyDiscoveredFolders : discoveredFolders
            }
            customOverrides={
              driveScope === 'party' ? partyCustomOverrides : customOverrides
            }
            onChangeUnitOverride={
              driveScope === 'party'
                ? handleChangePartyUnitOverride
                : handleChangeUnitOverride
            }
            mappings={
              driveScope === 'party' ? effectivePartyDriveMappings : effectiveDriveMappings
            }
            scannedFiles={driveScope === 'party' ? partyScannedFiles : scannedFiles}
            summary={driveScope === 'party' ? partyDriveSummary : driveSummary}
            tasks={tasks}
            onSelectTask={setSelectedTaskId}
            onCreateTaskFromFile={handleCreateTaskFromFile}
            videoDriveFolder={videoDriveFolder}
            appVideos={appVideos}
            driveVideos={driveVideos}
            loadingDriveVideos={loadingDriveVideos}
            driveVideoError={driveVideoError}
            onEnsureAndLoadVideoFolder={() => void ensureAndLoadDriveVideoFolder(undefined, false)}
            onSyncAppVideoToDrive={(video) => void handleSyncAppVideoToDrive(video)}
            syncingAppVideoId={syncingDriveVideoId}
          />
        )}

        {activeTab === 'quan-tri' && (
          <AdminTab
            authReady={authReady}
            authGateError={authGateError}
            pendingEmail={authUser?.email || null}
            currentUser={currentAdmin}
            unitNames={unitNames}
            partyUnitNames={PARTY_ORG_NAMES}
            onGoogleLogin={handleAppGoogleLogin}
            onPhoneAccess={handlePhoneAccess}
            onLogout={handleAdminLogout}
            onNotify={notify}
          />
        )}

        {activeTab === 'nhat-ky' && (
          <UpdateLogTab
            tasks={tasks}
            loaded={loaded}
            onSelectTask={setSelectedTaskId}
          />
        )}
          </main>
        </div>
      </div>

      <TaskDetailModal
        task={selectedTask}
        vanbanMap={vanbanMap}
        adminUid={currentAdmin?.uid || currentAdmin?.id || ''}
        writer={taskWriter}
        viewerKey={currentAdmin?.authMethod === 'phone' ? currentAdmin.viewerKey : undefined}
        canEdit={canEditTasks}
        canDelete={isAdmin}
        canAnalyzeAI={canEditTasks && currentAdmin?.authMethod !== 'phone'}
        hasDriveToken={hasDriveToken}
        unitNames={unitNames}
        partyUnitNames={PARTY_ORG_NAMES}
        driveMappings={effectiveDriveMappings}
        partyDriveMappings={effectivePartyDriveMappings}
        externalKetQuaDraft={externalKetQuaDraft}
        onClose={() => setSelectedTaskId(null)}
        onUpdateTask={handleUpdateTask}
        onDeleteTask={handleDeleteTask}
        onViewAssignmentFile={(t) => {
          setPreviewLocalDoc(null);
          setViewingDocKind('assignment');
          setViewingDocTaskId(t.id);
        }}
        onViewEvidenceFile={(t) => {
          setPreviewLocalDoc(null);
          setViewingDocKind('evidence');
          setViewingDocTaskId(t.id);
        }}
        onPreviewLocalFile={(file, ctx) => {
          setViewingDocTaskId(null);
          setViewingDocKind(ctx.kind || 'assignment');
          setPreviewLocalDoc({ file, ...ctx });
        }}
        onAnalyzeDriveEvidence={handleAnalyzeSingleDriveEvidence}
      />
      {canEditTasks && currentAdmin && (
        <AddTaskModal
          open={addTaskOpen}
          openForDecompose={addTaskDecomposeMode}
          adminUid={currentAdmin.uid || currentAdmin.id}
          writer={taskWriter}
          unitNames={unitNames}
          partyUnitNames={PARTY_ORG_NAMES}
          tasks={tasks}
          onClose={() => {
            setAddTaskOpen(false);
            setAddTaskDecomposeMode(false);
          }}
          onSave={handleAddTask}
          onUpdateTask={handleUpdateTask}
          onSaveMany={handleAddTasks}
          onPreviewFile={(file, ctx) => {
            setViewingDocTaskId(null);
            setViewingDocKind('assignment');
            setPreviewLocalDoc({ file, ...ctx });
          }}
        />
      )}
      <AssignmentDocViewerModal
        task={viewingDocTask}
        vanbanMap={vanbanMap}
        docKind={viewingDocKind}
        localDoc={previewLocalDoc}
        viewerKey={currentAdmin?.authMethod === 'phone' ? currentAdmin.viewerKey : undefined}
        canAnalyzeAI={canEditTasks && currentAdmin?.authMethod !== 'phone'}
        onApplyExtractedResult={
          canEditTasks
            ? (resultText, docDate) => {
                const targetTaskId = viewingDocTask?.id || selectedTask?.id || '';
                if (!targetTaskId) return;
                setSelectedTaskId(targetTaskId);
                setExternalKetQuaDraft({
                  taskId: targetTaskId,
                  text: resultText,
                  docDate,
                  nonce: Date.now(),
                });
                notify('Đã trích nội dung số liệu chính vào mục Kết quả.');
              }
            : undefined
        }
        onClose={() => {
          setViewingDocTaskId(null);
          setPreviewLocalDoc(null);
        }}
      />
      <FloatingTooltip />

      {toast && (
        <div className="thongbao" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
