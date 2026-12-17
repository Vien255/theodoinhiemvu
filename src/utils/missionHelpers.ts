import type {
  DashboardCounts,
  DateFilterType,
  DriveEvidenceItem,
  LeadershipAssignment,
  LeadershipRole,
  LeadershipTitle,
  StatusInfo,
  StatusKey,
  Task,
  TaskHistoryItem,
  TaskWeight,
  TooltipData,
  VanBanDoc,
} from '../types/mission';

export const OVERVIEW_NGUON_MODES = [
  'Ban Thường vụ Tỉnh ủy',
  'Ban Thường vụ Đảng ủy',
  'Bí thư Đảng ủy',
  'Phó Bí thư Đảng ủy',
] as const;

export const NGUON = [
  'Ban Thường vụ Tỉnh ủy',
  'Ban Thường vụ Đảng ủy',
  'Bí thư Đảng ủy',
  'Phó Bí thư Đảng ủy',
  'Thường trực Đảng ủy',
  'Bí thư Tỉnh ủy',
  'Phó Bí thư Tỉnh ủy',
  'Thường trực Tỉnh ủy',
  'Ban Chấp hành Đảng bộ tỉnh',
  'Ban Tổ chức Tỉnh ủy',
  'Văn phòng Tỉnh ủy',
  'Ban Nội chính Tỉnh ủy',
];

export const NGUON_NGAN: Record<string, string> = {
  'Bí thư Đảng ủy': 'Bí thư Đảng ủy',
  'Phó Bí thư Đảng ủy': 'Phó Bí thư Đảng ủy',
  'Thường trực Đảng ủy': 'Thường trực Đảng ủy',
  'Ban Thường vụ Đảng ủy': 'Ban Thường vụ Đảng ủy',
  'Bí thư Tỉnh ủy': 'Bí thư Tỉnh ủy',
  'Phó Bí thư Tỉnh ủy': 'Phó Bí thư Tỉnh ủy',
  'Thường trực Tỉnh ủy': 'Thường trực Tỉnh ủy',
  'Ban Thường vụ Tỉnh ủy': 'Ban Thường vụ Tỉnh ủy',
  'Ban Chấp hành Đảng bộ tỉnh': 'Ban Chấp hành Đảng bộ tỉnh',
  'Ban Tổ chức Tỉnh ủy': 'Ban Tổ chức Tỉnh ủy',
  'Văn phòng Tỉnh ủy': 'Văn phòng Tỉnh ủy',
  'Ban Nội chính Tỉnh ủy': 'Ban Nội chính Tỉnh ủy',
};

export function canonicalNguon(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/uỷ/g, 'ủy')
    .replace(/UỶ/g, 'ỦY');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  const matched = NGUON.find((item) => item.toLowerCase() === lower);
  return matched || cleaned;
}

export const LINH_VUC = [
  'Xây dựng Đảng, kiểm tra, giám sát',
  'Kinh tế - xã hội',
  'Quốc phòng - An ninh',
  'Tổ chức - Cán bộ',
  'Giáo dục',
  'Hạ tầng - Giao thông',
  'Du lịch - Văn hóa',
  'Năng lượng',
  'Chuyển đổi số - CCHC',
  'Khu kinh tế - Đầu tư',
  'Tài chính - Ngân sách',
  'An ninh - Quốc phòng',
  'Đất đai - Môi trường',
  'Thanh tra - Tiếp dân',
  'Nông nghiệp - NTM',
  'Nước sạch',
  'Mặt trận - đoàn thể',
  'Y tế',
  'An sinh xã hội',
  'Đối ngoại',
];

export const CO_QUAN_DAU_MOI = [
  'Văn phòng HĐND và UBND',
  'Phòng Kinh tế',
  'Phòng Văn hóa - Xã hội',
  'Trung tâm PVHCC',
  'Ban Xây dựng Đảng',
  'Văn phòng Đảng ủy',
  'Ủy ban kiểm tra',
  'Đoàn TNCS Hồ Chí Minh xã',
  'Hội Phụ nữ',
  'Hội Cựu chiến binh',
  'Hội Nông dân',
  'Trạm Y tế',
  'Công an xã',
];

export const DEFAULT_COMMUNE_UNIT_DEFS: Array<{ xa: string; loai: string }> = [
  { xa: 'Ủy ban nhân dân xã', loai: 'Khối chính quyền' },
  { xa: 'Văn phòng HĐND và UBND', loai: 'Khối chính quyền' },
  { xa: 'Phòng Kinh tế', loai: 'Khối chính quyền' },
  { xa: 'Phòng Văn hóa - Xã hội', loai: 'Khối chính quyền' },
  { xa: 'Trung tâm PVHCC', loai: 'Khối chính quyền' },
  { xa: 'Ủy ban MTTQ Việt Nam xã', loai: 'Mặt trận - Đoàn thể' },
  { xa: 'Đoàn TNCS Hồ Chí Minh xã', loai: 'Mặt trận - Đoàn thể' },
  { xa: 'Hội Phụ nữ', loai: 'Mặt trận - Đoàn thể' },
  { xa: 'Hội Cựu chiến binh', loai: 'Mặt trận - Đoàn thể' },
  { xa: 'Hội Nông dân', loai: 'Mặt trận - Đoàn thể' },
  { xa: 'Văn phòng Đảng ủy', loai: 'Cơ quan tham mưu, giúp việc Đảng ủy' },
  { xa: 'Ban Xây dựng Đảng', loai: 'Cơ quan tham mưu, giúp việc Đảng ủy' },
  { xa: 'Ủy ban kiểm tra Đảng ủy', loai: 'Cơ quan tham mưu, giúp việc Đảng ủy' },
  { xa: 'Trạm Y tế', loai: 'Y tế - Lực lượng vũ trang' },
  { xa: 'Công an xã', loai: 'Y tế - Lực lượng vũ trang' },
];

export const DEFAULT_COMMUNE_UNIT_NAMES = DEFAULT_COMMUNE_UNIT_DEFS.map((u) => u.xa);

export const PARTY_ORG_DEFS: Array<{ xa: string; loai: string }> = [
  { xa: 'Chi bộ Thôn A Xóc - Cha Lỳ', loai: 'Chi bộ thôn' },
  { xa: 'Chi bộ Thôn Cuôi - Tri', loai: 'Chi bộ thôn' },
  { xa: 'Chi bộ Thôn Tà Rùng', loai: 'Chi bộ thôn' },
  { xa: 'Chi bộ Thôn Cù Bai', loai: 'Chi bộ thôn' },
  { xa: 'Chi bộ Trường Mầm non Hướng Lập', loai: 'Chi bộ trường học' },
  { xa: 'Chi bộ Trường Tiểu học và THCS Hướng Việt', loai: 'Chi bộ trường học' },
  { xa: 'Chi bộ Trường PTDT bán trú, Tiểu học và THCS Hướng Lập', loai: 'Chi bộ trường học' },
  { xa: 'Chi bộ Văn phòng Đảng ủy', loai: 'Chi bộ cơ quan Đảng, đoàn thể' },
  { xa: 'Chi bộ Ban Xây dựng Đảng', loai: 'Chi bộ cơ quan Đảng, đoàn thể' },
  { xa: 'Chi bộ Ủy ban kiểm tra Đảng ủy', loai: 'Chi bộ cơ quan Đảng, đoàn thể' },
  { xa: 'Chi bộ Ủy ban MTTQ Việt Nam xã', loai: 'Chi bộ cơ quan Đảng, đoàn thể' },
  { xa: 'Chi bộ Hội đồng nhân dân xã', loai: 'Chi bộ cơ quan chính quyền, y tế' },
  { xa: 'Chi bộ Văn phòng HĐND và UBND', loai: 'Chi bộ cơ quan chính quyền, y tế' },
  { xa: 'Chi bộ Phòng Văn hóa - Xã hội', loai: 'Chi bộ cơ quan chính quyền, y tế' },
  { xa: 'Chi bộ Phòng Kinh tế', loai: 'Chi bộ cơ quan chính quyền, y tế' },
  { xa: 'Chi bộ Trạm Y tế', loai: 'Chi bộ cơ quan chính quyền, y tế' },
  { xa: 'Chi bộ quân sự', loai: 'Chi bộ lực lượng vũ trang' },
  { xa: 'Đảng bộ Công an xã', loai: 'Chi bộ lực lượng vũ trang' },
];

export const PARTY_ORG_NAMES = PARTY_ORG_DEFS.map((u) => u.xa);

export const COLLECTIVE_PARTY_ORG_UNIT = 'Tổ chức cơ sở Đảng';
export const COLLECTIVE_PARTY_ADVISORY_UNIT = 'Các cơ quan tham mưu, giúp việc Đảng ủy xã';
export const COLLECTIVE_FRONT_MASS_ORG_UNIT =
  'Ủy ban MTTQ Việt Nam và các tổ chức chính trị - xã hội xã';
export const COLLECTIVE_UNIT_OPTIONS = [
  COLLECTIVE_PARTY_ORG_UNIT,
  COLLECTIVE_PARTY_ADVISORY_UNIT,
  COLLECTIVE_FRONT_MASS_ORG_UNIT,
] as const;

export const PARTY_ADVISORY_UNIT_NAMES = DEFAULT_COMMUNE_UNIT_DEFS
  .filter((u) => u.loai === 'Cơ quan tham mưu, giúp việc Đảng ủy')
  .map((u) => u.xa);

export const FRONT_MASS_ORG_UNIT_NAMES = DEFAULT_COMMUNE_UNIT_DEFS
  .filter((u) => u.loai === 'Mặt trận - Đoàn thể')
  .map((u) => u.xa);

export const THUONG_TRUC_LEADERS: LeadershipTitle[] = [
  'Bí thư Đảng ủy',
  'Phó Bí thư Thường trực',
  'Phó Bí thư, Chủ tịch UBND xã',
];

export const LEADERSHIP_ROLE_LABELS: Record<LeadershipRole, string> = {
  direct: 'Chỉ đạo trực tiếp',
  monitor: 'Phối hợp theo dõi',
};

export const TASK_WEIGHT_OPTIONS: Array<{
  value: TaskWeight;
  label: string;
  shortLabel: string;
}> = [
  { value: 1, label: 'Mức 1 · Thường xuyên (×1)', shortLabel: '×1' },
  { value: 2, label: 'Mức 2 · Trọng tâm (×2)', shortLabel: '×2' },
  { value: 3, label: 'Mức 3 · Đột xuất / Đặc biệt (×3)', shortLabel: '×3' },
];

export function normalizeTaskWeight(raw: unknown): TaskWeight {
  const n = Number(raw);
  if (n >= 3) return 3;
  if (n >= 2) return 2;
  return 1;
}

export function normalizeLeadershipTitle(raw: unknown): LeadershipTitle | null {
  const clean = String(raw || '')
    .trim()
    .toLowerCase();
  if (!clean) return null;
  if (clean.includes('phó bí thư thường trực') || clean.includes('pho bi thu thuong truc')) {
    return 'Phó Bí thư Thường trực';
  }
  if (
    clean.includes('chủ tịch ubnd') ||
    clean.includes('chu tich ubnd') ||
    clean === 'phó bí thư' ||
    clean === 'pho bi thu' ||
    clean.includes('phó bí thư đảng ủy') ||
    clean.includes('pho bi thu dang uy')
  ) {
    return 'Phó Bí thư, Chủ tịch UBND xã';
  }
  if (clean === 'bí thư' || clean === 'bi thu' || clean.includes('bí thư đảng ủy')) {
    return 'Bí thư Đảng ủy';
  }
  return null;
}

export function normalizeLeadershipAssignments(raw: unknown): LeadershipAssignment[] {
  if (!Array.isArray(raw)) return [];
  const byTitle = new Map<LeadershipTitle, LeadershipAssignment>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const title = normalizeLeadershipTitle(obj.chucDanh);
    if (!title) continue;
    const vaiTro: LeadershipRole = obj.vaiTro === 'monitor' ? 'monitor' : 'direct';
    const existing = byTitle.get(title);
    if (!existing) {
      byTitle.set(title, { chucDanh: title, vaiTro });
    } else if (existing.vaiTro === 'monitor' && vaiTro === 'direct') {
      byTitle.set(title, { chucDanh: title, vaiTro: 'direct' });
    }
  }
  return [...byTitle.values()];
}

export function formatLeadershipSummary(assignments?: LeadershipAssignment[]): string {
  const normalized = normalizeLeadershipAssignments(assignments);
  if (!normalized.length) return '';
  return normalized
    .map((a) => `${a.chucDanh} (${LEADERSHIP_ROLE_LABELS[a.vaiTro]})`)
    .join('; ');
}

export function getTaskChairLeaders(t: Pick<Task, 'lanhDaoPhuTrach' | 'nguon'>): LeadershipTitle[] {
  const assigned = normalizeLeadershipAssignments(t.lanhDaoPhuTrach);
  const direct = assigned.filter((a) => a.vaiTro === 'direct').map((a) => a.chucDanh);
  if (direct.length > 0) return direct;
  if (assigned.length === 0) {
    const fromNguon = normalizeLeadershipTitle(t.nguon);
    if (fromNguon) return [fromNguon];
  }
  return [];
}

export function getTaskMonitorLeaders(t: Pick<Task, 'lanhDaoPhuTrach'>): LeadershipTitle[] {
  return normalizeLeadershipAssignments(t.lanhDaoPhuTrach)
    .filter((a) => a.vaiTro === 'monitor')
    .map((a) => a.chucDanh);
}

const GOV_COMMUNE_UNIT_SET = new Set([
  'Ủy ban nhân dân xã',
  'Văn phòng HĐND và UBND',
  'Phòng Kinh tế',
  'Phòng Văn hóa - Xã hội',
  'Trung tâm PVHCC',
  'Trạm Y tế',
  'Chi bộ Văn phòng HĐND và UBND',
  'Chi bộ Phòng Văn hóa - Xã hội',
  'Chi bộ Phòng Kinh tế',
  'Chi bộ Trạm Y tế',
]);

const GOV_LINH_VUC_SET = new Set([
  'Kinh tế - xã hội',
  'Giáo dục',
  'Hạ tầng - Giao thông',
  'Du lịch - Văn hóa',
  'Năng lượng',
  'Chuyển đổi số - CCHC',
  'Khu kinh tế - Đầu tư',
  'Tài chính - Ngân sách',
  'Đất đai - Môi trường',
  'Nông nghiệp - NTM',
  'Nước sạch',
  'Y tế',
  'An sinh xã hội',
]);

export function suggestLeadershipForTask(params: {
  linhVuc?: string;
  donVi?: string;
  nguon?: string;
}): {
  assignments: LeadershipAssignment[];
  reason: string;
} {
  const donViRaw = String(params.donVi || '').trim();
  const units = donViRaw
    ? donViRaw
        .split(';')
        .map((u) => u.trim())
        .filter(Boolean)
    : [];
  const linhVuc = String(params.linhVuc || '').trim();
  const nguon = canonicalNguon(params.nguon);

  const isPartyUnit = units.some(
    (donVi) =>
      donVi === COLLECTIVE_PARTY_ORG_UNIT ||
      donVi === COLLECTIVE_PARTY_ADVISORY_UNIT ||
      PARTY_ADVISORY_UNIT_NAMES.includes(donVi) ||
      ((donVi.startsWith('Chi bộ ') || donVi.startsWith('Đảng bộ ')) &&
        !GOV_COMMUNE_UNIT_SET.has(donVi))
  );

  const isFrontMassUnit = units.some(
    (donVi) =>
      donVi === COLLECTIVE_FRONT_MASS_ORG_UNIT ||
      FRONT_MASS_ORG_UNIT_NAMES.includes(donVi) ||
      donVi === 'Chi bộ Ủy ban MTTQ Việt Nam xã'
  );

  const isGovUnit = units.some((donVi) => GOV_COMMUNE_UNIT_SET.has(donVi));

  const isStrategicPartyField =
    linhVuc === 'Xây dựng Đảng, kiểm tra, giám sát' ||
    linhVuc === 'Tổ chức - Cán bộ' ||
    linhVuc === 'Quốc phòng - An ninh' ||
    linhVuc === 'An ninh - Quốc phòng' ||
    linhVuc === 'Thanh tra - Tiếp dân' ||
    linhVuc === 'Đối ngoại';

  const isFrontField = linhVuc === 'Mặt trận - đoàn thể';
  const isGovField = GOV_LINH_VUC_SET.has(linhVuc);

  // 1. Khối chính quyền, KT-XH, hành chính công -> Phó Bí thư, Chủ tịch UBND xã chủ đạo
  if (isGovUnit || (!isPartyUnit && !isFrontMassUnit && isGovField)) {
    return {
      assignments: [
        { chucDanh: 'Phó Bí thư, Chủ tịch UBND xã', vaiTro: 'direct' },
      ],
      reason: 'Khối chính quyền, kinh tế - xã hội, hành chính công → Phó Bí thư, Chủ tịch UBND xã chỉ đạo trực tiếp.',
    };
  }

  // 2. Mặt trận & các tổ chức chính trị - xã hội -> Phó Bí thư Thường trực chỉ đạo, Bí thư theo dõi
  if (isFrontMassUnit || (!isPartyUnit && isFrontField)) {
    return {
      assignments: [
        { chucDanh: 'Phó Bí thư Thường trực', vaiTro: 'direct' },
        { chucDanh: 'Bí thư Đảng ủy', vaiTro: 'monitor' },
      ],
      reason: 'Khối Mặt trận - Đoàn thể → Phó Bí thư Thường trực chỉ đạo trực tiếp.',
    };
  }

  // 3. Khối Đảng / Tổ chức cơ sở Đảng / Cơ quan tham mưu giúp việc Đảng ủy / Lực lượng vũ trang
  const hasPoliceUnit = units.includes('Công an xã');
  const hasDirectPartyOrg = units.some(
    (donVi) =>
      donVi === 'Ban Xây dựng Đảng' ||
      donVi === 'Ủy ban kiểm tra Đảng ủy' ||
      donVi === 'Chi bộ quân sự' ||
      donVi === 'Đảng bộ Công an xã' ||
      donVi === 'Công an xã'
  );
  if (isPartyUnit || isStrategicPartyField || hasPoliceUnit) {
    if (hasDirectPartyOrg || isStrategicPartyField) {
      return {
        assignments: [
          { chucDanh: 'Bí thư Đảng ủy', vaiTro: 'direct' },
          { chucDanh: 'Phó Bí thư Thường trực', vaiTro: 'monitor' },
        ],
        reason: 'Khối Đảng, tổ chức - kiểm tra, nội chính → Bí thư Đảng ủy chỉ đạo trực tiếp.',
      };
    }
    return {
      assignments: [
        { chucDanh: 'Phó Bí thư Thường trực', vaiTro: 'direct' },
        { chucDanh: 'Bí thư Đảng ủy', vaiTro: 'monitor' },
      ],
      reason: 'Khối cơ quan tham mưu Đảng ủy / Tổ chức cơ sở Đảng → Phó Bí thư Thường trực chỉ đạo trực tiếp.',
    };
  }

  // 4. Fallback theo nguồn giao
  if (nguon === 'Bí thư Đảng ủy' || nguon === 'Bí thư Tỉnh ủy') {
    return {
      assignments: [{ chucDanh: 'Bí thư Đảng ủy', vaiTro: 'direct' }],
      reason: `Theo nguồn giao ${nguon} → Bí thư Đảng ủy chỉ đạo trực tiếp.`,
    };
  }
  if (nguon === 'Phó Bí thư Đảng ủy') {
    return {
      assignments: [{ chucDanh: 'Phó Bí thư Thường trực', vaiTro: 'direct' }],
      reason: 'Theo nguồn giao Phó Bí thư Đảng ủy → Phó Bí thư Thường trực chỉ đạo trực tiếp.',
    };
  }

  return {
    assignments: [
      { chucDanh: 'Bí thư Đảng ủy', vaiTro: 'direct' },
      { chucDanh: 'Phó Bí thư Thường trực', vaiTro: 'monitor' },
    ],
    reason: 'Gợi ý mặc định cho nhiệm vụ chung → Bí thư Đảng ủy chỉ đạo trực tiếp.',
  };
}

export const CANH_BAO_NGAY = 7;
export const MOC_TUAN = 7;

export const TIEN_TO_MA: Record<string, string> = {
  'Ban Thường vụ Tỉnh ủy': 'NV-TU',
  'Ban Thường vụ Đảng ủy': 'NV-BTV',
  'Bí thư Đảng ủy': 'NV-BT',
  'Phó Bí thư Đảng ủy': 'NV-PBT',
  'Thường trực Đảng ủy': 'NV-TT',
  'Ban Chấp hành Đảng bộ tỉnh': 'NV-BCHTU',
  'Bí thư Tỉnh ủy': 'NV-BTTU',
  'Phó Bí thư Tỉnh ủy': 'NV-PBTTU',
  'Thường trực Tỉnh ủy': 'NV-TTTU',
  'Ban Tổ chức Tỉnh ủy': 'NV-BTCTU',
  'Văn phòng Tỉnh ủy': 'NV-VPTU',
  'Ban Nội chính Tỉnh ủy': 'NV-BNCTU',
};

export function getTaskCodePrefix(nguon?: string): string {
  const canonical = canonicalNguon(nguon);
  return (canonical && TIEN_TO_MA[canonical]) || 'NV';
}

export function generateNextTaskCode(
  nguon: string | undefined,
  tasks: Array<Pick<Task, 'ma'>>
): string {
  const prefix = getTaskCodePrefix(nguon);
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${escapedPrefix}-(\\d+)$`, 'i');
  const usedCodes = new Set(
    tasks.map((t) => String(t.ma || '').trim().toUpperCase()).filter(Boolean)
  );

  let maxNum = 0;
  for (const code of usedCodes) {
    const match = pattern.exec(code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }

  let nextNum = maxNum + 1;
  let candidate = `${prefix}-${String(nextNum).padStart(2, '0')}`;
  while (usedCodes.has(candidate.toUpperCase())) {
    nextNum += 1;
    candidate = `${prefix}-${String(nextNum).padStart(2, '0')}`;
  }
  return candidate;
}

export function generateSequentialTaskCodes(
  nguon: string | undefined,
  existingTasks: Array<Pick<Task, 'ma'>>,
  count: number
): string[] {
  const virtualTasks: Array<Pick<Task, 'ma'>> = existingTasks.map((t) => ({ ma: t.ma }));
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const code = generateNextTaskCode(nguon, virtualTasks);
    codes.push(code);
    virtualTasks.push({ ma: code });
  }
  return codes;
}

export function ensureUniqueTaskCodes(tasks: Task[]): {
  tasks: Task[];
  reassignedCount: number;
} {
  if (!tasks.length) return { tasks, reassignedCount: 0 };

  const orderedIndices = tasks
    .map((t, idx) => ({
      idx,
      stamp: coerceTaskText(t.taoLuc || t.capNhat || '').trim() || '9999-12-31T23:59:59.999Z',
    }))
    .sort((a, b) => a.stamp.localeCompare(b.stamp) || a.idx - b.idx)
    .map((item) => item.idx);

  const reservedCodes = new Set<string>();
  const keepIndices = new Set<number>();
  const reassignIndices: number[] = [];

  for (const idx of orderedIndices) {
    const normMa = coerceTaskText(tasks[idx].ma).trim().toUpperCase();
    if (normMa && !reservedCodes.has(normMa)) {
      reservedCodes.add(normMa);
      keepIndices.add(idx);
    } else {
      reassignIndices.push(idx);
    }
  }

  if (reassignIndices.length === 0) {
    return { tasks, reassignedCount: 0 };
  }

  const virtualTasks: Array<Pick<Task, 'ma'>> = [...reservedCodes].map((ma) => ({ ma }));
  const nowISO = new Date().toISOString();
  const nextTasks = [...tasks];

  for (const idx of reassignIndices) {
    const original = tasks[idx];
    const oldMa = coerceTaskText(original.ma).trim();
    const nextMa = generateNextTaskCode(original.nguon, virtualTasks);
    virtualTasks.push({ ma: nextMa });

    const history = Array.isArray(original.lichSu) ? [...original.lichSu] : [];
    history.push({
      luc: nowISO,
      tt: original.trangThai || 'Đang thực hiện',
      td: Number(original.tienDo ?? 0),
      nd: oldMa
        ? `Chuyển sang mã nhiệm vụ riêng ${nextMa} (tách từ mã ${oldMa})`
        : `Cấp mã nhiệm vụ riêng ${nextMa}`,
    });

    nextTasks[idx] = {
      ...original,
      ma: nextMa,
      lichSu: history,
    };
  }

  return { tasks: nextTasks, reassignedCount: reassignIndices.length };
}

export const TT_TEN: Record<StatusKey, string> = {
  quahan: 'Quá hạn',
  saphan: 'Đến hạn trong 7 ngày',
  dang: 'Trong hạn',
  xong: 'Đã hoàn thành',
};

export const TT_LOP: Record<StatusKey, string> = {
  quahan: 'crit',
  saphan: 'warn',
  dang: 'neutral',
  xong: 'good',
};

export const TT_LOC: Record<StatusKey, string> = {
  quahan: 'quahan',
  saphan: 'saphan',
  dang: 'tronghan',
  xong: 'xong',
};

export const CHIEU_CL: Record<string, number> = {
  quahan: -1,
  saphan: -1,
  xong: 1,
  kq: 1,
};

export const TEN_NGAY: Record<DateFilterType, string> = {
  han: 'hạn hoàn thành',
  giao: 'ngày văn bản giao',
  capnhat: 'ngày cập nhật kết quả',
};

export const p2 = (n: number | string) => String(n).padStart(2, '0');

export const homNayUTC = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};

export const isoHomNay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};

export const hopLeISO = (s?: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s!));

export function soNgay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - homNayUTC()) / 864e5);
}

export function ngayVN(iso?: string): string {
  if (!iso || !hopLeISO(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const THU = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export function thuVN(iso?: string): string {
  if (!iso || !hopLeISO(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return THU[new Date(y, m - 1, d).getDay()];
}

export function isoTuVN(s?: string): string {
  const raw = String(s || '').trim();
  const m =
    /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(raw) ||
    /^(\d{2})(\d{2})(\d{4})$/.exec(raw);
  if (!m) return '';
  const iso = `${m[3]}-${p2(m[2])}-${p2(m[1])}`;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return hopLeISO(iso) && d.getDate() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1
    ? iso
    : '';
}

export const ngayTep = (iso?: string) => ngayVN(iso || isoHomNay()).replace(/\//g, '.');

export const chuanNgayChu = (s?: string): string =>
  String(s ?? '').replace(
    /(^|[^\d/])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![\d/])/g,
    (m, a, d, mo, y) =>
      +d >= 1 && +d <= 31 && +mo >= 1 && +mo <= 12 ? `${a}${p2(d)}/${p2(mo)}/${y}` : m
  );

export function coerceTaskText(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object') {
    const obj = val as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        if (d instanceof Date && !Number.isNaN(d.getTime())) return d.toISOString();
      } catch {
        return '';
      }
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      const d = new Date(obj.seconds * 1000);
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    }
  }
  return '';
}

const TRUONG_CHU: Array<keyof Task> = [
  'noiDung',
  'vanBan',
  'hanGoc',
  'dinhKy',
  'ketQua',
  'ghiChu',
  'vbPhanCong',
];

const ALL_TEXT_FIELDS: Array<keyof Task> = [
  'ma',
  'nguon',
  'vanBan',
  'linhVuc',
  'noiDung',
  'donVi',
  'phoiHop',
  'chuTriUB',
  'dauMoi',
  'vbPhanCong',
  'han',
  'hanGoc',
  'dinhKy',
  'trangThai',
  'ketQua',
  'ghiChu',
  'ngayBanHanh',
  'capNhat',
  'taoLuc',
];

export function chuanNgayNV(t: Task, fallbackIndex = 0): Task {
  const src: Record<string, unknown> =
    t && typeof t === 'object' ? (t as unknown as Record<string, unknown>) : {};
  const copy: Task = { ...(src as unknown as Task) };

  for (const f of ALL_TEXT_FIELDS) {
    const text = coerceTaskText(src[f]);
    if (text !== '' || src[f] !== undefined) {
      (copy[f] as unknown as string) = text;
    }
  }

  for (const f of TRUONG_CHU) {
    if (typeof copy[f] === 'string') {
      (copy[f] as unknown as string) = chuanNgayChu(copy[f] as string);
    }
  }

  const rawId = coerceTaskText(src.id).trim();
  const rawMa = coerceTaskText(copy.ma).trim();
  copy.id = rawId || (rawMa ? `nv-${rawMa}-${fallbackIndex}` : `nv-row-${fallbackIndex}`);
  copy.ma = rawMa;
  copy.tienDo =
    typeof src.tienDo === 'number' && Number.isFinite(src.tienDo)
      ? src.tienDo
      : Number(src.tienDo) || 0;

  if (Array.isArray(src.lichSu)) {
    copy.lichSu = src.lichSu
      .filter((h): h is TaskHistoryItem => Boolean(h && typeof h === 'object'))
      .map((h) => ({
        ...h,
        luc: coerceTaskText((h as unknown as Record<string, unknown>).luc),
        tt: coerceTaskText((h as unknown as Record<string, unknown>).tt) || 'Đang thực hiện',
        ttCu:
          (h as unknown as Record<string, unknown>).ttCu !== undefined
            ? coerceTaskText((h as unknown as Record<string, unknown>).ttCu)
            : undefined,
        td:
          (h as unknown as Record<string, unknown>).td != null
            ? Number((h as unknown as Record<string, unknown>).td) || 0
            : undefined,
        vb: chuanNgayChu(coerceTaskText((h as unknown as Record<string, unknown>).vb)),
        nd: chuanNgayChu(coerceTaskText((h as unknown as Record<string, unknown>).nd)),
      }));
  } else {
    copy.lichSu = [];
  }

  if (Array.isArray(src.minhChung)) {
    copy.minhChung = src.minhChung.filter(
      (m): m is NonNullable<Task['minhChung']>[number] => Boolean(m && typeof m === 'object')
    );
  } else {
    copy.minhChung = [];
  }

  if (copy.vbGiaoFile && typeof copy.vbGiaoFile !== 'object') {
    copy.vbGiaoFile = undefined;
  }
  if (copy.minhChungFile && typeof copy.minhChungFile !== 'object') {
    copy.minhChungFile = undefined;
  }

  const normalizedLeadership = normalizeLeadershipAssignments(src.lanhDaoPhuTrach);
  copy.lanhDaoPhuTrach = normalizedLeadership.length > 0 ? normalizedLeadership : undefined;
  copy.trongSo =
    src.trongSo !== undefined && src.trongSo !== null && src.trongSo !== ''
      ? normalizeTaskWeight(src.trongSo)
      : undefined;

  return copy;
}

export function gioVN(isoTime?: string): string {
  if (!isoTime) return '';
  const d = new Date(isoTime);
  if (Number.isNaN(d.getTime())) return '';
  return `${p2(d.getHours())}:${p2(d.getMinutes())} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function demXa(t: Task): string {
  const d = String(t.ghiChu || '')
    .split('\n')[0]
    .trim();
  return /^Xã, phường(, đặc khu)? đã báo cáo:/.test(d) ? d : '';
}

export function demXaNgan(t: Task): string {
  const m = /đã báo cáo: (\d+(?:\/\d+)?)/.exec(demXa(t));
  return m ? m[1] : '';
}

export function diffDaysISO(laterISO: string, earlierISO: string): number {
  if (!hopLeISO(laterISO) || !hopLeISO(earlierISO)) return 0;
  const [y1, m1, d1] = laterISO.split('-').map(Number);
  const [y2, m2, d2] = earlierISO.split('-').map(Number);
  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 864e5);
}

export function ngayBanHanhCua(t: Task): string {
  if (t.ngayBanHanh && hopLeISO(t.ngayBanHanh)) return t.ngayBanHanh;
  const list = Array.isArray(t.minhChung) ? t.minhChung : [];
  const dates = list
    .filter((m): m is NonNullable<typeof m> => Boolean(m && typeof m === 'object'))
    .map((m) => coerceTaskText(m.docDate))
    .filter((d) => hopLeISO(d))
    .sort();
  return dates.length ? dates[dates.length - 1] : '';
}

export function tinhTrang(t: Task): StatusInfo {
  if (t.trangThai === 'Đã hoàn thành') {
    const banHanh = ngayBanHanhCua(t);
    if (t.han && hopLeISO(t.han) && banHanh && banHanh > t.han) {
      const daysLate = Math.max(1, diffDaysISO(banHanh, t.han));
      return {
        k: 'xong',
        nhom: 'warn',
        l: `Hoàn thành trễ ${daysLate} ngày`,
        d: daysLate,
        treHan: daysLate,
      };
    }
    if (t.han && hopLeISO(t.han) && banHanh) {
      return { k: 'xong', nhom: 'good', l: 'Hoàn thành đúng hạn' };
    }
    return { k: 'xong', nhom: 'good', l: 'Đã hoàn thành' };
  }
  if (t.han && hopLeISO(t.han)) {
    const d = soNgay(t.han);
    if (d < 0 && t.hanLap) {
      return { k: 'saphan', nhom: 'warn', l: `Đến kỳ báo cáo (${ngayVN(t.han)})`, d: 0 };
    }
    if (d < 0) {
      return { k: 'quahan', nhom: 'crit', l: `Quá hạn ${-d} ngày`, d };
    }
    if (d <= CANH_BAO_NGAY) {
      return {
        k: 'saphan',
        nhom: 'warn',
        l: d === 0 ? 'Đến hạn hôm nay' : `Còn ${d} ngày`,
        d,
      };
    }
  }
  return {
    k: 'dang',
    nhom: 'neutral',
    l: t.trangThai === 'Chưa thực hiện' ? 'Chưa thực hiện' : 'Đang thực hiện',
  };
}

export const tachMa = (ma?: string) => {
  const m = /^(NV-[A-Z]+)-(\d+)$/.exec(String(ma || '').trim());
  return m ? { tt: m[1], so: Number(m[2]) } : null;
};

export const soMa = (ma?: string): number => {
  const m = tachMa(ma);
  const thuTu = Object.values(TIEN_TO_MA);
  if (m) return (thuTu.indexOf(m.tt) + 1 || 10) * 1e6 + m.so;
  const c = /(\d+)\s*$/.exec(ma || '');
  return 9e6 + (c ? Number(c[1]) : 0);
};

export const khoaVB = (s?: string): string => {
  const m = /(\d+)\s*-\s*([A-Za-zĐđ]+)\s*\/\s*([A-Za-zĐđ]+)/.exec(s || '');
  const nam = (String(s || '').match(/\b20\d{2}\b/g) || []).pop();
  return m
    ? `${m[1].replace(/^0+/, '')}-${m[2]}/${m[3]}`.toUpperCase() + (nam ? `@${nam}` : '')
    : (s || '').trim().toUpperCase();
};

export function phanLoai(ds: Task[]): DashboardCounts {
  const r: DashboardCounts = { tong: ds.length, xong: 0, dang: 0, saphan: 0, quahan: 0 };
  for (const t of ds) {
    r[tinhTrang(t).k]++;
  }
  return r;
}

export function tinhTrangLuc(t: Task, moc: Date): StatusKey | '' {
  if (t.taoLuc && new Date(t.taoLuc) > moc) return '';
  if (t.trangThai === 'Đã hoàn thành') {
    const ls = Array.isArray(t.lichSu) ? t.lichSu : [];
    const h = ls.filter((x) => x && x.tt === 'Đã hoàn thành' && x.ttCu !== 'Đã hoàn thành').pop();
    const luc = h ? h.luc : t.capNhat;
    if (!luc || new Date(luc) <= moc) return 'xong';
  }
  if (t.han && hopLeISO(t.han)) {
    const [y, m, d] = t.han.split('-').map(Number);
    const n = Math.round(
      (new Date(y, m - 1, d).getTime() -
        new Date(moc.getFullYear(), moc.getMonth(), moc.getDate()).getTime()) /
        864e5
    );
    if (n < 0) return t.hanLap ? 'saphan' : 'quahan';
    if (n <= CANH_BAO_NGAY) return 'saphan';
  }
  return 'dang';
}

export function phanLoaiTruoc(ds: Task[]): Required<DashboardCounts> {
  const moc = new Date(Date.now() - MOC_TUAN * 864e5);
  const r = { tong: 0, xong: 0, dang: 0, saphan: 0, quahan: 0, kq: 0 };
  for (const t of ds) {
    const k = tinhTrangLuc(t, moc);
    if (!k) continue;
    r.tong++;
    r[k]++;
    const ls = Array.isArray(t.lichSu) ? t.lichSu : [];
    if (
      ls.some((h) => h && h.luc && new Date(h.luc) <= moc) ||
      (!ls.length &&
        (t.ketQua || '').trim() &&
        t.capNhat &&
        new Date(t.capNhat) <= moc)
    ) {
      r.kq++;
    }
  }
  return r;
}

export function getDeltaInfo(
  nay: number,
  truoc: number,
  k: string,
  chu?: string
): { text: string; cls: string; title?: string } {
  const d = nay - truoc;
  const c = CHIEU_CL[k] || 0;
  if (!d) return { text: '= tuần trước', cls: 'cl' };
  const lop = !c ? '' : (d > 0) === (c > 0) ? ' tot' : ' xau';
  const suffix = chu === undefined ? ' so với tuần trước' : chu;
  return {
    text: `${d > 0 ? '▲ ' : '▼ '}${Math.abs(d)}${suffix}`,
    cls: `cl${lop}`,
    title: `Tuần trước: ${truoc}`,
  };
}

export function sapHan(a: Task, b: Task): number {
  const ha = a.han || '9';
  const hb = b.han || '9';
  if (ha < hb) return -1;
  if (ha > hb) return 1;
  return soMa(a.ma) - soMa(b.ma);
}

export const phanTram = (n: number, tong: number): string => {
  if (!tong) return '0%';
  const p = (n / tong) * 100;
  return (p > 0 && p < 10 ? p.toFixed(1).replace('.', ',').replace(',0', '') : Math.round(p)) + '%';
};

export const tipAttr = (
  t: string,
  r: TooltipData['r'],
  c = ''
): string => JSON.stringify({ t, r, c });

const DV_DU = /^(Ban Thường vụ )?Đảng ủy UBND tỉnh$/i;
const DV_UBT = /^UBND tỉnh$/i;
export const TEN_DU = 'Ban Thường vụ Đảng ủy UBND tỉnh (nhiệm vụ lãnh đạo)';
export const TEN_UBT = 'UBND tỉnh (nhiệm vụ trực tiếp)';

export const gopUB = (x: string) => (DV_DU.test(x) ? TEN_DU : DV_UBT.test(x) ? TEN_UBT : x);

export const tachDV = (s?: string): string[] =>
  String(s || '')
    .split(';')
    .map((x) => x.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((x) => x[0].toUpperCase() + x.slice(1));

export const donViCua = (t: Task): string[] => [...new Set(tachDV(t.donVi).map(gopUB))];

export const boDau = (s?: string): string =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

export function ngayCua(
  t: Task,
  loai: DateFilterType,
  vanbanMap: Record<string, VanBanDoc>
): string {
  if (loai === 'giao') {
    const v = vanbanMap[khoaVB(t.vanBan)];
    if (v && hopLeISO(v.ngay)) return v.ngay!;
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t.vanBan || '');
    return m ? `${m[3]}-${p2(m[2])}-${p2(m[1])}` : '';
  }
  if (loai === 'capnhat') {
    const d = new Date(t.capNhat || '');
    return Number.isNaN(d.getTime())
      ? ''
      : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  }
  return hopLeISO(t.han) ? t.han! : '';
}

export function khoangNhanh(k: string): [string, string] {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  const iso = (x: Date) => `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`;
  if (k === '7toi') return [iso(d), iso(new Date(y, m, d.getDate() + 7))];
  if (k === 'thang') return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))];
  if (k === 'thangtruoc') return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
  if (k === 'quy') {
    const q = Math.floor(m / 3) * 3;
    return [iso(new Date(y, q, 1)), iso(new Date(y, q + 3, 0))];
  }
  if (k === 'nam') return [`${y}-01-01`, `${y}-12-31`];
  return ['', ''];
}

export function extractReportingCommunesCount(t: Task): number {
  if (!t.ketQua) return 0;
  const d = coerceTaskText(t.ketQua)
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const X = new Set<string>();
  const ls = Array.isArray(t.lichSu) ? t.lichSu : [];
  d.concat(
    ls
      .filter((l): l is TaskHistoryItem => Boolean(l && typeof l === 'object'))
      .map((l) => coerceTaskText(l.nd))
  ).forEach((x) => {
    const g = x.match(/^((?:xã|phường|đặc khu)\s[^:]{1,200}):/i);
    if (!g) return;
    g[1].split(/,|;|\svà\s/).forEach((p) => {
      const n = p
        .trim()
        .replace(/^(xã|phường|đặc khu)\s+/i, '')
        .replace(/\s*\(.*$/, '')
        .trim()
        .toLowerCase();
      if (n && n.length < 40) X.add(n);
    });
  });
  return X.size;
}

export function formatHistoryLabel(h: TaskHistoryItem): {
  xong: boolean;
  label: string;
} {
  const xong = h.tt === 'Đã hoàn thành';
  const transition = h.ttCu && h.ttCu !== h.tt ? `${h.ttCu} → ` : '';
  const progress = h.td != null && !xong ? ` · ${Number(h.td)}%` : '';
  return {
    xong,
    label: `${transition}${h.tt || ''}${progress}`,
  };
}

export function formatTaskVanBanWithDate(
  vanBan?: string,
  vanbanMap?: Record<string, VanBanDoc>
): string {
  const vb = chuanNgayChu(String(vanBan || '').trim());
  if (!vb) return '';
  if (/\d{1,2}\/\d{1,2}\/\d{4}/.test(vb)) return vb;
  const doc = vanbanMap?.[khoaVB(vb)];
  if (doc && hopLeISO(doc.ngay)) {
    return `${vb} ${ngayVN(doc.ngay)}`;
  }
  return vb;
}

export function formatTaskHeaderTitle(
  task: Pick<Task, 'ma' | 'vanBan'>,
  vanbanMap?: Record<string, VanBanDoc>
): string {
  const ma = String(task.ma || '').trim();
  const vb = formatTaskVanBanWithDate(task.vanBan, vanbanMap);
  return [ma, vb].filter(Boolean).join(' · ') || 'Nhiệm vụ';
}

export function canonicalLinhVuc(raw?: string): string {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  const matched = LINH_VUC.find((item) => item.toLowerCase() === lower);
  return matched || cleaned;
}

export function canonicalDauMoi(raw?: string, extraCatalog: string[] = []): string {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  const matched = [...CO_QUAN_DAU_MOI, ...extraCatalog].find(
    (item) => item.toLowerCase() === lower
  );
  return matched || cleaned;
}

export type TaskMissingKey =
  | 'nguon'
  | 'vanBan'
  | 'donVi'
  | 'linhVuc'
  | 'dauMoi'
  | 'lanhDao'
  | 'han';

export const TASK_MISSING_LABELS: Record<TaskMissingKey, string> = {
  nguon: 'Thiếu nguồn giao',
  vanBan: 'Thiếu văn bản giao',
  donVi: 'Thiếu đơn vị chủ trì',
  linhVuc: 'Thiếu lĩnh vực',
  dauMoi: 'Thiếu cơ quan đầu mối',
  lanhDao: 'Chưa gắn Thường trực chủ trì',
  han: 'Chưa có hạn',
};

export function getTaskMissingFields(t: Task): TaskMissingKey[] {
  const missing: TaskMissingKey[] = [];
  if (!canonicalNguon(t.nguon)) missing.push('nguon');
  if (!String(t.vanBan || '').trim()) missing.push('vanBan');
  if (donViCua(t).length === 0) missing.push('donVi');
  if (!canonicalLinhVuc(t.linhVuc)) missing.push('linhVuc');
  if (!String(t.dauMoi || '').trim()) missing.push('dauMoi');
  if (getTaskChairLeaders(t).length === 0) missing.push('lanhDao');
  if (!hopLeISO(t.han) && t.trangThai !== 'Đã hoàn thành') missing.push('han');
  return missing;
}

export function hasTaskMissingField(
  t: Task,
  key: TaskMissingKey | 'any' | '' | undefined
): boolean {
  if (!key) return true;
  const missing = getTaskMissingFields(t);
  if (key === 'any') return missing.length > 0;
  return missing.includes(key);
}

const splitAndDedupeUnits = (raw?: string): string[] => {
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
};

const normNoiDungKey = (raw?: string): string =>
  coerceTaskText(raw)
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const docYearOf = (vbKey: string): string => {
  const idx = vbKey.indexOf('@');
  return idx >= 0 ? vbKey.slice(idx + 1) : '';
};

const docBaseOf = (vbKey: string): string => {
  const idx = vbKey.indexOf('@');
  return idx >= 0 ? vbKey.slice(0, idx) : vbKey;
};

export interface TaskGroupUnitEntry {
  task: Task;
  taskId: string;
  units: string[];
  noiDung: string;
  han: string;
  status: StatusInfo;
  ketQua: string;
}

export interface TaskGroupUniqueAssignment {
  key: string;
  taskId: string;
  units: string[];
  noiDung: string;
  han: string;
  status: StatusInfo;
}

export interface GroupedTaskItem {
  key: string;
  tasks: Task[];
  memberIds: string[];
  representative: Task;
  leadUnits: string[];
  coordinatingUnits: string[];
  unitEntries: TaskGroupUnitEntry[];
  uniqueAssignments: TaskGroupUniqueAssignment[];
  uniqueDeadlines: string[];
  completedUnitCount: number;
  vbSourceTask?: Task;
  evSourceTask?: Task;
}

function getDocumentIdentity(t: Task): { vbKey: string; vbBase: string; vbYear: string; maKey: string } {
  const vbKey = khoaVB(coerceTaskText(t.vanBan));
  const vbBase = docBaseOf(vbKey);
  const vbYear = docYearOf(vbKey);
  const maKey = coerceTaskText(t.ma).trim().toUpperCase();
  return { vbKey, vbBase, vbYear, maKey };
}

function findMatchingGroupIndex(
  tasks: Task[],
  target: Task
): {
  groups: Array<{
    key: string;
    vbKey: string;
    vbBase: string;
    vbYear: string;
    maKey: string;
    tasks: Task[];
  }>;
  targetGroupIndex: number;
} {
  const groups: Array<{
    key: string;
    vbKey: string;
    vbBase: string;
    vbYear: string;
    maKey: string;
    tasks: Task[];
  }> = [];
  const byVbKey = new Map<string, number>();
  const byVbBase = new Map<string, number[]>();
  const byMaKey = new Map<string, number[]>();
  let targetGroupIndex = -1;

  for (const t of tasks) {
    const { vbKey, vbBase, vbYear, maKey } = getDocumentIdentity(t);
    let matchedIdx = -1;

    if (vbKey && byVbKey.has(vbKey)) {
      matchedIdx = byVbKey.get(vbKey)!;
    }

    if (matchedIdx === -1 && vbBase && byVbBase.has(vbBase)) {
      for (const idx of byVbBase.get(vbBase)!) {
        const g = groups[idx];
        if (!vbYear || !g.vbYear || vbYear === g.vbYear) {
          matchedIdx = idx;
          break;
        }
      }
    }

    if (matchedIdx === -1 && maKey && byMaKey.has(maKey)) {
      for (const idx of byMaKey.get(maKey)!) {
        const g = groups[idx];
        const sameOrContainedBase =
          vbBase === g.vbBase || vbBase.includes(g.vbBase) || g.vbBase.includes(vbBase);
        const compatibleDoc =
          !vbBase ||
          !g.vbBase ||
          (sameOrContainedBase && (!vbYear || !g.vbYear || vbYear === g.vbYear));
        if (compatibleDoc) {
          matchedIdx = idx;
          break;
        }
      }
    }

    if (matchedIdx === -1) {
      const baseKey = vbKey ? `vb:${vbKey}` : maKey ? `ma:${maKey}` : `id:${t.id}`;
      const existingSameKey = groups.some((g) => g.key === baseKey);
      const groupKey = existingSameKey ? `${baseKey}__${t.id}` : baseKey;
      matchedIdx = groups.length;
      groups.push({
        key: groupKey,
        vbKey,
        vbBase,
        vbYear,
        maKey,
        tasks: [t],
      });
    } else {
      const g = groups[matchedIdx];
      g.tasks.push(t);
      if (!g.vbKey && vbKey) g.vbKey = vbKey;
      if (!g.vbBase && vbBase) g.vbBase = vbBase;
      if (!g.vbYear && vbYear) g.vbYear = vbYear;
      if (!g.maKey && maKey) g.maKey = maKey;
    }

    if (vbKey && !byVbKey.has(vbKey)) byVbKey.set(vbKey, matchedIdx);
    if (vbBase) {
      const arr = byVbBase.get(vbBase) || [];
      if (!arr.includes(matchedIdx)) arr.push(matchedIdx);
      byVbBase.set(vbBase, arr);
    }
    if (maKey) {
      const arr = byMaKey.get(maKey) || [];
      if (!arr.includes(matchedIdx)) arr.push(matchedIdx);
      byMaKey.set(maKey, arr);
    }
    if (t.id === target.id) {
      targetGroupIndex = matchedIdx;
    }
  }

  return { groups, targetGroupIndex };
}

export function getDocumentRelatedTasks(tasks: Task[], targetTask: Task | null): Task[] {
  if (!targetTask) return [];
  const { groups, targetGroupIndex } = findMatchingGroupIndex(tasks, targetTask);
  if (targetGroupIndex >= 0 && groups[targetGroupIndex]) {
    return groups[targetGroupIndex].tasks;
  }
  return [targetTask];
}

export function groupTasksByDocument(tasks: Task[]): GroupedTaskItem[] {
  if (!tasks.length) return [];
  const dummyTarget = tasks[0];
  const { groups } = findMatchingGroupIndex(tasks, dummyTarget);

  const statusSeverity: Record<StatusKey, number> = {
    quahan: 4,
    saphan: 3,
    dang: 2,
    xong: 1,
  };

  return groups.map((g) => {
    const memberTasks = g.tasks;
    if (memberTasks.length === 1) {
      const t = memberTasks[0];
      const leadUnits = splitAndDedupeUnits(t.donVi);
      const leadKeys = new Set(leadUnits.map((u) => u.toLowerCase()));
      const coordinatingUnits = splitAndDedupeUnits(t.phoiHop).filter(
        (u) => !leadKeys.has(u.toLowerCase())
      );
      const st = tinhTrang(t);
      const noiDung = coerceTaskText(t.noiDung).trim();
      const han = hopLeISO(t.han) ? t.han! : '';
      return {
        key: g.key,
        tasks: memberTasks,
        memberIds: [t.id],
        representative: {
          ...t,
          donVi: leadUnits.join('; ') || coerceTaskText(t.donVi).trim(),
          phoiHop: coordinatingUnits.join('; ') || undefined,
        },
        leadUnits,
        coordinatingUnits,
        unitEntries: [
          {
            task: t,
            taskId: t.id,
            units: leadUnits,
            noiDung,
            han,
            status: st,
            ketQua: coerceTaskText(t.ketQua).trim(),
          },
        ],
        uniqueAssignments: noiDung
          ? [
              {
                key: `${t.id}`,
                taskId: t.id,
                units: leadUnits,
                noiDung,
                han,
                status: st,
              },
            ]
          : [],
        uniqueDeadlines: han ? [han] : [],
        completedUnitCount: st.k === 'xong' ? 1 : 0,
        vbSourceTask: t.vbGiaoFile ? t : undefined,
        evSourceTask: t.minhChungFile ? t : undefined,
      };
    }

    const leadUnits: string[] = [];
    const leadSeen = new Set<string>();
    const rawCoordUnits: string[] = [];
    const coordSeen = new Set<string>();

    const mas: string[] = [];
    const maSeen = new Set<string>();
    const nguons: string[] = [];
    const linhVucs: string[] = [];
    const dauMois: string[] = [];
    const chuTriUBs: string[] = [];
    const vbPhanCongs: string[] = [];
    const hanGocs: string[] = [];
    const dinhKys: string[] = [];
    const vanBanCandidates: string[] = [];
    const evidenceMap = new Map<string, DriveEvidenceItem>();
    const ketQuaList: string[] = [];
    const ketQuaSeen = new Set<string>();
    const leadershipMap = new Map<LeadershipTitle, LeadershipRole>();
    let maxWeight: TaskWeight = 1;
    let latestBanHanh = '';
    let latestCapNhat = '';
    let earliestTaoLuc = '';
    let vbSourceTask: Task | undefined;
    let evSourceTask: Task | undefined;

    const unitEntrySeen = new Set<string>();
    const unitEntries: TaskGroupUnitEntry[] = [];
    const uniqueDeadlinesSet = new Set<string>();
    let completedUnitCount = 0;

    for (const m of memberTasks) {
      const mLead = splitAndDedupeUnits(m.donVi);
      for (const u of mLead) {
        const k = u.toLowerCase();
        if (!leadSeen.has(k)) {
          leadSeen.add(k);
          leadUnits.push(u);
        }
      }
      for (const u of splitAndDedupeUnits(m.phoiHop)) {
        const k = u.toLowerCase();
        if (!coordSeen.has(k)) {
          coordSeen.add(k);
          rawCoordUnits.push(u);
        }
      }

      const maVal = coerceTaskText(m.ma).trim();
      if (maVal && !maSeen.has(maVal.toUpperCase())) {
        maSeen.add(maVal.toUpperCase());
        mas.push(maVal);
      }

      const vbVal = coerceTaskText(m.vanBan).trim();
      if (vbVal) vanBanCandidates.push(vbVal);

      const nguonVal = canonicalNguon(coerceTaskText(m.nguon));
      if (nguonVal && !nguons.includes(nguonVal)) nguons.push(nguonVal);

      const lvVal = canonicalLinhVuc(coerceTaskText(m.linhVuc));
      if (lvVal && !linhVucs.some((x) => x.toLowerCase() === lvVal.toLowerCase())) {
        linhVucs.push(lvVal);
      }

      const dmVal = canonicalDauMoi(coerceTaskText(m.dauMoi));
      if (dmVal && !dauMois.some((x) => x.toLowerCase() === dmVal.toLowerCase())) {
        dauMois.push(dmVal);
      }

      const ctVal = coerceTaskText(m.chuTriUB).trim();
      if (ctVal && !chuTriUBs.some((x) => x.toLowerCase() === ctVal.toLowerCase())) {
        chuTriUBs.push(ctVal);
      }

      const vpcVal = coerceTaskText(m.vbPhanCong).trim();
      if (vpcVal && !vbPhanCongs.some((x) => x.toLowerCase() === vpcVal.toLowerCase())) {
        vbPhanCongs.push(vpcVal);
      }

      const hgVal = coerceTaskText(m.hanGoc).trim();
      if (hgVal && !hanGocs.includes(hgVal)) hanGocs.push(hgVal);

      const dkVal = coerceTaskText(m.dinhKy).trim();
      if (dkVal && !dinhKys.includes(dkVal)) dinhKys.push(dkVal);

      for (const ld of normalizeLeadershipAssignments(m.lanhDaoPhuTrach)) {
        const cur = leadershipMap.get(ld.chucDanh);
        if (!cur || ld.vaiTro === 'direct') {
          leadershipMap.set(ld.chucDanh, ld.vaiTro);
        }
      }

      const w = normalizeTaskWeight(m.trongSo);
      if (w > maxWeight) maxWeight = w;

      const bh = ngayBanHanhCua(m);
      if (bh && (!latestBanHanh || bh > latestBanHanh)) latestBanHanh = bh;

      const cn = coerceTaskText(m.capNhat).trim();
      if (cn && (!latestCapNhat || cn > latestCapNhat)) latestCapNhat = cn;

      const tl = coerceTaskText(m.taoLuc).trim();
      if (tl && (!earliestTaoLuc || tl < earliestTaoLuc)) earliestTaoLuc = tl;

      if (!vbSourceTask && m.vbGiaoFile && typeof m.vbGiaoFile === 'object') {
        vbSourceTask = m;
      }
      if (!evSourceTask && m.minhChungFile && typeof m.minhChungFile === 'object') {
        evSourceTask = m;
      }

      if (Array.isArray(m.minhChung)) {
        for (const mc of m.minhChung) {
          if (mc && typeof mc === 'object' && mc.fileId && !evidenceMap.has(mc.fileId)) {
            evidenceMap.set(mc.fileId, mc);
          }
        }
      }

      const kq = coerceTaskText(m.ketQua).trim();
      if (kq) {
        const kqNorm = kq.replace(/\s+/g, ' ').toLowerCase();
        if (!ketQuaSeen.has(kqNorm)) {
          ketQuaSeen.add(kqNorm);
          ketQuaList.push(kq);
        }
      }

      const st = tinhTrang(m);
      if (st.k === 'xong') completedUnitCount++;
      const hanIso = hopLeISO(m.han) ? m.han! : '';
      if (hanIso) uniqueDeadlinesSet.add(hanIso);

      const nd = coerceTaskText(m.noiDung).trim();
      const ndKey = normNoiDungKey(nd);
      const unitSig = mLead.map((u) => u.toLowerCase()).sort().join('|');
      const entrySig = `${unitSig}::${ndKey}`;
      if (!unitEntrySeen.has(entrySig)) {
        unitEntrySeen.add(entrySig);
        unitEntries.push({
          task: m,
          taskId: m.id,
          units: mLead,
          noiDung: nd,
          han: hanIso,
          status: st,
          ketQua: kq,
        });
      }
    }

    const coordinatingUnits = rawCoordUnits.filter((u) => !leadSeen.has(u.toLowerCase()));

    // Deduplicate identical noiDung across units for clean non-repetitive display
    const uniqueAssignments: TaskGroupUniqueAssignment[] = [];
    const byContentKey = new Map<string, number>();
    for (const entry of unitEntries) {
      if (!entry.noiDung) continue;
      const contentKey = `${normNoiDungKey(entry.noiDung)}::${entry.han}`;
      const existingIdx = byContentKey.get(contentKey);
      if (existingIdx !== undefined) {
        const existing = uniqueAssignments[existingIdx];
        const existingUnitKeys = new Set(existing.units.map((u) => u.toLowerCase()));
        for (const u of entry.units) {
          if (!existingUnitKeys.has(u.toLowerCase())) {
            existing.units.push(u);
            existingUnitKeys.add(u.toLowerCase());
          }
        }
        if (statusSeverity[entry.status.k] > statusSeverity[existing.status.k]) {
          existing.status = entry.status;
        }
      } else {
        byContentKey.set(contentKey, uniqueAssignments.length);
        uniqueAssignments.push({
          key: `${entry.taskId}-${uniqueAssignments.length}`,
          taskId: entry.taskId,
          units: [...entry.units],
          noiDung: entry.noiDung,
          han: entry.han,
          status: entry.status,
        });
      }
    }

    const bestVanBan =
      [...vanBanCandidates].sort((a, b) => {
        const aHasDate = /\d{1,2}\/\d{1,2}\/\d{4}/.test(a) ? 1 : 0;
        const bHasDate = /\d{1,2}\/\d{1,2}\/\d{4}/.test(b) ? 1 : 0;
        if (aHasDate !== bHasDate) return bHasDate - aHasDate;
        return b.length - a.length;
      })[0] || '';

    // Pick representative urgency/deadline
    const allCompleted = memberTasks.every((m) => m.trangThai === 'Đã hoàn thành');
    const allNotStarted = memberTasks.every((m) => m.trangThai === 'Chưa thực hiện');
    const activeTasks = memberTasks.filter((m) => m.trangThai !== 'Đã hoàn thành');
    const deadlineSourceTasks = (activeTasks.length > 0 ? activeTasks : memberTasks)
      .slice()
      .sort((a, b) => {
        const sa = statusSeverity[tinhTrang(a).k];
        const sb = statusSeverity[tinhTrang(b).k];
        if (sa !== sb) return sb - sa;
        const ha = hopLeISO(a.han) ? a.han! : '9999-99-99';
        const hb = hopLeISO(b.han) ? b.han! : '9999-99-99';
        return ha.localeCompare(hb);
      });
    const urgentTask = deadlineSourceTasks[0] || memberTasks[0];
    const urgentHan = hopLeISO(urgentTask.han)
      ? urgentTask.han
      : [...uniqueDeadlinesSet].sort()[0] || undefined;

    const avgProgress = allCompleted
      ? 100
      : Math.round(
          memberTasks.reduce(
            (sum, m) => sum + (m.trangThai === 'Đã hoàn thành' ? 100 : Number(m.tienDo ?? 0)),
            0
          ) / memberTasks.length
        );

    const combinedNoiDung =
      uniqueAssignments.length === 1
        ? uniqueAssignments[0].noiDung
        : uniqueAssignments.length > 1
          ? uniqueAssignments
              .map((ua) => (ua.units.length ? `${ua.units.join(', ')}: ${ua.noiDung}` : ua.noiDung))
              .join(' | ')
          : coerceTaskText(memberTasks[0].noiDung).trim();

    const first = memberTasks[0];
    const representative: Task = {
      ...first,
      ma: mas.join(', ') || coerceTaskText(first.ma).trim(),
      nguon: nguons[0] || coerceTaskText(first.nguon).trim(),
      vanBan: bestVanBan || coerceTaskText(first.vanBan).trim(),
      linhVuc: linhVucs.join(', '),
      noiDung: combinedNoiDung,
      donVi: leadUnits.join('; '),
      phoiHop: coordinatingUnits.join('; ') || undefined,
      lanhDaoPhuTrach: [...leadershipMap.entries()].map(([chucDanh, vaiTro]) => ({
        chucDanh,
        vaiTro,
      })),
      trongSo: maxWeight,
      han: urgentHan,
      hanGoc: hanGocs[0] || first.hanGoc,
      dinhKy: dinhKys.join('; ') || first.dinhKy,
      chuTriUB: chuTriUBs.join('; ') || first.chuTriUB,
      dauMoi: dauMois.join('; ') || first.dauMoi,
      vbPhanCong: vbPhanCongs.join('; ') || first.vbPhanCong,
      vbGiaoFile: vbSourceTask?.vbGiaoFile,
      minhChungFile: evSourceTask?.minhChungFile,
      trangThai: allCompleted
        ? 'Đã hoàn thành'
        : allNotStarted
          ? 'Chưa thực hiện'
          : 'Đang thực hiện',
      tienDo: avgProgress,
      ketQua: ketQuaList.join('\n\n'),
      ngayBanHanh: latestBanHanh || undefined,
      minhChung: [...evidenceMap.values()],
      taoLuc: earliestTaoLuc || first.taoLuc,
      capNhat: latestCapNhat || first.capNhat,
    };

    return {
      key: g.key,
      tasks: memberTasks,
      memberIds: memberTasks.map((m) => m.id),
      representative,
      leadUnits,
      coordinatingUnits,
      unitEntries,
      uniqueAssignments,
      uniqueDeadlines: [...uniqueDeadlinesSet].sort(),
      completedUnitCount,
      vbSourceTask,
      evSourceTask,
    };
  });
}

