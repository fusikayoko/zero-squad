/* ============================================================
   ZERO SQUAD · 战术引擎
   随机建筑 / 占领者 / 贴图小队 AI 的底层执行
   ============================================================ */
'use strict';

const TILE = 26;
const T = { FLOOR: 0, WALL: 1, DOOR: 2, DOORO: 3, WIN: 4, COVER: 5, VOID: 6 };

const G = {
  mission: null, building: null, rooms: [], mapW: 0, mapH: 0, grid: null,
  ops: [], enemies: [], hostages: [], fx: [], tracers: [], log: [],
  time: 0, paused: true, over: false, result: null, started: false,
  uid: 1, releasePulse: 0, lamps: [],
  stats: { opShots: 0, opHits: 0, kills: 0, losses: 0, rooms: 0 },
  vis: null, explored: null, visTimer: 0,
  enemySeen: {}, intel: {}
};

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const nowStr = () => fmtTime(G.time);
const rnd = (a, b) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.8;
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
function fmtTime(t) {
  t = Math.max(0, t | 0);
  return 'T+' + String((t / 60) | 0).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
function pushLog(text, cls) {
  G.log.push({ t: fmtTime(G.time), text: text, cls: cls || '' });
  if (G.log.length > 90) G.log.shift();
}

/* ---------------- 地图 ---------------- */
function tileAt(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= G.mapW || ty >= G.mapH) return T.WALL;
  return G.grid[ty * G.mapW + tx];
}
function setTile(tx, ty, v) { if (tx >= 0 && ty >= 0 && tx < G.mapW && ty < G.mapH) G.grid[ty * G.mapW + tx] = v; }
function blocksSight(t) { return t === T.WALL || t === T.VOID || t === T.DOOR; }
function blocksMove(t) { return t === T.WALL || t === T.WIN || t === T.COVER || t === T.VOID || t === T.DOOR; }
function walkable(tx, ty) { const t = tileAt(tx, ty); return t === T.FLOOR || t === T.DOOR || t === T.DOORO; }

/* ---------------- 视线 ---------------- */
function losClear(x0, y0, x1, y1) {
  let dx = x1 - x0, dy = y1 - y0;
  const dd = Math.hypot(dx, dy);
  if (dd < 1e-6) return true;
  const nx = dx / dd, ny = dy / dd;
  let tx = Math.floor(x0), ty = Math.floor(y0);
  const stepX = nx > 0 ? 1 : nx < 0 ? -1 : 0;
  const stepY = ny > 0 ? 1 : ny < 0 ? -1 : 0;
  const tdx = stepX !== 0 ? Math.abs(1 / nx) : Infinity;
  const tdy = stepY !== 0 ? Math.abs(1 / ny) : Infinity;
  let tmx = stepX > 0 ? (tx + 1 - x0) / nx : stepX < 0 ? (tx - x0) / nx : Infinity;
  let tmy = stepY > 0 ? (ty + 1 - y0) / ny : stepY < 0 ? (ty - y0) / ny : Infinity;
  let t = 0, guard = 0;
  while (t < dd && guard++ < 500) {
    if (tmx < tmy) { t = tmx; tx += stepX; tmx += tdx; }
    else { t = tmy; ty += stepY; tmy += tdy; }
    if (t >= dd) break;
    if (blocksSight(tileAt(tx, ty))) return false;
  }
  return true;
}
function castWall(x, y, ang, maxD) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let tx = Math.floor(x), ty = Math.floor(y);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const tdx = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tdy = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  let tmx = stepX > 0 ? (tx + 1 - x) / dx : stepX < 0 ? (tx - x) / dx : Infinity;
  let tmy = stepY > 0 ? (ty + 1 - y) / dy : stepY < 0 ? (ty - y) / dy : Infinity;
  let t = 0, guard = 0;
  while (t < maxD && guard++ < 600) {
    if (tmx < tmy) { t = tmx; tx += stepX; tmx += tdx; } else { t = tmy; ty += stepY; tmy += tdy; }
    if (t >= maxD) return maxD;
    if (blocksSight(tileAt(tx, ty))) return Math.max(0, t - 0.02);
  }
  return maxD;
}

/* ---------------- A* ---------------- */
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
function pathCost(t) { return t === T.DOOR ? 2.2 : 1; }
function findPath(sx, sy, gx, gy) {
  let x0 = Math.floor(sx), y0 = Math.floor(sy), x1 = Math.floor(gx), y1 = Math.floor(gy);
  if (!walkable(x1, y1)) {
    let best = null, bd = 1e9;
    for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
      if (!walkable(x1 + ox, y1 + oy)) continue;
      const d = ox * ox + oy * oy; if (d < bd) { bd = d; best = [x1 + ox, y1 + oy]; }
    }
    if (!best) return null; x1 = best[0]; y1 = best[1];
  }
  if (x0 === x1 && y0 === y1) return [{ x: x1, y: y1 }];
  const W = G.mapW, H = G.mapH;
  const key = (x, y) => y * W + x;
  const open = [{ x: x0, y: y0, g: 0, f: 0, p: null }];
  const gScore = new Map([[key(x0, y0), 0]]);
  const closed = new Set();
  let guard = 0;
  while (open.length && guard++ < 12000) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    const ck = key(cur.x, cur.y);
    if (closed.has(ck)) continue;
    closed.add(ck);
    if (cur.x === x1 && cur.y === y1) {
      const path = []; let n = cur;
      while (n) { path.push({ x: n.x, y: n.y }); n = n.p; }
      path.reverse(); path.shift();
      return path;
    }
    for (const [dx, dy, c] of DIRS) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!walkable(nx, ny)) continue;
      if (dx && dy && (!walkable(cur.x + dx, cur.y) || !walkable(cur.x, cur.y + dy))) continue;
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      const ng = cur.g + c * pathCost(tileAt(nx, ny));
      if (gScore.has(nk) && gScore.get(nk) <= ng) continue;
      gScore.set(nk, ng);
      const h = Math.max(Math.abs(nx - x1), Math.abs(ny - y1)) + 0.4142 * Math.min(Math.abs(nx - x1), Math.abs(ny - y1));
      open.push({ x: nx, y: ny, g: ng, f: ng + h, p: cur });
    }
  }
  return null;
}

/* ---------------- 建筑情况 ---------------- */
function roomAt(x, y) {
  for (const r of G.rooms) if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return r;
  return null;
}

/* ---------------- 实体 ---------------- */
function makeOp(def, tx, ty) {
  const w = WEAPONS[def.weapon];
  return {
    kind: 'op', id: 'op' + G.uid++, def, name: def.name, code: def.code, role: def.role,
    x: tx, y: ty, r: 0.30, facing: 0,
    hp: def.hp, maxHp: def.hp, armor: def.armor, speed: def.speed,
    weapon: w, ammo: w.mag, mag: w.mag, reloadT: 0, fireCd: 0, recoil: 0,
    alive: true, downed: false, bleed: 0, reviveT: 0,
    tasks: [], task: null, path: null, pathI: 0,
    state: 'HOLD', stateT: 0, aimT: 0, aimTarget: null,
    reactT: 0, lightOn: false, gadget: def.gadget,
    shield: !!def.shield, strongLight: !!def.strong,
    moving: false, hitFlash: 0, muzzle: 0, reloading: false, callT: 0, rescuing: false
  };
}
function makeEnemy(type, tx, ty, room, patrol) {
  const p = THREATS[type] || THREATS.gun;
  const w = p.weapon ? WEAPONS[p.weapon] : null;
  // 部分持械目标穿软质防弹衣：需要 2-3 发
  const armored = type === 'gun' && Math.random() < 0.3;
  return {
    kind: 'enemy', id: 'en' + G.uid++, type, name: p.name,
    x: tx, y: ty, r: p.boss ? 0.42 : 0.3,
    facing: -Math.PI / 2,
    hp: armored ? Math.round(p.hp * 1.3) : p.hp, maxHp: armored ? Math.round(p.hp * 1.3) : p.hp,
    armor: armored ? 0.32 : p.armor, speed: p.speed,
    weapon: w, ammo: w ? w.mag : 0, mag: w ? w.mag : 0, reloadT: 0,
    fireCd: rnd(0, 0.4), recoil: 0,
    vision: p.vision, fov: p.fov, melee: !!p.melee, boss: !!p.boss, stalker: !!p.stalker,
    room: room || 0, alive: true, state: 'IDLE', stateT: rnd(0, 2),
    alert: 0, target: null, path: null, pathI: 0,
    investigate: null, lastSeen: null, aimT: 0, reactT: rnd(0.2, 0.5), burstLeft: 0,
    hitFlash: 0, muzzle: 0, blind: 0, exposed: false, expT: 0, exposure: 0,
    disguised: false,
    strafe: 1, meleeCd: 0, moving: false, patrol: patrol || [], patrolI: 0,
    deadRot: Math.random() * 6.28
  };
}

/* ---------------- 任务生成 / 载入 ---------------- */
function newMission(seed) {
  seed = (seed >>> 0) || ((Math.random() * 1e9) | 0);
  const b = generateBuilding(seed);
  const pop = populateBuilding(b, seed);
  const bt = b.btype;
  const rng = makeRNG(seed ^ 0x51ed);
  const c = pop.count;
  const rules = [RULE_TEMPLATES[0], RULE_TEMPLATES[4]];
  if (c.knife) rules.push(RULE_TEMPLATES[1]);
  if (c.hostageGroup) rules.push(RULE_TEMPLATES[2]);
  if (c.monster) rules.push(RULE_TEMPLATES[3]);
  const brief = [
    pick(rng, BRIEF_TEMPLATES),
    `现场为「${bt.name}」，共 ${b.rooms.length} 个房间，主走廊纵深 ${b.W} 米级尺度。`,
    `情报估计：持械 ${c.gun} 名，持刀 ${c.knife} 名，人质 ${c.hostageGroup} 名` + (c.monster ? `，另检测到异常信号 1 个。` : '。'),
    `二队从${b.entries[0].name}突入，逐屋清理，优先保证人质安全。`
  ];
  // 异常实体：随机三条能力，规则与破法一一对应
  let anomalyRules = null;
  let missionRules = rules.slice();
  if (c.monster) {
    const pool = (typeof ANOMALY_POOL !== 'undefined' && ANOMALY_POOL && ANOMALY_POOL.length ? ANOMALY_POOL : ANOMALY_RULES).slice();
    const chosen = [];
    while (chosen.length < 3 && pool.length) chosen.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    anomalyRules = chosen;
    missionRules = chosen.map(r => [r.name, r.desc]).concat([RULE_TEMPLATES[4]]);
    brief.push('小心：这件的异常性质与上一件不同，目标档案里写了三条规则，按规则拆。');
  }
  return {
    seed, code: '处置报告 #' + String(100 + (seed % 900)).padStart(3, '0'),
    name: bt.name, site: pick(rng, bt.site), building: b, population: pop,
    brief, rules: missionRules, threats: c, rooms: b.rooms, entries: b.entries,
    anomalyRules,
    timeStr: 'T+00:00  凌晨 0' + (1 + (seed % 3)) + ':' + String(10 + seed % 49).padStart(2, '0')
  };
}

function loadMission(mission) {
  G.mission = mission;
  G.building = mission.building;
  const b = mission.building;
  G.rooms = b.rooms.map(r => ({ ...r, cleared: false, revealed: false }));
  G.mapW = b.W; G.mapH = b.H;
  G.grid = Uint8Array.from(b.grid);
  G.ops = []; G.enemies = []; G.hostages = []; G.fx = []; G.tracers = []; G.log = [];
  G.time = 0; G.paused = true; G.over = false; G.result = null; G.started = false;
  G.uid = 1; G.releasePulse = 0;
  G.stats = {
    opShots: 0, opHits: 0, kills: 0, losses: 0, rooms: 0,
    anomalyRoomId: mission.population.monsterRoom || null, anomalyMinDist: 99,
    anomalyKill: null, anomalyExposed: false, maxSimulReload: 0, maxDowned: 0,
    mirroredRooms: 0, enteredRooms: 0, maxHostageDanger: 0
  };
  G.seals = {};
  G.counters = (typeof buildCounters === 'function') ? buildCounters(mission) : [];
  G.breakers = (b.breakers || []).map(x => ({ ...x }));
  G.intel = (b.intel || []).map(i => ({ x: i.x + 0.5, y: i.y + 0.5, room: i.roomId, taken: false, prog: 0 }));
  G.finishWounded = false;
  const boss = G.enemies.find(e => e.boss);
  if (boss) {
    boss.rules = ((mission.anomalyRules || []).map(r => r.id));
    boss.disguised = boss.rules.includes('mimic');
  }
  G.enemySeen = {}; G.intel = [];
  G.vis = new Uint8Array(G.mapW * G.mapH);
  G.explored = new Uint8Array(G.mapW * G.mapH);
  G.lamps = [];
  for (let ty = 2; ty < G.mapH - 2; ty += 4) for (let tx = 2; tx < G.mapW - 2; tx += 5) {
    if (tileAt(tx, ty) !== T.FLOOR) continue;
    G.lamps.push({ x: tx + 0.5, y: ty + 0.5, r: 6.2, phase: Math.random() * 6.28, power: 0.5 + Math.random() * 0.5 });
  }

  // 占领者
  for (const o of mission.population.occupants) {
    let patrol = [];
    if (o.role === 'patrol') {
      const dir = Math.random() < 0.5 ? 1 : -1;
      patrol = [{ x: o.x - dir * 6, y: o.y }, { x: o.x + dir * 6, y: o.y }];
    }
    const e = makeEnemy(o.type, o.x, o.y, o.room, patrol);
    G.enemies.push(e);
  }
  // 人质
  for (const h of mission.population.hostages) {
    G.hostages.push({ x: h.x, y: h.y, r: 0.3, room: h.room, alive: true, secured: false, danger: 0 });
  }
  // 干员（入口）
  const entry = b.entries[0];
  OPERATORS.forEach((def, i) => {
    const op = makeOp(def, entry.x + (i * 0.7) * (entry.x < G.mapW / 2 ? 1 : -1), entry.y);
    G.ops.push(op);
  });
  computeVisibility(true);
  pushLog('二队抵达现场。', 'sys');
}

/* ---------------- 可见性 ---------------- */
function computeVisibility(force) {
  if (!force) { G.visTimer -= 1 / 60; if (G.visTimer > 0) return; }
  G.visTimer = 0.12;
  G.vis.fill(0);
  for (const o of G.ops) {
    if (!o.alive || o.downed) continue;
    for (let k = 0; k < 96; k++) {
      const ang = (k / 96) * Math.PI * 2;
      const d = castWall(o.x, o.y, ang, 16);
      const steps = Math.max(1, Math.ceil(d * 2));
      for (let s = 1; s <= steps; s++) {
        const px = o.x + Math.cos(ang) * (d * s / steps);
        const py = o.y + Math.sin(ang) * (d * s / steps);
        const tx = Math.floor(px), ty = Math.floor(py);
        if (tx < 0 || ty < 0 || tx >= G.mapW || ty >= G.mapH) break;
        const i = ty * G.mapW + tx;
        G.vis[i] = 1; G.explored[i] = 1;
        if (blocksSight(G.grid[i])) break;
      }
    }
  }
}
function tileVisible(tx, ty) { return tx >= 0 && ty >= 0 && tx < G.mapW && ty < G.mapH && G.vis[ty * G.mapW + tx] === 1; }
function tileExplored(tx, ty) { return tx >= 0 && ty >= 0 && tx < G.mapW && ty < G.mapH && G.explored[ty * G.mapW + tx] === 1; }

/* ---------------- 移动 / 碰撞 ---------------- */
function hitsSolid(x, y, r) {
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (blocksMove(tileAt(tx, ty))) {
      const nx = clamp(x, tx, tx + 1), ny = clamp(y, ty, ty + 1);
      if ((x - nx) * (x - nx) + (y - ny) * (y - ny) < r * r) return true;
    }
  }
  return false;
}
function moveAgent(a, mvx, mvy, dt) {
  if (Math.abs(mvx) < 1e-6 && Math.abs(mvy) < 1e-6) {
    a.vx = (a.vx || 0) * Math.max(0, 1 - dt * 14);
    a.vy = (a.vy || 0) * Math.max(0, 1 - dt * 14);
    return;
  }
  const len = Math.hypot(mvx, mvy);
  // 速度平滑：起步/转向有加速，不会一脚油门一脚刹车
  const tx = mvx / len * a.speed, ty = mvy / len * a.speed;
  const k = Math.min(1, dt * 13);
  a.vx = (a.vx || 0) + (tx - (a.vx || 0)) * k;
  a.vy = (a.vy || 0) + (ty - (a.vy || 0)) * k;
  const dx = a.vx * dt, dy = a.vy * dt;
  if (!hitsSolid(a.x + dx, a.y, a.r)) a.x += dx; else if (!hitsSolid(a.x + dx * 0.4, a.y, a.r)) a.x += dx * 0.4; else a.vx *= 0.3;
  if (!hitsSolid(a.x, a.y + dy, a.r)) a.y += dy; else if (!hitsSolid(a.x, a.y + dy * 0.4, a.r)) a.y += dy * 0.4; else a.vy *= 0.3;
  a.moving = true;
}

/** 走向世界坐标并自动开门；返回是否已到达 */
function opStepTo(op, tx, ty, dt) {
  if (!op.path) {
    const p = findPath(op.x, op.y, tx, ty);
    if (!p) return true;
    op.path = p; op.pathI = 0;
  }
  const wp = op.path[op.pathI];
  if (!wp) return true;
  const cx = wp.x + 0.5, cy = wp.y + 0.5;
  if (Math.hypot(cx - op.x, cy - op.y) < 0.24) { op.pathI++; return false; }
  if (tileAt(wp.x, wp.y) === T.DOOR) {
    if (Math.hypot(cx - op.x, cy - op.y) < 1.45) {
      op.facing = Math.atan2(cy - op.y, cx - op.x);
      op.moving = false;
      op.doorT = (op.doorT || 0) + dt;
      if (op.doorT > 0.62) {
        const key = wp.x + ',' + wp.y;
        if (G.seals && G.seals[key]) { delete G.seals[key]; pushLog(`${op.name}：把封条拆了。`, 'talk'); }
        doorOpen(wp.x, wp.y, false, op); op.doorT = 0; op.path = null;
      }
      return false;
    }
  }
  op.doorT = 0;
  op.facing = Math.atan2(cy - op.y, cx - op.x);
  moveAgent(op, cx - op.x, cy - op.y, dt);
  return false;
}

/* ---------------- 门 ---------------- */
function doorOpen(tx, ty, loud, who) {
  if (tileAt(tx, ty) !== T.DOOR) return;
  if (G.seals && G.seals[tx + ',' + ty]) return; // 已封死
  setTile(tx, ty, T.DOORO);
  G.fx.push({ type: 'door', x: tx + 0.5, y: ty + 0.5, t: 0, life: 0.6 });
  G.fx.push({ type: 'ring', x: tx + 0.5, y: ty + 0.5, t: 0, life: 0.4, r: loud ? 2.4 : 1.2, color: loud ? '#ff9b3d' : '#7fd8ff' });
  noise(tx + 0.5, ty + 0.5, loud ? 15 : 7);
}

/* ---------------- 噪音 ---------------- */
function noise(x, y, radius) {
  for (const e of G.enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < radius) {
      const w = 1 - d / radius;
      e.alert = Math.max(e.alert, w * 0.9 + 0.1);
      if (!e.investigate || Math.random() < 0.4) e.investigate = { x, y };
      if (e.state === 'IDLE' && w > 0.3) { e.state = 'INVESTIGATE'; e.stateT = 0; e.path = null; }
    }
  }
}

/* ---------------- 视野判定 ---------------- */
function revealMimic(e) {
  if (!e.disguised) return;
  e.disguised = false; e.state = 'COMBAT'; e.stateT = 0; e.alert = 1;
  pushLog('伪装者现形——那不是人质！', 'bad');
  G.fx.push({ type: 'ring', x: e.x, y: e.y, t: 0, life: 0.9, r: 2.6, color: '#a06bff' });
  G.fx.push({ type: 'text', x: e.x, y: e.y - 0.5, t: 0, life: 1, text: '现形', color: '#a06bff' });
}
function enemyCanSee(e, o) {
  if (e.blind > 0) return false;
  if (e.rules && e.rules.includes('sonar')) {
    const d0 = Math.hypot(o.x - e.x, o.y - e.y);
    return d0 < 26;
  }
  const d = Math.hypot(o.x - e.x, o.y - e.y);
  let range = e.vision;
  if (o.downed) range *= 0.5;
  if (e.stalker) {
    // 潜行者靠感知，穿墙也能闻到 4 米内
    if (d > range) return false;
    return d < 4 || losClear(e.x, e.y, o.x, o.y);
  }
  if (d > range) return false;
  if (!losClear(e.x, e.y, o.x, o.y)) return false;
  if (e.fov >= 360) return true;
  if (d < 2.6) return true;
  const ang = Math.atan2(o.y - e.y, o.x - e.x);
  return Math.abs(angDiff(ang, e.facing)) < (e.fov * Math.PI / 180) / 2;
}
function opCanSee(o, e) {
  if (!e.alive) return false;
  if (e.disguised) return false; // 伪装状态下不会被当成目标
  const d = Math.hypot(e.x - o.x, e.y - o.y);
  const rng = o.weapon ? Math.min(o.weapon.range, 15) : 12;
  if (d > rng) return false;
  if (e.stalker && d > 4 && !e.lit) return false; // 暗处看不见潜行者
  return losClear(o.x, o.y, e.x, e.y);
}
function friendlyInLine(a, tgt) {
  for (const f of G.ops) {
    if (f === a || !f.alive || f.downed) continue;
    if (segDist(f.x, f.y, a.x, a.y, tgt.x, tgt.y) < 0.48) return true;
  }
  return false;
}
function segDist(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1, vy = y2 - y1, wx = px - x1, wy = py - y1;
  const L2 = vx * vx + vy * vy;
  let t = L2 > 0 ? (wx * vx + wy * vy) / L2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + vx * t), py - (y1 + vy * t));
}
/** 目标是否躲在掩体后（弹道末端两格内有掩体格） */
function coverBetween(from, ent) {
  const dx = ent.x - from.x, dy = ent.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.8) return false;
  const steps = Math.ceil(d * 2);
  for (let i = Math.max(1, steps - 4); i <= steps; i++) {
    const t = i / steps;
    const tx = Math.floor(from.x + dx * t), ty = Math.floor(from.y + dy * t);
    if (tileAt(tx, ty) === T.COVER) return true;
  }
  return false;
}

/* ---------------- 交火 ---------------- */
function fire(a, tgt) {
  const w = a.weapon;
  if (!w || a.ammo <= 0) { startReload(a); return; }
  a.ammo--; a.fireCd = 60 / w.rpm; a.muzzle = 0.07;
  if (a.kind === 'op') G.stats.opShots++;
  const baseAng = Math.atan2(tgt.y - a.y, tgt.x - a.x);
  let spread = w.spread;
  if (a.moving) spread *= 1.8;
  spread *= clamp(1.55 - a.aimT * 0.5, 0.55, 1.6);
  spread += (w.auto ? a.recoil * 0.018 : 0);
  a.recoil = Math.min(0.9, a.recoil + (w.auto ? 0.10 : 0.3));
  const pellets = w.pellets || 1;
  for (let p = 0; p < pellets; p++) {
    const ang = baseAng + gauss() * spread;
    const wallD = castWall(a.x, a.y, ang, w.range);
    G.tracers.push({
      x1: a.x + Math.cos(ang) * 0.25, y1: a.y + Math.sin(ang) * 0.25,
      x2: a.x + Math.cos(ang) * wallD, y2: a.y + Math.sin(ang) * wallD,
      t: 0, life: 0.09, hostile: a.kind === 'enemy'
    });
    const candidates = (a.kind === 'op') ? G.enemies : G.ops;
    let hit = null, hd = 1e9;
    for (const c of candidates) {
      if (c === a || !c.alive) continue;
      const d = Math.hypot(c.x - a.x, c.y - a.y);
      if (d > wallD + 0.3 || d > w.range) continue;
      const ca = Math.atan2(c.y - a.y, c.x - a.x);
      const tol = Math.atan2(0.33, Math.max(0.6, d));
      if (Math.abs(angDiff(ca, ang)) > tol) continue;
      if (!losClear(a.x, a.y, c.x, c.y)) continue;
      if (d < hd) { hd = d; hit = c; }
    }
    if (hit) {
      if (a.kind === 'op') G.stats.opHits++;
      damage(hit, w.dmg, a);
      G.fx.push({ type: 'spark', x: hit.x + gauss() * 0.1, y: hit.y + gauss() * 0.1, t: 0, life: 0.18, color: hit.kind === 'op' ? '#ff5470' : '#ffcf6b' });
    } else {
      G.fx.push({ type: 'spark', x: a.x + Math.cos(ang) * wallD, y: a.y + Math.sin(ang) * wallD, t: 0, life: 0.12, color: '#b9c6d4', small: true });
    }
  }
  noise(a.x, a.y, w.noise);
  if (a.kind === 'op' && Math.random() < 0.4 && typeof addCasings === 'function') addCasings(a.x, a.y, baseAng);
  if (a.ammo <= 0) startReload(a);
}
function startReload(a) {
  if (a.reloading) return;
  a.reloading = true; a.reloadT = a.weapon.reload;
  if (a.kind === 'op') pushLog(`${a.name}：换弹。`, 'talk');
}
function damage(ent, dmg, from) {
  if (ent.kind === 'enemy' && ent.disguised) revealMimic(ent);
  if (ent.kind === 'enemy' && ent.wounded && !G.finishWounded) return; // 倒地目标不再吃流弹，只等拘捕或补枪
  const undying = ent.kind === 'enemy' && ent.boss && ent.rules && ent.rules.includes('undying');
  if (undying && !ent.exposed) {
    G.fx.push({ type: 'text', x: ent.x, y: ent.y - 0.4, t: 0, life: 0.6, text: '无效', color: '#7fd8ff' });
    return;
  }
  if (ent.kind === 'op' && ent.shield) {
    const srcAng = Math.atan2(from.y - ent.y, from.x - ent.x);
    if (Math.abs(angDiff(srcAng, ent.facing)) < 1.1) dmg *= 0.18;
  }
  // 掩体：弹道最后两格有掩体则减伤
  if (typeof coverBetween === 'function' && coverBetween(from, ent)) dmg *= 0.55;
  dmg *= (1 - (ent.armor || 0));
  ent.hp -= dmg; ent.hitFlash = 0.18;
  G.fx.push({ type: 'dmg', x: ent.x + gauss() * 0.15, y: ent.y - 0.3, t: 0, life: 0.9, text: '-' + Math.round(dmg), color: ent.kind === 'op' ? '#ff5470' : '#ffd166' });
  if (ent.kind === 'op') {
    if (ent.hp <= 0 && !ent.downed) {
      if (ent.revivedOnce) {
        ent.hp = 0; ent.alive = false; G.stats.losses++;
        pushLog(`${ent.name} 再次倒地，失去生命体征。`, 'bad');
        if (typeof addBloodDecal === 'function') addBloodDecal(ent.x, ent.y);
        return;
      }
      ent.hp = 0; ent.downed = true; ent.bleed = 55; ent.state = 'DOWNED'; ent.aimTarget = null;
      pushLog(`${ent.name} 中弹倒地！`, 'bad');
      G.stats.maxDowned = Math.max(G.stats.maxDowned, G.ops.filter(o => o.downed).length);
      if (typeof addBloodDecal === 'function') addBloodDecal(ent.x, ent.y);
      noise(ent.x, ent.y, 6);
    }
  } else if (ent.hp <= 0 && ent.alive && !ent.wounded && !ent.boss && !G.finishWounded && Math.random() < 0.55) {
    // 致残：人类目标倒地爬行，等待拘捕或补枪
    ent.wounded = true; ent.hp = 1; ent.state = 'WOUNDED';
    ent.weapon = null; ent.melee = false; ent.alert = 0; ent.detained = false;
    G.stats.wounded = (G.stats.wounded || 0) + 1;
    pushLog(`${ent.name} 被压制倒地，等待控制。`, 'good');
    G.fx.push({ type: 'text', x: ent.x, y: ent.y - 0.4, t: 0, life: 1, text: '倒地', color: '#ffb347' });
  } else if (ent.hp <= 0 && ent.alive) {
    ent.alive = false; ent.hp = 0;
    G.stats.kills++;
    if (ent.boss) G.stats.anomalyKill = { exposed: ent.stalker ? !!ent.lit : !!ent.exposed, weapon: (from && from.weapon && from.weapon.short) || '' };
    if (typeof addBloodDecal === 'function') addBloodDecal(ent.x, ent.y);
    G.fx.push({ type: 'ring', x: ent.x, y: ent.y, t: 0, life: 0.6, r: 1.3, color: '#ff3b5c' });
    pushLog(ent.boss ? `${ent.name} 已被压制。` : '目标清除。', 'good');
  }
}

/* ---------------- 干员 AI（任务执行层） ---------------- */
function updateOp(op, dt) {
  if (!op.alive) return;
  op.hitFlash = Math.max(0, op.hitFlash - dt);
  op.moving = false;
  op.muzzle = Math.max(0, op.muzzle - dt);
  if (op.downed) {
    op.bleed -= dt;
    if (op.bleed <= 0) { op.alive = false; G.stats.losses++; pushLog(`${op.name} 失血过多。`, 'bad'); checkLoss(); }
    return;
  }
  if (op.stunT > 0) { op.stunT -= dt; op.moving = false; return; }
  if (op.fireCd > 0) op.fireCd -= dt;
  if (op.reloading) {
    op.reloadT -= dt;
    if (op.reloadT <= 0) { op.reloading = false; op.ammo = op.mag; op.recoil = 0; }
  }
  op.recoil = Math.max(0, op.recoil - dt * 1.6);
  op.callT = Math.max(0, op.callT - dt);

  // 找目标
  let seen = null, sd = 1e9;
  for (const e of G.enemies) {
    if (!e.alive) continue;
    if ((e.wounded || e.detained) && !G.finishWounded) continue;
    if (opCanSee(op, e)) {
      const d = Math.hypot(e.x - op.x, e.y - op.y);
      const threat = (e.target === op) ? 1 : 0;
      const score = d - threat * 4;
      if (score < sd) { sd = score; seen = e; }
    }
  }
  if (seen) {
    G.enemySeen[seen.id] = { x: seen.x, y: seen.y, t: G.time };
    if (!op.aimTarget || op.aimTarget.id !== seen.id) op.reactT = rnd(0.14, 0.32);
    op.aimTarget = seen;
  } else if (op.aimTarget && (!op.aimTarget.alive || (!G.finishWounded && (op.aimTarget.wounded || op.aimTarget.detained)) || !opCanSee(op, op.aimTarget))) {
    op.aimTarget = null;
  }

  // 交火
  if (op.aimTarget) {
    const t = op.aimTarget;
    const wantAng = Math.atan2(t.y - op.y, t.x - op.x);
    op.facing = wantAng;
    op.aimT += dt;
    op.moving = false;
    const blocked = friendlyInLine(op, t);
    const dist2t = Math.hypot(t.x - op.x, t.y - op.y);
    op.reactT = Math.max(0, op.reactT - dt);
    if (!blocked && dist2t < op.weapon.range && !op.reloading && op.reactT <= 0) {
      if (op.fireCd <= 0) fire(op, t);
    }
    op.aimT = Math.min(3, op.aimT);
    return;
  }
  op.aimT = Math.max(0, op.aimT - dt * 2);

  if (!op.task && op.tasks.length) nextTask(op);
  if (!op.task) {
    op.state = 'HOLD';
    op.scanT = (op.scanT || 0) + dt;
    op.facing += Math.sin(op.scanT * 0.7) * dt * 0.8;
    return;
  }
  const task = op.task;
  op.state = 'TASK';

  if (task.type === 'move') {
    if (!op.path) {
      const p = findPath(op.x, op.y, task.x, task.y);
      if (!p) { nextTask(op); return; }
      op.path = p; op.pathI = 0;
    }
    const node = op.path[op.pathI];
    if (node && tileAt(node.x, node.y) === T.DOOR) {
      const dd = Math.hypot(node.x + 0.5 - op.x, node.y + 0.5 - op.y);
      if (dd < 1.45) {
        op.facing = Math.atan2(node.y + 0.5 - op.y, node.x + 0.5 - op.x);
        op.moving = false;
        op.doorT = (op.doorT || 0) + dt;
        if (op.doorT > 0.62) {
          const key = node.x + ',' + node.y;
          if (G.seals && G.seals[key]) { delete G.seals[key]; pushLog(`${op.name}：把封条拆了，开门。`, 'talk'); }
          doorOpen(node.x, node.y, false, op);
          op.doorT = 0; op.path = null;
        }
        return;
      }
    }
    op.doorT = 0;
    const wp = op.path[op.pathI];
    if (!wp) { finishMove(op, task); return; }
    const tx = wp.x + 0.5, ty = wp.y + 0.5;
    if (Math.hypot(tx - op.x, ty - op.y) < 0.24) {
      op.pathI++;
      if (op.pathI >= op.path.length) finishMove(op, task);
      return;
    }
    const ang = Math.atan2(ty - op.y, tx - op.x);
    if (!op.aimTarget) op.facing = ang;
    // 踢开挡路的敌人，别在门口堆着
    for (const e of G.enemies) {
      if (!e.alive || e.wounded || e.detained || e.disguised) continue;
      if (Math.hypot(e.x - op.x, e.y - op.y) < 0.55) {
        const ea = Math.atan2(e.y - op.y, e.x - op.x);
        const nx = e.x + Math.cos(ea) * 0.85, ny = e.y + Math.sin(ea) * 0.85;
        if (!hitsSolid(nx, ny, e.r)) { e.x = nx; e.y = ny; }
        e.stun = 0.7; e.target = null;
        G.fx.push({ type: 'text', x: e.x, y: e.y - 0.4, t: 0, life: 0.6, text: '踢开', color: '#ffb347' });
        pushLog(`${op.name}：让开！`, 'talk');
        break;
      }
    }
    // 拐角/到点减速：转向时降速，避免贴墙甩尾和来回摆
    let slow = 1;
    const nxt = op.path[op.pathI + 1];
    if (nxt) {
      const a2 = Math.atan2(ty - op.y, tx - op.x);
      const b2 = Math.atan2((nxt.y + 0.5) - ty, (nxt.x + 0.5) - tx);
      if (Math.abs(angDiff(a2, b2)) > 0.6) slow = 0.55;
    }
    if (Math.hypot(tx - op.x, ty - op.y) < 0.8) slow = Math.min(slow, 0.6);
    const spBase = op.speed;
    op.speed = spBase * slow;
    moveAgent(op, tx - op.x, ty - op.y, dt);
    op.speed = spBase;
    return;
  }
  if (task.type === 'hold') {
    op.moving = false;
    if (task.face !== undefined) op.facing = task.face;
    nextTask(op);
    return;
  }
  if (task.type === 'heal') {
    const t = G.ops.find(o => o.id === task.id);
    if (!t || !t.alive || t.downed) { nextTask(op); return; }
    if (Math.hypot(t.x - op.x, t.y - op.y) > 1.05) { opStepTo(op, t.x, t.y, dt); return; }
    op.moving = false;
    op.healT = (op.healT || 0) + dt;
    if (op.healT > 1.6) {
      t.hp = Math.max(t.hp, t.maxHp * 0.5);
      pushLog(`${op.name}：包扎好了，${t.name}回一半血。`, 'good');
      op.healT = 0; nextTask(op);
    }
    return;
  }
  if (task.type === 'detain') {
    const t = G.enemies.find(e => e.id === task.id);
    if (!t || !t.alive || !t.wounded || t.detained) { nextTask(op); return; }
    if (Math.hypot(t.x - op.x, t.y - op.y) > 1.15) { opStepTo(op, t.x, t.y, dt); return; }
    op.moving = false;
    if (!op.detainLogged) { op.detainLogged = true; pushLog(`${op.name}：控制倒地目标。`, 'talk'); }
    op.detainT = (op.detainT || 0) + dt;
    if (op.detainT > 0.9) {
      t.detained = true; t.state = 'DETAINED';
      G.stats.detained = (G.stats.detained || 0) + 1;
      pushLog(`${op.name}：已控制 1 名倒地目标。`, 'good');
      op.detainT = 0; op.detainLogged = false; nextTask(op);
    }
    return;
  }
  if (task.type === 'seal') {
    if (Math.hypot(task.x - op.x, task.y - op.y) > 0.55) { opStepTo(op, task.x, task.y, dt); return; }
    op.moving = false;
    op.sealT = (op.sealT || 0) + dt;
    if (op.sealT > 1.0) {
      G.seals[task.tx + ',' + task.ty] = true;
      setTile(task.tx, task.ty, T.DOOR);
      G.fx.push({ type: 'ring', x: task.tx + 0.5, y: task.ty + 0.5, t: 0, life: 0.6, r: 1.6, color: '#f2a01d' });
      G.fx.push({ type: 'text', x: task.tx + 0.5, y: task.ty + 0.5, t: 0, life: 0.8, text: '封门', color: '#f2a01d' });
      pushLog(`${op.name}：封条已贴，这扇门封死了。`, 'good');
      op.sealT = 0; nextTask(op);
    }
    return;
  }
  if (task.type === 'breaker') {
    if (Math.hypot(task.x - op.x, task.y - op.y) > 0.55) { opStepTo(op, task.x, task.y, dt); return; }
    op.moving = false;
    op.breakT = (op.breakT || 0) + dt;
    if (op.breakT > 1.1) {
      const br = G.breakers.find(x => x.id === task.id);
      if (br) br.on = false;
      G.fx.push({ type: 'ring', x: task.x, y: task.y, t: 0, life: 0.7, r: 2, color: '#7fd8ff' });
      G.fx.push({ type: 'text', x: task.x, y: task.y - 0.4, t: 0, life: 0.9, text: '断电', color: '#7fd8ff' });
      pushLog(`${op.name}：配电箱拉下，这片灯全灭了。`, 'good');
      op.breakT = 0; nextTask(op);
    }
    return;
  }
  if (task.type === 'breach') {
    op.moving = false;
    op.facing = Math.atan2(task.y + 0.5 - op.y, task.x + 0.5 - op.x);
    op.breachT = (op.breachT || 0) + dt;
    if (op.breachT > 0.55) { doorOpen(task.x, task.y, true, op); op.breachT = 0; nextTask(op); }
    return;
  }
  if (task.type === 'revive') {
    const t = G.ops.find(o => o.id === task.id);
    if (!t || !t.downed) { op.rescuing = false; nextTask(op); return; }
    const d = Math.hypot(t.x - op.x, t.y - op.y);
    if (d > 0.85) {
      if (!op.path) { const p = findPath(op.x, op.y, t.x, t.y); if (!p) { nextTask(op); return; } op.path = p; op.pathI = 0; }
      const wp = op.path[op.pathI];
      if (!wp) { nextTask(op); return; }
      const tx = wp.x + 0.5, ty = wp.y + 0.5;
      if (Math.hypot(tx - op.x, ty - op.y) < 0.24) { op.pathI++; return; }
      op.facing = Math.atan2(ty - op.y, tx - op.x);
      moveAgent(op, tx - op.x, ty - op.y, dt);
      return;
    }
    op.moving = false; op.reviveT += dt;
    if (op.reviveT > 2.6) {
      t.downed = false; t.hp = Math.max(50, t.maxHp * 0.5); t.bleed = 0; t.tasks = []; t.task = null; t.state = 'HOLD';
      t.revivedOnce = true;
      pushLog(`${op.name}：${t.name}拉回来了。`, 'good');
      op.reviveT = 0; op.rescuing = false; nextTask(op);
    }
    return;
  }
  nextTask(op);
}
function finishMove(op, task) {
  op.path = null; op.pathI = 0; op.moving = false;
  nextTask(op);
}
function pushTask(op, task) {
  if (!op || !op.alive || op.downed) return;
  op.tasks.push(task);
  if (!op.task) nextTask(op);
}
function nextTask(op) {
  op.task = op.tasks.length ? op.tasks.shift() : null;
  op.path = null; op.pathI = 0;
  if (!op.task) op.state = 'HOLD';
}

/* ---------------- 敌人 AI ---------------- */
function updateEnemy(e, dt) {
  if (!e.alive) return;
  if (e.wounded || e.detained) { e.moving = false; e.muzzle = 0; return; }
  if (e.stun > 0) { e.stun -= dt; e.moving = false; return; }
  if (e.disguised) {
    // 伪装成人质：有人靠近才现形
    const near = G.ops.some(o => o.alive && !o.downed && Math.hypot(o.x - e.x, o.y - e.y) < 2.6);
    if (near) revealMimic(e);
    return;
  }
  e.hitFlash = Math.max(0, e.hitFlash - dt);
  e.moving = false;
  e.muzzle = Math.max(0, e.muzzle - dt);
  if (e.blind > 0) { e.blind -= dt; if (e.blind <= 0 && e.state === 'BLIND') { e.state = 'ALERT'; e.stateT = 0; } }
  if (e.fireCd > 0) e.fireCd -= dt;
  if (e.reloading) { e.reloadT -= dt; if (e.reloadT <= 0) { e.reloading = false; e.ammo = e.mag; } }
  e.meleeCd = Math.max(0, e.meleeCd - dt);

  // 异常实体：强光过载
  if (e.boss) {
    let lit = false;
    for (const o of G.ops) {
      if (!o.alive || o.downed || !o.lightOn) continue;
      const d = Math.hypot(e.x - o.x, e.y - o.y);
      if (d < 10 && losClear(o.x, o.y, e.x, e.y)) {
        const ang = Math.atan2(e.y - o.y, e.x - o.x);
        if (Math.abs(angDiff(ang, o.facing)) < 0.66) { lit = true; break; }
      }
    }
    e.lit = lit;
    if (lit) e.exposure = Math.min(6, e.exposure + dt * 1.15);
    else e.exposure = Math.max(0, e.exposure - dt * 0.7);
    if (e.exposure >= 4 && !e.exposed) {
      e.exposed = true; e.expT = 9;
      pushLog(`${e.name}过载——可以打了！`, 'good');
      G.fx.push({ type: 'ring', x: e.x, y: e.y, t: 0, life: 0.9, r: 2.5, color: '#7fd8ff' });
    }
    if (e.exposed) { e.expT -= dt; if (e.expT <= 0) { e.exposed = false; e.exposure = 0; } }
  }

  // 随机异常能力
  if (e.boss && e.rules && e.rules.length) {
    const R = e.rules;
    if (R.includes('bloodheal')) {
      let near = false;
      for (const o of G.ops) if (o.alive && !o.downed && Math.hypot(o.x - e.x, o.y - e.y) < 1.5) near = true;
      if (near) { e.hp = Math.min(e.maxHp, e.hp + dt * 26); e.healed = 0.3; }
    }
    if (R.includes('split') && !e.splitDone && e.hp < e.maxHp * 0.5) {
      e.splitDone = true;
      for (let i = 0; i < 2; i++) {
        const ang = Math.random() * 6.28;
        let sx = e.x + Math.cos(ang) * 0.9, sy = e.y + Math.sin(ang) * 0.9;
        if (hitsSolid(sx, sy, 0.3) || !walkable(Math.floor(sx), Math.floor(sy))) { sx = e.x + (i ? 0.5 : -0.5); sy = e.y; }
        if (hitsSolid(sx, sy, 0.3)) continue;
        const c = makeEnemy('knife', sx, sy, e.room);
        c.name = '幼体'; c.hp = 40; c.maxHp = 40; c.rules = [];
        G.enemies.push(c);
      }
      pushLog(`${e.name}分裂出两个幼体！`, 'bad');
      G.fx.push({ type: 'ring', x: e.x, y: e.y, t: 0, life: 0.8, r: 2.4, color: '#ff3b5c' });
    }
    if (R.includes('batswarm') && !e.batDone && e.hp < e.maxHp * 0.35 && !Object.keys(G.seals || {}).length) {
      e.batDone = true;
      const r = G.rooms[Math.floor(Math.random() * G.rooms.length)];
      e.x = r.center.x; e.y = r.center.y; e.path = null; e.state = 'IDLE'; e.target = null;
      pushLog(`${e.name}散成蝙蝠群，从房间溜走了！`, 'bad');
      G.fx.push({ type: 'ring', x: r.center.x, y: r.center.y, t: 0, life: 0.9, r: 3, color: '#a06bff' });
    }
  }

  let tgt = null, td = 1e9;
  for (const o of G.ops) {
    if (!o.alive) continue;
    if (!enemyCanSee(e, o)) continue;
    const d = Math.hypot(o.x - e.x, o.y - e.y);
    if (d < td) { td = d; tgt = o; }
  }
  if (tgt) {
    e.target = tgt; e.lastSeen = { x: tgt.x, y: tgt.y };
    if (e.state !== 'COMBAT') {
      e.state = 'COMBAT'; e.stateT = 0;
      // 已经戒备的目标：抢先开火
      if (e.alert > 0.7) { e.burstLeft = 2; e.aimT = 0.5; e.reactT = 0.1; }
    }
    e.alert = 1;
    e.alertOthersT = (e.alertOthersT || 0) - dt;
    if (e.alertOthersT <= 0) { e.alertOthersT = 1.6; noise(e.x, e.y, 10); }
  } else if (e.state === 'COMBAT') { e.state = 'SEARCH'; e.stateT = 0; }

  const spd = e.boss ? (e.exposure > 0.5 ? 1.5 : e.speed) : e.speed;

  if (e.state === 'COMBAT' && e.target) {
    const t = e.target;
    const d = Math.hypot(t.x - e.x, t.y - e.y);
    const wantAng = Math.atan2(t.y - e.y, t.x - e.x);
    e.facing = wantAng;
    if (e.melee) {
      if (d > 1.0) {
        if (!e.path || (e.pathAge || 0) > 0.5) { e.path = findPath(e.x, e.y, t.x, t.y); e.pathI = 0; e.pathAge = 0; }
        e.pathAge += dt;
        followPath(e, dt, spd);
      } else if (e.meleeCd <= 0) {
        e.meleeCd = e.boss ? 1.7 : 1.1;
        damage(t, e.boss ? 55 : 34, e);
        if (e.boss && e.rules && e.rules.includes('thrall') && t.kind === 'op') {
          t.stunT = 0.75;
          pushLog(`${t.name}被击中，短暂失去行动！`, 'bad');
        }
        G.fx.push({ type: 'slash', x: t.x, y: t.y, t: 0, life: 0.25 });
        if (e.boss) pushLog(`${e.name}近身攻击！`, 'bad');
      }
      return;
    }
    // 枪手：反应时间 → 3 发点射 → 间隔；人类目标 1-2 发即倒
    if (e.reactT > 0) {
      e.reactT = Math.max(0, e.reactT - dt);
    } else if ((e.burstLeft || 0) > 0) {
      if (e.fireCd <= 0) {
        const w = e.weapon;
        const hitChance = clamp(0.72 - d * 0.02, 0.2, 0.64) * (e.alert > 0.85 ? 1 : 0.82);
        const ang = wantAng + gauss() * w.spread * 1.5;
        const wallD = castWall(e.x, e.y, ang, w.range);
        G.tracers.push({ x1: e.x, y1: e.y, x2: e.x + Math.cos(ang) * wallD, y2: e.y + Math.sin(ang) * wallD, t: 0, life: 0.09, hostile: true });
        e.muzzle = 0.07;
        if (losClear(e.x, e.y, t.x, t.y) && d < w.range && Math.random() < hitChance) damage(t, w.dmg, e);
        if (e.ammo-- <= 1) { e.reloading = true; e.reloadT = w.reload; }
        e.fireCd = 60 / w.rpm + rnd(0.05, 0.14);
        e.burstLeft = (e.burstLeft || 0) - 1;
        if (e.burstLeft <= 0) e.reactT = rnd(0.45, 0.9);
        noise(e.x, e.y, w.noise * 0.7);
      }
    } else {
      e.aimT += dt;
      if (e.aimT > 0.42) { e.burstLeft = e.boss ? 4 : 3; e.aimT = 0; }
    }
    // 侧移
    e.strafeT = (e.strafeT || 0) + dt;
    if (e.strafeT > 1.6 && d > 2.2) { e.strafeT = 0; e.strafe *= -1; }
    if (d > 2.2) moveAgent(e, Math.cos(wantAng + Math.PI / 2) * e.strafe, Math.sin(wantAng + Math.PI / 2) * e.strafe, dt * 0.55);
    return;
  }
  if (e.state === 'BLIND') {
    // 被闪盲后可能朝最后位置盲扫
    if (e.lastSeen && e.weapon && e.blind > 0.4 && e.fireCd <= 0 && Math.random() < dt * 1.6) {
      const w = e.weapon;
      const ang = Math.atan2(e.lastSeen.y - e.y, e.lastSeen.x - e.x) + gauss() * 0.42;
      const wallD = castWall(e.x, e.y, ang, w.range);
      G.tracers.push({ x1: e.x, y1: e.y, x2: e.x + Math.cos(ang) * wallD, y2: e.y + Math.sin(ang) * wallD, t: 0, life: 0.09, hostile: true });
      e.muzzle = 0.07; e.fireCd = 60 / w.rpm + rnd(0.1, 0.2);
      if (e.ammo-- <= 1) { e.reloading = true; e.reloadT = w.reload; }
      for (const o of G.ops) {
        if (!o.alive || o.downed) continue;
        const d = Math.hypot(o.x - e.x, o.y - e.y);
        const ca = Math.atan2(o.y - e.y, o.x - e.x);
        if (d < w.range && Math.abs(angDiff(ca, ang)) < Math.atan2(0.3, Math.max(0.6, d)) && losClear(e.x, e.y, o.x, o.y)) {
          if (Math.random() < 0.16) damage(o, w.dmg * 0.7, e);
          break;
        }
      }
      noise(e.x, e.y, w.noise * 0.6);
    }
    return;
  }

  if (e.state === 'INVESTIGATE' || e.state === 'SEARCH') {
    const pt = e.investigate || e.lastSeen;
    if (!pt) { e.state = 'IDLE'; return; }
    const d = Math.hypot(pt.x - e.x, pt.y - e.y);
    if (d < 0.7) { e.state = 'SCAN'; e.stateT = 3.5; e.scanAng = e.facing; return; }
    if (!e.path) { e.path = findPath(e.x, e.y, pt.x, pt.y); e.pathI = 0; }
    const wp = e.path && e.path[e.pathI];
    if (!wp) { e.state = 'SCAN'; e.stateT = 2.5; e.scanAng = e.facing; e.path = null; return; }
    const tx = wp.x + 0.5, ty = wp.y + 0.5;
    if (Math.hypot(tx - e.x, ty - e.y) < 0.25) { e.pathI++; return; }
    if (tileAt(wp.x, wp.y) === T.DOOR) {
      if (Math.hypot(tx - e.x, ty - e.y) < 1.4) {
        e.doorT = (e.doorT || 0) + dt;
        if (e.doorT > 0.85) { doorOpen(wp.x, wp.y, false, e); e.path = null; e.doorT = 0; }
      }
      return;
    }
    e.facing = Math.atan2(ty - e.y, tx - e.x);
    moveAgent(e, tx - e.x, ty - e.y, dt * (e.alert > 0.6 ? 1 : 0.55));
    return;
  }
  if (e.state === 'SCAN') {
    e.stateT -= dt;
    const base = e.scanAng === undefined ? e.facing : e.scanAng;
    e.facing = base + Math.sin(e.stateT * 2.2) * 0.7;
    if (e.stateT <= 0) { e.state = 'IDLE'; e.path = null; }
    return;
  }
  // IDLE：巡逻 / 扫视
  if (e.patrol && e.patrol.length >= 2) {
    const pt = e.patrol[e.patrolI || 0];
    const d = Math.hypot(pt.x - e.x, pt.y - e.y);
    if (d < 0.5) { e.patrolI = ((e.patrolI || 0) + 1) % e.patrol.length; }
    else {
      if (!e.path) { e.path = findPath(e.x, e.y, pt.x, pt.y); e.pathI = 0; }
      const wp = e.path && e.path[e.pathI];
      if (wp) {
        const tx = wp.x + 0.5, ty = wp.y + 0.5;
        if (Math.hypot(tx - e.x, ty - e.y) < 0.25) e.pathI++;
        else { e.facing = Math.atan2(ty - e.y, tx - e.x); moveAgent(e, tx - e.x, ty - e.y, dt * 0.55); }
      } else e.path = null;
    }
    return;
  }
  e.stateT -= dt;
  e.facing += Math.sin(G.time * 0.8 + e.id.length) * dt * 0.5;
  if (e.stateT <= 0) e.stateT = rnd(2, 4);
}
function followPath(e, dt, spd) {
  const wp = e.path && e.path[e.pathI];
  if (!wp) { e.path = null; return; }
  const tx = wp.x + 0.5, ty = wp.y + 0.5;
  if (Math.hypot(tx - e.x, ty - e.y) < 0.25) { e.pathI++; return; }
  if (tileAt(wp.x, wp.y) === T.DOOR) {
    if (Math.hypot(tx - e.x, ty - e.y) < 1.4) {
      e.doorT = (e.doorT || 0) + dt;
      if (e.doorT > 0.85) { doorOpen(wp.x, wp.y, false, e); e.path = null; e.doorT = 0; }
    }
    return;
  }
  e.facing = Math.atan2(ty - e.y, tx - e.x);
  const old = e.speed; e.speed = spd;
  moveAgent(e, tx - e.x, ty - e.y, dt);
  e.speed = old;
}

/* ---------------- 胜负 ---------------- */
function checkWin() {
  if (G.over || !G.started) return false;
  const active = G.enemies.some(e => e.alive && !e.wounded && !e.detained);
  if (active) return false;
  const unhandled = G.enemies.some(e => e.alive && e.wounded && !e.detained);
  if (unhandled) return false;
  const unsecured = G.hostages.some(h => h.alive && !h.secured);
  if (unsecured) return false;
  if ((G.intel || []).some(i => !i.taken)) return false;
  finish(true);
  return true;
}
function checkLoss() {
  if (G.over) return;
  const alive = G.ops.some(o => o.alive && !o.downed);
  if (!alive) finish(false);
}
function finish(win) {
  G.over = true; G.paused = true;
  const t = G.time;
  const hostOk = G.hostages.every(h => h.alive);
  let score = 100 - G.stats.losses * 28;
  if (!hostOk) score -= 40;
  score -= Math.max(0, t - 240) * 0.08;
  score += G.stats.opHits * 0.1;
  const cs = (typeof counterSummary === 'function') ? counterSummary() : { done: 0, failed: 0, total: 0 };
  score += cs.done * 4 - cs.failed * 6;
  let grade = 'C';
  if (score >= 92) grade = 'S'; else if (score >= 80) grade = 'A'; else if (score >= 64) grade = 'B'; else if (score >= 44) grade = 'C'; else grade = 'D';
  G.result = {
    win, grade, score: Math.round(score), time: t,
    kills: G.stats.kills, total: G.enemies.length,
    losses: G.stats.losses, downed: G.ops.filter(o => o.downed).length,
    shots: G.stats.opShots, hits: G.stats.opHits,
    acc: G.stats.opShots ? Math.round(G.stats.opHits / G.stats.opShots * 100) : 0,
    hostages: G.hostages.filter(h => h.alive).length, hostageTotal: G.hostages.length,
    secured: G.hostages.filter(h => h.secured).length,
    rooms: G.rooms.length,
    detained: G.stats.detained || 0,
    wounded: G.stats.wounded || 0,
    difficulty: G.diff ? G.diff.name : '标准',
    counters: cs
  };
  pushLog(win ? '现场封控完成，二队报告：目标清除、人质安全。' : '小队失去战斗力，行动失败。', win ? 'good' : 'bad');
}

/* ---------------- 每帧 ---------------- */
function stepSim(dt) {
  dt = Math.min(dt, 0.05);
  if (G.releasePulse > 0) G.releasePulse -= dt;
  for (const op of G.ops) updateOp(op, dt);
  for (const e of G.enemies) updateEnemy(e, dt);
  // 潜行者被照到就暴露
  for (const e of G.enemies) {
    if (e.stalker) {
      e.lit = G.ops.some(o => o.alive && !o.downed && o.lightOn &&
        Math.hypot(o.x - e.x, o.y - e.y) < 9 && losClear(o.x, o.y, e.x, e.y) &&
        Math.abs(angDiff(Math.atan2(e.y - o.y, e.x - o.x), o.facing)) < 0.7);
    }
  }
  // 转身平滑：除瞬移外一律按角速度收敛，避免视角跳变
  for (const a of G.ops.concat(G.enemies)) {
    if (a._ft === undefined || Math.abs(angDiff(a.facing, a._ft)) > 3.0) a._ft = a.facing;
    else {
      const rate = a.kind === 'op' ? 11 : 7;
      a._ft += clamp(angDiff(a.facing, a._ft), -rate * dt, rate * dt);
    }
    a.facing = a._ft;
  }
  // 挤开
  const all = G.ops.filter(o => o.alive && !o.downed)
    .concat(G.enemies.filter(e => e.alive && !e.wounded && !e.detained && !e.disguised));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const minD = a.r + b.r - 0.08;
    if (d > 0.001 && d < minD) {
      // 软分离：只轻推少量，并衰减速度，避免来回弹
      const push = (minD - d) * 0.2, ux = dx / d, uy = dy / d;
      // 入室阶段干员之间不做硬碰撞：一个接一个进，绝不卡门
      if (!(a.kind === 'op' && b.kind === 'op' && typeof SQ !== 'undefined' && SQ.phase === 'ENTER')) {
        if (!hitsSolid(a.x - ux * push, a.y - uy * push, a.r)) { a.x -= ux * push; a.y -= uy * push; a.vx *= 0.9; a.vy *= 0.9; }
        if (!hitsSolid(b.x + ux * push, b.y + uy * push, b.r)) { b.x += ux * push; b.y += uy * push; b.vx *= 0.9; b.vy *= 0.9; }
      }
      // 横向让位：两人同向挤在一起时往两侧分开
      if (a.kind === 'op' && b.kind === 'op') {
        const nx = -uy, ny = ux;
        const s = (i % 2 === 0 ? 1 : -1) * 0.6 * dt;
        if (!hitsSolid(a.x - nx * s, a.y - ny * s, a.r)) { a.x -= nx * s; a.y -= ny * s; }
        if (!hitsSolid(b.x + nx * s, b.y + ny * s, b.r)) { b.x += nx * s; b.y += ny * s; }
      }
    }
  }
  // 人质威胁
  for (const h of G.hostages) {
    if (!h.alive || h.secured) continue;
    let near = false;
    for (const e of G.enemies) if (e.alive && e.state === 'COMBAT' && Math.hypot(e.x - h.x, e.y - h.y) < 3.2) near = true;
    h.danger = clamp(h.danger + (near ? dt * 0.30 : -dt * 0.5), 0, 1);
    G.stats.maxHostageDanger = Math.max(G.stats.maxHostageDanger, h.danger);
    if (h.danger >= 1) { h.alive = false; pushLog('人质被处决。', 'bad'); }
  }
  // 异常情报回收
  for (const it of G.intel || []) {
    if (it.taken) continue;
    const o = G.ops.find(o => o.alive && !o.downed && Math.hypot(o.x - it.x, o.y - it.y) < 0.95);
    if (o) {
      it.prog += dt;
      if (it.prog > 1.2) {
        it.taken = true;
        G.stats.intel = (G.stats.intel || 0) + 1;
        pushLog(`${o.name}：异常情报已回收（${G.stats.intel}/${G.intel.length}）。`, 'good');
      }
    } else it.prog = Math.max(0, it.prog - dt * 0.5);
  }
  // 异常距离 / 暴露状态 / 换弹重叠
  const hero = G.enemies.find(e => e.boss && e.alive);
  if (hero) {
    for (const o of G.ops) if (o.alive && !o.downed) G.stats.anomalyMinDist = Math.min(G.stats.anomalyMinDist, Math.hypot(o.x - hero.x, o.y - hero.y));
    G.stats.anomalyExposed = hero.exposed;
  }
  G.stats.maxSimulReload = Math.max(G.stats.maxSimulReload, G.ops.filter(o => o.reloading && o.alive && !o.downed).length);
  // 特效
  for (const t of G.tracers) t.t += dt;
  G.tracers = G.tracers.filter(t => t.t < t.life);
  for (const f of G.fx) f.t += dt;
  G.fx = G.fx.filter(f => f.t < f.life);
  computeVisibility(false);
  if (typeof squadUpdate === 'function' && G.started) squadUpdate(dt);
  if (typeof updateCounters === 'function') updateCounters();
  G.time += dt;
  if (!G.over && G.started) { checkWin(); checkLoss(); }
}

/* ---------------- 开局 ---------------- */
function startOperation(entryIdx, roe, pref, diffKey) {
  G.started = true; G.paused = false;
  const d = (typeof DIFFICULTIES !== 'undefined' && DIFFICULTIES[diffKey]) ? DIFFICULTIES[diffKey] : DIFFICULTIES.standard;
  G.diff = d;
  G.diffKey = diffKey || 'standard';
  G.flashDur = 3.6 * d.flashMul;
  G.hitMul = d.hitMul;
  for (const e of G.enemies) {
    if (e.boss) continue;
    if (Math.random() < d.armor) {
      e.armor = Math.max(e.armor, 0.28);
      e.armored = true;
      e.hp = Math.round(e.hp * d.hpMul);
      e.maxHp = e.hp;
    }
    if (d.preAlert) { e.alert = 0.75; e.state = 'IDLE'; e.stateT = 0; e.facing = Math.PI / 2; }
  }
  initSquad(entryIdx, roe, pref);
  pushLog('行动开始。', 'sys');
  if (d.preAlert) pushLog('指挥：敌人似乎提前布防了，动作要快。', 'bad');
}
function setSpeed(n) { SQ.speed = n; }
