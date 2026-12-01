/* ============================================================
   ZERO SQUAD · 渲染层
   精致俯视 2.5D：材质地面 / 墙体体积 / 动态光照 / 程序化干员
   ============================================================ */
'use strict';

const V = {
  canvas: null, ctx: null, dpr: 1,
  scale: 1, ox: 0, oy: 0, W: 0, H: 0,
  floor: null, fog: null, fogCtx: null,
  light: null, lightCtx: null,
  grain: null, hover: null, mouse: null, follow: false, bigCam: -1,
  zoom: 1, baseScale: 1, camX: null, camY: null, ins: null, availW: 0, availH: 0,
  hudMode: 'brief', // brief | plan | run | report
  t: 0, flick: 1
};

const THEME = {
  1: { // 医院
    floorA: '#1c2633', floorB: '#18212c', line: '#26343f',
    wallTop: '#36485c', wallSide: '#1d2833', wallLine: '#4c6379',
    accent: '#f2a01d', prop: '#2b3745', ambient: 'rgba(120,180,220,0.06)'
  },
  2: { // 地库
    floorA: '#1a2028', floorB: '#161b22', line: '#242d38',
    wallTop: '#333d4a', wallSide: '#1a212a', wallLine: '#46525f',
    accent: '#e8b23a', prop: '#26303b', ambient: 'rgba(255,190,120,0.06)'
  },
  3: { // 公寓走廊
    floorA: '#1e2330', floorB: '#191e29', line: '#2a3240',
    wallTop: '#36404f', wallSide: '#1c232d', wallLine: '#4a5566',
    accent: '#f2a01d', prop: '#28303c', ambient: 'rgba(200,160,120,0.06)'
  }
};

function initView() {
  V.canvas = document.getElementById('map');
  V.ctx = V.canvas.getContext('2d');
  V.fog = document.createElement('canvas');
  V.fogCtx = V.fog.getContext('2d');
  V.light = document.createElement('canvas');
  V.lightCtx = V.light.getContext('2d');
  buildGrain();
  window.addEventListener('resize', resize);
  resize();
}

function resize() {
  const r = V.canvas.getBoundingClientRect();
  V.dpr = Math.min(2, window.devicePixelRatio || 1);
  V.W = Math.max(320, r.width); V.H = Math.max(240, r.height);
  V.canvas.width = Math.round(V.W * V.dpr);
  V.canvas.height = Math.round(V.H * V.dpr);
  fitCamera();
}
function fitCamera() {
  if (!G.mapW) return;
  const mob = (typeof window !== 'undefined' && window.innerWidth < 820);
  V.ins = mob ? { l: 8, r: 8, t: 58, b: 118 } : { l: 268, r: 322, t: 66, b: 60 };
  V.insB = V.insBottomExtra || 0;
  V.availW = Math.max(240, V.W - V.ins.l - V.ins.r);
  V.availH = Math.max(180, V.H - V.ins.t - V.ins.b - V.insB);
  const mw = G.mapW * TILE, mh = G.mapH * TILE;
  V.baseScale = Math.min(V.availW / mw, V.availH / mh);
  V.baseScale = Math.max(0.42, Math.min(1.6, V.baseScale));
  if (V.camX == null) { V.camX = G.mapW / 2; V.camY = G.mapH / 2; }
  applyCamera();
}
function applyCamera() {
  if (!G.mapW) return;
  V.scale = (V.baseScale || 0.8) * (V.zoom || 1);
  V.ox = V.ins.l + V.availW / 2 - V.camX * TILE * V.scale;
  V.oy = V.ins.t + V.availH / 2 - V.camY * TILE * V.scale;
}
function setZoom(nz, sx, sy) {
  nz = clamp(nz, 1, 2.6);
  if (sx == null) { V.zoom = nz; applyCamera(); return; }
  const before = screenToWorld(sx, sy);
  V.zoom = nz;
  const cxScreen = V.ins.l + V.availW / 2, cyScreen = V.ins.t + V.availH / 2;
  V.camX = before.x - (sx - cxScreen) / (TILE * V.baseScale * V.zoom);
  V.camY = before.y - (sy - cyScreen) / (TILE * V.baseScale * V.zoom);
  applyCamera();
}
function worldToScreen(x, y) { return { x: V.ox + x * TILE * V.scale, y: V.oy + y * TILE * V.scale }; }
function screenToWorld(sx, sy) { return { x: (sx - V.ox) / (TILE * V.scale), y: (sy - V.oy) / (TILE * V.scale) }; }
function px(units) { return units * TILE * V.scale; }

/* ---------------- 种子随机 ---------------- */
function hash2(x, y) {
  let h = x * 374761393 + y * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

/* ---------------- 静态层烘焙 ---------------- */
function buildFloor() {
  const btype = (G.building && G.building.btype && G.building.btype.id) || 'office';
  const themeIdx = { office: 1, hotel: 3, apartment: 3, warehouse: 2 }[btype] || 1;
  const th = THEME[themeIdx];
  const mw = G.mapW * TILE, mh = G.mapH * TILE;
  const c = document.createElement('canvas');
  c.width = mw; c.height = mh;
  const g = c.getContext('2d');

  // 地面基色 + 材质
  for (let ty = 0; ty < G.mapH; ty++) for (let tx = 0; tx < G.mapW; tx++) {
    const t = tileAt(tx, ty);
    const px0 = tx * TILE, py0 = ty * TILE;
    if (t === T.FLOOR || t === T.DOOR || t === T.DOORO) {
      const n = hash2(tx, ty);
      const base = n > 0.5 ? th.floorA : th.floorB;
      g.fillStyle = base;
      g.fillRect(px0, py0, TILE, TILE);
      // 瓷砖缝
      g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.lineWidth = 1;
      g.strokeRect(px0 + .5, py0 + .5, TILE - 1, TILE - 1);
      // 高光/污渍
      if (n > 0.82) {
        g.fillStyle = 'rgba(255,255,255,0.02)';
        g.fillRect(px0 + 2, py0 + 2, TILE - 4, TILE - 4);
      }
      if (n < 0.10) {
        g.fillStyle = 'rgba(0,0,0,0.18)';
        g.beginPath(); g.ellipse(px0 + TILE * n * 3, py0 + TILE * n * 5 % TILE, 6, 3, n * 3, 0, 7); g.fill();
      }
    }
  }
  // 房间地面材质差异（长条/方格）
  g.save();
  g.globalAlpha = 0.10;
  g.strokeStyle = th.line; g.lineWidth = 1;
  for (let y = 0; y < mh; y += 78) { g.beginPath(); g.moveTo(0, y); g.lineTo(mw, y); g.stroke(); }
  g.restore();

  // ------- 房间材质 / 家具 -------
  const roomTint = {
    hall: 'rgba(44,64,86,0.22)', lobby: 'rgba(52,62,82,0.24)', office: 'rgba(40,56,76,0.18)',
    storage: 'rgba(64,58,46,0.20)', meeting: 'rgba(46,62,72,0.22)', bathroom: 'rgba(40,70,80,0.22)', room: 'rgba(56,50,62,0.18)'
  };
  for (const r of (G.rooms || [])) {
    const w = (r.x1 - r.x0 + 1) * TILE, h = (r.y1 - r.y0 + 1) * TILE;
    g.fillStyle = roomTint[r.type] || 'rgba(40,52,66,0.18)';
    g.fillRect(r.x0 * TILE, r.y0 * TILE, w, h);
    // 地面网格重新压线
    g.strokeStyle = 'rgba(0,0,0,0.20)'; g.lineWidth = 1;
    for (let x = r.x0; x <= r.x1 + 1; x++) {
      g.beginPath(); g.moveTo(x * TILE, r.y0 * TILE); g.lineTo(x * TILE, (r.y1 + 1) * TILE); g.stroke();
    }
    for (let y = r.y0; y <= r.y1 + 1; y++) {
      g.beginPath(); g.moveTo(r.x0 * TILE, y * TILE); g.lineTo((r.x1 + 1) * TILE, y * TILE); g.stroke();
    }
    g.strokeStyle = 'rgba(130,170,200,0.09)'; g.lineWidth = 2;
    g.strokeRect(r.x0 * TILE + 5, r.y0 * TILE + 5, w - 10, h - 10);
    decorateRoom(g, r);
  }

  // ------- 家具 / 道具 -------
  const props = [];
  for (let ty = 0; ty < G.mapH; ty++) for (let tx = 0; tx < G.mapW; tx++) {
    const t = tileAt(tx, ty);
    if (t === T.COVER) props.push({ tx, ty, kind: 'cover' });
  }
  // 房间识别：用每个地板格到最近墙的距离判断
  const wallNear = (tx, ty) => {
    let best = 9;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      if (blocksMove(tileAt(tx + ox, ty + oy))) best = Math.min(best, Math.abs(ox) + Math.abs(oy));
    }
    return best;
  };
  const themeId = { office: 1, hotel: 3, apartment: 3, warehouse: 2 }[btype] || 1;
  for (let ty = 1; ty < G.mapH - 1; ty++) for (let tx = 1; tx < G.mapW - 1; tx++) {
    const t = tileAt(tx, ty);
    if (t !== T.FLOOR) continue;
    const n = hash2(tx * 7 + 3, ty * 13 + 5);
    const near = wallNear(tx, ty);
    if (near <= 1 && n > 0.55) props.push({ tx, ty, kind: 'wallprop', n });
    else if (n > 0.90) props.push({ tx, ty, kind: 'debris', n });
  }
  for (const p of props) {
    if (p.kind === 'cover') drawCoverProp(g, p.tx, p.ty, themeId, th);
    else if (p.kind === 'wallprop') drawWallProp(g, p.tx, p.ty, themeId, th, p.n);
    else drawDebris(g, p.tx, p.ty, th, p.n);
  }

  // ------- 墙体体积（顶面 + 南侧立面） -------
  for (let ty = 0; ty < G.mapH; ty++) for (let tx = 0; tx < G.mapW; tx++) {
    const t = tileAt(tx, ty);
    if (t === T.WIN) {
      const x = tx * TILE, y = ty * TILE;
      g.fillStyle = 'rgba(12,18,26,1)'; g.fillRect(x, y, TILE, TILE);
      g.fillStyle = 'rgba(80,150,210,0.22)'; g.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
      g.strokeStyle = 'rgba(130,205,255,0.55)'; g.lineWidth = 1;
      g.strokeRect(x + 2.5, y + 2.5, TILE - 5, TILE - 5);
      g.strokeStyle = 'rgba(160,220,255,0.22)'; g.lineWidth = 0.8;
      g.beginPath(); g.moveTo(x + TILE / 2, y + 2); g.lineTo(x + TILE / 2, y + TILE - 2); g.stroke();
      continue;
    }
    if (t !== T.WALL || t === T.VOID) continue;
    const x = tx * TILE, y = ty * TILE;
    const southOpen = !blocksMove(tileAt(tx, ty + 1));
    const h = 9;
    // 南侧立面（假高度）
    if (southOpen) {
      const grd = g.createLinearGradient(0, y + TILE - h, 0, y + TILE);
      grd.addColorStop(0, th.wallTop);
      grd.addColorStop(1, th.wallSide);
      g.fillStyle = grd;
      g.fillRect(x, y + TILE - h, TILE, h);
    }
    // 顶面
    const grd2 = g.createLinearGradient(x, y, x + TILE, y + TILE);
    grd2.addColorStop(0, th.wallTop);
    grd2.addColorStop(1, th.wallSide);
    g.fillStyle = grd2;
    g.fillRect(x, y, TILE, TILE - (southOpen ? h : 0));
    // 顶部描边
    g.strokeStyle = th.wallLine;
    g.globalAlpha = 0.55; g.lineWidth = 1;
    g.strokeRect(x + .5, y + .5, TILE - 1, TILE - (southOpen ? h : 0) - 1);
    g.globalAlpha = 1;
    // 墙面细节：管线/通风口
    const n = hash2(tx, ty);
    if (n > 0.86) {
      g.strokeStyle = 'rgba(120,150,180,0.16)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x + 3, y + TILE * 0.5); g.lineTo(x + TILE - 3, y + TILE * 0.5); g.stroke();
    }
  }
  // 墙体底部投影（AO）
  g.save();
  for (let ty = 0; ty < G.mapH; ty++) for (let tx = 0; tx < G.mapW; tx++) {
    if (!blocksMove(tileAt(tx, ty))) continue;
    const x = tx * TILE, y = ty * TILE;
    const below = !blocksMove(tileAt(tx, ty + 1));
    if (!below) continue;
    const grd = g.createLinearGradient(0, y + TILE, 0, y + TILE + 12);
    grd.addColorStop(0, 'rgba(0,0,0,0.55)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(x, y + TILE, TILE, 12);
  }
  g.restore();

  // ------- 门 -------
  V.doorRects = [];
  for (let ty = 0; ty < G.mapH; ty++) for (let tx = 0; tx < G.mapW; tx++) {
    if (tileAt(tx, ty) !== T.DOOR) continue;
    const horiz = blocksMove(tileAt(tx - 1, ty)) && blocksMove(tileAt(tx + 1, ty));
    V.doorRects.push({ tx, ty, horiz });
  }

  // ------- 灯位 -------
  G.lamps = [];
  for (let ty = 2; ty < G.mapH - 2; ty += 4) for (let tx = 2; tx < G.mapW - 2; tx += 5) {
    if (tileAt(tx, ty) !== T.FLOOR) continue;
    G.lamps.push({ x: tx + 0.5, y: ty + 0.5, r: 6.5, phase: hash2(tx, ty) * 6.28, power: 0.55 + hash2(tx + 1, ty) * 0.45 });
  }

  V.floor = c;
  // 顶灯灯具
  for (const lamp of G.lamps) {
    const lx = lamp.x * TILE, ly = lamp.y * TILE;
    g.save();
    g.fillStyle = 'rgba(255,214,150,0.06)';
    g.beginPath(); g.arc(lx, ly, 20, 0, 7); g.fill();
    g.fillStyle = '#0c1218';
    g.beginPath(); g.roundRect(lx - 11, ly - 4, 22, 8, 2); g.fill();
    g.fillStyle = 'rgba(255,226,170,0.55)';
    g.beginPath(); g.roundRect(lx - 9, ly - 2.4, 18, 4.8, 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 1;
    g.beginPath(); g.roundRect(lx - 11, ly - 4, 22, 8, 2); g.stroke();
    g.restore();
  }
  V.fog.width = G.mapW; V.fog.height = G.mapH;
  fitCamera();
}

function decorateRoom(g, r) {
  let s = (r.seed || r.id * 9176) >>> 0;
  const rnd2 = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const inner = { x0: r.x0 + 0.3, y0: r.y0 + 0.3, x1: r.x1 + 0.7, y1: r.y1 + 0.7 };
  const put = (x, y, w, h, fill, stroke) => {
    g.save();
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.roundRect(x * TILE + 2, y * TILE + 3, w * TILE, h * TILE, 2); g.fill();
    g.fillStyle = fill;
    g.beginPath(); g.roundRect(x * TILE, y * TILE, w * TILE, h * TILE, 2); g.fill();
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
    g.restore();
  };
  const chair = (x, y) => {
    g.fillStyle = '#1b232e';
    g.beginPath(); g.arc(x * TILE, y * TILE, 3.4, 0, 7); g.fill();
    g.strokeStyle = 'rgba(120,150,180,0.2)'; g.lineWidth = 1;
    g.beginPath(); g.arc(x * TILE, y * TILE, 3.4, 0, 7); g.stroke();
  };
  const t = r.type;
  if (t === 'office' || t === 'meeting') {
    const n = t === 'meeting' ? 1 : 2 + Math.floor(rnd2() * 3);
    for (let i = 0; i < n; i++) {
      const bx = inner.x0 + rnd2() * Math.max(0.5, (inner.x1 - inner.x0) - 3);
      const by = inner.y0 + rnd2() * Math.max(0.5, (inner.y1 - inner.y0) - 1.4);
      put(bx, by, t === 'meeting' ? 4 : 2.2, 1, '#28323f', 'rgba(140,170,200,0.18)');
      chair(bx + 0.6, by - 0.6); chair(bx + (t === 'meeting' ? 3.2 : 1.6), by + 1.6);
      // 桌面文件
      g.fillStyle = 'rgba(200,215,230,0.10)';
      g.fillRect(bx * TILE + 5, by * TILE + 4, 7, 4);
    }
    // 书柜靠墙
    if (rnd2() < 0.7) put(inner.x0, inner.y0, 1.1, 2.4, '#202832', 'rgba(120,150,180,0.14)');
  } else if (t === 'storage') {
    const n = 3 + Math.floor(rnd2() * 4);
    for (let i = 0; i < n; i++) {
      const bx = inner.x0 + rnd2() * Math.max(0.5, (inner.x1 - inner.x0) - 1.2);
      const by = inner.y0 + rnd2() * Math.max(0.5, (inner.y1 - inner.y0) - 1.2);
      put(bx, by, 0.9, 0.9, '#2b2a24', 'rgba(160,150,110,0.2)');
      g.strokeStyle = 'rgba(160,150,110,0.18)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(bx * TILE, by * TILE); g.lineTo((bx + 0.9) * TILE, (by + 0.9) * TILE); g.stroke();
      g.beginPath(); g.moveTo((bx + 0.9) * TILE, by * TILE); g.lineTo(bx * TILE, (by + 0.9) * TILE); g.stroke();
    }
  } else if (t === 'bathroom') {
    for (let i = 0; i < 3; i++) {
      const bx = inner.x0 + i * 1.6;
      if (bx + 1.2 > inner.x1) break;
      put(bx, inner.y0, 1.2, 1.6, '#1d2833', 'rgba(100,140,170,0.2)');
    }
  } else if (t === 'room') {
    // 酒店客房：两张床
    put(inner.x0 + 0.4, inner.y0 + 0.4, 2.2, 1.4, '#232b38', 'rgba(130,160,190,0.18)');
    put(inner.x1 - 2.6, inner.y1 - 1.8, 2.2, 1.4, '#232b38', 'rgba(130,160,190,0.18)');
    g.fillStyle = 'rgba(190,210,230,0.12)';
    g.fillRect((inner.x0 + 0.5) * TILE, (inner.y0 + 0.5) * TILE, 1.6 * TILE, 0.5 * TILE);
    g.fillRect((inner.x1 - 2.5) * TILE, (inner.y1 - 1.7) * TILE, 1.6 * TILE, 0.5 * TILE);
  } else {
    // 大厅 / 门厅：接待台 + 绿植
    put(inner.x0 + 1, inner.y0 + 1, 3.2, 1.1, '#252f3b', 'rgba(140,170,200,0.18)');
    for (let i = 0; i < 3; i++) {
      const px2 = inner.x0 + 1 + rnd2() * Math.max(0.5, (inner.x1 - inner.x0) - 2);
      const py2 = inner.y0 + 1 + rnd2() * Math.max(0.5, (inner.y1 - inner.y0) - 2);
      g.fillStyle = 'rgba(70,130,100,0.35)';
      g.beginPath(); g.arc(px2 * TILE, py2 * TILE, 6 + rnd2() * 3, 0, 7); g.fill();
      g.strokeStyle = 'rgba(60,110,85,0.4)'; g.lineWidth = 1; g.stroke();
    }
  }
}

function drawCoverProp(g, tx, ty, theme, th) {
  const x = tx * TILE, y = ty * TILE;
  g.save();
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.beginPath(); g.ellipse(x + TILE / 2, y + TILE * 0.68, TILE * 0.42, TILE * 0.26, 0, 0, 7); g.fill();
  if (theme === 2) { // 立柱
    const grd = g.createLinearGradient(x, y, x + TILE, y + TILE);
    grd.addColorStop(0, '#3a4550'); grd.addColorStop(1, '#1b222b');
    g.fillStyle = grd;
    g.beginPath(); g.roundRect(x + 3, y + 3, TILE - 6, TILE - 6, 3); g.fill();
    g.strokeStyle = '#4a5764'; g.lineWidth = 1; g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillRect(x + 5, y + 5, TILE - 10, 3);
    // 反光贴
    g.fillStyle = 'rgba(242,160,29,0.22)';
    g.fillRect(x + 4, y + TILE - 7, TILE - 8, 3);
  } else if (theme === 1) { // 病床 / 仪器
    g.fillStyle = '#1c2733';
    g.beginPath(); g.roundRect(x + 2, y + 5, TILE - 4, TILE - 10, 3); g.fill();
    g.fillStyle = '#2c3b4b';
    g.beginPath(); g.roundRect(x + 4, y + 7, TILE - 8, 7, 2); g.fill();
    g.fillStyle = 'rgba(190,220,240,0.16)';
    g.fillRect(x + 5, y + TILE - 11, TILE - 10, 4);
    g.strokeStyle = '#3d4f61'; g.lineWidth = 1;
    g.beginPath(); g.roundRect(x + 2, y + 5, TILE - 4, TILE - 10, 3); g.stroke();
  } else { // 客房家具
    g.fillStyle = '#232c38';
    g.beginPath(); g.roundRect(x + 3, y + 4, TILE - 6, TILE - 8, 2); g.fill();
    g.strokeStyle = '#38424f'; g.lineWidth = 1; g.stroke();
  }
  g.restore();
}
function drawWallProp(g, tx, ty, theme, th, n) {
  const x = tx * TILE, y = ty * TILE;
  g.save();
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.beginPath(); g.ellipse(x + TILE / 2, y + TILE * 0.7, TILE * 0.34, TILE * 0.18, 0, 0, 7); g.fill();
  if (theme === 1) {
    // 输液架 / 柜子 / 担架
    if (n > 0.86) {
      g.strokeStyle = '#4a5b6c'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x + 16, y + 20); g.lineTo(x + 16, y + 4); g.stroke();
      g.fillStyle = 'rgba(140,200,230,0.25)';
      g.beginPath(); g.roundRect(x + 11, y + 3, 10, 8, 2); g.fill();
    } else {
      g.fillStyle = '#1e2833';
      g.beginPath(); g.roundRect(x + 2, y + 8, TILE - 4, TILE - 12, 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(x + 4, y + 9, TILE - 8, 2);
    }
  } else if (theme === 2) {
    g.fillStyle = '#232b34';
    g.beginPath(); g.roundRect(x + 5, y + 6, TILE - 10, TILE - 12, 2); g.fill();
    g.strokeStyle = '#333d48'; g.stroke();
  } else {
    g.fillStyle = '#222a34';
    g.beginPath(); g.roundRect(x + 3, y + 6, TILE - 6, TILE - 12, 2); g.fill();
    g.fillStyle = 'rgba(242,160,29,0.18)';
    g.fillRect(x + 6, y + 8, TILE - 12, 2);
  }
  g.restore();
}
function drawDebris(g, tx, ty, th, n) {
  const x = tx * TILE, y = ty * TILE;
  g.save();
  g.globalAlpha = 0.5;
  if (n > 0.97) { // 血迹
    g.fillStyle = 'rgba(90,14,20,0.5)';
    g.beginPath(); g.ellipse(x + TILE * 0.5, y + TILE * 0.55, TILE * 0.28, TILE * 0.2, n * 3, 0, 7); g.fill();
    g.fillStyle = 'rgba(60,8,12,0.55)';
    g.beginPath(); g.ellipse(x + TILE * 0.62, y + TILE * 0.66, TILE * 0.12, TILE * 0.08, n * 5, 0, 7); g.fill();
  } else { // 纸屑/杂物
    g.fillStyle = 'rgba(200,210,220,0.10)';
    for (let i = 0; i < 3; i++) {
      const a = n * 20 + i;
      g.fillRect(x + 4 + (a * 7 % (TILE - 8)), y + 5 + (a * 11 % (TILE - 10)), 3, 2);
    }
  }
  g.restore();
}

/* ---------------- 纹理噪点 ---------------- */
function buildGrain() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 18;
  }
  g.putImageData(img, 0, 0);
  V.grain = c;
}

/* ---------------- 主渲染 ---------------- */
function drawFrame(dt) {
  if (!V.ctx || !G.grid) return;
  V.t += dt;
  V.flick = 0.92 + Math.sin(V.t * 13.7) * 0.03 + Math.sin(V.t * 3.1) * 0.04;
  const ctx = V.ctx;
  ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
  ctx.clearRect(0, 0, V.W, V.H);
  // 震屏 / 闪光白屏衰减
  V.shake = Math.max(0, (V.shake || 0) - dt * 2.2);
  V.flashWhite = Math.max(0, (V.flashWhite || 0) - dt * 2.8);
  if (V.shake > 0.01) ctx.translate((Math.random() - 0.5) * 18 * V.shake, (Math.random() - 0.5) * 18 * V.shake);
  // 背景
  const bg = ctx.createRadialGradient(V.W * 0.5, V.H * 0.45, 60, V.W * 0.5, V.H * 0.5, Math.max(V.W, V.H) * 0.75);
  bg.addColorStop(0, '#0a1018');
  bg.addColorStop(1, '#030508');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, V.W, V.H);

  ctx.save();
  if (SQ.active && V.follow) {
    V.camX = SQ.camX; V.camY = SQ.camY;
    applyCamera();
  }
  ctx.translate(V.ox, V.oy);
  ctx.scale(V.scale, V.scale);

  // 静态地图
  ctx.drawImage(V.floor, 0, 0);

  // 断电区域压暗
  drawPowerless(ctx);

  // 房间标注 / 当前目标房
  drawRoomLabels(ctx);

  // 门（动态）
  drawDoors(ctx);

  // 配电箱
  drawBreakers(ctx);

  // 地面层（血迹、弹壳）
  drawDecals(ctx);

  // 目标物 / 人质 / 尸体
  drawObjectives(ctx);
  drawBodies(ctx);
  drawEntries(ctx);

  // 实体
  const ents = [];
  V.labels = [];
  for (const o of G.ops) if (o.alive) ents.push(o);
  for (const e of G.enemies) if (e.alive && G.started) ents.push(e);
  ents.sort((a, b) => a.y - b.y);
  for (const a of ents) {
    if (a.kind === 'op') drawOp(ctx, a);
    else drawEnemy(ctx, a);
  }

  // 弹道 / 特效
  drawTracers(ctx);
  drawFx(ctx);

  ctx.restore();

  // 光照（暗场 + 光池 + 手电）
  drawLighting(ctx);
  // 战争迷雾（黑雾渐隐）
  drawFog(ctx);
  // 湿气/尘埃
  drawDust(ctx);
  // 后期
  drawPost(ctx);
  // 蓝图图框 / 标注
  drawMapFrame(ctx);
  // 头盔画面（DOM canvas）
  renderBodycams(dt || 0.016);
  renderBigCam(dt || 0.016);
}

/* ---------------- 头盔画面 ---------------- */
function initBodycams() {
  const grid = document.getElementById('camGrid');
  if (!grid) return;
  grid.innerHTML = '';
  V.cams = [];
  for (let i = 0; i < 4; i++) {
    const box = document.createElement('div');
    box.className = 'cam';
    const cv = document.createElement('canvas');
    cv.width = 160; cv.height = 100;
    box.appendChild(cv);
    grid.appendChild(box);
    V.cams.push({ canvas: cv, ctx: cv.getContext('2d') });
  }
}
function renderBodycams(dt) {
  if (!V.cams || !G.started || !G.ops.length) return;
  V.camT = (V.camT || 0) + dt;
  if (V.camT < 0.07) return;
  V.camT = 0;
  G.ops.forEach((op, i) => {
    const cam = V.cams[i];
    if (!cam) return;
    const ctx = cam.ctx, w = cam.canvas.width, h = cam.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#04070b'; ctx.fillRect(0, 0, w, h);
    if (!op.alive) {
      ctx.fillStyle = 'rgba(255,84,112,0.7)';
      ctx.font = '600 10px "Consolas",monospace';
      ctx.fillText('NO SIGNAL', w / 2 - 28, h / 2);
      return;
    }
    const sc = 0.42;
    const cx = op.x * TILE, cy = op.y * TILE;
    ctx.save();
    ctx.translate(w / 2, h * 0.78);
    ctx.rotate(-op.facing - Math.PI / 2);
    if (V.floor) ctx.drawImage(V.floor, 0, 0, V.floor.width, V.floor.height, -cx * sc, -cy * sc, V.floor.width * sc, V.floor.height * sc);
    // 视野单位
    for (const e of G.enemies) {
      if (!e.alive) continue;
      const ex = (e.x * TILE - cx) * sc, ey = (e.y * TILE - cy) * sc;
      if (Math.abs(ex) > w * 2 || Math.abs(ey) > h * 2) continue;
      const shown = e.disguised ? losClear(op.x, op.y, e.x, e.y) : isEnemyVisible(e);
      if (!shown) continue;
      ctx.fillStyle = e.disguised ? '#8bd0c0' : '#ff3b5c';
      ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.arc(ex, ey, e.boss ? 5 : 3.2, 0, 7); ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.restore();
    // 准星
    ctx.strokeStyle = 'rgba(150,220,255,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 5, h / 2 + 4); ctx.lineTo(w / 2 + 5, h / 2 + 4);
    ctx.moveTo(w / 2, h / 2 - 1); ctx.lineTo(w / 2, h / 2 + 9);
    ctx.stroke();
    // 噪点
    ctx.fillStyle = 'rgba(180,210,235,0.05)';
    for (let k = 0; k < 6; k++) ctx.fillRect(Math.random() * w, Math.random() * h, 2, 1);
    // 标签
    ctx.fillStyle = 'rgba(200,235,255,0.85)';
    ctx.font = '600 7px "Consolas",monospace';
    ctx.fillText('CAM-A' + (i + 1) + ' ' + op.name, 4, 10);
    ctx.fillStyle = 'rgba(150,190,225,0.55)';
    ctx.fillText(fmtTime(G.time), 4, h - 4);
  });
}

/* ---------------- 单路 CAM 大画面 ---------------- */
function renderBigCam(dt) {
  if (!V.bigCam || V.bigCam < 0) return;
  const op = G.ops[V.bigCam];
  const cv = document.getElementById('camBigCanvas');
  if (!op || !cv) return;
  const ctx = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#04070b'; ctx.fillRect(0, 0, w, h);
  const sc = 1.5, cx = op.x * TILE, cy = op.y * TILE;
  ctx.save();
  ctx.translate(w / 2, h * 0.78);
  ctx.rotate(-op.facing - Math.PI / 2);
  if (V.floor) ctx.drawImage(V.floor, 0, 0, V.floor.width, V.floor.height, -cx * sc, -cy * sc, V.floor.width * sc, V.floor.height * sc);
  for (const e of G.enemies) {
    if (!e.alive) continue;
    const ex = (e.x * TILE - cx) * sc, ey = (e.y * TILE - cy) * sc;
    if (Math.abs(ex) > w || Math.abs(ey) > h) continue;
    const shown = e.disguised ? losClear(op.x, op.y, e.x, e.y) : isEnemyVisible(e);
    if (!shown) continue;
    ctx.fillStyle = e.disguised ? '#8bd0c0' : '#ff3b5c';
    ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(ex, ey, e.boss ? 12 : 8, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = '600 12px "Consolas",monospace';
    ctx.fillText(e.disguised ? '人质?' : e.name, ex + 12, ey + 4);
  }
  ctx.restore();
  // 准星 / 边框噪点
  ctx.strokeStyle = 'rgba(150,220,255,0.4)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 14, h * 0.52); ctx.lineTo(w / 2 + 14, h * 0.52);
  ctx.moveTo(w / 2, h * 0.52 - 14); ctx.lineTo(w / 2, h * 0.52 + 14);
  ctx.stroke();
  ctx.fillStyle = 'rgba(180,210,235,0.06)';
  for (let k = 0; k < 40; k++) ctx.fillRect(Math.random() * w, Math.random() * h, 3, 1);
  ctx.fillStyle = 'rgba(200,235,255,0.7)';
  ctx.font = '600 12px "Consolas",monospace';
  ctx.fillText(fmtTime(G.time) + '  REC', w - 150, h - 12);
}
function syncBigCam() {
  const el = document.getElementById('camBig');
  const lab = document.getElementById('camBigLabel');
  if (!el) return;
  if (!V.bigCam || V.bigCam < 0 || !G.started) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const op = G.ops[V.bigCam];
  if (lab) lab.textContent = 'CAM-A' + (V.bigCam + 1) + ' · ' + (op ? op.name + ' / ' + op.role : '');
}

/* ---------------- 蓝图图框 ---------------- */
function drawMapFrame(ctx) {
  const mw = G.mapW * TILE * V.scale, mh = G.mapH * TILE * V.scale;
  const x = V.ox, y = V.oy;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.strokeStyle = 'rgba(242,160,29,0.18)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, mw - 1, mh - 1);
  // 四角标记
  const c = 20;
  ctx.strokeStyle = 'rgba(242,160,29,0.7)';
  ctx.lineWidth = 1.6;
  for (const [cx, cy, dx, dy] of [[x, y, 1, 1], [x + mw, y, -1, 1], [x, y + mh, 1, -1], [x + mw, y + mh, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * c, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * c);
    ctx.stroke();
  }
  // 标注
  ctx.font = '600 10px "Consolas",monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(242,160,29,0.8)';
  ctx.fillText('SITE PLAN · 处置区域', x + 8, y - 8);
  ctx.font = '500 9.5px "Consolas",monospace';
  ctx.fillStyle = 'rgba(150,180,210,0.45)';
  ctx.fillText('ZERO SQUAD / ' + G.mission.code + ' · ' + G.mission.name, x + 8, y + mh + 16);
  // 比例尺
  const barW = TILE * V.scale * 5;
  ctx.strokeStyle = 'rgba(150,180,210,0.4)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + mw - barW - 8, y + mh + 14); ctx.lineTo(x + mw - 8, y + mh + 14);
  ctx.moveTo(x + mw - barW - 8, y + mh + 10); ctx.lineTo(x + mw - barW - 8, y + mh + 18);
  ctx.moveTo(x + mw - 8, y + mh + 10); ctx.lineTo(x + mw - 8, y + mh + 18);
  ctx.stroke();
  ctx.fillStyle = 'rgba(150,180,210,0.4)';
  ctx.textAlign = 'right';
  ctx.fillText('5m', x + mw - 8, y + mh + 27);
  // 指南针
  ctx.save();
  ctx.translate(x + mw - 26, y + 26);
  ctx.strokeStyle = 'rgba(242,160,29,0.45)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, 13, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(0, 9); ctx.moveTo(-9, 0); ctx.lineTo(9, 0); ctx.stroke();
  ctx.fillStyle = 'rgba(242,160,29,0.75)';
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(3, -2); ctx.lineTo(-3, -2); ctx.closePath(); ctx.fill();
  ctx.font = '600 8px "Consolas",monospace'; ctx.textAlign = 'center';
  ctx.fillText('N', 0, -16);
  ctx.restore();
  ctx.restore();
}

/* ---------------- 配电箱 / 封条 / 断电 ---------------- */
function lampIsCut(lamp) {
  if (!G.breakers || !G.breakers.length) return false;
  const tx = Math.floor(lamp.x), ty = Math.floor(lamp.y);
  for (const b of G.breakers) {
    if (b.on) continue;
    const r = G.rooms.find(x => x.id === b.roomId);
    if (!r) continue;
    if (tx >= r.x0 && tx <= r.x1 && ty >= r.y0 && ty <= r.y1) return true;
  }
  return false;
}
function drawPowerless(ctx) {
  if (!G.breakers) return;
  for (const b of G.breakers) {
    if (b.on) continue;
    const r = G.rooms.find(x => x.id === b.roomId);
    if (!r) continue;
    ctx.save();
    ctx.fillStyle = 'rgba(2,4,8,0.42)';
    ctx.fillRect(r.x0 * TILE, r.y0 * TILE, (r.x1 - r.x0 + 1) * TILE, (r.y1 - r.y0 + 1) * TILE);
    ctx.strokeStyle = 'rgba(127,216,255,0.22)';
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(r.x0 * TILE + 2, r.y0 * TILE + 2, (r.x1 - r.x0 + 1) * TILE - 4, (r.y1 - r.y0 + 1) * TILE - 4);
    ctx.restore();
  }
}
function drawBreakers(ctx) {
  for (const b of G.breakers || []) {
    ctx.save();
    ctx.translate(b.x * TILE, b.y * TILE);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath(); ctx.arc(0, 2, 7, 0, 7); ctx.fill();
    ctx.fillStyle = b.on ? '#2f3d4a' : '#1a212a';
    ctx.strokeStyle = b.on ? '#7dffb0' : '#ff5470';
    ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.roundRect(-6, -6, 12, 12, 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = b.on ? '#7dffb0' : '#ff5470';
    ctx.shadowColor = b.on ? '#7dffb0' : '#ff5470';
    ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(0, 0, 2.2, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
    if (!b.on) {
      ctx.strokeStyle = 'rgba(255,84,112,0.9)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-4, -4); ctx.lineTo(4, 4); ctx.stroke();
    }
    ctx.restore();
  }
}
function drawSeals(ctx) {  for (const key of Object.keys(G.seals || {})) {
    const [tx, ty] = key.split(',').map(Number);
    const x = tx * TILE, y = ty * TILE;
    ctx.save();
    ctx.translate(x + TILE / 2, y + TILE / 2);
    ctx.strokeStyle = 'rgba(242,160,29,0.95)';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(242,160,29,0.8)'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.moveTo(-8, -8); ctx.lineTo(8, 8); ctx.moveTo(8, -8); ctx.lineTo(-8, 8); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(242,160,29,0.9)';
    ctx.font = '600 7px "Consolas",monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SEAL', 0, 15);
    ctx.restore();
  }
}

/* ---------------- 门 ---------------- */
function drawDoors(ctx) {
  for (let ty = 0; ty < G.mapH; ty++) for (let tx = 0; tx < G.mapW; tx++) {
    const t = tileAt(tx, ty);
    if (t !== T.DOOR) continue;
    const horiz = blocksMove(tileAt(tx - 1, ty)) && blocksMove(tileAt(tx + 1, ty));
    const x = tx * TILE, y = ty * TILE;
    ctx.save();
    if (horiz) {
      ctx.strokeStyle = '#f2a01d'; ctx.lineWidth = 2.5;
      ctx.shadowColor = '#f2a01d'; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.moveTo(x + 2, y + TILE / 2); ctx.lineTo(x + TILE - 2, y + TILE / 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(242,160,29,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + 2, y + TILE / 2 - 4); ctx.lineTo(x + TILE - 2, y + TILE / 2 - 4); ctx.stroke();
    } else {
      ctx.strokeStyle = '#f2a01d'; ctx.lineWidth = 2.5;
      ctx.shadowColor = '#f2a01d'; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.moveTo(x + TILE / 2, y + 2); ctx.lineTo(x + TILE / 2, y + TILE - 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(242,160,29,0.25)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x + TILE / 2 - 4, y + 2); ctx.lineTo(x + TILE / 2 - 4, y + TILE - 2); ctx.stroke();
    }
    ctx.restore();
  }
  // 开着的门：画门扇 + 弧
  for (let ty = 0; ty < G.mapH; ty++) for (let tx = 0; tx < G.mapW; tx++) {
    if (tileAt(tx, ty) !== T.DOORO) continue;
    const horiz = blocksMove(tileAt(tx - 1, ty)) && blocksMove(tileAt(tx + 1, ty));
    const x = tx * TILE, y = ty * TILE;
    ctx.save();
    ctx.translate(x + TILE / 2, y + TILE / 2);
    ctx.strokeStyle = 'rgba(242,160,29,0.35)'; ctx.lineWidth = 1;
    if (horiz) { ctx.beginPath(); ctx.arc(-TILE / 2, 0, TILE * 0.9, -Math.PI / 2, 0); ctx.stroke(); }
    else { ctx.beginPath(); ctx.arc(0, -TILE / 2, TILE * 0.9, 0, Math.PI / 2); ctx.stroke(); }
    ctx.fillStyle = 'rgba(40,52,66,0.95)';
    ctx.strokeStyle = 'rgba(242,160,29,0.5)';
    if (horiz) ctx.fillRect(-2, -TILE * 0.45, 4, TILE * 0.9);
    else ctx.fillRect(-TILE * 0.45, -2, TILE * 0.9, 4);
    ctx.restore();
  }
  drawSeals(ctx);
}

/* ---------------- 血迹 / 弹壳 ---------------- */
function drawDecals(ctx) {
  for (const d of (V.decals || [])) {
    ctx.save();
    ctx.globalAlpha = clamp(d.a, 0, 1);
    if (d.type === 'blood') {
      ctx.fillStyle = '#4a0b12';
      ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r, d.r * 0.7, d.rot, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(120,18,26,0.55)';
      ctx.beginPath(); ctx.ellipse(d.x - d.r * 0.2, d.y - d.r * 0.15, d.r * 0.6, d.r * 0.4, d.rot, 0, 7); ctx.fill();
    } else if (d.type === 'hole') {
      ctx.fillStyle = 'rgba(0,0,0,0.7)';
      ctx.beginPath(); ctx.arc(d.x, d.y, 1.6, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(150,160,170,0.25)'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.arc(d.x, d.y, 2.6, 0, 7); ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(220,190,90,0.75)';
      ctx.save(); ctx.translate(d.x, d.y); ctx.rotate(d.rot);
      ctx.fillRect(-1.2, -0.5, 2.4, 1); ctx.restore();
    }
    ctx.restore();
  }
  // 尸体
  for (const b of (V.bodies2 || [])) {
    ctx.save();
    ctx.translate(b.x, b.y); ctx.rotate(b.rot);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = 'rgba(70,10,14,0.6)';
    ctx.beginPath(); ctx.ellipse(0.15, 0.1, 0.52, 0.3, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#161c24';
    ctx.beginPath(); ctx.ellipse(0, 0, 0.36, 0.22, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#232c38';
    ctx.beginPath(); ctx.ellipse(-0.18, -0.02, 0.16, 0.13, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
}

/* ---------------- 房间标注 ---------------- */
function drawRoomLabels(ctx) {
  const typeName = { hall: '大厅', lobby: '门厅', office: '办公室', storage: '储藏间', meeting: '会议室', bathroom: '卫生间', room: '房间' };
  for (const r of G.rooms) {
    if (r.cleared) continue;
    const cx = (r.x0 + r.x1 + 1) / 2 * TILE, cy = (r.y0 + r.y1 + 1) / 2 * TILE;
    ctx.save();
    ctx.globalAlpha = G.started ? 0.16 : 0.5;
    ctx.font = '600 10px "Consolas",monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(150,180,210,0.75)';
    ctx.fillText(String(400 + r.id), cx, cy - 7);
    ctx.globalAlpha = G.started ? 0.12 : 0.34;
    ctx.font = '500 8.5px "Microsoft YaHei",sans-serif';
    ctx.fillText(typeName[r.type] || '', cx, cy + 4);
    ctx.restore();
  }
  if (SQ.active && SQ.room) {
    const r = SQ.room;
    ctx.save();
    ctx.strokeStyle = 'rgba(242,160,29,0.28)';
    ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
    ctx.strokeRect(r.x0 * TILE, r.y0 * TILE, (r.x1 - r.x0 + 1) * TILE, (r.y1 - r.y0 + 1) * TILE);
    ctx.restore();
  }
}

/* ---------------- 突入点 ---------------- */
function drawEntries(ctx) {
  if (G.started) return;
  for (const e of G.building.entries) {
    ctx.save();
    ctx.translate(e.x * TILE, e.y * TILE);
    const pulse = 0.55 + Math.sin(V.t * 2.6) * 0.25;
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
    g.addColorStop(0, `rgba(79,224,192,${0.16 * pulse})`);
    g.addColorStop(1, 'rgba(79,224,192,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, 7); ctx.fill();
    ctx.strokeStyle = `rgba(120,255,220,${0.85 * pulse})`; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, 7); ctx.stroke();
    ctx.fillStyle = '#4fe0c0';
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(6, 2); ctx.lineTo(0, 0); ctx.lineTo(-6, 2); ctx.closePath(); ctx.fill();
    ctx.font = '600 9.5px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(170,240,220,0.9)';
    ctx.fillText(e.name, 0, 26);
    ctx.restore();
  }
}

/* ---------------- 人质 ---------------- */
function drawObjectives(ctx) {
  // 异常情报
  for (const it of G.intel || []) {
    if (it.taken) continue;
    if (!tileVisible(Math.floor(it.x), Math.floor(it.y))) continue;
    ctx.save();
    ctx.translate(it.x * TILE, it.y * TILE);
    const pulse = 0.55 + Math.sin(V.t * 3) * 0.3;
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 20);
    g.addColorStop(0, `rgba(120,255,220,${0.32 * pulse})`);
    g.addColorStop(1, 'rgba(120,255,220,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 20, 0, 7); ctx.fill();
    ctx.fillStyle = '#08161a'; ctx.strokeStyle = '#4fe0c0'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(-6, -6, 12, 12, 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#4fe0c0';
    ctx.font = '700 8px "Consolas",monospace'; ctx.textAlign = 'center';
    ctx.fillText('X', 0, 3);
    if (it.prog > 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(-14, 10, 28, 3);
      ctx.fillStyle = '#4fe0c0'; ctx.fillRect(-14, 10, 28 * clamp(it.prog / 1.2, 0, 1), 3);
    }
    ctx.restore();
  }
  for (const h of G.hostages) {
    if (!h.alive) continue;
    if (!h.secured && !tileVisible(Math.floor(h.x), Math.floor(h.y))) continue;
    ctx.save();
    ctx.translate(h.x * TILE, h.y * TILE);
    if (h.danger > 0.05 && !h.secured) {
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
      g.addColorStop(0, `rgba(255,60,90,${0.35 * h.danger})`);
      g.addColorStop(1, 'rgba(255,60,90,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 26, 0, 7); ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.ellipse(0, 4, 9, 4, 0, 0, 7); ctx.fill();
    ctx.fillStyle = h.secured ? '#2f6b5c' : '#3b4656';
    ctx.beginPath(); ctx.ellipse(0, 0, 5.5, 7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#c9a98a';
    ctx.beginPath(); ctx.arc(0, -5, 3.6, 0, 7); ctx.fill();
    ctx.strokeStyle = h.secured ? 'rgba(79,224,192,0.9)' : `rgba(255,220,150,${0.25 + h.danger * 0.5})`;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, -5, h.secured ? 7 : 8 + Math.sin(V.t * 3) * 2, 0, 7); ctx.stroke();
    if (h.secured) {
      ctx.font = '600 8px "Consolas",monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(79,224,192,0.9)';
      ctx.fillText('SAFE', 0, -16);
    }
    ctx.restore();
  }
}

function drawBodies(ctx) {
  for (const e of G.enemies) {
    if (e.alive) continue;
    ctx.save();
    ctx.translate(e.x * TILE, e.y * TILE);
    ctx.rotate(e.deadRot || 0.4);
    ctx.fillStyle = 'rgba(60,8,12,0.45)';
    ctx.beginPath(); ctx.ellipse(0.1, 0.1, 14, 8, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#171d25';
    ctx.beginPath(); ctx.ellipse(0, 0, 9, 5.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#242d39';
    ctx.beginPath(); ctx.arc(-5, 0, 4, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,80,110,0.4)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(-5, 0, 5.2, 0, 7); ctx.stroke();
    ctx.restore();
  }
}

/* ---------------- 路径 ---------------- */
function drawPaths(ctx) {
  if (V.hudMode === 'brief' || V.hudMode === 'report') return;
  for (const op of G.ops) {
    if (!op.alive || op.downed) continue;
    const sel = G.ops[G.selected] === op;
    if (!sel) continue;
    const pts = [];
    if (op.path) for (let i = op.pathI; i < op.path.length; i++) pts.push(op.path[i]);
    for (const t of op.tasks) {
      if (t.type === 'move' || t.type === 'stage' || t.type === 'flash') pts.push({ x: Math.floor(t.x), y: Math.floor(t.y) });
    }
    if (!pts.length) continue;
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.lineDashOffset = -V.t * 14;
    ctx.strokeStyle = sel ? 'rgba(242,160,29,0.85)' : 'rgba(242,160,29,0.3)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(op.x * TILE, op.y * TILE);
    for (const p of pts) ctx.lineTo((p.x + 0.5) * TILE, (p.y + 0.5) * TILE);
    ctx.stroke();
    ctx.restore();
    // 节点
    let last = { x: op.x, y: op.y };
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const sx = (p.x + 0.5) * TILE, sy = (p.y + 0.5) * TILE;
      const stageObj = op.tasks.filter(t => t.type === 'stage');
      ctx.save();
      ctx.fillStyle = sel ? '#f2a01d' : 'rgba(242,160,29,0.5)';
      ctx.beginPath(); ctx.arc(sx, sy, 3, 0, 7); ctx.fill();
      ctx.restore();
      last = p;
    }
  }
  // 悬停标记
  if (V.hover && V.hudMode === 'plan') {
    ctx.save();
    ctx.strokeStyle = 'rgba(242,160,29,0.6)'; ctx.lineWidth = 1;
    const hx = Math.floor(V.hover.x) * TILE, hy = Math.floor(V.hover.y) * TILE;
    ctx.strokeRect(hx + 2, hy + 2, TILE - 4, TILE - 4);
    ctx.beginPath(); ctx.moveTo(hx + TILE / 2 - 5, hy + TILE / 2); ctx.lineTo(hx + TILE / 2 + 5, hy + TILE / 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx + TILE / 2, hy + TILE / 2 - 5); ctx.lineTo(hx + TILE / 2, hy + TILE / 2 + 5); ctx.stroke();
    ctx.restore();
  }
}

/* ---------------- 干员 ---------------- */
function drawOp(ctx, op) {
  const x = op.x * TILE, y = op.y * TILE;
  const t = V.t;
  const sel = G.ops[G.selected] === op;
  const accent = op.def.id === 'op1' ? '#f2a01d' : op.def.id === 'op2' ? '#66b6ff' : op.def.id === 'op3' ? '#ffd166' : '#7dffb0';
  ctx.save();
  ctx.translate(x, y);
  // 阴影
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath(); ctx.ellipse(0, 4, 12, 6.5, 0, 0, 7); ctx.fill();
  // 选中环
  if (sel) {
    ctx.strokeStyle = 'rgba(242,160,29,0.8)'; ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]); ctx.lineDashOffset = -t * 10;
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
  }
  // 强光手电光锥（世界空间，先画在实体下）
  if (op.lightOn) {
    ctx.save();
    ctx.rotate(op.facing);
    const cone = ctx.createLinearGradient(0, 0, 11 * TILE, 0);
    cone.addColorStop(0, 'rgba(255,240,200,0.30)');
    cone.addColorStop(0.5, 'rgba(255,235,190,0.10)');
    cone.addColorStop(1, 'rgba(255,235,190,0)');
    ctx.fillStyle = cone;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.arc(0, 0, 11 * TILE, -0.34, 0.34);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.rotate(op.facing + Math.PI / 2);
  if (op.downed) {
    ctx.fillStyle = '#2a3441';
    ctx.beginPath(); ctx.ellipse(0, 0, 9, 5, 0.9 + Math.sin(t * 3) * 0.1, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,60,90,0.7)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, -8, 2, 0, 7); ctx.stroke();
    ctx.restore();
    return;
  }
  const walk = (op.moving ? Math.sin(t * 13 + op.uid * 2) : 0);
  // 腿
  ctx.fillStyle = '#151b23';
  ctx.fillRect(-6, 6 + walk * 2, 4.6, 10);
  ctx.fillRect(1.4, 6 - walk * 2, 4.6, 10);
  // 背包
  ctx.fillStyle = '#1b222c';
  ctx.beginPath(); ctx.roundRect(-5.5, 6, 11, 7, 2.4); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 1; ctx.stroke();
  // 战术背心主体
  const bodyG = ctx.createLinearGradient(-8, -8, 8, 10);
  bodyG.addColorStop(0, '#39485a');
  bodyG.addColorStop(1, '#1c2530');
  ctx.fillStyle = bodyG;
  ctx.beginPath(); ctx.roundRect(-8, -7, 16, 15, 4); ctx.fill();
  // 板甲
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath(); ctx.roundRect(-6, -5, 12, 7, 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.roundRect(-8, -7, 16, 15, 4); ctx.stroke();
  // 弹匣包
  ctx.fillStyle = '#2a3745';
  ctx.fillRect(-6, 2, 4, 3.4); ctx.fillRect(-1, 2.2, 4, 3.4); ctx.fillRect(4, 2, 3.4, 3.2);
  // 肩垫
  ctx.fillStyle = '#2f3d4d';
  ctx.beginPath(); ctx.arc(-8, -2, 3, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(8, -2, 3, 0, 7); ctx.fill();
  ctx.fillStyle = accent; ctx.globalAlpha = 0.85;
  ctx.beginPath(); ctx.arc(-8, -2, 1.3, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(8, -2, 1.3, 0, 7); ctx.fill();
  ctx.globalAlpha = 1;
  // 手臂 + 枪
  ctx.fillStyle = '#33414f';
  ctx.beginPath(); ctx.roundRect(-7.5, -10, 4, 9, 2); ctx.fill();
  ctx.beginPath(); ctx.roundRect(3.5, -10, 4, 9, 2); ctx.fill();
  // 枪
  ctx.fillStyle = '#10151b';
  ctx.fillRect(-1.6, -19, 3.2, 15);
  ctx.fillStyle = '#0a0e12';
  ctx.fillRect(-0.9, -25, 1.8, 7);
  ctx.fillStyle = '#1a222c';
  ctx.fillRect(-2.2, -12, 4.4, 4.5);      // 弹匣
  ctx.fillStyle = '#0c1116';
  ctx.fillRect(-2.2, -8.5, 4.4, 2);       // 握把
  // 激光指示
  ctx.strokeStyle = `rgba(255,60,60,${0.28 + Math.sin(t * 8) * 0.12})`;
  ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(0, -25); ctx.lineTo(0 + Math.sin(t) * 2, -25 - 30); ctx.stroke();
  // 头盔
  const helm = ctx.createRadialGradient(-2, -4, 1, 0, -1, 8);
  helm.addColorStop(0, '#46586c');
  helm.addColorStop(1, '#222b36');
  ctx.fillStyle = helm;
  ctx.beginPath(); ctx.arc(0, -1, 7, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1; ctx.stroke();
  // 护目镜
  ctx.fillStyle = 'rgba(120,220,255,0.55)';
  ctx.beginPath(); ctx.roundRect(-5, -3.4, 10, 3.2, 1.6); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(-3.5, -3, 3, 1);
  // 头盔灯
  if (op.lightOn) {
    ctx.fillStyle = '#fff4c8';
    ctx.shadowColor = '#fff0c0'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(0, -8, 2.2, 0, 7); ctx.fill();
    ctx.shadowBlur = 0;
  }
  // 盾（老栓）
  if (op.shield) {
    ctx.save();
    ctx.globalAlpha = 0.62;
    const sg = ctx.createLinearGradient(-12, 0, 12, 0);
    sg.addColorStop(0, 'rgba(90,150,200,0.35)');
    sg.addColorStop(0.5, 'rgba(150,210,255,0.20)');
    sg.addColorStop(1, 'rgba(90,150,200,0.35)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.roundRect(-13, -26, 26, 16, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(120,200,255,0.75)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.roundRect(-13, -26, 26, 16, 5); ctx.stroke();
    ctx.fillStyle = 'rgba(200,235,255,0.18)';
    ctx.fillRect(-9, -24, 18, 2.5);
    ctx.restore();
  }
  // 枪口火焰
  if (op.muzzle > 0) {
    const m = op.muzzle / 0.07;
    ctx.fillStyle = `rgba(255,225,150,${0.9 * m})`;
    ctx.shadowColor = '#ffcc66'; ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.moveTo(0, -25);
    ctx.lineTo(-4 * m, -31 - 5 * m);
    ctx.lineTo(0, -29);
    ctx.lineTo(4 * m, -31 - 5 * m);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
  }
  // 受击闪白
  if (op.hitFlash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,80,90,${op.hitFlash * 2})`;
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, 7); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();

  // 名牌 + 状态 + 血条（世界空间，不随朝向旋转）
  ctx.save();
  ctx.translate(x, y);
  const roleIdx = { LEAD: 0, SHIELD: 1, BREACH: 2, MARK: 3 }[op.code] || 0;
  let off = -34 - roleIdx * 12;
  let guard = 0;
  while (V.labels.some(r => Math.abs(r.x - x) < 34 && Math.abs(r.y - (y + off)) < 11) && guard++ < 7) off -= 11;
  V.labels.push({ x, y: y + off });
  let tag = '', tagColor = '#7fd8ff';
  if (!op.alive) { tag = '阵亡'; tagColor = '#ff5470'; }
  else if (op.downed) { tag = '倒地'; tagColor = '#ff5470'; }
  else if (op.reloading) { tag = '换弹中'; tagColor = '#ffd166'; }
  else if (op.aimTarget) { tag = '交火'; tagColor = '#ff5470'; }
  else if (op.state === 'STAGED') { tag = '待命'; tagColor = '#f2a01d'; }
  const wBox = Math.max(34, ctx.measureText ? 34 : 34);
  ctx.fillStyle = 'rgba(4,8,12,0.78)';
  ctx.fillRect(-18, off - 3, 36, 12);
  ctx.strokeStyle = 'rgba(122,160,200,0.25)'; ctx.lineWidth = 0.7;
  ctx.strokeRect(-18, off - 3, 36, 12);
  ctx.fillStyle = 'rgba(242,160,29,0.9)';
  ctx.fillRect(-18, off - 3, 1.6, 12);
  ctx.font = '700 9px "Microsoft YaHei",sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = sel ? '#ffd489' : '#e5eef7';
  ctx.fillText(op.name, -15, off + 6);
  if (tag) {
    ctx.font = '600 7px "Microsoft YaHei",sans-serif';
    ctx.fillStyle = tagColor;
    ctx.textAlign = 'center';
    ctx.fillText(tag, 0, off + 20);
  }
  // 血条
  const w = 26, hpw = w * (op.hp / op.maxHp);
  ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(-w / 2, 12, w, 2.6);
  ctx.fillStyle = op.hp / op.maxHp > 0.5 ? '#57e39b' : op.hp / op.maxHp > 0.25 ? '#f2c14e' : '#ff5470';
  ctx.fillRect(-w / 2, 12, hpw, 2.6);
  // 状态文字
  if (op.reloading) { ctx.fillStyle = '#ffcf6b'; ctx.font = '600 8px Consolas,monospace'; ctx.fillText('RELOAD', 0, 22); }
  if (op.state === 'STAGED') { ctx.fillStyle = '#f2a01d'; ctx.font = '600 8px Consolas,monospace'; ctx.fillText('READY', 0, 22); }
  ctx.restore();
}

/* ---------------- 敌人 ---------------- */
function drawEnemy(ctx, e) {
  if (e.disguised) {
    const seen = G.ops.some(o => o.alive && !o.downed && losClear(o.x, o.y, e.x, e.y));
    if (!seen) return;
    const x = e.x * TILE, y = e.y * TILE;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.ellipse(0, 4, 9, 4, 0, 0, 7); ctx.fill();
    // 伪装成跪姿人质
    ctx.fillStyle = '#3f4a58';
    ctx.beginPath(); ctx.ellipse(0, 0, 5.6, 7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#c9a98a';
    ctx.beginPath(); ctx.arc(0, -5, 3.6, 0, 7); ctx.fill();
    // 细微违和：偶尔闪一下紫色轮廓
    if (Math.sin(V.t * 3.1 + e.uid) > 0.9) {
      ctx.strokeStyle = 'rgba(160,107,255,0.8)';
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, -1, 8, 10, 0, 0, 7); ctx.stroke();
    }
    ctx.font = '500 7.5px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(200,230,255,0.75)';
    ctx.fillText('人质?', 0, -16);
    ctx.restore();
    return;
  }
  if (!isEnemyVisible(e)) {
    // 最后已知位置：空心菱形
    const ks = G.enemySeen[e.id];
    if (ks && G.time - ks.t < 6) {
      const a = 1 - (G.time - ks.t) / 6;
      ctx.save();
      ctx.translate(ks.x * TILE, ks.y * TILE);
      ctx.globalAlpha = a * 0.7;
      ctx.strokeStyle = '#ff3b5c'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(6, 0); ctx.lineTo(0, 6); ctx.lineTo(-6, 0); ctx.closePath(); ctx.stroke();
      ctx.globalAlpha = a * 0.35;
      ctx.beginPath(); ctx.arc(0, 0, 11 + Math.sin(V.t * 4) * 2, 0, 7); ctx.stroke();
      ctx.restore();
    }
    return;
  }
  const x = e.x * TILE, y = e.y * TILE;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath(); ctx.ellipse(0, 4, e.boss ? 20 : 11, e.boss ? 11 : 6, 0, 0, 7); ctx.fill();
  if (e.boss) { drawBoss(ctx, e); ctx.restore(); drawEnemyLabel(ctx, e); return; }
  ctx.rotate(e.facing + Math.PI / 2);
  const walk = e.moving ? Math.sin(V.t * 12 + e.uid * 3) : 0;
  // 腿
  ctx.fillStyle = '#1a1418';
  ctx.fillRect(-5.4, 6 + walk * 2, 4.2, 9);
  ctx.fillRect(1.2, 6 - walk * 2, 4.2, 9);
  // 躯干
  const g = ctx.createLinearGradient(-8, -8, 8, 8);
  if (e.melee) { g.addColorStop(0, '#4a3a42'); g.addColorStop(1, '#241a20'); }
  else { g.addColorStop(0, '#44333a'); g.addColorStop(1, '#1e161a'); }
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.roundRect(-7.5, -7, 15, 14, 4); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.roundRect(-7.5, -7, 15, 14, 4); ctx.stroke();
  // 血迹
  ctx.fillStyle = 'rgba(120,20,26,0.45)';
  ctx.beginPath(); ctx.ellipse(-3, 3, 3.4, 2.4, 0.4, 0, 7); ctx.fill();
  // 手臂
  ctx.fillStyle = '#2c2026';
  if (e.melee) {
    ctx.beginPath(); ctx.roundRect(-8, -15, 4, 12, 2); ctx.fill();
    ctx.beginPath(); ctx.roundRect(4, -15, 4, 12, 2); ctx.fill();
    ctx.fillStyle = 'rgba(190,160,150,0.45)';
    ctx.beginPath(); ctx.arc(-6, -16, 2.6, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(6, -16, 2.6, 0, 7); ctx.fill();
  } else {
    ctx.beginPath(); ctx.roundRect(-8, -10, 4, 9, 2); ctx.fill();
    ctx.beginPath(); ctx.roundRect(4, -10, 4, 9, 2); ctx.fill();
    ctx.fillStyle = '#0e0c10';
    ctx.fillRect(-1.4, -18, 2.8, 13);
    ctx.fillStyle = '#151218';
    ctx.fillRect(-2, -12, 4, 4);
  }
  // 头
  const hg = ctx.createRadialGradient(-1.5, -2, 1, 0, 0, 7);
  if (e.melee) { hg.addColorStop(0, '#7a6158'); hg.addColorStop(1, '#3a2a2a'); }
  else { hg.addColorStop(0, '#4a3a40'); hg.addColorStop(1, '#241a1e'); }
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.arc(0, -1, 6.6, 0, 7); ctx.fill();
  // 感染体的眼睛
  if (e.melee) {
    ctx.fillStyle = 'rgba(255,70,80,0.85)';
    ctx.beginPath(); ctx.arc(-2.4, -4, 1.2, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(2.4, -4, 1.2, 0, 7); ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(255,90,90,0.5)';
    ctx.beginPath(); ctx.roundRect(-4, -3.6, 8, 2.6, 1.2); ctx.fill();
  }
  if (e.muzzle > 0) {
    const m = e.muzzle / 0.07;
    ctx.fillStyle = `rgba(255,210,140,${0.9 * m})`;
    ctx.shadowColor = '#ffbb66'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(-3.5 * m, -24 - 4 * m); ctx.lineTo(0, -22); ctx.lineTo(3.5 * m, -24 - 4 * m); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
  }
  if (e.hitFlash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,90,90,${e.hitFlash * 2})`;
    ctx.beginPath(); ctx.arc(0, 0, 11, 0, 7); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();
  drawEnemyLabel(ctx, e);
}

function drawEnemyLabel(ctx, e) {
  ctx.save();
  ctx.translate(e.x * TILE, e.y * TILE);
  if (e.wounded && !e.detained) {
    const op = G.ops.find(o => o.task && o.task.type === 'detain' && o.task.id === e.id);
    const p = op ? clamp((op.detainT || 0) / 0.9, 0, 1) : 0;
    ctx.font = '700 8px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb347';
    ctx.fillText(op ? '拘捕中' : '倒地', 0, -24);
    if (op) {
      ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(-16, -20, 32, 3);
      ctx.fillStyle = '#4fe0c0'; ctx.fillRect(-16, -20, 32 * p, 3);
    }
    ctx.restore();
    return;
  }
  // 警戒标记
  const angry = e.state === 'COMBAT';
  ctx.font = '700 10px "Consolas",monospace';
  ctx.textAlign = 'center';
  if (e.hp < e.maxHp) {
    const w = 22, hpw = w * (e.hp / e.maxHp);
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(-w / 2, -26, w, 2.6);
    ctx.fillStyle = '#ff4d63'; ctx.fillRect(-w / 2, -26, hpw, 2.6);
  }
  if (angry) {
    ctx.fillStyle = '#ff3b5c';
    ctx.beginPath();
    const yy = -22 + Math.sin(V.t * 8) * 1.2;
    ctx.moveTo(0, yy - 4); ctx.lineTo(3.5, yy); ctx.lineTo(0, yy + 4); ctx.lineTo(-3.5, yy);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

function drawBoss(ctx, e) {
  const t = V.t;
  const r = 15;
  // 红光环
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, r + 22);
  g.addColorStop(0, 'rgba(255,40,70,0.28)');
  g.addColorStop(0.6, 'rgba(255,40,70,0.08)');
  g.addColorStop(1, 'rgba(255,40,70,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r + 22, 0, 7); ctx.fill();
  // 拖尾衣摆
  ctx.save();
  ctx.rotate(e.facing);
  ctx.fillStyle = 'rgba(20,10,14,0.92)';
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const wob = Math.sin(t * 2 + i) * 2.5;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * 10, Math.sin(a) * 10 + 6, 6 + wob, 3.5, a, 0, 7);
    ctx.fill();
  }
  ctx.restore();
  // 身体
  const bg = ctx.createRadialGradient(-3, -3, 2, 0, 0, r);
  bg.addColorStop(0, '#3a1b24');
  bg.addColorStop(1, '#12080c');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.ellipse(0, 0, 12, 14, Math.sin(t * 0.6) * 0.1, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(255,60,90,0.5)'; ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.ellipse(0, 0, 12, 14, Math.sin(t * 0.6) * 0.1, 0, 7); ctx.stroke();
  // 头 + 眼
  ctx.fillStyle = '#1a0d12';
  ctx.beginPath(); ctx.arc(0, -4, 6.4, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,50,80,0.95)';
  ctx.shadowColor = '#ff2a4a'; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.arc(-2.3, -5, 1.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(2.3, -5, 1.5, 0, 7); ctx.fill();
  ctx.shadowBlur = 0;
  // 过载状态
  if (e.exposed) {
    ctx.strokeStyle = 'rgba(120,230,255,0.9)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r + 6 + Math.sin(t * 10) * 2, 0, 7); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,230,255,0.25)';
    ctx.beginPath(); ctx.arc(0, 0, r + 12, 0, 7); ctx.stroke();
  } else {
    const p = e.exposure / 4;
    ctx.strokeStyle = `rgba(120,230,255,${0.25 + p * 0.5})`; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, 0, r + 7, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
  }
}

function isEnemyVisible(e) {
  if (e.stalker && !e.lit) {
    const near = G.ops.some(o => o.alive && !o.downed && Math.hypot(o.x - e.x, o.y - e.y) < 4.2);
    if (!near) return false;
  }
  for (const o of G.ops) {
    if (!o.alive || o.downed) continue;
    const d = Math.hypot(e.x - o.x, e.y - o.y);
    if (d > 24) continue;
    if (losClear(o.x, o.y, e.x, e.y)) return true;
  }
  return false;
}

/* ---------------- 弹道 / 特效 ---------------- */
function drawTracers(ctx) {
  for (const tr of G.tracers) {
    const a = 1 - tr.t / tr.life;
    ctx.save();
    ctx.strokeStyle = tr.hostile ? `rgba(255,120,90,${a * 0.9})` : `rgba(255,225,150,${a * 0.95})`;
    ctx.lineWidth = 1.4;
    ctx.shadowColor = tr.hostile ? '#ff7a5a' : '#ffd98a';
    ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.moveTo(tr.x1 * TILE, tr.y1 * TILE); ctx.lineTo(tr.x2 * TILE, tr.y2 * TILE); ctx.stroke();
    ctx.restore();
  }
}
function drawFx(ctx) {
  for (const f of G.fx) {
    const a = 1 - f.t / f.life;
    ctx.save();
    if (f.type === 'spark') {
      ctx.fillStyle = f.color;
      ctx.globalAlpha = a;
      ctx.beginPath(); ctx.arc(f.x * TILE, f.y * TILE, f.small ? 1.2 : 2.4, 0, 7); ctx.fill();
    } else if (f.type === 'ring') {
      ctx.strokeStyle = f.color; ctx.globalAlpha = a * 0.8; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(f.x * TILE, f.y * TILE, (1 - a) * f.r * TILE, 0, 7); ctx.stroke();
    } else if (f.type === 'door') {
      ctx.fillStyle = `rgba(255,180,90,${a * 0.5})`;
      ctx.beginPath(); ctx.arc(f.x * TILE, f.y * TILE, (1 - a) * 16, 0, 7); ctx.fill();
    } else if (f.type === 'flash') {
      const k = 1 - a;
      const cx2 = f.x * TILE, cy2 = f.y * TILE;
      // 主爆闪
      const g = ctx.createRadialGradient(cx2, cy2, 2, cx2, cy2, f.r * TILE * (0.35 + k * 1.1));
      g.addColorStop(0, `rgba(255,255,255,${a * 0.95})`);
      g.addColorStop(0.35, `rgba(255,245,210,${a * 0.55})`);
      g.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx2, cy2, f.r * TILE, 0, 7); ctx.fill();
      // 冲击波双环
      for (let r = 0; r < 2; r++) {
        ctx.strokeStyle = `rgba(255,255,255,${a * (0.7 - r * 0.3)})`;
        ctx.lineWidth = 3 - r * 1.2;
        ctx.beginPath();
        ctx.arc(cx2, cy2, f.r * TILE * (0.25 + k * (0.9 + r * 0.35)), 0, 7);
        ctx.stroke();
      }
      // 星芒
      ctx.save();
      ctx.translate(cx2, cy2);
      ctx.globalAlpha = a * 0.85;
      for (let s = 0; s < 8; s++) {
        const ang2 = s / 8 * Math.PI * 2 + V.t * 0.6;
        const len = f.r * TILE * (0.5 + k * 1.2) * (s % 2 ? 0.6 : 1);
        const lg = ctx.createLinearGradient(0, 0, Math.cos(ang2) * len, Math.sin(ang2) * len);
        lg.addColorStop(0, 'rgba(255,255,255,0.9)');
        lg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = lg; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(ang2) * len, Math.sin(ang2) * len); ctx.stroke();
      }
      ctx.restore();
    } else if (f.type === 'text') {
      ctx.fillStyle = f.color; ctx.globalAlpha = a;
      ctx.font = '700 11px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x * TILE, f.y * TILE - (1 - a) * 12);
    } else if (f.type === 'dmg') {
      ctx.globalAlpha = Math.min(1, a * 1.6);
      ctx.fillStyle = f.color;
      ctx.font = '700 11px "Consolas",monospace';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 4;
      ctx.fillText(f.text, f.x * TILE, f.y * TILE - (1 - a) * 18);
      ctx.shadowBlur = 0;
    } else if (f.type === 'slash') {
      ctx.strokeStyle = `rgba(255,80,100,${a})`; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(f.x * TILE, f.y * TILE, 10, -0.5, 1.6); ctx.stroke();
    }
    ctx.restore();
  }
}

/* ---------------- 光照 ---------------- */
function drawLighting(ctx) {
  const lc = V.lightCtx;
  const lw = Math.ceil(V.W / 2), lh = Math.ceil(V.H / 2);
  if (V.light.width !== lw) { V.light.width = lw; V.light.height = lh; }
  lc.setTransform(1, 0, 0, 1, 0, 0);
  lc.clearRect(0, 0, lw, lh);
  lc.fillStyle = 'rgba(3,6,11,0.54)';
  lc.fillRect(0, 0, lw, lh);
  lc.save();
  lc.scale(0.5, 0.5);
  lc.globalCompositeOperation = 'destination-out';
  // 灯池
  for (const lamp of G.lamps) {
    if (lampIsCut(lamp)) continue;
    const s = worldToScreen(lamp.x, lamp.y);
    const flick = lamp.power * (0.85 + Math.sin(V.t * 2.2 + lamp.phase) * 0.08) * V.flick;
    const rr = lamp.r * TILE * V.scale;
    if (s.x < -rr || s.x > V.W + rr || s.y < -rr || s.y > V.H + rr) continue;
    const g = lc.createRadialGradient(s.x, s.y, 0, s.x, s.y, rr);
    g.addColorStop(0, `rgba(0,0,0,${0.98 * flick})`);
    g.addColorStop(0.5, `rgba(0,0,0,${0.62 * flick})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lc.fillStyle = g;
    lc.beginPath(); lc.arc(s.x, s.y, rr, 0, 7); lc.fill();
  }
  // 手电 / 干员周围
  for (const op of G.ops) {
    if (!op.alive) continue;
    const s = worldToScreen(op.x, op.y);
    const rr = TILE * V.scale * 2.2;
    const g = lc.createRadialGradient(s.x, s.y, 0, s.x, s.y, rr);
    g.addColorStop(0, 'rgba(0,0,0,0.5)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lc.fillStyle = g; lc.beginPath(); lc.arc(s.x, s.y, rr, 0, 7); lc.fill();
    if (op.lightOn) {
      const len = 11 * TILE * V.scale;
      const g2 = lc.createRadialGradient(s.x, s.y, 0, s.x, s.y, len);
      g2.addColorStop(0, 'rgba(0,0,0,0.85)');
      g2.addColorStop(0.7, 'rgba(0,0,0,0.35)');
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = g2;
      lc.beginPath(); lc.moveTo(s.x, s.y); lc.arc(s.x, s.y, len, op.facing - 0.34, op.facing + 0.34); lc.closePath(); lc.fill();
    }
  }
  // 枪口闪光
  for (const op of G.ops) {
    if (op.muzzle > 0 && op.alive) {
      const s = worldToScreen(op.x, op.y);
      const rr = TILE * V.scale * 3;
      const g = lc.createRadialGradient(s.x, s.y, 0, s.x, s.y, rr);
      g.addColorStop(0, 'rgba(0,0,0,0.9)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = g; lc.beginPath(); lc.arc(s.x, s.y, rr, 0, 7); lc.fill();
    }
  }
  for (const e of G.enemies) {
    if (!e.alive || !isEnemyVisible(e)) continue;
    const s = worldToScreen(e.x, e.y);
    const rr = TILE * V.scale * 1.6;
    const g = lc.createRadialGradient(s.x, s.y, 0, s.x, s.y, rr);
    g.addColorStop(0, 'rgba(0,0,0,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    lc.fillStyle = g; lc.beginPath(); lc.arc(s.x, s.y, rr, 0, 7); lc.fill();
  }
  lc.restore();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(V.light, 0, 0, V.W, V.H);
  // 暖光叠加
  ctx.globalCompositeOperation = 'lighter';
  for (const lamp of G.lamps) {
    if (lampIsCut(lamp)) continue;
    const s = worldToScreen(lamp.x, lamp.y);
    const rr = lamp.r * TILE * V.scale * 0.8;
    if (s.x < -rr || s.x > V.W + rr || s.y < -rr || s.y > V.H + rr) continue;
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, rr);
    const a = 0.085 * lamp.power * V.flick;
    g.addColorStop(0, `rgba(255,206,140,${a})`);
    g.addColorStop(1, 'rgba(255,206,140,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, rr, 0, 7); ctx.fill();
  }
  for (const op of G.ops) {
    if (!op.alive || !op.lightOn) continue;
    const s = worldToScreen(op.x, op.y);
    const len = 11 * TILE * V.scale;
    ctx.save();
    ctx.translate(s.x, s.y); ctx.rotate(op.facing);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, 'rgba(255,240,200,0.20)');
    g.addColorStop(1, 'rgba(255,240,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, len, -0.34, 0.34); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/* ---------------- 迷雾 ---------------- */
function drawFog(ctx) {
  if (!G.vis) return;
  if (!G.started) return; // 规划阶段显示完整楼层图（建筑图纸）
  const fc = V.fogCtx;
  const img = fc.createImageData(G.mapW, G.mapH);
  for (let i = 0; i < G.mapW * G.mapH; i++) {
    const ex = G.explored[i];
    const v = ex ? (G.vis[i] ? 0 : 46) : 148;
    img.data[i * 4] = 3; img.data[i * 4 + 1] = 6; img.data[i * 4 + 2] = 11;
    img.data[i * 4 + 3] = v;
  }
  fc.putImageData(img, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.84;
  ctx.drawImage(V.fog, V.ox, V.oy, G.mapW * TILE * V.scale, G.mapH * TILE * V.scale);
  ctx.restore();
}

/* ---------------- 尘埃 / 后期 ---------------- */
function drawDust(ctx) {
  ctx.save();
  for (let i = 0; i < 26; i++) {
    const t = V.t * 0.25 + i * 1.7;
    const x = ((Math.sin(t * 0.7 + i) * 0.5 + 0.5) * V.W + t * 12) % V.W;
    const y = ((Math.cos(t * 0.5 + i * 2) * 0.5 + 0.5) * V.H);
    ctx.fillStyle = `rgba(190,210,230,${0.02 + (i % 3) * 0.01})`;
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  ctx.restore();
}
function drawPost(ctx) {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 暗角
  const g = ctx.createRadialGradient(V.W / 2, V.H / 2, Math.min(V.W, V.H) * 0.35, V.W / 2, V.H / 2, Math.max(V.W, V.H) * 0.78);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.72)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, V.W, V.H);
  // 闪光白屏
  if (V.flashWhite > 0.01) {
    ctx.fillStyle = `rgba(255,255,255,${V.flashWhite * 0.85})`;
    ctx.fillRect(0, 0, V.W, V.H);
  }
  // 噪点
  if (V.grain) {
    const pat = ctx.createPattern(V.grain, 'repeat');
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, V.W, V.H);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/* ---------------- 装饰性血迹添加 ---------------- */
function addBloodDecal(x, y) {
  V.decals = V.decals || [];
  V.decals.push({ type: 'blood', x, y, r: 6 + Math.random() * 7, rot: Math.random() * 6, a: 0.7 });
  if (V.decals.length > 120) V.decals.shift();
}
function addCasings(x, y, ang) {
  V.decals = V.decals || [];
  for (let i = 0; i < 2; i++) {
    V.decals.push({ type: 'shell', x: x + Math.cos(ang + 1.6) * (0.35 + Math.random() * 0.3), y: y + Math.sin(ang + 1.6) * (0.35 + Math.random() * 0.3), rot: Math.random() * 6, a: 1 });
  }
  if (V.decals.length > 160) V.decals.shift();
}
