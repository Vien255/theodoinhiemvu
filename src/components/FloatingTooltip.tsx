import { useEffect, useRef, useState } from 'react';
import type { TooltipData } from '../types/mission';

export function FloatingTooltip() {
  const [tip, setTip] = useState<{ data: TooltipData; x: number; y: number } | null>(null);
  const elRef = useRef<HTMLDivElement>(null);
  const targetRef = useRef<Element | null>(null);

  useEffect(() => {
    const show = (target: Element, x: number, y: number) => {
      const raw = target.getAttribute('data-tip');
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as TooltipData;
        targetRef.current = target;
        setTip({ data: parsed, x, y });
      } catch {
        // ignore invalid json
      }
    };

    const hide = () => {
      targetRef.current = null;
      setTip(null);
    };

    const onPointerMove = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.('[data-tip]');
      if (target) {
        show(target, e.clientX, e.clientY);
      } else if (targetRef.current) {
        hide();
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.('[data-tip]');
      if (target) {
        const rect = target.getBoundingClientRect();
        show(target, rect.left + rect.width / 2, rect.top + Math.min(rect.height, 40));
      } else {
        hide();
      }
    };

    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('pointerleave', hide);

    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('pointerleave', hide);
    };
  }, []);

  if (!tip) return null;

  const vw = typeof document !== 'undefined' ? document.documentElement.clientWidth : 1200;
  const vh = typeof document !== 'undefined' ? document.documentElement.clientHeight : 800;
  const rect = elRef.current?.getBoundingClientRect();
  const w = rect?.width || 220;
  const h = rect?.height || 80;

  const left = Math.max(8, Math.min(tip.x + 14, vw - w - 8));
  const top = tip.y + 18 + h > vh ? Math.max(8, tip.y - h - 12) : tip.y + 18;

  return (
    <div
      ref={elRef}
      className="tip"
      role="tooltip"
      style={{ left: `${left}px`, top: `${top}px` }}
    >
      <b>{tip.data.t}</b>
      {(tip.data.r || []).map(([lop, ten, so], idx) => (
        <div key={idx}>
          <span>
            {lop ? <i className={`vach ${lop}`} /> : null}
            {ten}
          </span>
          <strong>{so}</strong>
        </div>
      ))}
      {tip.data.c ? <em>{tip.data.c}</em> : null}
    </div>
  );
}
