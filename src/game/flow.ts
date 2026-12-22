export interface GridPoint {
  x: number;
  y: number;
}

export interface FlowNeighbor {
  id: number;
  cx: number;
  cy: number;
  size: number;
  team: number;
  moving: boolean;
  naval: boolean;
  onWall: boolean;
}

export interface FlowInput {
  id: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  size: number;
  team: number;
  naval: boolean;
  onWall: boolean;
  speed: number;
  targetX: number;
  targetY: number;
  nextX?: number | null;
  nextY?: number | null;
  isFinalWaypoint: boolean;
  corridor?: boolean;
  neighbors: FlowNeighbor[];
  dt: number;
}

export type WalkablePredicate = (ax: number, ay: number) => boolean;
export type ContinuousFootprintPredicate = (px: number, py: number, size: number) => boolean;

/**
 * Checks whether a unit footprint of `size` (1 or 2) can travel in a straight
 * continuous line from (x0, y0) to (x1, y1) without clipping unwalkable cells.
 * Friendly units/vehicles must NOT fail `isWalkable` — only terrain & impassable structures.
 */
export function hasLineOfSight(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  isWalkable: WalkablePredicate
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return isWalkable(Math.round(x0), Math.round(y0));

  const steps = Math.max(2, Math.ceil(dist * 4));
  const margin = 0.16;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const sx = x0 + dx * t;
    const sy = y0 + dy * t;
    const gx0 = Math.floor(sx + margin);
    const gy0 = Math.floor(sy + margin);
    const gx1 = Math.floor(sx + size - margin);
    const gy1 = Math.floor(sy + size - margin);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        if (!isWalkable(gx, gy)) return false;
      }
    }
  }
  return true;
}

/**
 * String-pulls an 8-connected A* grid path into smooth direct line-of-sight
 * waypoints while respecting unwalkable breach targets (e.g. enemy gates/buildings).
 */
export function smoothPath(
  startX: number,
  startY: number,
  rawPath: [number, number][],
  size: number,
  isWalkable: WalkablePredicate
): [number, number][] {
  if (!rawPath || rawPath.length <= 1) return rawPath ? rawPath.map(p => [p[0], p[1]]) : [];

  const out: [number, number][] = [];
  let curX = startX;
  let curY = startY;
  let i = 0;

  while (i < rawPath.length) {
    const [wx, wy] = rawPath[i];
    if (!isWalkable(wx, wy)) {
      out.push([wx, wy]);
      curX = wx;
      curY = wy;
      i++;
      continue;
    }

    // Do not skip past any unwalkable breach cell further along the path
    let maxWalkable = i;
    while (maxWalkable + 1 < rawPath.length && isWalkable(rawPath[maxWalkable + 1][0], rawPath[maxWalkable + 1][1])) {
      maxWalkable++;
    }

    let chosen = i;
    for (let j = maxWalkable; j > i; j--) {
      if (hasLineOfSight(curX, curY, rawPath[j][0], rawPath[j][1], size, isWalkable)) {
        chosen = j;
        break;
      }
    }

    const [nx, ny] = rawPath[chosen];
    out.push([nx, ny]);
    curX = nx;
    curY = ny;
    i = chosen + 1;
  }

  return out;
}

/**
 * Computes smooth SiegeUp!-style continuous army flow velocity:
 * - Direct steering toward waypoint with corner lookahead blending
 * - Soft lateral separation around nearby soldiers & vehicles (zero backward push,
 *   so units & vehicles never obstruct moving soldiers)
 * - Smooth exponential velocity blending across waypoints
 */
export function computeFlowVelocity(input: FlowInput): { vx: number; vy: number } {
  const {
    id,
    px,
    py,
    vx,
    vy,
    size,
    naval,
    onWall,
    speed,
    targetX,
    targetY,
    nextX,
    nextY,
    isFinalWaypoint,
    corridor,
    neighbors,
    dt,
  } = input;

  const toTx = targetX - px;
  const toTy = targetY - py;
  const dist = Math.hypot(toTx, toTy);

  if (dist < 1e-4 || speed <= 0) {
    const damp = Math.max(0, 1 - dt * 14);
    return { vx: vx * damp, vy: vy * damp };
  }

  let dirX = toTx / dist;
  let dirY = toTy / dist;

  // Anticipatory corner rounding toward the next waypoint (tighter in narrow corridors)
  const lookDist = corridor ? 0.45 : 0.85;
  const lookMax = corridor ? 0.25 : 0.45;
  if (!isFinalWaypoint && nextX != null && nextY != null && dist < lookDist) {
    const ndx = nextX - targetX;
    const ndy = nextY - targetY;
    const nlen = Math.hypot(ndx, ndy);
    if (nlen > 1e-4) {
      const lookWeight = (1 - dist / lookDist) * lookMax;
      const bx = dirX * (1 - lookWeight) + (ndx / nlen) * lookWeight;
      const by = dirY * (1 - lookWeight) + (ndy / nlen) * lookWeight;
      const blen = Math.hypot(bx, by) || 1;
      dirX = bx / blen;
      dirY = by / blen;
    }
  }

  // Smooth arrival deceleration ONLY on the final waypoint + clamp step to avoid fast-unit overshoot
  let desiredSpeed = speed;
  if (isFinalWaypoint) {
    if (dist < 0.45) {
      desiredSpeed = speed * Math.max(0.28, dist / 0.45);
    }
    if (dt > 1e-4 && desiredSpeed * dt > dist) {
      desiredSpeed = dist / dt;
    }
  }

  let desVx = dirX * desiredSpeed;
  let desVy = dirY * desiredSpeed;

  // Soft non-blocking separation: soldiers flow smoothly around peers and vehicles
  // without ever getting pushed backward or clipped through siege engines.
  const ucx = px + size * 0.5;
  const ucy = py + size * 0.5;
  let sepX = 0;
  let sepY = 0;

  for (let k = 0; k < neighbors.length; k++) {
    const n = neighbors[k];
    if (n.id === id || n.naval !== naval || n.onWall !== onWall) continue;
    const rx = ucx - n.cx;
    const ry = ucy - n.cy;
    const d = Math.hypot(rx, ry);
    const minSep = size === 2 && n.size === 2 ? 1.85 : size === 2 || n.size === 2 ? 1.35 : 0.74;
    if (d >= minSep) continue;

    let nx: number;
    let ny: number;
    if (d < 1e-4) {
      // Deterministic tiny lateral tie-breaker based on unit id parity
      const angle = ((id * 1.6180339) % 1) * Math.PI * 2;
      nx = Math.cos(angle);
      ny = Math.sin(angle);
    } else {
      nx = rx / d;
      ny = ry / d;
    }

    const strength = (minSep - d) / minSep;
    // Slight extra lateral slide past large vehicles or stationary peers
    const weight = n.size === 2 ? 0.65 : n.moving ? 0.6 : 0.8;
    sepX += nx * strength * weight;
    sepY += ny * strength * weight;
  }

  const sepLen = Math.hypot(sepX, sepY);
  if (sepLen > 1e-5) {
    // Project out backward component so soldiers & vehicles ahead NEVER stop or push a moving soldier back
    const backDot = sepX * dirX + sepY * dirY;
    if (backDot < 0) {
      sepX -= backDot * dirX;
      sepY -= backDot * dirY;
    }
    const latLen = Math.hypot(sepX, sepY);
    if (latLen > 1e-5) {
      const corridorScale = corridor ? (size === 2 ? 0.12 : 0.3) : 1;
      const arriveScale = isFinalWaypoint && dist < 0.65 ? Math.max(0.25, dist / 0.65) : 1;
      const maxLat = speed * 0.65 * corridorScale * arriveScale;
      const scale = Math.min(maxLat, latLen * speed * corridorScale * arriveScale) / latLen;
      desVx += sepX * scale;
      desVy += sepY * scale;

      // Re-cap total speed gently so lateral flow doesn't cause speed bursts
      const total = Math.hypot(desVx, desVy);
      const cap = desiredSpeed * 1.12;
      if (total > cap) {
        desVx = (desVx / total) * cap;
        desVy = (desVy / total) * cap;
      }
    }
  }

  const blend = Math.min(1, dt * 11);
  return {
    vx: vx + (desVx - vx) * blend,
    vy: vy + (desVy - vy) * blend,
  };
}

/**
 * Slides a unit's continuous position (px, py) by (vx * dt, vy * dt) against
 * static terrain/building collision ONLY (ignoring units/vehicles).
 * Falls back to axis-separated sliding so units glide along walls & gates cleanly.
 */
export function slideMove(
  px: number,
  py: number,
  vx: number,
  vy: number,
  dt: number,
  size: number,
  canOccupy: ContinuousFootprintPredicate,
  nudgeCenterX?: number,
  nudgeCenterY?: number
): { px: number; py: number; moved: boolean } {
  const dx = vx * dt;
  const dy = vy * dt;
  const stepLen = Math.hypot(dx, dy);
  if (stepLen < 1e-6) return { px, py, moved: false };

  // Sub-step if frame movement > 0.35 tiles so fast cavalry never tunnel thin walls
  const subSteps = Math.max(1, Math.ceil(stepLen / 0.35));
  const sdx = dx / subSteps;
  const sdy = dy / subSteps;

  let curX = px;
  let curY = py;
  let movedAny = false;

  for (let s = 0; s < subSteps; s++) {
    if (canOccupy(curX + sdx, curY + sdy, size)) {
      curX += sdx;
      curY += sdy;
      movedAny = true;
      continue;
    }
    let slidX = false;
    let slidY = false;
    if (Math.abs(sdx) > 1e-5 && canOccupy(curX + sdx, curY, size)) {
      curX += sdx;
      slidX = true;
      movedAny = true;
    }
    if (Math.abs(sdy) > 1e-5 && canOccupy(curX, curY + sdy, size)) {
      curY += sdy;
      slidY = true;
      movedAny = true;
    }
    // Center toward gate/bridge waypoint when blocked on an axis or sliding parallel along an obstacle
    if (nudgeCenterX != null && nudgeCenterY != null && (!slidX || !slidY)) {
      const pull = Math.min(0.18, stepLen * 0.9);
      const ex = nudgeCenterX - curX;
      const ey = nudgeCenterY - curY;
      if (!slidX && Math.abs(ex) > 0.02) {
        const nx = curX + Math.sign(ex) * Math.min(pull, Math.abs(ex));
        if (canOccupy(nx, curY, size)) {
          curX = nx;
          movedAny = true;
        }
      }
      if (!slidY && Math.abs(ey) > 0.02) {
        const ny = curY + Math.sign(ey) * Math.min(pull, Math.abs(ey));
        if (canOccupy(curX, ny, size)) {
          curY = ny;
          movedAny = true;
        }
      }
    }
  }

  return { px: curX, py: curY, moved: movedAny };
}
