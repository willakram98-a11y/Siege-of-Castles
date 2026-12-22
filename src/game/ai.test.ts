import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCombatRole,
  computeWallReserveLimit,
  pickCombinedTrainType,
  planCombinedAssaultWave,
  type AiCombatUnitInfo,
} from './ai';

function makeUnitInfo(id: number, type: string, cx = 150, cy = 40): AiCombatUnitInfo {
  const speeds: Record<string, number> = {
    trebuchet: 0.55,
    ballista: 0.75,
    heavy_swordsman: 1.2,
    crossbowman: 1.3,
    archer: 1.4,
    footman: 1.5,
    spearman: 1.55,
    knight: 2.8,
  };
  return {
    id,
    type,
    cx,
    cy,
    speed: speeds[type] ?? 1.4,
    onWall: false,
    naval: false,
    orderType: 'idle',
  };
}

test('planCombinedAssaultWave never sends a lone trebuchet without protectors', () => {
  const plan = planCombinedAssaultWave({
    combatUnits: [makeUnitInfo(1, 'trebuchet'), makeUnitInfo(2, 'trebuchet')],
    routeOpen: true,
    hasIntruder: false,
    demo: false,
    time: 400,
    firstAttackTime: 170,
    regroupTime: 90,
    lastAttackTime: 0,
    waveTarget: 8,
    smart: true,
    rallyPoint: [150, 248],
  });
  assert.equal(plan, null);
});

test('planCombinedAssaultWave pairs archers and melee escorts with trebuchets and sets synchronized pace', () => {
  const units: AiCombatUnitInfo[] = [
    makeUnitInfo(10, 'trebuchet', 148, 42),
    makeUnitInfo(11, 'archer', 145, 40),
    makeUnitInfo(12, 'crossbowman', 152, 41),
    makeUnitInfo(13, 'spearman', 149, 44),
    makeUnitInfo(14, 'footman', 151, 44),
    makeUnitInfo(15, 'knight', 140, 38),
  ];

  const plan = planCombinedAssaultWave({
    combatUnits: units,
    routeOpen: true,
    hasIntruder: false,
    demo: false,
    time: 300,
    firstAttackTime: 170,
    regroupTime: 90,
    lastAttackTime: 0,
    waveTarget: 10,
    smart: true,
    rallyPoint: [150, 248],
  });

  assert.ok(plan, 'combined siege wave launches once trebuchet + ranged + melee escorts are ready');
  assert.ok(plan.goAt > 300, 'synchronized goAt waits for slowest siege engine to reach rally');

  const byId = new Map(plan.assignments.map((a) => [a.id, a]));
  assert.equal(byId.get(10)?.role, 'siege');
  assert.equal(byId.get(11)?.role, 'ranged_guard');
  assert.equal(byId.get(11)?.escortId, 10);
  assert.equal(byId.get(12)?.role, 'ranged_guard');
  assert.equal(byId.get(12)?.escortId, 10);
  assert.equal(byId.get(13)?.role, 'melee_guard');
  assert.equal(byId.get(13)?.escortId, 10);
  assert.equal(byId.get(14)?.role, 'melee_guard');
  assert.equal(byId.get(14)?.escortId, 10);
  assert.equal(byId.get(15)?.role, 'vanguard');
  assert.equal(byId.get(15)?.paceId, 10);
});

test('planCombinedAssaultWave synchronizes non-siege mixed waves to the slowest member', () => {
  const units: AiCombatUnitInfo[] = [
    makeUnitInfo(1, 'knight', 145, 40),
    makeUnitInfo(2, 'knight', 146, 40),
    makeUnitInfo(3, 'footman', 150, 42),
    makeUnitInfo(4, 'spearman', 151, 42),
    makeUnitInfo(5, 'archer', 149, 41),
    makeUnitInfo(6, 'heavy_swordsman', 148, 40),
    makeUnitInfo(7, 'archer', 152, 41),
    makeUnitInfo(8, 'footman', 153, 42),
  ];

  const plan = planCombinedAssaultWave({
    combatUnits: units,
    routeOpen: true,
    hasIntruder: false,
    demo: false,
    time: 300,
    firstAttackTime: 170,
    regroupTime: 90,
    lastAttackTime: 0,
    waveTarget: 8,
    smart: true,
    rallyPoint: [150, 248],
  });

  assert.ok(plan);
  const byId = new Map(plan.assignments.map((a) => [a.id, a]));
  assert.equal(byId.get(6)?.paceId, null, 'slowest unit (heavy_swordsman) is the pace anchor');
  assert.equal(byId.get(1)?.paceId, 6, 'fast knight paces with slowest core unit');
  assert.equal(byId.get(5)?.paceId, 6, 'archer paces with slowest core unit');
});

test('computeWallReserveLimit preserves ranged escorts for siege and field waves', () => {
  assert.equal(computeWallReserveLimit(4, true), 1);
  assert.equal(computeWallReserveLimit(6, true), 2);
  assert.equal(computeWallReserveLimit(2, true), 0);
});

test('pickCombinedTrainType balances ranged escorts and melee vanguard', () => {
  assert.equal(classifyCombatRole(pickCombinedTrainType({ melee: 4, ranged: 0, cavalry: 1 }, 0, false)), 'ranged');
  assert.equal(classifyCombatRole(pickCombinedTrainType({ melee: 0, ranged: 4, cavalry: 0 }, 0, false)), 'melee');
});
