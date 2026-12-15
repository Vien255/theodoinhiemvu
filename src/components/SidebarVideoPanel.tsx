import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Film,
  Maximize2,
  Play,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  deleteVideoFromLibrary,
  fetchVideoLibrary,
  formatVideoSize,
  getVideoDownloadUrl,
  getVideoStreamUrl,
  isSupportedVideoFile,
  MAX_VIDEO_UPLOAD_BYTES,
  uploadVideoToLibrary,
  type VideoItem,
} from '../services/videoLibrary';

interface SidebarVideoPanelProps {
  canUpload: boolean;
  isAdmin: boolean;
  currentUserId: string;
  isPhoneOnlyEditor: boolean;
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
  onRequestGoogleLogin,
  onNotify,
}: SidebarVideoPanelProps) {
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [videoTitle, setVideoTitle] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const inlineVideoRef = useRef<HTMLVideoElement>(null);
  const modalDialogRef = useRef<HTMLDialogElement>(null);
  const modalVideoRef = useRef<HTMLVideoElement>(null);

  const loadVideos = useCallback(async () => {
    try {
      setLoading(true);
      const list = await fetchVideoLibrary();
      setVideos(list);
      setActiveId((prev) => {
        if (prev && list.some((v) => v.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      // Keep UI quiet on transient load failure
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVideos();
  }, [loadVideos]);

  const activeVideo = useMemo(
    () => videos.find((v) => v.id === activeId) ?? videos[0] ?? null,
    [videos, activeId]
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
      setUploadError('Video vượt quá giới hạn tối đa 100 MB.');
      return;
    }
    setPendingFile(file);
    const defaultTitle = file.name.replace(/\.[^.]+$/, '').trim();
    setVideoTitle((prev) => (prev.trim() ? prev : defaultTitle));
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFile || uploadProgress !== null) return;
    setUploadError(null);
    setUploadProgress(0);

    try {
      const created = await uploadVideoToLibrary(
        pendingFile,
        videoTitle.trim() || pendingFile.name.replace(/\.[^.]+$/, ''),
        (pct) => setUploadProgress(pct)
      );
      setVideos((prev) => [created, ...prev.filter((v) => v.id !== created.id)]);
      setActiveId(created.id);
      setPendingFile(null);
      setVideoTitle('');
      setUploadOpen(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      onNotify(`Đã tải lên video "${created.title}".`);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Không thể tải video lên máy chủ.'
      );
    } finally {
      setUploadProgress(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    try {
      setDeletingId(id);
      await deleteVideoFromLibrary(id);
      setVideos((prev) => {
        const next = prev.filter((v) => v.id !== id);
        if (activeId === id) {
          setActiveId(next[0]?.id ?? null);
        }
        return next;
      });
      setConfirmDeleteId(null);
      if (activeId === id) {
        setModalOpen(false);
      }
      onNotify('Đã xóa video khỏi thư viện.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể xóa video.');
    } finally {
      setDeletingId(null);
    }
  };

  const canDeleteActive = Boolean(
    activeVideo && (isAdmin || (currentUserId && activeVideo.uploadedById === currentUserId))
  );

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

      {uploadOpen && canUpload && (
        <form className="sidebar-video-form" onSubmit={(e) => void handleUploadSubmit(e)}>
          <label className="sidebar-video-file-label">
            <span>Chọn tệp video (tối đa 100 MB)</span>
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
            placeholder="Nhập tiêu đề video..."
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
              <span>Đang tải lên… {uploadProgress}%</span>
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
            <video
              ref={inlineVideoRef}
              key={activeVideo.id}
              src={getVideoStreamUrl(activeVideo.id)}
              controls
              playsInline
              preload="metadata"
            />
          </div>
          <div className="sidebar-video-now-title" title={activeVideo.title}>
            {activeVideo.title}
          </div>
          <div className="sidebar-video-now-meta">
            <span>{formatVideoSize(activeVideo.size)}</span>
            {activeVideo.createdAt && <span>• {formatShortDate(activeVideo.createdAt)}</span>}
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
            <a
              className="sidebar-video-action-btn"
              href={getVideoDownloadUrl(activeVideo.id)}
              download={activeVideo.fileName}
            >
              <Download className="sidebar-video-btn-ico" aria-hidden="true" />
              <span>Tải về</span>
            </a>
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
              <span>Xóa video này?</span>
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
                ? 'Chưa có video nào. Bấm "Tải video" để đăng tải và phát ngay.'
                : 'Chưa có video nào được đăng tải.'}
          </p>
        </div>
      )}

      {videos.length > 0 && (
        <ul className="sidebar-video-list" aria-label="Danh sách video">
          {videos.map((v) => {
            const isSelected = activeVideo?.id === v.id;
            return (
              <li key={v.id}>
                <button
                  type="button"
                  className={`sidebar-video-item${isSelected ? ' is-active' : ''}`}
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
                      {v.uploadedByName ? ` • ${v.uploadedByName}` : ''}
                    </small>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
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
              <video
                ref={modalVideoRef}
                key={`modal-${activeVideo.id}-${modalOpen ? 'open' : 'closed'}`}
                src={modalOpen ? getVideoStreamUrl(activeVideo.id) : undefined}
                controls
                autoPlay
                playsInline
              />
            </div>
            <footer className="dlg-chan">
              <a
                className="nut"
                href={getVideoDownloadUrl(activeVideo.id)}
                download={activeVideo.fileName}
              >
                Tải video về máy
              </a>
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
