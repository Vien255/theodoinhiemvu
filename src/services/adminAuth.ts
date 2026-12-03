import type {
  AccountRole,
  AdminAccount,
  AuthStatusResponse,
  CommuneDataset,
  SocioEconomicDataset,
  Task,
} from '../types/mission';

// Strictly held in memory (never saved to localStorage or sessionStorage)
let adminAccessToken: string | null = null;
let staticLocalMode = false;
let currentLocalUser: AdminAccount | null = null;

const LOCAL_ACCOUNTS_KEY = 'theo-doi-nhiem-vu-hl:local-accounts-v1';
const LOCAL_STATE_KEY = 'theo-doi-nhiem-vu-hl:local-state-v1';

interface LocalStoredAccount extends AdminAccount {
  passwordHash: string;
}

export function isStaticLocalMode(): boolean {
  return staticLocalMode;
}

export function getAdminToken(): string | null {
  return adminAccessToken;
}

export function clearAdminToken(): void {
  adminAccessToken = null;
  currentLocalUser = null;
}

function dataAssetUrl(filename: string): string {
  const base = import.meta.env.BASE_URL || './';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}data/${filename}`;
}

function readLocalJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function normalizePhone(raw: string): string {
  const digits = String(raw || '')
    .trim()
    .replace(/[\s.\-()]/g, '');
  if (digits.startsWith('+84')) return `0${digits.slice(3)}`;
  if (digits.startsWith('84') && digits.length >= 11) return `0${digits.slice(2)}`;
  return digits;
}

function isValidVietnamesePhone(phone: string): boolean {
  return /^0\d{9,10}$/.test(phone);
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash for non-secure contexts
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

async function hashLocalPassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(saltBytes);
  } else {
    for (let i = 0; i < saltBytes.length; i++) {
      saltBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const salt = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const hash = await sha256Hex(`${salt}:${password}`);
  return `${salt}:${hash}`;
}

async function verifyLocalPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expected] = parts;
  if (!salt || !expected) return false;
  const actual = await sha256Hex(`${salt}:${password}`);
  return actual === expected;
}

function toPublicAccount(acc: LocalStoredAccount): AdminAccount {
  return {
    id: acc.id,
    phone: acc.phone,
    fullName: acc.fullName,
    role: acc.role === 'admin' ? 'admin' : 'viewer',
    unitName: acc.unitName,
    active: acc.active,
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
  };
}

function getLocalAccounts(): LocalStoredAccount[] {
  const list = readLocalJson<LocalStoredAccount[]>(LOCAL_ACCOUNTS_KEY, []);
  return Array.isArray(list) ? list : [];
}

function saveLocalAccounts(accounts: LocalStoredAccount[]): void {
  writeLocalJson(LOCAL_ACCOUNTS_KEY, accounts);
}

function getLocalAuthStatus(): AuthStatusResponse {
  const accounts = getLocalAccounts();
  const bootstrapRequired = accounts.length === 0;
  return {
    bootstrapRequired,
    envPasscodeConfigured: false,
    totalAccounts: accounts.length,
    suggestedAdmin: bootstrapRequired
      ? { phone: '0969490777', fullName: 'Hoàng Anh Tuấn' }
      : null,
  };
}

function requireLocalAdmin(): LocalStoredAccount {
  if (!currentLocalUser || currentLocalUser.role !== 'admin') {
    throw new Error('Chỉ quản trị viên mới có quyền thực hiện thao tác này.');
  }
  return (
    getLocalAccounts().find((a) => a.id === currentLocalUser?.id) || {
      ...currentLocalUser,
      passwordHash: '',
    }
  );
}

async function apiJson<T>(url: string, options: RequestInit = {}, timeoutMs = 15000): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (adminAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${adminAccessToken}`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(url, { ...options, headers, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let payload: unknown = null;
  if (contentType.includes('application/json')) {
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
  } else {
    // Non-JSON response (e.g. static host returning index.html for /api/*)
    const text = await res.text().catch(() => '');
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      if (res.ok) {
        throw new Error('STATIC_HOST_NON_JSON');
      }
    }
  }

  if (!res.ok) {
    if (res.status === 401) {
      adminAccessToken = null;
    }
    const errMsg =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `Lỗi máy chủ (${res.status})`;
    throw new Error(errMsg);
  }

  if (payload === null || typeof payload !== 'object') {
    throw new Error('STATIC_HOST_NON_JSON');
  }

  return payload as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  try {
    const status = await apiJson<AuthStatusResponse>('/api/auth/status', {}, 4500);
    if (typeof status.bootstrapRequired !== 'boolean') {
      throw new Error('STATIC_HOST_NON_JSON');
    }
    staticLocalMode = false;
    return status;
  } catch {
    staticLocalMode = true;
    return getLocalAuthStatus();
  }
}

export async function bootstrapAdminAccount(input: {
  phone: string;
  fullName: string;
  password: string;
  adminPasscode?: string;
}): Promise<{ token: string; account: AdminAccount }> {
  if (!staticLocalMode) {
    const res = await apiJson<{ token: string; account: AdminAccount }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    adminAccessToken = res.token;
    return res;
  }

  const existing = getLocalAccounts();
  if (existing.length > 0) {
    throw new Error('Hệ thống đã có tài khoản quản trị. Vui lòng đăng nhập bằng số điện thoại.');
  }
  const phone = normalizePhone(input.phone);
  const fullName = input.fullName.trim();
  if (!isValidVietnamesePhone(phone)) {
    throw new Error('Số điện thoại không hợp lệ (ví dụ: 0969490777).');
  }
  if (fullName.length < 2) {
    throw new Error('Họ và tên phải có ít nhất 2 ký tự.');
  }
  if (input.password.length < 6) {
    throw new Error('Mật khẩu phải có ít nhất 6 ký tự.');
  }

  const nowISO = new Date().toISOString();
  const created: LocalStoredAccount = {
    id: `local-${Date.now()}`,
    phone,
    fullName,
    role: 'admin',
    unitName: 'Đảng ủy xã Hướng Lập',
    active: true,
    createdAt: nowISO,
    updatedAt: nowISO,
    passwordHash: await hashLocalPassword(input.password),
  };
  saveLocalAccounts([created]);
  const publicAcc = toPublicAccount(created);
  currentLocalUser = publicAcc;
  adminAccessToken = `local-token-${created.id}`;
  return { token: adminAccessToken, account: publicAcc };
}

export async function loginAdminWithPhone(input: {
  phone: string;
  password: string;
}): Promise<{ token: string; account: AdminAccount }> {
  if (!staticLocalMode) {
    const res = await apiJson<{ token: string; account: AdminAccount }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    adminAccessToken = res.token;
    return res;
  }

  const phone = normalizePhone(input.phone);
  const accounts = getLocalAccounts();
  const acc = accounts.find((a) => a.phone === phone);
  if (!acc) {
    throw new Error('Số điện thoại hoặc mật khẩu không đúng.');
  }
  if (!acc.active) {
    throw new Error('Tài khoản này đang bị tạm khóa.');
  }
  const ok = await verifyLocalPassword(input.password, acc.passwordHash);
  if (!ok) {
    throw new Error('Số điện thoại hoặc mật khẩu không đúng.');
  }
  const publicAcc = toPublicAccount(acc);
  currentLocalUser = publicAcc;
  adminAccessToken = `local-token-${acc.id}`;
  return { token: adminAccessToken, account: publicAcc };
}

export async function fetchAdminAccounts(): Promise<AdminAccount[]> {
  if (!staticLocalMode) {
    const res = await apiJson<{ accounts: AdminAccount[] }>('/api/auth/accounts');
    return res.accounts || [];
  }
  requireLocalAdmin();
  return getLocalAccounts().map(toPublicAccount);
}

export async function createAdminAccount(input: {
  phone: string;
  fullName: string;
  role: AccountRole;
  unitName: string;
  password: string;
}): Promise<AdminAccount> {
  if (!staticLocalMode) {
    const res = await apiJson<{ account: AdminAccount }>('/api/auth/accounts', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.account;
  }

  requireLocalAdmin();
  const phone = normalizePhone(input.phone);
  const fullName = input.fullName.trim();
  if (!isValidVietnamesePhone(phone)) {
    throw new Error('Số điện thoại không hợp lệ (ví dụ: 0969490777).');
  }
  if (fullName.length < 2) {
    throw new Error('Họ và tên phải có ít nhất 2 ký tự.');
  }
  if (input.password.length < 6) {
    throw new Error('Mật khẩu phải có ít nhất 6 ký tự.');
  }
  const accounts = getLocalAccounts();
  if (accounts.some((a) => a.phone === phone)) {
    throw new Error(`Số điện thoại ${phone} đã được đăng ký.`);
  }
  const nowISO = new Date().toISOString();
  const newAcc: LocalStoredAccount = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    phone,
    fullName,
    role: input.role === 'admin' ? 'admin' : 'viewer',
    unitName: input.unitName.trim(),
    active: true,
    createdAt: nowISO,
    updatedAt: nowISO,
    passwordHash: await hashLocalPassword(input.password),
  };
  saveLocalAccounts([...accounts, newAcc]);
  return toPublicAccount(newAcc);
}

export async function updateAdminAccount(
  id: string,
  patch: {
    fullName?: string;
    role?: AccountRole;
    unitName?: string;
    active?: boolean;
    password?: string;
  }
): Promise<AdminAccount> {
  if (!staticLocalMode) {
    const res = await apiJson<{ account: AdminAccount }>(
      `/api/auth/accounts/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
    return res.account;
  }

  const actor = requireLocalAdmin();
  const accounts = getLocalAccounts();
  const idx = accounts.findIndex((a) => a.id === id);
  if (idx === -1) throw new Error('Không tìm thấy tài khoản.');
  const target = accounts[idx];
  const nextRole: AccountRole =
    patch.role === 'admin' || patch.role === 'viewer' ? patch.role : target.role;
  const nextActive = typeof patch.active === 'boolean' ? patch.active : target.active;
  if (target.id === actor.id && (!nextActive || nextRole !== 'admin')) {
    throw new Error('Không thể tự khóa hoặc hạ quyền quản trị của chính mình.');
  }

  let nextHash = target.passwordHash;
  if (patch.password && patch.password.length >= 6) {
    nextHash = await hashLocalPassword(patch.password);
  }
  accounts[idx] = {
    ...target,
    fullName: patch.fullName?.trim() || target.fullName,
    role: nextRole,
    unitName: patch.unitName !== undefined ? patch.unitName.trim() : target.unitName,
    active: nextActive,
    passwordHash: nextHash,
    updatedAt: new Date().toISOString(),
  };
  saveLocalAccounts(accounts);
  return toPublicAccount(accounts[idx]);
}

export async function deleteAdminAccount(id: string): Promise<void> {
  if (!staticLocalMode) {
    await apiJson<{ ok: boolean }>(`/api/auth/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return;
  }
  const actor = requireLocalAdmin();
  if (actor.id === id) {
    throw new Error('Không thể tự xóa tài khoản đang đăng nhập.');
  }
  const accounts = getLocalAccounts().filter((a) => a.id !== id);
  saveLocalAccounts(accounts);
}

export async function changeOwnPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  if (!staticLocalMode) {
    await apiJson<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return;
  }
  if (!currentLocalUser) {
    throw new Error('Vui lòng đăng nhập.');
  }
  const accounts = getLocalAccounts();
  const idx = accounts.findIndex((a) => a.id === currentLocalUser?.id);
  if (idx === -1) throw new Error('Không tìm thấy tài khoản.');
  const valid = await verifyLocalPassword(input.currentPassword, accounts[idx].passwordHash);
  if (!valid) throw new Error('Mật khẩu hiện tại không đúng.');
  accounts[idx] = {
    ...accounts[idx],
    passwordHash: await hashLocalPassword(input.newPassword),
    updatedAt: new Date().toISOString(),
  };
  saveLocalAccounts(accounts);
}

export interface ServerAppState {
  tasks: Task[];
  vanban: unknown[];
  luuLuc: string;
  driveUrl: string;
  customOverrides: Record<string, string>;
  discoveredFolders: unknown[];
  driveMappings: unknown[];
  scannedFiles: unknown[];
  driveSummary: unknown | null;
  socioEconomic?: SocioEconomicDataset | null;
}

const DEFAULT_DRIVE_FOLDER =
  'https://drive.google.com/drive/folders/1smkgJn6tyCEofjvdfMqsdm7R31PlaU6a?usp=sharing';

export async function fetchServerAppState(): Promise<ServerAppState> {
  if (!staticLocalMode) {
    return apiJson<ServerAppState>('/api/state');
  }

  const saved = readLocalJson<Partial<ServerAppState> | null>(LOCAL_STATE_KEY, null);
  if (saved && Array.isArray(saved.tasks)) {
    return {
      tasks: saved.tasks,
      vanban: Array.isArray(saved.vanban) ? saved.vanban : [],
      luuLuc: typeof saved.luuLuc === 'string' ? saved.luuLuc : '',
      driveUrl: typeof saved.driveUrl === 'string' ? saved.driveUrl : DEFAULT_DRIVE_FOLDER,
      customOverrides: saved.customOverrides || {},
      discoveredFolders: Array.isArray(saved.discoveredFolders) ? saved.discoveredFolders : [],
      driveMappings: Array.isArray(saved.driveMappings) ? saved.driveMappings : [],
      scannedFiles: Array.isArray(saved.scannedFiles) ? saved.scannedFiles : [],
      driveSummary: saved.driveSummary ?? null,
      socioEconomic: saved.socioEconomic ?? null,
    };
  }

  let seed: { tasks?: Task[]; vanban?: unknown[]; luuLuc?: string } = {};
  try {
    const res = await fetch(dataAssetUrl('du-lieu.json'));
    if (res.ok) {
      seed = (await res.json()) as { tasks?: Task[]; vanban?: unknown[]; luuLuc?: string };
    }
  } catch {
    // ignore
  }

  const initial: ServerAppState = {
    tasks: Array.isArray(seed.tasks) ? seed.tasks : [],
    vanban: Array.isArray(seed.vanban) ? seed.vanban : [],
    luuLuc: typeof seed.luuLuc === 'string' ? seed.luuLuc : '',
    driveUrl: DEFAULT_DRIVE_FOLDER,
    customOverrides: {},
    discoveredFolders: [],
    driveMappings: [],
    scannedFiles: [],
    driveSummary: null,
    socioEconomic: null,
  };
  writeLocalJson(LOCAL_STATE_KEY, initial);
  return initial;
}

export async function fetchCommuneData(): Promise<CommuneDataset | null> {
  if (!staticLocalMode) {
    return apiJson<CommuneDataset | null>('/api/commune-data');
  }
  try {
    const res = await fetch(dataAssetUrl('xh-du-lieu.json'));
    if (!res.ok) return null;
    return (await res.json()) as CommuneDataset;
  } catch {
    return null;
  }
}

export async function saveServerTasks(tasks: Task[]): Promise<{ luuLuc: string }> {
  if (!staticLocalMode) {
    return apiJson<{ ok: boolean; luuLuc: string }>('/api/state/tasks', {
      method: 'PUT',
      body: JSON.stringify({ tasks }),
    });
  }
  requireLocalAdmin();
  const current = await fetchServerAppState();
  const luuLuc = new Date().toISOString();
  writeLocalJson(LOCAL_STATE_KEY, { ...current, tasks, luuLuc });
  return { luuLuc };
}

export async function saveServerSocioEconomic(
  socioEconomic: SocioEconomicDataset
): Promise<{ luuLuc: string; socioEconomic: SocioEconomicDataset }> {
  if (!staticLocalMode) {
    return apiJson<{ ok: boolean; luuLuc: string; socioEconomic: SocioEconomicDataset }>(
      '/api/state/socio-economic',
      {
        method: 'PUT',
        body: JSON.stringify({ socioEconomic }),
      }
    );
  }
  requireLocalAdmin();
  const current = await fetchServerAppState();
  const luuLuc = new Date().toISOString();
  const saved: SocioEconomicDataset = { ...socioEconomic, capNhatLuc: luuLuc };
  writeLocalJson(LOCAL_STATE_KEY, { ...current, socioEconomic: saved, luuLuc });
  return { luuLuc, socioEconomic: saved };
}

export async function saveServerDriveState(payload: {
  driveUrl?: string;
  customOverrides?: Record<string, string>;
  discoveredFolders?: unknown[];
  driveMappings?: unknown[];
  scannedFiles?: unknown[];
  driveSummary?: unknown | null;
  tasks?: Task[];
}): Promise<{ luuLuc: string }> {
  if (!staticLocalMode) {
    return apiJson<{ ok: boolean; luuLuc: string }>('/api/state/drive', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }
  requireLocalAdmin();
  const current = await fetchServerAppState();
  const luuLuc = new Date().toISOString();
  writeLocalJson(LOCAL_STATE_KEY, {
    ...current,
    ...payload,
    luuLuc,
  });
  return { luuLuc };
}
