import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Task } from '../types/mission';
import { CO_QUAN_DAU_MOI, LINH_VUC, NGUON } from '../utils/missionHelpers';

interface AddTaskModalProps {
  open: boolean;
  unitNames: string[];
  onClose: () => void;
  onSave: (task: Task) => void;
}

export function AddTaskModal({ open, unitNames, onClose, onSave }: AddTaskModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [ma, setMa] = useState('');
  const [noiDung, setNoiDung] = useState('');
  const [nguon, setNguon] = useState('Ban Thường vụ Đảng ủy');
  const [vanBan, setVanBan] = useState('');
  const [linhVuc, setLinhVuc] = useState('');
  const [donVi, setDonVi] = useState(unitNames[0] || '');
  const [dauMoi, setDauMoi] = useState('');
  const [phoiHop, setPhoiHop] = useState('');
  const [han, setHan] = useState('');
  const [ghiChu, setGhiChu] = useState('');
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

  const nguonChoices = [...new Set(['Ban Thường vụ Đảng ủy', ...NGUON])];

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanMa = ma.trim().toUpperCase();
    const cleanNoiDung = noiDung.trim();
    if (!cleanMa) {
      setError('Vui lòng nhập mã nhiệm vụ (ví dụ: NV-UBKT-01).');
      return;
    }
    if (!cleanNoiDung) {
      setError('Vui lòng nhập nội dung nhiệm vụ.');
      return;
    }

    const nowISO = new Date().toISOString();
    const newTask: Task = {
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
      trangThai: 'Đang thực hiện',
      tienDo: 0,
      ketQua: '',
      ghiChu: ghiChu.trim() || undefined,
      lichSu: [
        {
          luc: nowISO,
          tt: 'Đang thực hiện',
          td: 0,
          nd: `Tạo mới nhiệm vụ ${cleanMa} (${donVi.trim() || 'chưa rõ đơn vị'})`,
        },
      ],
      taoLuc: nowISO,
      capNhat: nowISO,
    };

    onSave(newTask);
    setMa('');
    setNoiDung('');
    setVanBan('');
    setDauMoi('');
    setPhoiHop('');
    setHan('');
    setGhiChu('');
    onClose();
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
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <form onSubmit={handleSubmit}>
        <div className="dlg-dau">
          <h2 id="dlg-them-tieude">Thêm nhiệm vụ mới</h2>
          <button type="button" className="btn nho" onClick={onClose}>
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
              onChange={(e) => setMa(e.target.value)}
              placeholder="Ví dụ: NV-UBKT-01"
              required
            />
          </label>

          <label className="o">
            <span>Đơn vị chủ trì *</span>
            <select value={donVi} onChange={(e) => setDonVi(e.target.value)}>
              <option value="">-- Chọn đơn vị --</option>
              {unitNames.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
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
              placeholder="Ví dụ: CV 12-CV/ĐU ngày 01/12/2026"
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
            <button type="button" className="btn nho" onClick={onClose}>
              Hủy
            </button>
            <button type="submit" className="btn chinh">
              Lưu nhiệm vụ
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
