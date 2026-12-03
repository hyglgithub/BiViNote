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

  const MAX_EDGE = 4096;
  const MARGIN = 12;
  const GAP = 8;
  const TARGET_BYTES = 2 * 1024 * 1024;
  const HARD_BYTES = 10 * 1024 * 1024;
  const bitmaps = new Map();
  let renderPromise = Promise.resolve();
  let renderPending = 0;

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
      if (!nextIds.has(id)) {
        nextSheets = core.removeItem(nextSheets, id, itemsById);
        bitmaps.delete(id);
      }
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
        bitmaps.delete(item.id);
        for (const sheet of next) {
          if (sheet.screenshotIds.includes(item.id)) sheet.dirty = true;
        }
      }
    }

    sheets = next;
    lastIds = nextIds;
    lastItems = new Map(capped.items.map(item => [item.id, item]));
    revision += 1;
    renderPending += 1;
    renderPromise = renderDirty(revision).finally(() => {
      renderPending = Math.max(0, renderPending - 1);
    });
    if (BN.panel?.refreshImageHint) BN.panel.refreshImageHint();
  }

  function getRatio(items) {
    const item = items.find(entry => entry.width > 0 && entry.height > 0);
    if (item) return item.width / item.height;
    const video = BN.subtitle?.getVideoElement?.();
    if (video?.videoWidth && video?.videoHeight) return video.videoWidth / video.videoHeight;
    return 16 / 9;
  }

  async function getBitmap(item) {
    const cached = bitmaps.get(item.id);
    if (cached) return cached;
    const bitmap = await createImageBitmap(item.blob);
    bitmaps.set(item.id, bitmap);
    return bitmap;
  }

  function drawContain(ctx, bitmap, x, y, width, height) {
    const scale = Math.min(width / bitmap.width, height / bitmap.height);
    const drawW = Math.max(1, Math.round(bitmap.width * scale));
    const drawH = Math.max(1, Math.round(bitmap.height * scale));
    const drawX = x + Math.round((width - drawW) / 2);
    const drawY = y + Math.round((height - drawH) / 2);
    ctx.drawImage(bitmap, drawX, drawY, drawW, drawH);
  }

  function computeLayout(ratio, cols, rows) {
    let cellW = 2048;
    for (let pass = 0; pass < 4; pass++) {
      const cellH = cellW / ratio;
      const headerH = Math.max(40, Math.round(cellW * 0.055));
      const sheetW = MARGIN * 2 + cols * cellW + (cols - 1) * GAP;
      const sheetH = MARGIN * 2 + rows * (cellH + headerH) + (rows - 1) * GAP;
      const scale = Math.min(1, MAX_EDGE / sheetW, MAX_EDGE / sheetH);
      cellW = Math.floor(cellW * scale);
    }
    const cellH = Math.round(cellW / ratio);
    const headerH = Math.max(40, Math.round(cellW * 0.055));
    return {
      cellW,
      cellH,
      headerH,
      font: Math.max(22, Math.round(headerH * 0.62)),
      pad: Math.max(8, Math.round(cellW * 0.02)),
      sheetW: MARGIN * 2 + cols * cellW + (cols - 1) * GAP,
      sheetH: MARGIN * 2 + rows * (cellH + headerH) + (rows - 1) * GAP,
    };
  }

  async function encodeSheet(canvas) {
    let blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 });
    for (const quality of [0.7, 0.55, 0.45]) {
      if (blob.size <= TARGET_BYTES) return blob;
      blob = await canvas.convertToBlob({ type: 'image/webp', quality });
    }
    let scale = 1;
    let source = canvas;
    while (blob.size > HARD_BYTES && scale > 0.5) {
      scale *= 0.8;
      const width = Math.max(1, Math.round(canvas.width * scale));
      const height = Math.max(1, Math.round(canvas.height * scale));
      const scaled = new OffscreenCanvas(width, height);
      scaled.getContext('2d').drawImage(source, 0, 0, width, height);
      source = scaled;
      blob = await scaled.convertToBlob({ type: 'image/webp', quality: 0.55 });
    }
    if (blob.size > HARD_BYTES) throw new Error('拼图压缩后仍超过 10MB');
    return blob;
  }

  async function renderSheet(sheet, token) {
    const items = sheet.screenshotIds.map(id => lastItems.get(id)).filter(Boolean);
    if (!items.length) return;
    const ratio = getRatio(items);
    const grid = core.chooseGrid(ratio);
    const layout = computeLayout(ratio, grid.cols, grid.rows);
    const canvas = new OffscreenCanvas(layout.sheetW, layout.sheetH);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#141414';
    ctx.fillRect(0, 0, layout.sheetW, layout.sheetH);

    for (let i = 0; i < items.length; i++) {
      if (token !== revision) return;
      const item = items[i];
      const col = i % grid.cols;
      const row = Math.floor(i / grid.cols);
      const x = MARGIN + col * (layout.cellW + GAP);
      const y = MARGIN + row * (layout.cellH + layout.headerH + GAP);

      ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
      ctx.fillRect(x, y, layout.cellW, layout.headerH);
      ctx.fillStyle = '#fff';
      ctx.font = `bold ${layout.font}px sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText(`#${i + 1} · ${core.formatTime(item.timeSeconds)}`, x + layout.pad, y + layout.headerH / 2);

      ctx.fillStyle = '#000';
      ctx.fillRect(x, y + layout.headerH, layout.cellW, layout.cellH);
      const bitmap = await getBitmap(item);
      drawContain(ctx, bitmap, x, y + layout.headerH, layout.cellW, layout.cellH);

      ctx.strokeStyle = '#555';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, layout.cellW - 2, layout.cellH + layout.headerH - 2);
    }

    const blob = await encodeSheet(canvas);
    if (token !== revision) return;
    sheet.blob = blob;
    sheet.width = layout.sheetW;
    sheet.height = layout.sheetH;
    sheet.timestamps = items.map(item => core.formatTime(item.timeSeconds));
    sheet.dataUrl = null;
    sheet.dirty = false;
  }

  async function renderDirty(token) {
    for (const sheet of sheets) {
      if (token !== revision) return;
      if (!sheet.dirty) continue;
      await renderSheet(sheet, token);
    }
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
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

  function hasPendingRender() {
    return !!timer || renderPending > 0 || sheets.some(sheet => sheet.dirty);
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

  async function getSheetsForSend() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
      syncNow();
    }
    await renderPromise;
    const totalBytes = sheets.reduce((sum, sheet) => sum + (sheet.blob?.size || 0), 0);
    if (totalBytes > 30 * 1024 * 1024) {
      throw new Error('截图拼图总量超过 30MB，请减少截图');
    }
    const images = [];
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i];
      if (!sheet.blob) throw new Error(`拼图 ${i + 1} 生成失败`);
      if (!sheet.dataUrl) sheet.dataUrl = await blobToDataUrl(sheet.blob);
      images.push({
        index: i,
        fileName: `bivinote-sheet-${i + 1}.webp`,
        dataUrl: sheet.dataUrl,
        timestamps: sheet.timestamps.slice(),
      });
    }
    return {
      images,
      screenshotCount: lastIds.size,
      sheetCount: sheets.length,
      droppedCount,
    };
  }

  function reset() {
    if (timer) clearTimeout(timer);
    timer = null;
    sheets = [];
    lastIds = new Set();
    lastItems = new Map();
    droppedCount = 0;
    revision += 1;
    bitmaps.clear();
  }

  BN.collage = { notifyChanged, getStats, getSheets, getSheetsForSend, hasPendingRender, reset };
})();
