import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Task } from '../types/mission';
import {
  formatFileSize,
  getTaskAssignmentFile,
  type TaskAssignmentFileData,
} from '../services/firestoreSync';
import { gioVN } from '../utils/missionHelpers';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface AssignmentDocViewerModalProps {
  task: Task | null;
  viewerKey?: string;
  onClose: () => void;
}

type DocxBlock =
  | { kind: 'p'; text: string }
  | { kind: 'table'; rows: string[][] };

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function parseDocxBlocks(bytes: Uint8Array): Promise<DocxBlock[]> {
  const zip = await JSZip.loadAsync(bytes);
  const docEntry = zip.file('word/document.xml');
  if (!docEntry) {
    throw new Error('Không đọc được nội dung word/document.xml trong tệp Word.');
  }
  const xmlStr = await docEntry.async('string');
  const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
  const body = doc.getElementsByTagName('w:body')[0] || doc.documentElement;
  const blocks: DocxBlock[] = [];

  const readParagraphText = (pEl: Element): string => {
    const runs = Array.from(pEl.getElementsByTagName('w:t'));
    return runs
      .map((t) => t.textContent || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  };

  for (const child of Array.from(body.children)) {
    const tag = child.localName || child.tagName;
    if (tag === 'p' || tag === 'w:p') {
      const text = readParagraphText(child);
      if (text) blocks.push({ kind: 'p', text });
    } else if (tag === 'tbl' || tag === 'w:tbl') {
      const rows: string[][] = [];
      const trs = Array.from(child.children).filter(
        (el) => (el.localName || el.tagName) === 'tr' || el.tagName === 'w:tr'
      );
      for (const tr of trs) {
        const rowCells: string[] = [];
        const tcs = Array.from(tr.children).filter(
          (el) => (el.localName || el.tagName) === 'tc' || el.tagName === 'w:tc'
        );
        for (const tc of tcs) {
          const ps = Array.from(tc.getElementsByTagName('w:p'));
          const cellText = ps
            .map((p) => readParagraphText(p))
            .filter(Boolean)
            .join('\n');
          rowCells.push(cellText);
        }
        if (rowCells.length > 0) rows.push(rowCells);
      }
      if (rows.length > 0) blocks.push({ kind: 'table', rows });
    }
  }

  return blocks;
}

interface PdfCanvasViewerProps {
  bytes: Uint8Array;
  fileName: string;
  blobUrl: string;
}

function PdfCanvasViewer({ bytes, fileName, blobUrl }: PdfCanvasViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rendering, setRendering] = useState(true);
  const [pdfError, setPdfError] = useState('');

  useEffect(() => {
    let cancelled = false;

    setRendering(true);
    setPdfError('');
    setPdfDoc(null);
    setNumPages(0);

    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(bytes),
    });

    void loadingTask.promise
      .then((doc) => {
        if (cancelled) {
          void doc.cleanup();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      })
      .catch((err) => {
        if (!cancelled) {
          setPdfError(
            err instanceof Error
              ? err.message
              : 'Không thể hiển thị trực tiếp tệp PDF này.'
          );
          setRendering(false);
        }
      });

    return () => {
      cancelled = true;
      void loadingTask.destroy();
    };
  }, [bytes]);

  useEffect(() => {
    const container = containerRef.current;
    if (!pdfDoc || !container) return;

    let cancelled = false;
    const activeTasks: pdfjsLib.RenderTask[] = [];
    setRendering(true);
    setPdfError('');

    const renderAllPages = async () => {
      container.replaceChildren();
      const fallbackWidth = Math.min(860, Math.max(280, window.innerWidth - 72));
      const availableWidth = Math.max(260, (container.clientWidth || fallbackWidth) - 28);
      const outputScale = Math.min(window.devicePixelRatio || 1, 2);

      for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        if (cancelled) return;
        const page = await pdfDoc.getPage(pageNum);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = availableWidth / baseViewport.width;
        const scale = Math.max(0.5, fitScale * zoom);
        const viewport = page.getViewport({ scale });

        const pageWrap = document.createElement('div');
        pageWrap.className = 'vb-pdf-page';

        const label = document.createElement('div');
        label.className = 'vb-pdf-page-label';
        label.textContent = `Trang ${pageNum} / ${pdfDoc.numPages}`;

        const canvas = document.createElement('canvas');
        canvas.className = 'vb-pdf-canvas';
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        pageWrap.appendChild(label);
        pageWrap.appendChild(canvas);
        container.appendChild(pageWrap);

        const renderTask = page.render({
          canvas,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        });
        activeTasks.push(renderTask);
        await renderTask.promise;
      }

      if (!cancelled) {
        setRendering(false);
      }
    };

    void renderAllPages().catch((err) => {
      if (cancelled) return;
      if (err && typeof err === 'object' && 'name' in err && err.name === 'RenderingCancelledException') {
        return;
      }
      setPdfError(
        err instanceof Error ? err.message : 'Lỗi kết xuất trang PDF để xem trực tiếp.'
      );
      setRendering(false);
    });

    return () => {
      cancelled = true;
      for (const task of activeTasks) {
        task.cancel();
      }
    };
  }, [pdfDoc, zoom]);

  if (pdfError) {
    return (
      <div className="admin-inline-confirm" style={{ marginBottom: 0 }}>
        <h3>Không hiển thị được bản xem trước PDF</h3>
        <p>{pdfError}</p>
        {blobUrl ? (
          <a href={blobUrl} download={fileName} className="btn nho chinh">
            Tải xuống {fileName}
          </a>
        ) : null}
      </div>
    );
  }

  return (
    <div className="vb-pdf-wrap">
      <div className="vb-pdf-toolbar">
        <span className="chuthich" style={{ margin: 0 }}>
          {numPages > 0 ? `Tổng cộng ${numPages} trang` : 'Đang mở tài liệu PDF…'}
          {rendering ? ' · đang dựng trang…' : ''}
        </span>
        <div className="vb-upload-actions">
          <button
            type="button"
            className="btn nho"
            disabled={zoom <= 0.6}
            onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.2) * 10) / 10))}
          >
            Thu nhỏ
          </button>
          <span className="num" style={{ fontSize: '12.5px', minWidth: '44px', textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="btn nho"
            disabled={zoom >= 2}
            onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.2) * 10) / 10))}
          >
            Phóng to
          </button>
          {zoom !== 1 && (
            <button type="button" className="btn nho" onClick={() => setZoom(1)}>
              Vừa khung
            </button>
          )}
        </div>
      </div>
      <div ref={containerRef} className="vb-pdf-pages" aria-label={`Nội dung PDF ${fileName}`} />
    </div>
  );
}

export function AssignmentDocViewerModal({
  task,
  viewerKey,
  onClose,
}: AssignmentDocViewerModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fileData, setFileData] = useState<TaskAssignmentFileData | null>(null);
  const [rawBytes, setRawBytes] = useState<Uint8Array | null>(null);
  const [blobUrl, setBlobUrl] = useState('');
  const [docxBlocks, setDocxBlocks] = useState<DocxBlock[] | null>(null);
  const [plainText, setPlainText] = useState<string | null>(null);

  const fileMeta = task?.vbGiaoFile || null;

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (task && fileMeta) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [task, fileMeta]);

  useEffect(() => {
    if (!task || !fileMeta) {
      setFileData(null);
      setRawBytes(null);
      setBlobUrl('');
      setDocxBlocks(null);
      setPlainText(null);
      setError('');
      return;
    }

    let cancelled = false;
    let currentUrl = '';

    setLoading(true);
    setError('');
    setFileData(null);
    setRawBytes(null);
    setDocxBlocks(null);
    setPlainText(null);

    void getTaskAssignmentFile(fileMeta, viewerKey)
      .then(async (data) => {
        if (cancelled) return;
        setFileData(data);
        const bytes = base64ToBytes(data.dataBase64);
        setRawBytes(bytes);
        const mime = (data.mimeType || 'application/octet-stream').toLowerCase();
        const ext = data.name.split('.').pop()?.toLowerCase() || '';

        const blob = new Blob([bytes.buffer as ArrayBuffer], {
          type: mime || 'application/octet-stream',
        });
        currentUrl = URL.createObjectURL(blob);
        setBlobUrl(currentUrl);

        const isZipDocx = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
        if (isZipDocx && (ext === 'docx' || mime.includes('wordprocessingml'))) {
          try {
            const blocks = await parseDocxBlocks(bytes);
            if (!cancelled) setDocxBlocks(blocks);
          } catch (e) {
            if (!cancelled) {
              setError(
                e instanceof Error
                  ? e.message
                  : 'Không đọc được nội dung tệp .docx, vui lòng tải xuống để xem.'
              );
            }
          }
        } else if (mime.startsWith('text/plain') || ext === 'txt' || ext === 'csv') {
          const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
          if (!cancelled) setPlainText(text);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Không tải được tệp văn bản giao nhiệm vụ.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [task?.id, fileMeta?.id, viewerKey]);

  if (!task || !fileMeta) {
    return <dialog ref={dialogRef} id="dlg-xem-vb" aria-labelledby="dlg-xem-vb-tieude" />;
  }

  const mime = (fileData?.mimeType || fileMeta.mimeType || '').toLowerCase();
  const ext = fileMeta.name.split('.').pop()?.toLowerCase() || '';
  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  const isImage = mime.startsWith('image/');

  return (
    <dialog
      ref={dialogRef}
      id="dlg-xem-vb"
      className="dlg-wide"
      aria-labelledby="dlg-xem-vb-tieude"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className="dlg-dau">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="dlg-xem-vb-tieude">Văn bản giao nhiệm vụ · {task.ma}</h2>
          <p className="chuthich" style={{ margin: '2px 0 0' }}>
            {fileMeta.name} · {formatFileSize(fileMeta.size)}
            {fileMeta.uploadedAt ? ` · tải lên ${gioVN(fileMeta.uploadedAt)}` : ''}
            {task.vanBan ? ` · Số/ký hiệu: ${task.vanBan}` : ''}
          </p>
        </div>
        {blobUrl ? (
          <a href={blobUrl} download={fileMeta.name} className="btn nho chinh">
            Tải xuống tệp
          </a>
        ) : null}
        <button type="button" className="btn nho" onClick={onClose}>
          Đóng
        </button>
      </div>

      <div className="vb-viewer-body">
        {loading && <p className="trong">Đang tải nội dung văn bản giao nhiệm vụ…</p>}

        {error && (
          <div className="canhbao" role="alert" style={{ marginBottom: '12px' }}>
            <span className="bieu" aria-hidden="true">
              !
            </span>
            <p>{error}</p>
          </div>
        )}

        {!loading && rawBytes && isPdf && (
          <PdfCanvasViewer bytes={rawBytes} fileName={fileMeta.name} blobUrl={blobUrl} />
        )}

        {!loading && blobUrl && isImage && (
          <div className="vb-img-wrap">
            <img src={blobUrl} alt={fileMeta.name} className="vb-img-preview" />
          </div>
        )}

        {!loading && docxBlocks && (
          <div className="vb-doc-preview">
            {docxBlocks.length === 0 ? (
              <p className="trong">Tệp Word chưa có nội dung chữ.</p>
            ) : (
              docxBlocks.map((block, idx) =>
                block.kind === 'p' ? (
                  <p key={idx}>{block.text}</p>
                ) : (
                  <div key={idx} className="cuon" style={{ margin: '10px 0' }}>
                    <table className="ktxh-table">
                      <tbody>
                        {block.rows.map((row, rIdx) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} style={{ whiteSpace: 'pre-wrap' }}>
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )
            )}
          </div>
        )}

        {!loading && plainText !== null && (
          <pre className="vb-text-preview">{plainText}</pre>
        )}

        {!loading &&
          blobUrl &&
          !isPdf &&
          !isImage &&
          !docxBlocks &&
          plainText === null &&
          !error && (
            <div className="admin-inline-confirm" style={{ marginBottom: 0 }}>
              <h3>Định dạng tệp chưa hỗ trợ xem trực tiếp trên trình duyệt</h3>
              <p>
                Vui lòng bấm <b>Tải xuống tệp</b> để mở kiểm tra trực tiếp bằng Word hoặc phần mềm
                văn bản trên máy của bạn.
              </p>
              <a href={blobUrl} download={fileMeta.name} className="btn nho chinh">
                Tải xuống {fileMeta.name}
              </a>
            </div>
          )}
      </div>
    </dialog>
  );
}
