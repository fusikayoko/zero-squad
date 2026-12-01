/* ============================================================
   ZERO SQUAD · UI / 流程 / 输入 / 主循环
   ============================================================ */
'use strict';

const UI = {
  mode: 'brief', preview: null, fast: 0, hudT: 0, lastLog: 0,
  entryIdx: 0, roe: 'arrest', pref: 'auto', seed: 0, diff: 'standard', pool: null
};

window.addEventListener('error', e => {
  document.title = 'ERR: ' + e.message;
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#400;color:#fff;font:12px monospace;padding:8px;max-width:92vw;white-space:pre-wrap';
  d.textContent = 'JS ERROR: ' + e.message + '\n' + (e.filename || '') + ':' + (e.lineno || '');
  document.body.appendChild(d);
});

const PHASE_TEXT = {
  IDLE: '待命', NEXT: '选择下一间', MOVE: '行进中', STACK: '叠人', MIRROR: '窥探镜检视',
  PREP: '确定手段', BREACH: '破门', ENTER: '入室', CLEAR: '清房', DONE: '收尾', RESCUE: '救援'
};

function boot() {
  initView();
  parseQuery();
  startNewOperation(UI.preview ? (UI.preview.seed || 12345) : ((Date.now() ^ 0x5f3a) >>> 0));
  setupInput();
  requestAnimationFrame(loop);
}
function parseQuery() {
  const q = new URLSearchParams(location.search);
  if (q.get('shot')) {
    UI.preview = {
      shot: q.get('shot'), t: Number(q.get('t') || 20),
      zoom: Number(q.get('zoom') || 0), seed: Number(q.get('seed') || 0) || 0
    };
  }
}

/* ---------------- 规则池 ---------------- */
function loadPool() {
  try {
    const raw = localStorage.getItem('zs07-rule-pool');
    if (raw) { const arr = JSON.parse(raw); if (Array.isArray(arr) && arr.length) UI.pool = arr; }
  } catch { /* ignore */ }
  if (!UI.pool) UI.pool = ANOMALY_RULES.map(r => r.id);
}
function savePool() {
  try { localStorage.setItem('zs07-rule-pool', JSON.stringify(UI.pool)); } catch { /* ignore */ }
}
function applyPool() {
  const pool = ANOMALY_RULES.filter(r => UI.pool.includes(r.id));
  window.ANOMALY_POOL = pool.length ? pool : ANOMALY_RULES;
}
function renderPool() {
  const el = document.getElementById('poolWrap');
  if (!el) return;
  el.innerHTML = ANOMALY_RULES.map(r =>
    `<div class="pool-item ${UI.pool.includes(r.id) ? 'on' : ''}" data-id="${r.id}">${r.name}</div>`).join('')
    + `<div class="pool-hint">勾选可能出现的异常规则；改完点「换一栋楼」生效。全部取消时按全开处理。</div>`;
  el.querySelectorAll('.pool-item').forEach(item => item.onclick = () => {
    const id = item.dataset.id;
    if (UI.pool.includes(id)) UI.pool = UI.pool.filter(x => x !== id);
    else UI.pool = UI.pool.concat(id);
    savePool(); renderPool();
  });
}

/* ---------------- 新任务 ---------------- */
function startNewOperation(seed) {
  UI.seed = seed;
  if (!UI.pool) loadPool();
  applyPool();
  const m = newMission(seed);
  loadMission(m);
  V.decals = []; V.bodies2 = [];
  V.zoom = 1; V.follow = false; V.camX = null; V.camY = null;
  buildFloor();
  if (typeof initBodycams === 'function') initBodycams();
  buildMissionUI(m);
  UI.mode = 'brief'; V.hudMode = 'brief';
  document.getElementById('report').classList.add('hidden');
  document.getElementById('planPanel').classList.add('hidden');
  document.getElementById('hud').classList.add('dim');
  showBrief();
}

/* ---------------- 简报 ---------------- */
function showBrief() {
  const m = G.mission;
  const el = document.getElementById('brief');
  el.classList.remove('hidden');
  el.innerHTML = `
    <div class="dossier">
      <div class="dossier-corner tl"></div><div class="dossier-corner tr"></div>
      <div class="dossier-corner bl"></div><div class="dossier-corner br"></div>
      <div class="doc-head">
        <span class="doc-code">${m.code}</span>
        <span class="doc-site">${m.site}</span>
        <span class="doc-time">${m.timeStr}</span>
      </div>
      <h1 class="doc-title">${m.name}</h1>
      <div class="doc-threat"><i></i>威胁评估 · 持械 ${m.threats.gun} · 持刀 ${m.threats.knife} · 人质 ${m.threats.hostageGroup}${m.threats.monster ? ' · 异常实体 1' : ''}</div>
      <div class="doc-grid">
        <div class="doc-col">
          <h3>行动简报</h3>
          ${m.brief.map((b, i) => `<p class="brief-line"><span>0${i + 1}</span>${b}</p>`).join('')}
        </div>
        <div class="doc-col">
          <h3>目标</h3>
          <ul class="obj-brief">
            <li>清空建筑内全部敌对目标</li>
            <li>救援并控制所有人员</li>
            <li>提交完整行动记录</li>
          </ul>
          <h3>现场规则</h3>
          <div class="rule-list">
            ${m.rules.map(r => `<div class="rule"><b>${r[0]}</b><span>${r[1]}</span></div>`).join('')}
          </div>
        </div>
      </div>
      <div class="doc-roster">
        ${G.ops.map(o => `<div class="roster-item"><span class="r-code">${o.code}</span><span class="r-name">${o.name}</span><span class="r-role">${o.role}</span><span class="r-w">${o.weapon.short}</span></div>`).join('')}
      </div>
      <div class="pool-wrap" id="poolWrap"></div>
      <div class="doc-foot">
        <button class="btn-primary" id="btnPlan">进入战术规划 <kbd>ENTER</kbd></button>
        <button class="btn-ghost" id="btnReroll">换一栋楼</button>
        <span class="doc-note">ZERO SQUAD / 随机楼层 · AI 攻坚</span>
      </div>
    </div>`;
  document.getElementById('btnPlan').onclick = enterPlanning;
  document.getElementById('btnReroll').onclick = () => startNewOperation((Math.random() * 1e9) | 0);
  if (typeof loadPool === 'function') { if (!UI.pool) loadPool(); renderPool(); }
  if (UI.preview) {
    if (UI.preview.shot === 'brief') return;
    enterPlanning();
    if (UI.preview.shot !== 'plan') {
      document.getElementById('planPanel').classList.add('hidden');
      startOperation(0, 'arrest', 'auto', 'standard');
      UI.mode = 'run'; V.hudMode = 'run';
      V.insBottomExtra = 0;
      V.zoom = UI.preview.zoom || 1.5;
      V.follow = true;
      fitCamera();
      applyCamera();
      UI.fast = UI.preview.shot === 'report' ? 999 : UI.preview.t;
    }
  }
}

/* ---------------- 战术规划 ---------------- */
function enterPlanning() {
  document.getElementById('brief').classList.add('hidden');
  document.getElementById('hud').classList.remove('dim');
  document.getElementById('planPanel').classList.remove('hidden');
  UI.mode = 'plan'; V.hudMode = 'plan';
  G.paused = true;
  V.insBottomExtra = 300;
  V.zoom = UI.preview && UI.preview.zoom ? UI.preview.zoom : 0.92;
  V.follow = false;
  V.camX = G.mapW / 2; V.camY = G.mapH / 2;
  fitCamera();
  renderPlanPanel();
  refreshHud();
}
function renderPlanPanel() {
  const list = document.getElementById('entryList');
  list.innerHTML = G.building.entries.map((e, i) => `
    <button class="opt ${i === UI.entryIdx ? 'on' : ''}" data-i="${i}">
      <b>${e.name}</b><span>${i === 0 ? '主通道' : '侧翼通道'}</span>
    </button>`).join('');
  list.querySelectorAll('.opt').forEach(el => el.onclick = () => {
    UI.entryIdx = Number(el.dataset.i);
    renderPlanPanel();
  });
  document.getElementById('roeBtns').innerHTML = [['arrest', '控制优先'], ['clear', '清除优先']]
    .map(([v, t]) => `<button class="opt ${UI.roe === v ? 'on' : ''}" data-v="${v}">${t}</button>`).join('');
  document.querySelectorAll('#roeBtns .opt').forEach(el => el.onclick = () => { UI.roe = el.dataset.v; renderPlanPanel(); });
  document.getElementById('prefBtns').innerHTML = [['auto', '自动判断'], ['flash', '闪光突入'], ['c2', 'C2 破门'], ['quiet', '静默开门']]
    .map(([v, t]) => `<button class="opt ${UI.pref === v ? 'on' : ''}" data-v="${v}">${t}</button>`).join('');
  document.querySelectorAll('#prefBtns .opt').forEach(el => el.onclick = () => { UI.pref = el.dataset.v; renderPlanPanel(); });
  document.getElementById('diffBtns').innerHTML = Object.entries(DIFFICULTIES)
    .map(([v, d]) => `<button class="opt ${UI.diff === v ? 'on' : ''}" data-v="${v}"><b>${d.name}</b><span>${d.hint}</span></button>`).join('');
  document.querySelectorAll('#diffBtns .opt').forEach(el => el.onclick = () => { UI.diff = el.dataset.v; renderPlanPanel(); });
  document.getElementById('btnStartOp').onclick = () => {
    document.getElementById('planPanel').classList.add('hidden');
    startOperation(UI.entryIdx, UI.roe, UI.pref, UI.diff);
    UI.mode = 'run'; V.hudMode = 'run';
    V.insBottomExtra = 0;
    V.zoom = 1.5; V.follow = true;
    fitCamera();
    applyCamera();
  };
}

/* ---------------- 内部简报 / 目标档案 / 演练 ---------------- */
function fmtClock(t) {
  t = Math.max(0, t);
  const m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.floor((t * 10) % 10);
  return `T+${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}
const RULE_ICONS = ['⚠', '◈', '✚', '☠', '⌁', '▣'];

function buildMissionUI(m) {
  document.getElementById('missionCode').textContent = m.code;
  document.getElementById('missionName').textContent = m.site + ' · ' + m.name;
  // 目标档案
  const total = (m.threats.gun || 0) + (m.threats.knife || 0) + (m.threats.monster || 0);
  const lvl = Math.min(5, Math.max(2, Math.ceil(total / 2)));
  const roman = ['I', 'II', 'III', 'IV', 'V'][lvl - 1];
  const name = m.threats.monster ? '异常实体' : m.threats.hostageGroup ? '挟持人质事件' : '武装占领';
  document.getElementById('targetFile').innerHTML = `
    <div class="tfile">
      <div class="tf-head">
        <span>TARGET FILE // 目标档案</span>
        <span class="tf-level">威胁等级 ${roman}</span>
      </div>
      <div class="tf-name">${name}</div>
      <div class="tf-pips">${Array.from({ length: 5 }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>
      <div class="tf-rules">
        ${m.rules.map((r, i) => `
          <div class="tf-rule">
            <div class="tf-icon">${RULE_ICONS[i % RULE_ICONS.length]}</div>
            <div class="tf-body">
              <div class="tf-rule-label">RULE 0${i + 1}</div>
              <div class="tf-rule-title">${r[0]}</div>
              <div class="tf-rule-desc">${r[1]}</div>
            </div>
          </div>`).join('')}
      </div>
    </div>`;
}

/* ---------------- 主循环 ---------------- */
let lastTs = 0;
function loop(ts) {
  if (!lastTs) lastTs = ts;
  let dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (UI.preview && UI.fast > 0) {
    const DT = 0.025;
    const steps = Math.min(60 * 900, Math.ceil(UI.fast / DT));
    for (let i = 0; i < steps; i++) {
      if (G.over) break;
      stepSim(DT);
    }
    UI.fast = 0;
    G.paused = true;
    if (G.over) showReport();
  } else if (!G.paused && !G.over && G.started) {
    const n = SQ.speed || 1;
    for (let i = 0; i < n; i++) stepSim(dt);
    if (G.over) showReport();
  }
  drawFrame(dt);
  if (typeof syncBigCam === 'function') syncBigCam();
  updateHud(dt);
  requestAnimationFrame(loop);
}

/* ---------------- HUD ---------------- */
function updateHud(dt) {
  if (UI.mode === 'brief') return;
  UI.hudT += dt;
  document.getElementById('clock').textContent = fmtClock(G.time);
  document.getElementById('phaseTag').textContent = PHASE_TEXT[SQ.phase] || '待命';
  const pf = document.getElementById('pauseFlag');
  pf.textContent = G.over ? 'END' : G.paused ? 'PAUSED' : 'REC';
  pf.className = G.over ? 'paused' : G.paused ? 'paused' : 'live';
  const mode = document.getElementById('modeTag');
  let phase = PHASE_TEXT[SQ.phase] || '待命';
  if (SQ.phase === 'CLEAR' && SQ.room) phase = `清房 ${400 + SQ.room.id}`;
  if (SQ.phase === 'MOVE' && SQ.room) phase = `前往 ${400 + SQ.room.id}`;
  mode.textContent = G.paused ? '战术暂停' : `AI 执行中 · ${phase}`;
  mode.className = G.paused ? 'paused' : 'live';
  document.getElementById('speedTag').textContent = (SQ.speed || 1) + '×';
  updateSubtitle(dt);
  if (UI.hudT < 0.1) return;
  UI.hudT = 0;
  updateMeters();

  const box = document.getElementById('opList');
  box.innerHTML = G.ops.map((o, i) => {
    const hpP = Math.round(clamp(o.hp / o.maxHp, 0, 1) * 100);
    let st = '戒备', cls = '';
    if (!o.alive) { st = '阵亡'; cls = 'dead'; }
    else if (o.downed) { st = '倒地 ' + Math.ceil(o.bleed) + 's'; cls = 'downed'; }
    else if (o.aimTarget) { st = '交火'; cls = 'combat'; }
    else if (o.reloading) st = '换弹';
    else if (o.task) st = o.task.type === 'revive' ? '救援中' : o.task.type === 'detain' ? '拘捕中' : o.task.type === 'move' ? '移动' : '执行';
    else if (o.state === 'HOLD') st = (SQ.phase === 'STACK' ? '门口就位' : '戒备');
    const ammo = o.reloading ? 'RELOAD' : (o.ammo + '/' + o.mag);
    return `<div class="opcard ${cls}">
      <div class="op-avatar" style="--ac:${opColor(o)}"><span>A${i + 1}</span></div>
      <div class="op-main">
        <div class="op-row"><span class="op-idx">A${i + 1}</span><b>${o.name}</b><i>${o.role}</i><em>${st}</em></div>
        <div class="bar"><div style="width:${hpP}%"></div></div>
        <div class="op-meta"><span class="ammo">${o.weapon.short} ${ammo}</span>
        <span class="gadget ${o.lightOn ? 'on' : ''}">${o.lightOn ? '灯 ON' : '灯 OFF'}</span></div>
      </div></div>`;
  }).join('');

  const hostiles = G.enemies.filter(e => e.alive && !e.wounded && !e.detained).length;
  const secured = G.hostages.filter(h => h.secured).length;
  const totalH = G.hostages.length;
  const cleared = G.rooms.filter(r => r.cleared).length;
  const items = (G.counters || []).map(c => {
    const icon = c.state === 'done' ? '✓' : c.state === 'fail' ? '✕' : c.state === 'doing' ? '▸' : '·';
    const label = c.state === 'done' ? '已破解' : c.state === 'fail' ? '破解失败' : c.hint;
    return `<div class="drill-row ${c.state}"><span class="drill-check">${icon}</span><b>${c.name}</b><em>${label}</em></div>`;
  }).join('');
  const cs = (typeof counterSummary === 'function') ? counterSummary() : { done: 0, total: 0 };
  const taken = (G.intel || []).filter(i => i.taken).length;
  document.getElementById('drill').innerHTML = items
    + `<div class="drill-phase">阶段 · ${PHASE_TEXT[SQ.phase] || '待命'} · 破解 ${cs.done}/${cs.total} · 情报 ${taken}/${(G.intel || []).length}</div>`;

  if (G.log.length !== UI.lastLog) {
    UI.lastLog = G.log.length;
    const lg = document.getElementById('log');
    lg.innerHTML = G.log.slice(-50).map(l => `<div class="logline ${l.cls}"><span>${l.t}</span>${l.text}</div>`).join('');
    lg.scrollTop = lg.scrollHeight;
  }
}
/* ---------------- 语音播报（浏览器 TTS） ---------------- */
const Voice = {
  on: false, zh: null, last: 0, queue: [],
  pickVoice() {
    try {
      const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
      this.zh = vs.find(v => /zh[-_]?CN|中文|Chinese/i.test(v.lang + ' ' + v.name)) || vs[0] || null;
    } catch { this.zh = null; }
  },
  speak(text) {
    if (!this.on || !window.speechSynthesis) return;
    const now = performance.now();
    if (now - this.last < 350) return;
    this.last = now;
    try {
      const u = new SpeechSynthesisUtterance(text.replace(/[·。，、]/g, ' '));
      if (!this.zh) this.pickVoice();
      if (this.zh) u.voice = this.zh;
      u.lang = 'zh-CN'; u.rate = 1.08; u.pitch = 0.95; u.volume = 1;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { /* ignore */ }
  },
  toggle() {
    this.on = !this.on;
    if (this.on) { this.pickVoice(); this.speak('语音播报已开启'); }
    else { try { speechSynthesis.cancel() } catch {} }
    const b = document.getElementById('btnVoice');
    if (b) b.textContent = '语音：' + (this.on ? '开' : '关');
    return this.on;
  }
};

function refreshHud() { UI.hudT = 1; }

/* ---------------- 状态条 / 已清除 ---------------- */
function segs(pct) {
  const n = 8, on = Math.round(clamp(pct, 0, 100) / 100 * n);
  let out = '';
  for (let i = 0; i < n; i++) out += `<b class="${i < on ? 'on' : ''}"></b>`;
  return out;
}
function updateMeters() {
  const alive = G.ops.filter(o => o.alive && !o.downed);
  const sq = alive.length;
  const active = G.enemies.filter(e => e.alive && !e.wounded && !e.detained).length;
  const total = Math.max(1, G.enemies.length);
  let spread = 0;
  for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
    spread = Math.max(spread, Math.hypot(alive[i].x - alive[j].x, alive[i].y - alive[j].y));
  }
  const link = clamp(100 - spread * 4, 0, 100);
  const c = squadCentroid();
  let nearest = 99;
  for (const e of G.enemies) if (e.alive && !e.detained) nearest = Math.min(nearest, Math.hypot(e.x - c.x, e.y - c.y));
  const signal = clamp(100 - nearest * 3.2, 0, 100);
  document.getElementById('statusStrip').innerHTML = `
    <div class="ss-group squad"><i></i>SQUAD<em>${sq}/4</em><div class="ss-bars">${segs(sq / 4 * 100)}</div></div>
    <div class="ss-group threat"><i></i>THREAT<em>${active}/${total}</em><div class="ss-bars">${segs(active / total * 100)}</div></div>
    <div class="ss-group link"><i></i>LINK<em>${Math.round(link)}%</em><div class="ss-bars">${segs(link)}</div></div>
    <div class="ss-group signal"><i></i>SIGNAL<em>${Math.round(signal)}%</em><div class="ss-bars">${segs(signal)}</div></div>`;
  document.getElementById('cleared').innerHTML = `<span>已清除</span><b>${G.stats.kills + (G.stats.detained || 0)}</b>`;
}

/* ---------------- 底部字幕 ---------------- */
function updateSubtitle(dt) {
  UI.subT = (UI.subT || 0) + dt;
  const el = document.getElementById('subtitle');
  const talk = [...G.log].reverse().find(l => l.cls === 'talk');
  if (!talk) { el.classList.add('off'); return; }
  const text = talk.text;
  if (text !== UI.subKey) {
    UI.subKey = text; UI.subT = 0;
    const idx = text.indexOf('：');
    const who = idx >= 0 ? text.slice(0, idx) : '';
    const say = idx >= 0 ? text.slice(idx + 1) : text;
    const hl = say.replace(/(门口|镜检|C2|闪光|人质|安全|倒地|换弹|掩护|进|撤|上|安全)/g, '<em>$1</em>');
    el.innerHTML = `${who ? `<span class="who">${who}</span>` : ''}<span class="say">${hl}</span>`;
    el.classList.remove('off');
    if (typeof Voice !== 'undefined') Voice.speak((who ? who + '：' : '') + say);
  }
  if (UI.subT > 6 || !G.started) el.classList.add('off');
  else el.classList.remove('off');
}
function opColor(o) {
  return o.code === 'LEAD' ? '#f2a01d' : o.code === 'SHIELD' ? '#66b6ff' : o.code === 'BREACH' ? '#ffd166' : '#7dffb0';
}

/* ---------------- 结算 ---------------- */
function showReport() {
  UI.mode = 'report'; V.hudMode = 'report';
  const r = G.result || {};
  const m = G.mission;
  document.title = `RESULT win=${!!r.win} grade=${r.grade} kills=${r.kills}/${r.total} losses=${r.losses} downed=${r.downed} shots=${r.shots} acc=${r.acc}`;
  const el = document.getElementById('report');
  el.classList.remove('hidden');
  const lines = [
    `清除敌对 ${r.kills}/${r.total}`,
    `行动用时 ${fmtTime(r.time)}`,
    `小队损失 ${r.losses} 人 · 倒地 ${r.downed} 人`,
    `人质 ${r.hostages}/${r.hostageTotal} 存活 · 已控制 ${r.secured}`,
    `射击 ${r.shots} 发 · 命中 ${r.hits} · 命中率 ${r.acc}%`,
    `击毙 ${r.kills} · 拘捕 ${r.detained ?? 0} · 致残 ${r.wounded ?? 0}`,
    `规则破解 ${r.counters ? r.counters.done : 0}/${r.counters ? r.counters.total : 0}` + (r.counters && r.counters.failed ? ` · 失败 ${r.counters.failed}` : '')
  ];
  el.innerHTML = `
    <div class="report-card">
      <div class="report-head">
        <span class="rep-code">${m.code} · 结案</span>
        <span class="rep-verdict ${r.win ? 'ok' : 'bad'}">${r.win ? '处置完成' : '行动失败'}</span>
      </div>
      <div class="report-body">
        <div class="grade-box">
          <div class="grade ${r.grade}">${r.grade}</div>
          <div class="grade-label">综合评级</div>
          <div class="grade-score">评分 ${r.score ?? 0}</div>
        </div>
        <div class="report-lines">${lines.map(l => `<div class="rep-line">${l}</div>`).join('')}</div>
      </div>
      <div class="report-note">${r.win
        ? '指挥批注：干净利落。叠人、镜检、破门节奏没有乱，继续保持。'
        : '指挥批注：把录像调出来复盘。人质和队员的命都只有一次。'}</div>
      <div class="report-foot">
        <button class="btn-primary" id="btnAgain">同一栋楼再来</button>
        <button class="btn-ghost" id="btnReportNew">换一栋楼</button>
      </div>
    </div>`;
  document.getElementById('btnAgain').onclick = () => startNewOperation(UI.seed);
  document.getElementById('btnReportNew').onclick = () => startNewOperation((Math.random() * 1e9) | 0);
}

/* ---------------- 输入 ---------------- */
function setupInput() {
  const cv = V.canvas;
  cv.addEventListener('mousemove', e => {
    const r = cv.getBoundingClientRect();
    V.hover = screenToWorld(e.clientX - r.left, e.clientY - r.top);
  });
  cv.addEventListener('mouseleave', () => { V.hover = null; });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    setZoom(V.zoom * (e.deltaY > 0 ? 0.88 : 1.14), e.clientX - r.left, e.clientY - r.top);
    V.follow = false;
  }, { passive: false });
  let panning = null;
  cv.addEventListener('mousedown', e => {
    if (e.button === 1) { panning = { x: e.clientX, y: e.clientY, cx: V.camX, cy: V.camY }; e.preventDefault(); }
    if (e.button === 0 && UI.mode === 'plan') {
      // 点击突入点
      const r = cv.getBoundingClientRect();
      const w = screenToWorld(e.clientX - r.left, e.clientY - r.top);
      G.building.entries.forEach((en, i) => {
        if (Math.hypot(en.x - w.x, en.y - w.y) < 1.6) { UI.entryIdx = i; renderPlanPanel(); }
      });
    }
  });
  window.addEventListener('mousemove', e => {
    if (!panning) return;
    V.camX = panning.cx - (e.clientX - panning.x) / (TILE * V.scale);
    V.camY = panning.cy - (e.clientY - panning.y) / (TILE * V.scale);
    V.follow = false;
    applyCamera();
  });
  window.addEventListener('mouseup', () => { panning = null; });
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (UI.mode === 'brief') {
      if (e.key === 'Enter') enterPlanning();
      if (k === 'r') startNewOperation((Math.random() * 1e9) | 0);
      return;
    }
    if (UI.mode === 'report') {
      if (k === 'r') document.getElementById('btnAgain').click();
      if (k === 'n') document.getElementById('btnReportNew').click();
      return;
    }
    if (e.code === 'Space') { e.preventDefault(); if (G.started) G.paused = !G.paused; }
    else if (k === 'c') { V.follow = true; V.zoom = Math.max(1.4, V.zoom); applyCamera(); }
    else if (k === '1') setSpeed(1);
    else if (k === '2') setSpeed(2);
    else if (k === '3') setSpeed(4);
    else if (k === 'r') startNewOperation(UI.seed);
    else if (k === 'n') startNewOperation((Math.random() * 1e9) | 0);
    else if (k === 'b') {
      V.bigCam = V.bigCam >= 3 ? -1 : V.bigCam + 1;
      if (typeof syncBigCam === 'function') syncBigCam();
    }
    else if (e.key === 'Escape') { V.bigCam = -1; if (typeof syncBigCam === 'function') syncBigCam(); }
    else if (e.key === 'Enter' && UI.mode === 'plan') document.getElementById('btnStartOp').click();
  });
  document.getElementById('btnPause').onclick = () => { if (G.started) G.paused = !G.paused; };
  document.getElementById('btnS1').onclick = () => setSpeed(1);
  document.getElementById('btnS2').onclick = () => setSpeed(2);
  document.getElementById('btnS4').onclick = () => setSpeed(4);
  document.getElementById('btnRecenter').onclick = () => { V.follow = true; V.zoom = Math.max(1.4, V.zoom); applyCamera(); };
  document.getElementById('btnVoice').onclick = () => Voice.toggle();
  document.getElementById('btnRoeMode').onclick = () => {
    G.finishWounded = !G.finishWounded;
    document.getElementById('btnRoeMode').textContent = '倒地目标：' + (G.finishWounded ? '补枪' : '拘捕');
    pushLog(`指挥：倒地目标处置 → ${G.finishWounded ? '补枪' : '拘捕'}。`, 'hint');
  };
  document.getElementById('btnRestart').onclick = () => startNewOperation(UI.seed);
  document.getElementById('btnNewMap').onclick = () => startNewOperation((Math.random() * 1e9) | 0);
}

window.addEventListener('load', boot);
