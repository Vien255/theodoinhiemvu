import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type {
  LeadershipAssignment,
  Task,
  TaskHistoryItem,
  TaskWeight,
} from '../types/mission';
import {
  formatFileSize,
  MAX_TASK_FILE_BYTES,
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
  onUpdateTask,
  onPreviewFile,
}: AddTaskModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const parseRunIdRef = useRef(0);
  const lastAutoVanBanRef = useRef('');
  const lastAutoHanRef = useRef('');
  const lastAutoKetQuaRef = useRef('');
  const manualDonViTouchedRef = useRef(false);
  const lastMatchedTaskIdRef = useRef<string | null>(null);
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

  const vanBanKey = useMemo(() => khoaVB(vanBan), [vanBan]);
  const matchedTaskForVanBan = useMemo(() => {
    if (!vanBanKey) return null;
    return tasks.find((t) => khoaVB(t.vanBan) === vanBanKey) || null;
  }, [tasks, vanBanKey]);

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

  // Enforce 1 assignment document -> 1 task code automatically
  useEffect(() => {
    if (!open) return;
    if (matchedTaskForVanBan) {
      setMa(matchedTaskForVanBan.ma);
      setIsManualMa(false);
      if (lastMatchedTaskIdRef.current !== matchedTaskForVanBan.id) {
        lastMatchedTaskIdRef.current = matchedTaskForVanBan.id;
        const existingUnits = parseUnitList(matchedTaskForVanBan.donVi);
        setDonVi((prev) => {
          const merged = manualDonViTouchedRef.current
            ? formatUnitList([...existingUnits, ...parseUnitList(prev)])
            : formatUnitList(existingUnits);
          return merged;
        });
        setPhoiHop((prev) => {
          const existingCoord = parseUnitList(matchedTaskForVanBan.phoiHop);
          const mergedCoord = formatUnitList([...existingCoord, ...parseUnitList(prev)]);
          const leadKeys = new Set(existingUnits.map((u) => u.toLowerCase()));
          return formatUnitList(
            parseUnitList(mergedCoord).filter((u) => !leadKeys.has(u.toLowerCase()))
          );
        });
        if (!noiDung.trim() && matchedTaskForVanBan.noiDung) {
          setNoiDung(matchedTaskForVanBan.noiDung);
        }
        if (!linhVuc && matchedTaskForVanBan.linhVuc) {
          setLinhVuc(matchedTaskForVanBan.linhVuc);
        }
        if (!dauMoi && matchedTaskForVanBan.dauMoi) {
          setDauMoi(matchedTaskForVanBan.dauMoi);
        }
        if (!han && matchedTaskForVanBan.han) {
          setHan(matchedTaskForVanBan.han);
        }
        if (!ketQua.trim() && matchedTaskForVanBan.ketQua) {
          setKetQua(matchedTaskForVanBan.ketQua);
        }
        if (!ghiChu.trim() && matchedTaskForVanBan.ghiChu) {
          setGhiChu(matchedTaskForVanBan.ghiChu);
        }
      }
      return;
    }

    lastMatchedTaskIdRef.current = null;
    if (!isManualMa) {
      setMa(suggestedMa);
    }
  }, [
    open,
    matchedTaskForVanBan,
    isManualMa,
    suggestedMa,
    noiDung,
    linhVuc,
    dauMoi,
    han,
    ketQua,
    ghiChu,
  ]);

  useEffect(() => {
    if (!manualLeadershipTouched) {
      setLanhDaoPhuTrach(suggestLeadershipForTask({ linhVuc, donVi, nguon }).assignments);
    }
  }, [linhVuc, donVi, nguon, manualLeadershipTouched]);

  const normalizedMa = ma.trim().toUpperCase();
  const isDuplicateMa = useMemo(() => {
    if (!normalizedMa) return false;
    return tasks.some(
      (t) =>
        String(t.ma || '').trim().toUpperCase() === normalizedMa &&
        t.id !== matchedTaskForVanBan?.id
    );
  }, [normalizedMa, tasks, matchedTaskForVanBan]);

  const canAttachSelectedFile = Boolean(
    selectedFile && selectedFile.size > 0 && selectedFile.size <= MAX_TASK_FILE_BYTES
  );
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
          const existingForDoc = resolvedVanBan
            ? tasks.find((t) => khoaVB(t.vanBan) === khoaVB(resolvedVanBan))
            : null;
          setDocReadNote(
            existingForDoc
              ? `Văn bản (${resolvedVanBan}) đã có mã ${existingForDoc.ma} — hệ thống tự động giữ 1 mã nhiệm vụ này và cho phép thêm nhiều đơn vị thực hiện.`
              : resolvedVanBan
                ? `Đã đọc tệp (${resolvedVanBan}) và trích xuất tóm tắt vào ô Kết quả. Bấm "Đọc nguyên văn & tổng hợp đơn vị" để tự điền danh sách đơn vị thực hiện.`
                : 'Đã tự động đọc tệp và trích xuất tóm tắt kết quả vào ô Kết quả.'
          );
          setReadingDoc(false);
          return;
        }

        if (localInfo.formattedVanBan) {
          const existingForDoc = tasks.find(
            (t) => khoaVB(t.vanBan) === khoaVB(localInfo.formattedVanBan)
          );
          setDocReadNote(
            existingForDoc
              ? `Văn bản (${localInfo.formattedVanBan}) đã có mã ${existingForDoc.ma} — giữ 1 mã nhiệm vụ duy nhất và có thể thêm nhiều đơn vị thực hiện.`
              : `Đã đọc số, ký hiệu văn bản: ${localInfo.formattedVanBan}. Bấm "Đọc nguyên văn & tổng hợp đơn vị" để lấy nội dung và các đơn vị thực hiện.`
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
            ? 'Đã đọc nội dung chữ từ tệp và trích tóm tắt. Bấm "Đọc nguyên văn & tổng hợp đơn vị" để tự điền nội dung và các đơn vị thực hiện.'
            : 'Tệp dạng scan/ảnh chưa có lớp chữ — bấm "Đọc nguyên văn & tổng hợp đơn vị" để OCR toàn văn và tổng hợp đơn vị thực hiện.'
        );
      } catch {
        if (parseRunIdRef.current !== runId) return;
        setDocReadNote(
          'Vui lòng bấm "Đọc nguyên văn & tổng hợp đơn vị" hoặc "Đọc văn bản" để kiểm tra tệp.'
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
        ? tasks.find((t) => khoaVB(t.vanBan) === resolvedVanBanKey) || null
        : null;

      if (result.tasks.length === 0) {
        setDocReadNote(
          'Đã đọc nguyên văn văn bản nhưng chưa phát hiện bảng phân công cụ thể. Bạn có thể tự nhập nội dung và chọn nhiều đơn vị thực hiện.'
        );
        return;
      }

      const extractedDonViList: string[] = [];
      for (const cand of result.tasks) {
        for (const unit of parseUnitList(cand.donVi)) {
          extractedDonViList.push(unit);
        }
      }
      const baseExistingDonVi = existingForDoc
        ? parseUnitList(existingForDoc.donVi)
        : manualDonViTouchedRef.current
          ? parseUnitList(donVi)
          : [];
      const mergedDonViStr = formatUnitList([...baseExistingDonVi, ...extractedDonViList]);
      const resolvedDonVi =
        mergedDonViStr ||
        formatUnitList(existingForDoc ? parseUnitList(existingForDoc.donVi) : [unitNames[0] || '']);
      if (resolvedDonVi) {
        manualDonViTouchedRef.current = true;
        setDonVi(resolvedDonVi);
      }

      const leadKeySet = new Set(parseUnitList(resolvedDonVi).map((u) => u.toLowerCase()));
      const extractedPhoiHopList: string[] = [];
      for (const cand of result.tasks) {
        for (const unit of parseUnitList(cand.phoiHop)) {
          if (!leadKeySet.has(unit.toLowerCase())) {
            extractedPhoiHopList.push(unit);
          }
        }
      }
      const existingPhoiHop = existingForDoc
        ? parseUnitList(existingForDoc.phoiHop)
        : parseUnitList(phoiHop);
      const mergedPhoiHop = formatUnitList(
        [...existingPhoiHop, ...extractedPhoiHopList].filter(
          (u) => !leadKeySet.has(u.toLowerCase())
        )
      );
      setPhoiHop(mergedPhoiHop);

      const contentParts: string[] = [];
      const seenContent = new Set<string>();
      for (const cand of result.tasks) {
        const txt = cand.noiDung.trim();
        if (!txt) continue;
        const formatted =
          result.tasks.length > 1 && cand.donVi && !txt.toLowerCase().includes(cand.donVi.toLowerCase())
            ? `- ${cand.donVi}: ${txt}`
            : txt;
        const key = formatted.toLowerCase();
        if (!seenContent.has(key)) {
          seenContent.add(key);
          contentParts.push(formatted);
        }
      }
      const consolidatedNoiDung = contentParts.join('\n').trim();
      if (consolidatedNoiDung && !noiDung.trim()) {
        setNoiDung(consolidatedNoiDung);
      } else if (consolidatedNoiDung && existingForDoc && noiDung.trim() === existingForDoc.noiDung.trim()) {
        // Keep existing or append only if useful; leave existing intact unless empty
      } else if (consolidatedNoiDung) {
        setNoiDung((prev) => (prev.trim() ? prev : consolidatedNoiDung));
      }

      const firstLinhVuc = result.tasks.find((t) => t.linhVuc)?.linhVuc || '';
      if (firstLinhVuc && !linhVuc) {
        setLinhVuc(firstLinhVuc);
      }
      const firstDauMoi = result.tasks.find((t) => t.dauMoi)?.dauMoi || '';
      if (firstDauMoi && !dauMoi) {
        setDauMoi(firstDauMoi);
      }
      const earliestHan = result.tasks.map((t) => t.han).filter(Boolean).sort()[0] || '';
      if (earliestHan) {
        applyDetectedDeadline(earliestHan);
      }
      const quoteList = [
        ...new Set(result.tasks.map((t) => t.sourceQuote.trim()).filter(Boolean)),
      ];
      if (quoteList.length > 0 && !ghiChu.trim()) {
        setGhiChu(`Căn cứ nguyên văn: ${quoteList.join(' | ')}`);
      }

      const targetCode = existingForDoc
        ? existingForDoc.ma
        : generateNextTaskCode(nextNguon, tasks);
      if (existingForDoc) {
        setMa(existingForDoc.ma);
        setIsManualMa(false);
      }

      const unitCount = parseUnitList(resolvedDonVi).length;
      setDocReadNote(
        result.usedLocalFallback
          ? existingForDoc
            ? `Đã đọc nguyên văn trực tiếp từ tệp (${result.fullText.length.toLocaleString('vi-VN')} ký tự). Văn bản này giữ nguyên 1 mã ${targetCode} và đã gộp ${unitCount} đơn vị thực hiện.`
            : `Đã đọc nguyên văn trực tiếp từ tệp (${result.fullText.length.toLocaleString('vi-VN')} ký tự), tự động cập nhật 1 mã nhiệm vụ (${targetCode}) và ${unitCount} đơn vị thực hiện.`
          : existingForDoc
            ? `Đã đọc nguyên văn (${result.fullText.length.toLocaleString('vi-VN')} ký tự). Văn bản này giữ nguyên 1 mã ${targetCode} và đã gộp ${unitCount} đơn vị thực hiện — bạn có thể thêm/bớt đơn vị bên dưới.`
            : `Đã đọc nguyên văn (${result.fullText.length.toLocaleString('vi-VN')} ký tự), tự động cập nhật 1 mã nhiệm vụ (${targetCode}) với ${unitCount} đơn vị thực hiện.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc nguyên văn và tổng hợp thông tin từ tệp văn bản.'
      );
    } finally {
      setDecomposingDoc(false);
    }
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
    lastMatchedTaskIdRef.current = null;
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

    const cleanMa = (matchedTaskForVanBan ? matchedTaskForVanBan.ma : ma).trim().toUpperCase();
    const cleanNoiDung = noiDung.trim();
    const cleanDonVi = formatUnitList(parseUnitList(donVi));
    const leadKeySet = new Set(parseUnitList(cleanDonVi).map((u) => u.toLowerCase()));
    const cleanPhoiHop = formatUnitList(
      parseUnitList(phoiHop).filter((u) => !leadKeySet.has(u.toLowerCase()))
    );

    if (!cleanMa) {
      setError(`Vui lòng nhập mã nhiệm vụ (ví dụ: ${suggestedMa}).`);
      return;
    }
    if (
      !matchedTaskForVanBan &&
      tasks.some((t) => String(t.ma || '').trim().toUpperCase() === cleanMa)
    ) {
      setError(
        `Mã nhiệm vụ "${cleanMa}" đã tồn tại. Vui lòng nhập mã khác hoặc chọn mã tự động (${suggestedMa}).`
      );
      return;
    }
    if (!cleanDonVi) {
      setError('Vui lòng chọn hoặc nhập ít nhất 1 đơn vị thực hiện.');
      return;
    }
    if (!cleanNoiDung) {
      setError('Vui lòng nhập nội dung nhiệm vụ.');
      return;
    }

    if (selectedFile && selectedFile.size > MAX_TASK_FILE_BYTES) {
      setError(
        `Tệp "${selectedFile.name}" (${formatFileSize(selectedFile.size)}) vượt quá giới hạn 700 KB để lưu đính kèm trực tiếp lên Firebase. Bạn có thể bấm "Đọc nguyên văn & tổng hợp đơn vị" để trích thông tin trước, hoặc nén nhẹ tệp dưới 700 KB.`
      );
      return;
    }

    setSaving(true);
    setError('');
    try {
      const targetTaskId =
        matchedTaskForVanBan?.id ||
        `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const vbGiaoFile = selectedFile
        ? await uploadTaskAssignmentFile(writer || adminUid, selectedFile, targetTaskId)
        : matchedTaskForVanBan?.vbGiaoFile;

      const nowISO = new Date().toISOString();
      const leadershipSummary = formatLeadershipSummary(lanhDaoPhuTrach);

      if (matchedTaskForVanBan && onUpdateTask) {
        const existingHistory = Array.isArray(matchedTaskForVanBan.lichSu)
          ? [...matchedTaskForVanBan.lichSu]
          : [];
        const entry: TaskHistoryItem = {
          luc: nowISO,
          tt: matchedTaskForVanBan.trangThai || 'Đang thực hiện',
          td: Number(matchedTaskForVanBan.tienDo ?? 0),
          nd: `Cập nhật nhiệm vụ ${cleanMa} từ cùng văn bản (${cleanDonVi})${
            leadershipSummary ? ` · phụ trách: ${leadershipSummary}` : ''
          }${vbGiaoFile && selectedFile ? ` · đính kèm VB giao: ${vbGiaoFile.name}` : ''}`,
        };
        existingHistory.push(entry);

        const updatedTask: Task = {
          ...matchedTaskForVanBan,
          ma: cleanMa,
          nguon: nguon.trim() || matchedTaskForVanBan.nguon,
          vanBan: vanBan.trim() || matchedTaskForVanBan.vanBan,
          linhVuc: linhVuc.trim() || matchedTaskForVanBan.linhVuc,
          noiDung: cleanNoiDung,
          donVi: cleanDonVi,
          dauMoi: dauMoi.trim() || undefined,
          phoiHop: cleanPhoiHop || undefined,
          lanhDaoPhuTrach: lanhDaoPhuTrach.length > 0 ? lanhDaoPhuTrach : undefined,
          trongSo,
          han: han || matchedTaskForVanBan.han || undefined,
          hanGoc: han
            ? `${han.slice(8, 10)}/${han.slice(5, 7)}/${han.slice(0, 4)}`
            : matchedTaskForVanBan.hanGoc,
          vbGiaoFile,
          ketQua: ketQua.trim() || matchedTaskForVanBan.ketQua || '',
          ghiChu: ghiChu.trim() || undefined,
          lichSu: existingHistory,
          capNhat: nowISO,
        };

        onUpdateTask(updatedTask);
        resetFormAndClose();
        return;
      }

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
    }
  };

  if (!open) {
    return <dialog ref={dialogRef} id="dlg-them" aria-labelledby="dlg-them-tieude" />;
  }

  return (
    <dialog
      ref={dialogRef}
      id="dlg-them"
      className={showVerbatim ? 'dlg-wide' : undefined}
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
            {matchedTaskForVanBan
              ? `Cập nhật nhiệm vụ ${matchedTaskForVanBan.ma} (theo văn bản đã có)`
              : openForDecompose
                ? 'Đọc văn bản & tạo nhiệm vụ'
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
              Tệp văn bản giao nhiệm vụ (mỗi văn bản chỉ cập nhật 1 mã nhiệm vụ, tự tổng hợp nhiều đơn vị thực hiện)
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
                        · Tệp &gt; 700 KB: vẫn đọc nguyên văn &amp; tổng hợp đơn vị bình thường (không lưu tệp gốc đính kèm)
                      </span>
                    )}
                  </>
                ) : (
                  <span className="chuthich">
                    Hỗ trợ PDF (kể cả bản scan), Word (.docx), Excel (.xlsx), ảnh chụp (PNG/JPG) hoặc TXT — tối đa 15 MB để đọc &amp; phân tích; tối đa 700 KB nếu lưu đính kèm trực tiếp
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
                      ? 'Đang đọc nguyên văn & tổng hợp…'
                      : 'Đọc nguyên văn & tổng hợp đơn vị'}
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
                    ? 'Đang đọc toàn bộ nguyên văn văn bản và tổng hợp các đơn vị thực hiện…'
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
            <span>Mã nhiệm vụ *</span>
            <input
              type="text"
              value={matchedTaskForVanBan ? matchedTaskForVanBan.ma : ma}
              readOnly={Boolean(matchedTaskForVanBan)}
              onChange={(e) => {
                if (matchedTaskForVanBan) return;
                setIsManualMa(true);
                setMa(e.target.value);
              }}
              placeholder={`Ví dụ: ${suggestedMa}`}
              required
            />
            {matchedTaskForVanBan ? (
              <div className="vb-read-status">
                <span>
                  Văn bản này đã có mã <b>{matchedTaskForVanBan.ma}</b> — mỗi văn bản chỉ tự động cập nhật 1 mã nhiệm vụ. Lưu sẽ cập nhật và gộp thêm đơn vị thực hiện vào mã này.
                </span>
              </div>
            ) : isDuplicateMa ? (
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
              <span className="chuthich">
                Tự động cập nhật 1 mã duy nhất theo văn bản &amp; nguồn giao ({suggestedMa})
              </span>
            )}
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

          <CoordinatingUnitsField
            id="add-donVi"
            label="Đơn vị thực hiện (chủ trì)"
            required={true}
            value={donVi}
            editable={true}
            unitNames={unitNames}
            partyUnitNames={partyUnitNames}
            emptyText="Chưa chọn đơn vị thực hiện. Có thể chọn 1 hoặc thêm nhiều đơn vị thực hiện cùng văn bản này."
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
            {matchedTaskForVanBan ? (
              <>
                Cập nhật mã <b>{matchedTaskForVanBan.ma}</b> với{' '}
                <b>{implementingUnitsCount}</b> đơn vị thực hiện.
              </>
            ) : (
              <>
                Mã <b>{ma.trim().toUpperCase() || '...'}</b> ({implementingUnitsCount} đơn vị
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
                ? 'Đang lưu…'
                : matchedTaskForVanBan
                  ? `Cập nhật mã ${matchedTaskForVanBan.ma}`
                  : 'Lưu nhiệm vụ'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
