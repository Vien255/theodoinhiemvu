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
  onGoogleLogin: () => Promise<void>;
  onLogout: () => Promise<void> | void;
  onNotify: (msg: string) => void;
}

export function AdminTab({
  authReady,
  authGateError,
  pendingEmail,
  currentUser,
  unitNames,
  onGoogleLogin,
  onLogout,
  onNotify,
}: AdminTabProps) {
  const [loginBusy, setLoginBusy] = useState(false);

  // Accounts list & creation (admin only, live synced via Firestore)
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountQuery, setAccountQuery] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<AccountRole>('viewer');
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
    const viewerCount = accounts.filter((a) => a.role !== 'admin').length;
    const lockedCount = accounts.filter((a) => !a.active).length;
    return {
      total: accounts.length,
      adminCount,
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

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setCreateError('');
    setCreateBusy(true);
    try {
      const adminUid = currentUser.uid || currentUser.id;
      const created = await createFirestoreAccountInvite(adminUid, {
        email: newEmail,
        fullName: newName,
        phone: newPhone,
        role: newRole,
        unitName: newUnit,
      });
      setNewEmail('');
      setNewName('');
      setNewPhone('');
      setNewRole('viewer');
      onNotify(
        `Đã cấp quyền tài khoản ${created.fullName} (${created.email}) với vai trò ${
          created.role === 'admin' ? 'Quản trị viên' : 'Chỉ xem'
        }.`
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
      onNotify(
        updated.role === 'admin'
          ? `Đã cấp quyền quản trị toàn ứng dụng cho ${updated.fullName} (${updated.email || updated.phone}).`
          : `Đã chuyển tài khoản ${updated.fullName} (${updated.email || updated.phone}) sang quyền Chỉ xem.`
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

  // 1. Unauthenticated gate (must sign in with an authorized Google account)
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
            <h2>Đăng nhập để xem nội dung theo dõi</h2>
            <span className="chuthich">Xác thực bằng tài khoản Google</span>
          </header>
          <div className="than">
            <p className="auth-gate-lead">
              Dữ liệu nhiệm vụ được lưu trữ tập trung và đồng bộ trực tiếp trên Firebase. Mọi tài
              khoản Google đã được quản trị viên cấp quyền đều xem được toàn bộ nhiệm vụ, xếp hạng
              cấp xã và chỉ tiêu KT-XH; chỉ tài khoản quản trị mới có quyền chỉnh sửa và quản lý
              hệ thống.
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
                      Đang chọn tài khoản: <b>{pendingEmail}</b>
                    </p>
                  )}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <button
                type="button"
                className="gsi-material-button"
                disabled={loginBusy}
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
                      ? 'Đang mở cửa sổ đăng nhập Google…'
                      : authGateError
                        ? 'Chọn tài khoản Google khác'
                        : 'Đăng nhập bằng tài khoản Google'}
                  </span>
                </div>
              </button>

              {pendingEmail && (
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => void onLogout()}
                  disabled={loginBusy}
                >
                  Đăng xuất tài khoản hiện tại
                </button>
              )}
            </div>

            <p className="chuthich" style={{ marginTop: '12px', marginBottom: 0 }}>
              Quản trị viên gốc của hệ thống: <b>{OWNER_ADMIN_EMAIL}</b>
            </p>
          </div>
        </div>
      </section>
    );
  }

  const isAdmin = currentUser.role === 'admin';
  const currentEmail = (currentUser.email || '').toLowerCase();

  // 2. Authenticated view
  return (
    <section id="tab-quan-tri" className="tq">
      {/* Thông tin tài khoản đang đăng nhập */}
      <div className="panel">
        <header>
          <h2>{isAdmin ? 'Quản trị trang & Tài khoản đang đăng nhập' : 'Thông tin tài khoản'}</h2>
          <button type="button" className="btn nho" onClick={() => void onLogout()}>
            Đăng xuất
          </button>
        </header>
        <div className="than">
          <div className="drive-connected-bar">
            <div className="drive-user">
              <span className={`admin-role-tag ${isAdmin ? 'is-admin' : 'is-viewer'}`}>
                {isAdmin ? 'Quản trị viên toàn ứng dụng' : 'Tài khoản chỉ xem'}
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
                ? 'Toàn quyền xem toàn bộ nhiệm vụ, thêm/sửa/xóa nhiệm vụ, đồng bộ Drive, quản lý và cấp quyền tài khoản Google.'
                : 'Được xem toàn bộ các nhiệm vụ trên hệ thống, thống kê tổng quan, xếp hạng cấp xã, chỉ tiêu KT-XH, nhật ký cập nhật và xuất báo cáo Word; không có quyền chỉnh sửa.'}
            </span>
          </div>

          {isAdmin && (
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
          )}
        </div>
      </div>

      {/* Cấp quyền & quản lý tài khoản Google (Admin only) */}
      {isAdmin && (
        <>
          <div className="panel">
            <header>
              <h2>Cấp quyền tài khoản mới</h2>
              <span className="chuthich">
                Thêm địa chỉ Email Google của cán bộ để đăng nhập đồng bộ trên mọi thiết bị; mặc
                định ở chế độ chỉ xem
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
                    <span>Email Google *</span>
                    <input
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="Ví dụ: canbo.huonglap@gmail.com"
                      required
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
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value as AccountRole)}
                    >
                      <option value="viewer">Xem toàn hệ thống (không được chỉnh sửa)</option>
                      <option value="admin">Quản trị viên (toàn quyền)</option>
                    </select>
                  </label>

                  <label className="o">
                    <span>Đơn vị công tác (thông tin hồ sơ)</span>
                    <select value={newUnit} onChange={(e) => setNewUnit(e.target.value)}>
                      <option value="Đảng ủy xã Hướng Lập">Đảng ủy xã Hướng Lập</option>
                      {unitNames.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="o">
                    <span>Số điện thoại (tùy chọn)</span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="Ví dụ: 0912345678"
                    />
                  </label>

                  <div className="o" style={{ justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn chinh" disabled={createBusy}>
                      {createBusy ? 'Đang lưu tài khoản…' : '+ Cấp quyền tài khoản'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>

          <div className="panel">
            <header>
              <h2>Danh sách tài khoản & Phân quyền quản trị</h2>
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
                  placeholder="Tìm theo email, họ tên, số điện thoại, đơn vị…"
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
                      : `Hủy quyền quản trị của ${roleChangeTarget.account.fullName} (${
                          roleChangeTarget.account.email || roleChangeTarget.account.phone
                        })?`}
                  </h3>
                  <p>
                    {roleChangeTarget.nextRole === 'admin'
                      ? 'Sau khi cấp quyền, tài khoản này sẽ có toàn quyền quản trị ứng dụng: thêm/sửa/xóa nhiệm vụ, đồng bộ Drive, quản lý và cấp quyền cho tài khoản khác.'
                      : 'Sau khi thu hồi quyền quản trị, tài khoản này sẽ chỉ được xem nội dung theo dõi và không thể chỉnh sửa dữ liệu.'}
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
                    Xác nhận xóa quyền truy cập của {deleteTarget.fullName} (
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
                      <th style={{ textAlign: 'left' }}>Email Google</th>
                      <th style={{ textAlign: 'left' }}>Họ và tên</th>
                      <th style={{ textAlign: 'left' }}>Số điện thoại</th>
                      <th style={{ textAlign: 'left' }}>Đơn vị</th>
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
                        return (
                          <tr key={acc.id}>
                            <td style={{ textAlign: 'left', fontWeight: 600 }}>
                              {acc.email || '—'}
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
                            <td className="num" style={{ textAlign: 'left' }}>
                              {acc.phone || '—'}
                            </td>
                            <td style={{ textAlign: 'left' }}>{acc.unitName || '—'}</td>
                            <td style={{ textAlign: 'left' }}>
                              <span
                                className={`admin-role-tag ${accIsAdmin ? 'is-admin' : 'is-viewer'}`}
                              >
                                {accIsAdmin ? 'Quản trị viên' : 'Chỉ xem'}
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
