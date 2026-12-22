export type CombatRole = 'siege' | 'ranged' | 'melee' | 'cavalry' | 'other';

export interface AiCombatUnitInfo {
  id: number;
  type: string;
  cx: number;
  cy: number;
  speed: number;
  onWall?: boolean;
  naval?: boolean;
  orderType: string;
}

export interface EscortAssignment {
  id: number;
  role: 'siege' | 'ranged_guard' | 'melee_guard' | 'vanguard';
  escortId: number | null;
  paceId: number | null;
  ox: number;
  oy: number;
}

export interface AssaultWavePlan {
  goAt: number;
  assignments: EscortAssignment[];
  unitIds: number[];
}

const TRAIN_CYCLE = ['spearman', 'footman', 'archer', 'crossbowman', 'heavy_swordsman', 'knight'] as const;

export function classifyCombatRole(type: string): CombatRole {
  if (type === 'trebuchet' || type === 'ballista') return 'siege';
  if (type === 'archer' || type === 'crossbowman') return 'ranged';
  if (type === 'knight') return 'cavalry';
  if (type === 'spearman' || type === 'footman' || type === 'heavy_swordsman') return 'melee';
  return 'other';
}

export function computeWallReserveLimit(totalRanged: number, hasWorkshopOrSiege: boolean): number {
  if (totalRanged <= 0) return 0;
  // اترك نصف الرماة على الأقل متاحين لمرافقة الهجمات وحماية المنجنيق
  const fieldReserve = hasWorkshopOrSiege ? Math.max(2, Math.ceil(totalRanged * 0.55)) : Math.ceil(totalRanged * 0.45);
  return Math.max(0, totalRanged - fieldReserve);
}

export function pickCombinedTrainType(
  counts: { melee: number; ranged: number; cavalry: number },
  ti: number,
  hasIntruder: boolean
): string {
  if (hasIntruder && counts.melee < 4) {
    return ti % 2 === 0 ? 'spearman' : 'footman';
  }
  const desiredRanged = Math.max(2, Math.ceil(counts.melee * 0.8));
  if (counts.ranged < desiredRanged) {
    return counts.ranged % 2 === 0 ? 'archer' : 'crossbowman';
  }
  if (counts.melee < Math.max(2, counts.ranged)) {
    return ti % 3 === 0 ? 'heavy_swordsman' : (ti % 2 === 0 ? 'spearman' : 'footman');
  }
  return TRAIN_CYCLE[ti % TRAIN_CYCLE.length];
}

export function planCombinedAssaultWave(params: {
  combatUnits: AiCombatUnitInfo[];
  routeOpen: boolean;
  hasIntruder: boolean;
  demo: boolean;
  time: number;
  firstAttackTime: number;
  regroupTime: number;
  lastAttackTime: number;
  waveTarget: number;
  smart: boolean;
  rallyPoint: [number, number];
}): AssaultWavePlan | null {
  const {
    combatUnits,
    routeOpen,
    hasIntruder,
    demo,
    time,
    firstAttackTime,
    regroupTime,
    lastAttackTime,
    waveTarget,
    smart,
    rallyPoint,
  } = params;

  if (!routeOpen || hasIntruder) return null;
  if (!demo && time <= firstAttackTime) return null;

  const eligible = combatUnits.filter(
    (u) => u.orderType === 'idle' && !u.onWall && !u.naval
  );
  if (eligible.length === 0) return null;

  const trebuchets = eligible.filter((u) => u.type === 'trebuchet');
  const ballistas = eligible.filter((u) => u.type === 'ballista');
  const siege = [...trebuchets, ...ballistas];
  const ranged = eligible.filter((u) => classifyCombatRole(u.type) === 'ranged');
  const melee = eligible.filter((u) => classifyCombatRole(u.type) === 'melee');
  const cavalry = eligible.filter((u) => classifyCombatRole(u.type) === 'cavalry');
  const protectors = [...ranged, ...melee, ...cavalry];

  // لا ترسل المنجنيق أو الباليستا بمفردهما أبداً دون حراسة
  if (siege.length > 0 && protectors.length === 0) return null;

  const elapsed = time - lastAttackTime;
  const minSiegeEscorts = Math.min(4, siege.length * 2);
  const siegeWaveReady =
    siege.length > 0 &&
    ((ranged.length >= 2 && melee.length + cavalry.length >= 2) ||
      (eligible.length >= waveTarget && protectors.length >= minSiegeEscorts) ||
      (elapsed > regroupTime && protectors.length >= minSiegeEscorts));

  const rolesPresent =
    (ranged.length > 0 ? 1 : 0) +
    (melee.length > 0 ? 1 : 0) +
    (cavalry.length > 0 ? 1 : 0);

  // بدون آلات حصار: انتظر تشكيلة مختلطة من أكثر من نوع ما لم يطل الانتظار
  const mixedWaveReady =
    siege.length === 0 &&
    ((protectors.length >= waveTarget && (rolesPresent >= 2 || elapsed > regroupTime * 0.6)) ||
      (elapsed > regroupTime && protectors.length >= 4 && (rolesPresent >= 2 || protectors.length >= 6)));

  if (!siegeWaveReady && !mixedWaveReady) return null;

  const wave = [...siege, ...protectors];
  const assignments: EscortAssignment[] = [];
  const anchors = trebuchets.length > 0 ? trebuchets : ballistas;

  if (anchors.length > 0) {
    for (const s of anchors) {
      assignments.push({
        id: s.id,
        role: 'siege',
        escortId: null,
        paceId: null,
        ox: 0,
        oy: 0,
      });
    }
    if (trebuchets.length > 0) {
      for (const b of ballistas) {
        const anchor = anchors[assignments.length % anchors.length];
        assignments.push({
          id: b.id,
          role: 'ranged_guard',
          escortId: anchor.id,
          paceId: anchor.id,
          ox: -2.4,
          oy: 0,
        });
      }
    }

    // توزيع الرماة والنشابين حول آلات الحصار لحمايتها من المشاة
    const rangedOffsets: [number, number][] = [
      [-1.8, -1.0],
      [1.8, -1.0],
      [-2.6, 0.8],
      [2.6, 0.8],
      [0, -2.0],
    ];
    ranged.forEach((u, idx) => {
      const anchor = anchors[idx % anchors.length];
      const [ox, oy] = rangedOffsets[Math.floor(idx / anchors.length) % rangedOffsets.length];
      assignments.push({
        id: u.id,
        role: 'ranged_guard',
        escortId: anchor.id,
        paceId: anchor.id,
        ox,
        oy,
      });
    });

    // تخصيص مشاة (رماحين/سيافين) كدرع أمامي قريب لكل آلة حصار، والبقية كطليعة متزامنة
    const meleeOffsets: [number, number][] = [
      [-1.3, 2.3],
      [1.3, 2.3],
      [0, 2.8],
    ];
    const closeGuardsPerAnchor = 2;
    let meleeGuardBudget = anchors.length * closeGuardsPerAnchor;
    // نفضّل الرماحين والسيافين الثقيلين للحراسة القريبة
    const sortedMelee = [...melee].sort((a, b) => {
      const rank = (t: string) => (t === 'spearman' ? 0 : t === 'heavy_swordsman' ? 1 : 2);
      return rank(a.type) - rank(b.type);
    });
    sortedMelee.forEach((u, idx) => {
      if (idx < meleeGuardBudget) {
        const anchor = anchors[idx % anchors.length];
        const [ox, oy] = meleeOffsets[Math.floor(idx / anchors.length) % meleeOffsets.length];
        assignments.push({
          id: u.id,
          role: 'melee_guard',
          escortId: anchor.id,
          paceId: anchor.id,
          ox,
          oy,
        });
      } else {
        assignments.push({
          id: u.id,
          role: 'vanguard',
          escortId: null,
          paceId: anchors[0].id,
          ox: 0,
          oy: 0,
        });
      }
    });

    for (const c of cavalry) {
      assignments.push({
        id: c.id,
        role: 'vanguard',
        escortId: null,
        paceId: anchors[0].id,
        ox: 0,
        oy: 0,
      });
    }
  } else {
    // موجة مختلطة بدون آلات حصار: الجميع يتزامن مع أبطأ وحدة في التشكيلة
    let slowest = wave[0];
    for (const u of wave) {
      if (u.speed < slowest.speed) slowest = u;
    }
    for (const u of wave) {
      assignments.push({
        id: u.id,
        role: 'vanguard',
        escortId: null,
        paceId: u.id === slowest.id ? null : slowest.id,
        ox: 0,
        oy: 0,
      });
    }
  }

  let goAt = 0;
  if (smart) {
    let maxTravel = 0;
    for (const u of wave) {
      const dist = Math.hypot(u.cx - rallyPoint[0], u.cy - rallyPoint[1]);
      maxTravel = Math.max(maxTravel, dist / Math.max(0.25, u.speed));
    }
    goAt = time + Math.min(75, maxTravel * 1.45 + 4);
  }

  return {
    goAt,
    assignments,
    unitIds: wave.map((u) => u.id),
  };
}
