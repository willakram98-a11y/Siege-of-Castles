export interface ScreenBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface UnitLike {
  id: number;
  team: number;
  type: string;
  cx: number;
  cy: number;
  size?: number;
  dead?: boolean;
}

/**
 * Normalizes two screen coordinates into an axis-aligned bounding box.
 */
export function normalizeBox(x0: number, y0: number, x1: number, y1: number): ScreenBox {
  const minX = Math.min(x0, x1);
  const minY = Math.min(y0, y1);
  const maxX = Math.max(x0, x1);
  const maxY = Math.max(y0, y1);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Checks whether a 2D screen point is inside or near the bounding box within a margin.
 */
export function isPointInBox(px: number, py: number, box: ScreenBox, margin = 0): boolean {
  return (
    px >= box.minX - margin &&
    px <= box.maxX + margin &&
    py >= box.minY - margin &&
    py <= box.maxY + margin
  );
}

/**
 * Checks whether a 2D circle overlaps or is inside the bounding box.
 */
export function isCircleInBox(
  cx: number,
  cy: number,
  radius: number,
  box: ScreenBox
): boolean {
  const nearestX = Math.max(box.minX, Math.min(cx, box.maxX));
  const nearestY = Math.max(box.minY, Math.min(cy, box.maxY));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy <= radius * radius;
}

/**
 * Filters living friendly units whose screen projection intersects the selection box.
 */
export function filterUnitsInBox<T extends UnitLike>(
  units: Iterable<T>,
  box: ScreenBox,
  projectFn: (u: T) => [number, number],
  playerTeam: number,
  margin = 0
): T[] {
  const selected: T[] = [];
  for (const u of units) {
    if (u.dead || u.team !== playerTeam) continue;
    const [sx, sy] = projectFn(u);
    const radius = Math.max(10, (u.size || 1) * 8);
    if (isCircleInBox(sx, sy, radius + margin, box)) {
      selected.push(u);
    }
  }
  return selected;
}

/**
 * Formats a user-facing Arabic message summarizing the selected military units.
 */
export function formatSelectionSummary(
  units: UnitLike[],
  unitNames: Record<string, string> = {
    worker: 'عمال',
    mule: 'بغال',
    spearman: 'رماح',
    footman: 'سيافين',
    heavy_swordsman: 'سيافين ثقيلين',
    archer: 'رماة',
    crossbowman: 'نشابين',
    knight: 'فرسان',
    ballista: 'باليستا',
    trebuchet: 'منجنيق',
    fishing_boat: 'قوارب صيد',
    warship: 'سفن حربية',
  }
): string {
  if (!units || units.length === 0) return '';
  const counts: Record<string, number> = {};
  for (const u of units) {
    counts[u.type] = (counts[u.type] || 0) + 1;
  }
  const parts: string[] = [];
  for (const [type, count] of Object.entries(counts)) {
    const name = unitNames[type] || type;
    parts.push(`${count} ${name}`);
  }
  return `تم تحديد ${parts.join(' و ')}`;
}
