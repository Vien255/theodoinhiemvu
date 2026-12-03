import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AccountRole, AdminAccount, AuthStatusResponse } from '../types/mission';
import {
  bootstrapAdminAccount,
  changeOwnPassword,
  createAdminAccount,
  deleteAdminAccount,
  fetchAdminAccounts,
  isStaticLocalMode,
  loginAdminWithPhone,
  updateAdminAccount,
} from '../services/adminAuth';
import { boDau, gioVN } from '../utils/missionHelpers';

interface AdminTabProps {
  authStatus: AuthStatusResponse | null;
  currentUser: AdminAccount | null;
  unitNames: string[];
  onAuthSuccess: (account: AdminAccount) => void;
  onRefreshStatus: () => Promise<void>;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}

export function AdminTab({
  authStatus,
  currentUser,
  unitNames,
  onAuthSuccess,
  onRefreshStatus,
  onLogout,
  onNotify,
}: AdminTabProps) {
  // Bootstrap form state (pre-filled with suggested initial admin details)
  const [bootPhone, setBootPhone] = useState('0969490777');
  const [bootName, setBootName] = useState('Hoàng Anh Tuấn');
  const [bootPass, setBootPass] = useState('');
  const [bootPassConfirm, setBootPassConfirm] = useState('');
  const [bootEnvCode, setBootEnvCode] = useState('');
  const [bootBusy, setBootBusy] = useState(false);
  const [bootError, setBootError] = useState('');

  // Login form state
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Accounts list & creation (admin only)
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountQuery, setAccountQuery] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<AccountRole>('viewer');
  const [newUnit, setNewUnit] = useState(unitNames[0] || 'Đảng ủy xã Hướng Lập');
  const [newPass, setNewPass] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState('');

  // Inline management confirmations
  const [roleChangeTarget, setRoleChangeTarget] = useState<{
    account: AdminAccount;
    nextRole: AccountRole;
  } | null>(null);
  const [roleBusy, setRoleBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState<AdminAccount | null>(null);
  const [resetPass, setResetPass] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AdminAccount | null>(null);

  // Change own password
  const [ownCurrentPass, setOwnCurrentPass] = useState('');
  const [ownNewPass, setOwnNewPass] = useState('');
  const [ownBusy, setOwnBusy] = useState(false);

  useEffect(() => {
    if (authStatus?.suggestedAdmin) {
      setBootPhone(authStatus.suggestedAdmin.phone);
      setBootName(authStatus.suggestedAdmin.fullName);
    }
  }, [authStatus?.suggestedAdmin]);

  useEffect(() => {
    if (!newUnit && unitNames.length > 0) {
      setNewUnit(unitNames[0]);
    }
  }, [unitNames, newUnit]);

  const loadAccounts = async () => {
    if (!currentUser || currentUser.role !== 'admin') return;
    setLoadingAccounts(true);
    try {
      const list = await fetchAdminAccounts();
      setAccounts(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không tải được danh sách tài khoản.');
    } finally {
      setLoadingAccounts(false);
    }
  };

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      void loadAccounts();
    } else {
      setAccounts([]);
    }
  }, [currentUser?.id, currentUser?.role]);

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
      boDau(`${acc.phone} ${acc.fullName} ${acc.unitName}`).includes(q)
    );
  }, [accounts, accountQuery]);

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setBootError('');
    if (bootPass.length < 6) {
      setBootError('Mật khẩu quản trị phải có ít nhất 6 ký tự.');
      return;
    }
    if (bootPass !== bootPassConfirm) {
      setBootError('Xác nhận mật khẩu chưa khớp.');
      return;
    }
    setBootBusy(true);
    try {
      const res = await bootstrapAdminAccount({
        phone: bootPhone,
        fullName: bootName,
        password: bootPass,
        adminPasscode: authStatus?.envPasscodeConfigured ? bootEnvCode : undefined,
      });
      setBootPass('');
      setBootPassConfirm('');
      setBootEnvCode('');
      onAuthSuccess(res.account);
      await onRefreshStatus();
      onNotify(`Đã tạo tài khoản quản trị ${res.account.fullName} (${res.account.phone}).`);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Không thể tạo tài khoản quản trị.');
    } finally {
      setBootBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginBusy(true);
    try {
      const res = await loginAdminWithPhone({
        phone: loginPhone,
        password: loginPass,
      });
      setLoginPass('');
      onAuthSuccess(res.account);
      onNotify(`Xin chào ${res.account.fullName} (${res.account.phone}).`);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Đăng nhập không thành công.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError('');
    if (newPass.length < 6) {
      setCreateError('Mật khẩu phải có ít nhất 6 ký tự.');
      return;
    }
    setCreateBusy(true);
    try {
      const created = await createAdminAccount({
        phone: newPhone,
        fullName: newName,
        role: newRole,
        unitName: newUnit,
        password: newPass,
      });
      setAccounts((prev) => [...prev, created]);
      setNewPhone('');
      setNewName('');
      setNewPass('');
      setNewRole('viewer');
      onNotify(
        `Đã tạo tài khoản ${created.fullName} (${created.phone}) với quyền ${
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
    if (!roleChangeTarget) return;
    setRoleBusy(true);
    try {
      const updated = await updateAdminAccount(roleChangeTarget.account.id, {
        role: roleChangeTarget.nextRole,
      });
      setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      onNotify(
        updated.role === 'admin'
          ? `Đã cấp quyền quản trị toàn ứng dụng cho ${updated.fullName} (${updated.phone}).`
          : `Đã chuyển tài khoản ${updated.fullName} (${updated.phone}) sang quyền Chỉ xem.`
      );
      setRoleChangeTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không cập nhật được quyền tài khoản.');
    } finally {
      setRoleBusy(false);
    }
  };

  const handleToggleActive = async (acc: AdminAccount) => {
    try {
      const updated = await updateAdminAccount(acc.id, { active: !acc.active });
      setAccounts((prev) => prev.map((a) => (a.id === acc.id ? updated : a)));
      onNotify(
        updated.active
          ? `Đã mở khóa tài khoản ${updated.phone}.`
          : `Đã khóa tài khoản ${updated.phone}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không cập nhật được tài khoản.');
    }
  };

  const handleConfirmResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (resetPass.length < 6) {
      onNotify('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    try {
      const updated = await updateAdminAccount(resetTarget.id, { password: resetPass });
      setAccounts((prev) => prev.map((a) => (a.id === resetTarget.id ? updated : a)));
      onNotify(`Đã đặt lại mật khẩu cho ${updated.fullName} (${updated.phone}).`);
      setResetTarget(null);
      setResetPass('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không đặt lại được mật khẩu.');
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!deleteTarget) return;
    try {
      await deleteAdminAccount(deleteTarget.id);
      setAccounts((prev) => prev.filter((a) => a.id !== deleteTarget.id));
      onNotify(`Đã xóa tài khoản ${deleteTarget.fullName} (${deleteTarget.phone}).`);
      setDeleteTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không xóa được tài khoản.');
    }
  };

  const handleChangeOwnPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (ownNewPass.length < 6) {
      onNotify('Mật khẩu mới phải có ít nhất 6 ký tự.');
      return;
    }
    setOwnBusy(true);
    try {
      await changeOwnPassword({
        currentPassword: ownCurrentPass,
        newPassword: ownNewPass,
      });
      setOwnCurrentPass('');
      setOwnNewPass('');
      onNotify('Đã đổi mật khẩu thành công.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không đổi được mật khẩu.');
    } finally {
      setOwnBusy(false);
    }
  };

  const isLocalMode = isStaticLocalMode();

  // 1. Unauthenticated gate (must log in to view any tracking content)
  if (!currentUser) {
    if (!authStatus) {
      return (
        <section id="tab-quan-tri" className="tq">
          <div className="panel auth-gate">
            <div className="than">
              <p className="trong">Đang kiểm tra trạng thái xác thực hệ thống…</p>
              <button
                type="button"
                className="btn nho"
                onClick={() => void onRefreshStatus()}
              >
                Thử lại
              </button>
            </div>
          </div>
        </section>
      );
    }

    if (authStatus.bootstrapRequired) {
      return (
        <section id="tab-quan-tri" className="tq">
          <div className="panel auth-gate">
            <header>
              <h2>Khởi tạo tài khoản quản trị ứng dụng</h2>
              <span className="chuthich">Thiết lập tài khoản quản trị viên đầu tiên</span>
            </header>
            <div className="than">
              {isLocalMode && (
                <div className="admin-inline-confirm" role="note">
                  <h3>Đang chạy ở chế độ web tĩnh (lưu dữ liệu trên trình duyệt)</h3>
                  <p>
                    Trang web hiện chưa kết nối tới máy chủ Node.js (<code>/api/*</code>), nên tài khoản và dữ liệu nhiệm vụ sẽ được lưu trực tiếp trên trình duyệt này. Để đồng bộ dữ liệu chung giữa nhiều máy, hãy triển khai kèm máy chủ Node.js (<code>npm start</code>).
                  </p>
                  <button
                    type="button"
                    className="btn nho"
                    onClick={() => void onRefreshStatus()}
                  >
                    Thử kết nối lại máy chủ
                  </button>
                </div>
              )}

              <p className="auth-gate-lead">
                Hệ thống chưa có tài khoản nào. Tài khoản quản trị viên này có toàn quyền xem, cập
                nhật nhiệm vụ, đồng bộ Google Drive và tạo tài khoản chỉ xem hoặc cấp quyền quản
                trị cho người dùng khác.
              </p>

              <form onSubmit={handleBootstrap} className="drive-config">
                {bootError && (
                  <div className="canhbao" role="alert" style={{ marginBottom: 0 }}>
                    <span className="bieu" aria-hidden="true">
                      !
                    </span>
                    <p>{bootError}</p>
                  </div>
                )}

                <label className="o">
                  <span>Số điện thoại đăng nhập *</span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={bootPhone}
                    onChange={(e) => setBootPhone(e.target.value)}
                    placeholder="0969490777"
                    required
                  />
                </label>

                <label className="o">
                  <span>Họ và tên quản trị viên *</span>
                  <input
                    type="text"
                    value={bootName}
                    onChange={(e) => setBootName(e.target.value)}
                    placeholder="Hoàng Anh Tuấn"
                    required
                  />
                </label>

                {authStatus.envPasscodeConfigured && (
                  <label className="o">
                    <span>Mã bảo mật hệ thống (ADMIN_PASSCODE) *</span>
                    <input
                      type="password"
                      value={bootEnvCode}
                      onChange={(e) => setBootEnvCode(e.target.value)}
                      required
                    />
                  </label>
                )}

                <label className="o">
                  <span>Mật khẩu quản trị (tối thiểu 6 ký tự) *</span>
                  <input
                    type="password"
                    value={bootPass}
                    onChange={(e) => setBootPass(e.target.value)}
                    placeholder="Nhập mật khẩu tự chọn"
                    minLength={6}
                    required
                  />
                </label>

                <label className="o">
                  <span>Xác nhận mật khẩu *</span>
                  <input
                    type="password"
                    value={bootPassConfirm}
                    onChange={(e) => setBootPassConfirm(e.target.value)}
                    placeholder="Nhập lại mật khẩu"
                    minLength={6}
                    required
                  />
                </label>

                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <button type="submit" className="btn chinh" disabled={bootBusy}>
                    {bootBusy ? 'Đang khởi tạo…' : 'Tạo tài khoản quản trị & Đăng nhập'}
                  </button>
                </div>
              </form>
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
            <span className="chuthich">Sử dụng số điện thoại đã được cấp tài khoản</span>
          </header>
          <div className="than">
            {isLocalMode && (
              <div className="admin-inline-confirm" role="note">
                <h3>Đang chạy ở chế độ web tĩnh (lưu dữ liệu trên trình duyệt)</h3>
                <p>
                  Trang web hiện chưa kết nối tới máy chủ Node.js (<code>/api/*</code>), nên tài khoản đăng nhập là tài khoản được tạo trên trình duyệt này.
                </p>
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => void onRefreshStatus()}
                >
                  Thử kết nối lại máy chủ
                </button>
              </div>
            )}

            <p className="auth-gate-lead">
              Nội dung theo dõi nhiệm vụ chỉ hiển thị cho người dùng đã đăng nhập. Mọi tài khoản được
              cấp đều có thể xem toàn bộ các nhiệm vụ trên hệ thống; chỉ tài khoản quản trị mới được
              chỉnh sửa dữ liệu và quản lý hệ thống.
            </p>

            <form onSubmit={handleLogin} className="drive-config">
              {loginError && (
                <div className="canhbao" role="alert" style={{ marginBottom: 0 }}>
                  <span className="bieu" aria-hidden="true">
                    !
                  </span>
                  <p>{loginError}</p>
                </div>
              )}

              <label className="o">
                <span>Số điện thoại</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={loginPhone}
                  onChange={(e) => setLoginPhone(e.target.value)}
                  placeholder="Nhập số điện thoại (ví dụ: 0969490777)"
                  autoComplete="username"
                  required
                />
              </label>

              <label className="o">
                <span>Mật khẩu</span>
                <input
                  type="password"
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  placeholder="Nhập mật khẩu"
                  autoComplete="current-password"
                  required
                />
              </label>

              <div>
                <button type="submit" className="btn chinh" disabled={loginBusy}>
                  {loginBusy ? 'Đang đăng nhập…' : 'Đăng nhập'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>
    );
  }

  const isAdmin = currentUser.role === 'admin';

  // 2. Authenticated view
  return (
    <section id="tab-quan-tri" className="tq">
      {/* Thông tin tài khoản đang đăng nhập */}
      <div className="panel">
        <header>
          <h2>{isAdmin ? 'Quản trị trang & Tài khoản đang đăng nhập' : 'Thông tin tài khoản'}</h2>
          <button type="button" className="btn nho" onClick={onLogout}>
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
              <span className="num" style={{ color: 'var(--ink-2)' }}>
                {currentUser.phone}
              </span>
              {currentUser.unitName ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span style={{ color: 'var(--ink-2)' }}>{currentUser.unitName}</span>
                </>
              ) : null}
            </div>
            <span className="chuthich">
              {isAdmin
                ? 'Toàn quyền xem toàn bộ nhiệm vụ, thêm/sửa/xóa nhiệm vụ, đồng bộ Drive, quản lý tài khoản và cấp quyền quản trị.'
                : 'Được xem toàn bộ các nhiệm vụ trên hệ thống, thống kê tổng quan, xếp hạng cấp xã, nhật ký cập nhật và xuất báo cáo Word; không có quyền chỉnh sửa.'}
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

      {/* Tạo & phân quyền tài khoản (Admin only) */}
      {isAdmin && (
        <>
          <div className="panel">
            <header>
              <h2>Tạo tài khoản mới</h2>
              <span className="chuthich">
                Mọi tài khoản được cấp đều xem toàn bộ các nhiệm vụ trên hệ thống; mặc định ở chế độ
                chỉ xem (không được chỉnh sửa)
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
                    <span>Số điện thoại *</span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="Ví dụ: 0912345678"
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
                    <span>Mật khẩu *</span>
                    <input
                      type="password"
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      placeholder="Tối thiểu 6 ký tự"
                      minLength={6}
                      required
                    />
                  </label>

                  <div className="o" style={{ justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn chinh" disabled={createBusy}>
                      {createBusy ? 'Đang tạo tài khoản…' : '+ Tạo tài khoản'}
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
                  placeholder="Tìm theo số điện thoại, họ tên, đơn vị…"
                  aria-label="Tìm tài khoản"
                />
              </div>

              {roleChangeTarget && (
                <div className="admin-inline-confirm" role="region" aria-live="polite">
                  <h3>
                    {roleChangeTarget.nextRole === 'admin'
                      ? `Cấp quyền quản trị cho ${roleChangeTarget.account.fullName} (${roleChangeTarget.account.phone})?`
                      : `Hủy quyền quản trị của ${roleChangeTarget.account.fullName} (${roleChangeTarget.account.phone})?`}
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

              {resetTarget && (
                <form
                  onSubmit={handleConfirmResetPassword}
                  className="admin-inline-confirm"
                >
                  <div className="drive-connected-bar">
                    <span>
                      Đặt lại mật khẩu cho <b>{resetTarget.fullName}</b> ({resetTarget.phone}):
                    </span>
                    <div className="drive-actions">
                      <input
                        type="password"
                        value={resetPass}
                        onChange={(e) => setResetPass(e.target.value)}
                        placeholder="Mật khẩu mới (>= 6 ký tự)"
                        minLength={6}
                        style={{ width: '220px' }}
                        required
                      />
                      <button type="submit" className="btn nho chinh">
                        Lưu mật khẩu
                      </button>
                      <button
                        type="button"
                        className="btn nho"
                        onClick={() => {
                          setResetTarget(null);
                          setResetPass('');
                        }}
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {deleteTarget && (
                <div className="xh-canh do" style={{ marginBottom: '12px' }}>
                  <h3>
                    Xác nhận xóa tài khoản {deleteTarget.fullName} ({deleteTarget.phone})?
                  </h3>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                    <button
                      type="button"
                      className="btn nho chinh"
                      onClick={() => void handleConfirmDeleteAccount()}
                    >
                      Xác nhận xóa
                    </button>
                    <button
                      type="button"
                      className="btn nho"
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
                      <th style={{ textAlign: 'left' }}>Số điện thoại</th>
                      <th style={{ textAlign: 'left' }}>Họ và tên</th>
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
                        <td colSpan={7} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                          {loadingAccounts
                            ? 'Đang tải danh sách tài khoản…'
                            : 'Không tìm thấy tài khoản phù hợp.'}
                        </td>
                      </tr>
                    ) : (
                      filteredAccounts.map((acc) => {
                        const isSelf = acc.id === currentUser.id;
                        const accIsAdmin = acc.role === 'admin';
                        return (
                          <tr key={acc.id}>
                            <td className="num" style={{ textAlign: 'left', fontWeight: 700 }}>
                              {acc.phone}
                            </td>
                            <td style={{ textAlign: 'left' }}>
                              {acc.fullName}
                              {isSelf ? (
                                <span className="chuthich" style={{ marginLeft: '6px' }}>
                                  (đang đăng nhập)
                                </span>
                              ) : null}
                            </td>
                            <td style={{ textAlign: 'left' }}>{acc.unitName || '—'}</td>
                            <td style={{ textAlign: 'left' }}>
                              <span className={`admin-role-tag ${accIsAdmin ? 'is-admin' : 'is-viewer'}`}>
                                {accIsAdmin ? 'Quản trị viên' : 'Chỉ xem'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'left' }}>
                              <span style={{ color: acc.active ? 'var(--st-good)' : 'var(--st-crit)', fontWeight: 600 }}>
                                {acc.active ? 'Hoạt động' : 'Đã khóa'}
                              </span>
                            </td>
                            <td className="num" style={{ textAlign: 'left' }}>
                              {gioVN(acc.createdAt)}
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                                {!isSelf && (
                                  <button
                                    type="button"
                                    className={`btn nho${accIsAdmin ? '' : ' chinh'}`}
                                    onClick={() => {
                                      setResetTarget(null);
                                      setDeleteTarget(null);
                                      setRoleChangeTarget({
                                        account: acc,
                                        nextRole: accIsAdmin ? 'viewer' : 'admin',
                                      });
                                    }}
                                  >
                                    {accIsAdmin ? 'Hủy quyền QT' : 'Cấp quyền quản trị'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn nho"
                                  onClick={() => {
                                    setRoleChangeTarget(null);
                                    setDeleteTarget(null);
                                    setResetTarget(acc);
                                    setResetPass('');
                                  }}
                                >
                                  Đổi MK
                                </button>
                                {!isSelf && (
                                  <>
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
                                        setResetTarget(null);
                                        setDeleteTarget(acc);
                                      }}
                                    >
                                      Xóa
                                    </button>
                                  </>
                                )}
                              </div>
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

      {/* Đổi mật khẩu cá nhân (tất cả tài khoản đã đăng nhập) */}
      <div className="panel" style={{ maxWidth: '520px' }}>
        <header>
          <h2>Đổi mật khẩu cá nhân</h2>
        </header>
        <div className="than">
          <form onSubmit={handleChangeOwnPassword} className="drive-config">
            <label className="o">
              <span>Mật khẩu hiện tại</span>
              <input
                type="password"
                value={ownCurrentPass}
                onChange={(e) => setOwnCurrentPass(e.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <label className="o">
              <span>Mật khẩu mới (tối thiểu 6 ký tự)</span>
              <input
                type="password"
                value={ownNewPass}
                onChange={(e) => setOwnNewPass(e.target.value)}
                minLength={6}
                autoComplete="new-password"
                required
              />
            </label>
            <div>
              <button type="submit" className="btn nho chinh" disabled={ownBusy}>
                {ownBusy ? 'Đang cập nhật…' : 'Cập nhật mật khẩu'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
