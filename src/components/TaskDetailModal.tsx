import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type {
  DriveEvidenceItem,
  LeadershipAssignment,
  Task,
  TaskHistoryItem,
  TaskWeight,
  UnitDriveMapping,
  VanBanDoc,
} from '../types/mission';
import {
  formatFileSize,
  uploadTaskAssignmentFile,
  type TaskWriterContext,
} from '../services/firestoreSync';
import { isDriveFileAnalyzable, unitMatchesTaskOwner } from '../services/googleDrive';
import {
  CO_QUAN_DAU_MOI,
  LINH_VUC,
  NGUON,
  canonicalNguon,
  formatHistoryLabel,
  formatTaskHeaderTitle,
  formatTaskVanBanWithDate,
  generateNextTaskCode,
  gioVN,
  hopLeISO,
  ngayBanHanhCua,
  ngayVN,
  normalizeLeadershipAssignments,
  normalizeTaskWeight,
  suggestLeadershipForTask,
  tinhTrang,
} from '../utils/missionHelpers';
import { extractAssignmentDocDetails } from '../utils/assignmentDocParser';
import type { DocViewerKind } from './AssignmentDocViewerModal';
import { CoordinatingUnitsField, formatUnitList, parseUnitList } from './CoordinatingUnitsField';
import { LeadershipAssignmentField } from './LeadershipAssignmentField';
import { StatusPill } from './StatusPill';

const MAX_AUTO_READ_BYTES = 15 * 1024 * 1024;

interface TaskDetailModalProps {
  task: Task | null;
  existingTasks?: Array<Pick<Task, 'id' | 'ma'>>;
  vanbanMap?: Record<string, VanBanDoc>;
  adminUid?: string;
  writer?: TaskWriterContext;
  viewerKey?: string;
  canEdit?: boolean;
  canDelete?: boolean;
  canAnalyzeAI?: boolean;
  hasDriveToken?: boolean;
  unitNames?: string[];
  partyUnitNames?: string[];
  driveMappings?: UnitDriveMapping[];
  partyDriveMappings?: UnitDriveMapping[];
  onClose: () => void;
  onUpdateTask?: (updated: Task) => void;
  onDeleteTask?: (taskId: string) => void;
  onViewAssignmentFile?: (task: Task) => void;
  onViewEvidenceFile?: (task: Task) => void;
  onPreviewLocalFile?: (
    file: File,
    context: { ma?: string; vanBan?: string; kind?: DocViewerKind }
  ) => void;
  onAnalyzeDriveEvidence?: (
    task: Task,
    mc: DriveEvidenceItem
  ) => Promise<{
    keyResults: string;
    aiSummary: string;
    docDate: string;
    docSymbol: string;
    docTitle?: string;
  } | null>;
}

export function TaskDetailModal({
  task,
  existingTasks = [],
  vanbanMap,
  adminUid = '',
  writer,
  viewerKey: _viewerKey,
  canEdit = false,
  canDelete,
  canAnalyzeAI: _canAnalyzeAI = true,
  hasDriveToken = false,
  unitNames = [],
  partyUnitNames = [],
  driveMappings = [],
  partyDriveMappings = [],
  onClose,
  onUpdateTask,
  onDeleteTask,
  onViewAssignmentFile,
  onViewEvidenceFile,
  onPreviewLocalFile,
  onAnalyzeDriveEvidence,
}: TaskDetailModalProps) {
  const allowDelete = canDelete ?? canEdit;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const evidenceFileInputRef = useRef<HTMLInputElement>(null);
  const parseRunIdRef = useRef(0);
  const lastAutoVanBanRef = useRef('');
  const lastAutoKetQuaRef = useRef('');
  const autoReadAttemptedTaskIdRef = useRef<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [fileError, setFileError] = useState('');
  const [readingDoc, setReadingDoc] = useState(false);
  const [docReadNote, setDocReadNote] = useState('');
  const [detectedSymbolValue, setDetectedSymbolValue] = useState('');

  const [pendingEvidenceFile, setPendingEvidenceFile] = useState<File | null>(null);
  const [removeExistingEvidenceFile, setRemoveExistingEvidenceFile] = useState(false);
  const [readingEvidence, setReadingEvidence] = useState(false);
  const [evidenceReadNote, setEvidenceReadNote] = useState('');
  const [evidenceError, setEvidenceError] = useState('');
  const [analyzingDriveFileId, setAnalyzingDriveFileId] = useState<string | null>(null);

  const [ma, setMa] = useState('');
  const [noiDung, setNoiDung] = useState('');
  const [nguon, setNguon] = useState('');
  const [vanBan, setVanBan] = useState('');
  const [linhVuc, setLinhVuc] = useState('');
  const [donVi, setDonVi] = useState('');
  const [dauMoi, setDauMoi] = useState('');
  const [phoiHop, setPhoiHop] = useState('');
  const [han, setHan] = useState('');
  const [ngayBanHanh, setNgayBanHanh] = useState('');
  const [trangThai, setTrangThai] = useState('Đang thực hiện');
  const [tienDo, setTienDo] = useState(0);
  const [ketQua, setKetQua] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const [lanhDaoPhuTrach, setLanhDaoPhuTrach] = useState<LeadershipAssignment[]>([]);
  const [trongSo, setTrongSo] = useState<TaskWeight>(1);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (task) {
      parseRunIdRef.current += 1;
      lastAutoVanBanRef.current = '';
      lastAutoKetQuaRef.current = '';
      autoReadAttemptedTaskIdRef.current = null;
      setEditing(false);
      setConfirmDelete(false);
      setSaving(false);
      setUploadProgress(null);
      setFileError('');
      setReadingDoc(false);
      setDocReadNote('');
      setDetectedSymbolValue('');
      setPendingEvidenceFile(null);
      setRemoveExistingEvidenceFile(false);
      setReadingEvidence(false);
      setEvidenceReadNote('');
      setEvidenceError('');
      setAnalyzingDriveFileId(null);
      setPendingFile(null);
      setRemoveExistingFile(false);
      setMa(task.ma || '');
      setNoiDung(task.noiDung || '');
      setNguon(canonicalNguon(task.nguon) || task.nguon || '');
      setVanBan(task.vanBan || '');
      setLinhVuc(task.linhVuc || '');
      setDonVi(task.donVi || '');
      setDauMoi(task.dauMoi || '');
      setPhoiHop(task.phoiHop || '');
      setHan(task.han || '');
      setNgayBanHanh(ngayBanHanhCua(task));
      setTrangThai(task.trangThai || 'Đang thực hiện');
      setTienDo(Number(task.tienDo ?? 0));
      setKetQua(task.ketQua || '');
      setGhiChu(task.ghiChu || '');
      setLanhDaoPhuTrach(normalizeLeadershipAssignments(task.lanhDaoPhuTrach));
      setTrongSo(normalizeTaskWeight(task.trongSo));
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [task]);

  const buildDriveEvidenceKetQuaBlock = (
    taskItem: Task,
    mc: DriveEvidenceItem,
    overrides?: {
      docSymbol?: string;
      docDate?: string;
      docTitle?: string;
      keyResults?: string;
      aiSummary?: string;
    }
  ): string => {
    const unitLabel = mc.unitName || taskItem.donVi || mc.folderName || 'Google Drive';
    const docSymbol = (overrides?.docSymbol ?? mc.docSymbol ?? '').trim();
    const docDate = (overrides?.docDate ?? mc.docDate ?? '').trim();
    const docTitle = (overrides?.docTitle ?? mc.docTitle ?? '').trim();
    const keyResults = (overrides?.keyResults ?? mc.keyResults ?? '').trim();
    const aiSummary = (overrides?.aiSummary ?? mc.aiSummary ?? '').trim();

    const metaParts: string[] = [];
    if (docSymbol) metaParts.push(`Số ${docSymbol}`);
    if (docDate && hopLeISO(docDate)) metaParts.push(`ngày ban hành VB: ${ngayVN(docDate)}`);
    const header = `[Minh chứng Drive · ${unitLabel}] ${mc.name}${
      metaParts.length > 0 ? ` (${metaParts.join(', ')})` : ''
    }`;

    const bodyParts: string[] = [];
    if (
      docTitle &&
      (!aiSummary || !aiSummary.toLowerCase().includes(docTitle.slice(0, 28).toLowerCase())) &&
      (!keyResults || !keyResults.toLowerCase().includes(docTitle.slice(0, 28).toLowerCase()))
    ) {
      bodyParts.push(`Trích yếu: ${docTitle}`);
    }
    if (aiSummary && (!keyResults || !keyResults.includes(aiSummary.slice(0, 40)))) {
      bodyParts.push(aiSummary);
    }
    if (keyResults) {
      bodyParts.push(keyResults);
    }
    const body = bodyParts.join('\n').trim();
    return body ? `${header}\n${body}` : header;
  };

  const applyDriveSnippetsToKetQua = (
    entries: Array<{ fileName: string; block: string; docDate?: string }>,
    mode: 'auto' | 'replace' | 'append'
  ) => {
    if (entries.length === 0) return;
    let latestDate = '';
    for (const item of entries) {
      if (item.docDate && hopLeISO(item.docDate) && item.docDate > latestDate) {
        latestDate = item.docDate;
      }
    }
    if (latestDate) {
      setNgayBanHanh((prev) => prev || latestDate);
    }
    const combined = entries.map((e) => e.block).join('\n\n').trim();
    if (!combined) return;

    setKetQua((prev) => {
      const current = prev.trim();
      if (mode === 'replace' || !current || current === lastAutoKetQuaRef.current) {
        lastAutoKetQuaRef.current = combined;
        return combined;
      }

      let nextText = current;
      for (const item of entries) {
        if (!nextText.includes(item.fileName)) {
          nextText = nextText ? `${nextText}\n\n${item.block}` : item.block;
          continue;
        }
        // Replace existing [Minh chứng Drive ...] block for the same file
        const lines = nextText.split('\n');
        const nextLines: string[] = [];
        let skippingOldBlock = false;
        let replaced = false;
        for (const line of lines) {
          if (line.startsWith('[Minh chứng Drive') && line.includes(item.fileName)) {
            nextLines.push(item.block);
            skippingOldBlock = true;
            replaced = true;
            continue;
          }
          if (skippingOldBlock) {
            if (line.startsWith('[Minh chứng')) {
              skippingOldBlock = false;
              nextLines.push(line);
            }
            continue;
          }
          nextLines.push(line);
        }
        nextText = replaced ? nextLines.join('\n').trim() : nextText;
      }
      return nextText;
    });
  };

  const handleExtractFromDriveEvidence = async (explicitMode: 'auto' | 'append' = 'append') => {
    const currentTask = task;
    if (!currentTask || !canEdit || readingEvidence) return;
    const driveItems = Array.isArray(currentTask.minhChung) ? currentTask.minhChung : [];
    if (driveItems.length === 0) {
      setEvidenceReadNote(
        'Nhiệm vụ chưa có văn bản minh chứng gửi trong Google Drive để trích xuất.'
      );
      return;
    }

    setEvidenceError('');
    setEditing(true);
    setReadingEvidence(true);
    setEvidenceReadNote('Đang trích nội dung từ văn bản minh chứng Google Drive…');

    try {
      const extractedEntries: Array<{ fileName: string; block: string; docDate?: string }> = [];
      let missingTokenCount = 0;

      for (const mc of driveItems) {
        let docSymbol = mc.docSymbol || '';
        let docDate = mc.docDate || '';
        let docTitle = mc.docTitle || '';
        let keyResults = mc.keyResults || '';
        let aiSummary = mc.aiSummary || '';

        const needsFreshAnalyze =
          (!keyResults && !aiSummary) ||
          (explicitMode === 'append' && !keyResults);

        if (needsFreshAnalyze && isDriveFileAnalyzable(mc.mimeType, mc.name)) {
          if (hasDriveToken && onAnalyzeDriveEvidence) {
            setAnalyzingDriveFileId(mc.fileId);
            const res = await onAnalyzeDriveEvidence(currentTask, mc);
            if (res) {
              docSymbol = res.docSymbol || docSymbol;
              docDate = res.docDate || docDate;
              docTitle = res.docTitle || docTitle;
              keyResults = res.keyResults || keyResults;
              aiSummary = res.aiSummary || aiSummary;
            }
          } else if (!keyResults && !aiSummary) {
            missingTokenCount++;
          }
        }

        if (keyResults || aiSummary) {
          extractedEntries.push({
            fileName: mc.name,
            docDate: docDate || undefined,
            block: buildDriveEvidenceKetQuaBlock(currentTask, mc, {
              docSymbol,
              docDate,
              docTitle,
              keyResults,
              aiSummary,
            }),
          });
        }
      }

      if (extractedEntries.length > 0) {
        const effectiveMode =
          explicitMode === 'auto'
            ? 'auto'
            : ketQua.trim()
              ? 'append'
              : 'replace';
        applyDriveSnippetsToKetQua(extractedEntries, effectiveMode);
        setEvidenceReadNote(
          `Đã trích nội dung từ ${extractedEntries.length} văn bản minh chứng Google Drive vào mục Kết quả.`
        );
      } else if (missingTokenCount > 0) {
        setEvidenceError(
          'Vui lòng kết nối Google Drive trong tab Liên kết Drive để đọc văn bản minh chứng trên Drive.'
        );
        setEvidenceReadNote('');
      } else {
        setEvidenceReadNote(
          'Chưa trích xuất được nội dung từ tệp minh chứng Google Drive của nhiệm vụ này.'
        );
      }
    } catch (err) {
      setEvidenceError(
        err instanceof Error
          ? err.message
          : 'Không đọc được văn bản minh chứng từ Google Drive.'
      );
    } finally {
      setAnalyzingDriveFileId(null);
      setReadingEvidence(false);
    }
  };

  useEffect(() => {
    if (!task || !editing || !canEdit) return;
    if (autoReadAttemptedTaskIdRef.current === task.id) return;
    if ((ketQua || '').trim() || readingEvidence) return;

    const driveItems = Array.isArray(task.minhChung) ? task.minhChung : [];
    if (driveItems.length === 0) return;

    const hasCachedDriveExtract = driveItems.some((mc) => Boolean(mc.keyResults || mc.aiSummary));
    const hasReadableDriveFile =
      hasDriveToken &&
      Boolean(onAnalyzeDriveEvidence) &&
      driveItems.some((mc) => isDriveFileAnalyzable(mc.mimeType, mc.name));
    if (!hasCachedDriveExtract && !hasReadableDriveFile) return;

    autoReadAttemptedTaskIdRef.current = task.id;
    void handleExtractFromDriveEvidence('auto');
  }, [task, editing, canEdit, ketQua, readingEvidence, hasDriveToken, onAnalyzeDriveEvidence]);

  if (!task) {
    return <dialog ref={dialogRef} id="dlg" aria-labelledby="d-tieude" />;
  }

  const tt = tinhTrang(task);
  const normalizedMa = ma.trim().toUpperCase();
  const duplicateMaTask = normalizedMa
    ? existingTasks.find(
        (t) =>
          t.id !== task.id &&
          String(t.ma || '').trim().toUpperCase() === normalizedMa
      )
    : undefined;
  const nextAvailableCode = generateNextTaskCode(
    nguon || task.nguon,
    existingTasks.filter((t) => t.id !== task.id)
  );
  const ls = Array.isArray(task.lichSu) ? [...task.lichSu].reverse() : [];
  const canonTaskNguon = canonicalNguon(task.nguon);
  const nguonOptions = [...new Set(canonTaskNguon ? [...NGUON, canonTaskNguon] : NGUON)];



  const handlePickFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    setFileError('');
    if (file.size <= 0) {
      setFileError('Tệp văn bản giao nhiệm vụ trống, vui lòng chọn tệp khác.');
      return;
    }
    setPendingFile(file);
    setRemoveExistingFile(false);

    if (file.size > MAX_AUTO_READ_BYTES) {
      setReadingDoc(false);
      setDocReadNote(
        `Đã chọn tệp lớn "${file.name}" (${formatFileSize(file.size)}) — hệ thống sẽ tự chia gói lưu trọn vẹn lên Firebase khi bấm Lưu thay đổi.`
      );
      return;
    }

    const runId = ++parseRunIdRef.current;
    setReadingDoc(true);
    setDocReadNote('Đang đọc số, ký hiệu văn bản giao từ tệp…');
    setDetectedSymbolValue('');

    void (async () => {
      try {
        const buf = await file.arrayBuffer();
        if (parseRunIdRef.current !== runId) return;
        const bytes = new Uint8Array(buf);
        const docInfo = await extractAssignmentDocDetails({
          name: file.name,
          mimeType: file.type,
          bytes,
        });
        if (parseRunIdRef.current !== runId) return;

        if (docInfo.formattedVanBan) {
          setDetectedSymbolValue(docInfo.formattedVanBan);
          setVanBan((prev) => {
            const trimmed = prev.trim();
            if (!trimmed || trimmed === lastAutoVanBanRef.current) {
              lastAutoVanBanRef.current = docInfo.formattedVanBan;
              return docInfo.formattedVanBan;
            }
            return prev;
          });
          setDocReadNote(`Đã nhận diện số, ký hiệu trong tệp: ${docInfo.formattedVanBan}`);
        } else {
          setDocReadNote(
            'Chưa tự nhận diện được số ký hiệu trong tệp — bấm "Đọc văn bản giao" để xem chi tiết.'
          );
        }
      } catch {
        if (parseRunIdRef.current === runId) {
          setDocReadNote('');
        }
      } finally {
        if (parseRunIdRef.current === runId) {
          setReadingDoc(false);
        }
      }
    })();
  };

  const handlePickEvidenceFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    setEvidenceError('');
    if (file.size <= 0) {
      setEvidenceError('Tệp minh chứng trống, vui lòng chọn tệp khác.');
      return;
    }

    setEditing(true);
    setPendingEvidenceFile(file);
    setRemoveExistingEvidenceFile(false);
    setEvidenceReadNote(
      file.size > MAX_AUTO_READ_BYTES
        ? `Đã chọn tệp lớn "${file.name}" (${formatFileSize(file.size)}) — hệ thống sẽ tự chia gói lưu khi bấm Lưu thay đổi (mục Kết quả chỉ trích từ văn bản minh chứng gửi trong Google Drive).`
        : `Đã đính kèm tệp "${file.name}" để xem trực tiếp (mục Kết quả chỉ trích từ văn bản minh chứng gửi trong Google Drive).`
    );
  };

  const handleSave = async () => {
    if (!onUpdateTask || saving) return;
    if (!normalizedMa) {
      setFileError('Vui lòng nhập mã nhiệm vụ riêng.');
      return;
    }
    if (duplicateMaTask) {
      setFileError(
        `Mã nhiệm vụ "${normalizedMa}" đã thuộc nhiệm vụ khác. Vui lòng chọn mã riêng (gợi ý: ${nextAvailableCode}).`
      );
      return;
    }
    setSaving(true);
    setUploadProgress(pendingFile || pendingEvidenceFile ? 0 : null);
    setFileError('');
    setEvidenceError('');

    try {
      let nextVbGiaoFile = removeExistingFile ? undefined : task.vbGiaoFile;
      if (pendingFile) {
        nextVbGiaoFile = await uploadTaskAssignmentFile(
          writer || adminUid,
          pendingFile,
          task.id,
          (pct) => setUploadProgress(pct)
        );
      }

      let nextMinhChungFile = removeExistingEvidenceFile ? undefined : task.minhChungFile;
      if (pendingEvidenceFile) {
        nextMinhChungFile = await uploadTaskAssignmentFile(
          writer || adminUid,
          pendingEvidenceFile,
          task.id,
          (pct) => setUploadProgress(pct)
        );
      }

      const nowISO = new Date().toISOString();
      const prevStatus = task.trangThai || 'Đang thực hiện';
      const nextProgress = trangThai === 'Đã hoàn thành' ? 100 : Math.max(0, Math.min(100, tienDo));

      const history = Array.isArray(task.lichSu) ? [...task.lichSu] : [];
      const entry: TaskHistoryItem = {
        luc: nowISO,
        tt: trangThai,
        ttCu: prevStatus !== trangThai ? prevStatus : undefined,
        td: nextProgress,
        nd: ketQua.trim() || `Cập nhật thông tin nhiệm vụ ${normalizedMa}`,
      };
      history.push(entry);

      const cleanDonVi = formatUnitList(parseUnitList(donVi));
      const leadKeySet = new Set(parseUnitList(cleanDonVi).map((u) => u.toLowerCase()));
      const cleanPhoiHop = formatUnitList(
        parseUnitList(phoiHop).filter((u) => !leadKeySet.has(u.toLowerCase()))
      );

      onUpdateTask({
        ...task,
        ma: normalizedMa,
        noiDung: noiDung.trim() || task.noiDung,
        nguon: nguon.trim(),
        vanBan: vanBan.trim(),
        linhVuc: linhVuc.trim(),
        donVi: cleanDonVi,
        dauMoi: dauMoi.trim() || undefined,
        phoiHop: cleanPhoiHop || undefined,
        lanhDaoPhuTrach: lanhDaoPhuTrach.length > 0 ? lanhDaoPhuTrach : undefined,
        trongSo,
        han: han || undefined,
        hanGoc: han ? `${han.slice(8, 10)}/${han.slice(5, 7)}/${han.slice(0, 4)}` : task.hanGoc,
        ngayBanHanh: hopLeISO(ngayBanHanh) ? ngayBanHanh : undefined,
        vbGiaoFile: nextVbGiaoFile,
        minhChungFile: nextMinhChungFile,
        trangThai,
        tienDo: nextProgress,
        ketQua: ketQua.trim(),
        ghiChu: ghiChu.trim() || undefined,
        lichSu: history,
        capNhat: nowISO,
      });
      setPendingFile(null);
      setRemoveExistingFile(false);
      setPendingEvidenceFile(null);
      setRemoveExistingEvidenceFile(false);
      setEditing(false);
    } catch (err) {
      setFileError(
        err instanceof Error ? err.message : 'Không lưu được tệp văn bản / minh chứng nhiệm vụ.'
      );
    } finally {
      setSaving(false);
      setUploadProgress(null);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      id="dlg"
      aria-labelledby="d-tieude"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <form id="d-form" onSubmit={(e) => e.preventDefault()}>
        <div className="dlg-dau">
          <h2 id="d-tieude">{formatTaskHeaderTitle(task, vanbanMap)}</h2>
          <span id="d-pill">
            <StatusPill status={tt} />
          </span>
          {canEdit && !editing && (
            <>
              <button type="button" className="btn nho chinh" onClick={() => setEditing(true)}>
                Chỉnh sửa
              </button>
              {allowDelete && (
                <button
                  type="button"
                  className="btn nho"
                  style={{ color: 'var(--st-crit)' }}
                  onClick={() => setConfirmDelete(true)}
                >
                  Xóa
                </button>
              )}
            </>
          )}
          <button type="button" className="btn nho" id="d-dong" onClick={onClose}>
            Đóng
          </button>
        </div>

        <div className="dlg-than">
          {confirmDelete && allowDelete && (
            <div className="o day">
              <div className="xh-canh do" style={{ marginBottom: 0 }}>
                <h3>Xác nhận xóa nhiệm vụ {task.ma}?</h3>
                <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                  <button
                    type="button"
                    className="btn nho chinh"
                    onClick={() => {
                      onDeleteTask?.(task.id);
                      onClose();
                    }}
                  >
                    Xác nhận xóa
                  </button>
                  <button
                    type="button"
                    className="btn nho"
                    onClick={() => setConfirmDelete(false)}
                  >
                    Hủy
                  </button>
                </div>
              </div>
            </div>
          )}

          <label className="o day">
            <span>Nhiệm vụ</span>
            <textarea
              id="d-noiDung"
              rows={4}
              value={editing ? noiDung : task.noiDung || ''}
              onChange={(e) => setNoiDung(e.target.value)}
              readOnly={!editing}
              disabled={!editing}
            />
          </label>

          <label className="o">
            <span>Mã nhiệm vụ *</span>
            <input
              type="text"
              id="d-ma"
              value={editing ? ma : task.ma || ''}
              onChange={(e) => setMa(e.target.value)}
              readOnly={!editing}
              disabled={!editing}
            />
            {editing && (!normalizedMa || Boolean(duplicateMaTask)) && (
              <div className="vb-read-status">
                <span>
                  {!normalizedMa
                    ? 'Nhiệm vụ chưa có mã riêng.'
                    : `Mã ${normalizedMa} đang trùng với nhiệm vụ khác.`}
                </span>
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => setMa(nextAvailableCode)}
                >
                  Cấp mã riêng ({nextAvailableCode})
                </button>
              </div>
            )}
          </label>

          <label className="o">
            <span>Nguồn giao</span>
            <select
              id="d-nguon"
              value={editing ? nguon : task.nguon || ''}
              onChange={(e) => setNguon(e.target.value)}
              disabled={!editing}
            >
              {nguonOptions.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>

          <label className="o">
            <span>Văn bản giao</span>
            <input
              type="text"
              id="d-vanBan"
              value={editing ? vanBan : formatTaskVanBanWithDate(task.vanBan, vanbanMap)}
              onChange={(e) => setVanBan(e.target.value)}
              readOnly={!editing}
              disabled={!editing}
            />
            {editing && detectedSymbolValue && vanBan.trim() !== detectedSymbolValue && (
              <div className="vb-read-status">
                <span>Số, ký hiệu trong tệp: {detectedSymbolValue}</span>
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => {
                    lastAutoVanBanRef.current = detectedSymbolValue;
                    setVanBan(detectedSymbolValue);
                  }}
                >
                  Dùng số này
                </button>
              </div>
            )}
          </label>

          {(task.vbGiaoFile || editing) && (
            <div className="o day">
              <span>Tệp văn bản giao nhiệm vụ</span>
              <div className="vb-upload-box">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.png,.jpg,.jpeg,.webp,.txt"
                  style={{ display: 'none' }}
                  onChange={handlePickFile}
                />
                <div className="vb-upload-info">
                  {pendingFile ? (
                    <>
                      <b>{pendingFile.name}</b>
                      <span className="chuthich">
                        ({formatFileSize(pendingFile.size)} · tệp mới chờ lưu)
                      </span>
                    </>
                  ) : !removeExistingFile && task.vbGiaoFile ? (
                    <>
                      <b>{task.vbGiaoFile.name}</b>
                      <span className="chuthich">
                        ({formatFileSize(task.vbGiaoFile.size)} · tải lên{' '}
                        {gioVN(task.vbGiaoFile.uploadedAt)})
                      </span>
                    </>
                  ) : (
                    <span className="chuthich">
                      Chưa có tệp văn bản giao nhiệm vụ đính kèm (lưu không giới hạn kích thước trên Firebase)
                    </span>
                  )}
                </div>
                <div className="vb-upload-actions">
                  {pendingFile && onPreviewLocalFile ? (
                    <button
                      type="button"
                      className="btn nho chinh"
                      disabled={saving}
                      onClick={() =>
                        onPreviewLocalFile(pendingFile, {
                          ma: task.ma,
                          vanBan: vanBan.trim(),
                        })
                      }
                    >
                      Đọc văn bản giao
                    </button>
                  ) : !removeExistingFile && task.vbGiaoFile ? (
                    <button
                      type="button"
                      className="btn nho chinh"
                      onClick={() => onViewAssignmentFile?.(task)}
                    >
                      Đọc văn bản giao
                    </button>
                  ) : null}
                  {editing && (
                    <>
                      <button
                        type="button"
                        className="btn nho"
                        disabled={saving}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {pendingFile || (!removeExistingFile && task.vbGiaoFile)
                          ? 'Thay tệp khác'
                          : 'Tải lên văn bản…'}
                      </button>
                      {(pendingFile || (!removeExistingFile && task.vbGiaoFile)) && (
                        <button
                          type="button"
                          className="btn nho"
                          style={{ color: 'var(--st-crit)' }}
                          disabled={saving}
                          onClick={() => {
                            parseRunIdRef.current += 1;
                            setReadingDoc(false);
                            setDocReadNote('');
                            setDetectedSymbolValue('');
                            if (pendingFile) {
                              setPendingFile(null);
                            } else {
                              setRemoveExistingFile(true);
                            }
                          }}
                        >
                          Gỡ tệp
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
              {(readingDoc || docReadNote) && editing && (
                <div className="vb-read-status" role="status">
                  <span>{docReadNote || 'Đang đọc văn bản…'}</span>
                </div>
              )}
              {fileError && (
                <div className="canhbao" role="alert" style={{ marginTop: '8px', marginBottom: 0 }}>
                  <span className="bieu" aria-hidden="true">
                    !
                  </span>
                  <p>{fileError}</p>
                </div>
              )}
            </div>
          )}

          <label className="o">
            <span>Lĩnh vực</span>
            {editing ? (
              <select
                id="d-linhVuc"
                value={linhVuc}
                onChange={(e) => setLinhVuc(e.target.value)}
              >
                <option value="">-- Chọn lĩnh vực --</option>
                {[...new Set(linhVuc ? [...LINH_VUC, linhVuc] : LINH_VUC)].map((lv) => (
                  <option key={lv} value={lv}>
                    {lv}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                id="d-linhVuc"
                value={task.linhVuc || ''}
                readOnly
                disabled
              />
            )}
          </label>

          <CoordinatingUnitsField
            id="d-donVi"
            className="o day"
            label="Đơn vị thực hiện (chủ trì)"
            value={editing ? donVi : task.donVi || ''}
            editable={editing}
            unitNames={unitNames}
            partyUnitNames={partyUnitNames}
            emptyText="Chưa chọn đơn vị thực hiện. Có thể chọn 1 hoặc thêm nhiều đơn vị thực hiện."
            readonlyEmptyText="Chưa có đơn vị thực hiện"
            selectPlaceholder="-- + Chọn thêm đơn vị thực hiện --"
            customPlaceholder="Hoặc nhập thêm đơn vị thực hiện (ngăn cách ;)..."
            required={editing}
            onChange={(nextDonVi) => {
              setDonVi(nextDonVi);
              const nextLeadKeys = new Set(
                parseUnitList(nextDonVi).map((u) => u.toLowerCase())
              );
              setPhoiHop((prev) =>
                formatUnitList(
                  parseUnitList(prev).filter((u) => !nextLeadKeys.has(u.toLowerCase()))
                )
              );
            }}
          />

          <label className="o">
            <span>Chủ trì thực hiện</span>
            <input type="text" id="d-chuTriUB" value={task.chuTriUB || ''} readOnly disabled />
          </label>

          <label className="o nua">
            <span>Tên cơ quan đầu mối</span>
            {editing ? (
              <select
                id="d-dauMoi"
                value={dauMoi}
                onChange={(e) => setDauMoi(e.target.value)}
              >
                <option value="">-- Chọn cơ quan đầu mối --</option>
                {[...new Set(dauMoi ? [...CO_QUAN_DAU_MOI, dauMoi] : CO_QUAN_DAU_MOI)].map(
                  (cq) => (
                    <option key={cq} value={cq}>
                      {cq}
                    </option>
                  )
                )}
              </select>
            ) : (
              <input type="text" id="d-dauMoi" value={task.dauMoi || ''} readOnly disabled />
            )}
          </label>

          <label className="o nua">
            <span>Văn bản phân công đầu mối</span>
            <input type="text" id="d-vbPhanCong" value={task.vbPhanCong || ''} readOnly disabled />
          </label>

          <CoordinatingUnitsField
            id="d-phoiHop"
            value={editing ? phoiHop : task.phoiHop || ''}
            editable={editing}
            unitNames={unitNames}
            partyUnitNames={partyUnitNames}
            leadUnit={editing ? donVi : task.donVi || ''}
            disabledUnitRoleLabel=" (Đang thực hiện)"
            onChange={setPhoiHop}
          />

          <LeadershipAssignmentField
            assignments={editing ? lanhDaoPhuTrach : normalizeLeadershipAssignments(task.lanhDaoPhuTrach)}
            trongSo={editing ? trongSo : normalizeTaskWeight(task.trongSo)}
            linhVuc={editing ? linhVuc : task.linhVuc}
            donVi={editing ? donVi : task.donVi}
            nguon={editing ? nguon : task.nguon}
            editable={editing}
            onChangeAssignments={setLanhDaoPhuTrach}
            onChangeTrongSo={setTrongSo}
            onApplyAutoSuggestion={() =>
              setLanhDaoPhuTrach(suggestLeadershipForTask({ linhVuc, donVi, nguon }).assignments)
            }
          />

          <label className="o nua">
            <span>Thời hạn theo văn bản</span>
            <input type="text" id="d-hanGoc" value={task.hanGoc || ''} readOnly disabled />
          </label>

          <label className="o nua">
            <span>Định kỳ báo cáo</span>
            <input type="text" id="d-dinhKy" value={task.dinhKy || ''} readOnly disabled />
          </label>

          <label className="o">
            <span>Hạn hoàn thành</span>
            {editing ? (
              <input
                type="date"
                id="d-han"
                value={han}
                onChange={(e) => setHan(e.target.value)}
              />
            ) : (
              <span className="o-ngay">
                <input
                  type="text"
                  className="ngay"
                  id="d-han"
                  value={ngayVN(task.han)}
                  placeholder="dd/mm/yyyy"
                  readOnly
                  disabled
                />
                <i className="lich" aria-hidden="true">
                  <svg
                    viewBox="0 0 16 16"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  >
                    <rect x="2" y="3.2" width="12" height="10.8" rx="1.6" />
                    <path d="M2 6.6h12M5.2 1.8v2.6M10.8 1.8v2.6" />
                  </svg>
                </i>
              </span>
            )}
          </label>

          <label className="o">
            <span>Ngày ban hành VB hoàn thành</span>
            {editing ? (
              <input
                type="date"
                id="d-ngayBanHanh"
                value={ngayBanHanh}
                onChange={(e) => setNgayBanHanh(e.target.value)}
              />
            ) : (
              <input
                type="text"
                id="d-ngayBanHanh"
                value={ngayBanHanhCua(task) ? ngayVN(ngayBanHanhCua(task)) : 'Chưa xác định'}
                readOnly
                disabled
              />
            )}
          </label>

          <label className="o">
            <span>Trạng thái</span>
            <select
              id="d-trangThai"
              value={editing ? trangThai : task.trangThai || 'Đang thực hiện'}
              onChange={(e) => {
                const next = e.target.value;
                setTrangThai(next);
                if (next === 'Đã hoàn thành') setTienDo(100);
              }}
              disabled={!editing}
            >
              <option value="Chưa thực hiện">Chưa thực hiện</option>
              <option value="Đang thực hiện">Đang thực hiện</option>
              <option value="Đã hoàn thành">Đã hoàn thành</option>
            </select>
          </label>

          <label className="o">
            <span>Tiến độ (%)</span>
            <input
              type="number"
              min={0}
              max={100}
              id="d-tienDo"
              value={editing ? tienDo : task.tienDo ?? 0}
              onChange={(e) => setTienDo(Number(e.target.value) || 0)}
              readOnly={!editing}
              disabled={!editing}
            />
          </label>

          {(task.minhChungFile || editing || canEdit) && (
            <div className="o day">
              <span>File minh chứng đính kèm (tải lên trực tiếp)</span>
              <div className="vb-upload-box">
                <input
                  ref={evidenceFileInputRef}
                  type="file"
                  accept=".pdf,.docx,.doc,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.txt"
                  style={{ display: 'none' }}
                  onChange={handlePickEvidenceFile}
                />
                <div className="vb-upload-info">
                  {pendingEvidenceFile ? (
                    <>
                      <b>{pendingEvidenceFile.name}</b>
                      <span className="chuthich">
                        ({formatFileSize(pendingEvidenceFile.size)} · tệp mới chờ lưu)
                      </span>
                    </>
                  ) : !removeExistingEvidenceFile && task.minhChungFile ? (
                    <>
                      <b>{task.minhChungFile.name}</b>
                      <span className="chuthich">
                        ({formatFileSize(task.minhChungFile.size)} · tải lên{' '}
                        {gioVN(task.minhChungFile.uploadedAt)})
                      </span>
                    </>
                  ) : (
                    <span className="chuthich">
                      Chọn tệp để lưu đính kèm và xem trực tiếp (mục Kết quả chỉ trích từ văn bản
                      minh chứng gửi trong Google Drive)
                    </span>
                  )}
                </div>
                <div className="vb-upload-actions">
                  {pendingEvidenceFile && onPreviewLocalFile ? (
                    <button
                      type="button"
                      className="btn nho chinh"
                      disabled={saving}
                      onClick={() =>
                        onPreviewLocalFile(pendingEvidenceFile, {
                          kind: 'evidence',
                          ma: task.ma,
                          vanBan: vanBan.trim() || task.vanBan,
                        })
                      }
                    >
                      Đọc file minh chứng
                    </button>
                  ) : !removeExistingEvidenceFile && task.minhChungFile ? (
                    <button
                      type="button"
                      className="btn nho chinh"
                      onClick={() => onViewEvidenceFile?.(task)}
                    >
                      Đọc file minh chứng
                    </button>
                  ) : null}
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        className="btn nho"
                        disabled={saving || readingEvidence}
                        onClick={() => {
                          if (!editing) setEditing(true);
                          evidenceFileInputRef.current?.click();
                        }}
                      >
                        {pendingEvidenceFile || (!removeExistingEvidenceFile && task.minhChungFile)
                          ? 'Chọn file khác'
                          : 'Đính kèm file…'}
                      </button>
                      {editing &&
                        (pendingEvidenceFile ||
                          (!removeExistingEvidenceFile && task.minhChungFile)) && (
                          <button
                            type="button"
                            className="btn nho"
                            style={{ color: 'var(--st-crit)' }}
                            disabled={saving}
                            onClick={() => {
                              setEvidenceReadNote('');
                              if (pendingEvidenceFile) {
                                setPendingEvidenceFile(null);
                              } else {
                                setRemoveExistingEvidenceFile(true);
                              }
                            }}
                          >
                            Gỡ tệp
                          </button>
                        )}
                    </>
                  )}
                </div>
              </div>
              {(readingEvidence || evidenceReadNote) && (
                <div className="vb-read-status" role="status">
                  <span>{evidenceReadNote || 'Đang đọc văn bản minh chứng Google Drive…'}</span>
                </div>
              )}
              {evidenceError && (
                <div className="canhbao" role="alert" style={{ marginTop: '8px', marginBottom: 0 }}>
                  <span className="bieu" aria-hidden="true">
                    !
                  </span>
                  <p>{evidenceError}</p>
                </div>
              )}
            </div>
          )}

          <div className="o day">
            <div className="vb-detail-heading">
              <span>Kết quả, văn bản đã ban hành</span>
              {canEdit && Array.isArray(task.minhChung) && task.minhChung.length > 0 ? (
                <div className="vb-upload-actions">
                  <button
                    type="button"
                    className="btn nho chinh"
                    disabled={saving || readingEvidence || readingDoc}
                    onClick={() => void handleExtractFromDriveEvidence('append')}
                  >
                    {readingEvidence
                      ? 'Đang trích từ minh chứng Drive…'
                      : 'Trích từ minh chứng Drive'}
                  </button>
                </div>
              ) : (
                <span className="chuthich" style={{ margin: 0 }}>
                  Chỉ trích từ văn bản minh chứng gửi trong Google Drive
                </span>
              )}
            </div>
            <textarea
              id="d-ketQua"
              rows={4}
              value={editing ? ketQua : task.ketQua || ''}
              onChange={(e) => setKetQua(e.target.value)}
              placeholder={
                editing
                  ? 'Chỉ tự động trích từ văn bản minh chứng gửi trong Google Drive (hoặc bấm "Trích từ minh chứng Drive" khi có minh chứng Drive)…'
                  : undefined
              }
              readOnly={!editing}
              disabled={!editing}
            />
          </div>

          <label className="o day">
            <span>Ghi chú</span>
            <textarea
              id="d-ghiChu"
              rows={2}
              style={{ minHeight: '46px' }}
              value={editing ? ghiChu : task.ghiChu || ''}
              onChange={(e) => setGhiChu(e.target.value)}
              readOnly={!editing}
              disabled={!editing}
            />
          </label>

          {(() => {
            const allMappings = [...driveMappings, ...partyDriveMappings];
            const matchedMappings = task.donVi
              ? allMappings.filter(
                  (m) => m.folderUrl && unitMatchesTaskOwner(task.donVi, m.unitName)
                )
              : [];
            if (matchedMappings.length === 0) return null;
            if (matchedMappings.length === 1) {
              const unitDriveMapping = matchedMappings[0];
              return (
                <div className="vb-read-status" style={{ marginTop: '6px' }}>
                  <span>
                    Thư mục Drive minh chứng (<b>{unitDriveMapping.unitName}</b>):{' '}
                    <a
                      href={unitDriveMapping.folderUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lienket"
                    >
                      {unitDriveMapping.folderName || 'Mở thư mục Drive'}
                    </a>
                  </span>
                </div>
              );
            }
            return (
              <div className="vb-read-status" style={{ marginTop: '6px' }}>
                <span>
                  Thư mục Drive minh chứng (<b>{task.donVi}</b> · {matchedMappings.length} đơn vị):{' '}
                  {matchedMappings.map((m, idx) => (
                    <span key={`${m.unitName}-${m.folderId}`}>
                      {idx > 0 ? ', ' : ''}
                      <a
                        href={m.folderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="lienket"
                      >
                        {m.unitName}
                      </a>
                    </span>
                  ))}
                </span>
              </div>
            );
          })()}

          {Array.isArray(task.minhChung) && task.minhChung.length > 0 && (
            <div className="ls" id="d-mc">
              <span className="nhan">Minh chứng Google Drive ({task.minhChung.length})</span>
              <ol className="drive-mc-list">
                {task.minhChung.map((mc) => {
                  const canReadDrive =
                    canEdit && hasDriveToken && isDriveFileAnalyzable(mc.mimeType, mc.name);
                  const isReadingThis = analyzingDriveFileId === mc.fileId;
                  const existingSnippet = mc.keyResults || mc.aiSummary || '';
                  return (
                    <li key={mc.fileId}>
                      <div className="vb-drive-mc-row">
                        <div>
                          <a
                            href={mc.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="lienket"
                            style={{ fontWeight: 600 }}
                          >
                            {mc.name}
                          </a>{' '}
                          <span style={{ color: 'var(--ink-2)' }}>
                            · {mc.unitName}
                            {mc.docDate
                              ? ` · ban hành ${ngayVN(mc.docDate)}${
                                  mc.dateSource === 'document'
                                    ? ' (từ nội dung VB)'
                                    : mc.dateSource === 'filename'
                                      ? ' (từ tên tệp)'
                                      : ''
                                }`
                              : ''}
                            {mc.extractedDeadline
                              ? ` · hạn trong VB: ${ngayVN(mc.extractedDeadline)}`
                              : ''}
                            {mc.modifiedTime ? ` (tải lên ${gioVN(mc.modifiedTime)})` : ''}
                          </span>
                        </div>
                        {canEdit && (
                          <div className="vb-upload-actions">
                            {existingSnippet && (
                              <button
                                type="button"
                                className="btn nho"
                                onClick={() => {
                                  const block = buildDriveEvidenceKetQuaBlock(task, mc);
                                  setEditing(true);
                                  applyDriveSnippetsToKetQua(
                                    [{ fileName: mc.name, block, docDate: mc.docDate }],
                                    'append'
                                  );
                                  setEvidenceReadNote(
                                    `Đã trích văn bản minh chứng Drive "${mc.name}" vào mục Kết quả.`
                                  );
                                }}
                              >
                                Trích vào Kết quả
                              </button>
                            )}
                            {canReadDrive && onAnalyzeDriveEvidence && (
                              <button
                                type="button"
                                className="btn nho chinh"
                                disabled={isReadingThis || saving}
                                onClick={() => {
                                  setAnalyzingDriveFileId(mc.fileId);
                                  setEvidenceError('');
                                      void onAnalyzeDriveEvidence(task, mc)
                                    .then((res) => {
                                      if (!res) return;
                                      const block = buildDriveEvidenceKetQuaBlock(task, mc, {
                                        docSymbol: res.docSymbol || mc.docSymbol,
                                        docDate: res.docDate || mc.docDate,
                                        docTitle: res.docTitle || mc.docTitle,
                                        keyResults: res.keyResults,
                                        aiSummary: res.aiSummary,
                                      });
                                      setEditing(true);
                                      applyDriveSnippetsToKetQua(
                                        [
                                          {
                                            fileName: mc.name,
                                            block,
                                            docDate: res.docDate || mc.docDate,
                                          },
                                        ],
                                        ketQua.trim() ? 'append' : 'replace'
                                      );
                                      setEvidenceReadNote(
                                        `Đã đọc file minh chứng Drive "${mc.name}" và trích số liệu vào mục Kết quả.`
                                      );
                                    })
                                    .catch((err) => {
                                      setEvidenceError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Không đọc được tệp minh chứng từ Google Drive.'
                                      );
                                    })
                                    .finally(() => setAnalyzingDriveFileId(null));
                                }}
                              >
                                {isReadingThis ? 'Đang đọc…' : 'Đọc & trích số liệu'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {mc.docTitle &&
                      (!mc.aiSummary ||
                        !mc.aiSummary
                          .toLowerCase()
                          .includes(mc.docTitle.slice(0, 28).toLowerCase())) ? (
                        <div className="docso" style={{ fontWeight: 600 }}>
                          {mc.docTitle}
                        </div>
                      ) : null}
                      {mc.aiSummary ? <div className="docso">{mc.aiSummary}</div> : null}
                      {mc.keyResults ? (
                        <pre className="vb-metrics-preview" style={{ marginTop: '4px' }}>
                          {mc.keyResults}
                        </pre>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {ls.length > 0 && (
            <div className="ls" id="d-ls">
              <span className="nhan">Lịch sử cập nhật</span>
              <ol id="d-ls-ds">
                {ls.map((h, idx) => {
                  const info = formatHistoryLabel(h);
                  return (
                    <li key={idx}>
                      <time>{gioVN(h.luc)}</time>{' '}
                      <span className={`pill ${info.xong ? 'xong' : 'dang'}`}>
                        <i className={`cham ${info.xong ? 'good' : 'neutral'}`} />
                        {info.label}
                      </span>{' '}
                      <span style={{ color: 'var(--ink-2)' }}>
                        {h.vb ? `theo ${h.vb}` : 'thủ công'}
                      </span>
                      {h.nd ? <div className="docso">{h.nd}</div> : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </div>

        {editing && canEdit && (
          <div className="dlg-chan">
            {allowDelete && (
              <button
                type="button"
                className="btn nho"
                style={{ color: 'var(--st-crit)' }}
                disabled={saving}
                onClick={() => setConfirmDelete(true)}
              >
                Xóa nhiệm vụ
              </button>
            )}
            <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="btn nho"
                disabled={saving}
                onClick={() => {
                  setPendingFile(null);
                  setRemoveExistingFile(false);
                  setFileError('');
                  setPendingEvidenceFile(null);
                  setRemoveExistingEvidenceFile(false);
                  setEvidenceError('');
                  setEvidenceReadNote('');
                  setLanhDaoPhuTrach(normalizeLeadershipAssignments(task.lanhDaoPhuTrach));
                  setTrongSo(normalizeTaskWeight(task.trongSo));
                  setEditing(false);
                }}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn chinh"
                disabled={saving}
                onClick={() => void handleSave()}
              >
                {saving
                  ? uploadProgress !== null
                    ? `Đang tải tệp (${uploadProgress}%)…`
                    : 'Đang lưu…'
                  : 'Lưu thay đổi'}
              </button>
            </div>
          </div>
        )}
      </form>
    </dialog>
  );
}

