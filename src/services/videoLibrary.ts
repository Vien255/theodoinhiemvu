import { getFirebaseIdToken } from './firebaseAuth';
import {
  DEFAULT_DRIVE_FOLDER_URL,
  uploadVideoToAdminDrive,
  type DriveVideoFolderInfo,
} from './googleDrive';

export interface VideoItem {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedById: string;
  uploadedByName: string;
  createdAt: string;
  localAvailable?: boolean;
  driveFileId?: string;
  driveWebViewLink?: string;
  driveFolderId?: string;
  driveFolderUrl?: string;
}

export interface VideoDriveFolderConfig {
  folderId: string;
  folderName: string;
  folderUrl: string;
  rootFolderId: string;
  updatedAt?: string;
  updatedByName?: string;
}

export const MAX_VIDEO_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024;
export const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.m4v', '.webm', '.mov', '.ogg', '.ogv'];
const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;

export function isSupportedVideoFile(file: File): boolean {
  const name = file.name.toLowerCase();
  const hasExt = ALLOWED_VIDEO_EXTENSIONS.some((ext) => name.endsWith(ext));
  const mime = (file.type || '').toLowerCase();
  const hasMime =
    mime === 'video/mp4' ||
    mime === 'video/webm' ||
    mime === 'video/ogg' ||
    mime === 'video/quicktime' ||
    mime === 'video/x-m4v';
  return hasExt || hasMime;
}

export function formatVideoSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 1 : 2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function getVideoStreamUrl(id: string): string {
  return `/api/videos/${encodeURIComponent(id)}/stream`;
}

export function getVideoDownloadUrl(id: string): string {
  return `/api/videos/${encodeURIComponent(id)}/stream?download=1`;
}

export function getDriveVideoPreviewUrl(driveFileId: string): string {
  return `https://drive.google.com/file/d/${encodeURIComponent(driveFileId)}/preview`;
}

export function getDriveVideoDownloadUrl(driveFileId: string): string {
  return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveFileId)}`;
}

export async function fetchVideoLibrary(): Promise<{
  videos: VideoItem[];
  driveFolder: VideoDriveFolderConfig | null;
}> {
  const res = await fetch('/api/videos', { cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as {
    videos?: VideoItem[];
    driveFolder?: VideoDriveFolderConfig | null;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Không tải được danh sách video.');
  }
  return {
    videos: Array.isArray(data.videos) ? data.videos : [],
    driveFolder: data.driveFolder || null,
  };
}

export async function persistVideoDriveFolderConfig(
  folder: DriveVideoFolderInfo
): Promise<VideoDriveFolderConfig> {
  const token = await getFirebaseIdToken();
  if (!token) {
    throw new Error('Vui lòng đăng nhập Gmail được cấp quyền để lưu cấu hình thư mục Drive.');
  }
  const res = await fetch('/api/videos/drive-folder', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(folder),
  });
  const data = (await res.json().catch(() => ({}))) as {
    driveFolder?: VideoDriveFolderConfig;
    error?: string;
  };
  if (!res.ok || !data.driveFolder) {
    throw new Error(data.error || 'Không lưu được thông tin thư mục lưu video trên Drive.');
  }
  return data.driveFolder;
}

function uploadVideoChunk(
  uploadId: string,
  chunkBlob: Blob,
  offset: number,
  totalSize: number,
  token: string,
  onProgress?: (percent: number) => void
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/videos/upload/chunk/${encodeURIComponent(uploadId)}`, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Chunk-Offset', String(offset));

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && totalSize > 0) {
        const uploaded = Math.min(totalSize, offset + evt.loaded);
        const pct = Math.min(99, Math.round((uploaded / totalSize) * 100));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      let message = `Không thể tải đoạn dữ liệu video (mã ${xhr.status}).`;
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as { error?: string };
        if (parsed.error) message = parsed.error;
      } catch {
        // ignore JSON parse failure
      }
      reject(new Error(message));
    };

    xhr.onerror = () => {
      reject(new Error('Kết nối bị gián đoạn khi đang tải video lên máy chủ.'));
    };

    xhr.send(chunkBlob);
  });
}

export async function uploadVideoToLibrary(
  file: File,
  title: string,
  options?: {
    driveAccessToken?: string | null;
    driveRootFolderUrl?: string;
    onProgress?: (percent: number, stageLabel?: string) => void;
  }
): Promise<{ video: VideoItem; driveFolder: DriveVideoFolderInfo | null; driveError?: string }> {
  if (!isSupportedVideoFile(file)) {
    throw new Error('Chỉ hỗ trợ tệp video MP4, WebM, MOV, M4V hoặc OGG.');
  }
  if (file.size <= 0) {
    throw new Error('Tệp video trống hoặc không hợp lệ.');
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error('Dung lượng video vượt quá giới hạn tối đa 2 GB.');
  }

  const initialToken = await getFirebaseIdToken();
  if (!initialToken) {
    throw new Error('Vui lòng đăng nhập Gmail được cấp quyền để tải video lên.');
  }

  const cleanTitle = title.trim() || file.name.replace(/\.[^.]+$/, '');
  const onProgress = options?.onProgress;
  const driveAccessToken = options?.driveAccessToken || null;
  const driveRootFolderUrl = options?.driveRootFolderUrl || DEFAULT_DRIVE_FOLDER_URL;

  let uploadedDriveFolder: DriveVideoFolderInfo | null = null;
  let driveMeta:
    | {
        driveFileId: string;
        driveWebViewLink: string;
        driveFolderId: string;
        driveFolderUrl: string;
        driveFolderName: string;
        rootFolderId: string;
      }
    | undefined;
  let driveError: string | undefined;

  if (driveAccessToken) {
    try {
      onProgress?.(1, 'Đang lưu vào Google Drive quản trị…');
      const driveRes = await uploadVideoToAdminDrive({
        accessToken: driveAccessToken,
        rootFolderUrl: driveRootFolderUrl,
        file,
        title: cleanTitle,
        onProgress: (pct) => {
          const scaled = Math.max(1, Math.min(55, Math.round(pct * 0.55)));
          onProgress?.(scaled, `Đang lưu lên Drive quản trị… ${pct}%`);
        },
      });
      uploadedDriveFolder = driveRes.folder;
      driveMeta = {
        driveFileId: driveRes.file.fileId,
        driveWebViewLink: driveRes.file.webViewLink,
        driveFolderId: driveRes.folder.folderId,
        driveFolderUrl: driveRes.folder.folderUrl,
        driveFolderName: driveRes.folder.folderName,
        rootFolderId: driveRes.folder.rootFolderId,
      };
    } catch (err) {
      driveError =
        err instanceof Error
          ? err.message
          : 'Không lưu được bản sao lên Google Drive quản trị.';
    }
  }

  const serverProgressStart = driveMeta ? 55 : 0;
  const serverProgressSpan = driveMeta ? 45 : 100;
  onProgress?.(serverProgressStart, 'Đang lưu vào trình phát ứng dụng…');

  const initRes = await fetch('/api/videos/upload/init', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${initialToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title: cleanTitle,
      fileName: file.name || 'video.mp4',
      mimeType: file.type || 'application/octet-stream',
      totalSize: file.size,
    }),
  });

  const initData = (await initRes.json().catch(() => ({}))) as {
    uploadId?: string;
    chunkSize?: number;
    error?: string;
  };
  if (!initRes.ok || !initData.uploadId) {
    throw new Error(initData.error || 'Không thể khởi tạo phiên tải video lên máy chủ.');
  }

  const uploadId = initData.uploadId;
  const chunkSize =
    typeof initData.chunkSize === 'number' && initData.chunkSize > 0
      ? initData.chunkSize
      : DEFAULT_CHUNK_BYTES;

  try {
    let offset = 0;
    while (offset < file.size) {
      const end = Math.min(file.size, offset + chunkSize);
      const chunk = file.slice(offset, end);
      const freshToken = (await getFirebaseIdToken()) || initialToken;
      await uploadVideoChunk(uploadId, chunk, offset, file.size, freshToken, (chunkPct) => {
        const mapped = Math.min(
          99,
          serverProgressStart + Math.round((chunkPct / 100) * serverProgressSpan)
        );
        onProgress?.(mapped, 'Đang lưu vào trình phát ứng dụng…');
      });
      offset = end;
      const doneRatio = offset / file.size;
      const mapped = Math.min(
        99,
        serverProgressStart + Math.round(doneRatio * serverProgressSpan)
      );
      onProgress?.(mapped, 'Đang hoàn tất lưu video…');
    }

    const completeToken = (await getFirebaseIdToken()) || initialToken;
    const completeRes = await fetch(
      `/api/videos/upload/complete/${encodeURIComponent(uploadId)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${completeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(driveMeta || {}),
      }
    );
    const completeData = (await completeRes.json().catch(() => ({}))) as {
      video?: VideoItem;
      error?: string;
    };
    if (!completeRes.ok || !completeData.video) {
      throw new Error(completeData.error || 'Không thể hoàn tất lưu video trên máy chủ.');
    }
    onProgress?.(100, 'Hoàn tất');
    return {
      video: completeData.video,
      driveFolder: uploadedDriveFolder,
      driveError,
    };
  } catch (err) {
    const abortToken = (await getFirebaseIdToken()) || initialToken;
    void fetch(`/api/videos/upload/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${abortToken}`,
      },
    }).catch(() => {});
    throw err;
  }
}

export async function syncExistingVideoToDrive(
  video: VideoItem,
  driveAccessToken: string,
  rootFolderUrl: string = DEFAULT_DRIVE_FOLDER_URL,
  onProgress?: (percent: number) => void
): Promise<{ video: VideoItem; driveFolder: DriveVideoFolderInfo }> {
  const token = await getFirebaseIdToken();
  if (!token) {
    throw new Error('Vui lòng đăng nhập Gmail được cấp quyền để lưu video lên Drive.');
  }

  const streamRes = await fetch(getVideoStreamUrl(video.id));
  if (!streamRes.ok) {
    throw new Error('Không đọc được tệp video để đồng bộ lên Drive.');
  }
  const blob = await streamRes.blob();
  const file = new File([blob], video.fileName || `${video.id}.mp4`, {
    type: video.mimeType || 'video/mp4',
  });

  const driveRes = await uploadVideoToAdminDrive({
    accessToken: driveAccessToken,
    rootFolderUrl,
    file,
    title: video.title,
    onProgress,
  });

  const patchRes = await fetch(`/api/videos/${encodeURIComponent(video.id)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      driveFileId: driveRes.file.fileId,
      driveWebViewLink: driveRes.file.webViewLink,
      driveFolderId: driveRes.folder.folderId,
      driveFolderUrl: driveRes.folder.folderUrl,
    }),
  });
  const patchData = (await patchRes.json().catch(() => ({}))) as {
    video?: VideoItem;
    error?: string;
  };
  if (!patchRes.ok || !patchData.video) {
    throw new Error(patchData.error || 'Đã lưu lên Drive nhưng không cập nhật được liên kết.');
  }

  return { video: patchData.video, driveFolder: driveRes.folder };
}

export async function deleteVideoFromLibrary(id: string): Promise<void> {
  const token = await getFirebaseIdToken();
  if (!token) {
    throw new Error('Vui lòng đăng nhập Gmail được cấp quyền để xóa video.');
  }

  const res = await fetch(`/api/videos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Không thể xóa video này.');
  }
}
