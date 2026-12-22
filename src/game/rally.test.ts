import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTrainingBuilding,
  validateRallyTarget,
  resolveSpawnMoveTarget,
  pickActiveTrainingStruct,
  type StructLike,
} from './rally';

const makeStruct = (overrides: Partial<StructLike> = {}): StructLike => ({
  id: 1,
  type: 'keep',
  team: 0,
  x: 20,
  y: 50,
  w: 4,
  h: 4,
  built: true,
  demo: false,
  dead: false,
  rally: null,
  ...overrides,
});

test('isTrainingBuilding identifies all active training buildings owned by team', () => {
  assert.equal(isTrainingBuilding(makeStruct({ type: 'keep', team: 0 }), 0), true);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'barracks', team: 0 }), 0), true);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'archery', team: 0 }), 0), true);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'stable', team: 0 }), 0), true);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'workshop', team: 0 }), 0), true);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'shipyard', team: 0 }), 0), true);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'tower', team: 0 }), 0), false);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'farm', team: 0 }), 0), false);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'workshop', built: false }), 0), false);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'workshop', demo: true }), 0), false);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'keep', dead: true }), 0), false);
  assert.equal(isTrainingBuilding(makeStruct({ type: 'keep', team: 1 }), 0), false);
});

test('validateRallyTarget rejects out-of-bounds and unbridged moat tiles', () => {
  const isMoat = (y: number) => y >= 28 && y <= 30;
  const structAt = (x: number, y: number) =>
    x === 10 && y === 29 ? { type: 'bridge', built: true } : null;

  assert.deepEqual(validateRallyTarget(-1, 10, 50, 60, isMoat, structAt), {
    valid: false,
    reason: 'bounds',
  });
  assert.deepEqual(validateRallyTarget(50, 10, 50, 60, isMoat, structAt), {
    valid: false,
    reason: 'bounds',
  });
  assert.deepEqual(validateRallyTarget(15, 29, 50, 60, isMoat, structAt), {
    valid: false,
    reason: 'water',
  });
  assert.deepEqual(validateRallyTarget(10, 29, 50, 60, isMoat, structAt), {
    valid: true,
  });
  assert.deepEqual(validateRallyTarget(25, 40, 50, 60, isMoat, structAt), {
    valid: true,
  });
});

test('resolveSpawnMoveTarget clamps multi-tile units and finds nearest free tile when blocked', () => {
  // Exact tile free
  assert.deepEqual(
    resolveSpawnMoveTarget({ x: 12, y: 15 }, 1, 50, 60, () => true),
    { x: 12, y: 15 }
  );

  // Clamped for 2x2 unit near edge
  assert.deepEqual(
    resolveSpawnMoveTarget({ x: 49, y: 59 }, 2, 50, 60, () => true),
    { x: 48, y: 58 }
  );

  // Exact tile blocked, selects adjacent passable tile
  const res = resolveSpawnMoveTarget({ x: 20, y: 20 }, 1, 50, 60, (x, y) => !(x === 20 && y === 20));
  assert.ok(res !== null);
  assert.notDeepEqual(res, { x: 20, y: 20 });
  assert.ok(Math.hypot(res.x - 20, res.y - 20) <= 1.5);

  // Null rally returns null
  assert.equal(resolveSpawnMoveTarget(null, 1, 50, 60, () => true), null);
});

test('pickActiveTrainingStruct prefers selected active training building over keep', () => {
  const keep = makeStruct({ id: 1, type: 'keep', team: 0 });
  const ws = makeStruct({ id: 2, type: 'workshop', team: 0 });
  const unbuiltWs = makeStruct({ id: 3, type: 'workshop', team: 0, built: false });

  assert.equal(pickActiveTrainingStruct(ws, keep, 0)?.id, 2);
  assert.equal(pickActiveTrainingStruct(unbuiltWs, keep, 0)?.id, 1);
  assert.equal(pickActiveTrainingStruct(null, keep, 0)?.id, 1);
  assert.equal(pickActiveTrainingStruct(null, makeStruct({ dead: true }), 0), null);
});

test('validateRallyTarget rejects non-finite coordinates and unbuilt bridges', () => {
  const isMoat = (y: number) => y >= 28 && y <= 30;
  const structAt = (x: number, y: number) =>
    x === 10 && y === 29 ? { type: 'bridge', built: false } : null;

  assert.deepEqual(validateRallyTarget(NaN, 10, 50, 60, isMoat, structAt), {
    valid: false,
    reason: 'bounds',
  });
  assert.deepEqual(validateRallyTarget(10, Infinity, 50, 60, isMoat, structAt), {
    valid: false,
    reason: 'bounds',
  });
  assert.deepEqual(validateRallyTarget(10, 29, 50, 60, isMoat, structAt), {
    valid: false,
    reason: 'water',
  });
});

