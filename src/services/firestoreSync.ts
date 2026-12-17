import type { User } from 'firebase/auth';
import {
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type {
  AccountRole,
  AdminAccount,
  CommuneDataset,
  DriveFolderInfo,
  DriveScannedFile,
  DriveSyncSummary,
  PublicInvestmentDataset,
  SocioEconomicDataset,
  Task,
  TaskAssignmentFileMeta,
  UnitDriveMapping,
  VanBanDoc,
} from '../types/mission';
import { DEFAULT_COMMUNE_UNIT_DEFS, PARTY_ORG_DEFS } from '../utils/missionHelpers';
import {
  createDefaultPublicInvestmentDataset,
  getDefaultPublicInvestmentTitle,
  normalizePublicInvestmentDataset,
} from '../utils/publicInvestment';
import {
  createDefaultNq57Dataset,
  createDefaultPartyDevelopmentDataset,
  createDefaultSocioEconomicDataset,
  getDefaultIndicatorTitle,
  normalizeNq57Dataset,
  normalizePartyDevelopmentDataset,
  normalizeSocioEconomicDataset,
  type IndicatorTabVariant,
} from '../utils/socioEconomic';
import {
  db,
  handleFirestoreError,
  OperationType,
  OWNER_ADMIN_EMAIL,
} from './firebaseClient';

const DEFAULT_DRIVE_FOLDER =
  'https://drive.google.com/drive/folders/1smkgJn6tyCEofjvdfMqsdm7R31PlaU6a?usp=sharing';
export const DEFAULT_PARTY_DRIVE_FOLDER =
  'https://drive.google.com/drive/folders/1HWr8qSxxRLW1f9H26xJL7dX0FCeLWAHo?usp=sharing';

function dataAssetUrl(filename: string): string {
  const base = import.meta.env.BASE_URL || './';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}data/${filename}`;
}

export function sanitizeForFirestore<T>(val: T): T {
  if (val === undefined) return undefined as T;
  if (val === null || typeof val !== 'object') return val;
  if (val instanceof Timestamp) return val;
  if (Array.isArray(val)) {
    return val
      .map((item) => sanitizeForFirestore(item))
      .filter((item) => item !== undefined) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = sanitizeForFirestore(v);
    }
  }
  return out as T;
}

export async function computeInviteId(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(normalized)
    );
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback yielding [a-z0-9_-]+ if subtle crypto unavailable
  return normalized.replace(/[^a-z0-9]/g, '_').slice(0, 120) || 'invite';
}

export function normalizePhoneNumber(raw: unknown): string {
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

export function isValidVietnamesePhone(phone: string): boolean {
  return /^0\d{9,10}$/.test(phone);
}

export function maskPhoneNumber(phone: string): string {
  const norm = normalizePhoneNumber(phone);
  if (norm.length < 7) return norm;
  return `${norm.slice(0, 3)}***${norm.slice(-4)}`;
}

export async function computePhoneHash(phoneRaw: string): Promise<string> {
  const normalized = normalizePhoneNumber(phoneRaw);
  const salted = `hl-phone-v1:${normalized}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(salted)
    );
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return normalized.replace(/[^a-z0-9]/g, '_').slice(0, 120) || 'phone';
}

function generateCapabilityKey(prefix: string): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = prefix;
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint8Array(28);
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) {
      out += chars[arr[i] % chars.length];
    }
    return out;
  }
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

let cachedViewerKey: string | null = null;
let cachedEditorKey: string | null = null;

async function getOrEnsureViewerKey(adminUid: string): Promise<string | null> {
  if (cachedViewerKey) return cachedViewerKey;
  const cfgRef = doc(db, 'workspace', 'viewerConfig');
  try {
    const snap = await getDoc(cfgRef);
    if (snap.exists()) {
      const d = snap.data();
      if (typeof d.viewerKey === 'string' && /^[a-zA-Z0-9_\-]+$/.test(d.viewerKey) && d.enabled === true) {
        cachedViewerKey = d.viewerKey;
        return cachedViewerKey;
      }
    }
    const nextKey = generateCapabilityKey('vk_');
    await setDoc(cfgRef, {
      viewerKey: nextKey,
      enabled: true,
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
    cachedViewerKey = nextKey;
    return nextKey;
  } catch {
    return null;
  }
}

async function getOrEnsureEditorKey(adminUid: string): Promise<string> {
  if (cachedEditorKey) return cachedEditorKey;
  const cfgRef = doc(db, 'workspace', 'editorConfig');
  const snap = await getDoc(cfgRef);
  if (snap.exists()) {
    const d = snap.data();
    if (typeof d.editorKey === 'string' && /^[a-zA-Z0-9_\-]+$/.test(d.editorKey) && d.enabled === true) {
      cachedEditorKey = d.editorKey;
      return cachedEditorKey;
    }
  }
  const nextKey = generateCapabilityKey('ek_');
  await setDoc(cfgRef, {
    editorKey: nextKey,
    enabled: true,
    updatedByUid: adminUid,
    updatedAt: serverTimestamp(),
  });
  cachedEditorKey = nextKey;
  return nextKey;
}

function generateProofId(): string {
  return generateCapabilityKey('pe_').slice(0, 64);
}

export interface TaskWriterContext {
  uid: string;
  authMethod?: 'google' | 'phone';
  viewerKey?: string;
  editorKey?: string;
}

function normalizeTaskWriter(writer: TaskWriterContext | string): TaskWriterContext {
  if (typeof writer === 'string') {
    return { uid: writer, authMethod: 'google' };
  }
  return writer;
}

function tsToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

export type ResolveAuthResult =
  | { authorized: true; account: AdminAccount }
  | { authorized: false; reason: string };

export async function resolveAuthorizedUser(user: User): Promise<ResolveAuthResult> {
  const email = (user.email || '').trim().toLowerCase();
  if (!email) {
    return {
      authorized: false,
      reason: 'Tài khoản Google chưa cung cấp địa chỉ email hợp lệ.',
    };
  }
  if (!user.emailVerified) {
    return {
      authorized: false,
      reason: `Email ${email} chưa được Google xác minh.`,
    };
  }

  const isOwner = email === OWNER_ADMIN_EMAIL.toLowerCase();
  const inviteId = await computeInviteId(email);
  const userRef = doc(db, 'users', user.uid);
  const userPath = `users/${user.uid}`;

  let existingUserSnap;
  try {
    existingUserSnap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (isOwner) {
    const fullName = (user.displayName || 'Hoàng Anh Tuấn').trim().slice(0, 120);
    if (!existingUserSnap.exists()) {
      try {
        await setDoc(userRef, {
          uid: user.uid,
          email,
          fullName,
          phone: '0969490777',
          unitName: 'Đảng ủy xã Hướng Lập',
          role: 'admin',
          active: true,
          inviteId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, userPath);
      }
      const createdSnap = await getDoc(userRef).catch((err) =>
        handleFirestoreError(err, OperationType.GET, userPath)
      );
      const data = createdSnap.data() || {};
      const account: AdminAccount = {
        id: user.uid,
        uid: user.uid,
        inviteId,
        email,
        phone: String(data.phone || '0969490777'),
        fullName: String(data.fullName || fullName),
        role: 'admin',
        unitName: String(data.unitName || 'Đảng ủy xã Hướng Lập'),
        active: true,
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      };
      await ensureOwnerInRoster(account);
      return { authorized: true, account };
    }

    const data = existingUserSnap.data();
    if (data.role !== 'admin' || data.active !== true) {
      try {
        await updateDoc(userRef, {
          role: 'admin',
          active: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }
    }
    const account: AdminAccount = {
      id: user.uid,
      uid: user.uid,
      inviteId: String(data.inviteId || inviteId),
      email,
      phone: String(data.phone || '0969490777'),
      fullName: String(data.fullName || fullName),
      role: 'admin',
      unitName: String(data.unitName || 'Đảng ủy xã Hướng Lập'),
      active: true,
      createdAt: tsToIso(data.createdAt),
      updatedAt: tsToIso(data.updatedAt),
    };
    await ensureOwnerInRoster(account);
    return { authorized: true, account };
  }

  // Non-owner user: verify invite in accountInvites/{inviteId}
  const inviteRef = doc(db, 'accountInvites', inviteId);
  const invitePath = `accountInvites/${inviteId}`;
  let inviteSnap;
  try {
    inviteSnap = await getDoc(inviteRef);
  } catch {
    return {
      authorized: false,
      reason: `Tài khoản Google (${email}) chưa được quản trị viên cấp quyền truy cập hệ thống. Vui lòng liên hệ quản trị viên để thêm email này.`,
    };
  }

  if (!inviteSnap.exists()) {
    return {
      authorized: false,
      reason: `Tài khoản Google (${email}) chưa được quản trị viên cấp quyền truy cập hệ thống. Vui lòng liên hệ quản trị viên để thêm email này.`,
    };
  }

  const invite = inviteSnap.data();
  if (invite.active !== true) {
    return {
      authorized: false,
      reason: `Tài khoản ${email} hiện đang bị quản trị viên tạm khóa.`,
    };
  }

  const assignedRole: AccountRole =
    invite.role === 'admin' ? 'admin' : invite.role === 'editor' ? 'editor' : 'viewer';
  const assignedName = String(invite.fullName || user.displayName || email).slice(0, 120);
  const assignedPhone = String(invite.phone || '').slice(0, 30);
  const assignedUnit = String(invite.unitName || '').slice(0, 120);

  if (!existingUserSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid: user.uid,
        email,
        fullName: assignedName,
        phone: assignedPhone,
        unitName: assignedUnit,
        role: assignedRole,
        active: true,
        inviteId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }
  } else {
    const existingData = existingUserSnap.data();
    if (
      existingData.role !== assignedRole ||
      existingData.active !== true ||
      existingData.inviteId !== inviteId
    ) {
      try {
        await updateDoc(userRef, {
          role: assignedRole,
          active: true,
          inviteId,
          fullName: assignedName,
          phone: assignedPhone,
          unitName: assignedUnit,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }
    }
  }

  if (invite.linkedUid !== user.uid) {
    try {
      await updateDoc(inviteRef, {
        linkedUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, invitePath);
    }
  }

  return {
    authorized: true,
    account: {
      id: inviteId,
      uid: user.uid,
      inviteId,
      linkedUid: user.uid,
      email,
      phone: assignedPhone,
      fullName: assignedName,
      role: assignedRole,
      unitName: assignedUnit,
      active: true,
      authMethod: 'google',
      createdAt: tsToIso(invite.createdAt),
      updatedAt: tsToIso(invite.updatedAt),
    },
  };
}

export async function resolvePhoneAccess(phoneRaw: string): Promise<ResolveAuthResult> {
  const phone = normalizePhoneNumber(phoneRaw);
  if (!isValidVietnamesePhone(phone)) {
    return {
      authorized: false,
      reason: 'Số điện thoại không hợp lệ (vui lòng nhập đúng 10–11 chữ số, ví dụ: 0912345678).',
    };
  }

  const phoneHash = await computePhoneHash(phone);
  const path = `phoneAccess/${phoneHash}`;
  let snap;
  try {
    snap = await getDoc(doc(db, 'phoneAccess', phoneHash));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!snap.exists()) {
    return {
      authorized: false,
      reason: `Số điện thoại ${phone} chưa được quản trị viên cấp quyền truy cập trang.`,
    };
  }

  const d = snap.data();
  if (d.active !== true) {
    return {
      authorized: false,
      reason: `Số điện thoại ${phone} hiện đang bị quản trị viên tạm khóa.`,
    };
  }

  const viewerKey = typeof d.viewerKey === 'string' ? d.viewerKey : '';
  if (!viewerKey) {
    return {
      authorized: false,
      reason: 'Cấu hình truy cập theo số điện thoại chưa sẵn sàng. Vui lòng liên hệ quản trị viên.',
    };
  }

  const editorKey =
    d.role === 'editor' && typeof d.editorKey === 'string' && d.editorKey
      ? d.editorKey
      : undefined;
  const role: AccountRole = editorKey ? 'editor' : 'viewer';

  return {
    authorized: true,
    account: {
      id: phoneHash,
      phone,
      fullName: `Truy cập SĐT (${maskPhoneNumber(phone)})`,
      role,
      unitName: String(d.unitName || 'Đảng ủy xã Hướng Lập'),
      active: true,
      authMethod: 'phone',
      viewerKey,
      ...(editorKey ? { editorKey } : {}),
      createdAt: tsToIso(d.createdAt),
      updatedAt: tsToIso(d.updatedAt),
    },
  };
}

export interface PhoneAccessLiveStatus {
  role: 'editor' | 'viewer';
  viewerKey: string;
  editorKey?: string;
  unitName?: string;
}

export function subscribePhoneAccessStatus(
  phoneHash: string,
  onRevoked: (reason: string) => void,
  onStatusChange?: (status: PhoneAccessLiveStatus) => void
): () => void {
  if (!phoneHash) return () => {};
  return onSnapshot(
    doc(db, 'phoneAccess', phoneHash),
    (snap) => {
      if (!snap.exists()) {
        onRevoked('Số điện thoại này đã bị quản trị viên thu hồi quyền truy cập.');
        return;
      }
      const d = snap.data();
      if (d.active !== true) {
        onRevoked('Số điện thoại này đã bị quản trị viên tạm khóa.');
        return;
      }
      const viewerKey = typeof d.viewerKey === 'string' ? d.viewerKey : '';
      const editorKey =
        d.role === 'editor' && typeof d.editorKey === 'string' && d.editorKey
          ? d.editorKey
          : undefined;
      onStatusChange?.({
        role: editorKey ? 'editor' : 'viewer',
        viewerKey,
        editorKey,
        unitName: typeof d.unitName === 'string' ? d.unitName : undefined,
      });
    },
    () => {
      // ignore transient listener error
    }
  );
}

async function ensureOwnerInRoster(owner: AdminAccount): Promise<void> {
  const rosterRef = doc(db, 'workspace', 'roster');
  const path = 'workspace/roster';
  try {
    const snap = await getDoc(rosterRef);
    const nowISO = new Date().toISOString();
    const ownerEntry: AdminAccount = {
      id: owner.inviteId || owner.id,
      uid: owner.uid,
      inviteId: owner.inviteId,
      linkedUid: owner.uid,
      email: owner.email,
      phone: owner.phone,
      fullName: owner.fullName,
      role: 'admin',
      unitName: owner.unitName,
      active: true,
      createdAt: owner.createdAt || nowISO,
      updatedAt: owner.updatedAt || nowISO,
    };

    if (!snap.exists()) {
      await setDoc(rosterRef, {
        accounts: [sanitizeForFirestore(ownerEntry)],
        updatedByUid: owner.uid || owner.id,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const list = Array.isArray(snap.data().accounts)
      ? (snap.data().accounts as AdminAccount[])
      : [];
    const hasOwner = list.some(
      (a) => (a.email || '').toLowerCase() === (owner.email || '').toLowerCase()
    );
    if (!hasOwner) {
      await setDoc(rosterRef, {
        accounts: [sanitizeForFirestore(ownerEntry), ...list].slice(0, 200),
        updatedByUid: owner.uid || owner.id,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface WorkspaceTasksState {
  tasks: Task[];
  vanban: VanBanDoc[];
  luuLuc: string;
}

export interface WorkspaceDriveState {
  driveUrl: string;
  customOverrides: Record<string, string>;
  discoveredFolders: DriveFolderInfo[];
  driveMappings: UnitDriveMapping[];
  scannedFiles: DriveScannedFile[];
  driveSummary: DriveSyncSummary | null;
}

export async function ensureInitialWorkspaceSeed(adminUid: string): Promise<void> {
  const tasksRef = doc(db, 'workspace', 'tasks');
  const socioRef = doc(db, 'workspace', 'socioEconomic');
  const nq57Ref = doc(db, 'workspace', 'nq57');
  const partyDevRef = doc(db, 'workspace', 'partyDevelopment');
  const publicInvRef = doc(db, 'workspace', 'publicInvestment');

  try {
    const [tasksSnap, socioSnap, nq57Snap, partyDevSnap, publicInvSnap] = await Promise.all([
      getDoc(tasksRef),
      getDoc(socioRef),
      getDoc(nq57Ref),
      getDoc(partyDevRef),
      getDoc(publicInvRef),
    ]);

    if (!tasksSnap.exists()) {
      let seedTasks: Task[] = [];
      let seedVanban: VanBanDoc[] = [];
      let luuLuc = new Date().toISOString();
      try {
        const res = await fetch(dataAssetUrl('du-lieu.json'));
        if (res.ok) {
          const parsed = (await res.json()) as {
            tasks?: Task[];
            vanban?: VanBanDoc[];
            luuLuc?: string;
          };
          if (Array.isArray(parsed.tasks)) seedTasks = parsed.tasks;
          if (Array.isArray(parsed.vanban)) seedVanban = parsed.vanban;
          if (typeof parsed.luuLuc === 'string' && parsed.luuLuc) luuLuc = parsed.luuLuc;
        }
      } catch {
        // ignore
      }
      await saveFirestoreTasks(adminUid, seedTasks, seedVanban, luuLuc);
    }

    if (!socioSnap.exists()) {
      await saveFirestoreSocioEconomic(adminUid, createDefaultSocioEconomicDataset());
    }

    if (!nq57Snap.exists()) {
      await saveFirestoreNq57(adminUid, createDefaultNq57Dataset());
    }

    if (!partyDevSnap.exists()) {
      await saveFirestorePartyDevelopment(adminUid, createDefaultPartyDevelopmentDataset());
    }

    if (!publicInvSnap.exists()) {
      await saveFirestorePublicInvestment(adminUid, createDefaultPublicInvestmentDataset());
    }

    await ensureViewerMirrorSync(adminUid);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'workspace');
  }
}

function timestampSeconds(val: unknown): number {
  if (!val || typeof val !== 'object') return 0;
  if ('seconds' in val && typeof (val as { seconds?: unknown }).seconds === 'number') {
    return (val as { seconds: number }).seconds;
  }
  return 0;
}

export function formatFirestoreSyncError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: unknown };
    if (parsed && typeof parsed.error === 'string' && parsed.error) {
      detail = parsed.error;
    }
  } catch {
    // not JSON
  }

  const lower = detail.toLowerCase();
  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return 'Hết hạn mức đọc/ghi miễn phí trong ngày của Firebase (Spark). Hệ thống sẽ tự mở lại vào ngày hôm sau.';
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'Bị từ chối quyền đồng bộ Firebase (tài khoản chưa được cấp quyền, phiên đã hết hạn hoặc bản web đang chạy mã cũ).';
  }
  if (lower.includes('the client is offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'Mất kết nối mạng tới máy chủ Firebase. Vui lòng kiểm tra Internet rồi tải lại trang.';
  }
  if (lower.includes('exceeds the maximum allowed size') || lower.includes('1048576') || lower.includes('too large')) {
    return 'Dung lượng dữ liệu vượt quá giới hạn 1 MB/tài liệu của Firestore. Vui lòng tách bớt nhiệm vụ hoặc tệp lớn.';
  }
  return detail || 'Lỗi đồng bộ dữ liệu Firebase.';
}

export async function ensureViewerMirrorSync(adminUid: string): Promise<void> {
  try {
    const viewerKey = await getOrEnsureViewerKey(adminUid);
    if (!viewerKey) return;

    const [
      wsTasksSnap,
      wsSocioSnap,
      wsNq57Snap,
      wsPartyDevSnap,
      wsPublicInvSnap,
      wsDriveSnap,
      wsPartyDriveSnap,
      wsRosterSnap,
      vTasksSnap,
      vSocioSnap,
      vNq57Snap,
      vPartyDevSnap,
      vPublicInvSnap,
      vDriveSnap,
      vPartyDriveSnap,
    ] = await Promise.all([
      getDoc(doc(db, 'workspace', 'tasks')),
      getDoc(doc(db, 'workspace', 'socioEconomic')),
      getDoc(doc(db, 'workspace', 'nq57')),
      getDoc(doc(db, 'workspace', 'partyDevelopment')),
      getDoc(doc(db, 'workspace', 'publicInvestment')),
      getDoc(doc(db, 'workspace', 'drive')),
      getDoc(doc(db, 'workspace', 'partyDrive')),
      getDoc(doc(db, 'workspace', 'roster')),
      getDoc(doc(db, 'viewerSpaces', viewerKey, 'docs', 'tasks')),
      getDoc(doc(db, 'viewerSpaces', viewerKey, 'docs', 'socioEconomic')),
      getDoc(doc(db, 'viewerSpaces', viewerKey, 'docs', 'nq57')),
      getDoc(doc(db, 'viewerSpaces', viewerKey, 'docs', 'partyDevelopment')),
      getDoc(doc(db, 'viewerSpaces', viewerKey, 'docs', 'publicInvestment')),
      getDoc(doc(db, 'viewerSpaces', viewerKey, 'docs', 'drive')),
      getDoc(doc(db, 'viewerSpaces', viewerKey, 'docs', 'partyDrive')),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;

    if (wsTasksSnap.exists()) {
      const d = wsTasksSnap.data();
      const wsTasksList = Array.isArray(d.tasks) ? d.tasks : [];
      const wsVanbanList = Array.isArray(d.vanban) ? d.vanban : [];
      const wsLuuLuc = String(d.luuLuc || '').slice(0, 64);

      const vd = vTasksSnap.exists() ? vTasksSnap.data() : null;
      const vTasksList = vd && Array.isArray(vd.tasks) ? vd.tasks : [];
      const vLuuLuc = vd ? String(vd.luuLuc || '') : '';
      const tasksNeedSync =
        !vTasksSnap.exists() ||
        vLuuLuc !== wsLuuLuc ||
        vTasksList.length !== wsTasksList.length ||
        timestampSeconds(d.updatedAt) > timestampSeconds(vd?.updatedAt);

      if (tasksNeedSync) {
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'tasks'), {
          tasks: sanitizeForFirestore(wsTasksList.slice(0, 1500)),
          vanban: sanitizeForFirestore(wsVanbanList.slice(0, 500)),
          luuLuc: (wsLuuLuc || new Date().toISOString()).slice(0, 64),
          updatedByUid: adminUid,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }
    }

    if (wsSocioSnap.exists()) {
      const d = wsSocioSnap.data();
      const wsRows = Array.isArray(d.rows) ? d.rows : [];
      const wsCapNhat = String(d.capNhatLuc || '').slice(0, 64);
      const vd = vSocioSnap.exists() ? vSocioSnap.data() : null;
      const vRows = vd && Array.isArray(vd.rows) ? vd.rows : [];
      const socioNeedSync =
        !vSocioSnap.exists() ||
        String(vd?.capNhatLuc || '') !== wsCapNhat ||
        vRows.length !== wsRows.length ||
        timestampSeconds(d.updatedAt) > timestampSeconds(vd?.updatedAt);

      if (socioNeedSync) {
        const socioPayload: Record<string, unknown> = {
          nam: typeof d.nam === 'number' ? Math.round(d.nam) : 2027,
          tieuDe: String(d.tieuDe || 'TỔNG HỢP CÁC CHỈ TIÊU PHÁT TRIỂN KINH TẾ - XÃ HỘI').slice(0, 260),
          capNhatLuc: (wsCapNhat || new Date().toISOString()).slice(0, 64),
          rows: sanitizeForFirestore(wsRows.slice(0, 500)),
          updatedByUid: adminUid,
          updatedAt: serverTimestamp(),
        };
        if (typeof d.tepNguon === 'string' && d.tepNguon) {
          socioPayload.tepNguon = d.tepNguon.slice(0, 200);
        }
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'socioEconomic'), socioPayload);
        hasWrites = true;
      }
    }

    if (wsNq57Snap.exists()) {
      const d = wsNq57Snap.data();
      const wsRows = Array.isArray(d.rows) ? d.rows : [];
      const wsCapNhat = String(d.capNhatLuc || '').slice(0, 64);
      const vd = vNq57Snap.exists() ? vNq57Snap.data() : null;
      const vRows = vd && Array.isArray(vd.rows) ? vd.rows : [];
      const nq57NeedSync =
        !vNq57Snap.exists() ||
        String(vd?.capNhatLuc || '') !== wsCapNhat ||
        vRows.length !== wsRows.length ||
        timestampSeconds(d.updatedAt) > timestampSeconds(vd?.updatedAt);

      if (nq57NeedSync) {
        const nq57Payload: Record<string, unknown> = {
          nam: typeof d.nam === 'number' ? Math.round(d.nam) : 2027,
          tieuDe: String(d.tieuDe || 'TỔNG HỢP CÁC CHỈ TIÊU THỰC HIỆN NGHỊ QUYẾT 57-NQ/TW').slice(0, 260),
          capNhatLuc: (wsCapNhat || new Date().toISOString()).slice(0, 64),
          rows: sanitizeForFirestore(wsRows.slice(0, 500)),
          updatedByUid: adminUid,
          updatedAt: serverTimestamp(),
        };
        if (typeof d.tepNguon === 'string' && d.tepNguon) {
          nq57Payload.tepNguon = d.tepNguon.slice(0, 200);
        }
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'nq57'), nq57Payload);
        hasWrites = true;
      }
    }

    if (wsPartyDevSnap.exists()) {
      const d = wsPartyDevSnap.data();
      const wsRows = Array.isArray(d.rows) ? d.rows : [];
      const wsCapNhat = String(d.capNhatLuc || '').slice(0, 64);
      const vd = vPartyDevSnap.exists() ? vPartyDevSnap.data() : null;
      const vRows = vd && Array.isArray(vd.rows) ? vd.rows : [];
      const partyDevNeedSync =
        !vPartyDevSnap.exists() ||
        String(vd?.capNhatLuc || '') !== wsCapNhat ||
        vRows.length !== wsRows.length ||
        timestampSeconds(d.updatedAt) > timestampSeconds(vd?.updatedAt);

      if (partyDevNeedSync) {
        const partyDevPayload: Record<string, unknown> = {
          nam: typeof d.nam === 'number' ? Math.round(d.nam) : 2027,
          tieuDe: String(d.tieuDe || 'TỔNG HỢP CHỈ TIÊU KẾT NẠP ĐẢNG VIÊN MỚI').slice(0, 260),
          capNhatLuc: (wsCapNhat || new Date().toISOString()).slice(0, 64),
          rows: sanitizeForFirestore(wsRows.slice(0, 500)),
          updatedByUid: adminUid,
          updatedAt: serverTimestamp(),
        };
        if (typeof d.tepNguon === 'string' && d.tepNguon) {
          partyDevPayload.tepNguon = d.tepNguon.slice(0, 200);
        }
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'partyDevelopment'), partyDevPayload);
        hasWrites = true;
      }
    }

    if (wsPublicInvSnap.exists()) {
      const d = wsPublicInvSnap.data();
      const wsRows = Array.isArray(d.rows) ? d.rows : [];
      const wsCapNhat = String(d.capNhatLuc || '').slice(0, 64);
      const vd = vPublicInvSnap.exists() ? vPublicInvSnap.data() : null;
      const vRows = vd && Array.isArray(vd.rows) ? vd.rows : [];
      const publicInvNeedSync =
        !vPublicInvSnap.exists() ||
        String(vd?.capNhatLuc || '') !== wsCapNhat ||
        vRows.length !== wsRows.length ||
        timestampSeconds(d.updatedAt) > timestampSeconds(vd?.updatedAt);

      if (publicInvNeedSync) {
        const publicInvPayload: Record<string, unknown> = {
          nam: typeof d.nam === 'number' ? Math.round(d.nam) : 2027,
          tieuDe: String(d.tieuDe || getDefaultPublicInvestmentTitle(2027)).slice(0, 260),
          capNhatLuc: (wsCapNhat || new Date().toISOString()).slice(0, 64),
          rows: sanitizeForFirestore(wsRows.slice(0, 500)),
          updatedByUid: adminUid,
          updatedAt: serverTimestamp(),
        };
        if (typeof d.tepNguon === 'string' && d.tepNguon) {
          publicInvPayload.tepNguon = d.tepNguon.slice(0, 200);
        }
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'publicInvestment'), publicInvPayload);
        hasWrites = true;
      }
    }

    if (wsDriveSnap.exists()) {
      const d = wsDriveSnap.data();
      const vd = vDriveSnap.exists() ? vDriveSnap.data() : null;
      const wsFilesCount = Array.isArray(d.scannedFiles) ? d.scannedFiles.length : 0;
      const vFilesCount = vd && Array.isArray(vd.scannedFiles) ? vd.scannedFiles.length : 0;
      const driveNeedSync =
        !vDriveSnap.exists() ||
        String(d.driveUrl || '') !== String(vd?.driveUrl || '') ||
        wsFilesCount !== vFilesCount ||
        timestampSeconds(d.updatedAt) > timestampSeconds(vd?.updatedAt);

      if (driveNeedSync) {
        const rawOverrides =
          d.customOverrides && typeof d.customOverrides === 'object'
            ? Object.fromEntries(
                Object.entries(d.customOverrides as Record<string, unknown>).slice(0, 100)
              )
            : {};
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'drive'), {
          driveUrl: String(d.driveUrl || DEFAULT_DRIVE_FOLDER).slice(0, 500),
          customOverrides: sanitizeForFirestore(rawOverrides),
          discoveredFolders: sanitizeForFirestore(
            (Array.isArray(d.discoveredFolders) ? d.discoveredFolders : []).slice(0, 300)
          ),
          driveMappings: sanitizeForFirestore(
            (Array.isArray(d.driveMappings) ? d.driveMappings : []).slice(0, 300)
          ),
          scannedFiles: sanitizeForFirestore(
            (Array.isArray(d.scannedFiles) ? d.scannedFiles : []).slice(0, 1500)
          ),
          driveSummary: sanitizeForFirestore(d.driveSummary ?? null),
          updatedByUid: adminUid,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }
    }

    if (wsPartyDriveSnap.exists()) {
      const d = wsPartyDriveSnap.data();
      const vd = vPartyDriveSnap.exists() ? vPartyDriveSnap.data() : null;
      const wsFilesCount = Array.isArray(d.scannedFiles) ? d.scannedFiles.length : 0;
      const vFilesCount = vd && Array.isArray(vd.scannedFiles) ? vd.scannedFiles.length : 0;
      const partyNeedSync =
        !vPartyDriveSnap.exists() ||
        String(d.driveUrl || '') !== String(vd?.driveUrl || '') ||
        wsFilesCount !== vFilesCount ||
        timestampSeconds(d.updatedAt) > timestampSeconds(vd?.updatedAt);

      if (partyNeedSync) {
        const rawOverrides =
          d.customOverrides && typeof d.customOverrides === 'object'
            ? Object.fromEntries(
                Object.entries(d.customOverrides as Record<string, unknown>).slice(0, 100)
              )
            : {};
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'partyDrive'), {
          driveUrl: String(d.driveUrl || DEFAULT_PARTY_DRIVE_FOLDER).slice(0, 500),
          customOverrides: sanitizeForFirestore(rawOverrides),
          discoveredFolders: sanitizeForFirestore(
            (Array.isArray(d.discoveredFolders) ? d.discoveredFolders : []).slice(0, 300)
          ),
          driveMappings: sanitizeForFirestore(
            (Array.isArray(d.driveMappings) ? d.driveMappings : []).slice(0, 300)
          ),
          scannedFiles: sanitizeForFirestore(
            (Array.isArray(d.scannedFiles) ? d.scannedFiles : []).slice(0, 1500)
          ),
          driveSummary: sanitizeForFirestore(d.driveSummary ?? null),
          updatedByUid: adminUid,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }
    }

    if (wsRosterSnap.exists()) {
      const accounts = Array.isArray(wsRosterSnap.data().accounts)
        ? (wsRosterSnap.data().accounts as AdminAccount[])
        : [];
      const hasAnyPhoneEditor = accounts.some(
        (acc) => acc.role === 'editor' && isValidVietnamesePhone(normalizePhoneNumber(acc.phone))
      );
      const editorKey = hasAnyPhoneEditor ? await getOrEnsureEditorKey(adminUid) : null;

      for (const acc of accounts) {
        const phone = normalizePhoneNumber(acc.phone);
        if (!isValidVietnamesePhone(phone)) continue;
        const phoneHash = await computePhoneHash(phone);
        const phoneRef = doc(db, 'phoneAccess', phoneHash);
        const phoneSnap = await getDoc(phoneRef);
        const unitName = String(acc.unitName || '').trim().slice(0, 120);
        const active = acc.active === true;
        const phoneRole: 'editor' | 'viewer' = acc.role === 'editor' ? 'editor' : 'viewer';
        const wantsEditorKey = phoneRole === 'editor' && active && Boolean(editorKey);

        if (!phoneSnap.exists()) {
          batch.set(phoneRef, {
            phoneHash,
            active,
            viewerKey,
            role: phoneRole,
            ...(wantsEditorKey && editorKey ? { editorKey } : {}),
            unitName,
            createdByUid: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          hasWrites = true;
        } else {
          const pd = phoneSnap.data();
          const currentEditorKey = typeof pd.editorKey === 'string' ? pd.editorKey : '';
          const desiredEditorKey = wantsEditorKey && editorKey ? editorKey : '';
          if (
            pd.active !== active ||
            pd.viewerKey !== viewerKey ||
            (pd.role || 'viewer') !== phoneRole ||
            currentEditorKey !== desiredEditorKey ||
            (pd.unitName || '') !== unitName
          ) {
            batch.update(phoneRef, {
              active,
              viewerKey,
              role: phoneRole,
              editorKey: desiredEditorKey ? desiredEditorKey : deleteField(),
              unitName,
              updatedAt: serverTimestamp(),
            });
            hasWrites = true;
          }
        }
      }
    }

    if (hasWrites) {
      await batch.commit();
    }
  } catch (err) {
    console.warn('Viewer mirror sync warning:', err);
  }
}

export function subscribeWorkspace(
  handlers: {
    onTasks: (state: WorkspaceTasksState) => void;
    onSocioEconomic: (dataset: SocioEconomicDataset) => void;
    onNq57?: (dataset: SocioEconomicDataset) => void;
    onPartyDevelopment?: (dataset: SocioEconomicDataset) => void;
    onPublicInvestment?: (dataset: PublicInvestmentDataset) => void;
    onDrive: (drive: WorkspaceDriveState) => void;
    onPartyDrive?: (drive: WorkspaceDriveState) => void;
    onError: (err: unknown) => void;
  },
  viewerKey?: string
): () => void {
  const tasksDocRef = viewerKey
    ? doc(db, 'viewerSpaces', viewerKey, 'docs', 'tasks')
    : doc(db, 'workspace', 'tasks');
  const socioDocRef = viewerKey
    ? doc(db, 'viewerSpaces', viewerKey, 'docs', 'socioEconomic')
    : doc(db, 'workspace', 'socioEconomic');
  const nq57DocRef = viewerKey
    ? doc(db, 'viewerSpaces', viewerKey, 'docs', 'nq57')
    : doc(db, 'workspace', 'nq57');
  const partyDevDocRef = viewerKey
    ? doc(db, 'viewerSpaces', viewerKey, 'docs', 'partyDevelopment')
    : doc(db, 'workspace', 'partyDevelopment');
  const publicInvDocRef = viewerKey
    ? doc(db, 'viewerSpaces', viewerKey, 'docs', 'publicInvestment')
    : doc(db, 'workspace', 'publicInvestment');
  const driveDocRef = viewerKey
    ? doc(db, 'viewerSpaces', viewerKey, 'docs', 'drive')
    : doc(db, 'workspace', 'drive');
  const partyDriveDocRef = viewerKey
    ? doc(db, 'viewerSpaces', viewerKey, 'docs', 'partyDrive')
    : doc(db, 'workspace', 'partyDrive');

  const tasksPath = viewerKey ? `viewerSpaces/${viewerKey}/docs/tasks` : 'workspace/tasks';
  const socioPath = viewerKey ? `viewerSpaces/${viewerKey}/docs/socioEconomic` : 'workspace/socioEconomic';
  const nq57Path = viewerKey ? `viewerSpaces/${viewerKey}/docs/nq57` : 'workspace/nq57';
  const partyDevPath = viewerKey
    ? `viewerSpaces/${viewerKey}/docs/partyDevelopment`
    : 'workspace/partyDevelopment';
  const publicInvPath = viewerKey
    ? `viewerSpaces/${viewerKey}/docs/publicInvestment`
    : 'workspace/publicInvestment';
  const drivePath = viewerKey ? `viewerSpaces/${viewerKey}/docs/drive` : 'workspace/drive';
  const partyDrivePath = viewerKey
    ? `viewerSpaces/${viewerKey}/docs/partyDrive`
    : 'workspace/partyDrive';

  const unsubTasks = onSnapshot(
    tasksDocRef,
    (snap) => {
      if (!snap.exists()) {
        handlers.onTasks({ tasks: [], vanban: [], luuLuc: '' });
        return;
      }
      const d = snap.data();
      handlers.onTasks({
        tasks: Array.isArray(d.tasks) ? (d.tasks as Task[]) : [],
        vanban: Array.isArray(d.vanban) ? (d.vanban as VanBanDoc[]) : [],
        luuLuc: typeof d.luuLuc === 'string' ? d.luuLuc : '',
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, tasksPath);
      } catch (wrapped) {
        handlers.onError(wrapped);
      }
    }
  );

  const unsubSocio = onSnapshot(
    socioDocRef,
    (snap) => {
      if (!snap.exists()) {
        handlers.onSocioEconomic(createDefaultSocioEconomicDataset());
        return;
      }
      handlers.onSocioEconomic(normalizeSocioEconomicDataset(snap.data()));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, socioPath);
      } catch (wrapped) {
        handlers.onError(wrapped);
      }
    }
  );

  const unsubNq57 = handlers.onNq57
    ? onSnapshot(
        nq57DocRef,
        (snap) => {
          if (!snap.exists()) {
            handlers.onNq57?.(createDefaultNq57Dataset());
            return;
          }
          handlers.onNq57?.(normalizeNq57Dataset(snap.data()));
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, nq57Path);
          } catch (wrapped) {
            handlers.onError(wrapped);
          }
        }
      )
    : () => {};

  const unsubPartyDev = handlers.onPartyDevelopment
    ? onSnapshot(
        partyDevDocRef,
        (snap) => {
          if (!snap.exists()) {
            handlers.onPartyDevelopment?.(createDefaultPartyDevelopmentDataset());
            return;
          }
          handlers.onPartyDevelopment?.(normalizePartyDevelopmentDataset(snap.data()));
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, partyDevPath);
          } catch (wrapped) {
            handlers.onError(wrapped);
          }
        }
      )
    : () => {};

  const unsubPublicInv = handlers.onPublicInvestment
    ? onSnapshot(
        publicInvDocRef,
        (snap) => {
          if (!snap.exists()) {
            handlers.onPublicInvestment?.(createDefaultPublicInvestmentDataset());
            return;
          }
          handlers.onPublicInvestment?.(normalizePublicInvestmentDataset(snap.data()));
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, publicInvPath);
          } catch (wrapped) {
            handlers.onError(wrapped);
          }
        }
      )
    : () => {};

  const unsubDrive = onSnapshot(
    driveDocRef,
    (snap) => {
      if (!snap.exists()) {
        handlers.onDrive({
          driveUrl: DEFAULT_DRIVE_FOLDER,
          customOverrides: {},
          discoveredFolders: [],
          driveMappings: [],
          scannedFiles: [],
          driveSummary: null,
        });
        return;
      }
      const d = snap.data();
      handlers.onDrive({
        driveUrl: typeof d.driveUrl === 'string' && d.driveUrl ? d.driveUrl : DEFAULT_DRIVE_FOLDER,
        customOverrides:
          d.customOverrides && typeof d.customOverrides === 'object'
            ? (d.customOverrides as Record<string, string>)
            : {},
        discoveredFolders: Array.isArray(d.discoveredFolders)
          ? (d.discoveredFolders as DriveFolderInfo[])
          : [],
        driveMappings: Array.isArray(d.driveMappings)
          ? (d.driveMappings as UnitDriveMapping[])
          : [],
        scannedFiles: Array.isArray(d.scannedFiles)
          ? (d.scannedFiles as DriveScannedFile[])
          : [],
        driveSummary: (d.driveSummary as DriveSyncSummary | null) || null,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, drivePath);
      } catch (wrapped) {
        handlers.onError(wrapped);
      }
    }
  );

  const unsubPartyDrive = handlers.onPartyDrive
    ? onSnapshot(
        partyDriveDocRef,
        (snap) => {
          if (!snap.exists()) {
            handlers.onPartyDrive?.({
              driveUrl: DEFAULT_PARTY_DRIVE_FOLDER,
              customOverrides: {},
              discoveredFolders: [],
              driveMappings: [],
              scannedFiles: [],
              driveSummary: null,
            });
            return;
          }
          const d = snap.data();
          handlers.onPartyDrive?.({
            driveUrl:
              typeof d.driveUrl === 'string' && d.driveUrl
                ? d.driveUrl
                : DEFAULT_PARTY_DRIVE_FOLDER,
            customOverrides:
              d.customOverrides && typeof d.customOverrides === 'object'
                ? (d.customOverrides as Record<string, string>)
                : {},
            discoveredFolders: Array.isArray(d.discoveredFolders)
              ? (d.discoveredFolders as DriveFolderInfo[])
              : [],
            driveMappings: Array.isArray(d.driveMappings)
              ? (d.driveMappings as UnitDriveMapping[])
              : [],
            scannedFiles: Array.isArray(d.scannedFiles)
              ? (d.scannedFiles as DriveScannedFile[])
              : [],
            driveSummary: (d.driveSummary as DriveSyncSummary | null) || null,
          });
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, partyDrivePath);
          } catch (wrapped) {
            handlers.onError(wrapped);
          }
        }
      )
    : () => {};

  return () => {
    unsubTasks();
    unsubSocio();
    unsubNq57();
    unsubPartyDev();
    unsubPublicInv();
    unsubDrive();
    unsubPartyDrive();
  };
}

export async function saveFirestoreTasks(
  writerInput: TaskWriterContext | string,
  tasks: Task[],
  vanban: VanBanDoc[] = [],
  luuLucValue?: string
): Promise<string> {
  const writer = normalizeTaskWriter(writerInput);
  const luuLuc = (luuLucValue || new Date().toISOString()).slice(0, 64);
  const path = 'workspace/tasks';
  try {
    const batch = writeBatch(db);
    let viewerKey: string | null = writer.viewerKey || null;
    let actorRefId = writer.uid;

    if (writer.authMethod === 'phone') {
      if (!writer.editorKey || !viewerKey) {
        throw new Error('Số điện thoại này chưa được phân quyền nhập nhiệm vụ.');
      }
      const proofId = generateProofId();
      actorRefId = proofId;
      batch.set(doc(db, 'editorSpaces', writer.editorKey, 'activity', proofId), {
        proofId,
        updatedAt: serverTimestamp(),
      });
    } else {
      viewerKey = await getOrEnsureViewerKey(writer.uid);
    }

    const payload = {
      tasks: sanitizeForFirestore(tasks.slice(0, 1500)),
      vanban: sanitizeForFirestore(vanban.slice(0, 500)),
      luuLuc,
      updatedByUid: actorRefId,
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'workspace', 'tasks'), payload);
    if (viewerKey) {
      batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'tasks'), payload);
    }
    await batch.commit();
    return luuLuc;
  } catch (err) {
    if (err instanceof Error && err.message.includes('chưa được phân quyền nhập nhiệm vụ')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function saveFirestoreIndicatorDoc(
  docId: 'socioEconomic' | 'nq57' | 'partyDevelopment',
  variant: IndicatorTabVariant,
  writerInput: TaskWriterContext | string,
  dataset: SocioEconomicDataset
): Promise<{ luuLuc: string; dataset: SocioEconomicDataset }> {
  const writer = normalizeTaskWriter(writerInput);
  const luuLuc = new Date().toISOString().slice(0, 64);
  const path = `workspace/${docId}`;
  const nam =
    typeof dataset.nam === 'number' && dataset.nam >= 2020 && dataset.nam <= 2050
      ? Math.round(dataset.nam)
      : 2027;
  const tieuDe = (dataset.tieuDe || getDefaultIndicatorTitle(nam, variant))
    .trim()
    .slice(0, 260);
  const rows = sanitizeForFirestore(dataset.rows.slice(0, 500));
  try {
    const batch = writeBatch(db);
    let viewerKey: string | null = writer.viewerKey || null;
    let actorRefId = writer.uid;

    if (writer.authMethod === 'phone') {
      if (!writer.editorKey || !viewerKey) {
        throw new Error('Số điện thoại này chưa được phân quyền nhập dữ liệu.');
      }
      const proofId = generateProofId();
      actorRefId = proofId;
      batch.set(doc(db, 'editorSpaces', writer.editorKey, 'activity', proofId), {
        proofId,
        updatedAt: serverTimestamp(),
      });
    } else {
      viewerKey = await getOrEnsureViewerKey(writer.uid);
    }

    const payload: Record<string, unknown> = {
      nam,
      tieuDe,
      capNhatLuc: luuLuc,
      rows,
      updatedByUid: actorRefId,
      updatedAt: serverTimestamp(),
    };
    if (dataset.tepNguon && dataset.tepNguon.trim()) {
      payload.tepNguon = dataset.tepNguon.trim().slice(0, 200);
    }

    batch.set(doc(db, 'workspace', docId), payload);
    if (viewerKey) {
      batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', docId), payload);
    }
    await batch.commit();
    return {
      luuLuc,
      dataset: {
        nam,
        tieuDe,
        capNhatLuc: luuLuc,
        ...(dataset.tepNguon ? { tepNguon: dataset.tepNguon.trim().slice(0, 200) } : {}),
        rows,
      },
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('chưa được phân quyền')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveFirestoreSocioEconomic(
  writerInput: TaskWriterContext | string,
  dataset: SocioEconomicDataset
): Promise<{ luuLuc: string; socioEconomic: SocioEconomicDataset }> {
  const res = await saveFirestoreIndicatorDoc('socioEconomic', 'ktxh', writerInput, dataset);
  return { luuLuc: res.luuLuc, socioEconomic: res.dataset };
}

export async function saveFirestoreNq57(
  writerInput: TaskWriterContext | string,
  dataset: SocioEconomicDataset
): Promise<{ luuLuc: string; nq57: SocioEconomicDataset }> {
  const res = await saveFirestoreIndicatorDoc('nq57', 'nq57', writerInput, dataset);
  return { luuLuc: res.luuLuc, nq57: res.dataset };
}

export async function saveFirestorePartyDevelopment(
  writerInput: TaskWriterContext | string,
  dataset: SocioEconomicDataset
): Promise<{ luuLuc: string; partyDevelopment: SocioEconomicDataset }> {
  const res = await saveFirestoreIndicatorDoc('partyDevelopment', 'dangvien', writerInput, dataset);
  return { luuLuc: res.luuLuc, partyDevelopment: res.dataset };
}

export async function saveFirestorePublicInvestment(
  writerInput: TaskWriterContext | string,
  dataset: PublicInvestmentDataset
): Promise<{ luuLuc: string; publicInvestment: PublicInvestmentDataset }> {
  const writer = normalizeTaskWriter(writerInput);
  const luuLuc = new Date().toISOString().slice(0, 64);
  const path = 'workspace/publicInvestment';
  const nam =
    typeof dataset.nam === 'number' && dataset.nam >= 2020 && dataset.nam <= 2050
      ? Math.round(dataset.nam)
      : 2027;
  const tieuDe = (dataset.tieuDe || getDefaultPublicInvestmentTitle(nam))
    .trim()
    .slice(0, 260);
  const rows = sanitizeForFirestore(dataset.rows.slice(0, 500));
  try {
    const batch = writeBatch(db);
    let viewerKey: string | null = writer.viewerKey || null;
    let actorRefId = writer.uid;

    if (writer.authMethod === 'phone') {
      if (!writer.editorKey || !viewerKey) {
        throw new Error('Số điện thoại này chưa được phân quyền nhập dữ liệu.');
      }
      const proofId = generateProofId();
      actorRefId = proofId;
      batch.set(doc(db, 'editorSpaces', writer.editorKey, 'activity', proofId), {
        proofId,
        updatedAt: serverTimestamp(),
      });
    } else {
      viewerKey = await getOrEnsureViewerKey(writer.uid);
    }

    const payload: Record<string, unknown> = {
      nam,
      tieuDe,
      capNhatLuc: luuLuc,
      rows,
      updatedByUid: actorRefId,
      updatedAt: serverTimestamp(),
    };
    if (dataset.tepNguon && dataset.tepNguon.trim()) {
      payload.tepNguon = dataset.tepNguon.trim().slice(0, 200);
    }

    batch.set(doc(db, 'workspace', 'publicInvestment'), payload);
    if (viewerKey) {
      batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'publicInvestment'), payload);
    }
    await batch.commit();
    return {
      luuLuc,
      publicInvestment: {
        nam,
        tieuDe,
        capNhatLuc: luuLuc,
        ...(dataset.tepNguon ? { tepNguon: dataset.tepNguon.trim().slice(0, 200) } : {}),
        rows,
      },
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('chưa được phân quyền')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveFirestoreDriveState(
  adminUid: string,
  state: Partial<WorkspaceDriveState> & {
    tasks?: Task[];
    vanban?: VanBanDoc[];
  }
): Promise<string> {
  const luuLuc = new Date().toISOString().slice(0, 64);
  const path = 'workspace/drive';
  try {
    const [existingDrive, viewerKey] = await Promise.all([
      getDoc(doc(db, 'workspace', 'drive')),
      getOrEnsureViewerKey(adminUid),
    ]);
    const prev = existingDrive.exists() ? existingDrive.data() : {};

    const rawOverrides =
      state.customOverrides ?? (prev.customOverrides as Record<string, string>) ?? {};
    const clampedOverrides = Object.fromEntries(
      Object.entries(rawOverrides).slice(0, 100)
    );

    const drivePayload = {
      driveUrl: String(state.driveUrl ?? prev.driveUrl ?? DEFAULT_DRIVE_FOLDER).slice(0, 500),
      customOverrides: sanitizeForFirestore(clampedOverrides),
      discoveredFolders: sanitizeForFirestore(
        (state.discoveredFolders ?? (prev.discoveredFolders as unknown[]) ?? []).slice(0, 300)
      ),
      driveMappings: sanitizeForFirestore(
        (state.driveMappings ?? (prev.driveMappings as unknown[]) ?? []).slice(0, 300)
      ),
      scannedFiles: sanitizeForFirestore(
        (state.scannedFiles ?? (prev.scannedFiles as unknown[]) ?? []).slice(0, 1500)
      ),
      driveSummary: sanitizeForFirestore(
        state.driveSummary !== undefined ? state.driveSummary : prev.driveSummary ?? null
      ),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'workspace', 'drive'), drivePayload);
    if (viewerKey) {
      batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'drive'), drivePayload);
    }

    if (Array.isArray(state.tasks)) {
      const tasksPayload = {
        tasks: sanitizeForFirestore(state.tasks.slice(0, 1500)),
        vanban: sanitizeForFirestore((state.vanban || []).slice(0, 500)),
        luuLuc,
        updatedByUid: adminUid,
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'workspace', 'tasks'), tasksPayload);
      if (viewerKey) {
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'tasks'), tasksPayload);
      }
    }

    await batch.commit();
    return luuLuc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveFirestorePartyDriveState(
  adminUid: string,
  state: Partial<WorkspaceDriveState> & {
    tasks?: Task[];
    vanban?: VanBanDoc[];
  }
): Promise<string> {
  const luuLuc = new Date().toISOString().slice(0, 64);
  const path = 'workspace/partyDrive';
  try {
    const [existingDrive, viewerKey] = await Promise.all([
      getDoc(doc(db, 'workspace', 'partyDrive')),
      getOrEnsureViewerKey(adminUid),
    ]);
    const prev = existingDrive.exists() ? existingDrive.data() : {};

    const rawOverrides =
      state.customOverrides ?? (prev.customOverrides as Record<string, string>) ?? {};
    const clampedOverrides = Object.fromEntries(
      Object.entries(rawOverrides).slice(0, 100)
    );

    const drivePayload = {
      driveUrl: String(state.driveUrl ?? prev.driveUrl ?? DEFAULT_PARTY_DRIVE_FOLDER).slice(0, 500),
      customOverrides: sanitizeForFirestore(clampedOverrides),
      discoveredFolders: sanitizeForFirestore(
        (state.discoveredFolders ?? (prev.discoveredFolders as unknown[]) ?? []).slice(0, 300)
      ),
      driveMappings: sanitizeForFirestore(
        (state.driveMappings ?? (prev.driveMappings as unknown[]) ?? []).slice(0, 300)
      ),
      scannedFiles: sanitizeForFirestore(
        (state.scannedFiles ?? (prev.scannedFiles as unknown[]) ?? []).slice(0, 1500)
      ),
      driveSummary: sanitizeForFirestore(
        state.driveSummary !== undefined ? state.driveSummary : prev.driveSummary ?? null
      ),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'workspace', 'partyDrive'), drivePayload);
    if (viewerKey) {
      batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'partyDrive'), drivePayload);
    }

    if (Array.isArray(state.tasks)) {
      const tasksPayload = {
        tasks: sanitizeForFirestore(state.tasks.slice(0, 1500)),
        vanban: sanitizeForFirestore((state.vanban || []).slice(0, 500)),
        luuLuc,
        updatedByUid: adminUid,
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'workspace', 'tasks'), tasksPayload);
      if (viewerKey) {
        batch.set(doc(db, 'viewerSpaces', viewerKey, 'docs', 'tasks'), tasksPayload);
      }
    }

    await batch.commit();
    return luuLuc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export function createDefaultCommuneDataset(): CommuneDataset {
  const ds: CommuneDataset['ds'] = {};
  const rows = DEFAULT_COMMUNE_UNIT_DEFS.map((u, idx) => {
    ds[u.xa] = { ht: [], tre: [], dth: [], qh: [] };
    return {
      hang: idx + 1,
      xa: u.xa,
      loai: u.loai,
      giao: 0,
      ht: 0,
      ht_tre: 0,
      dth: 0,
      qh: 0,
      tl: 0,
      diem: 0,
      qh_ngay: 0,
      tre_ngay: 0,
      xep_loai: '',
    };
  });
  return {
    moc: '',
    rows,
    nv: {},
    ds,
  };
}

export function createDefaultPartyOrgDataset(): CommuneDataset {
  const ds: CommuneDataset['ds'] = {};
  const rows = PARTY_ORG_DEFS.map((u, idx) => {
    ds[u.xa] = { ht: [], tre: [], dth: [], qh: [] };
    return {
      hang: idx + 1,
      xa: u.xa,
      loai: u.loai,
      giao: 0,
      ht: 0,
      ht_tre: 0,
      dth: 0,
      qh: 0,
      tl: 0,
      diem: 0,
      qh_ngay: 0,
      tre_ngay: 0,
      xep_loai: '',
    };
  });
  return {
    moc: '',
    rows,
    nv: {},
    ds,
  };
}

export async function loadCommuneSeedData(): Promise<CommuneDataset> {
  try {
    const res = await fetch(dataAssetUrl('xh-du-lieu.json'));
    if (res.ok) {
      const parsed = (await res.json()) as Partial<CommuneDataset> | null;
      if (parsed && Array.isArray(parsed.rows) && parsed.rows.length > 0) {
        const existingNames = new Set(parsed.rows.map((r) => r.xa));
        const mergedRows = [...parsed.rows];
        const mergedDs = parsed.ds && typeof parsed.ds === 'object' ? { ...parsed.ds } : {};
        for (const def of DEFAULT_COMMUNE_UNIT_DEFS) {
          if (!existingNames.has(def.xa)) {
            mergedRows.push({
              hang: mergedRows.length + 1,
              xa: def.xa,
              loai: def.loai,
              giao: 0,
              ht: 0,
              ht_tre: 0,
              dth: 0,
              qh: 0,
              tl: 0,
              diem: 0,
              qh_ngay: 0,
              tre_ngay: 0,
              xep_loai: '',
            });
            if (!mergedDs[def.xa]) {
              mergedDs[def.xa] = { ht: [], tre: [], dth: [], qh: [] };
            }
          }
        }
        return {
          moc: typeof parsed.moc === 'string' ? parsed.moc : '',
          rows: mergedRows,
          nv: parsed.nv && typeof parsed.nv === 'object' ? parsed.nv : {},
          ds: mergedDs,
        };
      }
    }
  } catch {
    // ignore and return synchronous default
  }
  return createDefaultCommuneDataset();
}

export function subscribeRoster(
  onRoster: (accounts: AdminAccount[]) => void,
  onError: (err: unknown) => void
): () => void {
  return onSnapshot(
    doc(db, 'workspace', 'roster'),
    (snap) => {
      if (!snap.exists()) {
        onRoster([]);
        return;
      }
      const list = Array.isArray(snap.data().accounts)
        ? (snap.data().accounts as AdminAccount[])
        : [];
      onRoster(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'workspace/roster');
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export async function createFirestoreAccountInvite(
  adminUid: string,
  input: {
    email?: string;
    fullName: string;
    phone?: string;
    role: AccountRole;
    unitName: string;
  }
): Promise<AdminAccount> {
  const email = (input.email || '').trim().toLowerCase().slice(0, 200);
  const phone = normalizePhoneNumber(input.phone || '').slice(0, 30);

  if (!email && !phone) {
    throw new Error('Vui lòng nhập ít nhất Số điện thoại hoặc Email Google để cấp quyền truy cập.');
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Email Google không hợp lệ (ví dụ: canbo@gmail.com).');
  }
  if (phone && !isValidVietnamesePhone(phone)) {
    throw new Error('Số điện thoại không hợp lệ (ví dụ: 0912345678).');
  }

  const fullName = input.fullName.trim().slice(0, 120);
  if (fullName.length < 2) {
    throw new Error('Họ và tên phải có ít nhất 2 ký tự.');
  }

  if (!email && input.role === 'admin') {
    throw new Error(
      'Tài khoản Quản trị viên cần có Email Google để xác thực. Với số điện thoại không dùng Gmail, vui lòng chọn quyền Chỉ xem hoặc Nhập nhiệm vụ.'
    );
  }

  const unitName = input.unitName.trim().slice(0, 120);
  const role: AccountRole =
    email && input.role === 'admin'
      ? 'admin'
      : input.role === 'editor'
        ? 'editor'
        : 'viewer';
  const inviteId = email
    ? await computeInviteId(email)
    : `ph_${(await computePhoneHash(phone)).slice(0, 60)}`;

  const inviteRef = doc(db, 'accountInvites', inviteId);
  const rosterRef = doc(db, 'workspace', 'roster');

  try {
    const [existingInvite, rosterSnap] = await Promise.all([
      getDoc(inviteRef),
      getDoc(rosterRef),
    ]);
    if (existingInvite.exists()) {
      throw new Error(
        email
          ? `Email ${email} đã có trong danh sách tài khoản.`
          : `Số điện thoại ${phone} đã có trong danh sách tài khoản.`
      );
    }

    const currentRoster = rosterSnap.exists() && Array.isArray(rosterSnap.data().accounts)
      ? (rosterSnap.data().accounts as AdminAccount[])
      : [];

    if (phone && currentRoster.some((a) => normalizePhoneNumber(a.phone) === phone)) {
      throw new Error(`Số điện thoại ${phone} đã được cấp quyền cho một tài khoản khác.`);
    }
    if (email && currentRoster.some((a) => (a.email || '').toLowerCase() === email)) {
      throw new Error(`Email ${email} đã có trong danh sách tài khoản.`);
    }

    const nowISO = new Date().toISOString();
    const newAccount: AdminAccount = {
      id: inviteId,
      inviteId,
      ...(email ? { email } : {}),
      phone,
      fullName,
      role,
      unitName,
      active: true,
      createdAt: nowISO,
      updatedAt: nowISO,
    };

    const batch = writeBatch(db);
    batch.set(inviteRef, {
      inviteId,
      email,
      fullName,
      phone,
      unitName,
      role,
      active: true,
      linkedUid: '',
      createdByUid: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(rosterRef, {
      accounts: [...currentRoster, sanitizeForFirestore(newAccount)].slice(0, 200),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });

    if (phone) {
      const [phoneHash, viewerKey, editorKey] = await Promise.all([
        computePhoneHash(phone),
        getOrEnsureViewerKey(adminUid),
        role === 'editor' ? getOrEnsureEditorKey(adminUid) : Promise.resolve(null),
      ]);
      if (viewerKey) {
        const phoneRef = doc(db, 'phoneAccess', phoneHash);
        const phoneSnap = await getDoc(phoneRef);
        const phoneRole: 'editor' | 'viewer' = role === 'editor' ? 'editor' : 'viewer';
        if (phoneSnap.exists()) {
          batch.update(phoneRef, {
            active: true,
            viewerKey,
            role: phoneRole,
            editorKey: editorKey ? editorKey : deleteField(),
            unitName,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(phoneRef, {
            phoneHash,
            active: true,
            viewerKey,
            role: phoneRole,
            ...(editorKey ? { editorKey } : {}),
            unitName,
            createdByUid: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
    return newAccount;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('đã có trong danh sách') ||
        err.message.includes('đã được cấp quyền'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `accountInvites/${inviteId}`);
  }
}

async function applyEditorKeyRotation(
  batch: ReturnType<typeof writeBatch>,
  adminUid: string,
  remainingAccounts: AdminAccount[],
  excludePhoneHash?: string
): Promise<string> {
  const nextEditorKey = generateCapabilityKey('ek_');
  cachedEditorKey = nextEditorKey;
  batch.set(doc(db, 'workspace', 'editorConfig'), {
    editorKey: nextEditorKey,
    enabled: true,
    updatedByUid: adminUid,
    updatedAt: serverTimestamp(),
  });
  for (const acc of remainingAccounts) {
    if (acc.role !== 'editor' || acc.active !== true) continue;
    const p = normalizePhoneNumber(acc.phone);
    if (!isValidVietnamesePhone(p)) continue;
    const hash = await computePhoneHash(p);
    if (excludePhoneHash && hash === excludePhoneHash) continue;
    const pRef = doc(db, 'phoneAccess', hash);
    const pSnap = await getDoc(pRef);
    if (pSnap.exists()) {
      batch.update(pRef, {
        editorKey: nextEditorKey,
        updatedAt: serverTimestamp(),
      });
    }
  }
  return nextEditorKey;
}

export async function updateFirestoreAccount(
  adminUid: string,
  target: AdminAccount,
  patch: {
    role?: AccountRole;
    active?: boolean;
    fullName?: string;
    phone?: string;
    unitName?: string;
  }
): Promise<AdminAccount> {
  const email = (target.email || '').trim().toLowerCase();
  if (
    email === OWNER_ADMIN_EMAIL.toLowerCase() &&
    (patch.role === 'viewer' || patch.role === 'editor' || patch.active === false)
  ) {
    throw new Error('Không thể hạ quyền hoặc khóa tài khoản quản trị gốc của hệ thống.');
  }
  if (!email && patch.role === 'admin') {
    throw new Error(
      'Tài khoản chỉ dùng Số điện thoại không thể nâng lên Quản trị viên (cần có Email Google).'
    );
  }

  const inviteId = target.inviteId || target.id;
  const inviteRef = doc(db, 'accountInvites', inviteId);
  const rosterRef = doc(db, 'workspace', 'roster');

  try {
    const [inviteSnap, rosterSnap] = await Promise.all([
      getDoc(inviteRef),
      getDoc(rosterRef),
    ]);

    const linkedUid =
      target.linkedUid ||
      target.uid ||
      (inviteSnap.exists() ? String(inviteSnap.data().linkedUid || '') : '');

    const nextRole: AccountRole =
      patch.role === 'admin'
        ? email
          ? 'admin'
          : 'viewer'
        : patch.role === 'editor' || patch.role === 'viewer'
          ? patch.role
          : target.role;
    const nextActive = typeof patch.active === 'boolean' ? patch.active : target.active;
    const nextFullName = (patch.fullName ?? target.fullName).trim().slice(0, 120);
    const nextPhone = normalizePhoneNumber(patch.phone ?? target.phone).slice(0, 30);
    const nextUnit = (patch.unitName ?? target.unitName).trim().slice(0, 120);
    const nowISO = new Date().toISOString();

    const updatedAccount: AdminAccount = {
      ...target,
      id: inviteId,
      inviteId,
      linkedUid: linkedUid || undefined,
      fullName: nextFullName,
      phone: nextPhone,
      unitName: nextUnit,
      role: nextRole,
      active: nextActive,
      updatedAt: nowISO,
    };

    const currentRoster =
      rosterSnap.exists() && Array.isArray(rosterSnap.data().accounts)
        ? (rosterSnap.data().accounts as AdminAccount[])
        : [];
    const nextRoster = currentRoster.map((item) =>
      item.id === target.id || item.inviteId === inviteId || (email && item.email === email)
        ? sanitizeForFirestore(updatedAccount)
        : item
    );

    const batch = writeBatch(db);
    if (inviteSnap.exists()) {
      batch.update(inviteRef, {
        fullName: nextFullName,
        phone: nextPhone,
        unitName: nextUnit,
        role: nextRole,
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
    }

    if (linkedUid) {
      const userRef = doc(db, 'users', linkedUid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        batch.update(userRef, {
          fullName: nextFullName,
          phone: nextPhone,
          unitName: nextUnit,
          role: nextRole,
          active: nextActive,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const oldPhone = normalizePhoneNumber(target.phone);
    const wasActivePhoneEditor =
      target.role === 'editor' && target.active === true && isValidVietnamesePhone(oldPhone);
    const willBeActivePhoneEditor =
      nextRole === 'editor' && nextActive === true && isValidVietnamesePhone(nextPhone);
    const shouldRotateEditorKey =
      wasActivePhoneEditor && (!willBeActivePhoneEditor || oldPhone !== nextPhone);

    const nextPhoneHash = isValidVietnamesePhone(nextPhone)
      ? await computePhoneHash(nextPhone)
      : '';

    let activeEditorKey: string | null = null;
    if (shouldRotateEditorKey) {
      activeEditorKey = await applyEditorKeyRotation(
        batch,
        adminUid,
        nextRoster,
        nextPhoneHash || undefined
      );
    } else if (willBeActivePhoneEditor) {
      activeEditorKey = await getOrEnsureEditorKey(adminUid);
    }

    if (isValidVietnamesePhone(oldPhone) && oldPhone !== nextPhone) {
      const oldHash = await computePhoneHash(oldPhone);
      batch.delete(doc(db, 'phoneAccess', oldHash));
    }
    if (nextPhoneHash) {
      const viewerKey = await getOrEnsureViewerKey(adminUid);
      if (viewerKey) {
        const phoneRef = doc(db, 'phoneAccess', nextPhoneHash);
        const phoneSnap = await getDoc(phoneRef);
        const phoneRole: 'editor' | 'viewer' = nextRole === 'editor' ? 'editor' : 'viewer';
        if (phoneSnap.exists()) {
          batch.update(phoneRef, {
            active: nextActive,
            viewerKey,
            role: phoneRole,
            editorKey:
              willBeActivePhoneEditor && activeEditorKey ? activeEditorKey : deleteField(),
            unitName: nextUnit,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(phoneRef, {
            phoneHash: nextPhoneHash,
            active: nextActive,
            viewerKey,
            role: phoneRole,
            ...(willBeActivePhoneEditor && activeEditorKey ? { editorKey: activeEditorKey } : {}),
            unitName: nextUnit,
            createdByUid: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    batch.set(rosterRef, {
      accounts: nextRoster.slice(0, 200),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return updatedAccount;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `accountInvites/${inviteId}`);
  }
}

export async function deleteFirestoreAccount(
  adminUid: string,
  target: AdminAccount
): Promise<void> {
  const email = (target.email || '').trim().toLowerCase();
  if (email === OWNER_ADMIN_EMAIL.toLowerCase()) {
    throw new Error('Không thể xóa tài khoản quản trị gốc của hệ thống.');
  }

  const inviteId = target.inviteId || target.id;
  const inviteRef = doc(db, 'accountInvites', inviteId);
  const rosterRef = doc(db, 'workspace', 'roster');

  try {
    const [inviteSnap, rosterSnap] = await Promise.all([
      getDoc(inviteRef),
      getDoc(rosterRef),
    ]);
    const linkedUid =
      target.linkedUid ||
      target.uid ||
      (inviteSnap.exists() ? String(inviteSnap.data().linkedUid || '') : '');

    if (linkedUid && linkedUid === adminUid) {
      throw new Error('Không thể tự xóa tài khoản đang đăng nhập.');
    }

    const batch = writeBatch(db);
    if (inviteSnap.exists()) {
      batch.delete(inviteRef);
    }
    if (linkedUid) {
      const userRef = doc(db, 'users', linkedUid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        batch.delete(userRef);
      }
    }

    const phone = normalizePhoneNumber(target.phone);
    let deletedPhoneHash: string | undefined;
    if (isValidVietnamesePhone(phone)) {
      deletedPhoneHash = await computePhoneHash(phone);
      batch.delete(doc(db, 'phoneAccess', deletedPhoneHash));
    }

    const currentRoster =
      rosterSnap.exists() && Array.isArray(rosterSnap.data().accounts)
        ? (rosterSnap.data().accounts as AdminAccount[])
        : [];
    const nextRoster = currentRoster.filter(
      (item) =>
        item.id !== target.id &&
        item.inviteId !== inviteId &&
        (!email || (item.email || '').toLowerCase() !== email)
    );

    if (target.role === 'editor' && target.active === true && deletedPhoneHash) {
      await applyEditorKeyRotation(batch, adminUid, nextRoster, deletedPhoneHash);
    }

    batch.set(rosterRef, {
      accounts: nextRoster.slice(0, 200),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    if (err instanceof Error && err.message.includes('Không thể tự xóa')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.DELETE, `accountInvites/${inviteId}`);
  }
}

export const MAX_TASK_FILE_BYTES = 700 * 1024; // Ngưỡng lưu gọn trong 1 tài liệu Firestore; tệp lớn hơn tự động chia gói không giới hạn
const TASK_FILE_CHUNK_BYTES = 540 * 1024; // 552,960 bytes (chia hết cho 3 -> base64 không bị đệm giữa các gói, ~737 KB < 1 MiB)
const TASK_FILE_CHUNKS_PER_BATCH = 6; // ~4.4 MB/batch < 10 MiB giới hạn batch Firestore
const TASK_FILE_MAX_CHUNKS = 20000;

export interface TaskAssignmentFileData extends TaskAssignmentFileMeta {
  dataBase64: string;
  taskId?: string;
}

const taskFileCache = new Map<string, TaskAssignmentFileData>();

function setCachedTaskFile(fileId: string, record: TaskAssignmentFileData): void {
  if (record.size > 25 * 1024 * 1024) return;
  if (taskFileCache.size >= 8) {
    const oldestKey = taskFileCache.keys().next().value;
    if (oldestKey) taskFileCache.delete(oldestKey);
  }
  taskFileCache.set(fileId, record);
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

export function inferTaskFileMime(file: File): string {
  const raw = (file.type || '').trim().toLowerCase();
  if (raw) return raw.slice(0, 160);
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'docx') {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (ext === 'doc') return 'application/msword';
  if (ext === 'xlsx') {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (ext === 'csv') return 'text/csv';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'txt') return 'text/plain';
  return 'application/octet-stream';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round((bytes / 1024) * 10) / 10} KB`;
  return `${Math.round((bytes / (1024 * 1024)) * 100) / 100} MB`;
}

export async function uploadTaskAssignmentFile(
  writerInput: TaskWriterContext | string,
  file: File,
  taskId?: string,
  onProgress?: (percent: number) => void
): Promise<TaskAssignmentFileMeta> {
  const writer = normalizeTaskWriter(writerInput);
  if (!file || file.size <= 0) {
    throw new Error('Tệp văn bản giao nhiệm vụ trống hoặc không hợp lệ.');
  }

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const size = bytes.byteLength;
  const fileId = `tf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const name = file.name.trim().slice(0, 240) || 'van-ban-giao';
  const mimeType = inferTaskFileMime(file);
  const uploadedAt = new Date().toISOString();
  const path = `taskFiles/${fileId}`;

  try {
    let actorRefId = writer.uid;
    let proofIdToWrite: string | null = null;

    if (writer.authMethod === 'phone') {
      if (!writer.editorKey || !writer.viewerKey) {
        throw new Error('Số điện thoại này chưa được phân quyền nhập nhiệm vụ.');
      }
      proofIdToWrite = generateProofId();
      actorRefId = proofIdToWrite;
    }

    if (size <= MAX_TASK_FILE_BYTES) {
      const dataBase64 = bytesToBase64(bytes);
      if (!dataBase64 || dataBase64.length > 1000000) {
        throw new Error('Dung lượng mã hóa của tệp vượt quá giới hạn 1 tài liệu Firestore.');
      }

      const batch = writeBatch(db);
      if (proofIdToWrite && writer.editorKey) {
        batch.set(doc(db, 'editorSpaces', writer.editorKey, 'activity', proofIdToWrite), {
          proofId: proofIdToWrite,
          updatedAt: serverTimestamp(),
        });
      }
      const payload: Record<string, unknown> = {
        fileId,
        name,
        mimeType,
        size,
        dataBase64,
        createdByUid: actorRefId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (taskId) {
        payload.taskId = taskId.slice(0, 128);
      }

      batch.set(doc(db, 'taskFiles', fileId), payload);
      await batch.commit();
      onProgress?.(100);

      setCachedTaskFile(fileId, {
        id: fileId,
        name,
        mimeType,
        size,
        uploadedAt,
        dataBase64,
        taskId,
      });

      return {
        id: fileId,
        name,
        mimeType,
        size,
        uploadedAt,
      };
    }

    // Large file: split into ~540 KB chunks in /taskFiles/{fileId}/chunks/{cN}
    const chunkCount = Math.ceil(size / TASK_FILE_CHUNK_BYTES);
    if (chunkCount > TASK_FILE_MAX_CHUNKS) {
      throw new Error('Tệp quá lớn vượt quá khả năng xử lý của trình duyệt.');
    }

    const base64Chunks: string[] = [];
    const firstBatchEnd = Math.min(chunkCount, TASK_FILE_CHUNKS_PER_BATCH);

    const firstBatch = writeBatch(db);
    if (proofIdToWrite && writer.editorKey) {
      firstBatch.set(doc(db, 'editorSpaces', writer.editorKey, 'activity', proofIdToWrite), {
        proofId: proofIdToWrite,
        updatedAt: serverTimestamp(),
      });
    }

    const manifestPayload: Record<string, unknown> = {
      fileId,
      name,
      mimeType,
      size,
      dataBase64: '',
      chunkCount,
      createdByUid: actorRefId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (taskId) {
      manifestPayload.taskId = taskId.slice(0, 128);
    }
    firstBatch.set(doc(db, 'taskFiles', fileId), manifestPayload);

    for (let i = 0; i < firstBatchEnd; i++) {
      const start = i * TASK_FILE_CHUNK_BYTES;
      const end = Math.min(size, start + TASK_FILE_CHUNK_BYTES);
      const chunkBase64 = bytesToBase64(bytes.subarray(start, end));
      base64Chunks.push(chunkBase64);
      const chunkId = `c${i}`;
      firstBatch.set(doc(db, 'taskFiles', fileId, 'chunks', chunkId), {
        fileId,
        chunkId,
        index: i,
        dataBase64: chunkBase64,
        createdByUid: actorRefId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await firstBatch.commit();
    onProgress?.(Math.round((firstBatchEnd / chunkCount) * 100));

    for (let batchStart = firstBatchEnd; batchStart < chunkCount; batchStart += TASK_FILE_CHUNKS_PER_BATCH) {
      const batchEnd = Math.min(chunkCount, batchStart + TASK_FILE_CHUNKS_PER_BATCH);
      const chunkBatch = writeBatch(db);
      for (let i = batchStart; i < batchEnd; i++) {
        const start = i * TASK_FILE_CHUNK_BYTES;
        const end = Math.min(size, start + TASK_FILE_CHUNK_BYTES);
        const chunkBase64 = bytesToBase64(bytes.subarray(start, end));
        base64Chunks.push(chunkBase64);
        const chunkId = `c${i}`;
        chunkBatch.set(doc(db, 'taskFiles', fileId, 'chunks', chunkId), {
          fileId,
          chunkId,
          index: i,
          dataBase64: chunkBase64,
          createdByUid: actorRefId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await chunkBatch.commit();
      onProgress?.(Math.round((batchEnd / chunkCount) * 100));
    }

    setCachedTaskFile(fileId, {
      id: fileId,
      name,
      mimeType,
      size,
      uploadedAt,
      dataBase64: base64Chunks.join(''),
      taskId,
    });

    return {
      id: fileId,
      name,
      mimeType,
      size,
      uploadedAt,
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('chưa được phân quyền nhập nhiệm vụ')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function getTaskAssignmentFile(
  meta: TaskAssignmentFileMeta,
  viewerKey?: string,
  onProgress?: (percent: number) => void
): Promise<TaskAssignmentFileData> {
  const cached = taskFileCache.get(meta.id);
  if (cached) {
    onProgress?.(100);
    return cached;
  }

  const primaryRef = doc(db, 'taskFiles', meta.id);
  const primaryPath = `taskFiles/${meta.id}`;
  try {
    let snap = await getDoc(primaryRef);
    let resolvedFileRoot: 'primary' | 'mirror' = 'primary';

    if (!snap.exists() && viewerKey) {
      const mirrorSnap = await getDoc(doc(db, 'viewerSpaces', viewerKey, 'taskFiles', meta.id));
      if (mirrorSnap.exists()) {
        snap = mirrorSnap;
        resolvedFileRoot = 'mirror';
      }
    }

    if (!snap.exists()) {
      throw new Error(`Không tìm thấy tệp "${meta.name}" trên kho lưu trữ Firebase.`);
    }

    const d = snap.data();
    const chunkCount =
      typeof d.chunkCount === 'number' && Number.isFinite(d.chunkCount) && d.chunkCount > 0
        ? Math.floor(d.chunkCount)
        : 0;

    let dataBase64 = String(d.dataBase64 || '');
    if (chunkCount > 0) {
      const parts: string[] = new Array<string>(chunkCount);
      const parallelWindow = 6;
      for (let start = 0; start < chunkCount; start += parallelWindow) {
        const end = Math.min(chunkCount, start + parallelWindow);
        const batchIndices: number[] = [];
        for (let i = start; i < end; i++) batchIndices.push(i);
        const chunkSnaps = await Promise.all(
          batchIndices.map((idx) =>
            resolvedFileRoot === 'mirror' && viewerKey
              ? getDoc(doc(db, 'viewerSpaces', viewerKey, 'taskFiles', meta.id, 'chunks', `c${idx}`))
              : getDoc(doc(db, 'taskFiles', meta.id, 'chunks', `c${idx}`))
          )
        );
        for (let j = 0; j < batchIndices.length; j++) {
          const idx = batchIndices[j];
          const cSnap = chunkSnaps[j];
          if (!cSnap.exists()) {
            throw new Error(`Thiếu gói dữ liệu #${idx + 1} của tệp "${meta.name}" trên Firebase.`);
          }
          parts[idx] = String(cSnap.data().dataBase64 || '');
        }
        onProgress?.(Math.round((end / chunkCount) * 100));
      }
      dataBase64 = parts.join('');
    } else {
      onProgress?.(100);
    }

    const record: TaskAssignmentFileData = {
      id: String(d.fileId || meta.id),
      name: String(d.name || meta.name),
      mimeType: String(d.mimeType || meta.mimeType),
      size: Number(d.size || meta.size || 0),
      uploadedAt: tsToIso(d.updatedAt || d.createdAt || meta.uploadedAt),
      dataBase64,
      taskId: typeof d.taskId === 'string' ? d.taskId : undefined,
    };
    setCachedTaskFile(meta.id, record);
    return record;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('Không tìm thấy tệp') || err.message.includes('Thiếu gói dữ liệu'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, primaryPath);
  }
}

export async function deleteTaskAssignmentFile(fileId: string): Promise<void> {
  if (!fileId) return;
  taskFileCache.delete(fileId);
  try {
    const ref = doc(db, 'taskFiles', fileId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const d = snap.data();
      const chunkCount =
        typeof d.chunkCount === 'number' && Number.isFinite(d.chunkCount) && d.chunkCount > 0
          ? Math.floor(d.chunkCount)
          : 0;
      if (chunkCount > 0) {
        const parallelWindow = 10;
        for (let start = 0; start < chunkCount; start += parallelWindow) {
          const end = Math.min(chunkCount, start + parallelWindow);
          const promises: Promise<void>[] = [];
          for (let i = start; i < end; i++) {
            promises.push(deleteDoc(doc(db, 'taskFiles', fileId, 'chunks', `c${i}`)));
          }
          await Promise.all(promises);
        }
      }
      await deleteDoc(ref);
    }
    if (cachedViewerKey) {
      await deleteDoc(doc(db, 'viewerSpaces', cachedViewerKey, 'taskFiles', fileId));
    }
  } catch {
    // non-fatal cleanup error
  }
}


