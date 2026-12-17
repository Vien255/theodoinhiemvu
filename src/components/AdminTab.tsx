import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AccountRole, AdminAccount } from '../types/mission';
import { OWNER_ADMIN_EMAIL } from '../services/firebaseClient';
import {
  createFirestoreAccountInvite,
  deleteFirestoreAccount,
  subscribeRoster,
  updateFirestoreAccount,
} from '../services/firestoreSync';
import { boDau, gioVN } from '../utils/missionHelpers';

interface AdminTabProps {
  authReady: boolean;
  authGateError: string | null;
  pendingEmail: string | null;
  currentUser: AdminAccount | null;
  unitNames: string[];
  partyUnitNames?: string[];
  hasDriveToken?: boolean;
  isConnectingDrive?: boolean;
  isSyncingDrive?: boolean;
  onConnectDrive?: () => Promise<void> | void;
  onGoogleLogin: () => Promise<void>;
  onPhoneAccess: (phone: string) => Promise<void>;
  onLogout: () => Promise<void> | void;
  onNotify: (msg: string) => void;
}

export function AdminTab({
  authReady,
  authGateError,
  pendingEmail,
  currentUser,
  unitNames,
  partyUnitNames = [],
  hasDriveToken = false,
  isConnectingDrive = false,
  isSyncingDrive = false,
  onConnectDrive,
  onGoogleLogin,
  onPhoneAccess,
  onLogout,
  onNotify,
}: AdminTabProps) {
  const [loginBusy, setLoginBusy] = useState(false);
  const [phoneInput, setPhoneInput] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);

  // Accounts list & creation (admin only, live synced via Firestore)
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountQuery, setAccountQuery] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<AccountRole>('editor');
  const [newUnit, setNewUnit] = useState(unitNames[0] || 'Đảng ủy xã Hướng Lập');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState('');

  // Inline management confirmations
  const [roleChangeTarget, setRoleChangeTarget] = useState<{
    account: AdminAccount;
    nextRole: AccountRole;
  } | null>(null);
  const [roleBusy, setRoleBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminAccount | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (!newUnit && unitNames.length > 0) {
      setNewUnit(unitNames[0]);
    }
  }, [unitNames, newUnit]);

  useEffect(() => {
    if (!currentUser || currentUser.role !== 'admin') {
      setAccounts([]);
      setLoadingAccounts(false);
      return;
    }

    setLoadingAccounts(true);
    const unsubscribe = subscribeRoster(
      (list) => {
        setAccounts(list);
        setLoadingAccounts(false);
      },
      (err) => {
        setLoadingAccounts(false);
        onNotify(
          err instanceof Error
            ? err.message
            : 'Không tải được danh sách tài khoản từ Firebase.'
        );
      }
    );
    return () => unsubscribe();
  }, [currentUser?.uid, currentUser?.id, currentUser?.role, onNotify]);

  const accountStats = useMemo(() => {
    const adminCount = accounts.filter((a) => a.role === 'admin').length;
    const editorCount = accounts.filter((a) => a.role === 'editor').length;
    const viewerCount = accounts.filter((a) => a.role === 'viewer').length;
    const lockedCount = accounts.filter((a) => !a.active).length;
    return {
      total: accounts.length,
      adminCount,
      editorCount,
      viewerCount,
      lockedCount,
    };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = boDau(accountQuery.trim());
    if (!q) return accounts;
    return accounts.filter((acc) =>
      boDau(`${acc.email || ''} ${acc.phone} ${acc.fullName} ${acc.unitName}`).includes(q)
    );
  }, [accounts, accountQuery]);

  const triggerGoogleLogin = async () => {
    setLoginBusy(true);
    try {
      await onGoogleLogin();
    } finally {
      setLoginBusy(false);
    }
  };

  const handlePhoneAccessSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (phoneBusy) return;
    setPhoneBusy(true);
    try {
      await onPhoneAccess(phoneInput);
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setCreateError('');
    setCreateBusy(true);
    try {
      const adminUid = currentUser.uid || currentUser.id;
      const effectiveRole: AccountRole =
        !newEmail.trim() && newRole === 'admin' ? 'editor' : newRole;
      const created = await createFirestoreAccountInvite(adminUid, {
        email: newEmail,
        fullName: newName,
        phone: newPhone,
        role: effectiveRole,
        unitName: newUnit,
      });
      setNewEmail('');
      setNewName('');
      setNewPhone('');
      setNewRole('editor');
      const targetLabel = created.email || created.phone;
      const roleLabel =
        created.role === 'admin'
          ? 'Quản trị viên'
          : created.role === 'editor'
            ? 'Nhập nhiệm vụ'
            : 'Chỉ xem';
      onNotify(
        `Đã cấp quyền tài khoản ${created.fullName} (${targetLabel}) với vai trò ${roleLabel}.`
      );
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Không thể tạo tài khoản.');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleConfirmRoleChange = async () => {
    if (!roleChangeTarget || !currentUser) return;
    setRoleBusy(true);
    try {
      const adminUid = currentUser.uid || currentUser.id;
      const updated = await updateFirestoreAccount(adminUid, roleChangeTarget.account, {
        role: roleChangeTarget.nextRole,
      });
      const targetLabel = updated.email || updated.phone;
      onNotify(
        updated.role === 'admin'
          ? `Đã cấp quyền quản trị toàn ứng dụng cho ${updated.fullName} (${targetLabel}).`
          : updated.role === 'editor'
            ? `Đã phân quyền Nhập nhiệm vụ cho ${updated.fullName} (${targetLabel}).`
            : `Đã chuyển tài khoản ${updated.fullName} (${targetLabel}) sang quyền Chỉ xem.`
      );
      setRoleChangeTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không cập nhật được quyền tài khoản.');
    } finally {
      setRoleBusy(false);
    }
  };

  const handleToggleActive = async (acc: AdminAccount) => {
    if (!currentUser) return;
    try {
      const adminUid = currentUser.uid || currentUser.id;
      const updated = await updateFirestoreAccount(adminUid, acc, { active: !acc.active });
      onNotify(
        updated.active
          ? `Đã mở khóa tài khoản ${updated.email || updated.phone}.`
          : `Đã khóa tài khoản ${updated.email || updated.phone}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không cập nhật được tài khoản.');
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deleteTarget || !currentUser) return;
    setDeleteBusy(true);
    try {
      const adminUid = currentUser.uid || currentUser.id;
      await deleteFirestoreAccount(adminUid, deleteTarget);
      onNotify(
        `Đã xóa tài khoản ${deleteTarget.fullName} (${deleteTarget.email || deleteTarget.phone}).`
      );
      setDeleteTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không xóa được tài khoản.');
    } finally {
      setDeleteBusy(false);
    }
  };

  // 1. Unauthenticated or non-privileged visitor view (link already grants read-only access)
  if (!currentUser) {
    if (!authReady) {
      return (
        <section id="tab-quan-tri" className="tq">
          <div className="panel auth-gate">
            <div className="than">
              <p className="trong">Đang kiểm tra phiên đăng nhập Google…</p>
            </div>
          </div>
        </section>
      );
    }

    return (
      <section id="tab-quan-tri" className="tq">
        <div className="panel auth-gate">
          <header>
            <h2>Đăng nhập bằng Gmail</h2>
            <span className="chuthich">
              Mọi người có liên kết đều xem được nhiệm vụ · Đăng nhập Gmail để nhập nhiệm vụ hoặc
              quản trị
            </span>
          </header>
          <div className="than">
            <p className="auth-gate-lead">
              Các mục <b>Tổng quan</b>, <b>Danh sách nhiệm vụ</b>, <b>Chỉ số hoàn thành</b>,{' '}
              <b>Chỉ tiêu KT-XH</b> và <b>Nhật ký cập nhật</b> đã mở sẵn chế độ xem công khai cho
              những ai có địa chỉ liên kết — không cần nhập số điện thoại. Cán bộ được phân quyền{' '}
              <b>Nhập nhiệm vụ</b> hoặc <b>Quản trị viên</b> vui lòng đăng nhập bằng tài khoản
              Gmail đã được cấp quyền bên dưới (tài khoản quản trị sẽ tự động đăng nhập và liên kết
              Google Drive).
            </p>

            {authGateError && (
              <div className="canhbao" role="alert" style={{ marginBottom: '14px' }}>
                <span className="bieu" aria-hidden="true">
                  !
                </span>
                <div>
                  <p style={{ margin: 0 }}>{authGateError}</p>
                  {pendingEmail && (
                    <p style={{ margin: '6px 0 0', fontSize: '12.5px', color: 'var(--ink-2)' }}>
                      Gmail hiện tại: <b>{pendingEmail}</b> (vẫn có thể xem nhiệm vụ qua liên kết,
                      liên hệ Quản trị viên để cấp quyền Nhập nhiệm vụ).
                    </p>
                  )}
                </div>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '10px',
                alignItems: 'center',
                marginBottom: '16px',
              }}
            >
              <button
                type="button"
                className="gsi-material-button"
                disabled={loginBusy || phoneBusy}
                onClick={() => void triggerGoogleLogin()}
              >
                <div className="gsi-material-button-state" />
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon" aria-hidden="true">
                    <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {loginBusy
                      ? 'Đang mở cửa sổ đăng nhập Gmail…'
                      : authGateError && pendingEmail
                        ? 'Chọn tài khoản Gmail khác'
                        : 'Đăng nhập bằng Gmail'}
                  </span>
                </div>
              </button>

              {pendingEmail && (
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => void onLogout()}
                  disabled={loginBusy || phoneBusy}
                >
                  Đăng xuất Gmail hiện tại
                </button>
              )}
            </div>

            <p className="chuthich" style={{ marginTop: 0, marginBottom: '14px' }}>
              Quản trị viên gốc của hệ thống: <b>{OWNER_ADMIN_EMAIL}</b>
            </p>

            <details className="admin-phone-optional">
              <summary className="chuthich" style={{ cursor: 'pointer', fontWeight: 600 }}>
                Truy cập dự phòng bằng số điện thoại (nếu đã được cấp mã SĐT)
              </summary>
              <form
                onSubmit={(e) => void handlePhoneAccessSubmit(e)}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '10px',
                  alignItems: 'flex-end',
                  marginTop: '10px',
                }}
              >
                <label className="o" style={{ flex: '1 1 220px', marginBottom: 0 }}>
                  <span>Số điện thoại đã được phân quyền</span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="Ví dụ: 0912345678"
                    autoComplete="tel"
                    required
                  />
                </label>
                <button
                  type="submit"
                  className="btn nho chinh"
                  disabled={phoneBusy || loginBusy}
                >
                  {phoneBusy ? 'Đang kiểm tra…' : 'Mở quyền theo SĐT'}
                </button>
              </form>
            </details>
          </div>
        </div>
      </section>
    );
  }

  const isAdmin = currentUser.role === 'admin';
  const isEditor = currentUser.role === 'editor';
  const currentEmail = (currentUser.email || '').toLowerCase();

  // 2. Authenticated view
  return (
    <section id="tab-quan-tri" className="tq">
      {/* Thông tin tài khoản đang đăng nhập */}
      <div className="panel">
        <header>
          <h2>{isAdmin ? 'Quản trị trang & Phân quyền Gmail' : 'Thông tin tài khoản Gmail'}</h2>
          <button type="button" className="btn nho" onClick={() => void onLogout()}>
            Đăng xuất
          </button>
        </header>
        <div className="than">
          <div className="drive-connected-bar">
            <div className="drive-user">
              <span
                className={`admin-role-tag ${
                  isAdmin ? 'is-admin' : isEditor ? 'is-editor' : 'is-viewer'
                }`}
              >
                {isAdmin
                  ? 'Quản trị viên toàn ứng dụng'
                  : isEditor
                    ? 'Được phân quyền nhập nhiệm vụ'
                    : 'Tài khoản chỉ xem'}
              </span>
              <span aria-hidden="true">·</span>
              <b>{currentUser.fullName}</b>
              {currentUser.email ? (
                <span style={{ color: 'var(--ink-2)' }}>{currentUser.email}</span>
              ) : null}
              {currentUser.phone ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="num" style={{ color: 'var(--ink-2)' }}>
                    {currentUser.phone}
                  </span>
                </>
              ) : null}
              {currentUser.unitName ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span style={{ color: 'var(--ink-2)' }}>{currentUser.unitName}</span>
                </>
              ) : null}
            </div>
            <span className="chuthich">
              {isAdmin
                ? 'Toàn quyền xem, thêm/sửa/xóa nhiệm vụ, đồng bộ Drive, cấp quyền nhập nhiệm vụ cho các tài khoản Gmail khác.'
                : isEditor
                  ? 'Được xem toàn bộ nhiệm vụ, thêm mới, tách văn bản, cập nhật tiến độ/kết quả, tải lên văn bản giao & minh chứng và cập nhật KT-XH.'
                  : 'Được xem toàn bộ nhiệm vụ và báo cáo qua liên kết; liên hệ Quản trị viên để được cấp quyền Nhập nhiệm vụ.'}
            </span>
          </div>

          {isAdmin && (
            <>
              <div
                className="drive-connected-bar"
                style={{
                  marginTop: '12px',
                  paddingTop: '12px',
                  borderTop: '1px solid var(--line)',
                }}
              >
                <div className="drive-user">
                  <span
                    className={`admin-role-tag ${hasDriveToken ? 'is-editor' : 'is-viewer'}`}
                  >
                    {isSyncingDrive
                      ? 'Google Drive: Đang tự động đồng bộ…'
                      : hasDriveToken
                        ? 'Google Drive: Đã tự động đăng nhập & liên kết'
                        : 'Google Drive: Chưa có phiên liên kết tạm thời'}
                  </span>
                  {!hasDriveToken ? (
                    <span className="chuthich">
                      Sau khi tải lại trang, nhấn kết nối lại để khôi phục phiên đọc Google Drive.
                    </span>
                  ) : null}
                </div>
                {!hasDriveToken && onConnectDrive ? (
                  <div className="drive-actions">
                    <button
                      type="button"
                      className="btn nho chinh"
                      disabled={isConnectingDrive}
                      onClick={() => void onConnectDrive()}
                    >
                      {isConnectingDrive ? 'Đang kết nối Drive…' : 'Kết nối lại Google Drive'}
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="drive-stats-strip" style={{ marginTop: '14px' }}>
              <div>
                <span className="chuthich">Tổng số tài khoản</span>
                <b className="num">{accountStats.total}</b>
              </div>
              <div>
                <span className="chuthich">Quản trị viên toàn ứng dụng</span>
                <b className="num" style={{ color: 'var(--brand)' }}>
                  {accountStats.adminCount}
                </b>
              </div>
              <div>
                <span className="chuthich">Gmail được nhập nhiệm vụ</span>
                <b className="num" style={{ color: 'var(--st-good)' }}>
                  {accountStats.editorCount}
                </b>
              </div>
              <div>
                <span className="chuthich">Tài khoản chỉ xem</span>
                <b className="num">{accountStats.viewerCount}</b>
              </div>
              <div>
                <span className="chuthich">Đang tạm khóa</span>
                <b
                  className="num"
                  style={{
                    color: accountStats.lockedCount > 0 ? 'var(--st-crit)' : 'var(--ink-2)',
                  }}
                >
                  {accountStats.lockedCount}
                </b>
              </div>
            </div>
            </>
          )}
        </div>
      </div>

      {/* Cấp quyền & quản lý tài khoản Gmail (Admin only) */}
      {isAdmin && (
        <>
          <div className="panel">
            <header>
              <h2>Cấp quyền nhập nhiệm vụ theo Gmail</h2>
              <span className="chuthich">
                Mọi người có liên kết đều xem được nhiệm vụ; nhập địa chỉ Gmail của cán bộ để phân
                quyền Nhập nhiệm vụ hoặc Quản trị viên
              </span>
            </header>
            <div className="than">
              <form onSubmit={handleCreateAccount}>
                {createError && (
                  <div className="canhbao" role="alert" style={{ marginBottom: '12px' }}>
                    <span className="bieu" aria-hidden="true">
                      !
                    </span>
                    <p>{createError}</p>
                  </div>
                )}

                <div className="admin-grid-create">
                  <label className="o">
                    <span>Email Google (Gmail) *</span>
                    <input
                      type="email"
                      value={newEmail}
                      onChange={(e) => {
                        const val = e.target.value;
                        setNewEmail(val);
                        if (!val.trim() && newRole === 'admin') {
                          setNewRole('editor');
                        }
                      }}
                      placeholder="Ví dụ: canbo@gmail.com"
                      required={!newPhone.trim()}
                    />
                  </label>

                  <label className="o">
                    <span>Họ và tên *</span>
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Họ và tên cán bộ"
                      required
                    />
                  </label>

                  <label className="o">
                    <span>Phân quyền</span>
                    <select
                      value={!newEmail.trim() && newRole === 'admin' ? 'editor' : newRole}
                      onChange={(e) => setNewRole(e.target.value as AccountRole)}
                    >
                      <option value="editor">
                        Nhập nhiệm vụ (thêm, sửa, tách văn bản & cập nhật KT-XH)
                      </option>
                      {newEmail.trim() ? (
                        <option value="admin">
                          Quản trị viên (toàn quyền & phân quyền Gmail)
                        </option>
                      ) : null}
                      <option value="viewer">Chỉ xem (đăng nhập Gmail chỉ xem)</option>
                    </select>
                  </label>

                  <label className="o">
                    <span>Đơn vị công tác (thông tin hồ sơ)</span>
                    <select value={newUnit} onChange={(e) => setNewUnit(e.target.value)}>
                      <option value="Đảng ủy xã Hướng Lập">Đảng ủy xã Hướng Lập</option>
                      <optgroup label="Cơ quan, đơn vị cấp xã">
                        {unitNames.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </optgroup>
                      {partyUnitNames.length > 0 ? (
                        <optgroup label="Tổ chức cơ sở Đảng">
                          {partyUnitNames.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                    </select>
                  </label>

                  <label className="o">
                    <span>Số điện thoại liên hệ (tùy chọn)</span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="Không bắt buộc nếu dùng Gmail"
                    />
                  </label>

                  <div className="o" style={{ justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn chinh" disabled={createBusy}>
                      {createBusy ? 'Đang lưu tài khoản…' : '+ Cấp quyền Gmail'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>

          <div className="panel">
            <header>
              <h2>Danh sách tài khoản Gmail & Phân quyền</h2>
              <span className="chuthich">
                {loadingAccounts
                  ? 'Đang tải…'
                  : `Hiển thị ${filteredAccounts.length}/${accounts.length} tài khoản`}
              </span>
            </header>
            <div className="than">
              <div style={{ marginBottom: '12px', maxWidth: '380px' }}>
                <input
                  type="search"
                  value={accountQuery}
                  onChange={(e) => setAccountQuery(e.target.value)}
                  placeholder="Tìm theo Gmail, họ tên, đơn vị…"
                  aria-label="Tìm tài khoản"
                />
              </div>

              {roleChangeTarget && (
                <div className="admin-inline-confirm" role="region" aria-live="polite">
                  <h3>
                    {roleChangeTarget.nextRole === 'admin'
                      ? `Cấp quyền quản trị cho ${roleChangeTarget.account.fullName} (${
                          roleChangeTarget.account.email || roleChangeTarget.account.phone
                        })?`
                      : roleChangeTarget.nextRole === 'editor'
                        ? `Phân quyền nhập nhiệm vụ cho ${roleChangeTarget.account.fullName} (${
                            roleChangeTarget.account.email || roleChangeTarget.account.phone
                          })?`
                        : `Chuyển tài khoản ${roleChangeTarget.account.fullName} (${
                            roleChangeTarget.account.email || roleChangeTarget.account.phone
                          }) về Chỉ xem?`}
                  </h3>
                  <p>
                    {roleChangeTarget.nextRole === 'admin'
                      ? 'Sau khi cấp quyền, tài khoản Gmail này sẽ có toàn quyền quản trị ứng dụng: thêm/sửa/xóa nhiệm vụ, đồng bộ Drive, quản lý và phân quyền cho tài khoản Gmail khác.'
                      : roleChangeTarget.nextRole === 'editor'
                        ? 'Sau khi phân quyền, tài khoản Gmail này được phép thêm nhiệm vụ mới, phân rả văn bản, cập nhật tiến độ/kết quả, tải lên văn bản giao & minh chứng và cập nhật KT-XH.'
                        : 'Sau khi thu hồi quyền nhập, tài khoản này sẽ chỉ xem được nội dung theo dõi và không thể thêm hay cập nhật nhiệm vụ.'}
                  </p>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      type="button"
                      className="btn nho chinh"
                      disabled={roleBusy}
                      onClick={() => void handleConfirmRoleChange()}
                    >
                      {roleBusy
                        ? 'Đang lưu…'
                        : roleChangeTarget.nextRole === 'admin'
                          ? 'Xác nhận cấp quyền quản trị'
                          : roleChangeTarget.nextRole === 'editor'
                            ? 'Xác nhận cấp quyền nhập NV'
                            : 'Xác nhận chuyển về Chỉ xem'}
                    </button>
                    <button
                      type="button"
                      className="btn nho"
                      disabled={roleBusy}
                      onClick={() => setRoleChangeTarget(null)}
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              )}

              {deleteTarget && (
                <div className="xh-canh do" style={{ marginBottom: '12px' }}>
                  <h3>
                    Xác nhận xóa quyền tài khoản {deleteTarget.fullName} (
                    {deleteTarget.email || deleteTarget.phone})?
                  </h3>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                    <button
                      type="button"
                      className="btn nho chinh"
                      disabled={deleteBusy}
                      onClick={() => void handleConfirmDeleteAccount()}
                    >
                      {deleteBusy ? 'Đang xóa…' : 'Xác nhận xóa'}
                    </button>
                    <button
                      type="button"
                      className="btn nho"
                      disabled={deleteBusy}
                      onClick={() => setDeleteTarget(null)}
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              )}

              <div className="cuon">
                <table className="tk">
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Email Google (Gmail)</th>
                      <th style={{ textAlign: 'left' }}>Họ và tên</th>
                      <th style={{ textAlign: 'left' }}>Đơn vị</th>
                      <th style={{ textAlign: 'left' }}>Số ĐT (tùy chọn)</th>
                      <th style={{ textAlign: 'left' }}>Quyền hạn</th>
                      <th style={{ textAlign: 'left' }}>Trạng thái</th>
                      <th style={{ textAlign: 'left' }}>Ngày tạo</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAccounts.length === 0 ? (
                      <tr>
                        <td colSpan={8} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                          {loadingAccounts
                            ? 'Đang tải danh sách tài khoản…'
                            : 'Không tìm thấy tài khoản phù hợp.'}
                        </td>
                      </tr>
                    ) : (
                      filteredAccounts.map((acc) => {
                        const accEmail = (acc.email || '').toLowerCase();
                        const isOwner = accEmail === OWNER_ADMIN_EMAIL.toLowerCase();
                        const isSelf =
                          (Boolean(currentEmail) && accEmail === currentEmail) ||
                          acc.uid === currentUser.uid ||
                          acc.linkedUid === currentUser.uid ||
                          acc.id === currentUser.id;
                        const accIsAdmin = acc.role === 'admin';
                        const accIsEditor = acc.role === 'editor';
                        return (
                          <tr key={acc.id}>
                            <td style={{ textAlign: 'left', fontWeight: 600 }}>
                              {acc.email || <span className="chuthich">Chỉ dùng SĐT</span>}
                            </td>
                            <td style={{ textAlign: 'left' }}>
                              {acc.fullName}
                              {isOwner ? (
                                <span className="chuthich" style={{ marginLeft: '6px' }}>
                                  (quản trị gốc)
                                </span>
                              ) : isSelf ? (
                                <span className="chuthich" style={{ marginLeft: '6px' }}>
                                  (đang đăng nhập)
                                </span>
                              ) : null}
                            </td>
                            <td style={{ textAlign: 'left' }}>{acc.unitName || '—'}</td>
                            <td className="num" style={{ textAlign: 'left' }}>
                              {acc.phone || '—'}
                            </td>
                            <td style={{ textAlign: 'left' }}>
                              <span
                                className={`admin-role-tag ${
                                  accIsAdmin ? 'is-admin' : accIsEditor ? 'is-editor' : 'is-viewer'
                                }`}
                              >
                                {accIsAdmin
                                  ? 'Quản trị viên'
                                  : accIsEditor
                                    ? 'Nhập nhiệm vụ'
                                    : 'Chỉ xem'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'left' }}>
                              <span
                                style={{
                                  color: acc.active ? 'var(--st-good)' : 'var(--st-crit)',
                                  fontWeight: 600,
                                }}
                              >
                                {acc.active ? 'Hoạt động' : 'Đã khóa'}
                              </span>
                            </td>
                            <td className="num" style={{ textAlign: 'left' }}>
                              {gioVN(acc.createdAt)}
                            </td>
                            <td>
                              {!isOwner && !isSelf ? (
                                <div
                                  style={{
                                    display: 'flex',
                                    gap: '6px',
                                    justifyContent: 'flex-end',
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  {!accIsAdmin && (
                                    <button
                                      type="button"
                                      className={`btn nho${!accIsEditor ? ' chinh' : ''}`}
                                      onClick={() => {
                                        setDeleteTarget(null);
                                        setRoleChangeTarget({
                                          account: acc,
                                          nextRole: accIsEditor ? 'viewer' : 'editor',
                                        });
                                      }}
                                    >
                                      {accIsEditor ? 'Hủy quyền nhập NV' : 'Cấp quyền nhập NV'}
                                    </button>
                                  )}
                                  {acc.email ? (
                                    <button
                                      type="button"
                                      className={`btn nho${accIsAdmin ? '' : ' chinh'}`}
                                      onClick={() => {
                                        setDeleteTarget(null);
                                        setRoleChangeTarget({
                                          account: acc,
                                          nextRole: accIsAdmin ? 'viewer' : 'admin',
                                        });
                                      }}
                                    >
                                      {accIsAdmin ? 'Hủy quyền QT' : 'Cấp quyền quản trị'}
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    className="btn nho"
                                    onClick={() => void handleToggleActive(acc)}
                                  >
                                    {acc.active ? 'Khóa' : 'Mở khóa'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn nho"
                                    style={{ color: 'var(--st-crit)' }}
                                    onClick={() => {
                                      setRoleChangeTarget(null);
                                      setDeleteTarget(acc);
                                    }}
                                  >
                                    Xóa
                                  </button>
                                </div>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
