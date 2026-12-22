import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_RES, MAX_POP_CAP, calculatePopState } from './rules';

async function loadEngine() {
  (globalThis as any).window = globalThis;
  (globalThis as any).self = globalThis;
  return await import('./engine.js');
}

test('headless AI vs AI soak test runs 6000 ticks with bounded resources, valid positions, and progression', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('hard', true);
  const G = sim.getG();
  assert.ok(G, 'Game state initialized');

  for (let tick = 0; tick < 6000; tick++) {
    sim.update(0.05);
    if (G.over) break;
  }

  for (let T = 0; T < 2; T++) {
    for (const k of ['food', 'gold', 'iron', 'wood', 'stone']) {
      const v = G.res[T][k];
      assert.ok(Number.isFinite(v), `res[${T}].${k} finite`);
      assert.ok(v >= 0 && v <= MAX_RES, `res[${T}].${k}=${v} within [0, ${MAX_RES}]`);
    }
    const pop = calculatePopState(G.structs.values(), G.units.values(), T);
    assert.ok(pop.cap <= MAX_POP_CAP, `pop cap ${pop.cap} <= ${MAX_POP_CAP}`);
  }

  for (const u of G.units.values()) {
    assert.ok(Number.isFinite(u.px) && Number.isFinite(u.py), `unit ${u.id} finite position`);
    assert.ok(Number.isFinite(u.hp) && u.hp > 0, `unit ${u.id} valid hp`);
    assert.ok(u.px >= 0 && u.px <= sim.COLS - u.size, `unit ${u.id} px in bounds`);
    assert.ok(u.py >= 0 && u.py <= sim.ROWS - u.size, `unit ${u.id} py in bounds`);
  }

  const builtTypes = new Set<string>();
  for (const s of G.structs.values()) {
    if (s.team < 2 && s.built) builtTypes.add(s.type);
    assert.ok(Number.isFinite(s.hp), `struct ${s.id} finite hp`);
  }
  assert.ok(builtTypes.has('house'), 'AI builds houses');
  assert.ok(builtTypes.has('farm'), 'AI builds farms');
  assert.ok(builtTypes.has('barracks'), 'AI builds barracks');

  // Verify wall damage invariant inside live engine
  const wall = [...G.structs.values()].find((s: any) => s.type === 'wall' && s.team === 1);
  if (wall) {
    const startHp = wall.hp;
    sim.damage(wall, 50, 0, 'footman');
    assert.equal(wall.hp, startHp, 'footman deals 0 damage to wall');
    sim.damage(wall, 50, 0, 'trebuchet');
    assert.equal(wall.hp, startHp - 50, 'trebuchet damages wall');
  }
});

test('moveGroup places 2x2 siege engines on walkable 2x2 tiles and resolves off-grid findPath stalls', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const G = sim.getG();
  const keep = G.keep[0];
  const openX = sim.CASTLE[0].box.x0 - 6;
  const openY = sim.CASTLE[0].box.y0 - 4;
  const treb = sim.makeUnit('trebuchet', 0, openX, openY);
  const bal = sim.makeUnit('ballista', 0, openX - 4, openY);

  // Command right on top of team 0's Keep
  sim.moveGroup([treb, bal], keep.x + 1, keep.y + 1);

  for (const siege of [treb, bal]) {
    assert.equal(siege.order.type, 'move');
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const sid = G.sg[sim.idx(siege.order.x + dx, siege.order.y + dy)];
        assert.equal(sid, 0, `siege target (${siege.order.x + dx},${siege.order.y + dy}) must not overlap struct`);
      }
    }
  }

  // Test off-grid findPath escape when cx,cy overlaps a solid struct edge
  treb.cx = keep.x - 1;
  treb.cy = keep.y;
  treb.px = keep.x - 1.2;
  treb.py = keep.y;
  const escaped = sim.findPath(treb, (x: number, y: number) => x === openX && y === openY, false, false);
  assert.ok(Array.isArray(escaped) && escaped.length > 0, '2x2 siege escapes invalid edge cell via findPath');

  const startPx = bal.px;
  const startPy = bal.py;
  for (let i = 0; i < 40; i++) sim.update(0.05);
  assert.ok(Math.hypot(bal.px - startPx, bal.py - startPy) > 0.5, 'ballista smoothly moves toward valid destination');
});

test('buried resource deposits under buildings are excluded from findNearestDeposit and gather orders', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const G = sim.getG();
  G.res[0].wood = 1000;
  G.res[0].stone = 1000;

  // Find a team 0 deposit cell and cover the whole 2x2 footprint cleanly
  const [r0, r1] = sim.TEAM[0].rows;
  let depCell: [number, number] | null = null;
  for (let y = r0; y < r1 - 1 && !depCell; y++) {
    for (let x = 0; x < sim.COLS - 1; x++) {
      if (sim.DEP[sim.idx(x, y)] && sim.canPlace(0, 'house', x, y, 2, 2)) {
        depCell = [x, y];
        break;
      }
    }
  }
  assert.ok(depCell, 'Found valid deposit cell for building placement test');
  const [dx, dy] = depCell!;
  const house = sim.placeStruct(0, 'house', dx, dy, 2, 2);
  assert.ok(house, 'House placed over deposit cell');

  const found = sim.findNearestDeposit(0, dx, dy, null);
  assert.ok(!found || found[0] !== dx || found[1] !== dy, 'Buried cell is not returned by findNearestDeposit');

  const worker = [...G.units.values()].find((u: any) => u.team === 0 && u.type === 'worker');
  assert.ok(worker);
  sim.execCmd(0, { c: 'gather', k: 'dep', x: dx, y: dy, ids: [worker.id] });
  assert.notEqual(worker.order.type, 'gather', 'Worker is not ordered to gather from buried deposit cell');
});

test('rescueFromMoat resets carryAmt, cargo, velocity, and path cleanly', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const moatRow = sim.MOAT_TOPS[1];
  const worker = sim.makeUnit('worker', 0, 140, moatRow);
  worker.vx = 1.2;
  worker.vy = -0.8;
  worker.path = [[140, moatRow - 1]];
  worker.cargo = 'gold';
  worker.carryAmt = 16;

  sim.rescueFromMoat();
  assert.equal(worker.carryAmt, 0);
  assert.equal(worker.cargo, null);
  assert.equal(worker.vx, 0);
  assert.equal(worker.vy, 0);
  assert.deepEqual(worker.path, []);
});

test('work command rejects non-working units and makeSnap encodes combat target id', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const G = sim.getG();
  const keep = G.keep[0];
  keep.hp -= 50;

  const openY = sim.CASTLE[0].box.y0 - 4;
  const moatRow = sim.MOAT_TOPS[1];
  const treb = sim.makeUnit('trebuchet', 0, 134, openY);
  const bal = sim.makeUnit('ballista', 0, 130, openY);
  const ship = sim.makeUnit('warship', 0, 120, moatRow);
  const boat = sim.makeUnit('fishing_boat', 0, 122, moatRow);
  const worker = [...G.units.values()].find((u: any) => u.team === 0 && u.type === 'worker');
  assert.ok(worker);

  sim.execCmd(0, {
    c: 'work',
    k: 'repair',
    id: keep.id,
    ids: [treb.id, bal.id, ship.id, boat.id, worker.id],
  });

  assert.equal(treb.order.type, 'idle');
  assert.equal(bal.order.type, 'idle');
  assert.equal(ship.order.type, 'idle');
  assert.equal(boat.order.type, 'idle');
  assert.equal(worker.order.type, 'repair');

  const enemy = [...G.units.values()].find((u: any) => u.team === 1);
  assert.ok(enemy);
  treb.tgt = enemy;
  bal.tgt = G.keep[1];
  const snap = sim.makeSnap();
  const trebRow = snap.u.find((row: any[]) => row[0] === treb.id);
  const balRow = snap.u.find((row: any[]) => row[0] === bal.id);
  assert.equal(trebRow[17], enemy.id);
  assert.equal(balRow[17], -G.keep[1].id);
});

test('starting resources are 140 food / 100 gold with zero passive income until gathered', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const G = sim.getG();

  assert.deepEqual(G.res[0], { food: 140, gold: 100, iron: 60, wood: 180, stone: 160 });

  // Run 200 ticks (10s) with idle units and verify no passive income accrues
  for (let i = 0; i < 200; i++) sim.update(0.05);
  assert.equal(G.res[0].food, 140, 'food does not passively increase');
  assert.equal(G.res[0].gold, 100, 'gold does not passively increase');

  // Place a built farm near Keep 0 while keeping all workers occupied on wood deposit
  const workers = [...G.units.values()].filter((u: any) => u.team === 0 && u.type === 'worker');
  assert.ok(workers.length >= 2, 'at least 2 starting workers');
  const woodCell = sim.findNearestDeposit(0, G.keep[0].x, G.keep[0].y, 'wood');
  assert.ok(woodCell, 'found team 0 wood deposit');
  sim.execCmd(0, { c: 'gather', k: 'dep', x: woodCell[0], y: woodCell[1], ids: workers.map((w: any) => w.id) });

  let farmPos: [number, number] | null = null;
  for (let r = 3; r < 14 && !farmPos; r++) {
    for (let dy = -r; dy <= r && !farmPos; dy++) {
      for (let dx = -r; dx <= r && !farmPos; dx++) {
        const fx = G.keep[0].x + dx;
        const fy = G.keep[0].y + dy;
        if (sim.canPlace(0, 'farm', fx, fy, 2, 2)) {
          farmPos = [fx, fy];
        }
      }
    }
  }
  assert.ok(farmPos, 'found valid farm placement near Keep 0');
  const farm = sim.placeStruct(0, 'farm', farmPos![0], farmPos![1], 2, 2);
  farm.built = true;
  farm.hp = farm.maxHp;

  const foodBeforeIdleFarm = G.res[0].food;
  for (let i = 0; i < 40; i++) sim.update(0.05);
  assert.equal(G.res[0].food, foodBeforeIdleFarm, 'built farm produces 0 passive food without workers');

  // Assign worker 0 to gather food from the farm
  sim.execCmd(0, { c: 'gather', k: 'farm', id: farm.id, ids: [workers[0].id] });
  assert.equal(workers[0].order.type, 'gather');
  assert.equal(workers[0].order.k, 'farm');

  // Find nearest team 0 gold deposit and assign worker 1 to gather gold
  const goldCell = sim.findNearestDeposit(0, G.keep[0].x, G.keep[0].y, 'gold');
  assert.ok(goldCell, 'found team 0 gold deposit');
  sim.execCmd(0, { c: 'gather', k: 'dep', x: goldCell[0], y: goldCell[1], ids: [workers[1].id] });
  assert.equal(workers[1].order.type, 'gather');

  // Run enough ticks for both workers to walk, harvest, and return resources to Keep
  for (let i = 0; i < 800; i++) {
    sim.update(0.05);
    if (G.res[0].food > foodBeforeIdleFarm && G.res[0].gold > 100) break;
  }

  assert.ok(G.res[0].food > foodBeforeIdleFarm, `food increased via farm gathering (${G.res[0].food})`);
  assert.ok(G.res[0].gold > 100, `gold increased via gold deposit gathering (${G.res[0].gold})`);
});

test('map dimensions are 300x300 with symmetric castles, moats, resource deposits, and strategic mines', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const G = sim.getG();

  assert.equal(sim.COLS, 300);
  assert.equal(sim.ROWS, 300);
  assert.equal(sim.DEP.length, 90000);
  assert.equal(sim.MOAT_TOPS[0] + sim.MOAT_TOPS[1] + 3, 300);
  assert.equal(sim.CASTLE[0].cx + sim.CASTLE[1].cx, 300);
  assert.equal(sim.CASTLE[0].cy + sim.CASTLE[1].cy, 300);

  // Verify bilateral symmetry of all resource deposits
  for (let y = 0; y < sim.ROWS; y++) {
    for (let x = 0; x < sim.COLS; x++) {
      assert.equal(
        sim.DEP[sim.idx(x, y)],
        sim.DEP[sim.idx(sim.COLS - 1 - x, sim.ROWS - 1 - y)],
        `DEP mismatch at (${x}, ${y})`
      );
    }
  }

  // Verify neutral mines are symmetric and placed inside neutral zone
  const mines = [...G.structs.values()].filter((s: any) => s.type === 'mine');
  assert.equal(mines.length, sim.STRATEGIC_MINES.length * 2);
  for (const m of mines) {
    assert.ok(m.y > sim.MOAT_TOPS[0] + 2 && m.y < sim.MOAT_TOPS[1] - 1, `mine (${m.x},${m.y}) inside neutral zone`);
    const mirror = mines.find((o: any) => o.x === sim.COLS - 2 - m.x && o.y === sim.ROWS - 2 - m.y);
    assert.ok(mirror, `mine at (${m.x},${m.y}) has mirrored pair`);
  }

  // Verify A* pathfinding across wide 300-tile distance runs quickly
  const runner = sim.makeUnit('knight', 0, 20, sim.CASTLE[0].box.y0 - 4);
  const t0 = performance.now();
  const longPath = sim.findPath(runner, (x: number, y: number) => x === 270 && y === sim.CASTLE[0].box.y0 - 4, false, false, (x: number, y: number) => Math.hypot(x - 270, y - (sim.CASTLE[0].box.y0 - 4)));
  const dtMs = performance.now() - t0;
  assert.ok(Array.isArray(longPath) && longPath.length >= 200, 'finds 250-tile cross-map path');
  assert.ok(dtMs < 150, `cross-map findPath completed fast in ${dtMs.toFixed(1)}ms`);
});

test('terrain groundColor maintains low adjacent-tile contrast in home and neutral meadows', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const hexToRgb = (hex: string) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];

  const checkRegion = (yStart: number, yEnd: number, label: string) => {
    const diffs: number[] = [];
    const greens = new Set<string>();
    for (let y = yStart; y < yEnd; y++) {
      for (let x = 20; x < 100; x++) {
        if (sim.DEP[sim.idx(x, y)] || sim.DEP[sim.idx(x + 1, y)]) continue;
        const c1 = sim.groundColor(x, y);
        const c2 = sim.groundColor(x + 1, y);
        greens.add(c1);
        const [r1, g1, b1] = hexToRgb(c1);
        const [r2, g2, b2] = hexToRgb(c2);
        const maxChDelta = Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));
        diffs.push(maxChDelta);
      }
    }
    diffs.sort((a, b) => a - b);
    const median = diffs[Math.floor(diffs.length / 2)];
    assert.equal(median, 0, `${label} median adjacent tile delta (${median}) should be 0 (no checkerboard)`);
    assert.ok(greens.size >= 4, `${label} includes organic multi-tone variation (${greens.size} colors)`);
  };

  checkRegion(240, 285, 'home meadow');
  checkRegion(110, 190, 'neutral meadow');
});

test('biomeAt produces symmetric, diverse geographical biomes across the 300x300 map', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const counts: Record<string, number> = { meadow: 0, forest: 0, arid: 0, desert: 0, barren: 0 };

  for (let y = 0; y < sim.ROWS; y++) {
    for (let x = 0; x < sim.COLS; x++) {
      const b = sim.biomeAt(x, y);
      counts[b] = (counts[b] || 0) + 1;
      const mb = sim.biomeAt(sim.COLS - 1 - x, sim.ROWS - 1 - y);
      assert.equal(b, mb, `biome symmetry at (${x},${y})`);
    }
  }

  const total = sim.COLS * sim.ROWS;
  for (const k of ['meadow', 'forest', 'arid', 'desert', 'barren']) {
    assert.ok(counts[k] >= total * 0.04, `biome ${k} has meaningful coverage (${counts[k]} tiles)`);
  }
  assert.equal(sim.biomeAt(sim.CASTLE[0].cx | 0, sim.CASTLE[0].cy | 0), 'meadow', 'player castle sits on green meadow');
});

test('AI refuses solo trebuchet attacks and dispatches synchronized combined-arms siege escorts', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('hard', false);
  const G = sim.getG();
  G.ai[1] = { team: 1, d: { think: 0.3, inc: 1.65, start: 1.8, train: 1.5, queue: 3, builds: 2, first: 170, wave: 8, grow: 3, maxWave: 38, regroup: 90, trebs: 6, smart: true, raid: 70, wallArchers: 10, name: 'صعب' }, t: 0, ti: 0, wave: 8, lastAtk: 0, skip: 0 };
  G.t = 300;

  // Build bridges across both moats so route is open
  for (const mTop of sim.MOAT_TOPS) {
    const br = sim.placeStruct(1, 'bridge', 154, mTop, 2, 3);
    assert.ok(br, `bridge placed at moat ${mTop}`);
    br.built = true;
    br.hp = br.maxHp;
  }

  // Spawn a lone trebuchet for Team 1 outside its front gate
  const baseY = sim.CASTLE[1].box.y1 + 5;
  const treb = sim.makeUnit('trebuchet', 1, 148, baseY);
  sim.aiThink(G.ai[1]);
  assert.equal(treb.order.type, 'idle', 'lone trebuchet must not be dispatched solo');

  // Spawn combined-arms escorts (archers, crossbowmen, spearman, footman, knight)
  const arch = sim.makeUnit('archer', 1, 145, baseY);
  const xbow = sim.makeUnit('crossbowman', 1, 152, baseY);
  const spear = sim.makeUnit('spearman', 1, 147, baseY + 2);
  const foot = sim.makeUnit('footman', 1, 151, baseY + 2);
  const knight = sim.makeUnit('knight', 1, 144, baseY - 1);

  sim.aiThink(G.ai[1]);

  assert.equal(treb.order.type, 'assault', 'trebuchet launches with combined wave');
  assert.equal(arch.order.type, 'assault');
  assert.equal(arch.order.escortId, treb.id, 'archer escorts trebuchet');
  assert.equal(xbow.order.escortId, treb.id, 'crossbowman escorts trebuchet');
  assert.equal(spear.order.escortId, treb.id, 'spearman guards trebuchet');
  assert.equal(foot.order.escortId, treb.id, 'footman guards trebuchet');
  assert.equal(knight.order.paceId, treb.id, 'fast knight paces with trebuchet instead of rushing solo');

  // Clear AI timer interference and step 400 ticks (20s) to verify synchronized march across map
  G.ai[0] = null;
  G.ai[1] = null;
  const trebStartY = treb.py;
  for (let i = 0; i < 400; i++) sim.update(0.05);

  assert.ok(treb.py > trebStartY + 5, `trebuchet advances south toward enemy (${trebStartY} -> ${treb.py})`);
  assert.ok(Math.hypot(arch.px - treb.px, arch.py - treb.py) < 7, 'archer stays close to protect trebuchet while marching');
  assert.ok(Math.hypot(spear.px - treb.px, spear.py - treb.py) < 7, 'spearman stays close to shield trebuchet');
  assert.ok(Math.hypot(knight.px - treb.px, knight.py - treb.py) < 10, 'knight paces with siege group instead of abandoning it');

  // Spawn an enemy footman intercepting the trebuchet and verify escorts protect the trebuchet
  const enemyInf = sim.makeUnit('footman', 0, Math.round(treb.px + 2), Math.round(treb.py + 5));
  sim.execCmd(0, { c: 'attack', id: treb.id, ids: [enemyInf.id] });
  const trebHpBefore = treb.hp;
  for (let i = 0; i < 160; i++) sim.update(0.05);
  assert.ok(!treb.dead && treb.hp > trebHpBefore * 0.5, 'trebuchet survives infantry ambush thanks to combined-arms escorts');
  assert.ok(enemyInf.dead || enemyInf.hp < enemyInf.maxHp * 0.4, 'escorts intercept and defeat/cripple attacking infantry');
});

test('doMove finishes cleanly on sub-tile offsets and mixed groups cross bridges without oscillating', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const G = sim.getG();

  // 1. Sub-tile doMove freeze regression: unit at (o.x + 0.42, o.y + 0.42) moving to (o.x, o.y)
  const ox = 150;
  const oy = sim.CASTLE[0].box.y0 - 6;
  const soldier = sim.makeUnit('footman', 0, ox, oy);
  soldier.px = ox + 0.42;
  soldier.py = oy + 0.42;
  sim.execCmd(0, { c: 'move', x: ox, y: oy, ids: [soldier.id] });
  assert.equal(soldier.order.type, 'move');
  for (let i = 0; i < 20; i++) sim.update(0.05);
  assert.equal(soldier.order.type, 'idle', 'sub-tile move completes cleanly instead of hanging in move forever');
  assert.equal(soldier.moving, false, 'completed soldier stops moving cleanly');

  // 2. Mixed group + trebuchet crosses a built 2x3 bridge cleanly and settles without oscillating
  const br = sim.placeStruct(0, 'bridge', 154, sim.MOAT_TOPS[1], 2, 3);
  assert.ok(br);
  br.built = true;
  br.hp = br.maxHp;

  const destY = sim.MOAT_TOPS[1] - 6;
  const squad = [
    sim.makeUnit('footman', 0, 154, sim.MOAT_TOPS[1] + 5),
    sim.makeUnit('spearman', 0, 155, sim.MOAT_TOPS[1] + 5),
    sim.makeUnit('archer', 0, 154, sim.MOAT_TOPS[1] + 6),
    sim.makeUnit('knight', 0, 155, sim.MOAT_TOPS[1] + 6),
    sim.makeUnit('trebuchet', 0, 154, sim.MOAT_TOPS[1] + 8),
  ];
  sim.moveGroup(squad, 154, destY);

  for (let i = 0; i < 600; i++) sim.update(0.05);

  for (const u of squad) {
    assert.ok(u.py < sim.MOAT_TOPS[1], `unit ${u.type} crossed bridge to neutral bank (py=${u.py})`);
    assert.equal(u.order.type, 'idle', `unit ${u.type} completed move and returned to idle`);
  }

  // Verify idle units remain calm without endless back-and-forth jitter
  const snapshotPos = squad.map((u: any) => ({ id: u.id, x: u.px, y: u.py }));
  for (let i = 0; i < 60; i++) sim.update(0.05);
  for (const p of snapshotPos) {
    const u = G.units.get(p.id);
    assert.ok(Math.hypot(u.px - p.x, u.py - p.y) < 0.15, `settled ${u.type} does not jitter/oscillate while idle`);
    assert.equal(u.moving, false, `settled ${u.type} does not play treadmill moving flag`);
  }
});

test('command validation blocks non-integer placement stacking, prototype keys, bad queue indices, NaN rally, and mule commands', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const G = sim.getG();
  const keep = G.keep[0];
  G.res[0].wood = 1000;
  G.res[0].stone = 1000;
  G.res[0].food = 1000;

  // Find a valid open 2x2 cell in team 0 territory
  let open: [number, number] | null = null;
  for (let y = sim.CASTLE[0].box.y1 + 4; y < sim.ROWS - 4 && !open; y++) {
    for (let x = 100; x < 200; x++) {
      if (sim.canPlace(0, 'house', x, y, 2, 2)) {
        open = [x, y];
        break;
      }
    }
  }
  assert.ok(open);
  const [hx, hy] = open!;

  // Non-integer coordinates must be rejected so buildings cannot stack bypassing G.sg
  const countBefore = G.structs.size;
  assert.equal(sim.canPlace(0, 'house', hx + 0.5, hy + 0.5, 2, 2), false);
  sim.execCmd(0, { c: 'place', type: 'house', x: hx + 0.5, y: hy + 0.5, w: 2, h: 2, ids: [] });
  sim.execCmd(0, { c: 'place', type: 'house', x: hx, y: hy, w: 2, h: 2, ids: [] });
  sim.execCmd(0, { c: 'place', type: 'house', x: hx, y: hy, w: 2, h: 2, ids: [] });
  assert.equal(G.structs.size, countBefore + 1, 'only one valid integer-aligned house placed');

  // Prototype property keys must never be accepted for train or place
  sim.execCmd(0, { c: 'train', type: 'toString' });
  sim.execCmd(0, { c: 'train', type: 'constructor' });
  sim.execCmd(0, { c: 'place', type: 'toString', x: hx + 4, y: hy, w: 1, h: 1, ids: [] });
  assert.equal(keep.queue.length, 0);
  assert.equal(G.structs.size, countBefore + 1);

  // cancel_train must reject NaN, null, string, and fractional indices
  sim.execCmd(0, { c: 'train', type: 'worker' });
  assert.equal(keep.queue.length, 1);
  for (const badIdx of [NaN, null, '0', 0.5, -1, 1]) {
    sim.execCmd(0, { c: 'cancel_train', id: keep.id, idx: badIdx });
    assert.equal(keep.queue.length, 1, `bad idx ${String(badIdx)} must not cancel queue item`);
  }
  sim.execCmd(0, { c: 'cancel_train', id: keep.id, idx: 0 });
  assert.equal(keep.queue.length, 0, 'valid integer index 0 cancels queue item');

  // Non-finite rally coords must not coerce to (0, 0)
  keep.rally = null;
  sim.execCmd(0, { c: 'rally', id: keep.id, x: NaN, y: NaN });
  assert.equal(keep.rally, null, 'NaN rally is ignored');
  sim.execCmd(0, { c: 'rally', id: keep.id, x: 4294967296 + hx, y: hy });
  assert.equal(keep.rally, null, 'overflowing rally coordinate is ignored');

  // execCmd ignores mules and non-plain command payloads, and damage blocks walls without attackerType
  const mule = sim.makeUnit('mule', 0, hx + 4, hy);
  sim.execCmd(0, { c: 'move', x: hx + 8, y: hy, ids: [mule.id] });
  assert.equal(mule.order.type, 'idle', 'mule cannot be commanded directly via execCmd');
  sim.execCmd(0, ['invalid']);

  // Repair command with only a mule does not treat mule as a worker (falls back cleanly)
  const worker = [...G.units.values()].find((u: any) => u.team === 0 && u.type === 'worker');
  keep.hp = keep.maxHp - 100;
  sim.execCmd(0, { c: 'repair', id: keep.id, ids: [mule.id] });
  assert.equal(mule.order.type, 'idle');
  assert.equal(worker.order.type, 'repair', 'fallback assigns actual worker instead of mule');

  // Wall cannot be damaged even if attackerType is omitted/empty
  const wall = [...G.structs.values()].find((s: any) => s.type === 'wall' && s.team === 1);
  assert.ok(wall);
  const wHp = wall.hp;
  sim.damage(wall, 100, 0);
  sim.damage(wall, 100, 0, '');
  assert.equal(wall.hp, wHp, 'wall remains invulnerable when attackerType is missing');
});

test('mine capture clears obstacle lock, killed mules obey respawn cooldown, defend keeps siege safe, and cargo clears on deposit', async () => {
  const { createHeadlessSim } = await loadEngine();
  const sim = createHeadlessSim('normal', false);
  const G = sim.getG();
  G.ai[0] = null;
  G.ai[1] = null;

  // 1. Obstacle cleared when a mine flips to unit's own team
  const mine = [...G.structs.values()].find((s: any) => s.type === 'mine');
  assert.ok(mine);
  const foot = sim.makeUnit('footman', 0, mine.x - 1, mine.y);
  foot.obstacle = mine;
  sim.damage(mine, mine.maxHp + 10, 0, 'footman');
  assert.equal(mine.team, 0);
  sim.update(0.05);
  assert.equal(foot.obstacle, null, 'obstacle cleared after mine flips to same team');

  // 2. First mule spawns immediately after capture, then killed mule respects respawn cooldown
  const firstMule = G.units.get(mine.muleId);
  assert.ok(firstMule, 'mule spawns immediately after mine capture');
  sim.damage(firstMule, firstMule.maxHp + 10, 1, 'archer');
  assert.equal(G.units.has(firstMule.id), false);
  sim.update(0.05);
  assert.equal(mine.muleId, 0, 'killed mule does not respawn instantly on the next tick');
  for (let i = 0; i < 250; i++) sim.update(0.05); // 12.5s
  assert.ok(mine.muleId > 0 && G.units.has(mine.muleId), 'mule respawns after cooldown elapses');

  // 3. Defend command does not send trebuchet/ballista on solo assault
  const openY = sim.CASTLE[0].box.y0 - 8;
  const treb = sim.makeUnit('trebuchet', 0, 148, openY);
  const bal = sim.makeUnit('ballista', 0, 152, openY);
  sim.execCmd(0, { c: 'grp', k: 'defend', ids: [treb.id, bal.id] });
  assert.notEqual(treb.order.type, 'assault', 'defend must not launch trebuchet into enemy base');
  assert.notEqual(bal.order.type, 'assault', 'defend must not launch ballista into enemy base');

  // 4. Worker clears cargo on resource deposit return
  const keep = G.keep[0];
  const worker = [...G.units.values()].find((u: any) => u.team === 0 && u.type === 'worker');
  worker.px = keep.x - 0.5;
  worker.py = keep.y + 1;
  worker.cx = keep.x - 1;
  worker.cy = keep.y + 1;
  worker.order = { type: 'gather', k: 'farm', target: keep };
  worker.phase = 'return';
  worker.cargo = 'food';
  worker.carryAmt = 20;
  sim.update(0.05);
  assert.equal(worker.carryAmt, 0);
  assert.equal(worker.cargo, null, 'worker cargo resets to null after depositing at keep');

  // 5. doWork aborts if target structure switches to another team
  worker.order = { type: 'repair', target: mine };
  mine.team = 1;
  mine.hp = mine.maxHp - 50;
  sim.update(0.05);
  assert.equal(worker.order.type, 'idle', 'worker refuses to repair enemy structure');
});



