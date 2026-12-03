const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../js/collage-core.js');

function makeItems(n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    timeSeconds: i * 10,
    createdAt: i,
  }));
}

test('chooseGrid 横屏 16:9 用 2x4', () => {
  assert.deepEqual(core.chooseGrid(16 / 9), { cols: 2, rows: 4 });
});

test('chooseGrid 竖屏 9:16 用 4x2', () => {
  assert.deepEqual(core.chooseGrid(9 / 16), { cols: 4, rows: 2 });
});

test('chooseGrid 4:3、1:1、21:9 都用 2x4', () => {
  assert.deepEqual(core.chooseGrid(4 / 3), { cols: 2, rows: 4 });
  assert.deepEqual(core.chooseGrid(1), { cols: 2, rows: 4 });
  assert.deepEqual(core.chooseGrid(21 / 9), { cols: 2, rows: 4 });
});

test('formatTime 支持分钟和小时', () => {
  assert.equal(core.formatTime(83), '01:23');
  assert.equal(core.formatTime(3723), '01:02:03');
});

test('capScreenshots 只保留时间最早的 100 张', () => {
  const result = core.capScreenshots(makeItems(101));
  assert.equal(result.items.length, 100);
  assert.equal(result.items[0].id, 's0');
  assert.equal(result.items[99].id, 's99');
  assert.equal(result.droppedCount, 1);
});

test('buildSheets 17 张切成 8/8/1', () => {
  const sheets = core.buildSheets(makeItems(17));
  assert.deepEqual(sheets.map(s => s.length), [8, 8, 1]);
  assert.deepEqual(sheets[0], ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 's7']);
});
