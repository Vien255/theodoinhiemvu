import { getFirebaseIdToken } from './firebaseAuth';

export interface VideoItem {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedById: string;
  uploadedByName: string;
  createdAt: string;
}

export const MAX_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024;
export const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.m4v', '.webm', '.mov', '.ogg', '.ogv'];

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

export async function fetchVideoLibrary(): Promise<VideoItem[]> {
  const res = await fetch('/api/videos', { cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as {
    videos?: VideoItem[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Không tải được danh sách video.');
  }
  return Array.isArray(data.videos) ? data.videos : [];
}

export async function uploadVideoToLibrary(
  file: File,
  title: string,
  onProgress?: (percent: number) => void
): Promise<VideoItem> {
  if (!isSupportedVideoFile(file)) {
    throw new Error('Chỉ hỗ trợ tệp video MP4, WebM, MOV, M4V hoặc OGG.');
  }
  if (file.size <= 0) {
    throw new Error('Tệp video trống hoặc không hợp lệ.');
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error('Dung lượng video vượt quá giới hạn tối đa 100 MB.');
  }

  const token = await getFirebaseIdToken();
  if (!token) {
    throw new Error('Vui lòng đăng nhập Gmail được cấp quyền để tải video lên.');
  }

  return new Promise<VideoItem>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/videos/upload', true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('X-Video-Filename', encodeURIComponent(file.name || 'video.mp4'));
    xhr.setRequestHeader('X-Video-Mime', encodeURIComponent(file.type || 'application/octet-stream'));
    xhr.setRequestHeader('X-Video-Title', encodeURIComponent(title.trim()));

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
        onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      let parsed: { video?: VideoItem; error?: string } = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}') as {
          video?: VideoItem;
          error?: string;
        };
      } catch {
        // ignore parse failure
      }
      if (xhr.status >= 200 && xhr.status < 300 && parsed.video) {
        onProgress?.(100);
        resolve(parsed.video);
      } else {
        reject(new Error(parsed.error || `Không thể tải video lên (mã ${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Kết nối bị gián đoạn khi đang tải video lên máy chủ.'));
    };

    xhr.send(file);
  });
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
