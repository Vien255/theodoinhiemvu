import type {
  LeadershipAssignment,
  LeadershipRole,
  LeadershipTitle,
  TaskWeight,
} from '../types/mission';
import {
  LEADERSHIP_ROLE_LABELS,
  TASK_WEIGHT_OPTIONS,
  THUONG_TRUC_LEADERS,
  normalizeTaskWeight,
  suggestLeadershipForTask,
} from '../utils/missionHelpers';

interface LeadershipAssignmentFieldProps {
  assignments: LeadershipAssignment[];
  trongSo?: number;
  linhVuc?: string;
  donVi?: string;
  nguon?: string;
  editable: boolean;
  isAutoSuggested?: boolean;
  onChangeAssignments?: (next: LeadershipAssignment[]) => void;
  onChangeTrongSo?: (next: TaskWeight) => void;
  onApplyAutoSuggestion?: () => void;
}

export function LeadershipAssignmentField({
  assignments,
  trongSo,
  linhVuc,
  donVi,
  nguon,
  editable,
  isAutoSuggested = false,
  onChangeAssignments,
  onChangeTrongSo,
  onApplyAutoSuggestion,
}: LeadershipAssignmentFieldProps) {
  const suggestion = suggestLeadershipForTask({ linhVuc, donVi, nguon });
  const currentWeight = normalizeTaskWeight(trongSo);
  const weightOption =
    TASK_WEIGHT_OPTIONS.find((w) => w.value === currentWeight) || TASK_WEIGHT_OPTIONS[0];

  const assignmentMap = new Map<LeadershipTitle, LeadershipRole>();
  for (const item of assignments) {
    assignmentMap.set(item.chucDanh, item.vaiTro);
  }

  const toggleLeader = (title: LeadershipTitle) => {
    if (!onChangeAssignments) return;
    if (assignmentMap.has(title)) {
      onChangeAssignments(assignments.filter((a) => a.chucDanh !== title));
    } else {
      const defaultRole: LeadershipRole = assignments.some((a) => a.vaiTro === 'direct')
        ? 'monitor'
        : 'direct';
      onChangeAssignments([...assignments, { chucDanh: title, vaiTro: defaultRole }]);
    }
  };

  const changeLeaderRole = (title: LeadershipTitle, role: LeadershipRole) => {
    if (!onChangeAssignments) return;
    if (!assignmentMap.has(title)) {
      onChangeAssignments([...assignments, { chucDanh: title, vaiTro: role }]);
      return;
    }
    onChangeAssignments(
      assignments.map((a) => (a.chucDanh === title ? { ...a, vaiTro: role } : a))
    );
  };

  if (!editable) {
    return (
      <div className="o day">
        <span>Lãnh đạo phụ trách, Vai trò &amp; Trọng số</span>
        <div className="ld-assign-readonly">
          <div className="ld-readonly-row">
            <div className="ld-tags-wrap">
              {assignments.length > 0 ? (
                assignments.map((a) => (
                  <span
                    key={a.chucDanh}
                    className={`ld-tag ${a.vaiTro === 'direct' ? 'is-direct' : 'is-monitor'}`}
                  >
                    <b>{a.chucDanh}</b>
                    <span className="ld-tag-sep">·</span>
                    <span>{LEADERSHIP_ROLE_LABELS[a.vaiTro]}</span>
                  </span>
                ))
              ) : (
                <span className="chuthich">
                  Chưa gắn lãnh đạo phụ trách (gợi ý:{' '}
                  {suggestion.assignments
                    .map((a) => `${a.chucDanh} — ${LEADERSHIP_ROLE_LABELS[a.vaiTro]}`)
                    .join('; ')}
                  )
                </span>
              )}
            </div>
            <span className={`ld-weight-tag w-${currentWeight}`}>{weightOption.label}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="o day">
      <div className="ld-assign-head">
        <span>Lãnh đạo phụ trách &amp; Vai trò (Thường trực Đảng ủy)</span>
        <div className="ld-assign-head-actions">
          {isAutoSuggested ? (
            <span className="chuthich">Đang tự động gợi ý theo lĩnh vực / đơn vị</span>
          ) : null}
          {onApplyAutoSuggestion ? (
            <button
              type="button"
              className="btn nho"
              onClick={onApplyAutoSuggestion}
              title={suggestion.reason}
            >
              Áp dụng gợi ý tự động
            </button>
          ) : null}
        </div>
      </div>

      <div className="ld-assign-box">
        <div className="ld-assign-grid">
          {THUONG_TRUC_LEADERS.map((title) => {
            const checked = assignmentMap.has(title);
            const role = assignmentMap.get(title) || 'direct';
            return (
              <div key={title} className={`ld-assign-item${checked ? ' is-selected' : ''}`}>
                <label className="ld-assign-check">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleLeader(title)}
                  />
                  <span>{title}</span>
                </label>
                {checked ? (
                  <select
                    aria-label={`Vai trò của ${title}`}
                    value={role}
                    onChange={(e) => changeLeaderRole(title, e.target.value as LeadershipRole)}
                    className="ld-role-select"
                  >
                    <option value="direct">{LEADERSHIP_ROLE_LABELS.direct}</option>
                    <option value="monitor">{LEADERSHIP_ROLE_LABELS.monitor}</option>
                  </select>
                ) : (
                  <span className="ld-unselected-hint">Chưa gắn</span>
                )}
              </div>
            );
          })}
        </div>

        <div className="ld-assign-footer">
          <small className="chuthich">Gợi ý hệ thống: {suggestion.reason}</small>
          {onChangeTrongSo ? (
            <label className="ld-weight-field">
              <span>Trọng số nhiệm vụ</span>
              <select
                value={currentWeight}
                onChange={(e) => onChangeTrongSo(normalizeTaskWeight(e.target.value))}
              >
                {TASK_WEIGHT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>
    </div>
  );
}
