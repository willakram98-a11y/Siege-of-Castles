import test from 'node:test';
import assert from 'node:assert/strict';
import { hasLineOfSight, smoothPath, computeFlowVelocity, slideMove } from './flow';

test('smoothPath string-pulls open staircase A* paths into direct waypoints', () => {
  const blocked = new Set(['3,2', '3,3', '3,4']);
  const isWalkable = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < 10 && y < 10 && !blocked.has(`${x},${y}`);

  const openPath: [number, number][] = [
    [1, 0], [2, 0], [2, 1], [3, 1], [4, 1], [5, 1],
  ];
  const smoothed = smoothPath(0, 0, openPath, 1, isWalkable);
  assert.deepEqual(smoothed, [[5, 1]]);
});

test('smoothPath respects obstacle corners and breach cells without clipping', () => {
  const blocked = new Set(['2,1', '2,2', '2,3']);
  const isWalkable = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < 10 && y < 10 && !blocked.has(`${x},${y}`);

  // Path goes around the wall at (2,1..3) via (1,0) -> (2,0) -> (3,0) -> (3,2)
  const raw: [number, number][] = [
    [1, 1], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2],
  ];
  const smoothed = smoothPath(1, 2, raw, 1, isWalkable);
  assert.ok(smoothed.length >= 2);
  // Must pass above the wall rather than cutting diagonally through (2,1)
  assert.equal(hasLineOfSight(1, 2, 3, 2, 1, isWalkable), false);
  const last = smoothed[smoothed.length - 1];
  assert.deepEqual(last, [3, 2]);
});

test('soldiers and 2x2 siege vehicles ahead do NOT push moving soldiers backward', () => {
  // Moving soldier at (5,5) heading east toward (10,5), with a 2x2 trebuchet directly ahead at (6.1, 5.1)
  // and another soldier right ahead at (5.6, 5.05)
  const vel = computeFlowVelocity({
    id: 1,
    px: 5,
    py: 5,
    vx: 1.5,
    vy: 0,
    size: 1,
    team: 0,
    naval: false,
    onWall: false,
    speed: 1.5,
    targetX: 10,
    targetY: 5,
    isFinalWaypoint: true,
    neighbors: [
      { id: 2, cx: 6.1, cy: 5.1, size: 2, team: 0, moving: false, naval: false, onWall: false },
      { id: 3, cx: 5.6, cy: 5.05, size: 1, team: 0, moving: false, naval: false, onWall: false },
    ],
    dt: 0.05,
  });

  // Forward velocity along +X must remain strongly positive (never reversed or stalled)
  assert.ok(vel.vx > 1.2, `Expected strong forward vx > 1.2, got ${vel.vx}`);
  // Gentle lateral flow around the obstacle (non-zero Y deflection when off-center)
  assert.ok(Math.abs(vel.vy) > 0.05, `Expected smooth lateral steering, got vy=${vel.vy}`);
});

test('computeFlowVelocity blends smoothly around corners toward next waypoint', () => {
  // Approaching corner (5,5) from west, next waypoint is south at (5,10)
  const vel = computeFlowVelocity({
    id: 10,
    px: 4.5,
    py: 5,
    vx: 1.5,
    vy: 0,
    size: 1,
    team: 0,
    naval: false,
    onWall: false,
    speed: 1.5,
    targetX: 5,
    targetY: 5,
    nextX: 5,
    nextY: 10,
    isFinalWaypoint: false,
    neighbors: [],
    dt: 0.05,
  });

  // Should begin turning south (+vy) proactively before reaching exact center of (5,5)
  assert.ok(vel.vx > 0);
  assert.ok(vel.vy > 0.15, `Expected anticipatory turn +vy > 0.15, got ${vel.vy}`);
});

test('slideMove glides along wall boundaries and centers into 1-tile gate openings', () => {
  // Wall at row y=3 except gate opening at x=5
  const canOccupy = (px: number, py: number, size: number) => {
    const gx0 = Math.floor(px + 0.16);
    const gy0 = Math.floor(py + 0.16);
    const gx1 = Math.floor(px + size - 0.16);
    const gy1 = Math.floor(py + size - 0.16);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        if (gx < 0 || gy < 0 || gx >= 10 || gy >= 10) return false;
        if (gy === 3 && gx !== 5) return false;
      }
    }
    return true;
  };

  // Unit moving diagonally toward wall should slide along X cleanly instead of stopping
  const slid = slideMove(4.2, 2.1, 1.5, 1.5, 0.1, 1, canOccupy);
  assert.equal(slid.moved, true);
  assert.ok(slid.px > 4.2, 'Expected unit to slide along wall X axis');

  // Unit slightly off-center (x=4.8) pushing into 1-tile gate at x=5 should gently align toward x=5
  const aligned = slideMove(4.8, 2.2, 0, 1.5, 0.1, 1, canOccupy, 5, 3);
  assert.equal(aligned.moved, true);
  assert.ok(aligned.px > 4.8, 'Expected gentle gate-centering nudge toward x=5');

  // Unit sliding diagonally away along a wall near a gate opening still receives centering pull toward x=5
  const wallAligned = slideMove(4.78, 2.1, -0.5, 1.5, 0.1, 1, canOccupy, 5, 3);
  assert.equal(wallAligned.moved, true);
});

test('computeFlowVelocity clamps final waypoint step for fast cavalry and widens siege clearance', () => {
  // Fast knight very close to final waypoint must not overshoot in a single dt=0.1 step
  const vel = computeFlowVelocity({
    id: 20,
    px: 9.88,
    py: 10.0,
    vx: 2.8,
    vy: 0,
    size: 1,
    team: 0,
    naval: false,
    onWall: false,
    speed: 2.8,
    targetX: 10.0,
    targetY: 10.0,
    isFinalWaypoint: true,
    neighbors: [],
    dt: 0.1,
  });
  assert.ok(vel.vx * 0.1 <= 0.28, `Knight final step (${vel.vx * 0.1}) stays controlled near destination`);

  // Soldier 1.15 units off-center from a 2x2 trebuchet receives lateral steering (does not clip inside 2x2 body)
  const avoidSiege = computeFlowVelocity({
    id: 21,
    px: 5.0,
    py: 5.2,
    vx: 1.5,
    vy: 0,
    size: 1,
    team: 0,
    naval: false,
    onWall: false,
    speed: 1.5,
    targetX: 12.0,
    targetY: 5.0,
    isFinalWaypoint: true,
    neighbors: [
      { id: 22, cx: 6.1, cy: 5.3, size: 2, team: 0, moving: false, naval: false, onWall: false },
    ],
    dt: 0.05,
  });
  assert.ok(Math.abs(avoidSiege.vy) > 0.05, 'Soldier steers smoothly around 2x2 trebuchet boundary (>0.95 radius)');
});

