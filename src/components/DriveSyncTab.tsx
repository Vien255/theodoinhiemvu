import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  DRIVE_VIDEO_FOLDER_NAME,
  buildEffectiveUnitMappings,
  isDriveFileAnalyzable,
  parseDriveFolderOverride,
  type DriveUploadedVideoFile,
} from '../services/googleDrive';
import {
  formatVideoSize,
  type VideoDriveFolderConfig,
  type VideoItem,
} from '../services/videoLibrary';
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
  scope?: 'commune' | 'party';
  onChangeScope?: (scope: 'commune' | 'party') => void;
  communeUnitCount?: number;
  partyUnitCount?: number;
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
  videoDriveFolder: VideoDriveFolderConfig | null;
  appVideos: VideoItem[];
  driveVideos: DriveUploadedVideoFile[];
  loadingDriveVideos: boolean;
  driveVideoError: string | null;
  onEnsureAndLoadVideoFolder: () => void;
  onSyncAppVideoToDrive?: (video: VideoItem) => void;
  syncingAppVideoId?: string | null;
}

export function DriveSyncTab({
  scope = 'commune',
  onChangeScope,
  communeUnitCount,
  partyUnitCount,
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
  videoDriveFolder,
  appVideos,
  driveVideos,
  loadingDriveVideos,
  driveVideoError,
  onEnsureAndLoadVideoFolder,
  onSyncAppVideoToDrive,
  syncingAppVideoId,
}: DriveSyncTabProps) {
  const [fileQuery, setFileQuery] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'matched' | 'unmatched'>('all');
  const [videoSearchQuery, setVideoSearchQuery] = useState('');

  useEffect(() => {
    setFileQuery('');
    setUnitFilter('');
    setStatusFilter('all');
  }, [scope]);

  const effectiveVideoFolderUrl = useMemo(
    () =>
      videoDriveFolder?.folderUrl ||
      appVideos.find((v) => v.driveFolderUrl)?.driveFolderUrl ||
      '',
    [videoDriveFolder, appVideos]
  );

  const combinedDriveVideos = useMemo(() => {
    const q = boDau(videoSearchQuery.trim());
    const seenIds = new Set<string>();
    const rows: Array<{
      key: string;
      title: string;
      fileName: string;
      size: number;
      createdAt: string;
      webViewLink?: string;
      source: 'drive' | 'app';
      appVideo?: VideoItem;
    }> = [];

    for (const appVideo of appVideos) {
      if (appVideo.driveFileId) seenIds.add(appVideo.driveFileId);
      rows.push({
        key: `app-${appVideo.id}`,
        title: appVideo.title,
        fileName: appVideo.fileName,
        size: appVideo.size,
        createdAt: appVideo.createdAt,
        webViewLink: appVideo.driveWebViewLink,
        source: appVideo.driveWebViewLink ? 'drive' : 'app',
        appVideo,
      });
    }

    for (const df of driveVideos) {
      if (seenIds.has(df.fileId)) continue;
      seenIds.add(df.fileId);
      rows.push({
        key: `drive-${df.fileId}`,
        title: df.name.replace(/\.[^.]+$/, ''),
        fileName: df.name,
        size: df.size,
        createdAt: df.createdTime || df.modifiedTime || '',
        webViewLink: df.webViewLink,
        source: 'drive',
      });
    }

    if (!q) return rows;
    return rows.filter((r) =>
      boDau(`${r.title} ${r.fileName}`).includes(q)
    );
  }, [appVideos, driveVideos, videoSearchQuery]);

  const isPartyScope = scope === 'party';

  const taskById = useMemo(() => {
    const map = new Map<string, Task>();
    for (const t of tasks) map.set(t.id, t);
    return map;
  }, [tasks]);

  const displayMappings: UnitDriveMapping[] = useMemo(
    () => buildEffectiveUnitMappings(unitNames, mappings, customOverrides, discoveredFolders),
    [unitNames, mappings, customOverrides, discoveredFolders]
  );

  const linkedUnitsCount = useMemo(
    () => displayMappings.filter((m) => m.matchType !== 'unlinked').length,
    [displayMappings]
  );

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
          <h2>
            {isPartyScope
              ? 'Liên kết Google Drive minh chứng Tổ chức cơ sở Đảng'
              : 'Liên kết Google Drive tự động cập nhật minh chứng'}
          </h2>
          <span className="chuthich">
            {summary
              ? `Đồng bộ gần nhất lúc ${gioVN(summary.lastSyncedAt)}`
              : 'Khớp tên thư mục đơn vị, đọc ngày ban hành văn bản và đối chiếu hạn hoàn thành'}
          </span>
        </header>

        <div className="than">
          <div className="drive-config">
            {onChangeScope ? (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                <button
                  type="button"
                  className={!isPartyScope ? 'btn nho chinh' : 'btn nho'}
                  onClick={() => onChangeScope('commune')}
                >
                  Đơn vị cấp xã ({communeUnitCount ?? unitNames.length})
                </button>
                <button
                  type="button"
                  className={isPartyScope ? 'btn nho chinh' : 'btn nho'}
                  onClick={() => onChangeScope('party')}
                >
                  Tổ chức cơ sở Đảng ({partyUnitCount ?? 18})
                </button>
              </div>
            ) : null}

            <div className="drive-url-row">
              <label className="o" style={{ flex: '1 1 360px' }}>
                <span>
                  {isPartyScope
                    ? 'Đường dẫn thư mục Google Drive gốc (chứa thư mục của các chi bộ, đảng bộ trực thuộc)'
                    : 'Đường dẫn thư mục Google Drive gốc (chứa thư mục của các đơn vị)'}
                </span>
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
                    Ứng dụng yêu cầu quyền đọc thư mục minh chứng và lưu video tải lên vào mục{' '}
                    <b>{DRIVE_VIDEO_FOLDER_NAME}</b> trên Google Drive quản trị.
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
                    {linkedUnitsCount}/{unitNames.length} đơn vị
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
          <h2>
            {isPartyScope
              ? 'Liên kết thư mục Drive theo từng tổ chức cơ sở Đảng'
              : 'Liên kết thư mục Drive theo từng cơ quan, đơn vị'}
          </h2>
          <span className="chuthich">
            {isPartyScope
              ? 'Hệ thống tự động khớp theo tên chi bộ / đảng bộ trong thư mục Drive (ví dụ: "Chi bộ Thôn A Xóc - Cha Lỳ") hoặc chọn / dán link thủ công'
              : 'Đặt tên thư mục con trùng tên đơn vị (ví dụ: "Ủy ban kiểm tra Đảng ủy") hoặc chọn thư mục tương ứng'}
          </span>
        </header>
        <div className="than">
          <div className="cuon">
            <table className="tk">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>
                    {isPartyScope
                      ? 'Tổ chức cơ sở Đảng trong ứng dụng'
                      : 'Cơ quan, đơn vị trong ứng dụng'}
                  </th>
                  <th style={{ textAlign: 'left' }}>Thư mục Google Drive liên kết</th>
                  <th style={{ textAlign: 'left' }}>Trạng thái liên kết</th>
                  <th>Số tệp</th>
                  <th>Khớp nhiệm vụ</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {displayMappings.map((m) => (
                  <UnitMappingRow
                    key={m.unitName}
                    mapping={m}
                    discoveredFolders={discoveredFolders}
                    rawOverride={customOverrides[m.unitName] || ''}
                    onChangeUnitOverride={onChangeUnitOverride}
                  />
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

      {/* Panel 4: Mục lưu Video tải lên trên Google Drive quản trị */}
      <div className="panel">
        <header>
          <h2>Mục lưu Video tải lên trên Google Drive quản trị</h2>
          <span className="chuthich">
            Mỗi video tải lên từ thanh bên trái sẽ tự động lưu bản sao vào thư mục con &ldquo;
            {DRIVE_VIDEO_FOLDER_NAME}&rdquo; trong Drive quản trị
          </span>
        </header>
        <div className="than">
          <div className="drive-config">
            <div className="drive-connected-bar">
              <div className="drive-user">
                {effectiveVideoFolderUrl ? (
                  <span className="pill xong">
                    <i className="cham good" />
                    Đã sẵn sàng thư mục &ldquo;{DRIVE_VIDEO_FOLDER_NAME}&rdquo;
                  </span>
                ) : (
                  <span className="pill saphan">
                    <i className="cham warn" />
                    Chưa khởi tạo thư mục &ldquo;{DRIVE_VIDEO_FOLDER_NAME}&rdquo; trên Drive
                  </span>
                )}
                {videoDriveFolder?.updatedAt ? (
                  <span className="chuthich">
                    Cập nhật: {gioVN(videoDriveFolder.updatedAt)}
                  </span>
                ) : null}
              </div>

              <div className="drive-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {effectiveVideoFolderUrl ? (
                  <a
                    href={effectiveVideoFolderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn chinh"
                    style={{ textDecoration: 'none' }}
                  >
                    Mở mục &ldquo;{DRIVE_VIDEO_FOLDER_NAME}&rdquo; trên Drive
                  </a>
                ) : null}
                {hasToken ? (
                  <button
                    type="button"
                    className={effectiveVideoFolderUrl ? 'btn' : 'btn chinh'}
                    disabled={loadingDriveVideos}
                    onClick={onEnsureAndLoadVideoFolder}
                  >
                    {loadingDriveVideos
                      ? 'Đang kiểm tra thư mục Drive…'
                      : effectiveVideoFolderUrl
                        ? 'Quét lại mục Video trên Drive'
                        : `Tạo & mở mục "${DRIVE_VIDEO_FOLDER_NAME}"`}
                  </button>
                ) : (
                  <button type="button" className="btn" onClick={onSignIn} disabled={isLoggingIn}>
                    {isLoggingIn
                      ? 'Đang kết nối Google…'
                      : 'Kết nối Google để đồng bộ mục Video'}
                  </button>
                )}
              </div>
            </div>

            {driveVideoError ? (
              <div className="canhbao" role="alert" style={{ marginBottom: 0 }}>
                <span className="bieu" aria-hidden="true">
                  !
                </span>
                <p>{driveVideoError}</p>
              </div>
            ) : null}

            <div className="loc" style={{ marginBottom: 0 }}>
              <label className="o rong">
                <span>Tìm video theo tên</span>
                <input
                  type="search"
                  value={videoSearchQuery}
                  onChange={(e) => setVideoSearchQuery(e.target.value)}
                  placeholder="Nhập tên video hoặc tên tệp để tìm lại..."
                />
              </label>
            </div>

            <div className="cuon">
              <table className="tk">
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>Tên video hiển thị</th>
                    <th style={{ textAlign: 'left' }}>Tên tệp</th>
                    <th>Dung lượng</th>
                    <th style={{ textAlign: 'left' }}>Thời gian tải lên</th>
                    <th style={{ textAlign: 'left' }}>Lưu trên Google Drive</th>
                  </tr>
                </thead>
                <tbody>
                  {combinedDriveVideos.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                        {videoSearchQuery.trim()
                          ? 'Không tìm thấy video nào khớp từ khóa tìm kiếm.'
                          : 'Chưa có video nào trong thư viện hoặc mục lưu trên Google Drive.'}
                      </td>
                    </tr>
                  ) : (
                    combinedDriveVideos.map((row) => (
                      <tr key={row.key}>
                        <td style={{ textAlign: 'left', fontWeight: 600 }}>{row.title}</td>
                        <td style={{ textAlign: 'left', color: 'var(--ink-2)' }}>{row.fileName}</td>
                        <td className="num">{formatVideoSize(row.size)}</td>
                        <td style={{ textAlign: 'left' }}>
                          {row.createdAt ? gioVN(row.createdAt) : '—'}
                        </td>
                        <td style={{ textAlign: 'left' }}>
                          {row.webViewLink ? (
                            <a
                              href={row.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="lienket"
                            >
                              Mở video trên Drive
                            </a>
                          ) : row.appVideo && onSyncAppVideoToDrive ? (
                            <button
                              type="button"
                              className="btn nho"
                              disabled={syncingAppVideoId === row.appVideo.id}
                              onClick={() => onSyncAppVideoToDrive(row.appVideo!)}
                            >
                              {syncingAppVideoId === row.appVideo.id
                                ? 'Đang lưu lên Drive…'
                                : 'Lưu vào Drive'}
                            </button>
                          ) : (
                            <span style={{ color: 'var(--ink-3)' }}>Chưa đồng bộ Drive</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

interface UnitMappingRowProps {
  mapping: UnitDriveMapping;
  discoveredFolders: DriveFolderInfo[];
  rawOverride: string;
  onChangeUnitOverride: (unitName: string, folderId: string) => void;
}

function UnitMappingRow({
  mapping: m,
  discoveredFolders,
  rawOverride,
  onChangeUnitOverride,
}: UnitMappingRowProps) {
  const overrideId = parseDriveFolderOverride(rawOverride);
  const isCustomExternal =
    Boolean(overrideId) && !discoveredFolders.some((f) => f.id === overrideId);
  const [editingLink, setEditingLink] = useState(false);
  const [linkDraft, setLinkDraft] = useState(
    overrideId ? m.folderUrl || rawOverride : ''
  );
  const [linkErr, setLinkErr] = useState('');

  useEffect(() => {
    setLinkDraft(overrideId ? m.folderUrl || rawOverride : '');
    setLinkErr('');
  }, [overrideId, m.folderUrl, rawOverride]);

  const applyCustomLink = () => {
    const trimmed = linkDraft.trim();
    if (!trimmed) {
      setLinkErr('');
      setEditingLink(false);
      onChangeUnitOverride(m.unitName, '');
      return;
    }
    const parsedId = parseDriveFolderOverride(trimmed);
    if (!parsedId) {
      setLinkErr('Link hoặc ID thư mục Google Drive chưa hợp lệ.');
      return;
    }
    setLinkErr('');
    setEditingLink(false);
    onChangeUnitOverride(m.unitName, parsedId);
  };

  return (
    <tr>
      <td style={{ textAlign: 'left', fontWeight: 600 }}>{m.unitName}</td>
      <td style={{ textAlign: 'left' }}>
        {discoveredFolders.length > 0 && !editingLink ? (
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              aria-label={`Chọn thư mục Drive cho ${m.unitName}`}
              value={overrideId || m.folderId}
              onChange={(e) => onChangeUnitOverride(m.unitName, e.target.value)}
              style={{ maxWidth: '250px' }}
            >
              <option value="">-- Tự động khớp theo tên --</option>
              {isCustomExternal ? (
                <option value={overrideId}>
                  {m.folderName || `Link Drive riêng (${overrideId.slice(0, 10)}…)`}
                </option>
              ) : m.folderId && !discoveredFolders.some((f) => f.id === m.folderId) ? (
                <option value={m.folderId}>{m.folderName || m.unitName}</option>
              ) : null}
              {discoveredFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn nho"
              onClick={() => setEditingLink(true)}
              title="Dán đường dẫn thư mục Drive riêng cho đơn vị này"
            >
              Dán link
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {m.folderName && !overrideId && !editingLink ? (
              <small style={{ color: 'var(--ink-2)' }}>Tự động: {m.folderName}</small>
            ) : null}
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="url"
                aria-label={`Đường dẫn Google Drive cho ${m.unitName}`}
                value={linkDraft}
                onChange={(e) => {
                  setLinkDraft(e.target.value);
                  if (linkErr) setLinkErr('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyCustomLink();
                  }
                }}
                placeholder="Dán link hoặc ID thư mục Drive..."
                style={{ minWidth: '210px', maxWidth: '280px', fontSize: '12.5px' }}
              />
              <button type="button" className="btn nho chinh" onClick={applyCustomLink}>
                Lưu
              </button>
              {overrideId ? (
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => {
                    setLinkDraft('');
                    setLinkErr('');
                    setEditingLink(false);
                    onChangeUnitOverride(m.unitName, '');
                  }}
                >
                  Xóa
                </button>
              ) : editingLink ? (
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => {
                    setLinkErr('');
                    setEditingLink(false);
                  }}
                >
                  Hủy
                </button>
              ) : null}
            </div>
            {linkErr ? (
              <small style={{ color: 'var(--st-crit)' }}>{linkErr}</small>
            ) : null}
          </div>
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
  );
}

