import type { StatusInfo } from '../types/mission';

interface StatusPillProps {
  status: StatusInfo;
}

export function StatusPill({ status }: StatusPillProps) {
  const pillClass = status.treHan ? 'saphan' : status.k;
  return (
    <span className={`pill ${pillClass}`}>
      <i className={`cham ${status.nhom}`} />
      {status.l}
    </span>
  );
}
