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

  return {
    MAX_SCREENSHOTS,
    MAX_SHEETS,
    CELLS_PER_SHEET,
    sortItems,
    chooseGrid,
    formatTime,
    capScreenshots,
    buildSheets,
  };
});
