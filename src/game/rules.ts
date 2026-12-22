export const TRAINING_BUILDING_TYPES = [
  'keep',
  'barracks',
  'archery',
  'stable',
  'workshop',
  'shipyard',
] as const;

export type TrainingBuildingType = (typeof TRAINING_BUILDING_TYPES)[number];

export const UNIT_REQUIRED_BUILDING: Record<string, TrainingBuildingType> = {
  worker: 'keep',
  spearman: 'barracks',
  footman: 'barracks',
  heavy_swordsman: 'barracks',
  archer: 'archery',
  crossbowman: 'archery',
  knight: 'stable',
  ballista: 'workshop',
  trebuchet: 'workshop',
  fishing_boat: 'shipyard',
  warship: 'shipyard',
};

export const BUILDING_ARABIC_NAMES: Record<string, string> = {
  keep: 'مركز المدينة',
  house: 'المنزل',
  farm: 'المزرعة',
  mine: 'المنجم الاستراتيجي',
  barracks: 'الثكنات',
  archery: 'ميدان الرماية',
  stable: 'الإصطبل',
  workshop: 'ورشة العمل',
  shipyard: 'دار البناء',
  wall: 'السور',
  gate: 'البوابة',
  tower: 'البرج',
  bridge: 'الجسر',
};

export const MAX_RES = 1000;
export const MAX_POP_CAP = 1000;
export const KEEP_POP_CAP = 8;
export const HOUSE_POP_CAP = 6;
export const TOWER_MAX_GARRISON = 3;
export const MAX_TRAIN_QUEUE = 30;

export const STARTING_RESOURCES = {
  food: 140,
  gold: 100,
  iron: 60,
  wood: 180,
  stone: 160,
} as const;

export function createStartingResources(
  multiplier: number = 1
): Record<'food' | 'gold' | 'iron' | 'wood' | 'stone', number> {
  return {
    food: clampResource(STARTING_RESOURCES.food * multiplier),
    gold: clampResource(STARTING_RESOURCES.gold * multiplier),
    iron: clampResource(STARTING_RESOURCES.iron * multiplier),
    wood: clampResource(STARTING_RESOURCES.wood * multiplier),
    stone: clampResource(STARTING_RESOURCES.stone * multiplier),
  };
}

export function clampResource(value: number, maxRes: number = MAX_RES): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(maxRes, value));
}

export function addResourceCapped(
  res: Record<string, number>,
  key: string,
  amount: number,
  maxRes: number = MAX_RES
): number {
  const before = clampResource(res[key] || 0, maxRes);
  if (!Number.isFinite(amount)) {
    res[key] = before;
    return 0;
  }
  const after = clampResource(before + amount, maxRes);
  res[key] = after;
  return after - before;
}

export interface RuleStructLike {
  id: number;
  type: string;
  team: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  built: boolean;
  demo?: boolean;
  dead?: boolean;
  queue?: Array<{ type: string; t: number }> | null;
  garrison?: Array<{ type: string; hp: number; maxHp: number }>;
  oreKind?: string;
}

export interface RuleUnitLike {
  id: number;
  type: string;
  team: number;
  dead?: boolean;
}

export function isTrainingBuildingType(type: string): boolean {
  return (TRAINING_BUILDING_TYPES as readonly string[]).includes(type);
}

export function getRequiredBuildingForUnit(unitType: string): TrainingBuildingType | null {
  if (typeof unitType !== 'string' || !Object.prototype.hasOwnProperty.call(UNIT_REQUIRED_BUILDING, unitType)) {
    return null;
  }
  return UNIT_REQUIRED_BUILDING[unitType];
}

export function getBuildingProducedUnits(buildingType: string): string[] {
  const units: string[] = [];
  for (const [unitType, reqBuilding] of Object.entries(UNIT_REQUIRED_BUILDING)) {
    if (reqBuilding === buildingType) {
      units.push(unitType);
    }
  }
  return units;
}

export function isActiveTeamStruct(s: RuleStructLike | null | undefined, team: number): boolean {
  return !!(s && !s.dead && s.built && !s.demo && s.team === team);
}

export function hasRequiredBuilding(
  structs: Iterable<RuleStructLike>,
  team: number,
  unitType: string
): boolean {
  const req = getRequiredBuildingForUnit(unitType);
  if (!req) return false;
  for (const s of structs) {
    if (isActiveTeamStruct(s, team) && s.type === req) {
      return true;
    }
  }
  return false;
}

export function findTrainingBuildingForUnit<T extends RuleStructLike>(
  unitType: string,
  structs: Iterable<T>,
  preferredStruct: T | null | undefined,
  team: number
): T | null {
  const req = getRequiredBuildingForUnit(unitType);
  if (!req) return null;
  if (
    preferredStruct &&
    isActiveTeamStruct(preferredStruct, team) &&
    preferredStruct.type === req &&
    (!preferredStruct.queue || preferredStruct.queue.length < MAX_TRAIN_QUEUE)
  ) {
    return preferredStruct;
  }
  let best: T | null = null;
  let bestLen = Infinity;
  for (const s of structs) {
    if (!isActiveTeamStruct(s, team) || s.type !== req) continue;
    const len = s.queue ? s.queue.length : 0;
    if (len < bestLen) {
      bestLen = len;
      best = s;
    }
  }
  return best;
}

export function calculatePopState(
  structs: Iterable<RuleStructLike>,
  units: Iterable<RuleUnitLike>,
  team: number
): { used: number; cap: number; queued: number; available: number } {
  let cap = 0;
  let queued = 0;
  let garrisoned = 0;
  for (const s of structs) {
    if (s.dead || s.team !== team) continue;
    if (s.garrison && s.garrison.length) {
      garrisoned += s.garrison.length;
    }
    if (!isActiveTeamStruct(s, team)) continue;
    if (s.type === 'keep') cap += KEEP_POP_CAP;
    else if (s.type === 'house') cap += HOUSE_POP_CAP;
    if (s.queue && s.queue.length) {
      for (const q of s.queue) {
        if (q.type !== 'mule') queued += 1;
      }
    }
  }
  let living = 0;
  for (const u of units) {
    if (u.dead || u.team !== team) continue;
    if (u.type === 'mule') continue;
    living += 1;
  }
  const used = living + garrisoned + queued;
  const clampedCap = Math.min(MAX_POP_CAP, cap);
  return {
    used,
    cap: clampedCap,
    queued,
    available: Math.max(0, clampedCap - used),
  };
}

export function canTrainUnitCheck(
  unitType: string,
  structs: Iterable<RuleStructLike>,
  units: Iterable<RuleUnitLike>,
  res: Record<string, number>,
  cost: Record<string, number> | undefined,
  team: number,
  preferredStruct?: RuleStructLike | null
): {
  ok: boolean;
  reason?: 'unknown' | 'building' | 'queue' | 'pop' | 'cost';
  requiredBuilding?: TrainingBuildingType | null;
} {
  const req = getRequiredBuildingForUnit(unitType);
  if (!req || !cost) return { ok: false, reason: 'unknown', requiredBuilding: null };
  const structList = Array.isArray(structs) ? structs : Array.from(structs);
  const prod = findTrainingBuildingForUnit(unitType, structList, preferredStruct, team);
  if (!prod) return { ok: false, reason: 'building', requiredBuilding: req };
  if (prod.queue && prod.queue.length >= MAX_TRAIN_QUEUE) {
    return { ok: false, reason: 'queue', requiredBuilding: req };
  }
  if (unitType !== 'mule') {
    const pop = calculatePopState(structList, units, team);
    if (pop.used >= pop.cap) {
      return { ok: false, reason: 'pop', requiredBuilding: req };
    }
  }
  for (const k of Object.keys(cost)) {
    if ((res[k] || 0) < cost[k]) {
      return { ok: false, reason: 'cost', requiredBuilding: req };
    }
  }
  return { ok: true, requiredBuilding: req };
}

/**
 * Crucial wall siege rule:
 * Walls ('wall') can ONLY be damaged/destroyed by the Catapult/Trebuchet ('trebuchet').
 * All other units (infantry, archers, crossbowmen, cavalry, ballista, warship, towers) deal 0 damage to walls.
 */
export function canDamageWall(attackerType: string): boolean {
  return attackerType === 'trebuchet';
}

export function isNavalUnitType(unitType: string): boolean {
  return unitType === 'fishing_boat' || unitType === 'warship';
}

export function canUnitWork(unitType: string): boolean {
  return (
    unitType !== 'trebuchet' &&
    unitType !== 'ballista' &&
    unitType !== 'mule' &&
    !isNavalUnitType(unitType)
  );
}

export function canGarrisonUnitType(unitType: string): boolean {
  return unitType === 'archer' || unitType === 'crossbowman';
}

export function canGarrisonTower(
  unitType: string,
  tower: RuleStructLike | null | undefined,
  team: number
): boolean {
  if (!canGarrisonUnitType(unitType)) return false;
  if (!isActiveTeamStruct(tower, team) || tower!.type !== 'tower') return false;
  const current = tower!.garrison ? tower!.garrison.length : 0;
  return current < TOWER_MAX_GARRISON;
}

export function getTowerFireStats(
  baseDmg: number,
  baseRange: number,
  baseCd: number,
  garrison: Array<{ type: string }> | undefined | null
): { shots: number; range: number; cd: number; arrowDamages: number[] } {
  const g = garrison || [];
  const count = g.length;
  const arrowDamages = [baseDmg];
  for (const unit of g) {
    arrowDamages.push(unit.type === 'crossbowman' ? baseDmg + 5 : baseDmg + 1);
  }
  return {
    shots: 1 + count,
    range: baseRange + count * 0.5,
    cd: Math.max(0.75, baseCd - count * 0.08),
    arrowDamages,
  };
}

export function touchesMoatWater(
  x: number,
  y: number,
  w: number,
  h: number,
  cols: number,
  rows: number,
  isMoatFn: (row: number) => boolean
): boolean {
  for (let dx = 0; dx < w; dx++) {
    const cx = x + dx;
    if (cx < 0 || cx >= cols) continue;
    if (y - 1 >= 0 && isMoatFn(y - 1)) return true;
    if (y + h < rows && isMoatFn(y + h)) return true;
  }
  return false;
}

export function flipMineOwnership<T extends RuleStructLike>(
  mine: T,
  newTeam: number
): T {
  mine.team = newTeam;
  mine.hp = mine.maxHp;
  mine.demo = false;
  return mine;
}

/**
 * Prevents friendly fire when targets (e.g. strategic mines) switch ownership mid-flight.
 */
export function shouldDamageTarget(
  attackerTeam: number | undefined,
  targetTeam: number | undefined
): boolean {
  if (attackerTeam === undefined || targetTeam === undefined) return true;
  return attackerTeam !== targetTeam;
}

/**
 * Computes the updated camera target (tx, tz) so the world point under the cursor
 * remains visually stationary on screen when orthographic zoom changes.
 */
export function computeAnchoredZoomTarget(
  oldTargetX: number,
  oldTargetZ: number,
  cursorWorldX: number,
  cursorWorldZ: number,
  oldZoom: number,
  newZoom: number
): { tx: number; tz: number } {
  if (!Number.isFinite(oldZoom) || !Number.isFinite(newZoom) || oldZoom <= 0 || newZoom <= 0) {
    return { tx: oldTargetX, tz: oldTargetZ };
  }
  const ratio = oldZoom / newZoom;
  return {
    tx: cursorWorldX - (cursorWorldX - oldTargetX) * ratio,
    tz: cursorWorldZ - (cursorWorldZ - oldTargetZ) * ratio,
  };
}

/**
 * Computes top-left grid coordinates for a building ghost centered around (cx, cy),
 * clamped to map bounds so rotating asymmetric structures does not drift off-cursor.
 */
export function computeGhostTopLeft(
  cx: number,
  cy: number,
  w: number,
  h: number,
  cols: number,
  rows: number
): { x: number; y: number } {
  return {
    x: Math.max(0, Math.min(cols - w, cx - Math.floor((w - 1) / 2))),
    y: Math.max(0, Math.min(rows - h, cy - Math.floor((h - 1) / 2))),
  };
}

