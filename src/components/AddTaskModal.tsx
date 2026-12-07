import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Task } from '../types/mission';
import {
  formatFileSize,
  MAX_TASK_FILE_BYTES,
  uploadTaskAssignmentFile,
  type TaskWriterContext,
} from '../services/firestoreSync';
import {
  analyzeAssignmentDocWithAI,
  extractAssignmentDocDetails,
  formatVanBanSymbolAndDate,
} from '../utils/assignmentDocParser';
import {
  COLLECTIVE_UNIT_OPTIONS,
  CO_QUAN_DAU_MOI,
  generateNextTaskCode,
  hopLeISO,
  LINH_VUC,
  NGUON,
} from '../utils/missionHelpers';

interface AddTaskModalProps {
  open: boolean;
  adminUid: string;
  writer?: TaskWriterContext;
  unitNames: string[];
  partyUnitNames?: string[];
  tasks?: Task[];
  onClose: () => void;
  onSave: (task: Task) => void;
  onPreviewFile?: (file: File, context: { ma?: string; vanBan?: string }) => void;
}

export function AddTaskModal({
  open,
  adminUid,
  writer,
  unitNames,
  partyUnitNames = [],
  tasks = [],
  onClose,
  onSave,
  onPreviewFile,
}: AddTaskModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const parseRunIdRef = useRef(0);
  const lastAutoVanBanRef = useRef('');
  const lastAutoHanRef = useRef('');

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
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [readingDoc, setReadingDoc] = useState(false);
  const [docReadNote, setDocReadNote] = useState('');
  const [detectedSymbolValue, setDetectedSymbolValue] = useState('');
  const [detectedSubject, setDetectedSubject] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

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

  const normalizedMa = ma.trim().toUpperCase();
  const isDuplicateMa = useMemo(
    () =>
      Boolean(normalizedMa) &&
      tasks.some((t) => String(t.ma || '').trim().toUpperCase() === normalizedMa),
    [normalizedMa, tasks]
  );

  const nguonChoices = [...new Set(['Ban Thường vụ Đảng ủy', ...NGUON])];

  const resetDetectedDocState = () => {
    parseRunIdRef.current += 1;
    setReadingDoc(false);
    setDocReadNote('');
    setDetectedSymbolValue('');
    setDetectedSubject('');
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
    if (file.size > MAX_TASK_FILE_BYTES) {
      setError(
        `Tệp "${file.name}" (${formatFileSize(file.size)}) vượt quá giới hạn 700 KB. Vui lòng nén nhẹ tệp PDF/ảnh trước khi tải lên.`
      );
      return;
    }

    const runId = ++parseRunIdRef.current;
    setSelectedFile(file);
    setReadingDoc(true);
    setDocReadNote('Đang đọc số, ký hiệu văn bản từ tệp…');
    setDetectedSymbolValue('');
    setDetectedSubject('');

    void (async () => {
      try {
        const buf = await file.arrayBuffer();
        if (parseRunIdRef.current !== runId) return;
        const bytes = new Uint8Array(buf);
        const localInfo = await extractAssignmentDocDetails({
          name: file.name,
          mimeType: file.type,
          bytes,
        });
        if (parseRunIdRef.current !== runId) return;

        if (localInfo.docTitle) {
          setDetectedSubject(localInfo.docTitle);
        }
        if (localInfo.extractedDeadline) {
          applyDetectedDeadline(localInfo.extractedDeadline);
        }

        if (localInfo.formattedVanBan) {
          applyDetectedVanBan(localInfo.formattedVanBan);
          setDocReadNote(`Đã tự động đọc số, ký hiệu văn bản: ${localInfo.formattedVanBan}`);
          setReadingDoc(false);
          return;
        }

        // Try server-side AI extraction when local text has no symbol (e.g. scanned PDF / image)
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
          if (aiResult.docTitle || aiResult.summary) {
            setDetectedSubject(aiResult.docTitle || aiResult.summary);
          }
          if (aiResult.extractedDeadline) {
            applyDetectedDeadline(aiResult.extractedDeadline);
          }
          const aiFormatted = formatVanBanSymbolAndDate(aiResult.docSymbol, aiResult.docDate);
          if (aiFormatted) {
            applyDetectedVanBan(aiFormatted);
            setDocReadNote(`Đã tự động đọc số, ký hiệu văn bản: ${aiFormatted}`);
            setReadingDoc(false);
            return;
          }
        }

        // Fallback to cleaned filename only when no symbol was detected and field is blank/auto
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
            ? 'Không tìm thấy dòng "Số:" rõ ràng trong tệp — bấm "Đọc văn bản" để xem chi tiết.'
            : 'Tệp dạng ảnh/scan chưa nhận diện được số ký hiệu tự động — bấm "Đọc văn bản" để xem trực tiếp.'
        );
      } catch {
        if (parseRunIdRef.current !== runId) return;
        setDocReadNote('Không tự động đọc được số ký hiệu, vui lòng bấm "Đọc văn bản" để kiểm tra.');
      } finally {
        if (parseRunIdRef.current === runId) {
          setReadingDoc(false);
        }
      }
    })();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;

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

    setSaving(true);
    setError('');
    try {
      const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const vbGiaoFile = selectedFile
        ? await uploadTaskAssignmentFile(writer || adminUid, selectedFile, taskId)
        : undefined;

      const nowISO = new Date().toISOString();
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
              vbGiaoFile ? ` · đính kèm VB giao: ${vbGiaoFile.name}` : ''
            }`,
          },
        ],
        taoLuc: nowISO,
        capNhat: nowISO,
      };

      onSave(newTask);
      setIsManualMa(false);
      setMa('');
      setNoiDung('');
      setVanBan('');
      setDauMoi('');
      setPhoiHop('');
      setHan('');
      setGhiChu('');
      setSelectedFile(null);
      lastAutoVanBanRef.current = '';
      lastAutoHanRef.current = '';
      resetDetectedDocState();
      onClose();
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
      aria-labelledby="dlg-them-tieude"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current && !saving) onClose();
      }}
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="dlg-dau">
          <h2 id="dlg-them-tieude">Thêm nhiệm vụ mới</h2>
          <button type="button" className="btn nho" disabled={saving} onClick={onClose}>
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

          <label className="o">
            <span>Nguồn giao</span>
            <select value={nguon} onChange={(e) => setNguon(e.target.value)}>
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

          <div className="o day">
            <span>Tệp văn bản giao nhiệm vụ (tự động đọc số, ký hiệu &amp; xem chi tiết)</span>
            <div className="vb-upload-box">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.doc,.png,.jpg,.jpeg,.webp,.txt"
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
                    Hỗ trợ PDF, Word (.docx, .doc), ảnh chụp văn bản (PNG/JPG) hoặc TXT — tối đa
                    700 KB
                  </span>
                )}
              </div>
              <div className="vb-upload-actions">
                {selectedFile && onPreviewFile ? (
                  <button
                    type="button"
                    className="btn nho chinh"
                    disabled={saving}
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
                <button
                  type="button"
                  className="btn nho"
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {selectedFile ? 'Đổi tệp khác' : 'Chọn tệp văn bản…'}
                </button>
                {selectedFile ? (
                  <button
                    type="button"
                    className="btn nho"
                    disabled={saving}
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
            {(readingDoc || docReadNote) && (
              <div className="vb-read-status" role="status">
                <span>{docReadNote || 'Đang đọc văn bản…'}</span>
              </div>
            )}
          </div>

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
            Khi đồng bộ Google Drive, tệp minh chứng có chứa mã <b>{ma.trim().toUpperCase() || '...'}</b>{' '}
            sẽ tự động cập nhật nhiệm vụ này.
          </span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
            <button type="button" className="btn nho" disabled={saving} onClick={onClose}>
              Hủy
            </button>
            <button type="submit" className="btn chinh" disabled={saving}>
              {saving ? 'Đang tải tệp & lưu…' : 'Lưu nhiệm vụ'}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
