(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.BiViNote = root.BiViNote || {};
    root.BiViNote.collageCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_SCREENSHOTS = 100;
  const MAX_SHEETS = 15;
  const CELLS_PER_SHEET = 8;
  const GRID_CANDIDATES = [{ cols: 2, rows: 4 }, { cols: 4, rows: 2 }];

  function sortItems(items) {
    return items.slice().sort((a, b) =>
      (a.timeSeconds || 0) - (b.timeSeconds || 0) ||
      (a.createdAt || 0) - (b.createdAt || 0) ||
      String(a.id).localeCompare(String(b.id))
    );
  }

  function chooseGrid(ratio) {
    const r = (typeof ratio === 'number' && isFinite(ratio) && ratio > 0) ? ratio : 16 / 9;
    let best = GRID_CANDIDATES[0];
    let bestScore = Infinity;
    for (const grid of GRID_CANDIDATES) {
      const sheetRatio = (grid.cols / grid.rows) * r;
      const score = Math.abs(Math.log(sheetRatio));
      if (score < bestScore - 1e-9) {
        best = grid;
        bestScore = score;
      }
    }
    return { cols: best.cols, rows: best.rows };
  }

  function formatTime(seconds) {
    const safe = Math.max(0, Math.floor(seconds || 0));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    const pad = n => String(n).padStart(2, '0');
    return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  }

  function capScreenshots(items) {
    const sorted = sortItems(items);
    return {
      items: sorted.slice(0, MAX_SCREENSHOTS),
      droppedCount: Math.max(0, sorted.length - MAX_SCREENSHOTS),
    };
  }

  function buildSheets(items) {
    const { items: capped } = capScreenshots(items);
    const ids = capped.map(item => item.id);
    const sheets = [];
    for (let i = 0; i < ids.length; i += CELLS_PER_SHEET) {
      sheets.push(ids.slice(i, i + CELLS_PER_SHEET));
    }
    return sheets;
  }

  function compareIds(a, b, itemsById) {
    const A = itemsById[a];
    const B = itemsById[b];
    if (!A || !B) return 0;
    return (A.timeSeconds || 0) - (B.timeSeconds || 0) ||
      (A.createdAt || 0) - (B.createdAt || 0) ||
      String(a).localeCompare(String(b));
  }

  function compareItemToId(item, id, itemsById) {
    const B = itemsById[id];
    if (!B) return 0;
    return (item.timeSeconds || 0) - (B.timeSeconds || 0) ||
      (item.createdAt || 0) - (B.createdAt || 0) ||
      String(item.id).localeCompare(String(id));
  }

  function rebalance(ids, size = CELLS_PER_SHEET) {
    if (!ids.length) return [];
    const count = Math.ceil(ids.length / size);
    const base = Math.floor(ids.length / count);
    const rem = ids.length % count;
    const result = [];
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const len = base + (i < rem ? 1 : 0);
      result.push(ids.slice(cursor, cursor + len));
      cursor += len;
    }
    return result;
  }

  function normalizeSheets(sheets, itemsById) {
    if (sheets.length <= MAX_SHEETS) return sheets;
    const all = sheets.flat();
    all.sort((a, b) => compareIds(a, b, itemsById));
    return rebalance(all);
  }

  function findInsertSheet(sheets, item, itemsById) {
    for (let i = 0; i < sheets.length; i++) {
      for (const id of sheets[i]) {
        if (compareItemToId(item, id, itemsById) < 0) return i;
      }
    }
    return sheets.length - 1;
  }

  function insertItem(sheets, item, itemsById) {
    if (!sheets.length) return [[item.id]];
    const next = sheets.map(sheet => sheet.slice());
    const affected = findInsertSheet(next, item, itemsById);
    const target = next[affected];
    let pos = target.length;
    for (let i = 0; i < target.length; i++) {
      if (compareItemToId(item, target[i], itemsById) < 0) {
        pos = i;
        break;
      }
    }
    target.splice(pos, 0, item.id);
    if (target.length <= CELLS_PER_SHEET) return normalizeSheets(next, itemsById);

    let overflow = target.pop();
    let index = affected;
    for (;;) {
      index += 1;
      if (index < next.length) {
        next[index].unshift(overflow);
        if (next[index].length <= CELLS_PER_SHEET) {
          return normalizeSheets(next, itemsById);
        }
        overflow = next[index].pop();
        continue;
      }

      const afterCount = next.length - 1 - affected;
      if (afterCount !== 1) {
        // 末尾追加（0）或后面有多张（≥2）：新增一张拼图；
        // 只有「后面恰好一张」时才重拼尾部，避免出现 8/1 的尾部。
        next.push([overflow]);
        return normalizeSheets(next, itemsById);
      }

      const tail = [];
      for (let i = affected; i < next.length; i++) tail.push(...next[i]);
      tail.push(overflow);
      tail.sort((a, b) => compareIds(a, b, itemsById));
      next.splice(affected, next.length - affected, ...rebalance(tail));
      return normalizeSheets(next, itemsById);
    }
  }

  function removeItem(sheets, id, itemsById) {
    const next = sheets.map(sheet => sheet.slice());
    let index = -1;
    for (let i = 0; i < next.length; i++) {
      const pos = next[i].indexOf(id);
      if (pos >= 0) {
        index = i;
        next[i].splice(pos, 1);
        break;
      }
    }
    if (index < 0) return next;
    if (next[index].length === 0) {
      next.splice(index, 1);
      return normalizeSheets(next, itemsById);
    }

    const afterCount = next.length - 1 - index;
    if (afterCount === 0) return next;
    if (afterCount === 1) {
      const tail = [...next[index], ...next[index + 1]];
      tail.sort((a, b) => compareIds(a, b, itemsById));
      next.splice(index, 2, ...rebalance(tail));
      return normalizeSheets(next, itemsById);
    }
    return next;
  }

  return {
    MAX_SCREENSHOTS,
    MAX_SHEETS,
    CELLS_PER_SHEET,
    sortItems,
    chooseGrid,
    formatTime,
    capScreenshots,
    buildSheets,
    rebalance,
    normalizeSheets,
    insertItem,
    removeItem,
  };
});
