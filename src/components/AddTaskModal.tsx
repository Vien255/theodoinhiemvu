import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type {
  LeadershipAssignment,
  Task,
  TaskHistoryItem,
  TaskWeight,
} from '../types/mission';
import {
  formatFileSize,
  uploadTaskAssignmentFile,
  type TaskWriterContext,
} from '../services/firestoreSync';
import {
  analyzeAssignmentDocWithAI,
  buildEvidenceResultText,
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
  khoaVB,
  LINH_VUC,
  NGUON,
  suggestLeadershipForTask,
} from '../utils/missionHelpers';
import { CoordinatingUnitsField, formatUnitList, parseUnitList } from './CoordinatingUnitsField';
import { LeadershipAssignmentField } from './LeadershipAssignmentField';

interface DecomposedDraftItem {
  id: string;
  selected: boolean;
  donVi: string;
  phoiHop: string;
  dauMoi: string;
  linhVuc: string;
  han: string;
  noiDung: string;
  trongSo: TaskWeight;
  sourceQuote: string;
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
  onUpdateTask?: (updated: Task) => void;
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
  onUpdateTask: _onUpdateTask,
  onSaveMany,
  onPreviewFile,
}: AddTaskModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const parseRunIdRef = useRef(0);
  const lastAutoVanBanRef = useRef('');
  const lastAutoHanRef = useRef('');
  const lastAutoKetQuaRef = useRef('');
  const manualDonViTouchedRef = useRef(false);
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
  const [ketQua, setKetQua] = useState('');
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
  const [decomposedItems, setDecomposedItems] = useState<DecomposedDraftItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState('');

  const allKnownUnits = useMemo(
    () => [...new Set([...COLLECTIVE_UNIT_OPTIONS, ...unitNames, ...partyUnitNames])],
    [unitNames, partyUnitNames]
  );
  const nguonChoices = useMemo(
    () => [...new Set(['Ban Thường vụ Đảng ủy', ...NGUON])],
    []
  );

  const vanBanKey = useMemo(() => khoaVB(vanBan), [vanBan]);
  const existingTasksForVanBan = useMemo(() => {
    if (!vanBanKey) return [];
    return tasks.filter((t) => khoaVB(t.vanBan) === vanBanKey);
  }, [tasks, vanBanKey]);

  const existingDocMa = useMemo(() => {
    const first = existingTasksForVanBan.find((t) => String(t.ma || '').trim());
    return first ? String(first.ma).trim().toUpperCase() : '';
  }, [existingTasksForVanBan]);

  const isMultiDecomposeMode = decomposedItems.length > 0;
  const selectedDecomposedItems = useMemo(
    () => decomposedItems.filter((item) => item.selected),
    [decomposedItems]
  );

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      setError('');
      if (!donVi && !manualDonViTouchedRef.current && unitNames.length > 0) {
        setDonVi(unitNames[0]);
      }
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open, donVi, unitNames]);

  // Enforce 1 document -> 1 shared task code across all units
  useEffect(() => {
    if (!open) return;
    if (existingDocMa) {
      setMa(existingDocMa);
      setIsManualMa(false);
      return;
    }
    if (!isManualMa) {
      setMa(suggestedMa);
    }
  }, [open, existingDocMa, isManualMa, suggestedMa]);

  useEffect(() => {
    if (!manualLeadershipTouched) {
      setLanhDaoPhuTrach(suggestLeadershipForTask({ linhVuc, donVi, nguon }).assignments);
    }
  }, [linhVuc, donVi, nguon, manualLeadershipTouched]);

  const effectiveDocMa = (existingDocMa || ma).trim().toUpperCase();
  const conflictingDocTask = useMemo(() => {
    if (!effectiveDocMa || existingDocMa) return null;
    return (
      tasks.find((t) => {
        const tMa = String(t.ma || '').trim().toUpperCase();
        if (tMa !== effectiveDocMa) return false;
        const tVbKey = khoaVB(t.vanBan);
        if (vanBanKey && tVbKey && tVbKey === vanBanKey) return false;
        return true;
      }) || null
    );
  }, [effectiveDocMa, existingDocMa, tasks, vanBanKey]);
  const isDuplicateMa = Boolean(conflictingDocTask);

  const implementingUnitsCount = useMemo(() => parseUnitList(donVi).length, [donVi]);

  const handleDonViChange = (nextDonVi: string) => {
    manualDonViTouchedRef.current = true;
    setDonVi(nextDonVi);
    const nextLeadKeys = new Set(parseUnitList(nextDonVi).map((u) => u.toLowerCase()));
    setPhoiHop((prev) => {
      const filtered = parseUnitList(prev).filter((u) => !nextLeadKeys.has(u.toLowerCase()));
      return formatUnitList(filtered);
    });
  };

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
    setDecomposedItems([]);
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

  const applyDetectedKetQua = (snippet: string, mode: 'auto' | 'replace' = 'auto') => {
    const clean = snippet.trim();
    if (!clean) return;
    setKetQua((prev) => {
      const current = prev.trim();
      if (mode === 'replace' || !current || current === lastAutoKetQuaRef.current) {
        lastAutoKetQuaRef.current = clean;
        return clean;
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

    const runId = ++parseRunIdRef.current;
    selectedFileBytesRef.current = null;
    setSelectedFile(file);

    if (file.size > MAX_DECOMPOSE_FILE_BYTES) {
      setReadingDoc(false);
      setVerbatimText('');
      setShowVerbatim(false);
      setDetectedSymbolValue('');
      setDetectedSubject('');
      setDocReadNote(
        `Đã chọn tệp lớn "${file.name}" (${formatFileSize(file.size)}) — hệ thống sẽ tự động chia gói lưu trọn vẹn lên Firebase khi lưu nhiệm vụ.`
      );
      return;
    }
    setReadingDoc(true);
    setVerbatimText('');
    setShowVerbatim(false);
    setDocReadNote('Đang đọc số, ký hiệu và trích xuất tóm tắt nội dung từ tệp…');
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
        }
        if (localInfo.keyResults || localInfo.summary || localInfo.docTitle) {
          applyDetectedKetQua(
            buildEvidenceResultText({
              fileName: file.name,
              docSymbol: localInfo.docSymbol,
              docDate: localInfo.docDate,
              docTitle: localInfo.docTitle,
              keyResults: localInfo.keyResults,
              summary: localInfo.summary,
              kind: 'task',
            }),
            'auto'
          );
        }

        if (localInfo.hasTextLayer && (localInfo.formattedVanBan || localInfo.keyResults || localInfo.docTitle)) {
          const existingCount = localInfo.formattedVanBan
            ? tasks.filter((t) => khoaVB(t.vanBan) === khoaVB(localInfo.formattedVanBan)).length
            : 0;
          setDocReadNote(
            existingCount > 0
              ? `Văn bản (${localInfo.formattedVanBan}) đã có ${existingCount} nhiệm vụ trước đó. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để tách nhiệm vụ cho từng đơn vị khác.`
              : localInfo.formattedVanBan
                ? `Đã đọc tệp (${localInfo.formattedVanBan}) và trích xuất tóm tắt vào ô Kết quả. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để phân rả nhiệm vụ cụ thể cho từng đơn vị.`
                : 'Đã đọc nội dung chữ từ tệp và trích xuất tóm tắt vào ô Kết quả. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để phân rả nhiệm vụ cụ thể cho từng đơn vị.'
          );
          setReadingDoc(false);
          return;
        }

        setDocReadNote('Đang đọc sâu và trích xuất tóm tắt kết quả từ tệp…');
        const aiResult = await analyzeAssignmentDocWithAI({
          fileName: file.name,
          mimeType: file.type,
          bytes,
          knownCodes: ma.trim() ? [ma.trim().toUpperCase()] : [],
          preExtractedText: localInfo.extractedText,
          includeContent: !localInfo.hasTextLayer,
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
          }
          if (aiResult.keyResults || aiResult.summary || aiResult.docTitle) {
            applyDetectedKetQua(
              buildEvidenceResultText({
                fileName: file.name,
                docSymbol: aiResult.docSymbol || localInfo.docSymbol,
                docDate: aiResult.docDate || localInfo.docDate,
                docTitle: aiResult.docTitle || localInfo.docTitle,
                keyResults: aiResult.keyResults || localInfo.keyResults,
                summary: aiResult.summary || localInfo.summary,
                kind: 'task',
              }),
              'auto'
            );
          }
          const resolvedVanBan = aiFormatted || localInfo.formattedVanBan;
          const existingCount = resolvedVanBan
            ? tasks.filter((t) => khoaVB(t.vanBan) === khoaVB(resolvedVanBan)).length
            : 0;
          setDocReadNote(
            existingCount > 0
              ? `Văn bản (${resolvedVanBan}) đã có ${existingCount} nhiệm vụ trước đó. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để tách nhiệm vụ cho từng đơn vị.`
              : resolvedVanBan
                ? `Đã đọc tệp (${resolvedVanBan}) và trích xuất tóm tắt vào ô Kết quả. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để phân rả nhiệm vụ cụ thể cho từng đơn vị.`
                : 'Đã tự động đọc tệp và trích xuất tóm tắt kết quả vào ô Kết quả.'
          );
          setReadingDoc(false);
          return;
        }

        if (localInfo.formattedVanBan) {
          const existingCount = tasks.filter(
            (t) => khoaVB(t.vanBan) === khoaVB(localInfo.formattedVanBan)
          ).length;
          setDocReadNote(
            existingCount > 0
              ? `Văn bản (${localInfo.formattedVanBan}) đã có ${existingCount} nhiệm vụ trước đó. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để tách nhiệm vụ cho từng đơn vị.`
              : `Đã đọc số, ký hiệu văn bản: ${localInfo.formattedVanBan}. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để phân tích và phân rả nhiệm vụ theo từng đơn vị.`
          );
          setReadingDoc(false);
          return;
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
            ? 'Đã đọc nội dung chữ từ tệp và trích tóm tắt. Bấm "Đọc nguyên văn & phân rả nhiệm vụ" để tách nhiệm vụ cụ thể cho từng đơn vị.'
            : 'Tệp dạng scan/ảnh chưa có lớp chữ — bấm "Đọc nguyên văn & phân rả nhiệm vụ" để OCR toàn văn và phân rả nhiệm vụ cho từng đơn vị.'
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
        preExtractedText: verbatimText || undefined,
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
      const nextNguon =
        result.nguonSuggested && nguonChoices.includes(result.nguonSuggested)
          ? result.nguonSuggested
          : nguon;
      if (result.nguonSuggested && nguonChoices.includes(result.nguonSuggested)) {
        setNguon(result.nguonSuggested);
      }

      const resolvedVanBanText = result.formattedVanBan || vanBan;
      const resolvedVanBanKey = khoaVB(resolvedVanBanText);
      const existingForDoc = resolvedVanBanKey
        ? tasks.filter((t) => khoaVB(t.vanBan) === resolvedVanBanKey)
        : [];
      const docMaForResult =
        existingForDoc.find((t) => String(t.ma || '').trim())?.ma.trim().toUpperCase() ||
        (!isManualMa ? generateNextTaskCode(nextNguon, tasks) : ma.trim().toUpperCase()) ||
        generateNextTaskCode(nextNguon, tasks);
      if (existingForDoc.length > 0) {
        setMa(docMaForResult);
        setIsManualMa(false);
      }

      if (result.tasks.length === 0) {
        setDecomposedItems([]);
        setDocReadNote(
          'Đã đọc nguyên văn văn bản nhưng chưa phát hiện bảng phân công cụ thể. Bạn có thể tự nhập nội dung và chọn đơn vị thực hiện.'
        );
        return;
      }

      if (result.tasks.length > 1) {
        const drafts: DecomposedDraftItem[] = result.tasks.map((cand, idx) => ({
          id: `dec-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          selected: true,
          donVi: cand.donVi || unitNames[0] || '',
          phoiHop: cand.phoiHop || '',
          dauMoi: cand.dauMoi || '',
          linhVuc: cand.linhVuc || '',
          han: cand.han || '',
          noiDung: cand.noiDung || result.docTitle || '',
          trongSo: 1,
          sourceQuote: cand.sourceQuote || '',
        }));
        setDecomposedItems(drafts);

        const uniqueUnits = [...new Set(drafts.map((d) => d.donVi).filter(Boolean))];
        setDocReadNote(
          `${
            result.usedLocalFallback
              ? `Đã đọc nguyên văn trực tiếp từ tệp (${result.fullText.length.toLocaleString('vi-VN')} ký tự)`
              : `Đã đọc và phân tích nguyên văn (${result.fullText.length.toLocaleString('vi-VN')} ký tự)`
          }, phân rả thành ${drafts.length} nhiệm vụ cụ thể cho ${uniqueUnits.length || drafts.length} đơn vị, dùng chung 1 mã nhiệm vụ (${docMaForResult}).`
        );
        return;
      }

      // Single task candidate: populate standard form directly
      const single = result.tasks[0];
      setDecomposedItems([]);
      if (single.donVi) {
        manualDonViTouchedRef.current = true;
        setDonVi(single.donVi);
      }
      if (single.phoiHop) {
        const leadKeys = new Set(parseUnitList(single.donVi).map((u) => u.toLowerCase()));
        setPhoiHop(
          formatUnitList(parseUnitList(single.phoiHop).filter((u) => !leadKeys.has(u.toLowerCase())))
        );
      }
      if (single.noiDung && !noiDung.trim()) {
        setNoiDung(single.noiDung);
      }
      if (single.linhVuc && !linhVuc) {
        setLinhVuc(single.linhVuc);
      }
      if (single.dauMoi && !dauMoi) {
        setDauMoi(single.dauMoi);
      }
      if (single.han) {
        applyDetectedDeadline(single.han);
      }
      if (single.sourceQuote && !ghiChu.trim()) {
        setGhiChu(`Căn cứ nguyên văn: ${single.sourceQuote}`);
      }

      setDocReadNote(
        `${
          result.usedLocalFallback
            ? `Đã đọc nguyên văn trực tiếp từ tệp (${result.fullText.length.toLocaleString('vi-VN')} ký tự)`
            : `Đã đọc nguyên văn (${result.fullText.length.toLocaleString('vi-VN')} ký tự)`
        } và điền thông tin nhiệm vụ theo mã chung ${docMaForResult}.`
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

  const handleSwitchToMultiDecompose = () => {
    const baseUnits = parseUnitList(donVi);
    const seedUnits = baseUnits.length > 0 ? baseUnits : [unitNames[0] || ''];
    const drafts: DecomposedDraftItem[] = seedUnits.map((unit, idx) => ({
      id: `dec-${Date.now()}-${idx}`,
      selected: true,
      donVi: unit,
      phoiHop: phoiHop,
      dauMoi,
      linhVuc,
      han,
      noiDung: noiDung.trim() || detectedSubject || '',
      trongSo,
      sourceQuote: '',
    }));
    setDecomposedItems(drafts);
  };

  const handleAddDecomposedRow = () => {
    setDecomposedItems((prev) => [
      ...prev,
      {
        id: `dec-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        selected: true,
        donVi: unitNames[0] || '',
        phoiHop: '',
        dauMoi: '',
        linhVuc: linhVuc || '',
        han: han || '',
        noiDung: detectedSubject || '',
        trongSo: 1,
        sourceQuote: '',
      },
    ]);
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
    manualDonViTouchedRef.current = false;
    setIsManualMa(false);
    setMa('');
    setNoiDung('');
    setVanBan('');
    setDonVi(unitNames[0] || '');
    setDauMoi('');
    setPhoiHop('');
    setHan('');
    setKetQua('');
    setGhiChu('');
    setManualLeadershipTouched(false);
    setTrongSo(1);
    setLanhDaoPhuTrach(
      suggestLeadershipForTask({ linhVuc, donVi: unitNames[0] || '', nguon }).assignments
    );
    setSelectedFile(null);
    lastAutoVanBanRef.current = '';
    lastAutoHanRef.current = '';
    lastAutoKetQuaRef.current = '';
    resetDetectedDocState();
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const sharedDocMa = (existingDocMa || ma).trim().toUpperCase();
    if (!sharedDocMa) {
      setError(`Vui lòng nhập mã nhiệm vụ chung của văn bản (ví dụ: ${suggestedMa}).`);
      return;
    }
    if (conflictingDocTask) {
      setError(
        `Mã nhiệm vụ "${sharedDocMa}" đang thuộc về văn bản khác (${conflictingDocTask.vanBan || 'khác văn bản'}). Mỗi văn bản chỉ dùng 1 mã riêng — vui lòng dùng mã tự động (${suggestedMa}).`
      );
      return;
    }

    if (isMultiDecomposeMode) {
      if (selectedDecomposedItems.length === 0) {
        setError('Vui lòng chọn ít nhất 1 nhiệm vụ đã phân rả để lưu.');
        return;
      }

      for (let i = 0; i < selectedDecomposedItems.length; i++) {
        const item = selectedDecomposedItems[i];
        if (!formatUnitList(parseUnitList(item.donVi))) {
          setError(`Vui lòng chọn đơn vị thực hiện cho nhiệm vụ phân rả #${i + 1}.`);
          return;
        }
        if (!item.noiDung.trim()) {
          setError(`Vui lòng nhập nội dung nhiệm vụ cụ thể cho ${item.donVi} (#${i + 1}).`);
          return;
        }
      }

      setSaving(true);
      setUploadProgress(selectedFile ? 0 : null);
      setError('');
      try {
        const firstTaskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const vbGiaoFile = selectedFile
          ? await uploadTaskAssignmentFile(
              writer || adminUid,
              selectedFile,
              firstTaskId,
              (pct) => setUploadProgress(pct)
            )
          : undefined;

        const nowISO = new Date().toISOString();
        const createdTasks: Task[] = selectedDecomposedItems.map((item, idx) => {
          const cleanItemDonVi = formatUnitList(parseUnitList(item.donVi));
          const leadKeySet = new Set(parseUnitList(cleanItemDonVi).map((u) => u.toLowerCase()));
          const cleanItemPhoiHop = formatUnitList(
            parseUnitList(item.phoiHop).filter((u) => !leadKeySet.has(u.toLowerCase()))
          );
          const cleanItemLinhVuc = item.linhVuc.trim() || linhVuc.trim();
          const itemLeaders = suggestLeadershipForTask({
            linhVuc: cleanItemLinhVuc,
            donVi: cleanItemDonVi,
            nguon,
          }).assignments;
          const leadershipSummary = formatLeadershipSummary(itemLeaders);
          const itemNote = [
            ghiChu.trim(),
            item.sourceQuote.trim() ? `Căn cứ nguyên văn: ${item.sourceQuote.trim()}` : '',
          ]
            .filter(Boolean)
            .join(' · ');

          return {
            id: idx === 0 ? firstTaskId : `task-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            ma: sharedDocMa,
            nguon: nguon.trim(),
            vanBan: vanBan.trim(),
            linhVuc: cleanItemLinhVuc,
            noiDung: item.noiDung.trim(),
            donVi: cleanItemDonVi,
            dauMoi: item.dauMoi.trim() || dauMoi.trim() || undefined,
            phoiHop: cleanItemPhoiHop || undefined,
            lanhDaoPhuTrach: itemLeaders.length > 0 ? itemLeaders : undefined,
            trongSo: item.trongSo,
            han: item.han || undefined,
            hanGoc: item.han
              ? `${item.han.slice(8, 10)}/${item.han.slice(5, 7)}/${item.han.slice(0, 4)}`
              : undefined,
            vbGiaoFile,
            trangThai: 'Đang thực hiện',
            tienDo: 0,
            ketQua: ketQua.trim(),
            ghiChu: itemNote || undefined,
            lichSu: [
              {
                luc: nowISO,
                tt: 'Đang thực hiện',
                td: 0,
                nd: `Phân rả nhiệm vụ ${sharedDocMa} cho ${cleanItemDonVi}${
                  vanBan.trim() ? ` (${vanBan.trim()})` : ''
                }${leadershipSummary ? ` · phụ trách: ${leadershipSummary}` : ''}${
                  vbGiaoFile ? ` · đính kèm VB giao: ${vbGiaoFile.name}` : ''
                }`,
              },
            ],
            taoLuc: nowISO,
            capNhat: nowISO,
          };
        });

        if (onSaveMany) {
          onSaveMany(createdTasks);
        } else {
          createdTasks.forEach((t) => onSave(t));
        }
        resetFormAndClose();
        return;
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Không tải lên được tệp văn bản giao nhiệm vụ.'
        );
      } finally {
        setSaving(false);
        setUploadProgress(null);
      }
      return;
    }

    const cleanMa = sharedDocMa;
    const cleanNoiDung = noiDung.trim();
    const cleanDonVi = formatUnitList(parseUnitList(donVi));
    const leadKeySet = new Set(parseUnitList(cleanDonVi).map((u) => u.toLowerCase()));
    const cleanPhoiHop = formatUnitList(
      parseUnitList(phoiHop).filter((u) => !leadKeySet.has(u.toLowerCase()))
    );

    if (!cleanDonVi) {
      setError('Vui lòng chọn hoặc nhập ít nhất 1 đơn vị thực hiện.');
      return;
    }
    if (!cleanNoiDung) {
      setError('Vui lòng nhập nội dung nhiệm vụ.');
      return;
    }

    setSaving(true);
    setUploadProgress(selectedFile ? 0 : null);
    setError('');
    try {
      const targetTaskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const vbGiaoFile = selectedFile
        ? await uploadTaskAssignmentFile(
            writer || adminUid,
            selectedFile,
            targetTaskId,
            (pct) => setUploadProgress(pct)
          )
        : undefined;

      const nowISO = new Date().toISOString();
      const leadershipSummary = formatLeadershipSummary(lanhDaoPhuTrach);

      const newTask: Task = {
        id: targetTaskId,
        ma: cleanMa,
        nguon: nguon.trim(),
        vanBan: vanBan.trim(),
        linhVuc: linhVuc.trim(),
        noiDung: cleanNoiDung,
        donVi: cleanDonVi,
        dauMoi: dauMoi.trim() || undefined,
        phoiHop: cleanPhoiHop || undefined,
        lanhDaoPhuTrach: lanhDaoPhuTrach.length > 0 ? lanhDaoPhuTrach : undefined,
        trongSo,
        han: han || undefined,
        hanGoc: han ? `${han.slice(8, 10)}/${han.slice(5, 7)}/${han.slice(0, 4)}` : undefined,
        vbGiaoFile,
        trangThai: 'Đang thực hiện',
        tienDo: 0,
        ketQua: ketQua.trim(),
        ghiChu: ghiChu.trim() || undefined,
        lichSu: [
          {
            luc: nowISO,
            tt: 'Đang thực hiện',
            td: 0,
            nd: `Tạo mới nhiệm vụ ${cleanMa} (${cleanDonVi})${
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
      setUploadProgress(null);
    }
  };

  if (!open) {
    return <dialog ref={dialogRef} id="dlg-them" aria-labelledby="dlg-them-tieude" />;
  }

  return (
    <dialog
      ref={dialogRef}
      id="dlg-them"
      className={showVerbatim || isMultiDecomposeMode ? 'dlg-wide' : undefined}
      aria-labelledby="dlg-them-tieude"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving && !decomposingDoc) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !saving && !decomposingDoc) onClose();
      }}
    >
      <datalist id="decompose-unit-datalist">
        {allKnownUnits.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="dlg-dau">
          <h2 id="dlg-them-tieude">
            {isMultiDecomposeMode
              ? `Phân rả nhiệm vụ theo từng đơn vị (${selectedDecomposedItems.length} nhiệm vụ)`
              : openForDecompose
                ? 'Đọc văn bản & phân rả nhiệm vụ'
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

          {/* Upload & verbatim reading */}
          <div className="o day">
            <span>
              Tệp văn bản giao nhiệm vụ (tự động đọc, phân tích và phân rả nhiệm vụ riêng cho từng đơn vị cụ thể)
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
                  </>
                ) : (
                  <span className="chuthich">
                    Hỗ trợ PDF (kể cả bản scan), Word (.docx), Excel (.xlsx), ảnh chụp (PNG/JPG) hoặc TXT — lưu đính kèm không giới hạn kích thước tệp trên Firebase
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
                      ? 'Đang đọc & phân rả theo đơn vị…'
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
                    ? 'Đang đọc toàn bộ nguyên văn văn bản, phân tích và phân rả nhiệm vụ cho từng đơn vị cụ thể…'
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

          <label className="o">
            <span>Nguồn giao</span>
            <select
              value={nguon}
              onChange={(e) => setNguon(e.target.value)}
            >
              {nguonChoices.map((n) => (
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
              value={vanBan}
              onChange={(e) => setVanBan(e.target.value)}
              placeholder="Ví dụ: 12-CV/ĐU ngày 01/12/2026"
            />
            {existingTasksForVanBan.length > 0 && (
              <div className="vb-read-status">
                <span>
                  Văn bản này đã có {existingTasksForVanBan.length} nhiệm vụ dùng mã <b>{existingDocMa}</b>. Các đơn vị mới từ văn bản này sẽ dùng chung mã <b>{existingDocMa}</b>.
                </span>
              </div>
            )}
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

          <label className="o">
            <span>Mã nhiệm vụ (chung 1 mã cho cả văn bản) *</span>
            <input
              type="text"
              value={existingDocMa || ma}
              readOnly={Boolean(existingDocMa)}
              onChange={(e) => {
                if (existingDocMa) return;
                setIsManualMa(true);
                setMa(e.target.value);
              }}
              placeholder={`Ví dụ: ${suggestedMa}`}
              required
            />
            {existingDocMa ? (
              <span className="chuthich">
                1 văn bản chỉ dùng 1 mã nhiệm vụ ({existingDocMa}); mọi đơn vị thuộc văn bản này dùng chung mã này.
              </span>
            ) : isDuplicateMa && conflictingDocTask ? (
              <div className="vb-read-status">
                <span>
                  Mã {effectiveDocMa} đang dùng cho văn bản khác ({conflictingDocTask.vanBan || 'đã có'}).
                </span>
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
            ) : isManualMa && effectiveDocMa !== suggestedMa ? (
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
              <span className="chuthich">
                Tự động cấp 1 mã duy nhất ({suggestedMa}) dùng chung cho tất cả đơn vị trong văn bản này.
              </span>
            )}
          </label>

          {isMultiDecomposeMode ? (
            <div className="o day">
              <div className="vb-decompose-panel">
                <div className="vb-decompose-head">
                  <div>
                    <b>Nhiệm vụ phân rả cho từng đơn vị cụ thể</b>
                    <span className="chuthich" style={{ marginLeft: '8px' }}>
                      (Đã chọn {selectedDecomposedItems.length}/{decomposedItems.length} nhiệm vụ · dùng chung mã {effectiveDocMa || suggestedMa})
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() =>
                        setDecomposedItems((prev) =>
                          prev.map((item) => ({
                            ...item,
                            selected: selectedDecomposedItems.length < prev.length,
                          }))
                        )
                      }
                    >
                      {selectedDecomposedItems.length < decomposedItems.length
                        ? 'Chọn tất cả'
                        : 'Bỏ chọn tất cả'}
                    </button>
                    <button
                      type="button"
                      className="btn nho chinh"
                      onClick={handleAddDecomposedRow}
                    >
                      + Thêm nhiệm vụ đơn vị
                    </button>
                    <button
                      type="button"
                      className="btn nho"
                      onClick={() => setDecomposedItems([])}
                    >
                      Nhập 1 nhiệm vụ
                    </button>
                  </div>
                </div>

                <div className="vb-decompose-list">
                  {decomposedItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className={`vb-decompose-item${item.selected ? '' : ' is-muted'}`}
                    >
                      <div className="vb-decompose-item-top">
                        <label className="vb-decompose-check">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setDecomposedItems((prev) =>
                                prev.map((it) =>
                                  it.id === item.id ? { ...it, selected: checked } : it
                                )
                              );
                            }}
                          />
                          <b>
                            #{idx + 1} · {item.donVi || 'Chưa chọn đơn vị'}
                          </b>
                          <span className="chuthich">· Mã chung: {effectiveDocMa || suggestedMa}</span>
                        </label>
                        {decomposedItems.length > 1 && (
                          <button
                            type="button"
                            className="btn nho"
                            onClick={() =>
                              setDecomposedItems((prev) => prev.filter((it) => it.id !== item.id))
                            }
                          >
                            Xóa mục
                          </button>
                        )}
                      </div>

                      <div className="vb-decompose-grid">
                        <label className="o nua">
                          <span>Đơn vị thực hiện (chủ trì) *</span>
                          <input
                            type="text"
                            list="decompose-unit-datalist"
                            value={item.donVi}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDecomposedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, donVi: val } : it))
                              );
                            }}
                            placeholder="Chọn hoặc nhập đơn vị thực hiện"
                          />
                        </label>

                        <label className="o nua">
                          <span>Hạn hoàn thành</span>
                          <input
                            type="date"
                            min="2024-01-01"
                            value={item.han}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDecomposedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, han: val } : it))
                              );
                            }}
                          />
                        </label>

                        <label className="o">
                          <span>Lĩnh vực</span>
                          <select
                            value={item.linhVuc}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDecomposedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, linhVuc: val } : it))
                              );
                            }}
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
                            value={item.dauMoi}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDecomposedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, dauMoi: val } : it))
                              );
                            }}
                          >
                            <option value="">-- Chọn đầu mối --</option>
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
                            list="decompose-unit-datalist"
                            value={item.phoiHop}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDecomposedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, phoiHop: val } : it))
                              );
                            }}
                            placeholder="Ngăn cách bằng dấu ; nếu có nhiều"
                          />
                        </label>

                        <label className="o day">
                          <span>Nội dung nhiệm vụ cụ thể của đơn vị *</span>
                          <textarea
                            rows={3}
                            value={item.noiDung}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDecomposedItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, noiDung: val } : it))
                              );
                            }}
                            placeholder="Nhập nhiệm vụ cụ thể giao cho đơn vị này..."
                          />
                        </label>
                      </div>

                      {item.sourceQuote && (
                        <div className="vb-decompose-quote">
                          <b>Căn cứ:</b> {item.sourceQuote}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              <label className="o">
                <span>Hạn hoàn thành</span>
                <input
                  type="date"
                  value={han}
                  min="2024-01-01"
                  onChange={(e) => setHan(e.target.value)}
                />
              </label>

              <div className="o">
                <span>Chế độ phân rả theo từng đơn vị</span>
                <button
                  type="button"
                  className="btn nho"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={handleSwitchToMultiDecompose}
                >
                  + Phân rả từng đơn vị (dùng chung mã {effectiveDocMa || suggestedMa})
                </button>
              </div>

              <CoordinatingUnitsField
                id="add-donVi"
                label="Đơn vị thực hiện (chủ trì)"
                required={true}
                value={donVi}
                editable={true}
                unitNames={unitNames}
                partyUnitNames={partyUnitNames}
                emptyText="Chưa chọn đơn vị thực hiện. Có thể chọn 1 hoặc thêm nhiều đơn vị thực hiện."
                readonlyEmptyText="Chưa có đơn vị thực hiện"
                selectPlaceholder="-- + Chọn thêm đơn vị thực hiện --"
                customPlaceholder="Hoặc nhập thêm đơn vị thực hiện (ngăn cách ;)..."
                onChange={handleDonViChange}
              />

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

              <CoordinatingUnitsField
                id="add-phoiHop"
                value={phoiHop}
                editable={true}
                unitNames={unitNames}
                partyUnitNames={partyUnitNames}
                leadUnit={donVi}
                disabledUnitRoleLabel=" (Đang thực hiện)"
                onChange={setPhoiHop}
              />

              <label className="o day">
                <span>Nội dung nhiệm vụ *</span>
                <textarea
                  rows={3}
                  value={noiDung}
                  onChange={(e) => setNoiDung(e.target.value)}
                  placeholder="Nhập nội dung nhiệm vụ được giao..."
                  required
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
            </>
          )}

          <div className="o day">
            <div className="vb-detail-heading">
              <span>Kết quả, tóm tắt kết quả (tự động trích từ file)</span>
              {selectedFile && (
                <button
                  type="button"
                  className="btn nho"
                  disabled={saving || readingDoc || decomposingDoc}
                  onClick={() => {
                    if (!selectedFile) return;
                    const bytes = selectedFileBytesRef.current;
                    if (!bytes) return;
                    const runId = ++parseRunIdRef.current;
                    setReadingDoc(true);
                    void (async () => {
                      try {
                        const localInfo = await extractAssignmentDocDetails({
                          name: selectedFile.name,
                          mimeType: selectedFile.type,
                          bytes,
                        });
                        const aiRes = await analyzeAssignmentDocWithAI({
                          fileName: selectedFile.name,
                          mimeType: selectedFile.type,
                          bytes,
                          knownCodes: ma.trim() ? [ma.trim().toUpperCase()] : [],
                          preExtractedText: verbatimText || localInfo.extractedText,
                          includeContent: false,
                          forceRefresh: true,
                          throwOnError: false,
                        });
                        if (parseRunIdRef.current !== runId) return;
                        const snippet = buildEvidenceResultText({
                          fileName: selectedFile.name,
                          docSymbol: aiRes?.docSymbol || localInfo.docSymbol,
                          docDate: aiRes?.docDate || localInfo.docDate,
                          docTitle: aiRes?.docTitle || localInfo.docTitle,
                          keyResults: aiRes?.keyResults || localInfo.keyResults,
                          summary: aiRes?.summary || localInfo.summary,
                          kind: 'task',
                        });
                        applyDetectedKetQua(snippet, 'replace');
                        setDocReadNote('Đã cập nhật tóm tắt kết quả từ tệp vào ô Kết quả.');
                      } finally {
                        if (parseRunIdRef.current === runId) {
                          setReadingDoc(false);
                        }
                      }
                    })();
                  }}
                >
                  {readingDoc ? 'Đang tóm tắt…' : 'Trích tóm tắt lại từ tệp'}
                </button>
              )}
            </div>
            <textarea
              rows={3}
              value={ketQua}
              onChange={(e) => setKetQua(e.target.value)}
              placeholder="Hệ thống sẽ tự động đọc tệp và trích xuất tóm tắt kết quả vào đây (hoặc tự nhập)..."
            />
          </div>

          <label className="o day">
            <span>Ghi chú</span>
            <input
              type="text"
              value={ghiChu}
              onChange={(e) => setGhiChu(e.target.value)}
              placeholder="Ghi chú thêm (nếu có)"
            />
          </label>
        </div>

        <div className="dlg-chan">
          <span className="chuthich">
            {isMultiDecomposeMode ? (
              <>
                Sẽ lưu <b>{selectedDecomposedItems.length}</b> nhiệm vụ riêng cho từng đơn vị, dùng chung mã <b>{effectiveDocMa || suggestedMa}</b> (tự động liên kết minh chứng Google Drive).
              </>
            ) : (
              <>
                Mã <b>{effectiveDocMa || '...'}</b> ({implementingUnitsCount} đơn vị
                thực hiện) sẽ tự động liên kết minh chứng Google Drive.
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
              disabled={saving || decomposingDoc}
            >
              {saving
                ? uploadProgress !== null
                  ? `Đang tải tệp lên Firebase (${uploadProgress}%)…`
                  : 'Đang lưu…'
                : isMultiDecomposeMode
                  ? `Lưu ${selectedDecomposedItems.length} nhiệm vụ phân rả`
                  : 'Lưu nhiệm vụ'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
