/* ============================================================
   ZERO SQUAD · 规则与破解
   目标档案的每条 RULE 对应一个可以被执行的“破法”，
   AI 真的去做，演练板按状态实时打勾。
   ============================================================ */
'use strict';

/* 一条 RULE + 一条破解动作，id 与 engine 中的状态字段对应 */
function buildCounters(mission) {
  const hasMonster = (mission.threats.monster || 0) > 0;
  if (hasMonster && mission.anomalyRules && mission.anomalyRules.length) {
    const seen = new Set(), list = [];
    for (const r of mission.anomalyRules) {
      const def = COUNTER_DEFS[r.counter];
      if (!def || seen.has(r.counter)) continue;
      seen.add(r.counter);
      list.push({ id: r.counter, name: def.name, hint: def.hint, state: 'todo', progress: 0 });
    }
    return list;
  }
  return [
    { id: 'mirror',  name: '认敌我', hint: '每间房破门前先用窥探镜确认', state: 'todo', progress: 0 },
    { id: 'sustain', name: '不断档', hint: '换弹轮换，不同时两人空仓',   state: 'todo', progress: 0 },
    { id: 'hostage', name: '先救人', hint: '控制人质，危险值不超过 0.4', state: 'todo', progress: 0 },
    { id: 'intact',  name: '零伤亡', hint: '全程无人被打倒',             state: 'todo', progress: 1 }
  ];
}

/* 每帧更新破解状态；只写状态，不重复触发特效 */
function updateCounters() {
  const C = G.counters;
  if (!C || !C.length) return;
  const st = G.stats;
  const hero = G.enemies.find(e => e.boss);
  const heroRoomId = st.anomalyRoomId;

  for (const c of C) {
    switch (c.id) {
      case 'blackout': {
        const cut = G.breakers.some(b => !b.on && (heroRoomId == null || b.roomId === heroRoomId || true));
        if (cut) { c.state = 'done'; c.progress = 1; }
        else if (SQ.needPower) { c.state = 'doing'; c.progress = 0.5; }
        break;
      }
      case 'contain': {
        const keys = Object.keys(G.seals || {});
        if (keys.length) { c.state = 'done'; c.progress = 1; }
        else if (c.started) { c.state = 'doing'; c.progress = 0.5; }
        break;
      }
      case 'nofly': {
        const d = st.anomalyMinDist == null ? 99 : st.anomalyMinDist;
        c.progress = clamp(d / 2.5, 0, 1);
        if (st.anomalyKill) c.state = d >= 2.5 ? 'done' : 'fail';
        else if (hero) c.state = 'doing';
        break;
      }
      case 'onehit': {
        if (st.anomalyKill) c.state = st.anomalyKill.exposed ? 'done' : 'fail';
        else if (st.anomalyExposed) { c.state = 'doing'; c.progress = 1; }
        break;
      }
      case 'flash': {
        if (st.flashOnAnomaly) { c.state = 'done'; c.progress = 1; }
        else if (hero) c.state = 'doing';
        break;
      }
      case 'mirror': {
        if (st.mirrorOnMimic) { c.state = 'done'; c.progress = 1; break; }
        const done = st.mirroredRooms || 0, total = st.enteredRooms || 0;
        c.progress = total ? clamp(done / total, 0, 1) : (done ? 0.3 : 0);
        c.state = total > 0 && done >= total ? 'done' : 'doing';
        break;
      }
      case 'sustain': {
        c.progress = st.maxSimulReload > 1 ? 0.3 : 1;
        if (st.maxSimulReload > 1) c.state = 'fail';
        else c.state = G.enemies.some(e => e.alive) ? 'doing' : 'done';
        break;
      }
      case 'hostage': {
        const h = G.hostages;
        if (!h.length) { c.state = 'done'; c.progress = 1; break; }
        const maxDanger = st.maxHostageDanger || 0;
        const secured = h.every(x => x.secured || !x.alive);
        c.progress = clamp(1 - maxDanger, 0, 1);
        if (h.some(x => !x.alive)) c.state = 'fail';
        else if (secured && maxDanger < 0.4) c.state = 'done';
        else c.state = 'doing';
        break;
      }
      case 'intact': {
        c.progress = st.losses || st.maxDowned ? 0 : 1;
        if (st.losses) c.state = 'fail';
        else if (G.hostages.every(x => x.secured) && !G.enemies.some(e => e.alive)) c.state = 'done';
        else c.state = 'doing';
        break;
      }
    }
  }
  // 目标已解决仍未执行的破解，记为失败，避免演练板永远停在“待办”
  if (st.anomalyKill) {
    for (const c of C) if (c.state === 'todo') c.state = 'fail';
  }
  // 破解/失败的专属喊话（只播一次）
  for (const c of C) {
    if (c.state === 'done' && c._last !== 'done') { c._last = 'done'; ruleCallout(c.id); }
    else if (c.state === 'fail' && c._last !== 'fail') { c._last = 'fail'; ruleCallout(c.id, true); }
    else if (c.state !== 'done' && c.state !== 'fail') c._last = c.state;
  }
}

const RULE_LINES = {
  contain:  ['封条贴死了，它出不去。', '退路封死，慢慢收。'],
  blackout: ['灯全灭了，它现在就是瞎子。', '断电完成，这片归我们。'],
  nofly:    ['保持距离——它咬不到人就没法回血。', '别贴上去，控住距离。'],
  onehit:   ['过载窗口——就是现在！', '等它过热，一枪的事。'],
  flash:    ['闪光先手，抢进去！', '闪了，它现在什么也看不见。'],
  mirror:   ['镜子里那个是假的，别当人质！', '体温不对，是拟态！'],
  sustain:  ['换弹错开，别一起空仓。'],
  hostage:  ['人质控住了，安全。'],
  intact:   ['零伤亡，收队。']
};
function ruleCallout(id, failed) {
  const op = (typeof G !== 'undefined' && G.ops) ? G.ops[Math.floor(Math.random() * G.ops.length)] : null;
  const who = op ? op.name : '指挥';
  if (failed) { pushLog(`指挥：${(COUNTER_DEFS[id] || { name: id }).name} 这条破法没做成。`, 'bad'); return; }
  const lines = RULE_LINES[id] || ['这条破解了。'];
  pushLog(`${who}：${lines[Math.floor(Math.random() * lines.length)]}`, 'good');
}

function counterSummary() {
  const C = G.counters || [];
  const done = C.filter(c => c.state === 'done').length;
  const failed = C.filter(c => c.state === 'fail').length;
  return { done, failed, total: C.length };
}
