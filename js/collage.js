(function () {
  'use strict';

  const BN = window.BiViNote;
  if (!BN || !BN.collageCore) return;
  const core = BN.collageCore;
  const state = BN.state;

  let sheets = [];
  let lastIds = new Set();
  let lastItems = new Map();
  let droppedCount = 0;
  let timer = null;
  let revision = 0;

  function ensureMeta(snap) {
    if (!snap.id) snap.id = 'shot-' + crypto.randomUUID();
    if (!snap.createdAt) {
      snap.createdAt = state.nextScreenshotSeq ? state.nextScreenshotSeq() : Date.now();
    }
    return snap;
  }

  function snapshotItems() {
    const items = [];
    for (const [key, snap] of state.screenshots) {
      ensureMeta(snap);
      items.push({
        id: snap.id,
        key,
        blob: snap.blob,
        timeCode: snap.timeCode,
        timeSeconds: snap.timeSeconds || 0,
        createdAt: snap.createdAt,
        width: snap.width || 0,
        height: snap.height || 0,
      });
    }
    return core.sortItems(items);
  }

  function syncNow() {
    const items = snapshotItems();
    const capped = core.capScreenshots(items);
    droppedCount = capped.droppedCount;
    const itemsById = {};
    for (const item of capped.items) itemsById[item.id] = item;
    const nextIds = new Set(capped.items.map(item => item.id));

    let nextSheets = sheets.map(sheet => sheet.screenshotIds.slice());
    for (const id of lastIds) {
      if (!nextIds.has(id)) nextSheets = core.removeItem(nextSheets, id, itemsById);
    }
    const added = capped.items
      .filter(item => !lastIds.has(item.id))
      .sort((a, b) => (a.timeSeconds - b.timeSeconds) || (a.createdAt - b.createdAt));
    for (const item of added) nextSheets = core.insertItem(nextSheets, item, itemsById);
    if (!sheets.length && capped.items.length) nextSheets = core.buildSheets(capped.items);

    const previous = new Map(sheets.map(sheet => [sheet.screenshotIds.join('|'), sheet]));
    const next = nextSheets.map(ids => {
      const key = ids.join('|');
      const old = previous.get(key);
      if (old) {
        old.screenshotIds = ids;
        return old;
      }
      return {
        id: 'sheet-' + key,
        screenshotIds: ids,
        blob: null,
        dataUrl: null,
        timestamps: [],
        dirty: true,
      };
    });

    for (const item of capped.items) {
      const old = lastItems.get(item.id);
      if (old && old.blob !== item.blob) {
        for (const sheet of next) {
          if (sheet.screenshotIds.includes(item.id)) sheet.dirty = true;
        }
      }
    }

    sheets = next;
    lastIds = nextIds;
    lastItems = new Map(capped.items.map(item => [item.id, item]));
    revision += 1;
    if (BN.panel?.refreshImageHint) BN.panel.refreshImageHint();
  }

  function notifyChanged() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      syncNow();
    }, 150);
  }

  function getStats() {
    return {
      screenshotCount: lastIds.size,
      sheetCount: sheets.length,
      droppedCount,
    };
  }

  function getSheets() {
    return sheets.map(sheet => ({
      id: sheet.id,
      screenshotIds: sheet.screenshotIds.slice(),
      timestamps: sheet.timestamps.slice(),
      blob: sheet.blob,
      dataUrl: sheet.dataUrl,
      dirty: sheet.dirty,
    }));
  }

  function reset() {
    if (timer) clearTimeout(timer);
    timer = null;
    sheets = [];
    lastIds = new Set();
    lastItems = new Map();
    droppedCount = 0;
    revision += 1;
  }

  BN.collage = { notifyChanged, getStats, getSheets, reset };
})();
