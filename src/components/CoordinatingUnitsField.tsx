import { useMemo, useState } from 'react';
import { COLLECTIVE_UNIT_OPTIONS, boDau } from '../utils/missionHelpers';

interface CoordinatingUnitsFieldProps {
  value: string;
  editable: boolean;
  unitNames: string[];
  partyUnitNames?: string[];
  leadUnit?: string;
  onChange?: (next: string) => void;
  id?: string;
  className?: string;
  label?: string;
  emptyText?: string;
  readonlyEmptyText?: string;
  selectPlaceholder?: string;
  customPlaceholder?: string;
  disabledUnitRoleLabel?: string;
  required?: boolean;
}

export function parseCoordinatingUnits(raw?: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw || '').split(/[;\n]+/)) {
    const clean = part.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function formatCoordinatingUnits(units: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const unit of units) {
    const clean = unit.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out.join('; ');
}

export const parseUnitList = parseCoordinatingUnits;
export const formatUnitList = formatCoordinatingUnits;

export function CoordinatingUnitsField({
  value,
  editable,
  unitNames,
  partyUnitNames = [],
  leadUnit = '',
  onChange,
  id,
  className = 'o day',
  label = 'Đơn vị phối hợp',
  emptyText = 'Chưa chọn đơn vị phối hợp. Chọn từ danh sách, bấm "Chọn nhiều đơn vị…" hoặc nhập tên bên dưới.',
  readonlyEmptyText = 'Chưa có đơn vị phối hợp',
  selectPlaceholder = '-- + Chọn thêm đơn vị phối hợp --',
  customPlaceholder = 'Hoặc nhập thêm đơn vị khác (ngăn cách ;)...',
  disabledUnitRoleLabel = ' (Chủ trì)',
  required = false,
}: CoordinatingUnitsFieldProps) {
  const [customDraft, setCustomDraft] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');

  const selectedUnits = useMemo(() => parseCoordinatingUnits(value), [value]);
  const selectedKeySet = useMemo(
    () => new Set(selectedUnits.map((u) => u.toLowerCase())),
    [selectedUnits]
  );
  const leadKeySet = useMemo(
    () => new Set(parseCoordinatingUnits(leadUnit).map((u) => u.toLowerCase())),
    [leadUnit]
  );

  const unitGroups = useMemo(() => {
    const collective = [...COLLECTIVE_UNIT_OPTIONS];
    const commune = [...unitNames];
    const communeSet = new Set(commune.map((u) => u.toLowerCase()));
    const party = partyUnitNames.filter((p) => !communeSet.has(p.toLowerCase()));
    return [
      { label: 'Giao chung theo khối', items: collective },
      { label: 'Cơ quan, đơn vị cấp xã', items: commune },
      ...(party.length > 0 ? [{ label: 'Tổ chức cơ sở Đảng', items: party }] : []),
    ];
  }, [unitNames, partyUnitNames]);

  const addUnits = (candidates: string[]) => {
    if (!onChange) return;
    const next = [...selectedUnits];
    const keys = new Set(selectedKeySet);
    let changed = false;
    for (const raw of candidates) {
      for (const piece of parseCoordinatingUnits(raw)) {
        const key = piece.toLowerCase();
        if (keys.has(key)) continue;
        keys.add(key);
        next.push(piece);
        changed = true;
      }
    }
    if (changed) {
      onChange(formatCoordinatingUnits(next));
    }
  };

  const removeUnit = (target: string) => {
    if (!onChange) return;
    const targetKey = target.trim().toLowerCase();
    onChange(formatCoordinatingUnits(selectedUnits.filter((u) => u.toLowerCase() !== targetKey)));
  };

  const toggleUnit = (unit: string) => {
    const key = unit.trim().toLowerCase();
    if (selectedKeySet.has(key)) {
      removeUnit(unit);
    } else {
      addUnits([unit]);
    }
  };

  const commitCustomDraft = () => {
    const trimmed = customDraft.trim();
    if (!trimmed) return;
    addUnits([trimmed]);
    setCustomDraft('');
  };

  if (!editable) {
    return (
      <div className={className}>
        <span>
          {label}
          {selectedUnits.length > 0 ? ` (${selectedUnits.length} đơn vị)` : ''}
        </span>
        <div className="coord-readonly" id={id}>
          {selectedUnits.length > 0 ? (
            <div className="coord-chips">
              {selectedUnits.map((unit) => (
                <span key={unit} className="coord-chip is-readonly">
                  {unit}
                </span>
              ))}
            </div>
          ) : (
            <span className="chuthich">{readonlyEmptyText}</span>
          )}
        </div>
      </div>
    );
  }

  const normFilter = boDau(filterQuery.trim());

  return (
    <div className={className}>
      <div className="coord-head">
        <span>
          {label}
          {required ? ' *' : ''}
          {selectedUnits.length > 0 ? ` (${selectedUnits.length} đơn vị)` : ''}
        </span>
        <div className="coord-head-actions">
          <button
            type="button"
            className="btn nho"
            onClick={() => setPickerOpen((prev) => !prev)}
          >
            {pickerOpen ? 'Đóng chọn nhanh' : 'Chọn nhiều đơn vị…'}
          </button>
          {selectedUnits.length > 0 ? (
            <button
              type="button"
              className="btn nho"
              onClick={() => onChange?.('')}
            >
              Xóa hết
            </button>
          ) : null}
        </div>
      </div>

      <div className="coord-box">
        {selectedUnits.length > 0 ? (
          <div className="coord-chips">
            {selectedUnits.map((unit) => (
              <span key={unit} className="coord-chip">
                <span>{unit}</span>
                <button
                  type="button"
                  className="coord-chip-remove"
                  onClick={() => removeUnit(unit)}
                  aria-label={`Bỏ ${label.toLowerCase()} ${unit}`}
                  title={`Bỏ ${unit}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : (
          <div className="chuthich">{emptyText}</div>
        )}

        <div className="coord-add-row">
          <select
            id={id}
            aria-label={`Chọn thêm ${label.toLowerCase()}`}
            value=""
            onChange={(e) => {
              if (e.target.value) {
                addUnits([e.target.value]);
              }
            }}
          >
            <option value="">{selectPlaceholder}</option>
            {unitGroups.map((group) => {
              const available = group.items.filter((u) => {
                const k = u.toLowerCase();
                return !leadKeySet.has(k) && !selectedKeySet.has(k);
              });
              if (available.length === 0) return null;
              return (
                <optgroup key={group.label} label={group.label}>
                  {available.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>

          <div className="coord-custom-wrap">
            <input
              type="text"
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitCustomDraft();
                }
              }}
              onBlur={commitCustomDraft}
              placeholder={customPlaceholder}
              aria-label={`Nhập thêm ${label.toLowerCase()} khác`}
            />
            <button
              type="button"
              className="btn nho"
              onClick={commitCustomDraft}
              disabled={!customDraft.trim()}
            >
              + Thêm
            </button>
          </div>
        </div>

        {pickerOpen ? (
          <div className="coord-picker">
            <input
              type="search"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Tìm nhanh đơn vị để tích chọn..."
              aria-label="Lọc danh sách đơn vị phối hợp"
            />
            <div className="coord-picker-groups">
              {unitGroups.map((group) => {
                const items = group.items.filter(
                  (u) => !normFilter || boDau(u).includes(normFilter)
                );
                if (items.length === 0) return null;
                return (
                  <div key={group.label} className="coord-picker-group">
                    <div className="coord-picker-title">{group.label}</div>
                    <div className="coord-picker-grid">
                      {items.map((u) => {
                        const key = u.toLowerCase();
                        const isLead = leadKeySet.has(key);
                        const checked = selectedKeySet.has(key);
                        return (
                          <label
                            key={u}
                            className={`coord-picker-item${checked ? ' is-checked' : ''}${
                              isLead ? ' is-disabled' : ''
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isLead}
                              onChange={() => toggleUnit(u)}
                            />
                            <span>
                              {u}
                              {isLead ? disabledUnitRoleLabel : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
