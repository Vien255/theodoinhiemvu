import React from 'react';

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

const STAR_RAYS = 14;
const COMB_TICKS_INNER = 84;
const TANGENT_CIRCLES_INNER = 36;
const SAWTOOTH_COUNT = 48;
const LAC_BIRDS = 12;
const TANGENT_CIRCLES_OUTER = 56;
const COMB_TICKS_OUTER = 96;
const OUTER_WAVE_ARCS = 32;

function DongSonDrumSvg({ idPrefix }: { idPrefix: string }) {
  const starPath = React.useMemo(() => {
    const outerR = 114;
    const innerR = 44;
    const step = 360 / STAR_RAYS;
    let d = '';
    for (let i = 0; i < STAR_RAYS; i++) {
      const a0 = degToRad(i * step - step / 2);
      const aMid = degToRad(i * step);
      const a1 = degToRad(i * step + step / 2);
      const x0 = Math.cos(a0) * innerR;
      const y0 = Math.sin(a0) * innerR;
      const xm = Math.cos(aMid) * outerR;
      const ym = Math.sin(aMid) * outerR;
      const x1 = Math.cos(a1) * innerR;
      const y1 = Math.sin(a1) * innerR;
      d += i === 0 ? `M ${x0.toFixed(2)} ${y0.toFixed(2)} ` : `L ${x0.toFixed(2)} ${y0.toFixed(2)} `;
      d += `L ${xm.toFixed(2)} ${ym.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)} `;
    }
    return `${d}Z`;
  }, []);

  const interRayTriangles = React.useMemo(() => {
    const step = 360 / STAR_RAYS;
    return Array.from({ length: STAR_RAYS }, (_, i) => {
      const angle = i * step + step / 2;
      return angle;
    });
  }, []);

  const sawtoothPath = React.useMemo(() => {
    const rOuter = 208;
    const rInner = 186;
    const step = 360 / SAWTOOTH_COUNT;
    let d = '';
    for (let i = 0; i < SAWTOOTH_COUNT; i++) {
      const a0 = degToRad(i * step);
      const aMid = degToRad(i * step + step / 2);
      const x0 = Math.cos(a0) * rInner;
      const y0 = Math.sin(a0) * rInner;
      const xm = Math.cos(aMid) * rOuter;
      const ym = Math.sin(aMid) * rOuter;
      d += i === 0 ? `M ${x0.toFixed(2)} ${y0.toFixed(2)} ` : `L ${x0.toFixed(2)} ${y0.toFixed(2)} `;
      d += `L ${xm.toFixed(2)} ${ym.toFixed(2)} `;
    }
    return `${d}Z`;
  }, []);

  const outerSawtoothPath = React.useMemo(() => {
    const rOuter = 366;
    const rInner = 342;
    const count = 64;
    const step = 360 / count;
    let d = '';
    for (let i = 0; i < count; i++) {
      const a0 = degToRad(i * step);
      const aMid = degToRad(i * step + step / 2);
      const x0 = Math.cos(a0) * rInner;
      const y0 = Math.sin(a0) * rInner;
      const xm = Math.cos(aMid) * rOuter;
      const ym = Math.sin(aMid) * rOuter;
      d += i === 0 ? `M ${x0.toFixed(2)} ${y0.toFixed(2)} ` : `L ${x0.toFixed(2)} ${y0.toFixed(2)} `;
      d += `L ${xm.toFixed(2)} ${ym.toFixed(2)} `;
    }
    return `${d}Z`;
  }, []);

  return (
    <svg
      viewBox="-500 -500 1000 1000"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="dongson-svg"
    >
      <defs>
        <radialGradient id={`${idPrefix}-center-glow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="65%" stopColor="currentColor" stopOpacity="0.06" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Tâm mặt trời Đông Sơn 14 tia */}
      <circle cx="0" cy="0" r="118" fill={`url(#${idPrefix}-center-glow)`} />
      <circle cx="0" cy="0" r="32" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="0" cy="0" r="22" stroke="currentColor" strokeWidth="1.4" strokeDasharray="3 4" />
      <circle cx="0" cy="0" r="9" fill="currentColor" fillOpacity="0.45" />
      <path d={starPath} fill="currentColor" fillOpacity="0.24" stroke="currentColor" strokeWidth="1.8" />

      {/* Họa tiết chữ V giữa các tia mặt trời */}
      {interRayTriangles.map((angle, idx) => (
        <g key={`ray-${idx}`} transform={`rotate(${angle})`}>
          <path d="M -8 56 L 0 96 L 8 56" stroke="currentColor" strokeWidth="1.3" />
          <path d="M -4 68 L 0 86 L 4 68" stroke="currentColor" strokeWidth="1.1" />
          <circle cx="0" cy="105" r="2.2" fill="currentColor" />
        </g>
      ))}

      {/* Vành 1: Vạch lược hướng tâm */}
      <circle cx="0" cy="0" r="122" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="0" cy="0" r="144" stroke="currentColor" strokeWidth="1.8" />
      {Array.from({ length: COMB_TICKS_INNER }, (_, i) => {
        const a = degToRad((i * 360) / COMB_TICKS_INNER);
        const x1 = Math.cos(a) * 124;
        const y1 = Math.sin(a) * 124;
        const x2 = Math.cos(a) * 142;
        const y2 = Math.sin(a) * 142;
        return (
          <line
            key={`c1-${i}`}
            x1={x1.toFixed(2)}
            y1={y1.toFixed(2)}
            x2={x2.toFixed(2)}
            y2={y2.toFixed(2)}
            stroke="currentColor"
            strokeWidth="1.2"
          />
        );
      })}

      {/* Vành 2: Vòng tròn tiếp tuyến chấm tâm */}
      <circle cx="0" cy="0" r="178" stroke="currentColor" strokeWidth="1.8" />
      {Array.from({ length: TANGENT_CIRCLES_INNER }, (_, i) => {
        const angle = (i * 360) / TANGENT_CIRCLES_INNER;
        const a = degToRad(angle);
        const cx = Math.cos(a) * 161;
        const cy = Math.sin(a) * 161;
        return (
          <g key={`tc1-${i}`}>
            <circle cx={cx.toFixed(2)} cy={cy.toFixed(2)} r="9.5" stroke="currentColor" strokeWidth="1.25" />
            <circle cx={cx.toFixed(2)} cy={cy.toFixed(2)} r="2.3" fill="currentColor" />
          </g>
        );
      })}

      {/* Vành 3: Hoa văn răng cưa */}
      <circle cx="0" cy="0" r="184" stroke="currentColor" strokeWidth="1.4" />
      <path d={sawtoothPath} stroke="currentColor" strokeWidth="1.4" fill="currentColor" fillOpacity="0.09" />
      <circle cx="0" cy="0" r="212" stroke="currentColor" strokeWidth="2" />

      {/* Vành 4: Vành chim Lạc bay ngược chiều kim đồng hồ */}
      <circle cx="0" cy="0" r="218" stroke="currentColor" strokeWidth="1.2" strokeDasharray="4 6" />
      {Array.from({ length: LAC_BIRDS }, (_, i) => {
        const angle = i * (360 / LAC_BIRDS);
        return (
          <g key={`bird-${i}`} transform={`rotate(${angle}) translate(0, -254)`}>
            {/* Thân, mỏ dài và mào chim Lạc cách điệu */}
            <path
              d="M -30 4 C -20 1, -11 0, -3 2 L 15 -4 C 24 -7, 32 -5, 39 -7 C 31 -2, 23 1, 14 4 L 2 8 C -8 10, -18 9, -29 12 L -35 16 L -28 8 Z"
              fill="currentColor"
              fillOpacity="0.34"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            {/* Cánh chim sải */}
            <path
              d="M -6 2 C -10 -12, -4 -22, 6 -27 C 3 -17, 4 -9, 9 -1"
              fill="currentColor"
              fillOpacity="0.22"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            {/* Mào cong phía sau đầu */}
            <path d="M 14 -4 C 10 -12, 3 -17, -4 -17" stroke="currentColor" strokeWidth="1.2" />
            {/* Chấm mắt và tiết tấu phụ */}
            <circle cx="19" cy="-4" r="1.4" fill="currentColor" />
            <circle cx="-38" cy="2" r="2" stroke="currentColor" strokeWidth="1.1" />
          </g>
        );
      })}
      <circle cx="0" cy="0" r="290" stroke="currentColor" strokeWidth="2" />

      {/* Vành 5: Vòng tròn chấm tâm ngoài */}
      <circle cx="0" cy="0" r="296" stroke="currentColor" strokeWidth="1.3" />
      {Array.from({ length: TANGENT_CIRCLES_OUTER }, (_, i) => {
        const a = degToRad((i * 360) / TANGENT_CIRCLES_OUTER);
        const cx = Math.cos(a) * 314;
        const cy = Math.sin(a) * 314;
        return (
          <g key={`tc2-${i}`}>
            <circle cx={cx.toFixed(2)} cy={cy.toFixed(2)} r="10.5" stroke="currentColor" strokeWidth="1.2" />
            <circle cx={cx.toFixed(2)} cy={cy.toFixed(2)} r="2.2" fill="currentColor" />
          </g>
        );
      })}
      <circle cx="0" cy="0" r="332" stroke="currentColor" strokeWidth="1.8" />

      {/* Vành 6: Răng cưa ngoài & vạch lược */}
      <path d={outerSawtoothPath} stroke="currentColor" strokeWidth="1.35" fill="currentColor" fillOpacity="0.08" />
      <circle cx="0" cy="0" r="372" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="0" cy="0" r="394" stroke="currentColor" strokeWidth="1.5" />
      {Array.from({ length: COMB_TICKS_OUTER }, (_, i) => {
        const a = degToRad((i * 360) / COMB_TICKS_OUTER);
        const x1 = Math.cos(a) * 374;
        const y1 = Math.sin(a) * 374;
        const x2 = Math.cos(a) * 392;
        const y2 = Math.sin(a) * 392;
        return (
          <line
            key={`c2-${i}`}
            x1={x1.toFixed(2)}
            y1={y1.toFixed(2)}
            x2={x2.toFixed(2)}
            y2={y2.toFixed(2)}
            stroke="currentColor"
            strokeWidth="1.2"
          />
        );
      })}

      {/* Vành 7: Đường sóng kỷ hà & viền ngoài thanh thoát */}
      {Array.from({ length: OUTER_WAVE_ARCS }, (_, i) => {
        const angle = (i * 360) / OUTER_WAVE_ARCS;
        return (
          <g key={`wave-${i}`} transform={`rotate(${angle})`}>
            <path d="M -22 -404 Q 0 -432 22 -404" stroke="currentColor" strokeWidth="1.3" />
            <path d="M -14 -404 Q 0 -421 14 -404" stroke="currentColor" strokeWidth="1.1" />
            <circle cx="0" cy="-435" r="2.2" fill="currentColor" fillOpacity="0.65" />
          </g>
        );
      })}
      <circle cx="0" cy="0" r="446" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="0" cy="0" r="460" stroke="currentColor" strokeWidth="1.3" strokeDasharray="6 6" />
      <circle cx="0" cy="0" r="474" stroke="currentColor" strokeWidth="2.2" />
      <circle cx="0" cy="0" r="490" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

export function DongSonBackdrop() {
  return (
    <div className="dongson-backdrop" aria-hidden="true">
      <div className="dongson-wash" />
      <div className="dongson-medallion dongson-medallion-center">
        <DongSonDrumSvg idPrefix="ds-center" />
      </div>
      <div className="dongson-medallion dongson-medallion-left">
        <DongSonDrumSvg idPrefix="ds-left" />
      </div>
      <div className="dongson-medallion dongson-medallion-right">
        <DongSonDrumSvg idPrefix="ds-right" />
      </div>
    </div>
  );
}
