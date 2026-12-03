import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { AddTaskModal } from './components/AddTaskModal';
import { AdminTab } from './components/AdminTab';
import { CommuneRankingTab } from './components/CommuneRankingTab';
import { DriveSyncTab } from './components/DriveSyncTab';
import { FloatingTooltip } from './components/FloatingTooltip';
import { OverviewTab } from './components/OverviewTab';
import { SocioEconomicTab } from './components/SocioEconomicTab';
import { TaskDetailModal } from './components/TaskDetailModal';
import { TaskListTab } from './components/TaskListTab';
import { UpdateLogTab } from './components/UpdateLogTab';
import {
  clearAdminToken,
  fetchAuthStatus,
  fetchCommuneData,
  fetchServerAppState,
  getAdminToken,
  saveServerDriveState,
  saveServerSocioEconomic,
  saveServerTasks,
} from './services/adminAuth';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/firebaseAuth';
import {
  DEFAULT_DRIVE_FOLDER_URL,
  DriveAuthExpiredError,
  analysisCacheKey,
  analyzeDriveFileWithAI,
  applyDriveSync,
  computeLiveCommuneDataset,
  fetchDriveFolderTree,
  isDriveFileAnalyzable,
  type DriveDocumentAnalysisResult,
  type DriveFolderTreeResult,
} from './services/googleDrive';
import type {
  AdminAccount,
  AuthStatusResponse,
  CommuneDataset,
  DriveFolderInfo,
  DriveScannedFile,
  DriveSyncSummary,
  ListFilters,
  SocioEconomicDataset,
  TabId,
  Task,
  UnitDriveMapping,
  VanBanDoc,
} from './types/mission';
import {
  chuanNgayChu,
  chuanNgayNV,
  gioVN,
  khoaVB,
  p2,
} from './utils/missionHelpers';
import {
  createDefaultSocioEconomicDataset,
  normalizeSocioEconomicDataset,
} from './utils/socioEconomic';

const KHOA_TQ = 'theo-doi-nhiem-vu-tinh-uy:pham-vi';
const KHOA_TASKS = 'theo-doi-nhiem-vu-hl:tasks';
const KHOA_DRIVE_URL = 'theo-doi-nhiem-vu-hl:drive-url';
const KHOA_DRIVE_OVERRIDES = 'theo-doi-nhiem-vu-hl:drive-overrides';
const KHOA_DRIVE_AUTO_SYNC = 'theo-doi-nhiem-vu-hl:drive-auto-sync';
const KHOA_DRIVE_AUTO_CREATE = 'theo-doi-nhiem-vu-hl:drive-auto-create';
const KHOA_DRIVE_AUTO_ANALYZE = 'theo-doi-nhiem-vu-hl:drive-auto-analyze';
const KHOA_DRIVE_CACHE = 'theo-doi-nhiem-vu-hl:drive-cache';

const VALID_TABS: TabId[] = [
  'tong-quan',
  'danh-sach',
  'xep-hang',
  'chi-tieu-ktxh',
  'lien-ket-drive',
  'quan-tri',
  'nhat-ky',
];

const DEFAULT_UNITS = [
  'Ủy ban nhân dân xã',
  'Ủy ban MTTQ Việt Nam xã',
  'Văn phòng Đảng ủy',
  'Ban Xây dựng Đảng',
  'Ủy ban kiểm tra Đảng ủy',
];

const EMPTY_FILTERS: ListFilters = {
  q: '',
  tt: '',
  nguon: '',
  vanBan: '',
  donVi: '',
  linhVuc: '',
  dauMoi: '',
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
    if (tab === 'xep-hang') {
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
      'tu',
      'den',
    ];
    for (const k of keys) {
      const val = sp.get(k);
      if (val) (listParams[k] as string) = val;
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

  const [baseCommuneData, setBaseCommuneData] = useState<CommuneDataset | null>(null);
  const [socioEconomic, setSocioEconomic] = useState<SocioEconomicDataset>(() =>
    createDefaultSocioEconomicDataset()
  );
  const [deepLinkXa, setDeepLinkXa] = useState<string | undefined>(initialHash.xa);

  const [selectedNguon, setSelectedNguon] = useState<string>(() => {
    const saved = readStorageJson<{ nguon?: string } | null>(KHOA_TQ, null);
    return saved && typeof saved === 'object' ? String(saved.nguon || '') : '';
  });

  const [filters, setFilters] = useState<ListFilters>(() => ({
    ...EMPTY_FILTERS,
    ...(initialHash.listParams || {}),
  }));

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [addTaskOpen, setAddTaskOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [todayTick, setTodayTick] = useState(() => new Date());

  // Admin Phone Auth states
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [currentAdmin, setCurrentAdmin] = useState<AdminAccount | null>(null);

  // Google Auth & Drive Sync states
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [hasDriveToken, setHasDriveToken] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [driveSyncError, setDriveSyncError] = useState<string | null>(null);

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

  const lastTreeRef = useRef<DriveFolderTreeResult | null>(null);
  const analysisCacheRef = useRef<Record<string, DriveDocumentAnalysisResult>>({});
  const analysisErrorsRef = useRef<Record<string, string>>({});
  const tasksRef = useRef<Task[]>(tasks);
  tasksRef.current = tasks;
  const isAdmin = currentAdmin?.role === 'admin';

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

  // Initialize Firebase Auth listener
  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setAuthUser(user);
        setHasDriveToken(true);
      },
      (user) => {
        setAuthUser(user);
        setHasDriveToken(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
    } catch {
      // ignore if offline
    }
  }, []);

  // Load auth status on mount (no tracking data is fetched until authenticated)
  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  // Fetch protected tracking data only after user signs in
  useEffect(() => {
    if (!currentAdmin) {
      setLoaded(false);
      setLoadError(false);
      return;
    }

    let active = true;
    setLoaded(false);
    setLoadError(false);

    Promise.all([fetchServerAppState(), fetchCommuneData()])
      .then(([serverState, xh]) => {
        if (!active) return;
        let baseTasks = (serverState.tasks || []).map((t) => chuanNgayNV(t as Task));
        if (baseTasks.length === 0 && !serverState.luuLuc && currentAdmin.role === 'admin') {
          const legacyLocal = readStorageJson<Task[]>(KHOA_TASKS, []);
          if (legacyLocal.length > 0) {
            baseTasks = legacyLocal.map((t) => chuanNgayNV(t));
            void saveServerTasks(baseTasks).catch(() => {
              // ignore
            });
          }
        }
        const mergedMap = new Map<string, Task>();
        for (const t of baseTasks) mergedMap.set(t.id, t);

        const vbMap: Record<string, VanBanDoc> = {};
        for (const v of (serverState.vanban || []) as VanBanDoc[]) {
          const nv = {
            ...v,
            kyHieu: chuanNgayChu(v.kyHieu),
            trichYeu: typeof v.trichYeu === 'string' ? chuanNgayChu(v.trichYeu) : v.trichYeu,
          };
          vbMap[khoaVB(nv.kyHieu)] = nv;
        }
        setTasks([...mergedMap.values()]);
        setVanbanMap(vbMap);
        setSavedAt(serverState.luuLuc || '');
        setBaseCommuneData(xh);

        if (serverState.driveUrl) setDriveUrl(serverState.driveUrl);
        if (
          serverState.customOverrides &&
          Object.keys(serverState.customOverrides).length > 0
        ) {
          setCustomOverrides(serverState.customOverrides);
        }
        if (Array.isArray(serverState.discoveredFolders)) {
          setDiscoveredFolders(serverState.discoveredFolders as DriveFolderInfo[]);
        }
        if (Array.isArray(serverState.driveMappings)) {
          setDriveMappings(serverState.driveMappings as UnitDriveMapping[]);
        }
        if (Array.isArray(serverState.scannedFiles)) {
          const loadedFiles = serverState.scannedFiles as DriveScannedFile[];
          setScannedFiles(loadedFiles);
          const hydratedCache: Record<string, DriveDocumentAnalysisResult> = {};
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
        }
        setDriveSummary((serverState.driveSummary as DriveSyncSummary | null) || null);
        setSocioEconomic(normalizeSocioEconomicDataset(serverState.socioEconomic));

        setLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setLoadError(true);
      });

    return () => {
      active = false;
    };
  }, [currentAdmin]);

  // Redirect non-admin viewers away from admin-only Drive tab
  useEffect(() => {
    if (currentAdmin && currentAdmin.role !== 'admin' && activeTab === 'lien-ket-drive') {
      setActiveTab('tong-quan');
    }
  }, [currentAdmin, activeTab]);

  // Hash navigation listener
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseInitialHash();
      setActiveTab(parsed.tab);
      if (parsed.xa) setDeepLinkXa(parsed.xa);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const unitNames = useMemo(() => {
    if (baseCommuneData?.rows?.length) {
      return baseCommuneData.rows.map((r) => r.xa);
    }
    return DEFAULT_UNITS;
  }, [baseCommuneData]);

  const liveCommuneData = useMemo(
    () => computeLiveCommuneDataset(baseCommuneData, tasks),
    [baseCommuneData, tasks]
  );

  const persistTasks = useCallback(
    (nextTasks: Task[]) => {
      if (!isAdmin) return;
      setTasks(nextTasks);
      const nowISO = new Date().toISOString();
      setSavedAt(nowISO);
      if (getAdminToken()) {
        void saveServerTasks(nextTasks)
          .then((res) => {
            if (res.luuLuc) setSavedAt(res.luuLuc);
          })
          .catch((err) => {
            notify(err instanceof Error ? err.message : 'Không lưu được dữ liệu lên máy chủ.');
          });
      }
    },
    [isAdmin, notify]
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
      setDiscoveredFolders(tree.unitSubfolders);
      setDriveMappings(result.mappings);
      setScannedFiles(result.scannedFiles);
      setDriveSummary(result.summary);
      persistTasks(result.updatedTasks);

      if (getAdminToken()) {
        void saveServerDriveState({
          driveUrl,
          customOverrides: overrides,
          discoveredFolders: tree.unitSubfolders,
          driveMappings: result.mappings,
          scannedFiles: result.scannedFiles,
          driveSummary: result.summary,
          tasks: result.updatedTasks,
        }).catch(() => {
          // ignore
        });
      }

      return result;
    },
    [unitNames, driveUrl, persistTasks]
  );

  const analyzeFilesBatch = useCallback(
    async (
      files: DriveScannedFile[],
      explicitToken?: string,
      forceReanalyze = false,
      silent = false
    ) => {
      if (!isAdmin) return;
      const adminToken = getAdminToken();
      if (!adminToken) return;

      const driveToken = explicitToken || (await getAccessToken());
      if (!driveToken) {
        setHasDriveToken(false);
        if (!silent) {
          notify('Vui lòng đăng nhập Google để đọc nội dung tài liệu trên Drive.');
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

      setDriveSyncError(null);
      let successCount = 0;
      let fatalError: string | null = null;

      try {
        if (!lastTreeRef.current) {
          lastTreeRef.current = await fetchDriveFolderTree(driveToken, driveUrl);
        }

        const knownCodes = tasksRef.current.map((t) => t.ma).filter(Boolean);
        for (let i = 0; i < targets.length; i++) {
          const f = targets[i];
          const key = analysisCacheKey(f.fileId, f.modifiedTime);
          setAnalyzingProgress({ done: i, total: targets.length, currentName: f.name });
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
              break;
            }
          }
        }

        if (lastTreeRef.current) {
          applyTreeAndUpdate(
            lastTreeRef.current,
            tasksRef.current,
            customOverrides,
            autoCreateMissingTasks
          );
        }

        if (fatalError) {
          setDriveSyncError(fatalError);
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
        setDriveSyncError(message);
        if (!silent) notify(message);
      } finally {
        setAnalyzingProgress(null);
        setAnalyzingFileId(null);
      }
    },
    [isAdmin, driveUrl, customOverrides, autoCreateMissingTasks, applyTreeAndUpdate, notify]
  );

  const runDriveSync = useCallback(
    async (explicitToken?: string, silent = false) => {
      if (!isAdmin) return;
      const token = explicitToken || (await getAccessToken());
      if (!token) {
        setHasDriveToken(false);
        if (!silent) {
          notify('Vui lòng đăng nhập Google để đồng bộ minh chứng Drive.');
        }
        return;
      }

      setIsSyncingDrive(true);
      setDriveSyncError(null);
      try {
        const tree = await fetchDriveFolderTree(token, driveUrl);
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
            await analyzeFilesBatch(unanalyzed, token, false, silent);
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

  // Periodic auto-sync every 5 minutes when authenticated as admin and enabled
  useEffect(() => {
    if (!isAdmin || !hasDriveToken || !autoSyncEnabled) return;
    const id = setInterval(() => {
      void runDriveSync(undefined, true);
    }, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [isAdmin, hasDriveToken, autoSyncEnabled, runDriveSync]);

  const handleGoogleSignIn = useCallback(async () => {
    setIsLoggingIn(true);
    setDriveSyncError(null);
    try {
      const { user, accessToken } = await googleSignIn();
      setAuthUser(user);
      setHasDriveToken(true);
      await runDriveSync(accessToken, false);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Đăng nhập Google không thành công. Vui lòng thử lại.';
      setDriveSyncError(message);
      notify(message);
    } finally {
      setIsLoggingIn(false);
    }
  }, [runDriveSync, notify]);

  const handleGoogleSignOut = useCallback(async () => {
    await logout();
    setAuthUser(null);
    setHasDriveToken(false);
    notify('Đã ngắt kết nối Google Drive.');
  }, [notify]);

  const handleChangeDriveUrl = useCallback(
    (url: string) => {
      if (!isAdmin) return;
      setDriveUrl(url);
      try {
        localStorage.setItem(KHOA_DRIVE_URL, url);
      } catch {
        // ignore
      }
    },
    [isAdmin]
  );

  const handleResetDriveUrl = useCallback(() => {
    if (!isAdmin) return;
    handleChangeDriveUrl(DEFAULT_DRIVE_FOLDER_URL);
    notify('Đã khôi phục đường dẫn thư mục Drive mặc định.');
  }, [isAdmin, handleChangeDriveUrl, notify]);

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
    const analyzable = scannedFiles.filter((f) => isDriveFileAnalyzable(f.mimeType));
    const pending = analyzable.filter(
      (f) => !analysisCacheRef.current[analysisCacheKey(f.fileId, f.modifiedTime)]
    );
    if (pending.length > 0) {
      await analyzeFilesBatch(pending, undefined, false, false);
    } else {
      await analyzeFilesBatch(analyzable, undefined, true, false);
    }
  }, [scannedFiles, analyzeFilesBatch]);

  const handleAnalyzeSingleFile = useCallback(
    async (file: DriveScannedFile) => {
      await analyzeFilesBatch([file], undefined, true, false);
    },
    [analyzeFilesBatch]
  );

  const handleChangeUnitOverride = useCallback(
    (unitName: string, folderId: string) => {
      if (!isAdmin) return;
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
      }
    },
    [isAdmin, customOverrides, applyTreeAndUpdate, autoCreateMissingTasks]
  );

  const handleAddTask = useCallback(
    (newTask: Task) => {
      if (!isAdmin) return;
      const nextTasks = [chuanNgayNV(newTask), ...tasksRef.current];
      if (lastTreeRef.current) {
        applyTreeAndUpdate(
          lastTreeRef.current,
          nextTasks,
          customOverrides,
          autoCreateMissingTasks
        );
      } else {
        persistTasks(nextTasks);
      }
      notify(`Đã thêm nhiệm vụ ${newTask.ma}.`);
    },
    [isAdmin, applyTreeAndUpdate, customOverrides, autoCreateMissingTasks, persistTasks, notify]
  );

  const handleCreateTaskFromFile = useCallback(
    (file: DriveScannedFile) => {
      if (!isAdmin || !file.extractedCode) return;
      const nowISO = new Date().toISOString();
      const created: Task = {
        id: `drive-${file.extractedCode}-${Date.now()}`,
        ma: file.extractedCode,
        nguon: 'Thường trực Đảng ủy',
        vanBan: file.docSymbol || 'Minh chứng Google Drive',
        linhVuc: '',
        noiDung: `Nhiệm vụ ${file.extractedCode} (tạo từ minh chứng: ${file.name})`,
        donVi: file.unitName || file.folderName,
        trangThai: 'Đang thực hiện',
        tienDo: 0,
        ketQua: '',
        lichSu: [],
        minhChung: [],
        taoLuc: nowISO,
        capNhat: file.modifiedTime || nowISO,
      };
      const nextTasks = [created, ...tasksRef.current];
      if (lastTreeRef.current) {
        applyTreeAndUpdate(
          lastTreeRef.current,
          nextTasks,
          customOverrides,
          autoCreateMissingTasks
        );
      } else {
        persistTasks(nextTasks);
      }
      notify(`Đã tạo và liên kết nhiệm vụ ${file.extractedCode}.`);
    },
    [isAdmin, applyTreeAndUpdate, customOverrides, autoCreateMissingTasks, persistTasks, notify]
  );

  const handleUpdateTask = useCallback(
    (updated: Task) => {
      if (!isAdmin) return;
      const nextTasks = tasksRef.current.map((t) => (t.id === updated.id ? chuanNgayNV(updated) : t));
      persistTasks(nextTasks);
      notify(`Đã cập nhật nhiệm vụ ${updated.ma}.`);
    },
    [isAdmin, persistTasks, notify]
  );

  const handleDeleteTasks = useCallback(
    (taskIds: string[]) => {
      if (!isAdmin || taskIds.length === 0) return;
      const idSet = new Set(taskIds.filter(Boolean));
      const removed = tasksRef.current.filter((t) => idSet.has(t.id));
      if (removed.length === 0) return;

      const nextTasks = tasksRef.current.filter((t) => !idSet.has(t.id));
      if (selectedTaskId && idSet.has(selectedTaskId)) {
        setSelectedTaskId(null);
      }

      const hasAffectedDriveFiles = scannedFiles.some(
        (f) => f.matchedTaskId && idSet.has(f.matchedTaskId)
      );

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
        persistTasks(nextTasks);

        if (getAdminToken()) {
          void saveServerDriveState({
            driveUrl,
            customOverrides,
            discoveredFolders,
            driveMappings: nextMappings,
            scannedFiles: nextScannedFiles,
            driveSummary: nextSummary,
            tasks: nextTasks,
          }).catch(() => {
            // ignore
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
      selectedTaskId,
      scannedFiles,
      driveMappings,
      driveSummary,
      driveUrl,
      customOverrides,
      discoveredFolders,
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

  const handleAdminLogout = useCallback(() => {
    clearAdminToken();
    setCurrentAdmin(null);
    setTasks([]);
    setVanbanMap({});
    setSavedAt('');
    setBaseCommuneData(null);
    setDiscoveredFolders([]);
    setDriveMappings([]);
    setScannedFiles([]);
    setDriveSummary(null);
    setSocioEconomic(createDefaultSocioEconomicDataset());
    setSelectedTaskId(null);
    setAddTaskOpen(false);
    setFilters(EMPTY_FILTERS);
    setSelectedNguon('');
    setLoaded(false);
    setLoadError(false);
    lastTreeRef.current = null;
    analysisCacheRef.current = {};
    analysisErrorsRef.current = {};
    notify('Đã đăng xuất khỏi hệ thống.');
  }, [notify]);

  const switchTab = useCallback((tab: TabId) => {
    setActiveTab(tab);
    try {
      history.replaceState(null, '', `#${tab}`);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeNguon = useCallback((nguon: string) => {
    setSelectedNguon(nguon);
    try {
      localStorage.setItem(KHOA_TQ, JSON.stringify({ nguon, cv: '' }));
    } catch {
      // ignore
    }
  }, []);

  const handleSaveSocioEconomic = useCallback(
    async (next: SocioEconomicDataset) => {
      if (!isAdmin) return;
      const res = await saveServerSocioEconomic(next);
      setSocioEconomic(normalizeSocioEconomicDataset(res.socioEconomic));
      if (res.luuLuc) setSavedAt(res.luuLuc);
    },
    [isAdmin]
  );

  const handleJumpToList = useCallback(
    (overrides: Partial<ListFilters>) => {
      setFilters({
        ...EMPTY_FILTERS,
        ...overrides,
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

  const formattedSavedTime = useMemo(() => {
    if (!savedAt) return '';
    const s = gioVN(savedAt);
    return s ? ` lúc ${s}` : '';
  }, [savedAt]);

  return (
    <>
      <header className="mast">
        <div className="wrap">
          <div className="thethuc" aria-hidden="true">
            ĐẢNG ỦY
            <br />
            XÃ HƯỚNG LẬP
            <span className="sao">★</span>
          </div>
          <div className="tieude">
            <h1>Theo dõi nhiệm vụ</h1>
            <p className="phu">
              Nhiệm vụ do Ban Thường vụ Tỉnh ủy giao, Thường trực Đảng ủy, Ban Thường vụ Đảng ủy
            </p>
          </div>
          <div className="ben">
            <span className="diadanh" id="diadanh">
              xã Hướng Lập, ngày {p2(todayTick.getDate())} tháng {p2(todayTick.getMonth() + 1)} năm{' '}
              {todayTick.getFullYear()}
            </span>
            <span className={`dongbo ${loadError ? 'loi' : currentAdmin && loaded ? 'ok' : ''}`} id="dongbo">
              <i />
              <span>
                {!currentAdmin
                  ? authStatus?.bootstrapRequired
                    ? 'Chưa khởi tạo quản trị'
                    : 'Yêu cầu đăng nhập'
                  : loadError
                    ? 'Không tải được kho dữ liệu'
                    : loaded
                      ? driveSummary
                        ? `Đã đồng bộ Drive${formattedSavedTime}`
                        : tasks.length
                          ? `Đã lưu${formattedSavedTime}`
                          : 'Chưa có dữ liệu'
                      : 'Đang kết nối kho dữ liệu…'}
              </span>
            </span>
            {currentAdmin ? (
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="lienket"
                  style={{ fontSize: '12px', color: '#FCE9B8', textDecoration: 'underline' }}
                  onClick={() => switchTab('quan-tri')}
                >
                  {isAdmin ? 'Quản trị' : 'Chỉ xem'}: {currentAdmin.fullName} ({currentAdmin.phone})
                </button>
                <button
                  type="button"
                  className="lienket"
                  style={{ fontSize: '12px', color: '#FFF8E8', textDecoration: 'underline' }}
                  onClick={handleAdminLogout}
                >
                  Đăng xuất
                </button>
              </div>
            ) : (
              <span style={{ fontSize: '12px', color: '#FCE9B8' }}>
                {authStatus?.bootstrapRequired
                  ? 'Khởi tạo tài khoản quản trị lần đầu'
                  : 'Đăng nhập để xem nội dung'}
              </span>
            )}
          </div>
        </div>
      </header>

      {currentAdmin && (
        <nav className="tabs" aria-label="Các mục">
          <div className="wrap" role="tablist">
            <button
              type="button"
              className="tab"
              role="tab"
              data-tab="tong-quan"
              aria-selected={activeTab === 'tong-quan'}
              onClick={() => switchTab('tong-quan')}
            >
              Tổng quan
            </button>
            <button
              type="button"
              className="tab"
              role="tab"
              data-tab="danh-sach"
              aria-selected={activeTab === 'danh-sach'}
              onClick={() => switchTab('danh-sach')}
            >
              Danh sách nhiệm vụ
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
              Chỉ số hoàn thành cấp xã
            </button>
            <button
              type="button"
              className="tab"
              role="tab"
              data-tab="chi-tieu-ktxh"
              aria-selected={activeTab === 'chi-tieu-ktxh'}
              onClick={() => switchTab('chi-tieu-ktxh')}
            >
              Chỉ tiêu KT-XH
              <span className="dem num">{socioEconomic.rows.length}</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                className="tab"
                role="tab"
                data-tab="lien-ket-drive"
                aria-selected={activeTab === 'lien-ket-drive'}
                onClick={() => switchTab('lien-ket-drive')}
              >
                Liên kết Drive
                {driveSummary ? (
                  <span className="dem num">{driveSummary.matchedFiles}</span>
                ) : null}
              </button>
            )}
            <button
              type="button"
              className="tab"
              role="tab"
              data-tab="nhat-ky"
              aria-selected={activeTab === 'nhat-ky'}
              onClick={() => switchTab('nhat-ky')}
            >
              Nhật ký cập nhật
            </button>
            <button
              type="button"
              className="tab"
              role="tab"
              data-tab="quan-tri"
              aria-selected={activeTab === 'quan-tri'}
              onClick={() => switchTab('quan-tri')}
            >
              {isAdmin ? 'Quản trị trang' : 'Tài khoản'}
            </button>
          </div>
        </nav>
      )}

      <main className="wrap">
        {!currentAdmin ? (
          <AdminTab
            authStatus={authStatus}
            currentUser={null}
            unitNames={unitNames}
            onAuthSuccess={(account) => {
              setCurrentAdmin(account);
              if (activeTab === 'quan-tri' || (account.role !== 'admin' && activeTab === 'lien-ket-drive')) {
                switchTab('tong-quan');
              }
            }}
            onRefreshStatus={refreshAuthStatus}
            onLogout={handleAdminLogout}
            onNotify={notify}
          />
        ) : (
          <>
            {activeTab === 'tong-quan' && (
              <OverviewTab
                tasks={tasks}
                vanbanMap={vanbanMap}
                loaded={loaded}
                selectedNguon={selectedNguon}
                onChangeNguon={handleChangeNguon}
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
                onNotify={notify}
                onOpenAddTask={() => isAdmin && setAddTaskOpen(true)}
                onDeleteTask={handleDeleteTask}
                onDeleteTasks={handleDeleteTasks}
                canEdit={isAdmin}
              />
            )}

            {activeTab === 'xep-hang' && (
              <CommuneRankingTab
                data={liveCommuneData}
                deepLinkXa={deepLinkXa}
                driveMappings={driveMappings}
                tasks={tasks}
              />
            )}

            {activeTab === 'chi-tieu-ktxh' && (
              <SocioEconomicTab
                dataset={socioEconomic}
                loaded={loaded}
                canEdit={isAdmin}
                onSaveDataset={handleSaveSocioEconomic}
                onNotify={notify}
              />
            )}

            {activeTab === 'lien-ket-drive' && isAdmin && (
              <DriveSyncTab
                driveUrl={driveUrl}
                onChangeDriveUrl={handleChangeDriveUrl}
                onResetDriveUrl={handleResetDriveUrl}
                user={authUser}
                hasToken={hasDriveToken}
                isLoggingIn={isLoggingIn}
                isSyncing={isSyncingDrive}
                syncError={driveSyncError}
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
                onSyncNow={() => void runDriveSync(undefined, false)}
                onAnalyzeAllDocs={() => void handleAnalyzeAllDocs()}
                onAnalyzeSingleFile={(file) => void handleAnalyzeSingleFile(file)}
                unitNames={unitNames}
                discoveredFolders={discoveredFolders}
                customOverrides={customOverrides}
                onChangeUnitOverride={handleChangeUnitOverride}
                mappings={driveMappings}
                scannedFiles={scannedFiles}
                summary={driveSummary}
                tasks={tasks}
                onSelectTask={setSelectedTaskId}
                onCreateTaskFromFile={handleCreateTaskFromFile}
              />
            )}

            {activeTab === 'quan-tri' && (
              <AdminTab
                authStatus={authStatus}
                currentUser={currentAdmin}
                unitNames={unitNames}
                onAuthSuccess={(account) => setCurrentAdmin(account)}
                onRefreshStatus={refreshAuthStatus}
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
          </>
        )}
      </main>

      {currentAdmin && (
        <>
          <TaskDetailModal
            task={selectedTask}
            canEdit={isAdmin}
            unitNames={unitNames}
            onClose={() => setSelectedTaskId(null)}
            onUpdateTask={handleUpdateTask}
            onDeleteTask={handleDeleteTask}
          />
          {isAdmin && (
            <AddTaskModal
              open={addTaskOpen}
              unitNames={unitNames}
              onClose={() => setAddTaskOpen(false)}
              onSave={handleAddTask}
            />
          )}
        </>
      )}
      <FloatingTooltip />

      {toast && (
        <div className="thongbao" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
