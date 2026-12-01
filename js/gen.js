/* ============================================================
   ZERO SQUAD · 随机建筑生成
   BSP 风格楼层：走廊 + 房间 + 门 + 突入点 + 占领者
   ============================================================ */
'use strict';

function makeRNG(seed) {
  let s = (seed >>> 0) || 1;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
function ri(rng, a, b) { return a + Math.floor(rng() * (b - a + 1)); }
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

function generateBuilding(seed) {
  const rng = makeRNG(seed);
  const W = 45, H = 31;
  const grid = new Uint8Array(W * H).fill(T.WALL);
  const setG = (x, y, v) => { if (x > 0 && y > 0 && x < W - 1 && y < H - 1) grid[y * W + x] = v; };
  const getG = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? T.WALL : grid[y * W + x];

  const btype = pick(rng, BUILDING_TYPES);
  const corrs = [];
  corrs.push({ y: ri(rng, 8, 10), h: 2 });
  corrs.push({ y: ri(rng, 21, 23), h: 2 });
  corrs.sort((a, b) => a.y - b.y);

  // 走廊
  for (const c of corrs) {
    for (let x = 1; x < W - 1; x++) for (let y = c.y; y < c.y + c.h; y++) setG(x, y, T.FLOOR);
  }
  // 竖向走廊
  let vcor = null;
  if (btype.vcorr) {
    const vx = ri(rng, Math.floor(W * 0.44), Math.floor(W * 0.62));
    vcor = { x: vx, w: 2 };
    for (let y = 1; y < H - 1; y++) for (let x = vx; x < vx + 2; x++) setG(x, y, T.FLOOR);
  }

  // 带区（房间所在水平带）
  const bands = [];
  const first = corrs[0], last = corrs[corrs.length - 1];
  if (first.y - 3 >= 4) bands.push({ y0: 2, y1: first.y - 2, doorTop: -1, doorBot: first.y - 1 });
  for (let i = 0; i < corrs.length - 1; i++) {
    const a = corrs[i], b = corrs[i + 1];
    if (b.y - a.y - a.h >= 7) bands.push({ y0: a.y + a.h + 1, y1: b.y - 2, doorTop: a.y + a.h, doorBot: b.y - 1 });
  }
  if (H - 3 - (last.y + last.h) >= 4) bands.push({ y0: last.y + last.h + 1, y1: H - 3, doorTop: last.y + last.h, doorBot: -1 });

  // 房间：每个带区 2~4 间，宽度随机
  const rooms = [];
  let rid = 1;
  for (const band of bands) {
    const n = ri(rng, 2, 4);
    const total = W - 4;                 // x=2 .. W-3
    const avail = total - (n - 1);       // 预留 1 格墙
    const weights = Array.from({ length: n }, () => 0.7 + rng());
    const sum = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map(w => Math.max(6, Math.floor(avail * w / sum)));
    let used = widths.reduce((a, b) => a + b, 0);
    while (used < avail) { widths[ri(rng, 0, n - 1)]++; used++; }
    while (used > avail) { const i = widths.findIndex(w => w > 6); if (i < 0) break; widths[i]--; used--; }
    let cursor = 2;
    for (let k = 0; k < n; k++) {
      const w = widths[k];
      const x0 = cursor, x1 = cursor + w - 1;
      if (x1 > W - 3) break;
      const room = { id: rid++, x0, y0: band.y0, x1, y1: band.y1, type: 'room', doors: [], cleared: false };
      for (let y = room.y0; y <= room.y1; y++) for (let x = room.x0; x <= room.x1; x++) setG(x, y, T.FLOOR);
      rooms.push(room);
      cursor += w + 1;
    }
  }
  // 竖向走廊切穿房间：重新打通并标记
  if (vcor) {
    for (const r of rooms) {
      if (r.x0 - 1 <= vcor.x + vcor.w && r.x1 + 1 >= vcor.x) {
        // 房间与竖廊相邻（由走廊打穿处自然成为门候选）
        r.touchV = true;
      }
    }
  }

  // 门：房间外墙中隔一格就是走廊的位置
  const isRoomTile = (x, y) => rooms.some(r => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);
  const isCorridor = (x, y) => getG(x, y) === T.FLOOR && !isRoomTile(x, y);
  for (const r of rooms) {
    const cands = [];
    // 左右边界（1 格厚墙 + 外侧走廊）
    for (let y = r.y0; y <= r.y1; y++) {
      if (getG(r.x0 - 1, y) === T.WALL && isCorridor(r.x0 - 2, y)) cands.push({ x: r.x0 - 1, y, ix: r.x0, iy: y, ox: r.x0 - 2, oy: y, horiz: false });
      if (getG(r.x1 + 1, y) === T.WALL && isCorridor(r.x1 + 2, y)) cands.push({ x: r.x1 + 1, y, ix: r.x1, iy: y, ox: r.x1 + 2, oy: y, horiz: false });
    }
    // 上下边界
    for (let x = r.x0; x <= r.x1; x++) {
      if (getG(x, r.y0 - 1) === T.WALL && isCorridor(x, r.y0 - 2)) cands.push({ x, y: r.y0 - 1, ix: x, iy: r.y0, ox: x, oy: r.y0 - 2, horiz: true });
      if (getG(x, r.y1 + 1) === T.WALL && isCorridor(x, r.y1 + 2)) cands.push({ x, y: r.y1 + 1, ix: x, iy: r.y1, ox: x, oy: r.y1 + 2, horiz: true });
    }
    // 优先选与走廊相接的正中位置
    if (cands.length) {
      const midX = (r.x0 + r.x1) / 2, midY = (r.y0 + r.y1) / 2;
      cands.sort((a, b) => (Math.abs(a.x - midX) + Math.abs(a.y - midY)) - (Math.abs(b.x - midX) + Math.abs(b.y - midY)));
    }
    const chosen = [];
    const maxDoors = (cands.length > 2 && rng() < 0.3) ? 2 : 1;
    const pool = cands.slice();
    while (chosen.length < maxDoors && pool.length) {
      const idx = chosen.length === 0 ? ri(rng, 0, Math.min(2, pool.length - 1)) : ri(rng, 0, pool.length - 1);
      const c = pool.splice(idx, 1)[0];
      if (chosen.some(o => Math.abs(o.x - c.x) + Math.abs(o.y - c.y) < 4)) continue;
      chosen.push(c);
    }
    for (const c of chosen) {
      setG(c.x, c.y, T.DOOR);
      if (getG(c.ix, c.iy) !== T.FLOOR) setG(c.ix, c.iy, T.FLOOR);
      if (getG(c.ox, c.oy) !== T.FLOOR && getG(c.ox, c.oy) !== T.DOOR) setG(c.ox, c.oy, T.FLOOR);
      r.doors.push({ tx: c.x, ty: c.y, inside: { x: c.ix, y: c.iy }, outside: { x: c.ox, y: c.oy }, horiz: c.horiz });
    }
    // 类型
    const area = (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
    r.type = area > 80 ? pick(rng, ['hall', 'lobby', 'office']) : pick(rng, ['office', 'storage', 'meeting', 'room', 'bathroom']);
    r.center = { x: (r.x0 + r.x1) / 2 + 0.5, y: (r.y0 + r.y1) / 2 + 0.5 };
    r.seed = (rng() * 1e6) | 0;

    // 大房间：加一道带开口的隔断墙，避免全是大空盒子
    const rw = r.x1 - r.x0, rh = r.y1 - r.y0;
    if (rw >= 6 && rh >= 4 && rng() < 0.7) {
      const horiz = rw >= rh;
      const gap = ri(rng, 1, 2);
      if (horiz) {
        const wy = r.y0 + Math.floor(rh / 2);
        const gx = ri(rng, r.x0 + 1, r.x1 - 2);
        for (let x = r.x0; x <= r.x1; x++) {
          if (x >= gx && x < gx + gap) continue; // 留门洞
          if (getG(x, wy) === T.FLOOR) setG(x, wy, T.WALL);
        }
      } else {
        const wx = r.x0 + Math.floor(rw / 2);
        const gy = ri(rng, r.y0 + 1, r.y1 - 2);
        for (let y = r.y0; y <= r.y1; y++) {
          if (y >= gy && y < gy + gap) continue;
          if (getG(wx, y) === T.FLOOR) setG(wx, y, T.WALL);
        }
      }
    }

    // 大房间里加一些隔断/柜体（可作掩体），增加 CQB 层次
    if (area > 54) {
      const nCov = ri(rng, 1, 3);
      for (let k = 0; k < nCov; k++) {
        const cx = ri(rng, r.x0 + 1, r.x1 - 1);
        const cy = ri(rng, r.y0 + 1, r.y1 - 1);
        const horiz = rng() < 0.5;
        const len = ri(rng, 1, 2);
        for (let i = 0; i <= len; i++) {
          const px2 = horiz ? cx + i : cx;
          const py2 = horiz ? cy : cy + i;
          if (px2 >= r.x1 || py2 >= r.y1) continue;
          if (getG(px2, py2) !== T.FLOOR) continue;
          // 不要堵在门正前方
          if (r.doors.some(d => Math.abs(d.inside.x - px2) + Math.abs(d.inside.y - py2) < 3)) continue;
          setG(px2, py2, T.COVER);
        }
      }
    }
  }

  // 窗户（外墙上随机，纯装饰/可透视线）
  for (let x = 2; x < W - 2; x++) {
    if (getG(x, 0) === T.WALL && (getG(x, 1) === T.FLOOR) && rng() < 0.25) setG(x, 0, T.WIN);
    if (getG(x, H - 1) === T.WALL && (getG(x, H - 2) === T.FLOOR) && rng() < 0.25) setG(x, H - 1, T.WIN);
  }
  for (let y = 2; y < H - 2; y++) {
    if (getG(0, y) === T.WALL && (getG(1, y) === T.FLOOR) && rng() < 0.2) setG(0, y, T.WIN);
    if (getG(W - 1, y) === T.WALL && (getG(W - 2, y) === T.FLOOR) && rng() < 0.2) setG(W - 1, y, T.WIN);
  }

  // 突入点：主走廊两端
  const entries = [];
  const c0 = corrs[0];
  entries.push({ x: 2.5, y: c0.y + c0.h / 2, name: '东侧主入口', door: { x: 1, y: c0.y } });
  if (corrs.length > 1) {
    const cN = corrs[corrs.length - 1];
    entries.push({ x: W - 3.5, y: cN.y + cN.h / 2, name: '西侧后勤入口', door: { x: W - 2, y: cN.y } });
  } else {
    entries.push({ x: W - 3.5, y: c0.y + c0.h / 2, name: '西侧货物入口', door: { x: W - 2, y: c0.y } });
  }
  entries.forEach(e => { if (e.door) setG(e.door.x, e.door.y, T.DOOR); });

  // 每间房一个配电箱 / 照明开关，放在门外走廊侧
  const breakers = [];
  for (const r of rooms) {
    const d = r.doors[0];
    if (!d) continue;
    breakers.push({ id: 'br' + r.id, roomId: r.id, x: d.outside.x + 0.5, y: d.outside.y + 0.5, on: true });
  }

  // 异常情报点：随机两间房
  const intel = [];
  const icand = rooms.filter(r => (r.x1 - r.x0) >= 2 && (r.y1 - r.y0) >= 2);
  for (let i = 0; i < 2 && icand.length; i++) {
    const r = icand.splice(Math.floor(rng() * icand.length), 1)[0];
    let px = r.x0 + 1 + Math.floor(rng() * Math.max(1, r.x1 - r.x0 - 1));
    let py = r.y0 + 1 + Math.floor(rng() * Math.max(1, r.y1 - r.y0 - 1));
    if (getG(px, py) !== T.FLOOR) { px = r.x0 + 1; py = r.y0 + 1; }
    if (getG(px, py) === T.FLOOR) intel.push({ x: px, y: py, roomId: r.id });
  }

  return { W, H, grid, rooms, corrs, vcor, btype, entries, breakers, intel, rng };
}

/* 在生成好的楼里布置占领者 */
function populateBuilding(b, seed) {
  const rng = makeRNG(seed ^ 0x9e3779b9);
  const free = (r) => {
    const pts = [];
    for (let y = r.y0 + 1; y <= r.y1 - 1; y++) for (let x = r.x0 + 1; x <= r.x1 - 1; x++) {
      if (b.grid[y * b.W + x] === 0) pts.push({ x, y });
    }
    return pts;
  };
  const randIn = (r) => { const p = free(r); return p.length ? pick(rng, p) : { x: r.x0, y: r.y0 }; };
  const shuffled = b.rooms.slice().sort(() => rng() - 0.5);
  const occupants = [], hostages = [];
  const count = { gun: 0, knife: 0, hostageGroup: 0, monster: 0 };

  // 选一间房做人质房
  const hostageRoom = shuffled[0];
  // 选一间房做持械窝点
  const gunRoom = shuffled[1] || shuffled[0];
  // 选一间做近战
  const knifeRoom = shuffled[2] || shuffled[1] || shuffled[0];
  // 怪物房（概率）
  const monsterChance = rng();
  const monsterRoom = monsterChance < 0.6 ? shuffled[3] || shuffled[0] : null;

  // 人质房：1 名挟持者 + 1 名人质
  {
    const p = randIn(hostageRoom);
    occupants.push({ type: 'pistol', x: p.x + 0.5, y: p.y + 0.5, room: hostageRoom.id, role: 'holder' });
    count.gun++; count.hostageGroup++;
    const hp = randIn(hostageRoom);
    hostages.push({ x: hp.x + 0.5, y: hp.y + 0.5, room: hostageRoom.id, alive: true, secured: false, danger: 0 });
  }
  // 持械窝点：3~4 名
  const gunN = ri(rng, 3, 4);
  for (let i = 0; i < gunN; i++) {
    const p = randIn(gunRoom);
    occupants.push({ type: rng() < 0.35 ? 'pistol' : 'gun', x: p.x + 0.5, y: p.y + 0.5, room: gunRoom.id, role: 'guard' });
    count.gun++;
  }
  // 近战：2~3 名
  const knN = ri(rng, 2, 3);
  for (let i = 0; i < knN; i++) {
    const p = randIn(knifeRoom);
    occupants.push({ type: 'knife', x: p.x + 0.5, y: p.y + 0.5, room: knifeRoom.id, role: 'rusher' });
    count.knife++;
  }
  // 怪物
  if (monsterRoom) {
    const p = randIn(monsterRoom);
    occupants.push({ type: rng() < 0.5 ? 'monster' : 'stalker', x: p.x + 0.5, y: p.y + 0.5, room: monsterRoom.id, role: 'anomaly' });
    count.monster++;
  }
  // 走廊巡逻 2~3 名（远离突入点）
  for (let i = 0; i < ri(rng, 2, 3); i++) {
    const c = pick(rng, b.corrs);
    const lo = Math.floor(b.W * 0.55), hi = b.W - 6;
    const x = ri(rng, lo, hi);
    occupants.push({ type: 'gun', x: x + 0.5, y: c.y + c.h / 2, room: 0, role: 'patrol' });
    count.gun++;
  }
  return { occupants, hostages, hostageRoom: hostageRoom.id, monsterRoom: monsterRoom ? monsterRoom.id : null, gunRoom: gunRoom.id, knifeRoom: knifeRoom.id, count };
}
