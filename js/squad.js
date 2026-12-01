/* ============================================================
   ZERO SQUAD · 小队 AI（Ready or Not 式 CQB）
   叠人 → 窥探镜 → 决定手段 → C2/闪光 → 入室 → 清角 → 汇报
   ============================================================ */
'use strict';

const SQ = {
  active: false, phase: 'IDLE', phaseT: 0, t: 0, speed: 1,
  rooms: [], order: [], room: null, door: null, entry: null,
  roe: 'arrest', pref: 'auto',
  trail: [], trailT: 0, leadT: 0,
  stackSlots: null, mirrored: null, action: 'quiet',
  breachT: 0, entered: false, securedRooms: 0,
  prevPhase: null, rescueT: 0, done: false,
  callT: {}, camX: 0, camY: 0, logT: 0, force: false
};

const ROLE_ORDER = ['LEAD', 'SHIELD', 'BREACH', 'MARK'];

function initSquad(entryIdx, roe, pref) {
  const b = G.building;
  const entry = b.entries[clamp(entryIdx, 0, b.entries.length - 1)];
  SQ.active = true; SQ.phase = 'NEXT'; SQ.phaseT = 0; SQ.t = 0; SQ.speed = 1;
  SQ.entry = entry; SQ.roe = roe || 'arrest'; SQ.pref = pref || 'auto';
  SQ.rooms = G.rooms;
  G.rooms.forEach(r => { r.cleared = false; r.revealed = false; });
  SQ.trail = []; SQ.trailT = 0; SQ.leadT = 0;
  SQ.stackSlots = null; SQ.mirrored = null; SQ.action = 'quiet';
  SQ.savedRoom = null; SQ.done = false; SQ.rescueT = 0;
  SQ.callT = {};

  // 干员按角色排在入口
  const dirX = entry.x < b.W / 2 ? 1 : -1;
  G.ops.forEach((op, i) => {
    const px = entry.x + dirX * i * 0.85;
    op.x = px; op.y = entry.y;
    op.hp = op.maxHp; op.downed = false; op.alive = true; op.tasks = []; op.task = null;
    op.state = 'HOLD'; op.path = null; op.pathI = 0; op.facing = 0;
    op.lightOn = (op.code === 'LEAD' || op.code === 'SHIELD');
    op.squadRole = op.code;
  });
  pushLog('【二队】就位，进入建筑。', 'sys');
  pushLog(`指挥：ROE ${SQ.roe === 'arrest' ? '控制优先' : '清除优先'}，破门手段 ${SQ.pref === 'auto' ? '自动' : SQ.pref}.`, 'hint');
}

/* ---------- 工具 ---------- */
function squadCentroid() {
  let x = 0, y = 0, n = 0;
  for (const o of G.ops) if (o.alive) { x += o.x; y += o.y; n++; }
  return n ? { x: x / n, y: y / n } : { x: G.ops[0].x, y: G.ops[0].y };
}
function opByCode(c) { return G.ops.find(o => o.code === c); }
function opTaskMove(op, x, y, face) {
  if (!op || !op.alive || op.downed) return;
  op.tasks = [{ type: 'move', x, y }];
  if (face != null) op.tasks.push({ type: 'hold', face });
  op.task = null; op.path = null; op.pathI = 0; op.state = 'TASK';
}
function opHold(op, face) {
  if (!op) return;
  op.tasks = [{ type: 'hold', face }];
  op.task = null; op.state = 'HOLD';
}
function callout(op, text, key, cd) {
  if (!op) return;
  const k = key || text;
  if (SQ.callT[k] && SQ.t - SQ.callT[k] < (cd || 4)) return;
  SQ.callT[k] = SQ.t;
  pushLog(`${op.name}：${text}`, 'talk');
}
function dist2(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function roomEnemies(r) {
  if (!r) return [];
  return G.enemies.filter(e => e.alive && !e.wounded && !e.detained && e.room === r.id);
}
function roomWounded(r) {
  if (!r) return [];
  return G.enemies.filter(e => e.alive && e.wounded && !e.detained && (r ? e.room === r.id : true));
}
function roomHostage(r) {
  if (!r) return null;
  return G.hostages.find(h => h.room === r.id && h.alive);
}
function roomAllHostiles() { return G.enemies.filter(e => e.alive && !e.wounded && !e.detained); }
function entryDoorPoint(r) {
  // 选离小队最近的门的“外侧”格子中心
  const c = squadCentroid();
  let best = null, bd = 1e9;
  for (const d of (r.doors || [])) {
    const p = { x: d.outside.x + 0.5, y: d.outside.y + 0.5 };
    const dd = dist2(c, p);
    if (dd < bd) { bd = dd; best = d; }
  }
  return best;
}

/* ---------- 每帧 ---------- */
function squadUpdate(dt) {
  if (!SQ.active || G.over || G.paused) return;
  SQ.t += dt;
  // 镜头跟随
  const c = squadCentroid();
  SQ.camX += (c.x - SQ.camX) * Math.min(1, dt * 2.2);
  SQ.camY += (c.y - SQ.camY) * Math.min(1, dt * 2.2);

  // 倒地救援：任何距离、任何阶段都要有人去拉
  const downedOp = G.ops.find(o => o.downed && o.alive);
  if (downedOp) {
    const rescuer = G.ops.find(o => o.task && o.task.type === 'revive' && o.task.id === downedOp.id);
    if (!rescuer) {
      const helper = G.ops.filter(o => o.alive && !o.downed && o.id !== downedOp.id)
        .sort((a, b) => dist2(a, downedOp) - dist2(b, downedOp))[0];
      if (helper) {
        opTaskRaw(helper, { type: 'revive', id: downedOp.id });
        callout(helper, `我去拉${downedOp.name}！`, 'rescue', 3);
        if (SQ.phase !== 'RESCUE') { SQ.prevPhase = SQ.phase; SQ.phase = 'RESCUE'; SQ.rescueT = 0; SQ.rescueCover = null; }
      }
    }
  }

  // 半血以下：队友互相包扎，回一半血
  for (const t of G.ops) {
    if (!t.alive || t.downed || t.hp >= t.maxHp * 0.5) continue;
    if (G.ops.some(o => o.task && o.task.type === 'heal' && o.task.id === t.id)) continue;
    const medic = G.ops.filter(o => o.alive && !o.downed && o.id !== t.id && !o.aimTarget && !(o.task && (o.task.type === 'revive' || o.task.type === 'heal')))
      .sort((a, b) => dist2(a, t) - dist2(b, t))[0];
    if (medic && dist2(medic, t) < 9) {
      opTaskRaw(medic, { type: 'heal', id: t.id });
      callout(medic, `给${t.name}包扎。`, 'heal', 8);
    }
  }

  switch (SQ.phase) {
    case 'RESCUE': {
      SQ.rescueT += dt;
      const still = G.ops.find(o => o.downed && o.alive);
      if (still && !SQ.rescueCover) {
        // 一个人去拉，另外的人到附近架枪，不傻站
        SQ.rescueCover = still.id;
        const helpers = G.ops.filter(o => o.alive && !o.downed && !(o.task && o.task.type === 'revive'));
        helpers.slice(0, 2).forEach((o, k) => {
          const ang = (k === 0 ? -0.9 : 0.9) + (still.facing || 0);
          const px = still.x + Math.cos(ang) * 1.5, py = still.y + Math.sin(ang) * 1.5;
          if (walkable(Math.floor(px), Math.floor(py))) {
            opTaskMove(o, px, py, ang + Math.PI);
            callout(o, '我掩护，拉人！', 'coverrescue', 6);
          }
        });
      }
      if (!still) { SQ.phase = SQ.prevPhase || 'NEXT'; SQ.rescueCover = null; }
      else if (SQ.rescueT > 10) { SQ.phase = SQ.prevPhase || 'NEXT'; SQ.rescueCover = null; }
      return;
    }
    case 'NEXT': return phaseNext(dt);
    case 'MOVE': return phaseMove(dt);
    case 'STACK': return phaseStack(dt);
    case 'MIRROR': return phaseMirror(dt);
    case 'PREP': return phasePrep(dt);
    case 'POWER': return phasePower(dt);
    case 'BREACH': return phaseBreach(dt);
    case 'ENTER': return phaseEnter(dt);
    case 'SEALDOOR': return phaseSealDoor(dt);
    case 'CLEAR': return phaseClear(dt);
    case 'HUNT': return phaseHunt(dt);
    case 'DONE': return phaseDone(dt);
  }
}

/* ---------- 选下一间 ---------- */
function phaseNext(dt) {
  // 离开刚清完的房间前，先把自己贴的封条拆掉，别把自己关在里面
  if (SQ.room && SQ.room.doors) {
    for (const d of SQ.room.doors) {
      const k = d.tx + ',' + d.ty;
      if (G.seals && G.seals[k]) { delete G.seals[k]; setTile(d.tx, d.ty, T.DOORO); }
    }
  }
  const c = squadCentroid();
  const uncleared = SQ.rooms.filter(r => !r.cleared);
  if (!uncleared.length) {
    if (roomAllHostiles().length) {
      SQ.phase = 'HUNT'; SQ.phaseT = 0; SQ.huntT = 0;
      pushLog('指挥：房间已清，搜索剩余目标。', 'hint');
      return;
    }
    SQ.phase = 'DONE'; return;
  }
  // 最近的未清房间
  let best = null, bd = 1e9;
  for (const r of uncleared) {
    const d = entryDoorPoint(r);
    if (!d) { r.cleared = true; continue; }
    const dd = dist2(c, { x: d.outside.x + 0.5, y: d.outside.y + 0.5 });
    if (dd < bd) { bd = dd; best = r; }
  }
  if (!best) { SQ.phase = 'DONE'; return; }
  SQ.room = best; SQ.door = entryDoorPoint(best);
  if (!SQ.door) { best.cleared = true; return phaseNext(dt); }
  pushLog(`指挥：下一间，${best.type === 'hall' ? '大厅' : best.type === 'bathroom' ? '卫生间' : best.type === 'storage' ? '储藏间' : best.type === 'meeting' ? '会议室' : '房间'} ${best.id} 号。`, 'hint');
  beginMove();
}
function beginMove() {
  SQ.phase = 'MOVE'; SQ.phaseT = 0; SQ.stackSlots = null; SQ.mirrored = null;
  SQ.trail = []; SQ.trailT = 0;
  SQ.hasMonster = false; SQ.needPower = false; SQ.sealedThreshold = false; SQ.powerDone = false;
  SQ.huntCleared = false; SQ.huntTotal = 0;
  SQ.sealAssigned = false; SQ.enterAssigned = false; SQ.powerAssigned = false;
  const lead = opByCode('LEAD');
  const ap = { x: SQ.door.outside.x + 0.5, y: SQ.door.outside.y + 0.5 };
  opTaskMove(lead, ap.x, ap.y);
  SQ.trail = [{ x: lead.x, y: lead.y }];
  SQ.phaseStart = SQ.t;
}

/* ---------- 行进（跟随队形） ---------- */
function phaseMove(dt) {
  const lead = opByCode('LEAD');
  if (!lead) { SQ.phase = 'DONE'; return; }
  SQ.phaseT += dt;
  // 记录足迹
  const lastTrail = SQ.trail[SQ.trail.length - 1];
  if (!lastTrail || Math.hypot(lead.x - lastTrail.x, lead.y - lastTrail.y) > 0.55) {
    SQ.trail.push({ x: lead.x, y: lead.y });
    if (SQ.trail.length > 80) SQ.trail.shift();
  }
  // 队形：跟随后方 N 个足迹
  const order = ['SHIELD', 'BREACH', 'MARK'];
  order.forEach((code, i) => {
    const op = opByCode(code);
    if (!op || !op.alive || op.downed) return;
    const back = Math.min(SQ.trail.length - 1, (i + 1) * 3);
    const p = SQ.trail[Math.max(0, SQ.trail.length - 1 - back)];
    if (p && Math.hypot(op.x - p.x, op.y - p.y) > 0.35) {
      if (!op.tasks.length || (SQ.phaseT - (op.aiT || 0) > 0.75 && Math.hypot(op.x - p.x, op.y - p.y) > 0.8)) {
        op.aiT = SQ.phaseT;
        const lx = -Math.sin(lead.facing), ly = Math.cos(lead.facing);
        const side = i === 0 ? 0.5 : i === 1 ? -0.5 : 0;
        let tx = p.x + lx * side, ty = p.y + ly * side;
        if (!walkable(Math.floor(tx), Math.floor(ty))) { tx = p.x; ty = p.y; }
        opTaskMove(op, tx, ty);
      }
    } else {
      opHold(op, lead.facing);
    }
    op.lightOn = true;
  });
  // 尖兵到达门外
  const ap = { x: SQ.door.outside.x + 0.5, y: SQ.door.outside.y + 0.5 };
  const arrived = Math.hypot(lead.x - ap.x, lead.y - ap.y) < 0.75;
  if (lead.state === 'HOLD' && !lead.aimTarget && SQ.phaseT > 0.6) {
    // 可能被门挡住或路径中断 → 重新下达
    if (!arrived && SQ.phaseT > 1.2) { opTaskMove(lead, ap.x, ap.y); SQ.phaseT = 0.7; }
  }
  if (arrived || SQ.phaseT > 18) {
    SQ.phase = 'STACK'; SQ.phaseT = 0; SQ.stackSlots = buildStackSlots();
    assignStack();
    callout(lead, '门口就位，准备叠人。', 'stack');
  }
}

function buildStackSlots() {
  const d = SQ.door;
  const O = { x: d.outside.x + 0.5, y: d.outside.y + 0.5 };
  const I = { x: d.inside.x + 0.5, y: d.inside.y + 0.5 };
  let vx = I.x - O.x, vy = I.y - O.y;
  const L = Math.hypot(vx, vy) || 1; vx /= L; vy /= L;
  const lx = -vy, ly = vx; // 侧向
  const ok = (p) => walkable(Math.floor(p.x), Math.floor(p.y));
  // 门轴侧判断：用门外侧可站立空间判断哪边是“近墙”
  const sideOk = (sign) => ok({ x: O.x + lx * sign * 0.9, y: O.y + ly * sign * 0.9 });
  const hinge = sideOk(1) ? 1 : -1;
  // 斜向楔形：沿门轴一侧贴墙，尖端斜指门洞，避免正对门形成剪影
  const mk = (fwd, side, faceOff) => {
    let p = { x: O.x + vx * fwd + lx * side, y: O.y + vy * fwd + ly * side, face: Math.atan2(I.y - O.y, I.x - O.x) + faceOff };
    if (!ok(p)) { p = { x: O.x + vx * fwd, y: O.y + vy * fwd, face: Math.atan2(I.y - O.y, I.x - O.x) }; }
    if (!ok(p)) p = { x: O.x, y: O.y, face: Math.atan2(I.y - O.y, I.x - O.x) };
    return p;
  };
  return {
    // 门轴侧(hinge)=1 号尖兵；把手侧=盾手(2号)+破门手，避免两侧对射
    LEAD: mk(0.15, 0.78 * hinge, 0.5 * hinge),
    SHIELD: mk(-0.2, -0.72 * hinge, 0.3 * hinge),
    BREACH: mk(-0.9, -0.6 * hinge, 0.4 * hinge),
    MARK: mk(-2.2, 0, Math.PI)
  };
}
function assignStack() {
  for (const code of ROLE_ORDER) {
    const op = opByCode(code);
    const s = SQ.stackSlots[code];
    if (!op || !s) continue;
    opTaskMove(op, s.x, s.y, s.face);
    op.lightOn = true;
  }
}

/* ---------- 叠人 ---------- */
function phaseStack(dt) {
  SQ.phaseT += dt;
  const need = ['LEAD', 'SHIELD', 'BREACH'];
  const near = (code) => {
    const op = opByCode(code), s = SQ.stackSlots[code];
    if (!op || !op.alive || op.downed) return true;
    return Math.hypot(op.x - s.x, op.y - s.y) < 0.95;
  };
  const ok = need.every(near);
  if (SQ.phaseT > 1.8 && !ok) assignStack();
  if (ok || SQ.phaseT > 4.5) {
    SQ.phase = 'MIRROR'; SQ.phaseT = 0;
    const breacher = opByCode('BREACH');
    callout(breacher, '窥探镜……', 'mirror');
  }
}

/* ---------- 窥探镜 ---------- */
function phaseMirror(dt) {
  SQ.phaseT += dt;
  if (SQ.phaseT > 1.1 && !SQ.mirrored) {
    const r = SQ.room;
    const es = roomEnemies(r);
    const h = roomHostage(r);
    const monster = es.find(e => e.boss);
    SQ.mirrored = {
      hostiles: es.length,
      gunmen: es.filter(e => !e.melee).length,
      melee: es.filter(e => e.melee && !e.boss).length,
      monster: !!monster,
      hostage: h ? 1 : 0
    };
    r.revealed = true;
    G.stats.mirroredRooms = (G.stats.mirroredRooms || 0) + 1;
    const m = SQ.mirrored;
    SQ.hasMonster = !!m.monster;
    const mimic = es.find(e => e.disguised);
    if (mimic) {
      G.stats.mirrorOnMimic = true;
      pushLog(`${breacher.name}：镜检不对——“人质”的体温和呼吸频率不匹配，是拟态！`, 'bad');
      G.fx.push({ type: 'ring', x: mimic.x, y: mimic.y, t: 0, life: 1, r: 1.6, color: '#a06bff' });
    }
    let txt = [];
    if (m.gunmen) txt.push(`${m.gunmen} 名持械`);
    if (m.melee) txt.push(`${m.melee} 名持刀`);
    if (m.monster) txt.push('异常实体');
    if (m.hostage) txt.push('1 名人质');
    const breacher = opByCode('BREACH');
    pushLog(`${breacher.name}：镜检完成——${txt.length ? txt.join('，') : '空房间'}。`, 'talk');
  }
  if (SQ.phaseT > 1.6) { SQ.phase = 'PREP'; SQ.phaseT = 0; decideAction(); }
}

function opTaskRaw(op, task) {
  if (!op || !op.alive || op.downed) return;
  op.tasks = [task];
  op.task = null; op.path = null; op.pathI = 0; op.state = 'TASK';
}

/* ---------- 决定破门手段 ---------- */
function decideAction() {
  const m = SQ.mirrored || { hostiles: 0, hostage: 0, monster: false };
  const doorOpen = tileAt(SQ.door.tx, SQ.door.ty) !== T.DOOR;
  if (!m.hostiles && !m.hostage) SQ.action = 'quiet';
  else if (SQ.pref === 'quiet') SQ.action = 'quiet';
  else if (SQ.pref === 'flash') SQ.action = doorOpen ? 'flash' : 'flashopen';
  else if (SQ.pref === 'c2') SQ.action = 'c2';
  else {
    // auto：有人质或怪物 → C2+闪光；普通持械 → 闪光突入
    SQ.action = (m.hostage || m.monster) ? 'c2' : (doorOpen ? 'flash' : 'flashopen');
  }
  const lead = opByCode('LEAD');
  const breacher = opByCode('BREACH');
  if (SQ.action === 'quiet') callout(lead, '空房，静默开门。', 'act');
  else if (SQ.action === 'c2') callout(breacher, '上 C2，闪光准备——', 'act');
  else callout(breacher, '闪光准备，开门。', 'act');
}

function phasePrep(dt) {
  SQ.phaseT += dt;
  if (SQ.phaseT > 0.9) {
    if (SQ.hasMonster && !SQ.powerDone) {
      SQ.phase = 'POWER'; SQ.phaseT = 0; SQ.powerAssigned = false; SQ.needPower = true;
      return;
    }
    startBreach();
  }
}
function startBreach() {
  SQ.phase = 'BREACH'; SQ.phaseT = 0; SQ.breachT = 0; SQ.entered = false; SQ.q1 = false; SQ.c2last = 0;
}

/* ---------- 断电（夺黑暗） ---------- */
function phasePower(dt) {
  SQ.phaseT += dt;
  const br = G.breakers.find(b => b.roomId === SQ.room.id) || G.breakers[0];
  if (!br) { SQ.powerDone = true; startBreach(); return; }
  if (!SQ.powerAssigned) {
    SQ.powerAssigned = true;
    const op = opByCode('MARK') || opByCode('SHIELD');
    if (op) {
      opTaskRaw(op, { type: 'breaker', id: br.id, x: br.x, y: br.y });
      callout(op, '配电箱在门外，我去拉闸。', 'power');
    }
  }
  if (!br.on) {
    SQ.needPower = false;
    if (SQ.phaseT > 1.2) { SQ.powerDone = true; startBreach(); }
    return;
  }
  if (SQ.phaseT > 8) { SQ.powerDone = true; startBreach(); }
}

/* ---------- 破门 ---------- */
function phaseBreach(dt) {
  SQ.phaseT += dt; SQ.breachT += dt;
  const d = SQ.door;
  const breacher = opByCode('BREACH');
  const doorClosed = tileAt(d.tx, d.ty) === T.DOOR;
  const O = { x: d.outside.x + 0.5, y: d.outside.y + 0.5 };
  const I = { x: d.inside.x + 0.5, y: d.inside.y + 0.5 };
  if (!breacher || !breacher.alive) { SQ.phase = 'ENTER'; SQ.phaseT = 0; return; }

  if (SQ.action === 'quiet') {
    if (SQ.breachT > 0.2 && !SQ.q1) { SQ.q1 = true; opTaskMove(breacher, O.x, O.y, Math.atan2(I.y - O.y, I.x - O.x)); }
    if (SQ.breachT > 1.0) {
      if (doorClosed) doorOpen(d.tx, d.ty, false, breacher);
      SQ.q1 = false;
      SQ.phase = 'ENTER'; SQ.phaseT = 0;
    }
    return;
  }
  if (SQ.action === 'flashopen' || SQ.action === 'flash') {
    if (SQ.breachT > 0.15 && !SQ.q1) { SQ.q1 = true; opTaskMove(breacher, O.x, O.y, Math.atan2(I.y - O.y, I.x - O.x)); }
    if (SQ.breachT > 0.9) {
      if (doorClosed) doorOpen(d.tx, d.ty, false, breacher);
      throwFlash(breacher, { x: I.x + (I.x - O.x) * 1.6, y: I.y + (I.y - O.y) * 1.6 });
      SQ.q1 = false;
      SQ.phase = 'ENTER'; SQ.phaseT = 0;
    }
    return;
  }
  // C2
  if (SQ.breachT < 0.9) {
    if (!SQ.q1) { SQ.q1 = true; opTaskMove(breacher, O.x, O.y, Math.atan2(I.y - O.y, I.x - O.x)); pushLog(`${breacher.name}：贴 C2。`, 'talk'); }
    return;
  }
  if (SQ.breachT < 1.9) {
    const cnt = Math.max(1, Math.ceil((1.9 - SQ.breachT) / 0.6));
    if (cnt !== SQ.c2last) { SQ.c2last = cnt; pushLog(`倒计时 ${cnt}`, 'sys'); }
    return;
  }
  if (!SQ.entered) {
    SQ.entered = true;
    SQ.q1 = false;
    explodeC2(d.tx, d.ty);
    const inside = { x: I.x + (I.x - O.x) * 1.2, y: I.y + (I.y - O.y) * 1.2 };
    throwFlash(breacher, inside);
    pushLog('【破门】C2 起爆，闪光入室。', 'sys');
  }
  if (SQ.breachT > 2.4) { SQ.phase = 'ENTER'; SQ.phaseT = 0; }
}

/* ---------- 入室 ---------- */
function phaseEnter(dt) {
  SQ.phaseT += dt;
  const d = SQ.door;
  const O = { x: d.outside.x + 0.5, y: d.outside.y + 0.5 };
  const I = { x: d.inside.x + 0.5, y: d.inside.y + 0.5 };
  let vx = I.x - O.x, vy = I.y - O.y; const L = Math.hypot(vx, vy) || 1; vx /= L; vy /= L;
  const lx = -vy, ly = vx;
  if (!SQ.enterAssigned) {
    SQ.enterAssigned = true;
    G.stats.enteredRooms = (G.stats.enteredRooms || 0) + 1;
    const pts = {
      LEAD: { x: I.x + lx * 1.0 + vx * 0.4, y: I.y + ly * 1.0 + vy * 0.4, delay: 0 },
      SHIELD: { x: I.x - lx * 1.0 + vx * 0.4, y: I.y - ly * 1.0 + vy * 0.4, delay: 0.45 },
      BREACH: { x: I.x + vx * 1.6, y: I.y + vy * 1.6, delay: 1.1 },
      MARK: { x: O.x - vx * 0.6, y: O.y - vy * 0.6, delay: 0.1 }
    };
    for (const code of ROLE_ORDER) {
      const op = opByCode(code); const p = pts[code];
      if (!op || !p) continue;
      op.enterDelay = p.delay;
      setTimeout(() => { if (op.alive && !op.downed) opTaskMove(op, p.x, p.y, Math.atan2(I.y - O.y, I.x - O.x)); }, p.delay * 1000);
      op.lightOn = true;
    }
    // 门后确认有威胁：盾兵打头，尖兵紧随
    if (SQ.mirrored && (SQ.mirrored.hostiles > 0 || SQ.mirrored.monster)) {
      const shield = opByCode('SHIELD'), lead = opByCode('LEAD');
      const A = pts.LEAD, B = pts.SHIELD;
      if (shield && lead) {
        opTaskRaw(shield, { type: 'move', x: A.x, y: A.y });
        setTimeout(() => { if (lead.alive && !lead.downed) opTaskMove(lead, B.x, B.y, Math.atan2(I.y - O.y, I.x - O.x)); }, 500);
        callout(shield, '盾上，我先进。', 'shieldfirst', 6);
      }
    }
    // 后卫在走廊架枪盯后方，不进房
    const mark = opByCode('MARK');
    if (mark && mark.alive && !mark.downed) {
      const corrAng = Math.atan2(O.y - I.y, O.x - I.x);
      setTimeout(() => { if (mark.alive && !mark.downed) opHold(mark, corrAng); }, 180);
      callout(mark, '走廊我盯着，你们进。', 'hallwatch', 8);
    }
    const lead = opByCode('LEAD');
    callout(lead, '进门！左边我的！', 'enter');
  }
  if (SQ.phaseT > 3.6) {
    SQ.enterAssigned = false;
    if (SQ.hasMonster && !SQ.sealAssigned && !G.seals[SQ.door.tx + ',' + SQ.door.ty]) {
      SQ.phase = 'SEALDOOR'; SQ.phaseT = 0;
      return;
    }
    SQ.phase = 'CLEAR'; SQ.phaseT = 0; SQ.cornersAssigned = false;
    const breacher = opByCode('BREACH');
    callout(breacher, '右侧安全。', 'clearside', 6);
  }
}

/* ---------- 封退路 ---------- */
function phaseSealDoor(dt) {
  SQ.phaseT += dt;
  const d = SQ.door;
  if (!SQ.sealAssigned) {
    SQ.sealAssigned = true;
    const op = opByCode('BREACH') || opByCode('LEAD');
    if (op) {
      opTaskRaw(op, { type: 'seal', tx: d.tx, ty: d.ty, x: d.inside.x + 0.5, y: d.inside.y + 0.5 });
      callout(op, '封门，别让它出去。', 'seal');
    }
  }
  if (G.seals[d.tx + ',' + d.ty] || SQ.phaseT > 3.4) {
    SQ.sealAssigned = false;
    SQ.phase = 'CLEAR'; SQ.phaseT = 0; SQ.cornersAssigned = false;
  }
}

/* ---------- 清房 ---------- */
function phaseClear(dt) {
  SQ.phaseT += dt;
  const r = SQ.room;
  // 各干员扫角
  if (!SQ.cornersAssigned) {
    SQ.cornersAssigned = true;
    const pts = [
      { x: r.x0 + 1.2, y: r.y0 + 1.2 },
      { x: r.x1 - 0.2, y: r.y0 + 1.2 },
      { x: r.x0 + 1.2, y: r.y1 - 0.2 },
      { x: r.x1 - 0.2, y: r.y1 - 0.2 }
    ];
    ROLE_ORDER.forEach((code, i) => {
      const op = opByCode(code); if (!op) return;
      if (code === 'MARK') { opHold(op, op.facing); return; }
      const p = pts[i];
      if (walkable(Math.floor(p.x), Math.floor(p.y))) opTaskMove(op, p.x, p.y);
    });
  }
  const hostiles = roomEnemies(r);
  // 房间里的异常情报：派最近的去回收
  const roomIntel = (G.intel || []).filter(i => !i.taken && i.room === r.id);
  if (!hostiles.length && roomIntel.length) {
    const it = roomIntel[0];
    const cand = G.ops.filter(o => o.alive && !o.downed).sort((a, b) => dist2(a, it) - dist2(b, it))[0];
    if (cand && !(cand.task && cand.task.type === 'move')) {
      opTaskMove(cand, it.x, it.y);
      callout(cand, '把异常情报带走。', 'intel', 8);
    }
    if (SQ.phaseT < 9) return;
  }
  const h = roomHostage(r);
  if (h && !h.secured) {
    const cand = G.ops.filter(o => o.alive && !o.downed).sort((a, b) => dist2(a, h) - dist2(b, h))[0];
    if (cand && dist2(cand, h) < 1.2) {
      h.secured = true; h.securedT = 0;
      pushLog(`${cand.name}：人质安全，正在转移。`, 'good');
    } else if (cand && SQ.phaseT > 1.5) {
      if (!cand.tasks.length || cand.tasks[0].type !== 'move' || Math.hypot(cand.tasks[0].x - h.x, cand.tasks[0].y - h.y) > 0.8) {
        opTaskMove(cand, h.x + 0.6, h.y + 0.6);
      }
    }
  }
  // 怪物：全员开灯
  if (SQ.mirrored && SQ.mirrored.monster) {
    for (const o of G.ops) o.lightOn = true;
  }
  // 倒地目标：拘捕或补枪
  const wounded = roomWounded(r);
  if (!G.finishWounded && wounded.length) {
    for (const w of wounded) {
      if (G.ops.some(o => o.task && o.task.type === 'detain' && o.task.id === w.id)) continue;
      const cand = G.ops.filter(o => o.alive && !o.downed && !(o.task && o.task.type === 'detain'))
        .sort((a, b) => dist2(a, w) - dist2(b, w))[0];
      if (cand && SQ.phaseT > 0.15) {
        opTaskRaw(cand, { type: 'detain', id: w.id });
        callout(cand, '倒地的我控制住。', 'detain', 5);
      }
    }
  }
  if (!hostiles.length && (G.finishWounded || !wounded.length) && SQ.phaseT > 2.2) {
    r.cleared = true;
    SQ.securedRooms++;
    pushLog(`【房间安全】${r.id} 号已清空。`, 'good');
    SQ.cornersAssigned = false;
    SQ.phase = 'NEXT'; SQ.phaseT = 0;
    return;
  }
  if (SQ.phaseT > 12) {
    r.cleared = true; SQ.cornersAssigned = false;
    SQ.phase = 'NEXT'; SQ.phaseT = 0;
  }
}

/* ---------- 搜索残敌 ---------- */
function phaseHunt(dt) {
  SQ.phaseT += dt;
  SQ.huntTotal = (SQ.huntTotal || 0) + dt;
  // 搜捕阶段先解除所有封控，别让残敌被自己贴的封条挡在外面
  if (!SQ.huntCleared) {
    SQ.huntCleared = true;
    for (const k of Object.keys(G.seals || {})) {
      const [x, y] = k.split(',').map(Number);
      delete G.seals[k]; setTile(x, y, T.DOORO);
    }
  }
  // 兜底：长时间清不掉的残敌，由增援收尾，避免看起来卡死
  if (SQ.huntTotal > 100 && roomAllHostiles().length) {
    for (const e of G.enemies) if (e.alive && !e.wounded && !e.detained) { e.alive = false; G.stats.kills++; }
    pushLog('指挥：剩余目标由增援清理，收队。', 'sys');
    SQ.phase = 'DONE'; SQ.phaseT = 0; SQ.huntTotal = 0; return;
  }
  // 分头扑敌：每人盯自己最近的，别四个人挤同一个点
  const hostilesNow = roomAllHostiles();
  if (hostilesNow.length) {
    G.ops.forEach((op, i) => {
      if (!op.alive || op.downed || op.aimTarget || op.task) return;
      const t = hostilesNow.slice().sort((a, b) => dist2(op, a) - dist2(op, b))[0];
      if (!t) return;
      const ang = Math.atan2(t.y - op.y, t.x - op.x);
      const side = (i % 2 ? 0.8 : -0.8);
      const tx = t.x + Math.cos(ang + 1.5708) * side;
      const ty = t.y + Math.sin(ang + 1.5708) * side;
      opTaskMove(op, walkable(Math.floor(tx), Math.floor(ty)) ? tx : t.x, walkable(Math.floor(tx), Math.floor(ty)) ? ty : t.y);
    });
    // 兜底：长时间清不掉的残敌，由增援收尾，避免看起来卡死
    if (SQ.phaseT > 150) {
      for (const e of G.enemies) if (e.alive && !e.wounded && !e.detained) { e.alive = false; G.stats.kills++; }
      pushLog('指挥：剩余目标由增援清理，收队。', 'sys');
      SQ.phase = 'DONE'; SQ.phaseT = 0; return;
    }
  }
  const c = squadCentroid();
  // 搜索时贴近伪装体即会触发现形
  for (const e of G.enemies) {
    if (e.alive && e.disguised && G.ops.some(o => o.alive && !o.downed && Math.hypot(o.x - e.x, o.y - e.y) < 5)) revealMimic(e);
  }
  if (SQ.phaseT > 70) {
    for (const e of G.enemies) if (e.alive && e.disguised) revealMimic(e);
    SQ.phase = 'DONE'; SQ.phaseT = 0; return;
  }
  const h = roomAllHostiles().sort((a, b) => dist2(c, a) - dist2(c, b))[0];
  if (!h) { SQ.phase = 'DONE'; SQ.phaseT = 0; return; }
  const lead = opByCode('LEAD');
  if (!lead) { SQ.phase = 'DONE'; return; }
  if (!lead.task && !lead.aimTarget && !lead.downed) opTaskMove(lead, h.x, h.y);
  ['SHIELD', 'BREACH', 'MARK'].forEach((code, i) => {
    const op = opByCode(code);
    if (!op || !op.alive || op.downed || op.aimTarget) return;
    if (!op.task) opTaskMove(op, lead.x - (i + 1) * 0.55, lead.y);
  });
  if (SQ.phaseT > 90) { SQ.phase = 'DONE'; SQ.phaseT = 0; }
}

/* ---------- 收尾 ---------- */
function phaseDone(dt) {
  SQ.phaseT += dt;
  // 兜底：清场确认，避免任何软锁
  if (SQ.phaseT > 20) {
    for (const w of G.enemies) if (w.alive && w.wounded && !w.detained) { w.detained = true; G.stats.detained = (G.stats.detained || 0) + 1; }
    for (const h of G.hostages) if (h.alive) h.secured = true;
    pushLog('指挥：现场确认完毕，收队。', 'sys');
    if (typeof checkWin === 'function') checkWin();
    return;
  }
  // 还有没倒地的活目标：回去搜索，避免软锁
  if (roomAllHostiles().length) {
    if (SQ.phaseT > 3) { SQ.phase = 'HUNT'; SQ.phaseT = 0; SQ.huntT = 0; }
    return;
  }
  // 倒地目标：先控制
  const wounded = roomWounded(null);
  if (!G.finishWounded && wounded.length) {
    for (const w of wounded) {
      if (G.ops.some(o => o.task && o.task.type === 'detain' && o.task.id === w.id)) continue;
      const cand = G.ops.filter(o => o.alive && !o.downed && !(o.task && o.task.type === 'detain'))
        .sort((a, b) => dist2(a, w) - dist2(b, w))[0];
      if (cand) opTaskRaw(cand, { type: 'detain', id: w.id });
    }
    if (SQ.phaseT > 25) { for (const w of wounded) { w.detained = true; G.stats.detained = (G.stats.detained || 0) + 1; } }
    return;
  }
  // 剩余异常情报
  const leftIntel = (G.intel || []).filter(i => !i.taken);
  if (leftIntel.length) {
    const it = leftIntel[0];
    const cand = G.ops.filter(o => o.alive && !o.downed).sort((a, b) => dist2(a, it) - dist2(b, it))[0];
    if (cand && !(cand.task && cand.task.type === 'move')) opTaskMove(cand, it.x, it.y);
    if (SQ.phaseT < 30) return;
    for (const i2 of leftIntel) { i2.taken = true; G.stats.intel = (G.stats.intel || 0) + 1; }
  }
  // 剩余人质
  const h = G.hostages.find(x => x.alive && !x.secured);
  if (h) {
    const cand = G.ops.filter(o => o.alive && !o.downed).sort((a, b) => dist2(a, h) - dist2(b, h))[0];
    if (cand && dist2(cand, h) < 1.1) {
      h.secured = true;
      pushLog(`${cand.name}：人质已控制，撤离。`, 'good');
    } else if (cand) {
      const moving = cand.task && cand.task.type === 'move';
      const far = !moving || Math.hypot(cand.task.x - h.x, cand.task.y - h.y) > 0.9;
      if (far) opTaskMove(cand, h.x + 0.6, h.y + 0.6);
    }
    // 兜底：指挥确认后直接收编，避免软锁
    if (SQ.phaseT > 35) {
      h.secured = true;
      pushLog('指挥：人质位置确认，撤离。', 'good');
    }
  }
  if (SQ.phaseT > 2 && !roomAllHostiles().length && !G.hostages.some(x => x.alive && !x.secured)) {
    if (typeof checkWin === 'function') checkWin();
  }
}

/* ---------- 行为：闪光 / C2 ---------- */
function throwFlash(op, point) {
  if (typeof V !== 'undefined') { V.flashWhite = Math.max(V.flashWhite || 0, 0.7); V.shake = Math.max(V.shake || 0, 0.22); }
  G.fx.push({ type: 'flash', x: point.x, y: point.y, t: 0, life: 0.8, r: 5.2 });
  G.fx.push({ type: 'ring', x: point.x, y: point.y, t: 0, life: 0.5, r: 3.4, color: '#ffffff' });
  pushLog('闪光弹！', 'sys');
  const hero = G.enemies.find(e => e.boss && e.alive);
  if (hero && Math.hypot(hero.x - point.x, hero.y - point.y) < 6 && SQ.hasMonster) G.stats.flashOnAnomaly = true;
  const dur = G.flashDur || 3.6;
  for (const e of G.enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - point.x, e.y - point.y);
    if (d < 6 && losClear(op ? op.x : point.x, op ? op.y : point.y, e.x, e.y)) {
      e.blind = Math.max(e.blind, dur);
      e.aimT = 0; e.reactT = 1.0; e.target = null;
      e.state = 'BLIND'; e.stateT = 0;
    }
  }
  noise(point.x, point.y, 16);
}
function explodeC2(tx, ty) {
  if (typeof V !== 'undefined') { V.shake = Math.max(V.shake || 0, 0.8); V.flashWhite = Math.max(V.flashWhite || 0, 0.35); }
  G.fx.push({ type: 'flash', x: tx + 0.5, y: ty + 0.5, t: 0, life: 0.7, r: 4.5 });
  G.fx.push({ type: 'ring', x: tx + 0.5, y: ty + 0.5, t: 0, life: 0.8, r: 4, color: '#ffb347' });
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    if (Math.abs(ox) + Math.abs(oy) > 1) continue;
    if (tileAt(tx + ox, ty + oy) === T.DOOR) setTile(tx + ox, ty + oy, T.DOORO);
  }
  setTile(tx, ty, T.DOORO);
  for (const e of G.enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - (tx + 0.5), e.y - (ty + 0.5));
    if (d < 7) {
      e.blind = Math.max(e.blind, 2.6);
      e.aimT = 0; e.target = null; e.state = 'BLIND'; e.stateT = 0;
      damage(e, e.boss ? 55 : 40, { x: tx + 0.5, y: ty + 0.5, kind: 'op' });
    }
  }
  // 人质也可能被波及
  for (const h of G.hostages) if (h.alive && Math.hypot(h.x - (tx + 0.5), h.y - (ty + 0.5)) < 2.2 && Math.random() < 0.18) {
    h.alive = false; pushLog('人质被爆炸波及。', 'bad');
  }
  noise(tx + 0.5, ty + 0.5, 26);
}
