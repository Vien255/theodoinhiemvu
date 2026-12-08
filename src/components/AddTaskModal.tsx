import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { LeadershipAssignment, Task, TaskWeight } from '../types/mission';
import {
  formatFileSize,
  MAX_TASK_FILE_BYTES,
  uploadTaskAssignmentFile,
  type TaskWriterContext,
} from '../services/firestoreSync';
import {
  analyzeAssignmentDocWithAI,
  decomposeAssignmentDocWithAI,
  extractAssignmentDocDetails,
  formatVanBanSymbolAndDate,
  MAX_DECOMPOSE_FILE_BYTES,
} from '../utils/assignmentDocParser';
import {
  COLLECTIVE_UNIT_OPTIONS,
  CO_QUAN_DAU_MOI,
  formatLeadershipSummary,
  generateNextTaskCode,
  hopLeISO,
  LINH_VUC,
  NGUON,
  suggestLeadershipForTask,
} from '../utils/missionHelpers';
import { LeadershipAssignmentField } from './LeadershipAssignmentField';

interface DecomposedTaskRow {
  rowId: string;
  selected: boolean;
  ma: string;
  isManualMa: boolean;
  donVi: string;
  phoiHop: string;
  dauMoi: string;
  noiDung: string;
  linhVuc: string;
  han: string;
  hanRaw: string;
  sourceQuote: string;
  lanhDaoPhuTrach: LeadershipAssignment[];
  manualLeadership: boolean;
  trongSo: TaskWeight;
}

interface AddTaskModalProps {
  open: boolean;
  openForDecompose?: boolean;
  adminUid: string;
  writer?: TaskWriterContext;
  unitNames: string[];
  partyUnitNames?: string[];
  tasks?: Task[];
  onClose: () => void;
  onSave: (task: Task) => void;
  onSaveMany?: (tasks: Task[]) => void;
  onPreviewFile?: (file: File, context: { ma?: string; vanBan?: string }) => void;
}

export function AddTaskModal({
  open,
  openForDecompose = false,
  adminUid,
  writer,
  unitNames,
  partyUnitNames = [],
  tasks = [],
  onClose,
  onSave,
  onSaveMany,
  onPreviewFile,
}: AddTaskModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const parseRunIdRef = useRef(0);
  const lastAutoVanBanRef = useRef('');
  const lastAutoHanRef = useRef('');
  const selectedFileBytesRef = useRef<Uint8Array | null>(null);

  const [nguon, setNguon] = useState('Ban Thường vụ Đảng ủy');
  const suggestedMa = useMemo(() => generateNextTaskCode(nguon, tasks), [nguon, tasks]);
  const [ma, setMa] = useState(() => generateNextTaskCode('Ban Thường vụ Đảng ủy', tasks));
  const [isManualMa, setIsManualMa] = useState(false);
  const [noiDung, setNoiDung] = useState('');
  const [vanBan, setVanBan] = useState('');
  const [linhVuc, setLinhVuc] = useState('');
  const [donVi, setDonVi] = useState(unitNames[0] || '');
  const [dauMoi, setDauMoi] = useState('');
  const [phoiHop, setPhoiHop] = useState('');
  const [han, setHan] = useState('');
  const [ghiChu, setGhiChu] = useState('');
  const [lanhDaoPhuTrach, setLanhDaoPhuTrach] = useState<LeadershipAssignment[]>(
    () =>
      suggestLeadershipForTask({
        linhVuc: '',
        donVi: unitNames[0] || '',
        nguon: 'Ban Thường vụ Đảng ủy',
      }).assignments
  );
  const [trongSo, setTrongSo] = useState<TaskWeight>(1);
  const [manualLeadershipTouched, setManualLeadershipTouched] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [readingDoc, setReadingDoc] = useState(false);
  const [decomposingDoc, setDecomposingDoc] = useState(false);
  const [docReadNote, setDocReadNote] = useState('');
  const [detectedSymbolValue, setDetectedSymbolValue] = useState('');
  const [detectedSubject, setDetectedSubject] = useState('');
  const [verbatimText, setVerbatimText] = useState('');
  const [showVerbatim, setShowVerbatim] = useState(false);
  const [copiedVerbatim, setCopiedVerbatim] = useState(false);
  const [decomposedRows, setDecomposedRows] = useState<DecomposedTaskRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const allKnownUnits = useMemo(
    () => [...new Set([...COLLECTIVE_UNIT_OPTIONS, ...unitNames, ...partyUnitNames])],
    [unitNames, partyUnitNames]
  );
  const nguonChoices = useMemo(
    () => [...new Set(['Ban Thường vụ Đảng ủy', ...NGUON])],
    []
  );

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      setError('');
      if (!donVi && unitNames.length > 0) setDonVi(unitNames[0]);
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, donVi, unitNames]);

  useEffect(() => {
    if (open && !isManualMa) {
      setMa(suggestedMa);
    }
  }, [open, isManualMa, suggestedMa]);

  useEffect(() => {
    if (!manualLeadershipTouched) {
      setLanhDaoPhuTrach(suggestLeadershipForTask({ linhVuc, donVi, nguon }).assignments);
    }
  }, [linhVuc, donVi, nguon, manualLeadershipTouched]);

  const applyNguonToBatchRows = (nextNguon: string) => {
    setDecomposedRows((prev) => {
      if (prev.length === 0) return prev;
      const virtualTasks: Task[] = [...tasks];
      return prev.map((row) => {
        const nextMa = row.isManualMa
          ? row.ma
          : generateNextTaskCode(nextNguon, virtualTasks);
        virtualTasks.push({
          id: `virtual-${row.rowId}`,
          ma: nextMa,
          nguon: nextNguon,
          vanBan: '',
          linhVuc: '',
          noiDung: '',
          donVi: '',
          trangThai: 'Đang thực hiện',
        });
        const nextLeadership = row.manualLeadership
          ? row.lanhDaoPhuTrach
          : suggestLeadershipForTask({
              linhVuc: row.linhVuc,
              donVi: row.donVi,
              nguon: nextNguon,
            }).assignments;
        return {
          ...row,
          ma: nextMa,
          lanhDaoPhuTrach: nextLeadership,
        };
      });
    });
  };

  const normalizedMa = ma.trim().toUpperCase();
  const isDuplicateMa = useMemo(
    () =>
      Boolean(normalizedMa) &&
      tasks.some((t) => String(t.ma || '').trim().toUpperCase() === normalizedMa),
    [normalizedMa, tasks]
  );

  const selectedDecomposedCount = useMemo(
    () => decomposedRows.filter((r) => r.selected).length,
    [decomposedRows]
  );
  const isBatchMode = decomposedRows.length > 0;
  const canAttachSelectedFile = Boolean(
    selectedFile && selectedFile.size > 0 && selectedFile.size <= MAX_TASK_FILE_BYTES
  );

  const resetDetectedDocState = () => {
    parseRunIdRef.current += 1;
    selectedFileBytesRef.current = null;
    setReadingDoc(false);
    setDecomposingDoc(false);
    setDocReadNote('');
    setDetectedSymbolValue('');
    setDetectedSubject('');
    setVerbatimText('');
    setShowVerbatim(false);
    setCopiedVerbatim(false);
    setDecomposedRows([]);
  };

  const applyDetectedVanBan = (formatted: string) => {
    if (!formatted) return;
    setDetectedSymbolValue(formatted);
    setVanBan((prev) => {
      const trimmed = prev.trim();
      if (!trimmed || trimmed === lastAutoVanBanRef.current) {
        lastAutoVanBanRef.current = formatted;
        return formatted;
      }
      return prev;
    });
  };

  const applyDetectedDeadline = (isoDate: string) => {
    if (!isoDate || !hopLeISO(isoDate)) return;
    setHan((prev) => {
      if (!prev || prev === lastAutoHanRef.current) {
        lastAutoHanRef.current = isoDate;
        return isoDate;
      }
      return prev;
    });
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    e.target.value = '';
    if (!file) return;
    setError('');
    if (file.size <= 0) {
      setError('Tệp văn bản giao nhiệm vụ trống, vui lòng chọn tệp khác.');
      return;
    }
    if (file.size > MAX_DECOMPOSE_FILE_BYTES) {
      setError(
        `Tệp "${file.name}" (${formatFileSize(file.size)}) vượt quá giới hạn 15 MB để đọc và phân tích.`
      );
      return;
    }

    const runId = ++parseRunIdRef.current;
    selectedFileBytesRef.current = null;
    setSelectedFile(file);
    setReadingDoc(true);
    setDecomposedRows([]);
    setVerbatimText('');
    setShowVerbatim(false);
    setDocReadNote('Đang đọc số, ký hiệu và trích xuất nội dung văn bản từ tệp…');
    setDetectedSymbolValue('');
    setDetectedSubject('');

    void (async () => {
      try {
        const buf = await file.arrayBuffer();
        if (parseRunIdRef.current !== runId) return;
        const bytes = new Uint8Array(buf);
        selectedFileBytesRef.current = bytes;

        const localInfo = await extractAssignmentDocDetails({
          name: file.name,
          mimeType: file.type,
          bytes,
        });
        if (parseRunIdRef.current !== runId) return;

        if (localInfo.extractedText.trim()) {
          setVerbatimText(localInfo.extractedText.trim());
        }
        if (localInfo.docTitle) {
          setDetectedSubject(localInfo.docTitle);
        }
        if (localInfo.extractedDeadline) {
          applyDetectedDeadline(localInfo.extractedDeadline);
        }

        if (localInfo.formattedVanBan) {
          applyDetectedVanBan(localInfo.formattedVanBan);
          setDocReadNote(
            `Đã đọc số, ký hiệu văn bản: ${localInfo.formattedVanBan}. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để tách nhiệm vụ cho từng cơ quan.`
          );
          setReadingDoc(false);
          return;
        }

        setDocReadNote('Đang đọc sâu số, ký hiệu văn bản…');
        const aiResult = await analyzeAssignmentDocWithAI({
          fileName: file.name,
          mimeType: file.type,
          bytes,
          knownCodes: ma.trim() ? [ma.trim().toUpperCase()] : [],
          throwOnError: false,
        });
        if (parseRunIdRef.current !== runId) return;

        if (aiResult) {
          if (aiResult.extractedContent.trim() && !localInfo.extractedText.trim()) {
            setVerbatimText(aiResult.extractedContent.trim());
          }
          if (aiResult.docTitle || aiResult.summary) {
            setDetectedSubject(aiResult.docTitle || aiResult.summary);
          }
          if (aiResult.extractedDeadline) {
            applyDetectedDeadline(aiResult.extractedDeadline);
          }
          const aiFormatted = formatVanBanSymbolAndDate(aiResult.docSymbol, aiResult.docDate);
          if (aiFormatted) {
            applyDetectedVanBan(aiFormatted);
            setDocReadNote(
              `Đã đọc số, ký hiệu văn bản: ${aiFormatted}. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để tách nhiệm vụ cho từng cơ quan.`
            );
            setReadingDoc(false);
            return;
          }
        }

        const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
        if (baseName) {
          setVanBan((prev) => {
            const trimmed = prev.trim();
            if (!trimmed || trimmed === lastAutoVanBanRef.current) {
              lastAutoVanBanRef.current = baseName;
              return baseName;
            }
            return prev;
          });
        }
        setDocReadNote(
          localInfo.hasTextLayer
            ? 'Đã đọc nội dung chữ từ tệp. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để tách nhiệm vụ cho từng cơ quan.'
            : 'Tệp dạng scan/ảnh chưa có lớp chữ — bấm "Đọc nguyên văn & phân rả nhiệm vụ" để OCR toàn văn và tách nhiệm vụ theo cơ quan.'
        );
      } catch {
        if (parseRunIdRef.current !== runId) return;
        setDocReadNote(
          'Vui lòng bấm "Đọc nguyên văn & phân rả nhiệm vụ" hoặc "Đọc văn bản" để kiểm tra tệp.'
        );
      } finally {
        if (parseRunIdRef.current === runId) {
          setReadingDoc(false);
        }
      }
    })();
  };

  const handleDecomposeDocument = async () => {
    if (!selectedFile || decomposingDoc || saving) return;
    setError('');
    setDecomposingDoc(true);
    try {
      let bytes = selectedFileBytesRef.current;
      if (!bytes) {
        bytes = new Uint8Array(await selectedFile.arrayBuffer());
        selectedFileBytesRef.current = bytes;
      }

      const result = await decomposeAssignmentDocWithAI({
        fileName: selectedFile.name,
        mimeType: selectedFile.type,
        bytes,
        unitOptions: allKnownUnits,
        linhVucOptions: [...LINH_VUC],
        dauMoiOptions: [...CO_QUAN_DAU_MOI],
        nguonOptions: nguonChoices,
      });

      if (result.fullText) {
        setVerbatimText(result.fullText);
        setShowVerbatim(true);
      }
      if (result.docTitle) {
        setDetectedSubject(result.docTitle);
      }
      if (result.formattedVanBan) {
        applyDetectedVanBan(result.formattedVanBan);
      }
      const nextNguon = result.nguonSuggested || nguon;
      if (result.nguonSuggested && nguonChoices.includes(result.nguonSuggested)) {
        setNguon(result.nguonSuggested);
      }

      if (result.tasks.length === 0) {
        setDocReadNote(
          'Đã đọc nguyên văn văn bản nhưng chưa phát hiện danh sách phân công cụ thể theo từng cơ quan. Bạn có thể tự nhập hoặc thêm dòng phân công thủ công.'
        );
        return;
      }

      const virtualTasks: Task[] = [...tasks];
      const rows: DecomposedTaskRow[] = result.tasks.map((cand, idx) => {
        const nextMa = generateNextTaskCode(nextNguon, virtualTasks);
        virtualTasks.push({
          id: `virtual-init-${idx}`,
          ma: nextMa,
          nguon: nextNguon,
          vanBan: '',
          linhVuc: '',
          noiDung: '',
          donVi: '',
          trangThai: 'Đang thực hiện',
        });
        const cleanDonVi = cand.donVi || unitNames[0] || '';
        const suggestedLead = suggestLeadershipForTask({
          linhVuc: cand.linhVuc,
          donVi: cleanDonVi,
          nguon: nextNguon,
        }).assignments;

        return {
          rowId: `dec-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          selected: true,
          ma: nextMa,
          isManualMa: false,
          donVi: cleanDonVi,
          phoiHop: cand.phoiHop,
          dauMoi: cand.dauMoi,
          noiDung: cand.noiDung,
          linhVuc: cand.linhVuc,
          han: cand.han,
          hanRaw: cand.hanRaw,
          sourceQuote: cand.sourceQuote,
          lanhDaoPhuTrach: suggestedLead,
          manualLeadership: false,
          trongSo: 1,
        };
      });

      setDecomposedRows(rows);
      setDocReadNote(
        `Đã đọc nguyên văn văn bản (${result.fullText.length.toLocaleString('vi-VN')} ký tự) và phân rả thành ${rows.length} nhiệm vụ theo từng cơ quan.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc nguyên văn và phân rả nhiệm vụ từ tệp văn bản.'
      );
    } finally {
      setDecomposingDoc(false);
    }
  };

  const updateDecomposedRow = (
    rowId: string,
    updater: (row: DecomposedTaskRow) => DecomposedTaskRow
  ) => {
    setDecomposedRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const next = updater(row);
        if (
          !next.manualLeadership &&
          (next.donVi !== row.donVi || next.linhVuc !== row.linhVuc)
        ) {
          return {
            ...next,
            lanhDaoPhuTrach: suggestLeadershipForTask({
              linhVuc: next.linhVuc,
              donVi: next.donVi,
              nguon,
            }).assignments,
          };
        }
        return next;
      })
    );
  };

  const handleAddEmptyDecomposedRow = () => {
    const virtualTasks: Task[] = [
      ...tasks,
      ...decomposedRows.map((r) => ({
        id: r.rowId,
        ma: r.ma,
        nguon,
        vanBan: '',
        linhVuc: '',
        noiDung: '',
        donVi: '',
        trangThai: 'Đang thực hiện',
      })),
    ];
    const nextMa = generateNextTaskCode(nguon, virtualTasks);
    const defaultDonVi = unitNames[0] || '';
    const newRow: DecomposedTaskRow = {
      rowId: `dec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      selected: true,
      ma: nextMa,
      isManualMa: false,
      donVi: defaultDonVi,
      phoiHop: '',
      dauMoi: '',
      noiDung: '',
      linhVuc: '',
      han: han || '',
      hanRaw: '',
      sourceQuote: '',
      lanhDaoPhuTrach: suggestLeadershipForTask({
        linhVuc: '',
        donVi: defaultDonVi,
        nguon,
      }).assignments,
      manualLeadership: false,
      trongSo: 1,
    };
    setDecomposedRows((prev) => [...prev, newRow]);
  };

  const handleCopyVerbatim = async () => {
    if (!verbatimText) return;
    try {
      await navigator.clipboard.writeText(verbatimText);
      setCopiedVerbatim(true);
      window.setTimeout(() => setCopiedVerbatim(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const resetFormAndClose = () => {
    setIsManualMa(false);
    setMa('');
    setNoiDung('');
    setVanBan('');
    setDauMoi('');
    setPhoiHop('');
    setHan('');
    setGhiChu('');
    setManualLeadershipTouched(false);
    setTrongSo(1);
    setLanhDaoPhuTrach(suggestLeadershipForTask({ linhVuc, donVi, nguon }).assignments);
    setSelectedFile(null);
    lastAutoVanBanRef.current = '';
    lastAutoHanRef.current = '';
    resetDetectedDocState();
    onClose();
  };

  const handleSaveDecomposedBatch = async () => {
    if (saving) return;
    const chosen = decomposedRows.filter((r) => r.selected);
    if (chosen.length === 0) {
      setError('Vui lòng chọn ít nhất 1 nhiệm vụ trong danh sách phân rả để lưu.');
      return;
    }

    const seenCodes = new Set(
      tasks.map((t) => String(t.ma || '').trim().toUpperCase()).filter(Boolean)
    );

    for (let i = 0; i < chosen.length; i += 1) {
      const row = chosen[i];
      const cleanCode = row.ma.trim().toUpperCase();
      if (!cleanCode) {
        setError(`Dòng phân rả #${i + 1} chưa có mã nhiệm vụ.`);
        return;
      }
      if (seenCodes.has(cleanCode)) {
        setError(
          `Mã nhiệm vụ "${cleanCode}" bị trùng với nhiệm vụ đã có hoặc dòng khác đang chọn.`
        );
        return;
      }
      if (!row.noiDung.trim()) {
        setError(`Nhiệm vụ ${cleanCode} chưa có nội dung nhiệm vụ.`);
        return;
      }
      seenCodes.add(cleanCode);
    }

    setSaving(true);
    setError('');
    try {
      const batchId = `batch-${Date.now()}`;
      const sharedVbFile =
        selectedFile && selectedFile.size <= MAX_TASK_FILE_BYTES
          ? await uploadTaskAssignmentFile(writer || adminUid, selectedFile, batchId)
          : undefined;

      const nowISO = new Date().toISOString();
      const createdTasks: Task[] = chosen.map((row, idx) => {
        const cleanCode = row.ma.trim().toUpperCase();
        const taskId = `task-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
        const leadershipSummary = formatLeadershipSummary(row.lanhDaoPhuTrach);
        return {
          id: taskId,
          ma: cleanCode,
          nguon: nguon.trim(),
          vanBan: vanBan.trim(),
          linhVuc: row.linhVuc.trim(),
          noiDung: row.noiDung.trim(),
          donVi: row.donVi.trim(),
          dauMoi: row.dauMoi.trim() || undefined,
          phoiHop: row.phoiHop.trim() || undefined,
          lanhDaoPhuTrach: row.lanhDaoPhuTrach.length > 0 ? row.lanhDaoPhuTrach : undefined,
          trongSo: row.trongSo,
          han: row.han || undefined,
          hanGoc: row.han
            ? `${row.han.slice(8, 10)}/${row.han.slice(5, 7)}/${row.han.slice(0, 4)}`
            : row.hanRaw || undefined,
          vbGiaoFile: sharedVbFile,
          trangThai: 'Đang thực hiện',
          tienDo: 0,
          ketQua: '',
          ghiChu: row.sourceQuote
            ? `Căn cứ nguyên văn: ${row.sourceQuote}`
            : ghiChu.trim() || undefined,
          lichSu: [
            {
              luc: nowISO,
              tt: 'Đang thực hiện',
              td: 0,
              nd: `Tạo nhiệm vụ ${cleanCode} (phân rả từ văn bản cho ${
                row.donVi.trim() || 'chưa rõ đơn vị'
              })${leadershipSummary ? ` · phụ trách: ${leadershipSummary}` : ''}${
                row.trongSo > 1 ? ` · trọng số ×${row.trongSo}` : ''
              }${sharedVbFile ? ` · đính kèm VB giao: ${sharedVbFile.name}` : ''}`,
            },
          ],
          taoLuc: nowISO,
          capNhat: nowISO,
        };
      });

      if (onSaveMany) {
        onSaveMany(createdTasks);
      } else {
        for (const t of createdTasks) {
          onSave(t);
        }
      }
      resetFormAndClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu danh sách nhiệm vụ đã phân rả.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;

    if (isBatchMode) {
      await handleSaveDecomposedBatch();
      return;
    }

    const cleanMa = ma.trim().toUpperCase();
    const cleanNoiDung = noiDung.trim();
    if (!cleanMa) {
      setError(`Vui lòng nhập mã nhiệm vụ (ví dụ: ${suggestedMa}).`);
      return;
    }
    if (tasks.some((t) => String(t.ma || '').trim().toUpperCase() === cleanMa)) {
      setError(
        `Mã nhiệm vụ "${cleanMa}" đã tồn tại. Vui lòng nhập mã khác hoặc chọn mã tự động (${suggestedMa}).`
      );
      return;
    }
    if (!cleanNoiDung) {
      setError('Vui lòng nhập nội dung nhiệm vụ.');
      return;
    }

    if (selectedFile && selectedFile.size > MAX_TASK_FILE_BYTES) {
      setError(
        `Tệp "${selectedFile.name}" (${formatFileSize(selectedFile.size)}) vượt quá giới hạn 700 KB để lưu đính kèm trực tiếp lên Firebase. Bạn có thể bấm "Đọc nguyên văn & phân rả nhiệm vụ" để tách nhiệm vụ trước, hoặc nén nhẹ tệp dưới 700 KB.`
      );
      return;
    }

    setSaving(true);
    setError('');
    try {
      const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const vbGiaoFile = selectedFile
        ? await uploadTaskAssignmentFile(writer || adminUid, selectedFile, taskId)
        : undefined;

      const nowISO = new Date().toISOString();
      const leadershipSummary = formatLeadershipSummary(lanhDaoPhuTrach);
      const newTask: Task = {
        id: taskId,
        ma: cleanMa,
        nguon: nguon.trim(),
        vanBan: vanBan.trim(),
        linhVuc: linhVuc.trim(),
        noiDung: cleanNoiDung,
        donVi: donVi.trim(),
        dauMoi: dauMoi.trim() || undefined,
        phoiHop: phoiHop.trim() || undefined,
        lanhDaoPhuTrach: lanhDaoPhuTrach.length > 0 ? lanhDaoPhuTrach : undefined,
        trongSo,
        han: han || undefined,
        hanGoc: han ? `${han.slice(8, 10)}/${han.slice(5, 7)}/${han.slice(0, 4)}` : undefined,
        vbGiaoFile,
        trangThai: 'Đang thực hiện',
        tienDo: 0,
        ketQua: '',
        ghiChu: ghiChu.trim() || undefined,
        lichSu: [
          {
            luc: nowISO,
            tt: 'Đang thực hiện',
            td: 0,
            nd: `Tạo mới nhiệm vụ ${cleanMa} (${donVi.trim() || 'chưa rõ đơn vị'})${
              leadershipSummary ? ` · phụ trách: ${leadershipSummary}` : ''
            }${trongSo > 1 ? ` · trọng số ×${trongSo}` : ''}${
              vbGiaoFile ? ` · đính kèm VB giao: ${vbGiaoFile.name}` : ''
            }`,
          },
        ],
        taoLuc: nowISO,
        capNhat: nowISO,
      };

      onSave(newTask);
      resetFormAndClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không tải lên được tệp văn bản giao nhiệm vụ.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return <dialog ref={dialogRef} id="dlg-them" aria-labelledby="dlg-them-tieude" />;
  }

  return (
    <dialog
      ref={dialogRef}
      id="dlg-them"
      className={isBatchMode || showVerbatim ? 'dlg-wide' : undefined}
      aria-labelledby="dlg-them-tieude"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving && !decomposingDoc) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !saving && !decomposingDoc) onClose();
      }}
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="dlg-dau">
          <h2 id="dlg-them-tieude">
            {openForDecompose && !isBatchMode
              ? 'Tách & thêm nhiệm vụ từ văn bản'
              : isBatchMode
                ? `Phân rả nhiệm vụ theo từng cơ quan (${selectedDecomposedCount}/${decomposedRows.length})`
                : 'Thêm nhiệm vụ mới'}
          </h2>
          <button
            type="button"
            className="btn nho"
            disabled={saving || decomposingDoc}
            onClick={onClose}
          >
            Đóng
          </button>
        </div>

        <div className="dlg-than">
          {error && (
            <div className="o day">
              <div className="canhbao" role="alert" style={{ marginBottom: 0 }}>
                <span className="bieu" aria-hidden="true">
                  !
                </span>
                <p>{error}</p>
              </div>
            </div>
          )}

          {/* Upload & verbatim reading + multi-task decomposition section */}
          <div className="o day">
            <span>
              Tệp văn bản giao nhiệm vụ (tự đọc nguyên văn, số ký hiệu &amp; phân rả nhiệm vụ theo cơ quan)
            </span>
            <div className={`vb-upload-box${openForDecompose ? ' is-highlight' : ''}`}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.doc,.xlsx,.png,.jpg,.jpeg,.webp,.txt"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
              <div className="vb-upload-info">
                {selectedFile ? (
                  <>
                    <b>{selectedFile.name}</b>
                    <span className="chuthich">({formatFileSize(selectedFile.size)})</span>
                    {!canAttachSelectedFile && (
                      <span className="chuthich" style={{ color: 'var(--st-warn)' }}>
                        · Tệp &gt; 700 KB: vẫn đọc nguyên văn &amp; phân rả nhiệm vụ bình thường (không lưu tệp gốc đính kèm)
                      </span>
                    )}
                  </>
                ) : (
                  <span className="chuthich">
                    Hỗ trợ PDF (kể cả bản scan), Word (.docx), Excel (.xlsx), ảnh chụp (PNG/JPG) hoặc TXT — tối đa 15 MB để đọc &amp; phân rả; tối đa 700 KB nếu lưu đính kèm trực tiếp
                  </span>
                )}
              </div>
              <div className="vb-upload-actions">
                {selectedFile ? (
                  <button
                    type="button"
                    className="btn nho chinh"
                    disabled={saving || decomposingDoc}
                    onClick={() => void handleDecomposeDocument()}
                  >
                    {decomposingDoc
                      ? 'Đang đọc nguyên văn & phân rả…'
                      : 'Đọc nguyên văn & phân rả nhiệm vụ'}
                  </button>
                ) : null}
                {selectedFile && onPreviewFile ? (
                  <button
                    type="button"
                    className="btn nho"
                    disabled={saving || decomposingDoc}
                    onClick={() =>
                      onPreviewFile(selectedFile, {
                        ma: ma.trim().toUpperCase(),
                        vanBan: vanBan.trim(),
                      })
                    }
                  >
                    Đọc văn bản
                  </button>
                ) : null}
                {verbatimText ? (
                  <button
                    type="button"
                    className="btn nho"
                    onClick={() => setShowVerbatim((v) => !v)}
                  >
                    {showVerbatim ? 'Ẩn nguyên văn' : 'Xem nguyên văn'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn nho"
                  disabled={saving || decomposingDoc}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {selectedFile ? 'Đổi tệp khác' : 'Chọn tệp văn bản…'}
                </button>
                {selectedFile ? (
                  <button
                    type="button"
                    className="btn nho"
                    disabled={saving || decomposingDoc}
                    onClick={() => {
                      setSelectedFile(null);
                      if (vanBan.trim() === lastAutoVanBanRef.current) {
                        setVanBan('');
                      }
                      lastAutoVanBanRef.current = '';
                      resetDetectedDocState();
                    }}
                  >
                    Bỏ tệp
                  </button>
                ) : null}
              </div>
            </div>
            {(readingDoc || decomposingDoc || docReadNote) && (
              <div className="vb-read-status" role="status">
                <span>
                  {decomposingDoc
                    ? 'Đang đọc toàn bộ nguyên văn văn bản và tách nhiệm vụ cho từng cơ quan…'
                    : docReadNote || 'Đang đọc văn bản…'}
                </span>
              </div>
            )}
          </div>

          {showVerbatim && verbatimText && (
            <div className="o day">
              <div className="vb-verbatim-card">
                <div className="vb-verbatim-head">
                  <div>
                    <b>Nguyên văn văn bản đã đọc</b>
                    <span className="chuthich" style={{ marginLeft: '8px' }}>
                      ({verbatimText.length.toLocaleString('vi-VN')} ký tự)
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() => void handleCopyVerbatim()}
                    >
                      {copiedVerbatim ? 'Đã sao chép' : 'Sao chép nguyên văn'}
                    </button>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() => setShowVerbatim(false)}
                    >
                      Thu gọn
                    </button>
                  </div>
                </div>
                <pre className="vb-verbatim-pre">{verbatimText}</pre>
              </div>
            </div>
          )}

          {/* Common document source & symbol (shared in both single & batch modes) */}
          <label className={isBatchMode ? 'o nua' : 'o'}>
            <span>Nguồn giao</span>
            <select
              value={nguon}
              onChange={(e) => {
                const nextNguon = e.target.value;
                setNguon(nextNguon);
                applyNguonToBatchRows(nextNguon);
              }}
            >
              {nguonChoices.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>

          <label className={isBatchMode ? 'o nua' : 'o'}>
            <span>Văn bản giao</span>
            <input
              type="text"
              value={vanBan}
              onChange={(e) => setVanBan(e.target.value)}
              placeholder="Ví dụ: 12-CV/ĐU ngày 01/12/2026"
            />
            {detectedSymbolValue && vanBan.trim() !== detectedSymbolValue && (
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

          {isBatchMode ? (
            <div className="o day">
              <div className="vb-decompose-panel">
                <div className="vb-decompose-head">
                  <div>
                    <b>Nhiệm vụ phân rả cho từng cơ quan</b>
                    <span className="chuthich" style={{ marginLeft: '8px' }}>
                      Đã chọn {selectedDecomposedCount}/{decomposedRows.length} nhiệm vụ để lưu
                    </span>
                  </div>
                  <div className="vb-upload-actions">
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() =>
                        setDecomposedRows((prev) => prev.map((r) => ({ ...r, selected: true })))
                      }
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() =>
                        setDecomposedRows((prev) => prev.map((r) => ({ ...r, selected: false })))
                      }
                    >
                      Bỏ chọn
                    </button>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={handleAddEmptyDecomposedRow}
                    >
                      + Thêm dòng
                    </button>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() => setDecomposedRows([])}
                    >
                      Nhập 1 nhiệm vụ lẻ
                    </button>
                  </div>
                </div>

                <div className="vb-decompose-list">
                  {decomposedRows.map((row, idx) => {
                    const cleanRowMa = row.ma.trim().toUpperCase();
                    const duplicateInExisting =
                      Boolean(cleanRowMa) &&
                      tasks.some((t) => String(t.ma || '').trim().toUpperCase() === cleanRowMa);
                    const duplicateInBatch =
                      Boolean(cleanRowMa) &&
                      decomposedRows.some(
                        (other) =>
                          other.rowId !== row.rowId &&
                          other.selected &&
                          other.ma.trim().toUpperCase() === cleanRowMa
                      );
                    const customUnitOutsideList =
                      row.donVi.trim() && !allKnownUnits.includes(row.donVi.trim());

                    return (
                      <div
                        key={row.rowId}
                        className={`vb-decompose-item${row.selected ? '' : ' is-muted'}`}
                      >
                        <div className="vb-decompose-item-top">
                          <label className="vb-decompose-check">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  selected: e.target.checked,
                                }))
                              }
                            />
                            <b>Nhiệm vụ #{idx + 1}</b>
                          </label>
                          <button
                            type="button"
                            className="btn nho"
                            style={{ color: 'var(--st-crit)' }}
                            onClick={() =>
                              setDecomposedRows((prev) =>
                                prev.filter((item) => item.rowId !== row.rowId)
                              )
                            }
                          >
                            Xóa dòng
                          </button>
                        </div>

                        <div className="vb-decompose-grid">
                          <label className="o">
                            <span>Mã nhiệm vụ *</span>
                            <input
                              type="text"
                              value={row.ma}
                              onChange={(e) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  isManualMa: true,
                                  ma: e.target.value,
                                }))
                              }
                            />
                            {(duplicateInExisting || duplicateInBatch) && (
                              <span className="chuthich" style={{ color: 'var(--st-crit)' }}>
                                Mã {cleanRowMa} bị trùng
                              </span>
                            )}
                          </label>

                          <label className="o">
                            <span>Đơn vị chủ trì *</span>
                            <select
                              value={row.donVi}
                              onChange={(e) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  donVi: e.target.value,
                                }))
                              }
                            >
                              <option value="">-- Chọn đơn vị --</option>
                              {customUnitOutsideList && (
                                <option value={row.donVi.trim()}>{row.donVi.trim()}</option>
                              )}
                              <optgroup label="Giao chung theo khối">
                                {COLLECTIVE_UNIT_OPTIONS.map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="Cơ quan, đơn vị cấp xã">
                                {unitNames.map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </optgroup>
                              {partyUnitNames.length > 0 && (
                                <optgroup label="Tổ chức cơ sở Đảng">
                                  {partyUnitNames
                                    .filter((p) => !unitNames.includes(p))
                                    .map((p) => (
                                      <option key={p} value={p}>
                                        {p}
                                      </option>
                                    ))}
                                </optgroup>
                              )}
                            </select>
                          </label>

                          <label className="o">
                            <span>Hạn hoàn thành</span>
                            <input
                              type="date"
                              value={row.han}
                              min="2024-01-01"
                              onChange={(e) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  han: e.target.value,
                                }))
                              }
                            />
                            {!row.han && row.hanRaw ? (
                              <span className="chuthich">Trong văn bản: {row.hanRaw}</span>
                            ) : null}
                          </label>

                          <label className="o">
                            <span>Lĩnh vực</span>
                            <select
                              value={row.linhVuc}
                              onChange={(e) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  linhVuc: e.target.value,
                                }))
                              }
                            >
                              <option value="">-- Chọn lĩnh vực --</option>
                              {LINH_VUC.map((lv) => (
                                <option key={lv} value={lv}>
                                  {lv}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="o">
                            <span>Cơ quan đầu mối</span>
                            <select
                              value={row.dauMoi}
                              onChange={(e) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  dauMoi: e.target.value,
                                }))
                              }
                            >
                              <option value="">-- Chọn cơ quan đầu mối --</option>
                              {CO_QUAN_DAU_MOI.map((cq) => (
                                <option key={cq} value={cq}>
                                  {cq}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="o">
                            <span>Đơn vị phối hợp</span>
                            <input
                              type="text"
                              value={row.phoiHop}
                              onChange={(e) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  phoiHop: e.target.value,
                                }))
                              }
                              placeholder="Ví dụ: Văn phòng Đảng ủy; Phòng Kinh tế"
                            />
                          </label>

                          <label className="o day">
                            <span>Nội dung nhiệm vụ giao cho cơ quan này *</span>
                            <textarea
                              rows={2}
                              value={row.noiDung}
                              onChange={(e) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  noiDung: e.target.value,
                                }))
                              }
                            />
                          </label>

                          <div className="o day">
                            <LeadershipAssignmentField
                              assignments={row.lanhDaoPhuTrach}
                              trongSo={row.trongSo}
                              linhVuc={row.linhVuc}
                              donVi={row.donVi}
                              nguon={nguon}
                              editable={true}
                              isAutoSuggested={!row.manualLeadership}
                              onChangeAssignments={(next) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  manualLeadership: true,
                                  lanhDaoPhuTrach: next,
                                }))
                              }
                              onChangeTrongSo={(w) =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  trongSo: w,
                                }))
                              }
                              onApplyAutoSuggestion={() =>
                                updateDecomposedRow(row.rowId, (r) => ({
                                  ...r,
                                  manualLeadership: false,
                                  lanhDaoPhuTrach: suggestLeadershipForTask({
                                    linhVuc: r.linhVuc,
                                    donVi: r.donVi,
                                    nguon,
                                  }).assignments,
                                }))
                              }
                            />
                          </div>

                          {row.sourceQuote ? (
                            <div className="o day vb-decompose-quote">
                              <b>Căn cứ nguyên văn:</b> “{row.sourceQuote}”
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <>
              <label className="o">
                <span>Mã nhiệm vụ *</span>
                <input
                  type="text"
                  value={ma}
                  onChange={(e) => {
                    setIsManualMa(true);
                    setMa(e.target.value);
                  }}
                  placeholder={`Ví dụ: ${suggestedMa}`}
                  required
                />
                {isDuplicateMa ? (
                  <div className="vb-read-status">
                    <span>Mã {normalizedMa} đã tồn tại.</span>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() => {
                        setIsManualMa(false);
                        setMa(suggestedMa);
                      }}
                    >
                      Dùng mã tự động ({suggestedMa})
                    </button>
                  </div>
                ) : isManualMa && normalizedMa !== suggestedMa ? (
                  <div className="vb-read-status">
                    <span>Mã tự động tiếp theo: {suggestedMa}</span>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() => {
                        setIsManualMa(false);
                        setMa(suggestedMa);
                      }}
                    >
                      Dùng mã tự động
                    </button>
                  </div>
                ) : (
                  <span className="chuthich">Tự động nhảy mã theo nguồn giao ({suggestedMa})</span>
                )}
              </label>

              <label className="o">
                <span>Đơn vị chủ trì *</span>
                <select value={donVi} onChange={(e) => setDonVi(e.target.value)}>
                  <option value="">-- Chọn đơn vị --</option>
                  <optgroup label="Giao chung theo khối">
                    {COLLECTIVE_UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </optgroup>
                  {partyUnitNames.length > 0 ? (
                    <>
                      <optgroup label="Cơ quan, đơn vị cấp xã">
                        {unitNames.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Tổ chức cơ sở Đảng">
                        {partyUnitNames
                          .filter((p) => !unitNames.includes(p))
                          .map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                      </optgroup>
                    </>
                  ) : (
                    <optgroup label="Cơ quan, đơn vị cấp xã">
                      {unitNames.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>

              <label className="o">
                <span>Hạn hoàn thành</span>
                <input
                  type="date"
                  value={han}
                  min="2024-01-01"
                  onChange={(e) => setHan(e.target.value)}
                />
              </label>

              <label className="o">
                <span>Lĩnh vực</span>
                <select value={linhVuc} onChange={(e) => setLinhVuc(e.target.value)}>
                  <option value="">-- Chọn lĩnh vực --</option>
                  {LINH_VUC.map((lv) => (
                    <option key={lv} value={lv}>
                      {lv}
                    </option>
                  ))}
                </select>
              </label>

              <label className="o">
                <span>Tên cơ quan đầu mối</span>
                <select value={dauMoi} onChange={(e) => setDauMoi(e.target.value)}>
                  <option value="">-- Chọn cơ quan đầu mối --</option>
                  {CO_QUAN_DAU_MOI.map((cq) => (
                    <option key={cq} value={cq}>
                      {cq}
                    </option>
                  ))}
                </select>
              </label>

              <label className="o">
                <span>Đơn vị phối hợp</span>
                <input
                  type="text"
                  value={phoiHop}
                  onChange={(e) => setPhoiHop(e.target.value)}
                  placeholder="Ví dụ: Văn phòng Đảng ủy; Ủy ban nhân dân xã"
                />
              </label>

              <label className="o day">
                <span>Nội dung nhiệm vụ *</span>
                <textarea
                  rows={3}
                  value={noiDung}
                  onChange={(e) => setNoiDung(e.target.value)}
                  placeholder="Nhập nội dung nhiệm vụ được giao..."
                  required={!isBatchMode}
                />
                {detectedSubject && !noiDung.trim() && (
                  <div className="vb-read-status">
                    <span>
                      Trích yếu đọc được: <b>{detectedSubject}</b>
                    </span>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() => setNoiDung(detectedSubject)}
                    >
                      Điền vào nội dung
                    </button>
                  </div>
                )}
              </label>

              <LeadershipAssignmentField
                assignments={lanhDaoPhuTrach}
                trongSo={trongSo}
                linhVuc={linhVuc}
                donVi={donVi}
                nguon={nguon}
                editable={true}
                isAutoSuggested={!manualLeadershipTouched}
                onChangeAssignments={(next) => {
                  setManualLeadershipTouched(true);
                  setLanhDaoPhuTrach(next);
                }}
                onChangeTrongSo={setTrongSo}
                onApplyAutoSuggestion={() => {
                  setManualLeadershipTouched(false);
                  setLanhDaoPhuTrach(
                    suggestLeadershipForTask({ linhVuc, donVi, nguon }).assignments
                  );
                }}
              />

              <label className="o day">
                <span>Ghi chú</span>
                <input
                  type="text"
                  value={ghiChu}
                  onChange={(e) => setGhiChu(e.target.value)}
                  placeholder="Ghi chú thêm (nếu có)"
                />
              </label>
            </>
          )}
        </div>

        <div className="dlg-chan">
          <span className="chuthich">
            {isBatchMode ? (
              <>
                Hệ thống sẽ tạo <b>{selectedDecomposedCount}</b> nhiệm vụ độc lập theo từng cơ quan để theo dõi và đồng bộ minh chứng Drive.
              </>
            ) : (
              <>
                Khi đồng bộ Google Drive, tệp minh chứng có chứa mã <b>{ma.trim().toUpperCase() || '...'}</b>{' '}
                sẽ tự động cập nhật nhiệm vụ này.
              </>
            )}
          </span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn nho"
              disabled={saving || decomposingDoc}
              onClick={onClose}
            >
              Hủy
            </button>
            <button
              type="submit"
              className="btn chinh"
              disabled={saving || decomposingDoc || (isBatchMode && selectedDecomposedCount === 0)}
            >
              {saving
                ? 'Đang lưu…'
                : isBatchMode
                  ? `Lưu ${selectedDecomposedCount} nhiệm vụ đã chọn`
                  : 'Lưu nhiệm vụ'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
