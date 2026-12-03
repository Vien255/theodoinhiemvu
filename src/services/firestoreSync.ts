import type { User } from 'firebase/auth';
import {
  deleteDoc,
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
  SocioEconomicDataset,
  Task,
  TaskAssignmentFileMeta,
  UnitDriveMapping,
  VanBanDoc,
} from '../types/mission';
import { createDefaultSocioEconomicDataset, normalizeSocioEconomicDataset } from '../utils/socioEconomic';
import {
  db,
  handleFirestoreError,
  OperationType,
  OWNER_ADMIN_EMAIL,
} from './firebaseClient';

const DEFAULT_DRIVE_FOLDER =
  'https://drive.google.com/drive/folders/1smkgJn6tyCEofjvdfMqsdm7R31PlaU6a?usp=sharing';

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

  const assignedRole: AccountRole = invite.role === 'admin' ? 'admin' : 'viewer';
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
      createdAt: tsToIso(invite.createdAt),
      updatedAt: tsToIso(invite.updatedAt),
    },
  };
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

  try {
    const [tasksSnap, socioSnap] = await Promise.all([
      getDoc(tasksRef),
      getDoc(socioRef),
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
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'workspace');
  }
}

export function subscribeWorkspace(handlers: {
  onTasks: (state: WorkspaceTasksState) => void;
  onSocioEconomic: (dataset: SocioEconomicDataset) => void;
  onDrive: (drive: WorkspaceDriveState) => void;
  onError: (err: unknown) => void;
}): () => void {
  const unsubTasks = onSnapshot(
    doc(db, 'workspace', 'tasks'),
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
        handleFirestoreError(error, OperationType.GET, 'workspace/tasks');
      } catch (wrapped) {
        handlers.onError(wrapped);
      }
    }
  );

  const unsubSocio = onSnapshot(
    doc(db, 'workspace', 'socioEconomic'),
    (snap) => {
      if (!snap.exists()) {
        handlers.onSocioEconomic(createDefaultSocioEconomicDataset());
        return;
      }
      handlers.onSocioEconomic(normalizeSocioEconomicDataset(snap.data()));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, 'workspace/socioEconomic');
      } catch (wrapped) {
        handlers.onError(wrapped);
      }
    }
  );

  const unsubDrive = onSnapshot(
    doc(db, 'workspace', 'drive'),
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
        handleFirestoreError(error, OperationType.GET, 'workspace/drive');
      } catch (wrapped) {
        handlers.onError(wrapped);
      }
    }
  );

  return () => {
    unsubTasks();
    unsubSocio();
    unsubDrive();
  };
}

export async function saveFirestoreTasks(
  adminUid: string,
  tasks: Task[],
  vanban: VanBanDoc[] = [],
  luuLucValue?: string
): Promise<string> {
  const luuLuc = (luuLucValue || new Date().toISOString()).slice(0, 64);
  const path = 'workspace/tasks';
  try {
    await setDoc(doc(db, 'workspace', 'tasks'), {
      tasks: sanitizeForFirestore(tasks.slice(0, 1500)),
      vanban: sanitizeForFirestore(vanban.slice(0, 500)),
      luuLuc,
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
    return luuLuc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveFirestoreSocioEconomic(
  adminUid: string,
  dataset: SocioEconomicDataset
): Promise<{ luuLuc: string; socioEconomic: SocioEconomicDataset }> {
  const luuLuc = new Date().toISOString().slice(0, 64);
  const path = 'workspace/socioEconomic';
  const nam =
    typeof dataset.nam === 'number' && dataset.nam >= 2020 && dataset.nam <= 2050
      ? Math.round(dataset.nam)
      : 2027;
  const tieuDe = (
    dataset.tieuDe || `TỔNG HỢP CÁC CHỈ TIÊU PHÁT TRIỂN KINH TẾ - XÃ HỘI NĂM ${nam}`
  )
    .trim()
    .slice(0, 260);
  const rows = sanitizeForFirestore(dataset.rows.slice(0, 500));
  const payload: Record<string, unknown> = {
    nam,
    tieuDe,
    capNhatLuc: luuLuc,
    rows,
    updatedByUid: adminUid,
    updatedAt: serverTimestamp(),
  };
  if (dataset.tepNguon && dataset.tepNguon.trim()) {
    payload.tepNguon = dataset.tepNguon.trim().slice(0, 200);
  }
  try {
    await setDoc(doc(db, 'workspace', 'socioEconomic'), payload);
    return {
      luuLuc,
      socioEconomic: {
        nam,
        tieuDe,
        capNhatLuc: luuLuc,
        ...(dataset.tepNguon ? { tepNguon: dataset.tepNguon.trim().slice(0, 200) } : {}),
        rows,
      },
    };
  } catch (err) {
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
    const existingDrive = await getDoc(doc(db, 'workspace', 'drive'));
    const prev = existingDrive.exists() ? existingDrive.data() : {};

    const drivePayload = {
      driveUrl: String(state.driveUrl ?? prev.driveUrl ?? DEFAULT_DRIVE_FOLDER).slice(0, 500),
      customOverrides: sanitizeForFirestore(
        state.customOverrides ?? (prev.customOverrides as Record<string, string>) ?? {}
      ),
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

    if (Array.isArray(state.tasks)) {
      batch.set(doc(db, 'workspace', 'tasks'), {
        tasks: sanitizeForFirestore(state.tasks.slice(0, 1500)),
        vanban: sanitizeForFirestore((state.vanban || []).slice(0, 500)),
        luuLuc,
        updatedByUid: adminUid,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return luuLuc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadCommuneSeedData(): Promise<CommuneDataset | null> {
  try {
    const res = await fetch(dataAssetUrl('xh-du-lieu.json'));
    if (res.ok) {
      return (await res.json()) as CommuneDataset;
    }
  } catch {
    // ignore
  }
  return null;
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
    email: string;
    fullName: string;
    phone: string;
    role: AccountRole;
    unitName: string;
  }
): Promise<AdminAccount> {
  const email = input.email.trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Email Google không hợp lệ (ví dụ: canbo@gmail.com).');
  }
  const fullName = input.fullName.trim().slice(0, 120);
  if (fullName.length < 2) {
    throw new Error('Họ và tên phải có ít nhất 2 ký tự.');
  }
  const phone = input.phone.trim().slice(0, 30);
  const unitName = input.unitName.trim().slice(0, 120);
  const role: AccountRole = input.role === 'admin' ? 'admin' : 'viewer';
  const inviteId = await computeInviteId(email);

  const inviteRef = doc(db, 'accountInvites', inviteId);
  const rosterRef = doc(db, 'workspace', 'roster');

  try {
    const existingInvite = await getDoc(inviteRef);
    if (existingInvite.exists()) {
      throw new Error(`Email ${email} đã có trong danh sách tài khoản.`);
    }

    const rosterSnap = await getDoc(rosterRef);
    const currentRoster = rosterSnap.exists() && Array.isArray(rosterSnap.data().accounts)
      ? (rosterSnap.data().accounts as AdminAccount[])
      : [];

    const nowISO = new Date().toISOString();
    const newAccount: AdminAccount = {
      id: inviteId,
      inviteId,
      email,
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
    await batch.commit();
    return newAccount;
  } catch (err) {
    if (err instanceof Error && err.message.includes('đã có trong danh sách')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `accountInvites/${inviteId}`);
  }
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
  if (email === OWNER_ADMIN_EMAIL.toLowerCase() && (patch.role === 'viewer' || patch.active === false)) {
    throw new Error('Không thể hạ quyền hoặc khóa tài khoản quản trị gốc của hệ thống.');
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
      patch.role === 'admin' || patch.role === 'viewer' ? patch.role : target.role;
    const nextActive = typeof patch.active === 'boolean' ? patch.active : target.active;
    const nextFullName = (patch.fullName ?? target.fullName).trim().slice(0, 120);
    const nextPhone = (patch.phone ?? target.phone).trim().slice(0, 30);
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

    const currentRoster =
      rosterSnap.exists() && Array.isArray(rosterSnap.data().accounts)
        ? (rosterSnap.data().accounts as AdminAccount[])
        : [];
    const nextRoster = currentRoster.map((item) =>
      item.id === target.id || item.inviteId === inviteId || (email && item.email === email)
        ? sanitizeForFirestore(updatedAccount)
        : item
    );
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

export const MAX_TASK_FILE_BYTES = 700 * 1024; // 700 KB raw (~933 KB base64, safe under Firestore 1 MiB limit)

export interface TaskAssignmentFileData extends TaskAssignmentFileMeta {
  dataBase64: string;
  taskId?: string;
}

const taskFileCache = new Map<string, TaskAssignmentFileData>();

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
  adminUid: string,
  file: File,
  taskId?: string
): Promise<TaskAssignmentFileMeta> {
  if (!file || file.size <= 0) {
    throw new Error('Tệp văn bản giao nhiệm vụ trống hoặc không hợp lệ.');
  }
  if (file.size > MAX_TASK_FILE_BYTES) {
    throw new Error(
      `Tệp "${file.name}" (${formatFileSize(file.size)}) vượt quá giới hạn 700 KB để lưu trực tiếp trên Firebase. Vui lòng nén nhẹ tệp PDF/ảnh hoặc tách trang văn bản giao.`
    );
  }

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const dataBase64 = bytesToBase64(bytes);
  if (!dataBase64 || dataBase64.length > 1000000) {
    throw new Error('Dung lượng mã hóa của tệp vượt quá giới hạn cho phép của Firebase.');
  }

  const fileId = `tf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const name = file.name.trim().slice(0, 240) || 'van-ban-giao';
  const mimeType = inferTaskFileMime(file);
  const size = bytes.byteLength;
  const uploadedAt = new Date().toISOString();
  const path = `taskFiles/${fileId}`;

  try {
    const payload: Record<string, unknown> = {
      fileId,
      name,
      mimeType,
      size,
      dataBase64,
      createdByUid: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (taskId) {
      payload.taskId = taskId.slice(0, 128);
    }

    await setDoc(doc(db, 'taskFiles', fileId), payload);

    const record: TaskAssignmentFileData = {
      id: fileId,
      name,
      mimeType,
      size,
      uploadedAt,
      dataBase64,
      taskId,
    };
    taskFileCache.set(fileId, record);

    return {
      id: fileId,
      name,
      mimeType,
      size,
      uploadedAt,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function getTaskAssignmentFile(
  meta: TaskAssignmentFileMeta
): Promise<TaskAssignmentFileData> {
  const cached = taskFileCache.get(meta.id);
  if (cached) return cached;

  const path = `taskFiles/${meta.id}`;
  try {
    const snap = await getDoc(doc(db, 'taskFiles', meta.id));
    if (!snap.exists()) {
      throw new Error(`Không tìm thấy tệp "${meta.name}" trên kho lưu trữ Firebase.`);
    }
    const d = snap.data();
    const record: TaskAssignmentFileData = {
      id: String(d.fileId || meta.id),
      name: String(d.name || meta.name),
      mimeType: String(d.mimeType || meta.mimeType),
      size: Number(d.size || meta.size || 0),
      uploadedAt: tsToIso(d.updatedAt || d.createdAt || meta.uploadedAt),
      dataBase64: String(d.dataBase64 || ''),
      taskId: typeof d.taskId === 'string' ? d.taskId : undefined,
    };
    taskFileCache.set(meta.id, record);
    return record;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Không tìm thấy tệp')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function deleteTaskAssignmentFile(fileId: string): Promise<void> {
  if (!fileId) return;
  taskFileCache.delete(fileId);
  try {
    await deleteDoc(doc(db, 'taskFiles', fileId));
  } catch {
    // non-fatal cleanup error
  }
}

