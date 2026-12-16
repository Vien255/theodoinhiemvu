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
  deleteTaskAssignmentFile,
  formatFileSize,
  getTaskAssignmentFile,
  MAX_TASK_FILE_BYTES,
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
  gioVN,
  hopLeISO,
  ngayBanHanhCua,
  ngayVN,
  normalizeLeadershipAssignments,
  normalizeTaskWeight,
  suggestLeadershipForTask,
  tinhTrang,
} from '../utils/missionHelpers';
import {
  base64ToUint8Array,
  buildEvidenceResultText,
  formatVanBanSymbolAndDate,
  readTaskFileAndSummarizeResult,
} from '../utils/assignmentDocParser';
import type { DocViewerKind } from './AssignmentDocViewerModal';
import { CoordinatingUnitsField, formatUnitList, parseUnitList } from './CoordinatingUnitsField';
import { LeadershipAssignmentField } from './LeadershipAssignmentField';
import { StatusPill } from './StatusPill';

const MAX_READABLE_EVIDENCE_BYTES = 10 * 1024 * 1024;

export interface ExternalKetQuaDraft {
  taskId: string;
  text: string;
  docDate?: string;
  nonce: number;
}

interface TaskDetailModalProps {
  task: Task | null;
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
  externalKetQuaDraft?: ExternalKetQuaDraft | null;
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
  } | null>;
}

export function TaskDetailModal({
  task,
  vanbanMap,
  adminUid = '',
  writer,
  viewerKey,
  canEdit = false,
  canDelete,
  canAnalyzeAI = true,
  hasDriveToken = false,
  unitNames = [],
  partyUnitNames = [],
  driveMappings = [],
  partyDriveMappings = [],
  externalKetQuaDraft = null,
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
  const quickResultFileInputRef = useRef<HTMLInputElement>(null);
  const parseRunIdRef = useRef(0);
  const evidenceRunIdRef = useRef(0);
  const lastAutoVanBanRef = useRef('');
  const lastAutoKetQuaRef = useRef('');
  const autoReadAttemptedTaskIdRef = useRef<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fileError, setFileError] = useState('');
  const [readingDoc, setReadingDoc] = useState(false);
  const [docReadNote, setDocReadNote] = useState('');
  const [detectedSymbolValue, setDetectedSymbolValue] = useState('');

  const [pendingEvidenceFile, setPendingEvidenceFile] = useState<File | null>(null);
  const [pendingEvidenceCanStore, setPendingEvidenceCanStore] = useState(true);
  const [removeExistingEvidenceFile, setRemoveExistingEvidenceFile] = useState(false);
  const [readingEvidence, setReadingEvidence] = useState(false);
  const [evidenceReadNote, setEvidenceReadNote] = useState('');
  const [evidenceError, setEvidenceError] = useState('');
  const [extractedResultSnippet, setExtractedResultSnippet] = useState('');
  const [extractedResultDate, setExtractedResultDate] = useState('');
  const [analyzingDriveFileId, setAnalyzingDriveFileId] = useState<string | null>(null);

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
      evidenceRunIdRef.current += 1;
      lastAutoVanBanRef.current = '';
      lastAutoKetQuaRef.current = '';
      autoReadAttemptedTaskIdRef.current = null;
      setEditing(false);
      setConfirmDelete(false);
      setSaving(false);
      setFileError('');
      setReadingDoc(false);
      setDocReadNote('');
      setDetectedSymbolValue('');
      setPendingEvidenceFile(null);
      setPendingEvidenceCanStore(true);
      setRemoveExistingEvidenceFile(false);
      setReadingEvidence(false);
      setEvidenceReadNote('');
      setEvidenceError('');
      setExtractedResultSnippet('');
      setExtractedResultDate('');
      setAnalyzingDriveFileId(null);
      setPendingFile(null);
      setRemoveExistingFile(false);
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

  useEffect(() => {
    if (!task || !externalKetQuaDraft || externalKetQuaDraft.taskId !== task.id || !canEdit) {
      return;
    }
    const snippet = externalKetQuaDraft.text.trim();
    if (!snippet) return;
    setEditing(true);
    setExtractedResultSnippet(snippet);
    if (externalKetQuaDraft.docDate && hopLeISO(externalKetQuaDraft.docDate)) {
      setExtractedResultDate(externalKetQuaDraft.docDate);
      setNgayBanHanh((prev) => prev || externalKetQuaDraft.docDate || '');
    }
    setKetQua((prev) => {
      const current = prev.trim();
      if (!current || current === lastAutoKetQuaRef.current) {
        lastAutoKetQuaRef.current = snippet;
        return snippet;
      }
      if (current.includes(snippet)) return prev;
      return `${current}\n\n${snippet}`;
    });
    setEvidenceReadNote(
      'Đã trích nội dung số liệu chính vào mục Kết quả — kiểm tra và bấm "Lưu thay đổi".'
    );
  }, [externalKetQuaDraft?.nonce]);

  const applyExtractedSnippetToKetQua = (
    snippet: string,
    mode: 'auto' | 'replace' | 'append',
    docDate?: string
  ) => {
    const clean = snippet.trim();
    if (!clean) return;
    setExtractedResultSnippet(clean);
    if (docDate && hopLeISO(docDate)) {
      setExtractedResultDate(docDate);
      setNgayBanHanh((prev) => prev || docDate);
    }
    setKetQua((prev) => {
      const current = prev.trim();
      if (mode === 'replace') {
        lastAutoKetQuaRef.current = clean;
        return clean;
      }
      if (mode === 'append') {
        if (!current || current === lastAutoKetQuaRef.current) {
          lastAutoKetQuaRef.current = clean;
          return clean;
        }
        if (current.includes(clean)) return prev;
        return `${current}\n\n${clean}`;
      }
      if (!current || current === lastAutoKetQuaRef.current) {
        lastAutoKetQuaRef.current = clean;
        return clean;
      }
      return prev;
    });
  };

  const handleExtractSummaryFromBytes = async (options: {
    fileName: string;
    mimeType?: string;
    bytes: Uint8Array;
    kind: 'evidence' | 'task';
    applyMode?: 'auto' | 'append' | 'replace';
    canStoreNotice?: string;
    runId: number;
  }) => {
    const currentTask = task;
    if (!currentTask) return null;
    const {
      fileName,
      mimeType,
      bytes,
      kind,
      applyMode = 'auto',
      canStoreNotice,
      runId,
    } = options;

    const summaryRes = await readTaskFileAndSummarizeResult({
      fileName,
      mimeType,
      bytes,
      knownCodes: currentTask.ma ? [currentTask.ma] : [],
      kind,
      allowAI: canAnalyzeAI,
    });
    if (evidenceRunIdRef.current !== runId) return null;

    if (summaryRes.formattedVanBan) {
      setDetectedSymbolValue(summaryRes.formattedVanBan);
      setVanBan((prev) => {
        const trimmed = prev.trim();
        if (!trimmed || trimmed === lastAutoVanBanRef.current) {
          lastAutoVanBanRef.current = summaryRes.formattedVanBan;
          return summaryRes.formattedVanBan;
        }
        return prev;
      });
    }

    if (summaryRes.hasSummary) {
      applyExtractedSnippetToKetQua(summaryRes.resultSnippet, applyMode, summaryRes.docDate);
      setEvidenceReadNote(
        canStoreNotice ||
          `Đã tự động đọc tệp "${fileName}" và trích xuất tóm tắt kết quả vào ô Kết quả.`
      );
    } else {
      setExtractedResultSnippet(summaryRes.resultSnippet);
      setEvidenceReadNote(
        summaryRes.hasTextLayer
          ? `Chưa nhận diện được kết quả nổi bật trong "${fileName}" — bấm "Đọc ${kind === 'evidence' ? 'file minh chứng' : 'văn bản giao'}" để xem chi tiết.`
          : `Tệp "${fileName}" dạng ảnh/scan — bấm "Đọc ${kind === 'evidence' ? 'file minh chứng' : 'văn bản giao'}" rồi chọn "Đọc & trích số liệu bằng AI".`
      );
    }
    return summaryRes;
  };

  const handleAutoReadExistingFile = async (
    target: 'auto' | 'evidence' | 'assignment' | 'drive',
    explicitMode: 'auto' | 'append' = 'append'
  ) => {
    const currentTask = task;
    if (!currentTask || !canEdit || readingEvidence) return;
    setEvidenceError('');
    setEditing(true);

    const hasPendingEvidence = Boolean(pendingEvidenceFile);
    const hasStoredEvidence = Boolean(!removeExistingEvidenceFile && currentTask.minhChungFile);
    const hasPendingAssignment = Boolean(pendingFile);
    const hasStoredAssignment = Boolean(!removeExistingFile && currentTask.vbGiaoFile);
    const firstAnalyzableDrive = Array.isArray(currentTask.minhChung)
      ? currentTask.minhChung.find((mc) => isDriveFileAnalyzable(mc.mimeType))
      : undefined;

    const resolvedTarget: 'evidence-local' | 'evidence-stored' | 'assignment-local' | 'assignment-stored' | 'drive' | null =
      target === 'evidence'
        ? hasPendingEvidence
          ? 'evidence-local'
          : hasStoredEvidence
            ? 'evidence-stored'
            : null
        : target === 'assignment'
          ? hasPendingAssignment
            ? 'assignment-local'
            : hasStoredAssignment
              ? 'assignment-stored'
              : null
          : target === 'drive'
            ? firstAnalyzableDrive
              ? 'drive'
              : null
            : hasPendingEvidence
              ? 'evidence-local'
              : hasStoredEvidence
                ? 'evidence-stored'
                : hasPendingAssignment
                  ? 'assignment-local'
                  : hasStoredAssignment
                    ? 'assignment-stored'
                    : firstAnalyzableDrive
                      ? 'drive'
                      : null;

    if (!resolvedTarget) {
      setEvidenceReadNote('Nhiệm vụ chưa có tệp đính kèm để đọc. Hãy bấm "Chọn file đọc tóm tắt…".');
      return;
    }

    if (resolvedTarget === 'drive' && firstAnalyzableDrive) {
      if (!hasDriveToken || !onAnalyzeDriveEvidence) {
        setEvidenceError('Vui lòng kết nối Google Drive trong tab Liên kết Drive để đọc tệp minh chứng trên Drive.');
        return;
      }
      setAnalyzingDriveFileId(firstAnalyzableDrive.fileId);
      setReadingEvidence(true);
      setEvidenceReadNote(`Đang đọc tệp Drive "${firstAnalyzableDrive.name}" và trích tóm tắt kết quả…`);
      try {
        const res = await onAnalyzeDriveEvidence(currentTask, firstAnalyzableDrive);
        if (res) {
          const text = buildEvidenceResultText({
            fileName: firstAnalyzableDrive.name,
            docSymbol: res.docSymbol || firstAnalyzableDrive.docSymbol,
            docDate: res.docDate || firstAnalyzableDrive.docDate,
            keyResults: res.keyResults,
            summary: res.aiSummary,
            kind: 'evidence',
          });
          applyExtractedSnippetToKetQua(
            text,
            explicitMode,
            res.docDate || firstAnalyzableDrive.docDate
          );
          setEvidenceReadNote(
            `Đã đọc tệp Drive "${firstAnalyzableDrive.name}" và trích tóm tắt vào ô Kết quả.`
          );
        }
      } catch (err) {
        setEvidenceError(
          err instanceof Error ? err.message : 'Không đọc được tệp minh chứng từ Google Drive.'
        );
      } finally {
        setAnalyzingDriveFileId(null);
        setReadingEvidence(false);
      }
      return;
    }

    const runId = ++evidenceRunIdRef.current;
    setReadingEvidence(true);
    try {
      if (resolvedTarget === 'evidence-local' && pendingEvidenceFile) {
        setEvidenceReadNote(`Đang đọc "${pendingEvidenceFile.name}" và trích tóm tắt kết quả…`);
        const bytes = new Uint8Array(await pendingEvidenceFile.arrayBuffer());
        if (evidenceRunIdRef.current !== runId) return;
        await handleExtractSummaryFromBytes({
          fileName: pendingEvidenceFile.name,
          mimeType: pendingEvidenceFile.type,
          bytes,
          kind: 'evidence',
          applyMode: explicitMode,
          runId,
        });
      } else if (resolvedTarget === 'assignment-local' && pendingFile) {
        setEvidenceReadNote(`Đang đọc "${pendingFile.name}" và trích tóm tắt kết quả…`);
        const bytes = new Uint8Array(await pendingFile.arrayBuffer());
        if (evidenceRunIdRef.current !== runId) return;
        await handleExtractSummaryFromBytes({
          fileName: pendingFile.name,
          mimeType: pendingFile.type,
          bytes,
          kind: 'task',
          applyMode: explicitMode,
          runId,
        });
      } else if (resolvedTarget === 'evidence-stored' && currentTask.minhChungFile) {
        setEvidenceReadNote(`Đang tải & đọc "${currentTask.minhChungFile.name}" để tóm tắt kết quả…`);
        const fileData = await getTaskAssignmentFile(currentTask.minhChungFile, viewerKey);
        if (evidenceRunIdRef.current !== runId) return;
        await handleExtractSummaryFromBytes({
          fileName: fileData.name,
          mimeType: fileData.mimeType,
          bytes: base64ToUint8Array(fileData.dataBase64),
          kind: 'evidence',
          applyMode: explicitMode,
          runId,
        });
      } else if (resolvedTarget === 'assignment-stored' && currentTask.vbGiaoFile) {
        setEvidenceReadNote(`Đang tải & đọc "${currentTask.vbGiaoFile.name}" để tóm tắt kết quả…`);
        const fileData = await getTaskAssignmentFile(currentTask.vbGiaoFile, viewerKey);
        if (evidenceRunIdRef.current !== runId) return;
        await handleExtractSummaryFromBytes({
          fileName: fileData.name,
          mimeType: fileData.mimeType,
          bytes: base64ToUint8Array(fileData.dataBase64),
          kind: 'task',
          applyMode: explicitMode,
          runId,
        });
      }
    } catch (err) {
      if (evidenceRunIdRef.current === runId) {
        setEvidenceError(
          err instanceof Error
            ? err.message
            : 'Không tự đọc và tóm tắt được tệp nhiệm vụ này.'
        );
      }
    } finally {
      if (evidenceRunIdRef.current === runId) {
        setReadingEvidence(false);
      }
    }
  };

  useEffect(() => {
    if (!task || !editing || !canEdit) return;
    if (autoReadAttemptedTaskIdRef.current === task.id) return;
    if ((ketQua || '').trim() || readingEvidence) return;

    const hasStoredEvidence = Boolean(!removeExistingEvidenceFile && task.minhChungFile);
    const hasStoredTaskFile = Boolean(!removeExistingFile && task.vbGiaoFile);
    if (!hasStoredEvidence && !hasStoredTaskFile) return;

    autoReadAttemptedTaskIdRef.current = task.id;
    void handleAutoReadExistingFile(hasStoredEvidence ? 'evidence' : 'assignment', 'auto');
  }, [task, editing, canEdit, ketQua, readingEvidence, removeExistingEvidenceFile, removeExistingFile]);

  if (!task) {
    return <dialog ref={dialogRef} id="dlg" aria-labelledby="d-tieude" />;
  }

  const tt = tinhTrang(task);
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
    if (file.size > MAX_TASK_FILE_BYTES) {
      setFileError(
        `Tệp "${file.name}" (${formatFileSize(file.size)}) vượt quá giới hạn 700 KB. Vui lòng nén nhẹ tệp PDF/ảnh.`
      );
      return;
    }
    setPendingFile(file);
    setRemoveExistingFile(false);

    const runId = ++parseRunIdRef.current;
    const evRunId = ++evidenceRunIdRef.current;
    setReadingDoc(true);
    setReadingEvidence(true);
    setDocReadNote('Đang đọc số, ký hiệu và trích xuất tóm tắt từ tệp nhiệm vụ…');
    setDetectedSymbolValue('');

    void (async () => {
      try {
        const buf = await file.arrayBuffer();
        if (parseRunIdRef.current !== runId) return;
        const bytes = new Uint8Array(buf);
        const summaryRes = await readTaskFileAndSummarizeResult({
          fileName: file.name,
          mimeType: file.type,
          bytes,
          knownCodes: task.ma ? [task.ma] : [],
          kind: 'task',
          allowAI: canAnalyzeAI,
        });
        if (parseRunIdRef.current !== runId) return;

        if (summaryRes.formattedVanBan) {
          setDetectedSymbolValue(summaryRes.formattedVanBan);
          setVanBan((prev) => {
            const trimmed = prev.trim();
            if (!trimmed || trimmed === lastAutoVanBanRef.current) {
              lastAutoVanBanRef.current = summaryRes.formattedVanBan;
              return summaryRes.formattedVanBan;
            }
            return prev;
          });
          setDocReadNote(
            summaryRes.hasSummary
              ? `Đã nhận diện ${summaryRes.formattedVanBan} và trích tóm tắt vào ô Kết quả.`
              : `Đã nhận diện số, ký hiệu trong tệp: ${summaryRes.formattedVanBan}`
          );
        } else {
          setDocReadNote(
            summaryRes.hasSummary
              ? 'Đã đọc tệp nhiệm vụ và trích xuất tóm tắt nội dung vào ô Kết quả.'
              : 'Chưa tự nhận diện được số ký hiệu trong tệp — bấm "Đọc văn bản giao" để xem chi tiết.'
          );
        }

        if (evidenceRunIdRef.current === evRunId && summaryRes.hasSummary) {
          applyExtractedSnippetToKetQua(summaryRes.resultSnippet, 'auto', summaryRes.docDate);
          setEvidenceReadNote(
            `Đã tự động đọc tệp "${file.name}" và trích xuất tóm tắt vào ô Kết quả.`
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
        if (evidenceRunIdRef.current === evRunId) {
          setReadingEvidence(false);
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
    if (file.size > MAX_READABLE_EVIDENCE_BYTES) {
      setEvidenceError(
        `Tệp "${file.name}" (${formatFileSize(file.size)}) vượt quá giới hạn đọc 10 MB.`
      );
      return;
    }

    const canStore = file.size <= MAX_TASK_FILE_BYTES;
    setEditing(true);
    setPendingEvidenceFile(file);
    setPendingEvidenceCanStore(canStore);
    setRemoveExistingEvidenceFile(false);
    setExtractedResultSnippet('');
    setExtractedResultDate('');

    const runId = ++evidenceRunIdRef.current;
    setReadingEvidence(true);
    setEvidenceReadNote(
      canStore
        ? 'Đang tự động đọc tệp và trích tóm tắt kết quả, số liệu chính…'
        : `Tệp (${formatFileSize(file.size)}) lớn hơn 700 KB nên chỉ đọc trích tóm tắt (không lưu tệp gốc lên Firebase)…`
    );

    void (async () => {
      try {
        const buf = await file.arrayBuffer();
        if (evidenceRunIdRef.current !== runId) return;
        const bytes = new Uint8Array(buf);
        await handleExtractSummaryFromBytes({
          fileName: file.name,
          mimeType: file.type,
          bytes,
          kind: 'evidence',
          applyMode: 'auto',
          canStoreNotice: canStore
            ? 'Đã tự động đọc tệp và trích xuất tóm tắt kết quả vào ô Kết quả.'
            : 'Đã trích tóm tắt kết quả từ tệp (>700 KB không lưu tệp đính kèm, bấm Lưu thay đổi để lưu Kết quả).',
          runId,
        });
      } catch {
        if (evidenceRunIdRef.current === runId) {
          setEvidenceReadNote(
            'Không tự trích xuất được tóm tắt từ tệp này, vui lòng bấm "Đọc file minh chứng" để xem trực tiếp.'
          );
        }
      } finally {
        if (evidenceRunIdRef.current === runId) {
          setReadingEvidence(false);
        }
      }
    })();
  };

  const handleSave = async () => {
    if (!onUpdateTask || saving) return;
    setSaving(true);
    setFileError('');
    setEvidenceError('');

    try {
      let nextVbGiaoFile = removeExistingFile ? undefined : task.vbGiaoFile;
      if (pendingFile) {
        nextVbGiaoFile = await uploadTaskAssignmentFile(writer || adminUid, pendingFile, task.id);
      }
      if ((pendingFile || removeExistingFile) && task.vbGiaoFile?.id) {
        void deleteTaskAssignmentFile(task.vbGiaoFile.id);
      }

      let nextMinhChungFile = removeExistingEvidenceFile ? undefined : task.minhChungFile;
      if (pendingEvidenceFile && pendingEvidenceCanStore) {
        nextMinhChungFile = await uploadTaskAssignmentFile(
          writer || adminUid,
          pendingEvidenceFile,
          task.id
        );
      }
      if (
        ((pendingEvidenceFile && pendingEvidenceCanStore) || removeExistingEvidenceFile) &&
        task.minhChungFile?.id
      ) {
        void deleteTaskAssignmentFile(task.minhChungFile.id);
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
        nd: ketQua.trim() || `Cập nhật thông tin nhiệm vụ ${task.ma}`,
      };
      history.push(entry);

      const cleanDonVi = formatUnitList(parseUnitList(donVi));
      const leadKeySet = new Set(parseUnitList(cleanDonVi).map((u) => u.toLowerCase()));
      const cleanPhoiHop = formatUnitList(
        parseUnitList(phoiHop).filter((u) => !leadKeySet.has(u.toLowerCase()))
      );

      onUpdateTask({
        ...task,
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
                      Chưa có tệp văn bản giao nhiệm vụ đính kèm (tối đa 700 KB)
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
                  {canEdit && (pendingFile || (!removeExistingFile && task.vbGiaoFile)) && (
                    <button
                      type="button"
                      className="btn nho"
                      disabled={saving || readingEvidence}
                      onClick={() => void handleAutoReadExistingFile('assignment', 'append')}
                    >
                      {readingEvidence ? 'Đang tóm tắt…' : 'Đọc & tóm tắt vào Kết quả'}
                    </button>
                  )}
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
              <span>File minh chứng thực hiện nhiệm vụ (đọc &amp; trích số liệu vào Kết quả)</span>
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
                        ({formatFileSize(pendingEvidenceFile.size)}
                        {pendingEvidenceCanStore
                          ? ' · tệp minh chứng mới chờ lưu'
                          : ' · chỉ đọc trích số liệu, không đính kèm >700 KB'}
                        )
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
                      Chọn tệp minh chứng (PDF, Word, Excel, ảnh, TXT) để đọc chi tiết và trích số
                      liệu chính vào mục Kết quả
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
                  {canEdit &&
                    (pendingEvidenceFile || (!removeExistingEvidenceFile && task.minhChungFile)) && (
                      <button
                        type="button"
                        className="btn nho"
                        disabled={saving || readingEvidence}
                        onClick={() => void handleAutoReadExistingFile('evidence', 'append')}
                      >
                        {readingEvidence ? 'Đang tóm tắt…' : 'Tóm tắt vào Kết quả'}
                      </button>
                    )}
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
                          ? 'Chọn file minh chứng khác'
                          : 'Tải & đọc file minh chứng…'}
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
                              evidenceRunIdRef.current += 1;
                              setReadingEvidence(false);
                              setEvidenceReadNote('');
                              setExtractedResultSnippet('');
                              setExtractedResultDate('');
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
                  <span>{evidenceReadNote || 'Đang đọc file minh chứng…'}</span>
                </div>
              )}
              {extractedResultSnippet && editing && (
                <div className="vb-evidence-extract-box">
                  <div className="vb-detail-heading">
                    <span>Nội dung &amp; số liệu chính trích từ file minh chứng</span>
                    <div className="vb-upload-actions">
                      <button
                        type="button"
                        className="btn nho"
                        onClick={() =>
                          applyExtractedSnippetToKetQua(
                            extractedResultSnippet,
                            'replace',
                            extractedResultDate
                          )
                        }
                      >
                        Điền thay vào Kết quả
                      </button>
                      <button
                        type="button"
                        className="btn nho chinh"
                        onClick={() =>
                          applyExtractedSnippetToKetQua(
                            extractedResultSnippet,
                            'append',
                            extractedResultDate
                          )
                        }
                      >
                        Thêm vào Kết quả
                      </button>
                    </div>
                  </div>
                  <pre className="vb-metrics-preview">{extractedResultSnippet}</pre>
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
              {canEdit && (
                <div className="vb-upload-actions">
                  <input
                    ref={quickResultFileInputRef}
                    type="file"
                    accept=".pdf,.docx,.doc,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.txt"
                    style={{ display: 'none' }}
                    onChange={handlePickEvidenceFile}
                  />
                  {(pendingEvidenceFile ||
                    (!removeExistingEvidenceFile && task.minhChungFile) ||
                    pendingFile ||
                    (!removeExistingFile && task.vbGiaoFile) ||
                    (Array.isArray(task.minhChung) &&
                      task.minhChung.some((mc) => isDriveFileAnalyzable(mc.mimeType)))) && (
                    <button
                      type="button"
                      className="btn nho chinh"
                      disabled={saving || readingEvidence || readingDoc}
                      onClick={() => void handleAutoReadExistingFile('auto', 'append')}
                    >
                      {readingEvidence
                        ? 'Đang đọc & trích tóm tắt…'
                        : 'Tự động đọc file & tóm tắt kết quả'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn nho"
                    disabled={saving || readingEvidence || readingDoc}
                    onClick={() => quickResultFileInputRef.current?.click()}
                  >
                    Chọn file đọc tóm tắt…
                  </button>
                </div>
              )}
            </div>
            <textarea
              id="d-ketQua"
              rows={4}
              value={editing ? ketQua : task.ketQua || ''}
              onChange={(e) => setKetQua(e.target.value)}
              placeholder={
                editing
                  ? 'Nhập kết quả thực hiện hoặc bấm "Tự động đọc file & tóm tắt kết quả" / chọn tệp minh chứng để hệ thống tự trích xuất…'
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
                  const canReadDrive = canEdit && hasDriveToken && isDriveFileAnalyzable(mc.mimeType);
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
                                  const text = buildEvidenceResultText({
                                    fileName: mc.name,
                                    docSymbol: mc.docSymbol,
                                    docDate: mc.docDate,
                                    keyResults: mc.keyResults,
                                    summary: mc.aiSummary,
                                  });
                                  setEditing(true);
                                  applyExtractedSnippetToKetQua(text, 'append', mc.docDate);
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
                                      const text = buildEvidenceResultText({
                                        fileName: mc.name,
                                        docSymbol: res.docSymbol || mc.docSymbol,
                                        docDate: res.docDate || mc.docDate,
                                        keyResults: res.keyResults,
                                        summary: res.aiSummary,
                                      });
                                      setEditing(true);
                                      applyExtractedSnippetToKetQua(
                                        text,
                                        ketQua.trim() ? 'append' : 'replace',
                                        res.docDate || mc.docDate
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
                  setExtractedResultSnippet('');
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
                {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
              </button>
            </div>
          </div>
        )}
      </form>
    </dialog>
  );
}

