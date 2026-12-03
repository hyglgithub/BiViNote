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

function mapOf(items) {
  return Object.fromEntries(items.map(item => [item.id, item]));
}

test('中间插入且后面有多张拼图：推挤到末尾并新增一张', () => {
  const items = makeItems(24);
  let sheets = core.buildSheets(items);
  const newItem = { id: 'x', timeSeconds: 35, createdAt: 1000 };
  items.push(newItem);
  sheets = core.insertItem(sheets, newItem, mapOf(items));
  assert.deepEqual(sheets.map(s => s.length), [8, 8, 8, 1]);
  assert.ok(sheets[0].includes('x'));
  assert.equal(sheets[3][0], 's23');
});

test('中间插入且后面只有一张拼图：尾部重拼为均匀的 6/6/5', () => {
  const items = makeItems(16);
  let sheets = core.buildSheets(items);
  const newItem = { id: 'x', timeSeconds: 35, createdAt: 1000 };
  items.push(newItem);
  sheets = core.insertItem(sheets, newItem, mapOf(items));
  assert.deepEqual(sheets.map(s => s.length), [6, 6, 5]);
});

test('插入到最后一张且已满：新增末尾拼图（8/8/1）', () => {
  const items = makeItems(16);
  let sheets = core.buildSheets(items);
  const newItem = { id: 'x', timeSeconds: 200, createdAt: 1000 };
  items.push(newItem);
  sheets = core.insertItem(sheets, newItem, mapOf(items));
  assert.deepEqual(sheets.map(s => s.length), [8, 8, 1]);
});

test('按时间顺序逐张添加 15 张：切分为 8/7，而非 5/5/5', () => {
  const items = [];
  let sheets = [];
  for (let i = 0; i < 15; i++) {
    const item = { id: `s${i}`, timeSeconds: i * 10, createdAt: i };
    items.push(item);
    sheets = core.insertItem(sheets, item, mapOf(items));
  }
  assert.deepEqual(sheets.map(s => s.length), [8, 7]);
});

test('删除且后面有多张拼图：当前留空，后面完全不动', () => {
  const items = makeItems(24);
  const sheets = core.removeItem(core.buildSheets(items), 's3', mapOf(items));
  assert.deepEqual(sheets.map(s => s.length), [7, 8, 8]);
  assert.deepEqual(sheets[1], ['s8', 's9', 's10', 's11', 's12', 's13', 's14', 's15']);
});

test('删除且后面只有一张拼图：当前和后面重拼', () => {
  const items = makeItems(16);
  const sheets = core.removeItem(core.buildSheets(items), 's3', mapOf(items));
  assert.deepEqual(sheets.map(s => s.length), [8, 7]);
});

test('删除唯一一张拼图的最后一张：移除空拼图', () => {
  const items = makeItems(3);
  const sheets = core.removeItem(core.buildSheets(items), 's0', mapOf(items));
  assert.deepEqual(sheets.map(s => s.length), [2]);
});

test('normalizeSheets 超过 15 张时全量重拼', () => {
  const items = makeItems(16);
  const many = items.map(item => [item.id]);
  const sheets = core.normalizeSheets(many, mapOf(items));
  assert.deepEqual(sheets.map(s => s.length), [8, 8]);
});
