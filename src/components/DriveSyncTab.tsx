import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { isDriveFileAnalyzable } from '../services/googleDrive';
import type {
  DriveFolderInfo,
  DriveScannedFile,
  DriveSyncSummary,
  Task,
  UnitDriveMapping,
} from '../types/mission';
import {
  boDau,
  diffDaysISO,
  gioVN,
  hopLeISO,
  ngayVN,
  tinhTrang,
} from '../utils/missionHelpers';
import { GoogleSignInButton } from './GoogleSignInButton';
import { StatusPill } from './StatusPill';

interface DriveSyncTabProps {
  driveUrl: string;
  onChangeDriveUrl: (url: string) => void;
  onResetDriveUrl: () => void;
  user: User | null;
  hasToken: boolean;
  isLoggingIn: boolean;
  isSyncing: boolean;
  syncError: string | null;
  autoSyncEnabled: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  autoCreateMissingTasks: boolean;
  onToggleAutoCreateMissingTasks: (enabled: boolean) => void;
  autoAnalyzeDocs: boolean;
  onToggleAutoAnalyzeDocs: (enabled: boolean) => void;
  analyzingProgress: { done: number; total: number; currentName: string } | null;
  analyzingFileId: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
  onAnalyzeAllDocs: () => void;
  onAnalyzeSingleFile: (file: DriveScannedFile) => void;
  unitNames: string[];
  discoveredFolders: DriveFolderInfo[];
  customOverrides: Record<string, string>;
  onChangeUnitOverride: (unitName: string, folderId: string) => void;
  mappings: UnitDriveMapping[];
  scannedFiles: DriveScannedFile[];
  summary: DriveSyncSummary | null;
  tasks: Task[];
  onSelectTask: (taskId: string) => void;
  onCreateTaskFromFile: (file: DriveScannedFile) => void;
}

export function DriveSyncTab({
  driveUrl,
  onChangeDriveUrl,
  onResetDriveUrl,
  user,
  hasToken,
  isLoggingIn,
  isSyncing,
  syncError,
  autoSyncEnabled,
  onToggleAutoSync,
  autoCreateMissingTasks,
  onToggleAutoCreateMissingTasks,
  autoAnalyzeDocs,
  onToggleAutoAnalyzeDocs,
  analyzingProgress,
  analyzingFileId,
  onSignIn,
  onSignOut,
  onSyncNow,
  onAnalyzeAllDocs,
  onAnalyzeSingleFile,
  unitNames,
  discoveredFolders,
  customOverrides,
  onChangeUnitOverride,
  mappings,
  scannedFiles,
  summary,
  tasks,
  onSelectTask,
  onCreateTaskFromFile,
}: DriveSyncTabProps) {
  const [fileQuery, setFileQuery] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'matched' | 'unmatched'>('all');

  const taskById = useMemo(() => {
    const map = new Map<string, Task>();
    for (const t of tasks) map.set(t.id, t);
    return map;
  }, [tasks]);

  const displayMappings: UnitDriveMapping[] = useMemo(() => {
    if (mappings.length > 0) return mappings;
    return unitNames.map((unitName) => ({
      unitName,
      folderId: '',
      folderName: '',
      folderUrl: '',
      fileCount: 0,
      matchedCount: 0,
      matchType: 'unlinked',
    }));
  }, [mappings, unitNames]);

  const filteredFiles = useMemo(() => {
    const q = boDau(fileQuery.trim());
    return scannedFiles.filter((f) => {
      if (unitFilter && f.unitName !== unitFilter) return false;
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (q) {
        const hay = boDau(
          [
            f.name,
            f.extractedCode,
            f.unitName,
            f.folderName,
            f.matchedTaskMa || '',
            f.docSymbol || '',
            f.aiSummary || '',
            f.keyResults || '',
          ].join(' ')
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scannedFiles, fileQuery, unitFilter, statusFilter]);

  const analyzableCount = useMemo(
    () => scannedFiles.filter((f) => isDriveFileAnalyzable(f.mimeType)).length,
    [scannedFiles]
  );

  const renderDateSourceLabel = (f: DriveScannedFile) => {
    if (f.dateSource === 'document') {
      return (
        <small style={{ color: 'var(--st-good)', fontWeight: 600 }}>
          Đọc từ nội dung văn bản{f.docDateRaw ? ` (${f.docDateRaw})` : ''}
        </small>
      );
    }
    if (f.dateSource === 'filename') {
      return <small>Trích từ tên tệp</small>;
    }
    if (f.dateSource === 'modifiedTime') {
      return <small>Theo ngày tải tệp lên Drive</small>;
    }
    return null;
  };

  const renderDeadlineComparison = (f: DriveScannedFile, matchedTask?: Task) => {
    if (!matchedTask) return null;
    if (matchedTask.han && hopLeISO(matchedTask.han)) {
      if (f.docDate && hopLeISO(f.docDate)) {
        if (f.docDate > matchedTask.han) {
          const daysLate = Math.max(1, diffDaysISO(f.docDate, matchedTask.han));
          return (
            <div style={{ marginTop: '4px' }}>
              <span className="pill saphan">
                <i className="cham warn" />
                Trễ hạn {daysLate} ngày
              </span>
              <small>Hạn giao: {ngayVN(matchedTask.han)}</small>
            </div>
          );
        }
        return (
          <div style={{ marginTop: '4px' }}>
            <span className="pill xong">
              <i className="cham good" />
              Đúng hạn
            </span>
            <small>Hạn giao: {ngayVN(matchedTask.han)}</small>
          </div>
        );
      }
      return (
        <div style={{ marginTop: '4px' }}>
          <StatusPill status={tinhTrang(matchedTask)} />
        </div>
      );
    }
    return <small style={{ color: 'var(--ink-3)' }}>Nhiệm vụ chưa ấn định hạn</small>;
  };

  const isBusy = isSyncing || analyzingProgress !== null;

  return (
    <section id="tab-lien-ket-drive" className="tq">
      {/* Panel 1: Kết nối & đồng bộ Google Drive */}
      <div className="panel">
        <header>
          <h2>Liên kết Google Drive tự động cập nhật minh chứng</h2>
          <span className="chuthich">
            {summary
              ? `Đồng bộ gần nhất lúc ${gioVN(summary.lastSyncedAt)}`
              : 'Khớp tên thư mục đơn vị, đọc ngày ban hành văn bản và đối chiếu hạn hoàn thành'}
          </span>
        </header>

        <div className="than">
          <div className="drive-config">
            <div className="drive-url-row">
              <label className="o" style={{ flex: '1 1 360px' }}>
                <span>Đường dẫn thư mục Google Drive gốc (chứa thư mục của các đơn vị)</span>
                <input
                  type="url"
                  id="drive-url"
                  value={driveUrl}
                  onChange={(e) => onChangeDriveUrl(e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/..."
                />
              </label>
              <div className="drive-url-actions">
                <a
                  href={driveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn nho"
                  style={{ textDecoration: 'none' }}
                >
                  Mở trên Drive
                </a>
                <button
                  type="button"
                  className="btn nho"
                  onClick={onResetDriveUrl}
                  title="Khôi phục đường dẫn thư mục gốc mặc định"
                >
                  Mặc định
                </button>
              </div>
            </div>

            <div className="drive-auth-bar">
              {!hasToken ? (
                <div className="drive-auth-prompt">
                  <GoogleSignInButton
                    onClick={onSignIn}
                    disabled={isLoggingIn}
                    label={
                      isLoggingIn
                        ? 'Đang kết nối tài khoản Google…'
                        : 'Đăng nhập Google để kết nối Drive'
                    }
                  />
                  <span className="chuthich">
                    Ứng dụng chỉ yêu cầu quyền đọc thư mục và tệp minh chứng trên Google Drive của
                    bạn.
                  </span>
                </div>
              ) : (
                <div className="drive-connected-bar">
                  <div className="drive-user">
                    <span className="pill xong">
                      <i className="cham good" />
                      Đã kết nối Google Drive
                    </span>
                    <span className="drive-user-email">
                      {user?.displayName ? `${user.displayName} (${user.email})` : user?.email}
                    </span>
                  </div>

                  <div className="drive-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn chinh"
                      onClick={onSyncNow}
                      disabled={isBusy}
                    >
                      {isSyncing ? 'Đang quét & đối chiếu Drive…' : 'Đồng bộ minh chứng ngay'}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={onAnalyzeAllDocs}
                      disabled={isBusy || analyzableCount === 0}
                      title="Đọc nội dung tài liệu PDF, Word, Google Docs để trích xuất ngày ban hành văn bản"
                    >
                      {analyzingProgress
                        ? `Đang phân tích (${analyzingProgress.done}/${analyzingProgress.total})…`
                        : 'Phân tích nội dung tài liệu'}
                    </button>
                    <button type="button" className="btn nho" onClick={onSignOut}>
                      Ngắt kết nối
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="drive-options">
              <label className="drive-check">
                <input
                  type="checkbox"
                  checked={autoAnalyzeDocs}
                  onChange={(e) => onToggleAutoAnalyzeDocs(e.target.checked)}
                />
                <span>
                  Tự động phân tích nội dung tài liệu mới/cập nhật khi đồng bộ Drive để nhận diện
                  ngày ban hành văn bản và hạn hoàn thành
                </span>
              </label>

              <label className="drive-check">
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  onChange={(e) => onToggleAutoSync(e.target.checked)}
                />
                <span>Tự động quét và cập nhật minh chứng định kỳ mỗi 5 phút khi đang mở</span>
              </label>

              <label className="drive-check">
                <input
                  type="checkbox"
                  checked={autoCreateMissingTasks}
                  onChange={(e) => onToggleAutoCreateMissingTasks(e.target.checked)}
                />
                <span>
                  Tự động tạo nhiệm vụ mới nếu mã tài liệu minh chứng (VD: NV-BT-01) chưa có trong
                  danh sách
                </span>
              </label>
            </div>

            {analyzingProgress && (
              <div className="canhbao" role="status" style={{ marginBottom: 0 }}>
                <span className="bieu" aria-hidden="true">
                  …
                </span>
                <p>
                  Đang đọc nội dung tài liệu ({analyzingProgress.done}/{analyzingProgress.total}):{' '}
                  <b>{analyzingProgress.currentName}</b>
                </p>
              </div>
            )}

            {syncError && (
              <div className="canhbao" role="alert" style={{ marginBottom: 0 }}>
                <span className="bieu" aria-hidden="true">
                  !
                </span>
                <p>{syncError}</p>
              </div>
            )}

            {summary && (
              <div className="drive-stats-strip">
                <div>
                  <span className="chuthich">Thư mục đơn vị tìm thấy</span>
                  <b className="num">
                    {summary.linkedUnits}/{unitNames.length} đơn vị
                  </b>
                  <small className="chuthich">({summary.totalSubfolders} thư mục con)</small>
                </div>
                <div>
                  <span className="chuthich">Tổng tệp minh chứng</span>
                  <b className="num">{summary.totalFiles} tệp</b>
                </div>
                <div>
                  <span className="chuthich">Đã khớp mã nhiệm vụ</span>
                  <b className="num" style={{ color: 'var(--st-good)' }}>
                    {summary.matchedFiles} tệp
                  </b>
                  <small className="chuthich">({summary.updatedTasks} nhiệm vụ cập nhật)</small>
                </div>
                <div>
                  <span className="chuthich">Chưa khớp mã</span>
                  <b
                    className="num"
                    style={{
                      color: summary.unmatchedFiles > 0 ? 'var(--st-warn)' : 'var(--ink-2)',
                    }}
                  >
                    {summary.unmatchedFiles} tệp
                  </b>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Panel 2: Liên kết từng đơn vị với thư mục Drive */}
      <div className="panel">
        <header>
          <h2>Liên kết thư mục Drive theo từng cơ quan, đơn vị</h2>
          <span className="chuthich">
            Đặt tên thư mục con trùng tên đơn vị (ví dụ: &ldquo;Ủy ban kiểm tra Đảng ủy&rdquo;) hoặc
            chọn thư mục tương ứng
          </span>
        </header>
        <div className="than">
          <div className="cuon">
            <table className="tk">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Cơ quan, đơn vị trong ứng dụng</th>
                  <th style={{ textAlign: 'left' }}>Thư mục Google Drive liên kết</th>
                  <th style={{ textAlign: 'left' }}>Trạng thái liên kết</th>
                  <th>Số tệp</th>
                  <th>Khớp nhiệm vụ</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {displayMappings.map((m) => (
                  <tr key={m.unitName}>
                    <td style={{ textAlign: 'left', fontWeight: 600 }}>{m.unitName}</td>
                    <td style={{ textAlign: 'left' }}>
                      {discoveredFolders.length > 0 ? (
                        <select
                          aria-label={`Chọn thư mục Drive cho ${m.unitName}`}
                          value={customOverrides[m.unitName] ?? m.folderId}
                          onChange={(e) => onChangeUnitOverride(m.unitName, e.target.value)}
                          style={{ maxWidth: '300px' }}
                        >
                          <option value="">-- Tự động khớp theo tên --</option>
                          {discoveredFolders.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      ) : m.folderName ? (
                        <span>{m.folderName}</span>
                      ) : (
                        <span style={{ color: 'var(--ink-3)' }}>
                          Chưa quét (bấm Đồng bộ để tải thư mục)
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'left' }}>
                      {m.matchType === 'auto' ? (
                        <span className="pill xong">
                          <i className="cham good" />
                          Tự động liên kết
                        </span>
                      ) : m.matchType === 'manual' ? (
                        <span className="pill dang">
                          <i className="cham neutral" />
                          Liên kết thủ công
                        </span>
                      ) : (
                        <span className="pill saphan">
                          <i className="cham warn" />
                          Chưa liên kết thư mục
                        </span>
                      )}
                    </td>
                    <td className="num">{m.fileCount}</td>
                    <td className="num" style={{ fontWeight: m.matchedCount ? 700 : 400 }}>
                      {m.matchedCount}
                    </td>
                    <td>
                      {m.folderUrl ? (
                        <a
                          href={m.folderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="lienket"
                        >
                          Mở thư mục
                        </a>
                      ) : (
                        <span style={{ color: 'var(--ink-3)' }}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="chuthich" style={{ marginTop: '10px' }}>
            Quy ước đặt tên tài liệu minh chứng để hệ thống tự động khớp chính xác:{' '}
            <b>Mã nhiệm vụ_Số ký hiệu văn bản_ngày.tháng.năm</b> (ví dụ:{' '}
            <i>NV-UBKT-01_BC 12-UBKT_25.11.2026.pdf</i>). Khi bật phân tích nội dung, hệ thống sẽ
            tự đọc văn bản PDF, Word, Google Docs hoặc ảnh chụp để nhận diện ngày ban hành chính
            thức và đối chiếu trễ hạn/quá hạn.
          </p>
        </div>
      </div>

      {/* Panel 3: Danh sách tệp minh chứng đã quét */}
      <div className="panel">
        <header>
          <h2>Tài liệu minh chứng quét từ Google Drive</h2>
          <span className="chuthich">
            {scannedFiles.length > 0
              ? `Hiển thị ${filteredFiles.length}/${scannedFiles.length} tệp`
              : 'Chưa có dữ liệu quét'}
          </span>
        </header>
        <div className="than">
          <div className="loc" style={{ marginBottom: '12px' }}>
            <label className="o rong">
              <span>Tìm theo tên tệp, mã minh chứng, đơn vị, tóm tắt</span>
              <input
                type="search"
                value={fileQuery}
                onChange={(e) => setFileQuery(e.target.value)}
                placeholder="Ví dụ: NV-UBKT-01, báo cáo..."
              />
            </label>
            <label className="o">
              <span>Đơn vị</span>
              <select value={unitFilter} onChange={(e) => setUnitFilter(e.target.value)}>
                <option value="">Tất cả đơn vị</option>
                {unitNames.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
            <label className="o">
              <span>Trạng thái khớp mã</span>
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | 'matched' | 'unmatched')
                }
              >
                <option value="all">Tất cả</option>
                <option value="matched">Đã khớp nhiệm vụ</option>
                <option value="unmatched">Chưa khớp nhiệm vụ</option>
              </select>
            </label>
          </div>

          <div className="cuon">
            <table className="tk">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Tên tài liệu minh chứng trên Drive</th>
                  <th style={{ textAlign: 'left' }}>Đơn vị / Thư mục</th>
                  <th style={{ textAlign: 'left' }}>Mã trích xuất</th>
                  <th style={{ textAlign: 'left' }}>Ngày ban hành văn bản</th>
                  <th style={{ textAlign: 'left' }}>Khớp nhiệm vụ &amp; đối chiếu hạn</th>
                  <th style={{ textAlign: 'left' }}>Phân tích nội dung</th>
                </tr>
              </thead>
              <tbody>
                {filteredFiles.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                      {scannedFiles.length === 0
                        ? hasToken
                          ? 'Bấm "Đồng bộ minh chứng ngay" để quét các thư mục đơn vị trên Google Drive.'
                          : 'Hãy đăng nhập Google ở trên để kết nối và quét minh chứng từ thư mục Drive.'
                        : 'Không có tài liệu minh chứng nào khớp bộ lọc.'}
                    </td>
                  </tr>
                ) : (
                  filteredFiles.map((f) => {
                    const matchedTask = f.matchedTaskId ? taskById.get(f.matchedTaskId) : undefined;
                    const analyzable = isDriveFileAnalyzable(f.mimeType);
                    const isRowAnalyzing = analyzingFileId === f.fileId;
                    return (
                      <tr key={`${f.folderId}-${f.fileId}`}>
                        <td style={{ textAlign: 'left' }}>
                          <a
                            href={f.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="lienket"
                            style={{ fontWeight: 600 }}
                          >
                            {f.name}
                          </a>
                          {f.docSymbol ? <small>Số/KH: {f.docSymbol}</small> : null}
                          {f.aiSummary ? (
                            <small style={{ color: 'var(--ink-2)' }}>{f.aiSummary}</small>
                          ) : null}
                          {f.keyResults ? (
                            <small style={{ color: 'var(--st-good)', whiteSpace: 'pre-line' }}>
                              Số liệu chính: {f.keyResults}
                            </small>
                          ) : null}
                          {f.analysisError ? (
                            <small style={{ color: 'var(--st-crit)' }}>{f.analysisError}</small>
                          ) : null}
                        </td>
                        <td style={{ textAlign: 'left' }}>
                          {f.unitName || f.folderName}
                          {f.folderName && f.unitName && f.folderName !== f.unitName ? (
                            <small>Thư mục: {f.folderName}</small>
                          ) : null}
                        </td>
                        <td style={{ textAlign: 'left' }}>
                          {f.extractedCode ? (
                            <span className="num" style={{ fontWeight: 700, color: 'var(--brand)' }}>
                              {f.extractedCode}
                            </span>
                          ) : (
                            <span style={{ color: 'var(--ink-3)' }}>Không rõ mã</span>
                          )}
                        </td>
                        <td style={{ textAlign: 'left' }}>
                          {f.docDate ? (
                            <span className="num" style={{ fontWeight: 600 }}>
                              {ngayVN(f.docDate)}
                            </span>
                          ) : (
                            <span className="num">{gioVN(f.modifiedTime)}</span>
                          )}
                          {renderDateSourceLabel(f)}
                          {f.extractedDeadline ? (
                            <small>Hạn trong VB: {ngayVN(f.extractedDeadline)}</small>
                          ) : null}
                        </td>
                        <td style={{ textAlign: 'left' }}>
                          {f.status === 'matched' && f.matchedTaskId ? (
                            <div>
                              <button
                                type="button"
                                className="ma"
                                onClick={() => onSelectTask(f.matchedTaskId!)}
                              >
                                ✓ {f.matchedTaskMa}
                              </button>
                              {renderDeadlineComparison(f, matchedTask)}
                            </div>
                          ) : (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                flexWrap: 'wrap',
                              }}
                            >
                              <span className="pill saphan">
                                <i className="cham warn" />
                                Chưa có nhiệm vụ khớp
                              </span>
                              {f.extractedCode ? (
                                <button
                                  type="button"
                                  className="btn nho"
                                  onClick={() => onCreateTaskFromFile(f)}
                                >
                                  + Tạo {f.extractedCode}
                                </button>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'left' }}>
                          {!analyzable ? (
                            <span style={{ color: 'var(--ink-3)', fontSize: '12px' }}>
                              Không hỗ trợ
                            </span>
                          ) : !hasToken ? (
                            <span style={{ color: 'var(--ink-3)', fontSize: '12px' }}>
                              Cần kết nối Google
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn nho"
                              disabled={isBusy}
                              onClick={() => onAnalyzeSingleFile(f)}
                            >
                              {isRowAnalyzing
                                ? 'Đang đọc…'
                                : f.analyzedAt
                                  ? 'Phân tích lại'
                                  : 'Đọc văn bản'}
                            </button>
                          )}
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
    </section>
  );
}

