import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  parseDriveFolderOverride,
  unitMatchesTaskOwner,
  unitNamesMatch,
} from '../services/googleDrive';
import type {
  CommuneDataset,
  CommuneRow,
  DriveEvidenceItem,
  DriveFolderInfo,
  DriveScannedFile,
  Task,
  UnitDriveMapping,
} from '../types/mission';
import { boDau, gioVN, ngayVN, tachDV } from '../utils/missionHelpers';

interface CommuneRankingTabProps {
  data: CommuneDataset | null;
  deepLinkXa?: string;
  driveMappings?: UnitDriveMapping[];
  scannedFiles?: DriveScannedFile[];
  tasks?: Task[];
  sectionId?: string;
  title?: string;
  unitColumnLabel?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  driveRootUrl?: string;
  canSyncDrive?: boolean;
  canManageDrive?: boolean;
  hasDriveToken?: boolean;
  isConnectingDrive?: boolean;
  isSyncingDrive?: boolean;
  onSyncDriveNow?: () => void;
  onConnectDrive?: () => void;
  onOpenDriveConfig?: () => void;
  discoveredFolders?: DriveFolderInfo[];
  customOverrides?: Record<string, string>;
  onChangeUnitOverride?: (unitName: string, folderId: string) => void;
}

const MAU = (r: CommuneRow) =>
  r.giao === 0
    ? 'var(--ink-3)'
    : r.tl >= 70 && r.qh < 3
      ? '#1a7f37'
      : r.tl >= 50
        ? '#d4a20b'
        : '#cf222e';

const XEP_LOAI_NHAN = (r: CommuneRow) =>
  r.giao === 0
    ? 'Chưa giao nhiệm vụ'
    : r.tl >= 70 && r.qh < 3
      ? 'Đạt mức tốt (≥ 70% và < 3 quá hạn)'
      : r.tl >= 50
        ? 'Trung bình / Cần lưu ý (50% – dưới 70%, hoặc quá hạn ≥ 3)'
        : 'Chưa đạt (< 50%)';

const FMT1 = (n: number | null | undefined) => {
  const num = Number(n);
  return (Number.isFinite(num) ? num : 0).toFixed(1).replace('.', ',');
};
const NGAY = (s?: string) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');

export function CommuneRankingTab({
  data,
  deepLinkXa,
  driveMappings = [],
  scannedFiles = [],
  tasks = [],
  sectionId = 'tab-xep-hang',
  title = 'Chỉ số hoàn thành nhiệm vụ được giao của các đơn vị cấp xã',
  unitColumnLabel = 'Đơn vị',
  searchPlaceholder = 'Tìm đơn vị được giao nhiệm vụ',
  emptyMessage = 'Chưa có dữ liệu xếp hạng cấp xã.',
  driveRootUrl,
  canSyncDrive = false,
  canManageDrive = false,
  hasDriveToken = false,
  isConnectingDrive = false,
  isSyncingDrive = false,
  onSyncDriveNow,
  onConnectDrive,
  onOpenDriveConfig,
  discoveredFolders = [],
  customOverrides = {},
  onChangeUnitOverride,
}: CommuneRankingTabProps) {
  const [query, setQuery] = useState('');
  const [loai, setLoai] = useState('');
  const [expandedXa, setExpandedXa] = useState('');
  const [editingDriveUnit, setEditingDriveUnit] = useState('');
  const [driveLinkDraft, setDriveLinkDraft] = useState('');
  const [driveLinkError, setDriveLinkError] = useState('');
  const tableRef = useRef<HTMLTableElement>(null);

  useEffect(() => {
    if (!data || !deepLinkXa) return;
    const norm = deepLinkXa.normalize('NFC');
    const found = data.rows.find((r) => r.xa.normalize('NFC') === norm);
    if (found) {
      setQuery('');
      setLoai('');
      setExpandedXa(found.xa);
      setTimeout(() => {
        const btn = tableRef.current?.querySelector('button[aria-expanded="true"]');
        btn?.closest('tr')?.scrollIntoView({ block: 'start' });
      }, 60);
    }
  }, [data, deepLinkXa]);

  const loaiOptions = useMemo(() => {
    if (!data) return [];
    return [...new Set(data.rows.map((r) => r.loai).filter(Boolean))];
  }, [data]);

  const filteredRows = useMemo(() => {
    if (!data) return [];
    const q = boDau(query.trim());
    return data.rows.filter(
      (r) => (!q || boDau(r.xa).includes(q)) && (!loai || r.loai === loai)
    );
  }, [data, query, loai]);

  const findMappingForUnit = useMemo(() => {
    const exactMap = new Map<string, UnitDriveMapping>();
    for (const m of driveMappings) {
      exactMap.set(m.unitName, m);
    }
    return (unitName: string): UnitDriveMapping | undefined => {
      const direct = exactMap.get(unitName);
      if (direct) return direct;
      return driveMappings.find((m) => unitNamesMatch(m.unitName, unitName));
    };
  }, [driveMappings]);

  const linkedUnitsCount = useMemo(() => {
    if (!data) return 0;
    return data.rows.filter((r) => Boolean(findMappingForUnit(r.xa)?.folderUrl)).length;
  }, [data, findMappingForUnit]);

  const openDriveEditor = (unitName: string, currentMapping?: UnitDriveMapping) => {
    if (editingDriveUnit === unitName) {
      setEditingDriveUnit('');
      setDriveLinkError('');
      return;
    }
    const rawOverride = customOverrides[unitName] || '';
    setEditingDriveUnit(unitName);
    setDriveLinkDraft(currentMapping?.folderUrl || rawOverride || '');
    setDriveLinkError('');
  };

  const saveDriveEditor = (unitName: string) => {
    if (!onChangeUnitOverride) return;
    const trimmed = driveLinkDraft.trim();
    if (!trimmed) {
      onChangeUnitOverride(unitName, '');
      setEditingDriveUnit('');
      setDriveLinkError('');
      return;
    }
    const parsedId = parseDriveFolderOverride(trimmed);
    if (!parsedId) {
      setDriveLinkError('Link hoặc ID thư mục Google Drive chưa hợp lệ.');
      return;
    }
    onChangeUnitOverride(unitName, parsedId);
    setEditingDriveUnit('');
    setDriveLinkError('');
  };

  const renderInlineDriveEditor = (unitName: string, mp?: UnitDriveMapping) => {
    if (!canManageDrive || !onChangeUnitOverride || editingDriveUnit !== unitName) return null;
    const overrideId = parseDriveFolderOverride(customOverrides[unitName]);
    const currentFolderId = overrideId || mp?.folderId || '';
    return (
      <div
        style={{
          marginTop: '6px',
          padding: '8px',
          background: 'var(--surface-2)',
          border: '1px solid var(--line)',
          borderRadius: '6px',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {discoveredFolders.length > 0 && (
          <select
            aria-label={`Chọn thư mục Drive cho ${unitName}`}
            value={currentFolderId}
            onChange={(e) => {
              const nextId = e.target.value;
              onChangeUnitOverride(unitName, nextId);
              if (nextId) {
                setEditingDriveUnit('');
                setDriveLinkError('');
              }
            }}
            style={{ fontSize: '12.5px' }}
          >
            <option value="">-- Tự động khớp theo tên thư mục --</option>
            {currentFolderId && !discoveredFolders.some((f) => f.id === currentFolderId) ? (
              <option value={currentFolderId}>{mp?.folderName || unitName}</option>
            ) : null}
            {discoveredFolders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        )}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="url"
            aria-label={`Dán link thư mục Google Drive cho ${unitName}`}
            value={driveLinkDraft}
            onChange={(e) => {
              setDriveLinkDraft(e.target.value);
              if (driveLinkError) setDriveLinkError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                saveDriveEditor(unitName);
              }
            }}
            placeholder="Dán link hoặc ID thư mục Drive..."
            style={{ flex: '1 1 180px', minWidth: '160px', fontSize: '12.5px' }}
          />
          <button
            type="button"
            className="btn nho chinh"
            onClick={() => saveDriveEditor(unitName)}
          >
            Lưu
          </button>
          {(overrideId || mp?.folderUrl) && (
            <button
              type="button"
              className="btn nho"
              onClick={() => {
                onChangeUnitOverride(unitName, '');
                setDriveLinkDraft('');
                setDriveLinkError('');
                setEditingDriveUnit('');
              }}
            >
              Gỡ link
            </button>
          )}
          <button
            type="button"
            className="btn nho"
            onClick={() => {
              setEditingDriveUnit('');
              setDriveLinkError('');
            }}
          >
            Đóng
          </button>
        </div>
        {driveLinkError ? (
          <small style={{ color: 'var(--st-crit)' }}>{driveLinkError}</small>
        ) : null}
      </div>
    );
  };

  const tasksByCode = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      const keys = new Set<string>();
      if (t.ma) keys.add(t.ma.trim().toUpperCase());
      if (t.id) keys.add(t.id.trim().toUpperCase());
      for (const k of keys) {
        const arr = map.get(k);
        if (arr) arr.push(t);
        else map.set(k, [t]);
      }
    }
    return map;
  }, [tasks]);

  const getEvidenceForUnitTask = (unitName: string, code: string) => {
    const candidates = tasksByCode.get(String(code).trim().toUpperCase()) || [];
    const unitMatchedTasks = candidates.filter((t) => {
      const owners = [...tachDV(t.donVi), ...tachDV(t.phoiHop)];
      return owners.some((o) => unitMatchesTaskOwner(o, unitName));
    });
    const sourceTasks = unitMatchedTasks.length > 0 ? unitMatchedTasks : candidates;
    const driveMap = new Map<string, DriveEvidenceItem>();
    const localFiles: string[] = [];
    for (const t of sourceTasks) {
      for (const mc of t.minhChung || []) {
        if (!mc || !mc.fileId) continue;
        if (mc.unitName && !unitNamesMatch(mc.unitName, unitName)) continue;
        if (!driveMap.has(mc.fileId)) driveMap.set(mc.fileId, mc);
      }
      if (t.minhChungFile?.name && !localFiles.includes(t.minhChungFile.name)) {
        localFiles.push(t.minhChungFile.name);
      }
    }
    return { drive: [...driveMap.values()], localFiles };
  };

  const renderTaskList = (
    unitName: string,
    list: string[],
    codes: Record<string, string> | undefined,
    start: number,
    badge?: (m: string) => { cls: string; label: string },
    liClass?: string
  ) => {
    if (!list.length || !data) return null;
    const seenItems = new Set<string>();
    const dedupedList: string[] = [];
    for (const m of list) {
      const n = data.unitNv?.[unitName]?.[m] || (data.nv || {})[m] || ['', ''];
      const displayMa = (codes?.[m] || m).trim().toUpperCase();
      const descNorm = String(n[0] || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const sig = descNorm ? `${displayMa}::${descNorm}` : m;
      if (seenItems.has(sig)) continue;
      seenItems.add(sig);
      dedupedList.push(m);
    }

    return (
      <ol start={start}>
        {dedupedList.map((m, idx) => {
          const n = data.unitNv?.[unitName]?.[m] || (data.nv || {})[m] || ['', ''];
          const displayMa = codes?.[m] || m;
          const b = badge ? badge(m) : null;
          const evInfo = getEvidenceForUnitTask(unitName, displayMa);
          const evs = evInfo.drive;
          const localFileText = evInfo.localFiles.join(', ');
          return (
            <li key={`${m}-${idx}`} className={liClass}>
              {b ? <span className={`xh-nhan ${b.cls}`}>{b.label}</span> : null}
              <span className="ma">{displayMa}</span>: {n[0] || 'Chưa có mô tả'}
              {n[1] ? <span className="ghi"> (hạn {NGAY(n[1])})</span> : null}
              {evs.length > 0 || localFileText ? (
                <span className="ghi">
                  {' '}
                  · Minh chứng:{' '}
                  {evs.map((ev, i) => (
                    <Fragment key={ev.fileId}>
                      {i > 0 ? ', ' : ''}
                      <a
                        href={ev.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="lienket"
                      >
                        {ev.name}
                      </a>
                    </Fragment>
                  ))}
                  {localFileText ? `${evs.length > 0 ? ', ' : ''}${localFileText}` : ''}
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    );
  };

  const renderDetail = (r: CommuneRow) => {
    if (!data) return null;
    const rawD = (data.ds || {})[r.xa];
    const dedupeKeys = (arr: unknown) =>
      Array.isArray(arr) ? [...new Set(arr.filter((x): x is string => typeof x === 'string'))] : [];
    const d = {
      ht: dedupeKeys(rawD?.ht),
      tre: dedupeKeys(rawD?.tre),
      dth: dedupeKeys(rawD?.dth),
      qh: dedupeKeys(rawD?.qh),
      tn: rawD?.tn || {},
      qn: rawD?.qn || {},
      codes: rawD?.codes,
    };
    const tn = d.tn;
    const qn = d.qn;
    const latePenaltySum = d.tre.reduce((acc, m) => acc + (2 + (tn[m] ?? 0) / 10), 0);
    const overduePenaltySum = d.qh.reduce((acc, m) => acc + (3 + (qn[m] ?? 0) / 10), 0);
    const truTrePct =
      r.tru_tre != null
        ? r.tru_tre
        : r.giao > 0
          ? Math.round(((latePenaltySum / r.giao) * 100) * 10) / 10
          : 0;
    const truQhPct =
      r.tru_qh != null
        ? r.tru_qh
        : r.giao > 0
          ? Math.round(((overduePenaltySum / r.giao) * 100) * 10) / 10
          : 0;

    const badgeQH = (m: string) => {
      const days = qn[m];
      const pen = days != null ? ` · trừ ${(3 + days / 10).toFixed(1).replace('.', ',')} NV` : '';
      return {
        cls: 'do',
        label: `QUÁ HẠN${days != null ? ` ${days} NGÀY` : ''}${pen}`,
      };
    };
    const badgeTre = (m: string) => {
      const days = tn[m];
      const pen = days != null ? ` · trừ ${(2 + days / 10).toFixed(1).replace('.', ',')} NV` : '';
      return {
        cls: 'vang',
        label: `TRỄ HẠN${days != null ? ` ${days} NGÀY` : ''}${pen}`,
      };
    };
    const xong = d.ht.length + d.tre.length;
    const chua = d.dth.length + d.qh.length;
    const treKhac = Math.max(0, r.ht_tre - d.tre.length);

    const mapping = findMappingForUnit(r.xa);
    const unitDriveFiles = scannedFiles.filter(
      (f) =>
        (mapping?.folderId && f.folderId === mapping.folderId) ||
        (f.unitName && unitNamesMatch(f.unitName, r.xa))
    );

    return (
      <tr className="xh-mo">
        <td colSpan={11}>
          <div
            style={{
              marginBottom: '12px',
              padding: '10px 12px',
              background: 'var(--surface-2)',
              borderRadius: '6px',
              border: '1px solid var(--line)',
              fontSize: '13px',
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: '4px' }}>
              Chi tiết chấm điểm: <span style={{ color: MAU(r) }}>{FMT1(r.diem)} điểm</span>{' '}
              <span className="ghi" style={{ fontWeight: 400 }}>
                ({XEP_LOAI_NHAN(r)})
              </span>
            </div>
            <div className="ghi">
              Tỷ lệ hoàn thành <b>{FMT1(r.tl)}%</b> ({r.ht}/{r.giao} NV) − Điểm trừ trễ hạn{' '}
              <b style={{ color: truTrePct > 0 ? '#bf8700' : undefined }}>{FMT1(truTrePct)}%</b>
              {r.ht_tre > 0
                ? ` (${FMT1(latePenaltySum)}/${r.giao} NV quy đổi)`
                : ''}{' '}
              − Điểm trừ quá hạn{' '}
              <b style={{ color: truQhPct > 0 ? '#cf222e' : undefined }}>{FMT1(truQhPct)}%</b>
              {r.qh > 0 ? ` (${FMT1(overduePenaltySum)}/${r.giao} NV quy đổi)` : ''} ={' '}
              <b>{FMT1(r.diem)}</b>
            </div>
          </div>

          <div style={{ marginBottom: '10px', fontSize: '13px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <b>Thư mục minh chứng Drive:</b>
              {mapping && mapping.folderUrl ? (
                <>
                  <a
                    href={mapping.folderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lienket"
                  >
                    {mapping.folderName || `Thư mục Drive (${r.xa})`}
                  </a>
                  <span className="ghi">
                    {mapping.fileCount > 0
                      ? `(${mapping.fileCount} tệp · ${mapping.matchedCount} khớp nhiệm vụ)`
                      : mapping.matchType === 'manual'
                        ? '(Đã gắn link thủ công · bấm Đồng bộ Drive để quét tệp)'
                        : '(Đã liên kết · bấm Đồng bộ Drive để quét tệp)'}
                  </span>
                </>
              ) : (
                <span className="ghi">Chưa liên kết thư mục Drive riêng cho đơn vị này</span>
              )}
              {canManageDrive && onChangeUnitOverride && (
                <button
                  type="button"
                  className="btn nho"
                  onClick={() => openDriveEditor(r.xa, mapping)}
                >
                  {editingDriveUnit === r.xa
                    ? 'Ẩn sửa link'
                    : mapping?.folderUrl
                      ? 'Đổi link Drive'
                      : 'Liên kết thư mục Drive'}
                </button>
              )}
            </div>
            {renderInlineDriveEditor(r.xa, mapping)}
            {unitDriveFiles.length > 0 && (
              <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                {unitDriveFiles.slice(0, 10).map((f) => (
                  <li key={f.fileId} style={{ marginBottom: '2px' }}>
                    <a
                      href={f.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="lienket"
                    >
                      {f.name}
                    </a>
                    <span className="ghi">
                      {f.docDate
                        ? ` · ban hành ${ngayVN(f.docDate)}`
                        : f.modifiedTime
                          ? ` · cập nhật ${gioVN(f.modifiedTime)}`
                          : ''}
                      {f.matchedTaskMa ? ` · khớp ${f.matchedTaskMa}` : ''}
                    </span>
                  </li>
                ))}
                {unitDriveFiles.length > 10 ? (
                  <li className="ghi">… và {unitDriveFiles.length - 10} tệp khác trong thư mục</li>
                ) : null}
              </ul>
            )}
          </div>

          {d.qh.length > 0 && (
            <div className="xh-canh do">
              <h3>
                ⚠ Quá hạn: {d.qh.length} nhiệm vụ
                {r.qh_ngay ? `, tổng ${r.qh_ngay} ngày quá hạn` : ''}
              </h3>
              <p className="ghi" style={{ margin: '2px 0 0' }}>
                <b>Cần khắc phục:</b> khẩn trương hoàn thành, ban hành văn bản và tải lên thư mục
                nhiệm vụ trên Drive; mỗi ngày quá hạn tiếp tục bị trừ điểm (chi tiết xem mục Chưa
                hoàn thành bên dưới).
              </p>
            </div>
          )}

          {r.ht_tre > 0 && (
            <div className="xh-canh vang">
              <h3>
                Hoàn thành trễ hạn: {r.ht_tre} nhiệm vụ
                {r.tre_ngay ? `, tổng ${r.tre_ngay} ngày trễ` : ''}
              </h3>
              <p className="ghi" style={{ margin: '2px 0 0' }}>
                <b>Cần khắc phục:</b> nếu văn bản thực hiện đã ban hành trong hạn, đề nghị tải văn
                bản lên đúng thư mục và đặt tên tệp theo mẫu{' '}
                <i>Mã nhiệm vụ_Số ký hiệu_ngày.tháng.năm</i> (ví dụ NV-BT-146_KH
                21-KH-UBND_21.10.2026.pdf) để hệ thống tính lại theo ngày văn bản; các nhiệm vụ trễ
                hạn được liệt kê ở mục Đã hoàn thành bên dưới.
              </p>
              {treKhac > 0 && (
                <p className="ghi" style={{ marginTop: '6px' }}>
                  {d.tre.length > 0 ? 'Ngoài ra còn ' : ''}
                  {treKhac} nhiệm vụ hoàn thành trễ hạn theo kết quả rà soát ngày 27/11/2026 chưa xác
                  định được mã nhiệm vụ – đề nghị đơn vị đối chiếu, bổ sung văn bản minh chứng có ghi số,
                  ngày ban hành.
                </p>
              )}
            </div>
          )}

          <div className="xh-ct">
            <div>
              <h3>
                Đã hoàn thành: {xong} nhiệm vụ
                {r.ht_tre ? ` (trong đó trễ hạn ${r.ht_tre})` : ''}
              </h3>
              {xong ? (
                <>
                  {renderTaskList(r.xa, d.tre, d.codes, 1, badgeTre)}
                  {renderTaskList(r.xa, d.ht, d.codes, d.tre.length + 1)}
                </>
              ) : (
                <p className="ghi">Không có</p>
              )}
            </div>

            <div>
              <h3>
                Chưa hoàn thành: {chua} nhiệm vụ
                {d.qh.length > 0 ? (
                  <>
                    {' '}
                    (trong đó <span style={{ color: '#cf222e' }}>quá hạn {d.qh.length}</span>)
                  </>
                ) : null}
              </h3>
              {chua ? (
                <>
                  {renderTaskList(r.xa, d.qh, d.codes, 1, badgeQH, 'xh-qh')}
                  {renderTaskList(r.xa, d.dth, d.codes, d.qh.length + 1)}
                </>
              ) : (
                <p className="ghi">Không có</p>
              )}
            </div>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <section id={sectionId}>
      <div className="panel">
        <header>
          <h2>{title}</h2>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            {driveRootUrl ? (
              <a
                href={driveRootUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn nho"
                style={{ textDecoration: 'none' }}
              >
                Mở Drive minh chứng
              </a>
            ) : null}
            {canManageDrive && hasDriveToken && onSyncDriveNow ? (
              <button
                type="button"
                className="btn nho chinh"
                disabled={isSyncingDrive}
                onClick={onSyncDriveNow}
              >
                {isSyncingDrive ? 'Đang đồng bộ…' : 'Đồng bộ Drive'}
              </button>
            ) : canManageDrive && !hasDriveToken && onConnectDrive ? (
              <button
                type="button"
                className="btn nho chinh"
                disabled={isConnectingDrive || isSyncingDrive}
                onClick={onConnectDrive}
              >
                {isConnectingDrive || isSyncingDrive
                  ? 'Đang kết nối Drive…'
                  : 'Kết nối & đồng bộ Drive'}
              </button>
            ) : canSyncDrive && onSyncDriveNow ? (
              <button
                type="button"
                className="btn nho chinh"
                disabled={isSyncingDrive}
                onClick={onSyncDriveNow}
              >
                {isSyncingDrive ? 'Đang đồng bộ…' : 'Đồng bộ Drive'}
              </button>
            ) : null}
            {canManageDrive && onOpenDriveConfig ? (
              <button
                type="button"
                className="btn nho"
                onClick={onOpenDriveConfig}
              >
                Quản lý liên kết Drive
              </button>
            ) : null}
            <span className="chuthich" id="xh-moc">
              {data
                ? `${data.moc ? `Số liệu đến ${data.moc} · ` : ''}${filteredRows.length}/${data.rows.length} đơn vị · Liên kết Drive: ${linkedUnitsCount}/${data.rows.length}`
                : 'Đang tải…'}
            </span>
          </div>
        </header>
        <div className="than">
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
            <input
              type="search"
              id="xh-q"
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              style={{ flex: '1 1 220px', minWidth: 0, width: 'auto' }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              id="xh-loai"
              aria-label="Khối đơn vị"
              style={{ flex: '0 0 auto', width: 'auto' }}
              value={loai}
              onChange={(e) => setLoai(e.target.value)}
            >
              <option value="">Tất cả</option>
              {loaiOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div className="cuon">
            <table className="tk" id="xh-bang" ref={tableRef}>
              <thead>
                <tr>
                  <th>Hạng</th>
                  <th style={{ textAlign: 'left' }}>{unitColumnLabel}</th>
                  <th style={{ textAlign: 'left' }}>Minh chứng Drive</th>
                  <th>Được giao</th>
                  <th>Đã hoàn thành</th>
                  <th>Trong đó trễ hạn</th>
                  <th>Đang thực hiện</th>
                  <th>Quá hạn</th>
                  <th>Tỷ lệ</th>
                  <th title="Điểm = tỷ lệ hoàn thành − điểm trừ trễ hạn (2 + số ngày trễ ÷ 10 mỗi nhiệm vụ) − điểm trừ quá hạn (3 + số ngày quá hạn ÷ 10 mỗi nhiệm vụ)">
                    Điểm
                  </th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                      {data ? emptyMessage : 'Đang tải…'}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((r) => {
                    const isOpen = expandedXa === r.xa;
                    const mau = MAU(r);
                    const mp = findMappingForUnit(r.xa);
                    return (
                      <Fragment key={r.xa}>
                        <tr>
                          <td style={{ textAlign: 'right', minWidth: 0 }}>{r.hang}</td>
                          <td style={{ textAlign: 'left' }}>
                            <span
                              className="xh-cham"
                              style={{ background: mau }}
                              title={XEP_LOAI_NHAN(r)}
                            />
                            {r.xa}
                          </td>
                          <td style={{ textAlign: 'left', minWidth: '150px' }}>
                            <div
                              style={{
                                display: 'flex',
                                gap: '6px',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                              }}
                            >
                              {mp && mp.folderUrl ? (
                                <a
                                  href={mp.folderUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="lienket"
                                  style={{ fontSize: '12.5px', fontWeight: 600 }}
                                  title={`Mở thư mục Drive: ${mp.folderName || r.xa}`}
                                >
                                  {mp.fileCount > 0 ? `Mở Drive (${mp.fileCount} tệp)` : 'Mở Drive'}
                                </a>
                              ) : (
                                <span style={{ color: 'var(--ink-3)', fontSize: '12.5px' }}>
                                  Chưa liên kết
                                </span>
                              )}
                              {canManageDrive && onChangeUnitOverride && (
                                <button
                                  type="button"
                                  className="btn nho"
                                  style={{ padding: '2px 7px', fontSize: '11.5px' }}
                                  onClick={() => openDriveEditor(r.xa, mp)}
                                >
                                  {editingDriveUnit === r.xa
                                    ? 'Đóng'
                                    : mp?.folderUrl
                                      ? 'Sửa'
                                      : 'Liên kết'}
                                </button>
                              )}
                            </div>
                            {renderInlineDriveEditor(r.xa, mp)}
                          </td>
                          <td>{r.giao}</td>
                          <td>{r.ht}</td>
                          <td
                            style={r.ht_tre ? { color: '#bf8700', fontWeight: 600 } : undefined}
                            title={
                              r.ht_tre
                                ? 'Tổng số ngày trễ (ngày văn bản minh chứng − thời hạn)'
                                : undefined
                            }
                          >
                            {r.ht_tre}
                            {r.ht_tre && r.tre_ngay ? (
                              <span style={{ fontWeight: 400, fontSize: '12px' }}>
                                {' '}
                                ({r.tre_ngay} ngày)
                              </span>
                            ) : null}
                          </td>
                          <td>{r.dth}</td>
                          <td
                            style={r.qh ? { color: '#cf222e', fontWeight: 600 } : undefined}
                            title={r.qh ? 'Tổng số ngày quá hạn tính đến ngày báo cáo' : undefined}
                          >
                            {r.qh}
                            {r.qh && r.qh_ngay ? (
                              <span style={{ fontWeight: 400, fontSize: '12px' }}>
                                {' '}
                                ({r.qh_ngay} ngày)
                              </span>
                            ) : null}
                          </td>
                          <td style={{ color: mau, fontWeight: 600 }}>
                            {FMT1(r.tl)}%
                          </td>
                          <td
                            style={{ fontWeight: 700 }}
                            title={
                              r.giao > 0
                                ? `Tỷ lệ ${FMT1(r.tl)}% − Trễ hạn ${FMT1(r.tru_tre ?? 0)}% − Quá hạn ${FMT1(r.tru_qh ?? 0)}% = ${FMT1(r.diem)}`
                                : undefined
                            }
                          >
                            {r.diem != null ? FMT1(r.diem) : ''}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn nho"
                              aria-expanded={isOpen}
                              onClick={() => setExpandedXa(isOpen ? '' : r.xa)}
                            >
                              {isOpen ? 'Ẩn' : 'Xem'}
                            </button>
                          </td>
                        </tr>
                        {isOpen && renderDetail(r)}
                      </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <p className="chuthich" style={{ marginTop: '10px' }}>
            Xếp hạng theo <b>Điểm</b> = tỷ lệ hoàn thành (%) − điểm trừ trễ hạn (%) − điểm trừ quá
            hạn (%), tính trên tổng số nhiệm vụ được giao: mỗi nhiệm vụ hoàn thành trễ hạn bị trừ (2
            + số ngày trễ ÷ 10) nhiệm vụ, số ngày trễ tính từ thời hạn đến ngày ban hành văn bản minh
            chứng; mỗi nhiệm vụ quá hạn bị trừ (3 + số ngày quá hạn tính đến ngày báo cáo ÷ 10) nhiệm
            vụ; điểm bằng nhau thì đơn vị ít nhiệm vụ quá hạn hơn, ít trễ hạn hơn, được giao nhiều nhiệm
            vụ hơn xếp trên; vẫn bằng nhau thì đồng hạng. Màu:{' '}
            <span className="xh-cham" style={{ background: '#1a7f37' }} /> xanh: hoàn thành từ 70% và
            quá hạn dưới 3 nhiệm vụ;{' '}
            <span className="xh-cham" style={{ background: '#d4a20b' }} /> vàng: từ 50% đến dưới 70%;{' '}
            <span className="xh-cham" style={{ background: '#cf222e' }} /> đỏ: dưới 50%. Bấm
            &quot;Xem&quot; để hiện nhiệm vụ đã hoàn thành, chưa hoàn thành của đơn vị.
          </p>
        </div>
      </div>
    </section>
  );
}
