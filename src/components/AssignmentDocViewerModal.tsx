import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Task, VanBanDoc } from '../types/mission';
import {
  formatFileSize,
  getTaskAssignmentFile,
  type TaskAssignmentFileData,
} from '../services/firestoreSync';
import {
  analyzeAssignmentDocWithAI,
  buildEvidenceResultText,
  extractAssignmentDocDetails,
  parseXlsxSheetsFromBytes,
  type AssignmentDocAiAnalysis,
  type ExtractedAssignmentDocInfo,
  type ParsedSpreadsheetSheet,
} from '../utils/assignmentDocParser';
import { formatTaskHeaderTitle, formatTaskVanBanWithDate, gioVN, hopLeISO, ngayVN } from '../utils/missionHelpers';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type DocViewerKind = 'assignment' | 'evidence';

export interface LocalAssignmentDocPreview {
  file: File;
  kind?: DocViewerKind;
  ma?: string;
  vanBan?: string;
}

interface AssignmentDocViewerModalProps {
  task: Task | null;
  vanbanMap?: Record<string, VanBanDoc>;
  docKind?: DocViewerKind;
  localDoc?: LocalAssignmentDocPreview | null;
  viewerKey?: string;
  canAnalyzeAI?: boolean;
  onApplyExtractedResult?: (resultText: string, docDate?: string) => void;
  onClose: () => void;
}

type DocxBlock =
  | { kind: 'p'; text: string }
  | { kind: 'table'; rows: string[][] };

type ViewerTab = 'original' | 'detail';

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
  vanbanMap,
  docKind = 'assignment',
  localDoc = null,
  viewerKey,
  canAnalyzeAI = false,
  onApplyExtractedResult,
  onClose,
}: AssignmentDocViewerModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fileData, setFileData] = useState<TaskAssignmentFileData | null>(null);
  const [rawBytes, setRawBytes] = useState<Uint8Array | null>(null);
  const [blobUrl, setBlobUrl] = useState('');
  const [docxBlocks, setDocxBlocks] = useState<DocxBlock[] | null>(null);
  const [xlsxSheets, setXlsxSheets] = useState<ParsedSpreadsheetSheet[] | null>(null);
  const [plainText, setPlainText] = useState<string | null>(null);
  const [docInfo, setDocInfo] = useState<ExtractedAssignmentDocInfo | null>(null);
  const [activeTab, setActiveTab] = useState<ViewerTab>('original');
  const [aiReading, setAiReading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiAnalysis, setAiAnalysis] = useState<AssignmentDocAiAnalysis | null>(null);

  const effectiveKind: DocViewerKind = localDoc?.kind || docKind;
  const fileMeta =
    effectiveKind === 'evidence' ? task?.minhChungFile || null : task?.vbGiaoFile || null;
  const isLocalMode = Boolean(localDoc?.file);
  const isOpen = isLocalMode || Boolean(task && fileMeta);
  const activeFileName = localDoc?.file.name || fileMeta?.name || '';
  const activeFileSize = localDoc?.file.size ?? fileMeta?.size ?? 0;
  const activeMimeRaw = localDoc?.file.type || fileData?.mimeType || fileMeta?.mimeType || '';
  const activeMa = localDoc?.ma || task?.ma || '';
  const activeVanBan = formatTaskVanBanWithDate(localDoc?.vanBan || task?.vanBan || '', vanbanMap);
  const activeHeaderTitle = activeMa || activeVanBan
    ? formatTaskHeaderTitle({ ma: activeMa, vanBan: activeVanBan }, vanbanMap)
    : effectiveKind === 'evidence'
      ? 'Đọc file minh chứng nhiệm vụ'
      : 'Đọc văn bản giao nhiệm vụ';

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (isOpen) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setFileData(null);
      setRawBytes(null);
      setBlobUrl('');
      setDocxBlocks(null);
      setXlsxSheets(null);
      setPlainText(null);
      setDocInfo(null);
      setAiAnalysis(null);
      setAiError('');
      setError('');
      setActiveTab('original');
      return;
    }

    let cancelled = false;
    let currentUrl = '';

    setLoading(true);
    setError('');
    setFileData(null);
    setRawBytes(null);
    setDocxBlocks(null);
    setXlsxSheets(null);
    setPlainText(null);
    setDocInfo(null);
    setAiAnalysis(null);
    setAiError('');
    setActiveTab('original');

    const loadBytes = async (): Promise<{
      name: string;
      mimeType: string;
      bytes: Uint8Array;
      dataMeta: TaskAssignmentFileData | null;
    }> => {
      if (localDoc?.file) {
        const buf = await localDoc.file.arrayBuffer();
        return {
          name: localDoc.file.name,
          mimeType: localDoc.file.type || 'application/octet-stream',
          bytes: new Uint8Array(buf),
          dataMeta: null,
        };
      }
      if (!fileMeta) {
        throw new Error('Không tìm thấy tệp văn bản.');
      }
      const data = await getTaskAssignmentFile(fileMeta, viewerKey);
      return {
        name: data.name,
        mimeType: data.mimeType || 'application/octet-stream',
        bytes: base64ToBytes(data.dataBase64),
        dataMeta: data,
      };
    };

    void loadBytes()
      .then(async ({ name, mimeType, bytes, dataMeta }) => {
        if (cancelled) return;
        setFileData(dataMeta);
        setRawBytes(bytes);
        const mime = mimeType.toLowerCase();
        const ext = name.split('.').pop()?.toLowerCase() || '';

        const blob = new Blob([bytes.buffer as ArrayBuffer], {
          type: mime || 'application/octet-stream',
        });
        currentUrl = URL.createObjectURL(blob);
        setBlobUrl(currentUrl);

        const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
        if (isZip && (ext === 'docx' || mime.includes('wordprocessingml'))) {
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
        } else if (isZip && (ext === 'xlsx' || mime.includes('spreadsheetml'))) {
          try {
            const sheets = await parseXlsxSheetsFromBytes(bytes);
            if (!cancelled) setXlsxSheets(sheets);
          } catch (e) {
            if (!cancelled) {
              setError(
                e instanceof Error
                  ? e.message
                  : 'Không đọc được bảng tính .xlsx, vui lòng tải xuống để xem.'
              );
            }
          }
        } else if (mime.startsWith('text/plain') || ext === 'txt' || ext === 'csv') {
          const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
          if (!cancelled) setPlainText(text);
        }

        const extracted = await extractAssignmentDocDetails({
          name,
          mimeType,
          bytes,
        });
        if (!cancelled) {
          setDocInfo(extracted);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Không tải được nội dung tệp văn bản.'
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
  }, [isOpen, localDoc?.file, task?.id, fileMeta?.id, viewerKey]);

  const handleAnalyzeWithAI = async () => {
    if (!rawBytes || aiReading) return;
    setAiReading(true);
    setAiError('');
    try {
      const result = await analyzeAssignmentDocWithAI({
        fileName: activeFileName,
        mimeType: activeMimeRaw,
        bytes: rawBytes,
        knownCodes: activeMa ? [activeMa] : [],
        preExtractedText: docInfo?.extractedText,
        includeContent: !docInfo?.hasTextLayer,
        throwOnError: true,
      });
      if (result) {
        setAiAnalysis(result);
        setActiveTab('detail');
      }
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Không thể phân tích chi tiết văn bản bằng AI lúc này.'
      );
    } finally {
      setAiReading(false);
    }
  };

  if (!isOpen) {
    return <dialog ref={dialogRef} id="dlg-xem-vb" aria-labelledby="dlg-xem-vb-tieude" />;
  }

  const mime = activeMimeRaw.toLowerCase();
  const ext = activeFileName.split('.').pop()?.toLowerCase() || '';
  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  const isImage = mime.startsWith('image/');
  const detectedSymbol = aiAnalysis?.docSymbol || docInfo?.docSymbol || '';
  const detectedDate = aiAnalysis?.docDate || docInfo?.docDate || '';
  const detectedTitle = aiAnalysis?.docTitle || docInfo?.docTitle || '';
  const detectedDeadline = aiAnalysis?.extractedDeadline || docInfo?.extractedDeadline || '';
  const detectedKeyResults = aiAnalysis?.keyResults || docInfo?.keyResults || '';
  const detailedText = aiAnalysis?.extractedContent || docInfo?.extractedText || '';

  const formattedResultForTask = buildEvidenceResultText({
    fileName: activeFileName,
    docSymbol: detectedSymbol,
    docDate: detectedDate,
    docTitle: detectedTitle,
    keyResults: detectedKeyResults,
    summary: aiAnalysis?.summary || docInfo?.summary,
    kind: effectiveKind === 'evidence' ? 'evidence' : 'task',
  });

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
          <h2 id="dlg-xem-vb-tieude">{activeHeaderTitle}</h2>
          <p className="chuthich" style={{ margin: '2px 0 0' }}>
            {effectiveKind === 'evidence' ? 'Minh chứng nhiệm vụ' : 'Văn bản giao nhiệm vụ'} ·{' '}
            {activeFileName} · {formatFileSize(activeFileSize)}
            {fileMeta?.uploadedAt ? ` · tải lên ${gioVN(fileMeta.uploadedAt)}` : ''}
          </p>
        </div>
        {blobUrl ? (
          <a href={blobUrl} download={activeFileName} className="btn nho chinh">
            Tải xuống tệp
          </a>
        ) : null}
        <button type="button" className="btn nho" onClick={onClose}>
          Đóng
        </button>
      </div>

      <div className="vb-viewer-body">
        {loading && <p className="trong">Đang tải và đọc chi tiết nội dung tệp…</p>}

        {error && (
          <div className="canhbao" role="alert" style={{ marginBottom: '12px' }}>
            <span className="bieu" aria-hidden="true">
              !
            </span>
            <p>{error}</p>
          </div>
        )}

        {!loading && rawBytes && (
          <>
            <div className="vb-meta-card">
              <div className="vb-meta-grid">
                <div>
                  <span className="vb-meta-label">Số, ký hiệu nhận diện</span>
                  <strong className="vb-meta-value">
                    {detectedSymbol || activeVanBan || 'Chưa nhận diện được trong tệp'}
                  </strong>
                </div>
                <div>
                  <span className="vb-meta-label">Ngày ban hành</span>
                  <strong className="vb-meta-value">
                    {hopLeISO(detectedDate)
                      ? ngayVN(detectedDate)
                      : docInfo?.docDateRaw || 'Chưa rõ'}
                  </strong>
                </div>
                <div>
                  <span className="vb-meta-label">Hạn nêu trong văn bản</span>
                  <strong className="vb-meta-value">
                    {hopLeISO(detectedDeadline)
                      ? ngayVN(detectedDeadline)
                      : task?.han && hopLeISO(task.han)
                        ? `${ngayVN(task.han)} (theo nhiệm vụ)`
                        : 'Không nêu rõ'}
                  </strong>
                </div>
              </div>
              {detectedTitle && (
                <div className="vb-meta-title">
                  <span className="vb-meta-label">Trích yếu / Tiêu đề văn bản: </span>
                  <span>{detectedTitle}</span>
                </div>
              )}
              {aiAnalysis?.summary && (
                <div className="vb-meta-title">
                  <span className="vb-meta-label">Tóm tắt AI: </span>
                  <span>{aiAnalysis.summary}</span>
                </div>
              )}
              {detectedKeyResults && (
                <div className="vb-meta-title">
                  <span className="vb-meta-label">Nội dung &amp; số liệu chính trích xuất:</span>
                  <pre className="vb-metrics-preview">{detectedKeyResults}</pre>
                </div>
              )}
            </div>

            <div className="vb-view-toolbar">
              <div className="vb-view-tabs" role="tablist" aria-label="Chế độ xem văn bản">
                <button
                  type="button"
                  role="tab"
                  className={`btn nho${activeTab === 'original' ? ' chinh' : ''}`}
                  aria-selected={activeTab === 'original'}
                  onClick={() => setActiveTab('original')}
                >
                  Xem bản gốc tệp
                </button>
                <button
                  type="button"
                  role="tab"
                  className={`btn nho${activeTab === 'detail' ? ' chinh' : ''}`}
                  aria-selected={activeTab === 'detail'}
                  onClick={() => setActiveTab('detail')}
                >
                  Đọc chi tiết nội dung &amp; số liệu
                </button>
              </div>
              <div className="vb-upload-actions">
                {onApplyExtractedResult && (
                  <button
                    type="button"
                    className="btn nho chinh"
                    onClick={() => {
                      onApplyExtractedResult(formattedResultForTask, detectedDate || undefined);
                      onClose();
                    }}
                  >
                    Trích tóm tắt vào Kết quả
                  </button>
                )}
                {canAnalyzeAI && (
                  <button
                    type="button"
                    className="btn nho"
                    disabled={aiReading}
                    onClick={() => void handleAnalyzeWithAI()}
                  >
                    {aiReading ? 'Đang đọc văn bản bằng AI…' : 'Đọc & trích số liệu bằng AI'}
                  </button>
                )}
              </div>
            </div>

            {aiError && (
              <div className="canhbao" role="alert" style={{ marginBottom: '12px' }}>
                <span className="bieu" aria-hidden="true">
                  !
                </span>
                <p>{aiError}</p>
              </div>
            )}

            {activeTab === 'original' ? (
              <>
                {isPdf && (
                  <PdfCanvasViewer bytes={rawBytes} fileName={activeFileName} blobUrl={blobUrl} />
                )}

                {blobUrl && isImage && (
                  <div className="vb-img-wrap">
                    <img src={blobUrl} alt={activeFileName} className="vb-img-preview" />
                  </div>
                )}

                {docxBlocks && (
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

                {xlsxSheets && (
                  <div className="vb-doc-preview">
                    {xlsxSheets.length === 0 ? (
                      <p className="trong">Tệp Excel chưa có dữ liệu bảng tính.</p>
                    ) : (
                      xlsxSheets.map((sheet, sIdx) => (
                        <div key={sIdx} style={{ marginBottom: sIdx < xlsxSheets.length - 1 ? '18px' : 0 }}>
                          <div className="vb-detail-heading" style={{ marginBottom: '8px' }}>
                            <span>Bảng tính: {sheet.name}</span>
                            <span className="chuthich" style={{ margin: 0 }}>
                              {sheet.rows.length} dòng
                            </span>
                          </div>
                          <div className="cuon">
                            <table className="ktxh-table">
                              <tbody>
                                {sheet.rows.map((row, rIdx) => (
                                  <tr key={rIdx}>
                                    {row.map((cell, cIdx) => (
                                      <td
                                        key={cIdx}
                                        style={{
                                          whiteSpace: 'pre-wrap',
                                          fontWeight: rIdx === 0 ? 600 : 400,
                                        }}
                                      >
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {plainText !== null && <pre className="vb-text-preview">{plainText}</pre>}

                {!isPdf && !isImage && !docxBlocks && !xlsxSheets && plainText === null && !error && (
                  <div className="vb-detail-pane">
                    {docInfo?.extractedText ? (
                      <>
                        <p className="chuthich" style={{ marginTop: 0 }}>
                          Nội dung trích xuất trực tiếp từ tệp Word (.doc) để đọc nhanh. Để xem đúng
                          bố cục bảng biểu gốc, bấm <b>Tải xuống tệp</b>.
                        </p>
                        <pre className="vb-text-preview">{docInfo.extractedText}</pre>
                      </>
                    ) : (
                      <div className="admin-inline-confirm" style={{ marginBottom: 0 }}>
                        <h3>Định dạng tệp chưa hỗ trợ xem trực tiếp trên trình duyệt</h3>
                        <p>
                          Vui lòng bấm <b>Tải xuống tệp</b> để mở kiểm tra trực tiếp bằng Word hoặc
                          phần mềm văn bản trên máy của bạn.
                        </p>
                        {blobUrl ? (
                          <a href={blobUrl} download={activeFileName} className="btn nho chinh">
                            Tải xuống {activeFileName}
                          </a>
                        ) : null}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="vb-detail-pane">
                {task && (
                  <div className="vb-task-context">
                    <div>
                      <strong>Nhiệm vụ liên quan ({task.ma}):</strong> {task.noiDung}
                    </div>
                    <div className="chuthich" style={{ marginTop: '4px' }}>
                      {[
                        task.donVi ? `Đơn vị chủ trì: ${task.donVi}` : '',
                        task.nguon ? `Nguồn: ${task.nguon}` : '',
                        task.han && hopLeISO(task.han) ? `Hạn hoàn thành: ${ngayVN(task.han)}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                )}

                {detailedText ? (
                  <div>
                    <div className="vb-detail-heading">
                      <span>
                        {aiAnalysis?.extractedContent
                          ? 'Nội dung chi tiết đọc được từ văn bản (AI)'
                          : 'Nội dung văn bản trích xuất'}
                      </span>
                      <span className="chuthich" style={{ margin: 0 }}>
                        {detailedText.length.toLocaleString('vi-VN')} ký tự
                      </span>
                    </div>
                    <pre className="vb-text-preview">{detailedText}</pre>
                  </div>
                ) : (
                  <div className="admin-inline-confirm" style={{ marginBottom: 0 }}>
                    <h3>Tệp dạng ảnh chụp hoặc PDF scan không có lớp chữ</h3>
                    <p>
                      {canAnalyzeAI
                        ? 'Bạn có thể chuyển sang tab "Xem bản gốc tệp" để đọc trực tiếp hình ảnh/trang scan hoặc bấm "Đọc & trích số liệu bằng AI" để trích xuất nội dung và số liệu chính.'
                        : 'Vui lòng xem trực tiếp tại tab "Xem bản gốc tệp" hoặc tải xuống tệp.'}
                    </p>
                    <div className="vb-upload-actions">
                      <button
                        type="button"
                        className="btn nho chinh"
                        onClick={() => setActiveTab('original')}
                      >
                        Mở bản gốc để xem
                      </button>
                      {canAnalyzeAI && (
                        <button
                          type="button"
                          className="btn nho"
                          disabled={aiReading}
                          onClick={() => void handleAnalyzeWithAI()}
                        >
                          {aiReading ? 'Đang đọc bằng AI…' : 'Đọc & trích số liệu bằng AI'}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
