import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RES,
  MAX_POP_CAP,
  KEEP_POP_CAP,
  HOUSE_POP_CAP,
  TOWER_MAX_GARRISON,
  clampResource,
  addResourceCapped,
  calculatePopState,
  canTrainUnitCheck,
  findTrainingBuildingForUnit,
  canDamageWall,
  canGarrisonTower,
  getTowerFireStats,
  touchesMoatWater,
  flipMineOwnership,
  isNavalUnitType,
  shouldDamageTarget,
  computeAnchoredZoomTarget,
  computeGhostTopLeft,
  canUnitWork,
  getRequiredBuildingForUnit,
  getBuildingProducedUnits,
  STARTING_RESOURCES,
  createStartingResources,
  type RuleStructLike,
  type RuleUnitLike,
} from './rules';

const mkStruct = (overrides: Partial<RuleStructLike> = {}): RuleStructLike => ({
  id: 1,
  type: 'keep',
  team: 0,
  x: 20,
  y: 50,
  w: 4,
  h: 4,
  hp: 500,
  maxHp: 500,
  built: true,
  demo: false,
  dead: false,
  queue: [],
  garrison: [],
  ...overrides,
});

const mkUnit = (overrides: Partial<RuleUnitLike> = {}): RuleUnitLike => ({
  id: 1,
  type: 'worker',
  team: 0,
  dead: false,
  ...overrides,
});

test('population cap scales with Keep (8) and Houses (+6), clamps at MAX_POP_CAP (1000), and excludes mules', () => {
  assert.equal(KEEP_POP_CAP, 8);
  assert.equal(HOUSE_POP_CAP, 6);
  assert.equal(MAX_POP_CAP, 1000);
  const structs: RuleStructLike[] = [
    mkStruct({ id: 1, type: 'keep', team: 0, queue: [{ type: 'worker', t: 1 }] }),
    mkStruct({ id: 2, type: 'house', team: 0, built: true }),
    mkStruct({ id: 3, type: 'house', team: 0, built: false }), // unbuilt house shouldn't count
    mkStruct({ id: 4, type: 'tower', team: 0, garrison: [{ type: 'archer', hp: 70, maxHp: 70 }] }),
    mkStruct({ id: 5, type: 'house', team: 1, built: true }), // enemy house shouldn't count
  ];
  const units: RuleUnitLike[] = [
    mkUnit({ id: 10, type: 'worker', team: 0 }),
    mkUnit({ id: 11, type: 'footman', team: 0 }),
    mkUnit({ id: 12, type: 'mule', team: 0 }), // mules don't consume pop cap
    mkUnit({ id: 13, type: 'footman', team: 1 }), // enemy unit
  ];

  const pop = calculatePopState(structs, units, 0);
  assert.equal(pop.cap, KEEP_POP_CAP + HOUSE_POP_CAP); // 8 + 6 = 14
  assert.equal(pop.used, 2 + 1 + 1); // 2 active non-mule units + 1 garrisoned archer + 1 queued worker
  assert.equal(pop.available, KEEP_POP_CAP + HOUSE_POP_CAP - 4);

  // Many houses cap cleanly at MAX_POP_CAP = 1000
  const manyHouses: RuleStructLike[] = [
    mkStruct({ id: 1, type: 'keep', team: 0 }),
    ...Array.from({ length: 200 }, (_, i) => mkStruct({ id: 100 + i, type: 'house', team: 0, built: true })),
  ];
  const cappedPop = calculatePopState(manyHouses, [], 0);
  assert.equal(cappedPop.cap, MAX_POP_CAP);
});

test('resource cap enforces MAX_RES = 1000 on clamping and additions', () => {
  assert.equal(MAX_RES, 1000);
  assert.equal(clampResource(-50), 0);
  assert.equal(clampResource(500), 500);
  assert.equal(clampResource(1500), 1000);

  const res = { food: 990, gold: 1000, wood: 200, iron: 60, stone: 160 };
  const gainedFood = addResourceCapped(res, 'food', 25);
  assert.equal(gainedFood, 10);
  assert.equal(res.food, 1000);

  const gainedGold = addResourceCapped(res, 'gold', 14);
  assert.equal(gainedGold, 0);
  assert.equal(res.gold, 1000);

  const gainedWood = addResourceCapped(res, 'wood', 50);
  assert.equal(gainedWood, 50);
  assert.equal(res.wood, 250);
});

test('dependency checks enforce dedicated production buildings and population cap (with Keep + Houses up to 1000)', () => {
  const keep = mkStruct({ id: 1, type: 'keep', team: 0 });
  const structs = [keep];
  const res = { food: 500, gold: 500, wood: 500, stone: 500, iron: 500 };

  // Without stable, knight is blocked by missing building
  const noStable = canTrainUnitCheck('knight', structs, [], res, { food: 55, gold: 45, iron: 30 }, 0);
  assert.equal(noStable.ok, false);
  assert.equal(noStable.reason, 'building');
  assert.equal(noStable.requiredBuilding, 'stable');

  // With stable built, knight can train
  const stable = mkStruct({ id: 2, type: 'stable', team: 0, w: 3, h: 2 });
  const withStable = canTrainUnitCheck('knight', [keep, stable], [], res, { food: 55, gold: 45, iron: 30 }, 0);
  assert.equal(withStable.ok, true);
  assert.equal(findTrainingBuildingForUnit('knight', [keep, stable], null, 0)?.id, 2);

  // Full Keep cap (8) blocks training until a house is built
  const keepFullUnits = Array.from({ length: KEEP_POP_CAP }, (_, i) => mkUnit({ id: 100 + i, type: 'spearman', team: 0 }));
  const fullPop = canTrainUnitCheck('knight', [keep, stable], keepFullUnits, res, { food: 55, gold: 45, iron: 30 }, 0);
  assert.equal(fullPop.ok, false);
  assert.equal(fullPop.reason, 'pop');

  // Building a house unlocks training
  const house = mkStruct({ id: 3, type: 'house', team: 0, built: true });
  const afterHouse = canTrainUnitCheck('knight', [keep, stable, house], keepFullUnits, res, { food: 55, gold: 45, iron: 30 }, 0);
  assert.equal(afterHouse.ok, true);
});

test('only trebuchet (catapult) can damage/destroy stone walls', () => {
  assert.equal(canDamageWall('trebuchet'), true);
  assert.equal(canDamageWall('ballista'), false);
  assert.equal(canDamageWall('footman'), false);
  assert.equal(canDamageWall('heavy_swordsman'), false);
  assert.equal(canDamageWall('spearman'), false);
  assert.equal(canDamageWall('archer'), false);
  assert.equal(canDamageWall('crossbowman'), false);
  assert.equal(canDamageWall('knight'), false);
  assert.equal(canDamageWall('warship'), false);
});

test('tower garrisoning allows up to 3 archers/crossbowmen and scales shots, range, and fire rate', () => {
  const tower = mkStruct({ id: 10, type: 'tower', team: 0, garrison: [] });
  assert.equal(canGarrisonTower('archer', tower, 0), true);
  assert.equal(canGarrisonTower('crossbowman', tower, 0), true);
  assert.equal(canGarrisonTower('footman', tower, 0), false);
  assert.equal(canGarrisonTower('archer', tower, 1), false);

  tower.garrison = [
    { type: 'archer', hp: 70, maxHp: 70 },
    { type: 'crossbowman', hp: 85, maxHp: 85 },
  ];
  const stats = getTowerFireStats(9, 5.5, 1.1, tower.garrison);
  assert.equal(stats.shots, 3);
  assert.equal(stats.range, 6.5);
  assert.ok(stats.cd < 1.1);
  assert.deepEqual(stats.arrowDamages, [9, 10, 14]);

  tower.garrison.push({ type: 'archer', hp: 70, maxHp: 70 });
  assert.equal(tower.garrison.length, TOWER_MAX_GARRISON);
  assert.equal(canGarrisonTower('archer', tower, 0), false);
});

test('shipyard must touch moat shoreline and naval units are identified cleanly', () => {
  const isMoat = (y: number) => (y >= 28 && y <= 30) || (y >= 89 && y <= 91);
  // Touching bottom moat at y=87..88 (y + h = 89)
  assert.equal(touchesMoatWater(10, 87, 2, 2, 50, 120, isMoat), true);
  // Touching top moat at y=31..32 (y - 1 = 30)
  assert.equal(touchesMoatWater(10, 31, 2, 2, 50, 120, isMoat), true);
  // Far from moat
  assert.equal(touchesMoatWater(10, 50, 2, 2, 50, 120, isMoat), false);

  assert.equal(isNavalUnitType('fishing_boat'), true);
  assert.equal(isNavalUnitType('warship'), true);
  assert.equal(isNavalUnitType('knight'), false);
});

test('strategic mine capture flips ownership and restores HP rather than destroying the mine', () => {
  const mine = mkStruct({ id: 50, type: 'mine', team: 2, hp: 0, maxHp: 600, oreKind: 'gold' });
  flipMineOwnership(mine, 0);
  assert.equal(mine.team, 0);
  assert.equal(mine.hp, 600);
  assert.equal(mine.demo, false);
});

test('canTrainUnitCheck and calculatePopState work with single-pass MapIterators', () => {
  const structMap = new Map<number, RuleStructLike>([
    [1, mkStruct({ id: 1, type: 'keep', team: 0, queue: [] })],
    [2, mkStruct({ id: 2, type: 'tower', team: 0, garrison: [{ type: 'archer', hp: 65, maxHp: 65 }] })],
  ]);
  const unitMap = new Map<number, RuleUnitLike>([
    [10, mkUnit({ id: 10, type: 'worker', team: 0 })],
    [11, mkUnit({ id: 11, type: 'footman', team: 0 })],
  ]);

  const pop = calculatePopState(structMap.values(), unitMap.values(), 0);
  assert.equal(pop.cap, KEEP_POP_CAP);
  assert.equal(pop.used, 3); // 2 active units + 1 garrisoned archer

  const chk = canTrainUnitCheck('worker', structMap.values(), unitMap.values(), { food: 200 }, { food: 35 }, 0);
  assert.equal(chk.ok, true);
});

test('shouldDamageTarget blocks friendly fire on same-team or newly captured mines', () => {
  assert.equal(shouldDamageTarget(0, 1), true);
  assert.equal(shouldDamageTarget(0, 2), true); // neutral mine
  assert.equal(shouldDamageTarget(0, 0), false); // own mine or own unit after mid-flight capture
  assert.equal(shouldDamageTarget(1, 1), false);
});

test('computeAnchoredZoomTarget preserves cursor world offset across zoom changes', () => {
  const center = computeAnchoredZoomTarget(25, 100, 25, 100, 20, 40);
  assert.deepEqual(center, { tx: 25, tz: 100 });

  const offCenter = computeAnchoredZoomTarget(25, 100, 35, 110, 20, 40);
  assert.deepEqual(offCenter, { tx: 30, tz: 105 });
});

test('computeGhostTopLeft keeps rotated asymmetric buildings centered on tapped tile without drifting', () => {
  const first = computeGhostTopLeft(20, 96, 3, 2, 50, 120);
  const rotated = computeGhostTopLeft(20, 96, 2, 3, 50, 120);
  const rotatedTwice = computeGhostTopLeft(20, 96, 3, 2, 50, 120);
  assert.deepEqual(first, { x: 19, y: 96 });
  assert.deepEqual(rotated, { x: 20, y: 95 });
  assert.deepEqual(rotatedTwice, first); // No drift back to tile 18!
});

test('canUnitWork restricts build/repair/demolish away from siege, mules, and ships', () => {
  assert.equal(canUnitWork('worker'), true);
  assert.equal(canUnitWork('footman'), true);
  assert.equal(canUnitWork('spearman'), true);
  assert.equal(canUnitWork('archer'), true);
  assert.equal(canUnitWork('knight'), true);
  assert.equal(canUnitWork('trebuchet'), false);
  assert.equal(canUnitWork('ballista'), false);
  assert.equal(canUnitWork('mule'), false);
  assert.equal(canUnitWork('fishing_boat'), false);
  assert.equal(canUnitWork('warship'), false);
});

test('starting resources begin at 140 food and 100 gold', () => {
  assert.equal(STARTING_RESOURCES.food, 140);
  assert.equal(STARTING_RESOURCES.gold, 100);
  assert.deepEqual(createStartingResources(), {
    food: 140,
    gold: 100,
    iron: 60,
    wood: 180,
    stone: 160,
  });
});

test('getBuildingProducedUnits returns each production building units and empty for others', () => {
  assert.deepEqual(getBuildingProducedUnits('keep'), ['worker']);
  assert.deepEqual(getBuildingProducedUnits('barracks'), ['spearman', 'footman', 'heavy_swordsman']);
  assert.deepEqual(getBuildingProducedUnits('archery'), ['archer', 'crossbowman']);
  assert.deepEqual(getBuildingProducedUnits('stable'), ['knight']);
  assert.deepEqual(getBuildingProducedUnits('workshop'), ['ballista', 'trebuchet']);
  assert.deepEqual(getBuildingProducedUnits('shipyard'), ['fishing_boat', 'warship']);
  assert.deepEqual(getBuildingProducedUnits('house'), []);
  assert.deepEqual(getBuildingProducedUnits('farm'), []);
  assert.deepEqual(getBuildingProducedUnits('tower'), []);
  assert.deepEqual(getBuildingProducedUnits('mine'), []);
  assert.deepEqual(getBuildingProducedUnits('wall'), []);
});

test('addResourceCapped ignores non-finite amounts and getRequiredBuildingForUnit rejects prototype keys', () => {
  const res = { food: 120, gold: 80 };
  assert.equal(addResourceCapped(res, 'food', NaN), 0);
  assert.equal(res.food, 120);
  assert.equal(addResourceCapped(res, 'gold', Infinity), 0);
  assert.equal(res.gold, 80);

  assert.equal(getRequiredBuildingForUnit('toString'), null);
  assert.equal(getRequiredBuildingForUnit('constructor'), null);
  assert.equal(getRequiredBuildingForUnit('__proto__'), null);
  assert.equal(getRequiredBuildingForUnit('trebuchet'), 'workshop');
});



