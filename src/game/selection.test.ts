import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeBox,
  isPointInBox,
  isCircleInBox,
  filterUnitsInBox,
  formatSelectionSummary,
  type UnitLike,
} from './selection';

test('normalizeBox correctly handles normal and inverted drag coordinates', () => {
  const box1 = normalizeBox(10, 20, 100, 150);
  assert.equal(box1.minX, 10);
  assert.equal(box1.minY, 20);
  assert.equal(box1.maxX, 100);
  assert.equal(box1.maxY, 150);
  assert.equal(box1.width, 90);
  assert.equal(box1.height, 130);

  // Inverted drag (bottom-right to top-left)
  const box2 = normalizeBox(100, 150, 10, 20);
  assert.equal(box2.minX, 10);
  assert.equal(box2.minY, 20);
  assert.equal(box2.maxX, 100);
  assert.equal(box2.maxY, 150);
});

test('isPointInBox correctly tests points inside and outside with margins', () => {
  const box = normalizeBox(50, 50, 150, 150);

  assert.equal(isPointInBox(100, 100, box), true);
  assert.equal(isPointInBox(50, 50, box), true);
  assert.equal(isPointInBox(45, 100, box), false);
  assert.equal(isPointInBox(45, 100, box, 10), true);
  assert.equal(isPointInBox(200, 200, box), false);
});

test('isCircleInBox detects intersection with rectangle', () => {
  const box = normalizeBox(100, 100, 200, 200);

  // Center inside
  assert.equal(isCircleInBox(150, 150, 10, box), true);
  // Edge touching/overlapping
  assert.equal(isCircleInBox(95, 150, 10, box), true);
  // Completely outside
  assert.equal(isCircleInBox(50, 150, 10, box), false);
  // Near corner
  assert.equal(isCircleInBox(95, 95, 10, box), true);
  assert.equal(isCircleInBox(80, 80, 10, box), false);
});

test('filterUnitsInBox filters only living friendly units in the box', () => {
  const units: UnitLike[] = [
    { id: 1, team: 0, type: 'footman', cx: 20, cy: 30, dead: false },
    { id: 2, team: 0, type: 'archer', cx: 22, cy: 32, dead: false },
    { id: 3, team: 1, type: 'footman', cx: 21, cy: 31, dead: false }, // Enemy
    { id: 4, team: 0, type: 'knight', cx: 20, cy: 30, dead: true },   // Dead
    { id: 5, team: 0, type: 'trebuchet', cx: 80, cy: 90, dead: false }, // Outside box
  ];

  // Screen coordinates mapping: (cx * 10, cy * 10)
  const projectFn = (u: UnitLike): [number, number] => [u.cx * 10, u.cy * 10];

  const box = normalizeBox(180, 280, 240, 340);
  const selected = filterUnitsInBox(units, box, projectFn, 0);

  assert.equal(selected.length, 2);
  assert.equal(selected[0].id, 1);
  assert.equal(selected[1].id, 2);
});

test('formatSelectionSummary generates correct Arabic summary label', () => {
  const empty = formatSelectionSummary([]);
  assert.equal(empty, '');

  const single = formatSelectionSummary([
    { id: 1, team: 0, type: 'footman', cx: 0, cy: 0 },
  ]);
  assert.equal(single, 'تم تحديد 1 سيافين');

  const multiple = formatSelectionSummary([
    { id: 1, team: 0, type: 'footman', cx: 0, cy: 0 },
    { id: 2, team: 0, type: 'footman', cx: 0, cy: 0 },
    { id: 3, team: 0, type: 'archer', cx: 0, cy: 0 },
    { id: 4, team: 0, type: 'spearman', cx: 0, cy: 0 },
  ]);
  assert.equal(multiple, 'تم تحديد 2 سيافين و 1 رماة و 1 رماح');
});
