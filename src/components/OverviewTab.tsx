import { useMemo, useState } from 'react';
import type {
  ListFilters,
  StatsGroupKey,
  StatusKey,
  Task,
  TaskHistoryItem,
  VanBanDoc,
} from '../types/mission';
import {
  CANH_BAO_NGAY,
  NGUON,
  NGUON_NGAN,
  TEN_DU,
  TEN_UBT,
  TT_LOC,
  TT_LOP,
  TT_TEN,
  donViCua,
  formatHistoryLabel,
  getDeltaInfo,
  gioVN,
  hopLeISO,
  isoHomNay,
  khoaVB,
  ngayVN,
  p2,
  phanLoai,
  phanLoaiTruoc,
  phanTram,
  sapHan,
  soNgay,
  tachDV,
  thuVN,
  tinhTrang,
  tipAttr,
} from '../utils/missionHelpers';

interface OverviewTabProps {
  tasks: Task[];
  vanbanMap: Record<string, VanBanDoc>;
  loaded: boolean;
  selectedNguon: string;
  onChangeNguon: (nguon: string) => void;
  onJumpToList: (overrides: Partial<ListFilters>) => void;
  onSelectTask: (id: string) => void;
  onOpenLog: () => void;
}

const STATS_TABS: Array<[StatsGroupKey, string]> = [
  ['nguon', 'Nguồn giao'],
  ['vanBan', 'Văn bản giao'],
  ['donVi', 'Đơn vị chủ trì'],
  ['linhVuc', 'Lĩnh vực'],
  ['dauMoi', 'Tên cơ quan đầu mối'],
];

export function OverviewTab({
  tasks,
  vanbanMap,
  loaded,
  selectedNguon,
  onChangeNguon,
  onJumpToList,
  onSelectTask,
  onOpenLog,
}: OverviewTabProps) {
  const [statsKey, setStatsKey] = useState<StatsGroupKey>('nguon');
  const [statsShowAll, setStatsShowAll] = useState(false);
  const [chartTableOpen, setChartTableOpen] = useState(false);

  const effectiveNguon = useMemo(() => {
    if (selectedNguon && loaded && !tasks.some((t) => t.nguon === selectedNguon)) {
      return '';
    }
    return selectedNguon;
  }, [selectedNguon, loaded, tasks]);

  const ds = useMemo(
    () => tasks.filter((t) => !effectiveNguon || t.nguon === effectiveNguon),
    [tasks, effectiveNguon]
  );

  const locScope = (): Partial<ListFilters> =>
    effectiveNguon ? { nguon: effectiveNguon } : {};

  const c = useMemo(() => phanLoai(ds), [ds]);
  const cTruoc = useMemo(() => phanLoaiTruoc(ds), [ds]);

  const nguonCo = useMemo(
    () => NGUON.filter((n) => tasks.some((t) => t.nguon === n)),
    [tasks]
  );

  const soVB = useMemo(() => new Set(ds.map((t) => t.vanBan).filter(Boolean)).size, [ds]);

  const now = new Date();
  const canDonDoc = c.quahan + c.saphan;
  const heroMuc = !loaded ? '' : c.quahan ? 'crit' : c.saphan ? 'warn' : 'good';

  const ganNhat = useMemo(
    () =>
      ds
        .filter((t) => {
          const k = tinhTrang(t).k;
          return (k === 'saphan' || k === 'dang') && hopLeISO(t.han);
        })
        .sort(sapHan)[0],
    [ds]
  );

  const soGan = useMemo(
    () =>
      ganNhat
        ? ds.filter((t) => t.han === ganNhat.han && tinhTrang(t).k !== 'xong').length
        : 0,
    [ds, ganNhat]
  );

  const khongHan = useMemo(
    () => ds.filter((t) => !hopLeISO(t.han) && t.trangThai !== 'Đã hoàn thành').length,
    [ds]
  );

  const daPhanCongCount = useMemo(
    () => ds.filter((t) => (t.dauMoi || t.chuTriUB || '').trim()).length,
    [ds]
  );

  const daCoKetQuaCount = useMemo(
    () => ds.filter((t) => (t.ketQua || '').trim()).length,
    [ds]
  );

  const treHanCount = useMemo(
    () => ds.filter((t) => Boolean(tinhTrang(t).treHan)).length,
    [ds]
  );

  const overdueList = useMemo(
    () => ds.filter((t) => tinhTrang(t).k === 'quahan').sort(sapHan),
    [ds]
  );

  const upcomingList = useMemo(
    () => ds.filter((t) => tinhTrang(t).k === 'saphan').sort(sapHan),
    [ds]
  );

  // Đơn vị chủ trì có nhiệm vụ quá hạn, đến hạn
  const unitRows = useMemo(() => {
    const nhom = new Map<
      string,
      { quahan: number; saphan: number; ub: Map<string, { quahan: number; saphan: number }> }
    >();
    for (const t of ds) {
      const k = tinhTrang(t).k;
      if (k !== 'quahan' && k !== 'saphan') continue;
      const dvs = donViCua(t);
      for (const dv of dvs.length ? dvs : ['Chưa rõ đơn vị']) {
        let g = nhom.get(dv);
        if (!g) {
          g = { quahan: 0, saphan: 0, ub: new Map() };
          nhom.set(dv, g);
        }
        g[k]++;
        if (dv === TEN_DU || dv === TEN_UBT) {
          for (const ch of tachDV(t.chuTriUB)) {
            let u = g.ub.get(ch);
            if (!u) {
              u = { quahan: 0, saphan: 0 };
              g.ub.set(ch, u);
            }
            u[k]++;
          }
        }
      }
    }
    return [...nhom].sort(
      (a, b) =>
        b[1].quahan - a[1].quahan ||
        b[1].saphan - a[1].saphan ||
        a[0].localeCompare(b[0], 'vi')
    );
  }, [ds]);

  // Hạn hoàn thành theo tháng
  const monthlyChart = useMemo(() => {
    const coHan = ds.filter((t) => hopLeISO(t.han));
    const nay = isoHomNay().slice(0, 7);
    const missingCount = ds.length - coHan.length;
    if (!coHan.length) {
      return { coHan, nay, missingCount, months: [], dem: {}, lon: 1, buoc: 1, dinh: 2, sau: 0 };
    }
    const thangCua = (t: Task) => t.han!.slice(0, 7);
    const cong = (ym: string, n: number) => {
      const d = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1);
      return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
    };
    const dau = coHan.reduce((a, t) => (thangCua(t) < a ? thangCua(t) : a), nay);
    const cuoi = coHan.reduce((a, t) => (thangCua(t) > a ? thangCua(t) : a), nay);
    const months: string[] = [];
    for (let ym = dau; ym <= cuoi && months.length < 18; ym = cong(ym, 1)) {
      months.push(ym);
    }
    const sau = coHan.filter((t) => thangCua(t) > months[months.length - 1]).length;
    const dem: Record<
      string,
      { quahan: number; saphan: number; dang: number; xong: number; tong: number }
    > = Object.fromEntries(
      months.map((ym) => [ym, { quahan: 0, saphan: 0, dang: 0, xong: 0, tong: 0 }])
    );
    for (const t of coHan) {
      const o = dem[thangCua(t)];
      if (o) {
        o[tinhTrang(t).k]++;
        o.tong++;
      }
    }
    const lon = Math.max(...months.map((ym) => dem[ym].tong), 1);
    const buoc =
      [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((b) => b * 2 >= lon * 1.12) ||
      Math.ceil((lon * 1.12) / 2);
    const dinh = buoc * 2;
    return { coHan, nay, missingCount, months, dem, lon, buoc, dinh, sau };
  }, [ds]);

  // Cập nhật gần đây
  const recentUpdates = useMemo(() => {
    const moi: Array<{ t: Task; h: TaskHistoryItem }> = [];
    for (const t of ds) {
      for (const h of Array.isArray(t.lichSu) ? t.lichSu : []) {
        moi.push({ t, h });
      }
    }
    moi.sort((a, b) => (b.h.luc || '').localeCompare(a.h.luc || ''));
    return moi.slice(0, 4);
  }, [ds]);

  // Thống kê nhiệm vụ
  const statsData = useMemo(() => {
    const nhom = new Map<string, Task[]>();
    for (const t of ds) {
      const v =
        String(t[statsKey] || '').trim() ||
        (statsKey === 'dauMoi' ? 'Chưa phân công' : 'Chưa ghi');
      const arr = nhom.get(v);
      if (arr) arr.push(t);
      else nhom.set(v, [t]);
    }
    const hang = [...nhom].map(([ten, list]) => ({ ten, c: phanLoai(list) }));
    if (statsKey === 'nguon') {
      hang.sort(
        (a, b) => ((NGUON.indexOf(a.ten) + 99) % 99) - ((NGUON.indexOf(b.ten) + 99) % 99)
      );
    } else if (statsKey === 'vanBan') {
      hang.sort(
        (a, b) =>
          ((vanbanMap[khoaVB(b.ten)] || {}).ngay || '').localeCompare(
            (vanbanMap[khoaVB(a.ten)] || {}).ngay || ''
          ) || a.ten.localeCompare(b.ten, 'vi')
      );
    } else {
      hang.sort((a, b) => b.c.tong - a.c.tong || a.ten.localeCompare(b.ten, 'vi'));
    }
    return hang;
  }, [ds, statsKey, vanbanMap]);

  const thuTu: StatusKey[] = ['quahan', 'saphan', 'dang', 'xong'];
  const chartOrder: StatusKey[] = ['xong', 'dang', 'saphan', 'quahan'];
  const chartHeight = 224;

  const ngayCuoiThang = (ym: string) => {
    const d = new Date(+ym.slice(0, 4), +ym.slice(5), 0);
    return `${ym}-${p2(d.getDate())}`;
  };
  const tenThang = (ym: string) => `Tháng ${ym.slice(5)}/${ym.slice(0, 4)}`;

  const renderDelta = (nay: number, truoc: number, k: string, chu?: string) => {
    const d = getDeltaInfo(nay, truoc, k, chu);
    return (
      <span className={d.cls} title={d.title}>
        {d.text}
      </span>
    );
  };

  const renderAttentionItem = (t: Task) => {
    const tt = tinhTrang(t);
    return (
      <li key={t.id}>
        <button type="button" onClick={() => onSelectTask(t.id)}>
          <span className="ngay">
            {ngayVN(t.han)}
            <small>{tt.k === 'quahan' ? tt.l : `${thuVN(t.han)}, ${tt.l.toLowerCase()}`}</small>
          </span>
          <span className="nd">
            <b className="num">{t.ma}</b> {t.noiDung}
          </span>
          <span className="dv">
            {[t.donVi || 'Chưa rõ đơn vị', t.chuTriUB && `chủ trì: ${t.chuTriUB}`]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </button>
      </li>
    );
  };

  const visibleStatsRows = !statsShowAll && statsData.length > 12 ? statsData.slice(0, 12) : statsData;
  const statsColName: Record<StatsGroupKey, string> = {
    nguon: 'Nguồn giao',
    vanBan: 'Văn bản giao',
    donVi: 'Đơn vị chủ trì',
    linhVuc: 'Lĩnh vực',
    dauMoi: 'Tên cơ quan đầu mối',
  };

  return (
    <section id="tab-tong-quan" className="tq">
      {(!loaded || tasks.length === 0) && (
        <div className="canhbao" id="canhbao" role="status">
          <span className="bieu" aria-hidden="true">
            !
          </span>
          <p id="canhbao-chu">
            {!loaded ? 'Đang tải danh sách nhiệm vụ…' : 'Chưa có nhiệm vụ nào.'}
          </p>
        </div>
      )}

      <div className="tq-dau">
        <div style={{ minWidth: 0 }}>
          <h2 className="tq-h">Tình hình thực hiện nhiệm vụ</h2>
          <p className="tq-phu" id="tq-phu">
            {loaded
              ? `Số liệu lúc ${p2(now.getHours())}:${p2(now.getMinutes())} ngày ${ngayVN(
                  isoHomNay()
                )} · ${ds.length} nhiệm vụ từ ${soVB} văn bản giao${
                  effectiveNguon ? ` · đang xem ${NGUON_NGAN[effectiveNguon] || effectiveNguon}` : ''
                }`
              : ''}
          </p>
        </div>

        <div className="tq-loc">
          <div className="chon" id="tq-nguon" role="group" aria-label="Xem số liệu theo nguồn giao">
            <button
              type="button"
              aria-pressed={!effectiveNguon}
              onClick={() => onChangeNguon('')}
            >
              Tất cả
            </button>
            {nguonCo.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={effectiveNguon === n}
                onClick={() => onChangeNguon(n)}
              >
                {NGUON_NGAN[n] || n}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="tq-luoi">
        {/* C4 Hero: Cần đôn đốc */}
        <div className={`hero c4 ${heroMuc}`} id="tq-hero" aria-live="polite">
          <span className="nhan">Cần đôn đốc</span>
          <div className="hero-so">
            <b>{loaded ? canDonDoc : '…'}</b>
            <span>nhiệm vụ</span>
          </div>
          <p>
            {!loaded
              ? 'Đang tải…'
              : !ds.length
                ? 'Chưa có nhiệm vụ nào trong phạm vi đang xem.'
                : canDonDoc
                  ? `Chưa có kết quả hoàn thành và đã quá hạn hoặc sẽ đến hạn trong ${CANH_BAO_NGAY} ngày tới.`
                  : `Không có nhiệm vụ nào quá hạn hoặc đến hạn trong ${CANH_BAO_NGAY} ngày tới.`}
          </p>
          <div className="hero-muc">
            <button
              type="button"
              className="hang"
              onClick={() => onJumpToList({ ...locScope(), tt: 'quahan' })}
            >
              <i className="cham crit" />
              <span>
                Quá hạn
                {loaded ? renderDelta(c.quahan, cTruoc.quahan, 'quahan', '') : null}
              </span>
              <b>{c.quahan}</b>
              <span className="mui" aria-hidden="true">
                ›
              </span>
            </button>

            <button
              type="button"
              className="hang"
              onClick={() => onJumpToList({ ...locScope(), tt: 'saphan' })}
            >
              <i className="cham warn" />
              <span>
                Đến hạn trong {CANH_BAO_NGAY} ngày
                {loaded ? renderDelta(c.saphan, cTruoc.saphan, 'saphan', '') : null}
              </span>
              <b>{c.saphan}</b>
              <span className="mui" aria-hidden="true">
                ›
              </span>
            </button>

            {ganNhat && (
              <button
                type="button"
                className="hang"
                onClick={() =>
                  onJumpToList({ ...locScope(), tu: ganNhat.han, den: ganNhat.han })
                }
              >
                <i className="cham neutral" />
                <span>
                  Hạn gần nhất {ngayVN(ganNhat.han)}
                  <small>
                    {thuVN(ganNhat.han)},{' '}
                    {soNgay(ganNhat.han!) === 0
                      ? 'hôm nay'
                      : `còn ${soNgay(ganNhat.han!)} ngày`}
                  </small>
                </span>
                <b>{soGan}</b>
                <span className="mui" aria-hidden="true">
                  ›
                </span>
              </button>
            )}
          </div>
        </div>

        {/* C8: Toàn bộ nhiệm vụ */}
        <div className="panel toan c8">
          <header>
            <h2>Toàn bộ nhiệm vụ</h2>
            <span className="chuthich">Bấm vào từng ô để mở danh sách tương ứng</span>
          </header>
          <div className="than" id="tq-toan">
            <div className="tong">
              <b>{c.tong}</b>
              <span>
                nhiệm vụ · đã hoàn thành {c.xong} ({phanTram(c.xong, c.tong)}){' '}
                {loaded
                  ? renderDelta(
                      c.tong,
                      cTruoc.tong,
                      'tong',
                      c.tong - cTruoc.tong > 0 ? ' nhiệm vụ mới so với tuần trước' : undefined
                    )
                  : null}
              </span>
            </div>

            <div
              className={`phanbo${c.tong ? '' : ' rong'}`}
              role="img"
              aria-label={`Cơ cấu ${c.tong} nhiệm vụ: ${thuTu
                .map((k) => `${c[k]} ${TT_TEN[k].toLowerCase()}`)
                .join(', ')}`}
            >
              {thuTu
                .filter((k) => c[k] > 0)
                .map((k) => (
                  <i
                    key={k}
                    className={TT_LOP[k]}
                    style={{ flex: `${c[k]} 1 0` }}
                    data-tip={tipAttr(TT_TEN[k], [
                      [TT_LOP[k], 'Số nhiệm vụ', c[k]],
                      ['', 'Tỷ lệ', phanTram(c[k], c.tong)],
                    ])}
                  />
                ))}
            </div>

            <div className="kpi">
              {thuTu.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onJumpToList({ ...locScope(), tt: TT_LOC[k] })}
                >
                  <span className="ten">
                    <i className={`cham ${TT_LOP[k]}`} />
                    {TT_TEN[k]}
                  </span>
                  <span className="so">{c[k]}</span>
                  <span className="them">{phanTram(c[k], c.tong)} tổng số</span>
                  {loaded ? renderDelta(c[k], cTruoc[k], k) : null}
                </button>
              ))}
            </div>

            <div className="sukien">
              <span>
                <b>
                  {daPhanCongCount}/{c.tong}
                </b>{' '}
                đã có phân công cơ quan đầu mối
              </span>
              <span>
                <b>
                  {daCoKetQuaCount}/{c.tong}
                </b>{' '}
                đã có kết quả cập nhật{' '}
                {loaded ? renderDelta(daCoKetQuaCount, cTruoc.kq, 'kq') : null}
              </span>
              <span>
                <b>{khongHan}</b>{' '}
                <button
                  type="button"
                  onClick={() => onJumpToList({ ...locScope(), tt: 'khonghan' })}
                >
                  chưa có hạn cụ thể
                </button>
              </span>
              {treHanCount > 0 && (
                <span>
                  <b>{treHanCount}</b>{' '}
                  <button
                    type="button"
                    onClick={() => onJumpToList({ ...locScope(), tt: 'trehan' })}
                  >
                    hoàn thành trễ hạn
                  </button>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* C6: Quá hạn */}
        <div className="panel c6">
          <header>
            <h2>Quá hạn</h2>
            <span className="chuthich" id="qh-dem">
              {overdueList.length ? `${overdueList.length} nhiệm vụ` : ''}
            </span>
          </header>
          <div className="than">
            <ul className="muc" id="ds-quahan">
              {overdueList.length ? (
                <>
                  {overdueList.slice(0, 6).map(renderAttentionItem)}
                  {overdueList.length > 6 && (
                    <li>
                      <button
                        type="button"
                        style={{ display: 'block', color: 'var(--link)', fontWeight: 600 }}
                        onClick={() => onJumpToList({ ...locScope(), tt: 'quahan' })}
                      >
                        Xem tất cả {overdueList.length} nhiệm vụ
                      </button>
                    </li>
                  )}
                </>
              ) : (
                <li>
                  <p className="trong">
                    {loaded ? 'Không có nhiệm vụ quá hạn.' : 'Đang tải…'}
                  </p>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* C6: Đến hạn trong 7 ngày tới */}
        <div className="panel c6">
          <header>
            <h2>Đến hạn trong 7 ngày tới</h2>
            <span className="chuthich" id="sh-dem">
              {upcomingList.length ? `${upcomingList.length} nhiệm vụ` : ''}
            </span>
          </header>
          <div className="than">
            <ul className="muc" id="ds-saphan">
              {upcomingList.length ? (
                <>
                  {upcomingList.slice(0, 6).map(renderAttentionItem)}
                  {upcomingList.length > 6 && (
                    <li>
                      <button
                        type="button"
                        style={{ display: 'block', color: 'var(--link)', fontWeight: 600 }}
                        onClick={() => onJumpToList({ ...locScope(), tt: 'saphan' })}
                      >
                        Xem tất cả {upcomingList.length} nhiệm vụ
                      </button>
                    </li>
                  )}
                </>
              ) : (
                <li>
                  <p className="trong">
                    {loaded ? 'Không có nhiệm vụ nào đến hạn trong 7 ngày tới.' : 'Đang tải…'}
                  </p>
                </li>
              )}
            </ul>
          </div>
        </div>

        {/* C12: Đơn vị chủ trì có nhiệm vụ quá hạn, đến hạn */}
        <div className="panel c12">
          <header>
            <h2>Đơn vị chủ trì có nhiệm vụ quá hạn, đến hạn</h2>
            <span className="chuthich" id="dv-dem">
              {unitRows.length
                ? `${unitRows.length} đơn vị · bấm vào số để mở danh sách`
                : 'Bấm vào số để mở danh sách nhiệm vụ tương ứng'}
            </span>
          </header>
          <div className="than">
            <div className="cuon">
              <table className="tk" id="tq-dv">
                <thead>
                  <tr>
                    <th>Đơn vị chủ trì</th>
                    <th>Quá hạn</th>
                    <th>Đến hạn 7 ngày</th>
                    <th>Cộng</th>
                  </tr>
                </thead>
                <tbody>
                  {unitRows.length ? (
                    <>
                      {unitRows.map(([ten, g]) => (
                        <tr key={ten}>
                          <td>
                            {ten}
                            {g.ub.size > 0 && (
                              <small>
                                Phân công chủ trì:{' '}
                                {[...g.ub]
                                  .sort(
                                    (a, b) =>
                                      b[1].quahan + b[1].saphan - (a[1].quahan + a[1].saphan)
                                  )
                                  .map(
                                    ([ch, u]) =>
                                      `${ch} (${[
                                        u.quahan && `${u.quahan} quá hạn`,
                                        u.saphan && `${u.saphan} đến hạn`,
                                      ]
                                        .filter(Boolean)
                                        .join(', ')})`
                                  )
                                  .join('; ')}
                              </small>
                            )}
                          </td>
                          <td>
                            {g.quahan ? (
                              <button
                                type="button"
                                className="lienket"
                                style={{ fontWeight: 700, color: 'var(--st-crit)' }}
                                onClick={() =>
                                  onJumpToList({
                                    ...locScope(),
                                    q: `Đơn vị: ${ten}`,
                                    tt: 'quahan',
                                  })
                                }
                              >
                                {g.quahan}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--ink-3)' }}>0</span>
                            )}
                          </td>
                          <td>
                            {g.saphan ? (
                              <button
                                type="button"
                                className="lienket"
                                style={{ fontWeight: 700, color: 'var(--st-warn)' }}
                                onClick={() =>
                                  onJumpToList({
                                    ...locScope(),
                                    q: `Đơn vị: ${ten}`,
                                    tt: 'saphan',
                                  })
                                }
                              >
                                {g.saphan}
                              </button>
                            ) : (
                              <span style={{ color: 'var(--ink-3)' }}>0</span>
                            )}
                          </td>
                          <td>
                            <b>{g.quahan + g.saphan}</b>
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td>
                          <b>Tổng số nhiệm vụ</b>
                          <small>
                            Một nhiệm vụ do nhiều đơn vị cùng chủ trì được tính cho từng đơn vị
                          </small>
                        </td>
                        <td>
                          <b>{overdueList.length}</b>
                        </td>
                        <td>
                          <b>{upcomingList.length}</b>
                        </td>
                        <td>
                          <b>{overdueList.length + upcomingList.length}</b>
                        </td>
                      </tr>
                    </>
                  ) : (
                    <tr>
                      <td colSpan={4} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                        {loaded
                          ? 'Không có đơn vị nào có nhiệm vụ quá hạn hoặc đến hạn trong 7 ngày tới.'
                          : 'Đang tải…'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* C8: Hạn hoàn thành theo tháng */}
        <div className="panel c8">
          <header>
            <h2>Hạn hoàn thành theo tháng</h2>
            <span className="chuthich">
              Số nhiệm vụ đến hạn trong từng tháng; bấm vào cột để mở danh sách của tháng đó
            </span>
          </header>
          <div className="than">
            <div className="chugiai" style={{ marginTop: 0 }}>
              <span>
                <i className="cham crit" />
                Quá hạn
              </span>
              <span>
                <i className="cham warn" />
                Đến hạn trong 7 ngày
              </span>
              <span>
                <i className="cham neutral" />
                Trong hạn
              </span>
              <span>
                <i className="cham good" />
                Đã hoàn thành
              </span>
            </div>

            <div className="bd-cuon">
              <div className="bd" id="tq-bd">
                {monthlyChart.months.length > 0 ? (
                  <>
                    <div className="bd-truc" aria-hidden="true">
                      {[0, monthlyChart.buoc, monthlyChart.dinh].map((v) => (
                        <span key={v} style={{ bottom: `${(v / monthlyChart.dinh) * 100}%` }}>
                          {v}
                        </span>
                      ))}
                    </div>
                    <div className="bd-ve">
                      {[0, monthlyChart.buoc, monthlyChart.dinh].map((v) => (
                        <i key={v} style={{ bottom: `${(v / monthlyChart.dinh) * 100}%` }} />
                      ))}
                      <div className="bd-cot">
                        {monthlyChart.months.map((ym) => {
                          const o = monthlyChart.dem[ym];
                          const h = Math.round((o.tong / monthlyChart.dinh) * chartHeight);
                          const showLabel =
                            o.tong > 0 && (o.tong === monthlyChart.lon || ym === monthlyChart.nay);
                          const labelTip = tipAttr(
                            tenThang(ym),
                            thuTu
                              .filter((k) => o[k] > 0)
                              .map((k) => [TT_LOP[k], TT_TEN[k], o[k]]),
                            o.tong ? `${o.tong} nhiệm vụ đến hạn` : 'Không có nhiệm vụ đến hạn'
                          );
                          return (
                            <button
                              key={ym}
                              type="button"
                              className="bcot"
                              aria-label={`${tenThang(ym)}: ${o.tong} nhiệm vụ đến hạn, ${thuTu
                                .map((k) => `${o[k]} ${TT_TEN[k].toLowerCase()}`)
                                .join(', ')}`}
                              data-tip={labelTip}
                              onClick={() =>
                                onJumpToList({
                                  ...locScope(),
                                  tu: `${ym}-01`,
                                  den: ngayCuoiThang(ym),
                                })
                              }
                            >
                              {showLabel ? <span className="gt">{o.tong}</span> : null}
                              {o.tong > 0 ? (
                                <span
                                  className="chong"
                                  style={{ height: `${Math.max(h, 3)}px` }}
                                >
                                  {chartOrder
                                    .filter((k) => o[k] > 0)
                                    .map((k) => (
                                      <i
                                        key={k}
                                        className={TT_LOP[k]}
                                        style={{ flex: `${o[k]} 1 0` }}
                                      />
                                    ))}
                                </span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="bd-nhan" aria-hidden="true">
                      {monthlyChart.months.map((ym, i) => (
                        <span key={ym} className={ym === monthlyChart.nay ? 'nay' : undefined}>
                          T{+ym.slice(5)}
                          <small>{i === 0 || ym.slice(5) === '01' ? ym.slice(0, 4) : ''}</small>
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="trong" style={{ gridColumn: '1 / -1' }}>
                    {loaded
                      ? 'Chưa có nhiệm vụ nào có hạn cụ thể trong phạm vi đang xem.'
                      : 'Đang tải…'}
                  </p>
                )}
              </div>
            </div>

            <div className="bd-chan">
              <span id="tq-bd-ghichu">
                {loaded && monthlyChart.missingCount > 0
                  ? `${monthlyChart.missingCount} nhiệm vụ chưa có hạn cụ thể không nằm trên biểu đồ.`
                  : ''}
                {monthlyChart.sau > 0
                  ? `${monthlyChart.missingCount ? ' ' : ''}${monthlyChart.sau} nhiệm vụ có hạn sau tháng ${monthlyChart.months[
                      monthlyChart.months.length - 1
                    ].slice(5)}/${monthlyChart.months[monthlyChart.months.length - 1].slice(
                      0,
                      4
                    )} chưa hiện trên biểu đồ.`
                  : ''}
              </span>
              {monthlyChart.months.length > 0 && (
                <button
                  type="button"
                  className="lienket day-phai"
                  id="tq-bd-nut"
                  aria-expanded={chartTableOpen}
                  aria-controls="tq-bd-bang"
                  style={{ marginLeft: 'auto' }}
                  onClick={() => setChartTableOpen((v) => !v)}
                >
                  {chartTableOpen ? 'Ẩn bảng số liệu' : 'Xem bảng số liệu'}
                </button>
              )}
            </div>

            {chartTableOpen && monthlyChart.months.length > 0 && (
              <div className="cuon" id="tq-bd-bang">
                <table className="bd-bang">
                  <thead>
                    <tr>
                      <th>Tháng</th>
                      <th>Đến hạn</th>
                      <th>Quá hạn</th>
                      <th>Đến hạn 7 ngày</th>
                      <th>Trong hạn</th>
                      <th>Đã hoàn thành</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyChart.months
                      .filter((ym) => monthlyChart.dem[ym].tong > 0)
                      .map((ym) => {
                        const o = monthlyChart.dem[ym];
                        return (
                          <tr key={ym}>
                            <td>
                              {ym.slice(5)}/{ym.slice(0, 4)}
                            </td>
                            <td>
                              <b>{o.tong}</b>
                            </td>
                            <td>{o.quahan}</td>
                            <td>{o.saphan}</td>
                            <td>{o.dang}</td>
                            <td>{o.xong}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* C4: Cập nhật gần đây */}
        <div className="panel moi c4">
          <header>
            <h2>Cập nhật gần đây</h2>
            <button type="button" className="lienket day-phai" id="tq-nk" onClick={onOpenLog}>
              Xem nhật ký
            </button>
          </header>
          <div className="than">
            <ol id="tq-moi">
              {recentUpdates.length > 0 ? (
                recentUpdates.map(({ t, h }, idx) => {
                  const info = formatHistoryLabel(h);
                  return (
                    <li key={`${t.id}-${idx}`}>
                      <div className="dong1">
                        <button
                          type="button"
                          className="ma"
                          onClick={() => onSelectTask(t.id)}
                        >
                          {t.ma}
                        </button>
                        <time>{gioVN(h.luc)}</time>
                      </div>
                      <p>{h.nd || t.ketQua || t.noiDung}</p>
                      <div className="tthai">
                        <span className={`pill ${info.xong ? 'xong' : 'dang'}`}>
                          <i className={`cham ${info.xong ? 'good' : 'neutral'}`} />
                          {info.label}
                        </span>
                        <span className="nguonvb">
                          {h.vb ? `theo ${h.vb}` : 'cập nhật thủ công'}
                        </span>
                      </div>
                    </li>
                  );
                })
              ) : (
                <li>
                  <p className="trong" style={{ padding: '4px 0' }}>
                    {loaded
                      ? 'Chưa có lần cập nhật kết quả nào trong phạm vi đang xem.'
                      : 'Đang tải…'}
                  </p>
                </li>
              )}
            </ol>
          </div>
        </div>

        {/* C12: Thống kê nhiệm vụ */}
        <div className="panel c12">
          <header>
            <h2>Thống kê nhiệm vụ</h2>
            <div className="chon" id="tk-chon" role="group" aria-label="Thống kê theo">
              {STATS_TABS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={statsKey === k}
                  onClick={() => {
                    setStatsKey(k);
                    setStatsShowAll(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </header>
          <div className="than">
            <div className="chugiai">
              <span>
                <i className="cham crit" />
                Quá hạn
              </span>
              <span>
                <i className="cham warn" />
                Đến hạn trong 7 ngày
              </span>
              <span>
                <i className="cham neutral" />
                Trong hạn
              </span>
              <span>
                <i className="cham good" />
                Đã hoàn thành
              </span>
            </div>

            <div className="cuon">
              <table className="tk" id="tk">
                <thead>
                  <tr>
                    <th>{statsColName[statsKey]}</th>
                    <th style={{ textAlign: 'left' }}>Cơ cấu</th>
                    <th>Tổng</th>
                    <th>Quá hạn</th>
                    <th>Đến hạn 7 ngày</th>
                    <th>Trong hạn</th>
                    <th>Hoàn thành</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleStatsRows.length > 0 ? (
                    visibleStatsRows.map((h) => {
                      const rowC = h.c;
                      const vb = statsKey === 'vanBan' ? vanbanMap[khoaVB(h.ten)] : null;
                      return (
                        <tr key={h.ten}>
                          <td>
                            <button
                              type="button"
                              className="lienket"
                              style={{
                                textDecoration: 'none',
                                color: 'var(--ink)',
                                textAlign: 'left',
                              }}
                              onClick={() =>
                                onJumpToList({
                                  ...locScope(),
                                  [statsKey]: h.ten === 'Chưa ghi' ? '' : h.ten,
                                })
                              }
                            >
                              {h.ten}
                            </button>
                            {vb?.trichYeu ? <small>{vb.trichYeu}</small> : null}
                          </td>
                          <td className="thanh">
                            <div
                              className="thanhchong"
                              role="img"
                              aria-label={`${h.ten}: ${rowC.quahan} quá hạn, ${rowC.saphan} đến hạn trong 7 ngày, ${rowC.dang} trong hạn, ${rowC.xong} hoàn thành`}
                            >
                              {thuTu
                                .filter((k) => rowC[k] > 0)
                                .map((k) => (
                                  <i
                                    key={k}
                                    className={TT_LOP[k]}
                                    style={{ flex: `${rowC[k]} 1 0` }}
                                    data-tip={tipAttr(TT_TEN[k], [
                                      [TT_LOP[k], 'Số nhiệm vụ', `${rowC[k]}/${rowC.tong}`],
                                    ])}
                                  />
                                ))}
                            </div>
                          </td>
                          <td>
                            <b>{rowC.tong}</b>
                          </td>
                          <td>{rowC.quahan}</td>
                          <td>{rowC.saphan}</td>
                          <td>{rowC.dang}</td>
                          <td>{rowC.xong}</td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'left', color: 'var(--ink-2)' }}>
                        {loaded ? 'Chưa có nhiệm vụ để thống kê.' : 'Đang tải…'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {statsData.length > 12 && (
              <p style={{ margin: '10px 0 0' }}>
                <button
                  type="button"
                  className="lienket"
                  id="tk-them"
                  onClick={() => setStatsShowAll((v) => !v)}
                >
                  {statsShowAll ? 'Thu gọn còn 12 dòng' : `Xem tất cả ${statsData.length} dòng`}
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
