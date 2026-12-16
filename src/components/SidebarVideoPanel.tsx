import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Maximize2,
  Play,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { getAccessToken } from '../services/firebaseAuth';
import {
  DRIVE_VIDEO_FOLDER_NAME,
  DriveAuthExpiredError,
  ensureDriveVideoFolder,
  type DriveUploadedVideoFile,
} from '../services/googleDrive';
import {
  deleteVideoFromLibrary,
  fetchVideoLibrary,
  formatVideoSize,
  getDriveVideoDownloadUrl,
  getDriveVideoPreviewUrl,
  getVideoDownloadUrl,
  getVideoStreamUrl,
  isSupportedVideoFile,
  MAX_VIDEO_UPLOAD_BYTES,
  persistVideoDriveFolderConfig,
  syncExistingVideoToDrive,
  uploadVideoToLibrary,
  type VideoDriveFolderConfig,
  type VideoItem,
} from '../services/videoLibrary';
import { boDau } from '../utils/missionHelpers';

interface SidebarVideoPanelProps {
  canUpload: boolean;
  isAdmin: boolean;
  currentUserId: string;
  isPhoneOnlyEditor: boolean;
  hasDriveToken: boolean;
  driveRootFolderUrl: string;
  driveFolderConfig: VideoDriveFolderConfig | null;
  driveVideos?: DriveUploadedVideoFile[];
  onConnectDrive: () => Promise<string | null>;
  onDriveAuthExpired: () => void;
  onVideosChange?: (videos: VideoItem[]) => void;
  onDriveFolderChange?: (folder: VideoDriveFolderConfig | null) => void;
  onRequestGoogleLogin: () => void;
  onNotify: (message: string) => void;
}

function formatShortDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function SidebarVideoPanel({
  canUpload,
  isAdmin,
  currentUserId,
  isPhoneOnlyEditor,
  hasDriveToken,
  driveRootFolderUrl,
  driveFolderConfig,
  driveVideos = [],
  onConnectDrive,
  onDriveAuthExpired,
  onVideosChange,
  onDriveFolderChange,
  onRequestGoogleLogin,
  onNotify,
}: SidebarVideoPanelProps) {
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [playerMode, setPlayerMode] = useState<'native' | 'drive'>('native');
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [videoTitle, setVideoTitle] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStage, setUploadStage] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [openingDriveFolder, setOpeningDriveFolder] = useState(false);
  const [syncingVideoId, setSyncingVideoId] = useState<string | null>(null);
  const [syncingDrivePct, setSyncingDrivePct] = useState<number | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const inlineVideoRef = useRef<HTMLVideoElement>(null);
  const modalDialogRef = useRef<HTMLDialogElement>(null);
  const modalVideoRef = useRef<HTMLVideoElement>(null);
  const videosRef = useRef<VideoItem[]>(videos);
  videosRef.current = videos;

  useEffect(() => {
    onVideosChange?.(videos);
  }, [videos, onVideosChange]);

  const loadVideos = useCallback(async () => {
    try {
      setLoading(true);
      const { videos: list, driveFolder } = await fetchVideoLibrary();
      setVideos(list);
      if (driveFolder) {
        onDriveFolderChange?.(driveFolder);
      }
      setActiveId((prev) => {
        if (prev && list.some((v) => v.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      // Keep UI quiet on transient load failure
    } finally {
      setLoading(false);
    }
  }, [onDriveFolderChange]);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  const mergedVideos = useMemo(() => {
    const seenDriveIds = new Set<string>();
    const combined: VideoItem[] = [];
    for (const v of videos) {
      if (v.driveFileId) seenDriveIds.add(v.driveFileId);
      combined.push(v);
    }
    for (const df of driveVideos) {
      if (seenDriveIds.has(df.fileId)) continue;
      seenDriveIds.add(df.fileId);
      combined.push({
        id: `drive-${df.fileId}`,
        title: df.name.replace(/\.[^.]+$/, '') || df.name,
        fileName: df.name,
        mimeType: df.mimeType || 'video/mp4',
        size: df.size || 0,
        uploadedById: '',
        uploadedByName: 'Google Drive',
        createdAt: df.createdTime || df.modifiedTime || '',
        localAvailable: false,
        driveFileId: df.fileId,
        driveWebViewLink: df.webViewLink,
        driveFolderId: df.folderId,
        driveFolderUrl: df.folderUrl,
      });
    }
    return combined;
  }, [videos, driveVideos]);

  const filteredVideos = useMemo(() => {
    const q = boDau(searchQuery.trim());
    if (!q) return mergedVideos;
    return mergedVideos.filter((v) => {
      const hay = boDau(`${v.title} ${v.fileName} ${v.uploadedByName || ''}`);
      return hay.includes(q);
    });
  }, [mergedVideos, searchQuery]);

  const activeVideo = useMemo(() => {
    const inFull = mergedVideos.find((v) => v.id === activeId);
    if (inFull) return inFull;
    return filteredVideos[0] ?? mergedVideos[0] ?? null;
  }, [mergedVideos, filteredVideos, activeId]);

  useEffect(() => {
    setPlaybackError(null);
    if (!activeVideo) {
      setPlayerMode('native');
      return;
    }
    if (activeVideo.localAvailable === false && activeVideo.driveFileId) {
      setPlayerMode('drive');
    } else {
      setPlayerMode('native');
    }
  }, [activeVideo?.id, activeVideo?.localAvailable, activeVideo?.driveFileId]);

  const effectiveDriveFolderUrl = useMemo(
    () =>
      driveFolderConfig?.folderUrl ||
      activeVideo?.driveFolderUrl ||
      mergedVideos.find((v) => v.driveFolderUrl)?.driveFolderUrl ||
      '',
    [driveFolderConfig, activeVideo, mergedVideos]
  );

  useEffect(() => {
    const dlg = modalDialogRef.current;
    if (!dlg) return;
    if (modalOpen && activeVideo) {
      inlineVideoRef.current?.pause();
      if (!dlg.open) {
        dlg.showModal();
      }
    } else if (!modalOpen && dlg.open) {
      modalVideoRef.current?.pause();
      dlg.close();
    }
  }, [modalOpen, activeVideo]);

  const handleToggleUpload = () => {
    if (isPhoneOnlyEditor) {
      onNotify('Vui lòng đăng nhập Gmail được cấp quyền để tải video lên.');
      onRequestGoogleLogin();
      return;
    }
    if (!canUpload) return;
    setUploadError(null);
    setUploadOpen((prev) => !prev);
  };

  const handlePickFile = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setPendingFile(null);
      return;
    }
    if (!isSupportedVideoFile(file)) {
      setPendingFile(null);
      setUploadError('Chỉ hỗ trợ định dạng MP4, WebM, MOV, M4V hoặc OGG.');
      return;
    }
    if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
      setPendingFile(null);
      setUploadError('Video vượt quá giới hạn tối đa 2 GB.');
      return;
    }
    setPendingFile(file);
    const defaultTitle = file.name.replace(/\.[^.]+$/, '').trim();
    setVideoTitle((prev) => (prev.trim() ? prev : defaultTitle));
  };

  const handleEnsureDriveFolder = async () => {
    if (openingDriveFolder) return;
    try {
      setOpeningDriveFolder(true);
      let token = hasDriveToken ? await getAccessToken() : null;
      if (!token) {
        token = await onConnectDrive();
      }
      if (!token) return;
      const folder = await ensureDriveVideoFolder(token, driveRootFolderUrl);
      const saved = await persistVideoDriveFolderConfig(folder);
      onDriveFolderChange?.(saved);
      onNotify(`Đã sẵn sàng thư mục "${saved.folderName}" trên Google Drive quản trị.`);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveAuthExpired();
      }
      onNotify(
        err instanceof Error
          ? err.message
          : 'Không thể tạo hoặc mở thư mục lưu video trên Google Drive.'
      );
    } finally {
      setOpeningDriveFolder(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFile || uploadProgress !== null) return;
    setUploadError(null);
    setUploadProgress(0);
    setUploadStage('Đang chuẩn bị tải video…');

    try {
      const driveAccessToken = hasDriveToken ? await getAccessToken() : null;
      const result = await uploadVideoToLibrary(
        pendingFile,
        videoTitle.trim() || pendingFile.name.replace(/\.[^.]+$/, ''),
        {
          driveAccessToken,
          driveRootFolderUrl,
          onProgress: (pct, stage) => {
            setUploadProgress(pct);
            if (stage) setUploadStage(stage);
          },
        }
      );

      setVideos((prev) => [
        result.video,
        ...prev.filter((v) => v.id !== result.video.id),
      ]);
      setActiveId(result.video.id);
      setSearchQuery('');
      if (result.driveFolder) {
        onDriveFolderChange?.({
          ...result.driveFolder,
          updatedAt: result.video.createdAt,
        });
      }

      setPendingFile(null);
      setVideoTitle('');
      setUploadOpen(false);
      if (fileInputRef.current) fileInputRef.current.value = '';

      if (result.driveError) {
        if (
          /hết hạn|quyền|scope/i.test(result.driveError)
        ) {
          onDriveAuthExpired();
        }
        onNotify(
          `Đã tải video "${result.video.title}" lên ứng dụng, nhưng chưa lưu được vào Drive: ${result.driveError}`
        );
      } else if (result.video.driveWebViewLink) {
        onNotify(
          `Đã tải video "${result.video.title}" và lưu vào mục "${DRIVE_VIDEO_FOLDER_NAME}" trên Drive.`
        );
      } else {
        onNotify(
          `Đã tải lên video "${result.video.title}" (chưa kết nối Google Drive để sao lưu).`
        );
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Không thể tải video lên máy chủ.'
      );
    } finally {
      setUploadProgress(null);
      setUploadStage(null);
    }
  };

  const handleSyncActiveToDrive = async (video: VideoItem) => {
    if (syncingVideoId) return;
    try {
      setSyncingVideoId(video.id);
      setSyncingDrivePct(1);
      let token = hasDriveToken ? await getAccessToken() : null;
      if (!token) {
        token = await onConnectDrive();
      }
      if (!token) return;

      const { video: updated, driveFolder } = await syncExistingVideoToDrive(
        video,
        token,
        driveRootFolderUrl,
        (pct) => setSyncingDrivePct(pct)
      );

      setVideos((prev) => prev.map((v) => (v.id === updated.id ? updated : v)));
      onDriveFolderChange?.({
        ...driveFolder,
        updatedAt: new Date().toISOString(),
      });
      onNotify(`Đã lưu video "${updated.title}" vào mục "${driveFolder.folderName}" trên Drive.`);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveAuthExpired();
      }
      onNotify(
        err instanceof Error ? err.message : 'Không thể lưu video này lên Google Drive.'
      );
    } finally {
      setSyncingVideoId(null);
      setSyncingDrivePct(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    try {
      setDeletingId(id);
      await deleteVideoFromLibrary(id);
      const next = videosRef.current.filter((v) => v.id !== id);
      setVideos(next);
      setConfirmDeleteId(null);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
        setModalOpen(false);
      }
      onNotify('Đã xóa video khỏi thư viện.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể xóa video.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleVideoLoadedMetadata = (e: SyntheticEvent<HTMLVideoElement>) => {
    const el = e.currentTarget;
    if (el.videoWidth === 0 && el.videoHeight === 0 && activeVideo) {
      if (activeVideo.driveFileId && playerMode === 'native') {
        setPlayerMode('drive');
        setPlaybackError(
          'Video dùng chuẩn nén hình chưa hỗ trợ trực tiếp trên trình duyệt — đã tự động chuyển sang trình phát Google Drive.'
        );
      } else {
        setPlaybackError(
          'Trình duyệt không giải mã được phần hình ảnh của tệp video này (thường gặp với chuẩn H.265/HEVC). Hãy chuyển video sang MP4 (H.264) hoặc lưu lên Google Drive để xem trực tiếp.'
        );
      }
    } else {
      setPlaybackError(null);
    }
  };

  const handleVideoPlaybackError = (e: SyntheticEvent<HTMLVideoElement>) => {
    if (!activeVideo) return;
    if (activeVideo.driveFileId && playerMode === 'native') {
      setPlayerMode('drive');
      setPlaybackError(
        'Trình phát trực tiếp không đọc được định dạng video này — đã tự động chuyển sang trình phát Google Drive.'
      );
      return;
    }

    const code = e.currentTarget.error?.code;
    if (code === 4) {
      setPlaybackError(
        'Trình duyệt không hỗ trợ định dạng/codec của video này (ví dụ H.265/HEVC). Hãy chuyển tệp sang MP4 chuẩn H.264 hoặc bấm "Lưu Drive" để phát qua trình phát Drive.'
      );
    } else if (code === 2) {
      setPlaybackError('Kết nối tải luồng video bị gián đoạn. Vui lòng bấm "Thử lại".');
    } else if (code === 3) {
      setPlaybackError('Tệp video bị lỗi giải mã hoặc chưa tải xong. Vui lòng thử phát lại.');
    } else {
      setPlaybackError('Không thể phát video này trên trình duyệt hiện tại.');
    }
  };

  const canDeleteActive = Boolean(
    activeVideo &&
      !activeVideo.id.startsWith('drive-') &&
      (isAdmin || (currentUserId && activeVideo.uploadedById === currentUserId))
  );

  const activeDownloadUrl = activeVideo
    ? activeVideo.localAvailable !== false
      ? getVideoDownloadUrl(activeVideo.id)
      : activeVideo.driveFileId
        ? getDriveVideoDownloadUrl(activeVideo.driveFileId)
        : ''
    : '';

  return (
    <section className="sidebar-video" aria-label="Thư viện Video">
      <div className="sidebar-video-head">
        <div className="sidebar-video-title-wrap">
          <Film className="sidebar-video-ico" aria-hidden="true" />
          <span className="sidebar-video-title">Thư viện Video</span>
          <span className="sidebar-video-count num">{videos.length}</span>
        </div>
        {(canUpload || isPhoneOnlyEditor) && (
          <button
            type="button"
            className="sidebar-video-upload-btn"
            onClick={handleToggleUpload}
            aria-expanded={uploadOpen}
          >
            {uploadOpen ? (
              <>
                <X className="sidebar-video-btn-ico" aria-hidden="true" />
                <span>Đóng</span>
              </>
            ) : (
              <>
                <Upload className="sidebar-video-btn-ico" aria-hidden="true" />
                <span>Tải video</span>
              </>
            )}
          </button>
        )}
      </div>

      {(effectiveDriveFolderUrl || canUpload) && (
        <div className="sidebar-video-drive-strip">
          {effectiveDriveFolderUrl ? (
            <a
              className="sidebar-video-drive-link"
              href={effectiveDriveFolderUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Mở thư mục "${DRIVE_VIDEO_FOLDER_NAME}" trên Google Drive quản trị`}
            >
              <FolderOpen className="sidebar-video-btn-ico" aria-hidden="true" />
              <span>Mở mục &ldquo;{DRIVE_VIDEO_FOLDER_NAME}&rdquo; trên Drive</span>
              <ExternalLink className="sidebar-video-btn-ico-xs" aria-hidden="true" />
            </a>
          ) : (
            <button
              type="button"
              className="sidebar-video-drive-btn"
              disabled={openingDriveFolder}
              onClick={() => void handleEnsureDriveFolder()}
            >
              <FolderOpen className="sidebar-video-btn-ico" aria-hidden="true" />
              <span>
                {openingDriveFolder
                  ? 'Đang mở mục Drive…'
                  : hasDriveToken
                    ? `Tạo mục "${DRIVE_VIDEO_FOLDER_NAME}" trên Drive`
                    : 'Kết nối Drive để mở mục lưu video'}
              </span>
            </button>
          )}
        </div>
      )}

      {uploadOpen && canUpload && (
        <form className="sidebar-video-form" onSubmit={(e) => void handleUploadSubmit(e)}>
          <div className="sidebar-video-drive-status">
            {hasDriveToken ? (
              <span className="is-connected">
                <CheckCircle2 className="sidebar-video-btn-ico" aria-hidden="true" />
                <span>Tự động lưu vào mục &ldquo;{DRIVE_VIDEO_FOLDER_NAME}&rdquo; trên Drive quản trị</span>
              </span>
            ) : (
              <button
                type="button"
                className="sidebar-video-connect-drive-btn"
                onClick={() => void onConnectDrive()}
              >
                <CloudUpload className="sidebar-video-btn-ico" aria-hidden="true" />
                <span>Kết nối Google Drive để tự động lưu video</span>
              </button>
            )}
          </div>

          <label className="sidebar-video-file-label">
            <span>Chọn tệp video (tối đa 2 GB)</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".mp4,.m4v,.webm,.mov,.ogg,.ogv,video/mp4,video/webm,video/quicktime,video/ogg"
              disabled={uploadProgress !== null}
              onChange={(e) => handlePickFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {pendingFile && (
            <div className="sidebar-video-file-meta">
              {pendingFile.name} ({formatVideoSize(pendingFile.size)})
            </div>
          )}
          <input
            type="text"
            className="sidebar-video-title-input"
            placeholder="Đặt tên video để dễ tìm lại..."
            maxLength={140}
            value={videoTitle}
            disabled={uploadProgress !== null}
            onChange={(e) => setVideoTitle(e.target.value)}
          />
          {uploadError && <div className="sidebar-video-error">{uploadError}</div>}
          {uploadProgress !== null && (
            <div className="sidebar-video-progress" aria-live="polite">
              <div className="sidebar-video-progress-bar">
                <i style={{ width: `${uploadProgress}%` }} />
              </div>
              <span>
                {uploadStage || 'Đang tải lên…'} {uploadProgress}%
              </span>
            </div>
          )}
          <div className="sidebar-video-form-actions">
            <button
              type="submit"
              className="sidebar-video-submit-btn"
              disabled={!pendingFile || uploadProgress !== null}
            >
              {uploadProgress !== null ? 'Đang lưu...' : 'Tải lên'}
            </button>
            <button
              type="button"
              className="sidebar-video-cancel-btn"
              disabled={uploadProgress !== null}
              onClick={() => {
                setUploadOpen(false);
                setPendingFile(null);
                setUploadError(null);
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      {activeVideo ? (
        <div className="sidebar-video-player-card">
          <div className="sidebar-video-frame">
            {playerMode === 'drive' && activeVideo.driveFileId ? (
              <iframe
                key={`drive-${activeVideo.id}`}
                src={getDriveVideoPreviewUrl(activeVideo.driveFileId)}
                title={activeVideo.title}
                allow="autoplay; fullscreen"
                allowFullScreen
              />
            ) : (
              <video
                ref={inlineVideoRef}
                key={`native-${activeVideo.id}-${reloadNonce}`}
                src={`${getVideoStreamUrl(activeVideo.id)}${reloadNonce ? `?r=${reloadNonce}` : ''}`}
                controls
                playsInline
                preload="metadata"
                onLoadedMetadata={handleVideoLoadedMetadata}
                onError={handleVideoPlaybackError}
              />
            )}
          </div>
          {playbackError && (
            <div className="sidebar-video-playback-note" role="status">
              <span>{playbackError}</span>
              {playerMode === 'native' && activeVideo.localAvailable !== false && (
                <button
                  type="button"
                  className="sidebar-video-retry-btn"
                  onClick={() => {
                    setPlaybackError(null);
                    setReloadNonce((n) => n + 1);
                  }}
                >
                  <RefreshCw className="sidebar-video-btn-ico-xs" aria-hidden="true" />
                  <span>Thử lại</span>
                </button>
              )}
            </div>
          )}
          <div className="sidebar-video-now-title" title={activeVideo.title}>
            {activeVideo.title}
          </div>
          {activeVideo.fileName &&
            boDau(activeVideo.fileName.replace(/\.[^.]+$/, '')) !== boDau(activeVideo.title) && (
              <div className="sidebar-video-now-filename" title={activeVideo.fileName}>
                Tệp gốc: {activeVideo.fileName}
              </div>
            )}
          <div className="sidebar-video-now-meta">
            <span>{formatVideoSize(activeVideo.size)}</span>
            {activeVideo.createdAt && <span>• {formatShortDate(activeVideo.createdAt)}</span>}
            {activeVideo.driveWebViewLink && (
              <span className="sidebar-video-drive-badge">• Đã lưu Drive</span>
            )}
          </div>
          <div className="sidebar-video-player-actions">
            <button
              type="button"
              className="sidebar-video-action-btn"
              onClick={() => setModalOpen(true)}
            >
              <Maximize2 className="sidebar-video-btn-ico" aria-hidden="true" />
              <span>Phóng to</span>
            </button>
            {activeDownloadUrl && (
              <a
                className="sidebar-video-action-btn"
                href={activeDownloadUrl}
                download={activeVideo.fileName}
              >
                <Download className="sidebar-video-btn-ico" aria-hidden="true" />
                <span>Tải về</span>
              </a>
            )}
            {activeVideo.driveFileId && activeVideo.localAvailable !== false && (
              <button
                type="button"
                className="sidebar-video-action-btn is-drive"
                onClick={() => {
                  setPlaybackError(null);
                  setPlayerMode((prev) => (prev === 'native' ? 'drive' : 'native'));
                }}
                title={
                  playerMode === 'native'
                    ? 'Chuyển sang trình phát Google Drive nếu video bị đen màn hình'
                    : 'Quay lại trình phát trực tiếp'
                }
              >
                <Play className="sidebar-video-btn-ico" aria-hidden="true" />
                <span>{playerMode === 'native' ? 'Phát Drive' : 'Phát trực tiếp'}</span>
              </button>
            )}
            {activeVideo.driveWebViewLink ? (
              <a
                className="sidebar-video-action-btn is-drive"
                href={activeVideo.driveWebViewLink}
                target="_blank"
                rel="noopener noreferrer"
                title="Mở video này trên Google Drive quản trị"
              >
                <ExternalLink className="sidebar-video-btn-ico" aria-hidden="true" />
                <span>Drive</span>
              </a>
            ) : (
              canUpload && (
                <button
                  type="button"
                  className="sidebar-video-action-btn is-drive"
                  disabled={syncingVideoId === activeVideo.id}
                  onClick={() => void handleSyncActiveToDrive(activeVideo)}
                  title="Lưu bản sao video này vào Google Drive quản trị"
                >
                  <CloudUpload className="sidebar-video-btn-ico" aria-hidden="true" />
                  <span>
                    {syncingVideoId === activeVideo.id
                      ? `${syncingDrivePct ?? 0}%`
                      : 'Lưu Drive'}
                  </span>
                </button>
              )
            )}
            {canDeleteActive && (
              <button
                type="button"
                className="sidebar-video-action-btn is-danger"
                onClick={() =>
                  setConfirmDeleteId((prev) =>
                    prev === activeVideo.id ? null : activeVideo.id
                  )
                }
                aria-label="Xóa video"
              >
                <Trash2 className="sidebar-video-btn-ico" aria-hidden="true" />
              </button>
            )}
          </div>

          {confirmDeleteId === activeVideo.id && (
            <div className="sidebar-video-confirm">
              <span>Xóa video này khỏi thư viện ứng dụng?</span>
              <div>
                <button
                  type="button"
                  className="sidebar-video-confirm-yes"
                  disabled={deletingId === activeVideo.id}
                  onClick={() => void handleDelete(activeVideo.id)}
                >
                  {deletingId === activeVideo.id ? 'Đang xóa...' : 'Xóa'}
                </button>
                <button
                  type="button"
                  className="sidebar-video-confirm-no"
                  disabled={deletingId === activeVideo.id}
                  onClick={() => setConfirmDeleteId(null)}
                >
                  Hủy
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="sidebar-video-empty">
          <Video className="sidebar-video-empty-ico" aria-hidden="true" />
          <p>
            {loading
              ? 'Đang tải danh sách video…'
              : canUpload
                ? 'Chưa có video nào. Bấm "Tải video" để đăng tải và lưu vào Drive quản trị.'
                : 'Chưa có video nào được đăng tải.'}
          </p>
        </div>
      )}

      {mergedVideos.length > 0 && (
        <>
          <div className="sidebar-video-search">
            <Search className="sidebar-video-search-ico" aria-hidden="true" />
            <input
              type="search"
              aria-label="Tìm tên video"
              placeholder="Tìm tên video..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="sidebar-video-search-clear"
                aria-label="Xóa từ khóa tìm video"
                onClick={() => setSearchQuery('')}
              >
                <X className="sidebar-video-btn-ico-xs" aria-hidden="true" />
              </button>
            )}
            <span className="sidebar-video-search-count num">
              {filteredVideos.length}/{mergedVideos.length}
            </span>
          </div>

          {filteredVideos.length > 0 ? (
            <ul className="sidebar-video-list" aria-label="Danh sách video">
              {filteredVideos.map((v) => {
                const isSelected = activeVideo?.id === v.id;
                return (
                  <li key={v.id}>
                    <button
                      type="button"
                      className={`sidebar-video-item${isSelected ? ' is-active' : ''}`}
                      title={v.title}
                      onClick={() => {
                        setActiveId(v.id);
                        setConfirmDeleteId(null);
                      }}
                    >
                      <Play className="sidebar-video-item-ico" aria-hidden="true" />
                      <span className="sidebar-video-item-info">
                        <span className="sidebar-video-item-name">{v.title}</span>
                        <small>
                          {formatVideoSize(v.size)}
                          {v.createdAt ? ` • ${formatShortDate(v.createdAt)}` : ''}
                          {v.uploadedByName ? ` • ${v.uploadedByName}` : ''}
                          {v.driveWebViewLink ? ' • Drive' : ''}
                        </small>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="sidebar-video-search-empty">
              Không tìm thấy video phù hợp với &ldquo;{searchQuery.trim()}&rdquo;.
            </div>
          )}
        </>
      )}

      <dialog
        ref={modalDialogRef}
        className="video-theater-dialog"
        aria-labelledby="video-theater-title"
        onCancel={(e) => {
          e.preventDefault();
          setModalOpen(false);
        }}
        onClick={(e) => {
          if (e.target === modalDialogRef.current) {
            setModalOpen(false);
          }
        }}
      >
        {activeVideo && (
          <>
            <header className="dlg-dau">
              <div className="video-theater-head-text">
                <h2 id="video-theater-title">{activeVideo.title}</h2>
                <p className="video-theater-sub">
                  {activeVideo.fileName} • {formatVideoSize(activeVideo.size)}
                  {activeVideo.uploadedByName ? ` • Người tải: ${activeVideo.uploadedByName}` : ''}
                  {activeVideo.createdAt ? ` • ${formatShortDate(activeVideo.createdAt)}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="nut"
                onClick={() => setModalOpen(false)}
              >
                Đóng
              </button>
            </header>
            <div className="video-theater-body">
              {playerMode === 'drive' && activeVideo.driveFileId ? (
                <iframe
                  key={`modal-drive-${activeVideo.id}-${modalOpen ? 'open' : 'closed'}`}
                  src={modalOpen ? getDriveVideoPreviewUrl(activeVideo.driveFileId) : undefined}
                  title={activeVideo.title}
                  allow="autoplay; fullscreen"
                  allowFullScreen
                />
              ) : (
                <video
                  ref={modalVideoRef}
                  key={`modal-${activeVideo.id}-${modalOpen ? 'open' : 'closed'}-${reloadNonce}`}
                  src={
                    modalOpen
                      ? `${getVideoStreamUrl(activeVideo.id)}${reloadNonce ? `?r=${reloadNonce}` : ''}`
                      : undefined
                  }
                  controls
                  autoPlay
                  playsInline
                  onLoadedMetadata={handleVideoLoadedMetadata}
                  onError={handleVideoPlaybackError}
                />
              )}
            </div>
            <footer className="dlg-chan">
              {activeVideo.driveFileId && activeVideo.localAvailable !== false && (
                <button
                  type="button"
                  className="nut"
                  onClick={() => {
                    setPlaybackError(null);
                    setPlayerMode((prev) => (prev === 'native' ? 'drive' : 'native'));
                  }}
                >
                  {playerMode === 'native' ? 'Phát qua Google Drive' : 'Phát trực tiếp'}
                </button>
              )}
              {activeVideo.driveWebViewLink && (
                <a
                  className="nut"
                  href={activeVideo.driveWebViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Mở trên Google Drive
                </a>
              )}
              {activeDownloadUrl && (
                <a
                  className="nut"
                  href={activeDownloadUrl}
                  download={activeVideo.fileName}
                >
                  Tải video về máy
                </a>
              )}
              <button
                type="button"
                className="nut chinh"
                onClick={() => setModalOpen(false)}
              >
                Đóng trình phát
              </button>
            </footer>
          </>
        )}
      </dialog>
    </section>
  );
}
