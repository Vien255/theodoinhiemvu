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

export function getAdminToken(): string | null {
  return adminAccessToken;
}

export function clearAdminToken(): void {
  adminAccessToken = null;
}

async function apiJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (adminAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${adminAccessToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    // ignore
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
  return payload as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiJson<AuthStatusResponse>('/api/auth/status');
}

export async function bootstrapAdminAccount(input: {
  phone: string;
  fullName: string;
  password: string;
  adminPasscode?: string;
}): Promise<{ token: string; account: AdminAccount }> {
  const res = await apiJson<{ token: string; account: AdminAccount }>('/api/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  adminAccessToken = res.token;
  return res;
}

export async function loginAdminWithPhone(input: {
  phone: string;
  password: string;
}): Promise<{ token: string; account: AdminAccount }> {
  const res = await apiJson<{ token: string; account: AdminAccount }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  adminAccessToken = res.token;
  return res;
}

export async function fetchAdminAccounts(): Promise<AdminAccount[]> {
  const res = await apiJson<{ accounts: AdminAccount[] }>('/api/auth/accounts');
  return res.accounts || [];
}

export async function createAdminAccount(input: {
  phone: string;
  fullName: string;
  role: AccountRole;
  unitName: string;
  password: string;
}): Promise<AdminAccount> {
  const res = await apiJson<{ account: AdminAccount }>('/api/auth/accounts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.account;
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
  const res = await apiJson<{ account: AdminAccount }>(
    `/api/auth/accounts/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return res.account;
}

export async function deleteAdminAccount(id: string): Promise<void> {
  await apiJson<{ ok: boolean }>(`/api/auth/accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export async function changeOwnPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  await apiJson<{ ok: boolean }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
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

export async function fetchServerAppState(): Promise<ServerAppState> {
  return apiJson<ServerAppState>('/api/state');
}

export async function fetchCommuneData(): Promise<CommuneDataset | null> {
  return apiJson<CommuneDataset | null>('/api/commune-data');
}

export async function saveServerTasks(tasks: Task[]): Promise<{ luuLuc: string }> {
  return apiJson<{ ok: boolean; luuLuc: string }>('/api/state/tasks', {
    method: 'PUT',
    body: JSON.stringify({ tasks }),
  });
}

export async function saveServerSocioEconomic(
  socioEconomic: SocioEconomicDataset
): Promise<{ luuLuc: string; socioEconomic: SocioEconomicDataset }> {
  return apiJson<{ ok: boolean; luuLuc: string; socioEconomic: SocioEconomicDataset }>(
    '/api/state/socio-economic',
    {
      method: 'PUT',
      body: JSON.stringify({ socioEconomic }),
    }
  );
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
  return apiJson<{ ok: boolean; luuLuc: string }>('/api/state/drive', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}
