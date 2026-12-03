import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { Task, TaskHistoryItem } from '../types/mission';
import {
  deleteTaskAssignmentFile,
  formatFileSize,
  MAX_TASK_FILE_BYTES,
  uploadTaskAssignmentFile,
} from '../services/firestoreSync';
import {
  CO_QUAN_DAU_MOI,
  LINH_VUC,
  NGUON,
  formatHistoryLabel,
  gioVN,
  hopLeISO,
  ngayBanHanhCua,
  ngayVN,
  tinhTrang,
} from '../utils/missionHelpers';
import { StatusPill } from './StatusPill';

interface TaskDetailModalProps {
  task: Task | null;
  adminUid?: string;
  canEdit?: boolean;
  unitNames?: string[];
  onClose: () => void;
  onUpdateTask?: (updated: Task) => void;
  onDeleteTask?: (taskId: string) => void;
  onViewAssignmentFile?: (task: Task) => void;
}

export function TaskDetailModal({
  task,
  adminUid = '',
  canEdit = false,
  unitNames = [],
  onClose,
  onUpdateTask,
  onDeleteTask,
  onViewAssignmentFile,
}: TaskDetailModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fileError, setFileError] = useState('');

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
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (task) {
      setEditing(false);
      setConfirmDelete(false);
      setSaving(false);
      setFileError('');
      setPendingFile(null);
      setRemoveExistingFile(false);
      setNoiDung(task.noiDung || '');
      setNguon(task.nguon || '');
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
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [task]);

  if (!task) {
    return <dialog ref={dialogRef} id="dlg" aria-labelledby="d-tieude" />;
  }

  const tt = tinhTrang(task);
  const ls = Array.isArray(task.lichSu) ? [...task.lichSu].reverse() : [];
  const nguonOptions = [...new Set(task.nguon ? [...NGUON, task.nguon] : NGUON)];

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
  };

  const handleSave = async () => {
    if (!onUpdateTask || saving) return;
    setSaving(true);
    setFileError('');

    try {
      let nextVbGiaoFile = removeExistingFile ? undefined : task.vbGiaoFile;
      if (pendingFile) {
        nextVbGiaoFile = await uploadTaskAssignmentFile(adminUid, pendingFile, task.id);
      }
      if ((pendingFile || removeExistingFile) && task.vbGiaoFile?.id) {
        void deleteTaskAssignmentFile(task.vbGiaoFile.id);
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

      onUpdateTask({
        ...task,
        noiDung: noiDung.trim() || task.noiDung,
        nguon: nguon.trim(),
        vanBan: vanBan.trim(),
        linhVuc: linhVuc.trim(),
        donVi: donVi.trim(),
        dauMoi: dauMoi.trim() || undefined,
        phoiHop: phoiHop.trim() || undefined,
        han: han || undefined,
        hanGoc: han ? `${han.slice(8, 10)}/${han.slice(5, 7)}/${han.slice(0, 4)}` : task.hanGoc,
        ngayBanHanh: hopLeISO(ngayBanHanh) ? ngayBanHanh : undefined,
        vbGiaoFile: nextVbGiaoFile,
        trangThai,
        tienDo: nextProgress,
        ketQua: ketQua.trim(),
        ghiChu: ghiChu.trim() || undefined,
        lichSu: history,
        capNhat: nowISO,
      });
      setPendingFile(null);
      setRemoveExistingFile(false);
      setEditing(false);
    } catch (err) {
      setFileError(
        err instanceof Error ? err.message : 'Không lưu được tệp văn bản giao nhiệm vụ.'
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
          <h2 id="d-tieude">
            {task.ma} · {task.vanBan || 'Nhiệm vụ'}
          </h2>
          <span id="d-pill">
            <StatusPill status={tt} />
          </span>
          {canEdit && !editing && (
            <>
              <button type="button" className="btn nho chinh" onClick={() => setEditing(true)}>
                Chỉnh sửa
              </button>
              <button
                type="button"
                className="btn nho"
                style={{ color: 'var(--st-crit)' }}
                onClick={() => setConfirmDelete(true)}
              >
                Xóa
              </button>
            </>
          )}
          <button type="button" className="btn nho" id="d-dong" onClick={onClose}>
            Đóng
          </button>
        </div>

        <div className="dlg-than">
          {confirmDelete && canEdit && (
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
              value={editing ? vanBan : task.vanBan || ''}
              onChange={(e) => setVanBan(e.target.value)}
              readOnly={!editing}
              disabled={!editing}
            />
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
                  {!removeExistingFile && task.vbGiaoFile && !pendingFile && (
                    <button
                      type="button"
                      className="btn nho chinh"
                      onClick={() => onViewAssignmentFile?.(task)}
                    >
                      Kiểm tra văn bản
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

          <label className="o">
            <span>Đơn vị chủ trì</span>
            {editing && unitNames.length > 0 ? (
              <select
                id="d-donVi"
                value={donVi}
                onChange={(e) => setDonVi(e.target.value)}
              >
                <option value="">-- Chọn đơn vị --</option>
                {[...new Set(donVi ? [...unitNames, donVi] : unitNames)].map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            ) : (
              <input type="text" id="d-donVi" value={task.donVi || ''} readOnly disabled />
            )}
          </label>

          <label className="o">
            <span>Đơn vị phối hợp</span>
            <input
              type="text"
              id="d-phoiHop"
              value={editing ? phoiHop : task.phoiHop || ''}
              onChange={(e) => setPhoiHop(e.target.value)}
              readOnly={!editing}
              disabled={!editing}
            />
          </label>

          <label className="o">
            <span>Chủ trì thực hiện</span>
            <input type="text" id="d-chuTriUB" value={task.chuTriUB || ''} readOnly disabled />
          </label>

          <label className="o">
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

          <label className="o">
            <span>Văn bản phân công đầu mối</span>
            <input type="text" id="d-vbPhanCong" value={task.vbPhanCong || ''} readOnly disabled />
          </label>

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

          <label className="o day">
            <span>Kết quả, văn bản đã ban hành</span>
            <textarea
              id="d-ketQua"
              rows={3}
              value={editing ? ketQua : task.ketQua || ''}
              onChange={(e) => setKetQua(e.target.value)}
              readOnly={!editing}
              disabled={!editing}
            />
          </label>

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

          {Array.isArray(task.minhChung) && task.minhChung.length > 0 && (
            <div className="ls" id="d-mc">
              <span className="nhan">Minh chứng Google Drive ({task.minhChung.length})</span>
              <ol className="drive-mc-list">
                {task.minhChung.map((mc) => (
                  <li key={mc.fileId}>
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
                      {mc.extractedDeadline ? ` · hạn trong VB: ${ngayVN(mc.extractedDeadline)}` : ''}
                      {mc.modifiedTime ? ` (tải lên ${gioVN(mc.modifiedTime)})` : ''}
                    </span>
                    {mc.aiSummary ? <div className="docso">{mc.aiSummary}</div> : null}
                  </li>
                ))}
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
            <button
              type="button"
              className="btn nho"
              style={{ color: 'var(--st-crit)' }}
              disabled={saving}
              onClick={() => setConfirmDelete(true)}
            >
              Xóa nhiệm vụ
            </button>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="btn nho"
                disabled={saving}
                onClick={() => {
                  setPendingFile(null);
                  setRemoveExistingFile(false);
                  setFileError('');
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

