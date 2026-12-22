export interface GridPoint {
  x: number;
  y: number;
}

export interface StructLike {
  id: number;
  type: string;
  team: number;
  x: number;
  y: number;
  w: number;
  h: number;
  built: boolean;
  demo?: boolean;
  dead?: boolean;
  rally?: GridPoint | null;
}

/**
 * Returns true if the given structure is a completed, active troop-training building
 * owned by the specified team (optional team check when team is provided).
 */
export function isTrainingBuilding(s: StructLike | null | undefined, team?: number): boolean {
  if (!s || s.dead || !s.built || s.demo) return false;
  if (
    s.type !== 'keep' &&
    s.type !== 'barracks' &&
    s.type !== 'archery' &&
    s.type !== 'stable' &&
    s.type !== 'workshop' &&
    s.type !== 'shipyard'
  ) {
    return false;
  }
  if (team !== undefined && s.team !== team) return false;
  return true;
}

/**
 * Validates whether a map tile (x, y) can be used as a rally point.
 * Rejects out-of-bounds tiles and open unbridged moat tiles.
 */
export function validateRallyTarget(
  x: number,
  y: number,
  cols: number,
  rows: number,
  isMoatFn: (row: number) => boolean,
  structAtFn: (col: number, row: number) => { type: string; built?: boolean } | null | undefined
): { valid: boolean; reason?: 'bounds' | 'water' } {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { valid: false, reason: 'bounds' };
  }
  const gx = Math.floor(x);
  const gy = Math.floor(y);
  if (gx < 0 || gy < 0 || gx >= cols || gy >= rows) {
    return { valid: false, reason: 'bounds' };
  }
  if (isMoatFn(gy)) {
    const s = structAtFn(gx, gy);
    if (!s || s.type !== 'bridge' || s.built === false) {
      return { valid: false, reason: 'water' };
    }
  }
  return { valid: true };
}

/**
 * Resolves the destination cell [tx, ty] for a newly spawned unit moving to a rally point.
 * Clamps coordinates to accommodate multi-tile units (like trebuchets) and searches nearby
 * tiles if the exact target tile is blocked by an obstacle.
 */
export function resolveSpawnMoveTarget(
  rally: GridPoint | null | undefined,
  unitSize: number,
  cols: number,
  rows: number,
  canStandFn: (col: number, row: number) => boolean
): GridPoint | null {
  if (!rally) return null;
  const maxX = Math.max(0, cols - unitSize);
  const maxY = Math.max(0, rows - unitSize);
  const baseX = Math.max(0, Math.min(maxX, Math.floor(rally.x)));
  const baseY = Math.max(0, Math.min(maxY, Math.floor(rally.y)));

  if (canStandFn(baseX, baseY)) {
    return { x: baseX, y: baseY };
  }

  let best: GridPoint | null = null;
  let bestDist = Infinity;
  for (let r = 1; r <= 3; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = baseX + dx;
        const ny = baseY + dy;
        if (nx < 0 || ny < 0 || nx > maxX || ny > maxY) continue;
        if (!canStandFn(nx, ny)) continue;
        const d = Math.hypot(dx, dy);
        if (d < bestDist) {
          bestDist = d;
          best = { x: nx, y: ny };
        }
      }
    }
    if (best) return best;
  }

  return { x: baseX, y: baseY };
}

/**
 * Picks the active training building for UI actions: prefers the explicitly selected
 * friendly training building if still active, otherwise falls back to the player's Keep.
 */
export function pickActiveTrainingStruct<T extends StructLike>(
  selectedStruct: T | null | undefined,
  keep: T | null | undefined,
  team: number
): T | null {
  if (selectedStruct && isTrainingBuilding(selectedStruct, team)) {
    return selectedStruct;
  }
  if (keep && isTrainingBuilding(keep, team)) {
    return keep;
  }
  return null;
}
