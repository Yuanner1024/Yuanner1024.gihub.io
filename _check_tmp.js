
var CONFIG = { SUPABASE_URL: "", SUPABASE_KEY: "" };

var $ = function (s, r) { return (r || document).querySelector(s); };
var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

function toast(msg) {
  var t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(function () { t.classList.remove('show'); }, 2000);
}
function pad(n) { return (n < 10 ? '0' : '') + n; }
function todayKey() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function addDaysKey(key, n) {
  var d = new Date(key + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
/* 时间精确到分钟：12月6日 15:23 */
function fmtMin(iso) {
  if (!iso) return '—';
  var t = new Date(iso);
  if (isNaN(t.getTime())) return '—';
  return (t.getMonth() + 1) + '月' + t.getDate() + '日 ' + pad(t.getHours()) + ':' + pad(t.getMinutes());
}
function fmtTime(iso) {
  if (!iso) return '—';
  var t = new Date(iso);
  if (isNaN(t.getTime())) return '—';
  var d = Date.now() - t.getTime();
  if (d < 0) d = 0;
  if (d < 60000) return '刚刚';
  if (d < 3600000) return Math.floor(d / 60000) + ' 分钟前';
  if (d < 86400000) return Math.floor(d / 3600000) + ' 小时前';
  if (d < 86400000 * 7) return Math.floor(d / 86400000) + ' 天前';
  return (t.getMonth() + 1) + '月' + t.getDate() + '日';
}
function fmtDate(iso) {
  var t = new Date(iso);
  if (isNaN(t.getTime())) return '';
  return (t.getMonth() + 1) + '月' + t.getDate() + '日';
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ---------------- 存储 ---------------- */
var LS = { id: 'chi_id', cfg: 'chi_cfg', local: 'chi_local_v3', anniv: 'chi_anniv', name: 'chi_myname' };
/* 在一起的日子是写死的，不给用户改 */
var ANNIV_FIXED = '2024-02-28';
var TABLES = ['status', 'days', 'cycles', 'quests', 'items', 'redemptions', 'wallet'];

function getMe() { return localStorage.getItem(LS.id) || ''; }
function setMe(v) { localStorage.setItem(LS.id, v); }
function otherOf(id) { return id === 'b' ? 'a' : 'b'; }

function autoPickIdentity(data, myName) {
  var rows = (data && data.status) || [];
  var byName = '';
  rows.forEach(function (row) {
    if (row && row.name && row.name === myName) byName = row.owner;
  });
  if (byName === 'a' || byName === 'b') return byName;

  var used = { a: false, b: false };
  rows.forEach(function (row) {
    if (row && row.name && (row.owner === 'a' || row.owner === 'b')) used[row.owner] = true;
  });
  if (!used.a) return 'a';
  if (!used.b) return 'b';
  return 'a';
}

function reconcileIdentity(data) {
  if (!state.me || !data) return;
  var remoteMine = null;
  (data.status || []).forEach(function (row) {
    if (row && row.owner === state.me) remoteMine = row;
  });
  var localName = localStorage.getItem(LS.name) || '';
  if (!remoteMine || !remoteMine.name || !localName || remoteMine.name === localName) return;

  var other = otherOf(state.me);
  var otherName = '';
  (data.status || []).forEach(function (row) {
    if (row && row.owner === other && row.name) otherName = row.name;
  });
  if (otherName) return;

  setMe(other);
  state.me = other;
}

function cloudCfg() {
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS.cfg) || '{}'); } catch (e) { saved = {}; }
  return {
    url: (saved.url || CONFIG.SUPABASE_URL || '').replace(/\/+$/, ''),
    key: saved.key || CONFIG.SUPABASE_KEY || ''
  };
}
function cloudOn() { var c = cloudCfg(); return !!(c.url && c.key); }

function emptyDB() { var d = {}; TABLES.forEach(function (t) { d[t] = []; }); return d; }
function localData() {
  var raw = localStorage.getItem(LS.local);
  if (!raw) return emptyDB();
  try {
    var d = JSON.parse(raw), base = emptyDB();
    TABLES.forEach(function (t) { base[t] = d[t] || []; });
    return base;
  } catch (e) { return emptyDB(); }
}
function localSave(d) { localStorage.setItem(LS.local, JSON.stringify(d)); }

function api(path, opts) {
  opts = opts || {};
  var c = cloudCfg();
  if (!c.url || !c.key) return Promise.reject(new Error('NO_CLOUD'));
  var headers = Object.assign({
    'apikey': c.key, 'Authorization': 'Bearer ' + c.key, 'Content-Type': 'application/json'
  }, opts.headers || {});
  return fetch(c.url + '/rest/v1/' + path, {
    method: opts.method || 'GET',
    headers: headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined
  }).then(function (res) {
    return res.text().then(function (txt) {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + txt);
      return txt ? JSON.parse(txt) : null;
    });
  });
}

function loadAll() {
  if (cloudOn()) {
    return Promise.all(TABLES.map(function (t) {
      return api(t + '?select=*').catch(function () { return []; });
    })).then(function (rows) {
      var d = {};
      TABLES.forEach(function (t, i) { d[t] = rows[i] || []; });
      return d;
    });
  }
  return Promise.resolve(localData());
}

function insert(table, row) {
  if (cloudOn()) {
    return api(table, { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: [row] });
  }
  var d = localData();
  row.id = Date.now() + Math.floor(Math.random() * 1000);
  d[table].unshift(row);
  localSave(d);
  return Promise.resolve([row]);
}
function upsert(table, row, conflict) {
  if (cloudOn()) {
    return api(table + '?on_conflict=' + conflict, {
      method: 'POST',
      headers: { 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: [row]
    });
  }
  var d = localData();
  var i = -1;
  for (var k = 0; k < d[table].length; k++) {
    var r = d[table][k];
    var match = true;
    conflict.split(',').forEach(function (f) { if (String(r[f]) !== String(row[f])) match = false; });
    if (match) { i = k; break; }
  }
  if (i >= 0) d[table][i] = Object.assign({}, d[table][i], row);
  else d[table].push(row);
  localSave(d);
  return Promise.resolve([row]);
}
function patchRow(table, id, patch) {
  if (cloudOn()) {
    return api(table + '?id=eq.' + encodeURIComponent(id), {
      method: 'PATCH', headers: { 'Prefer': 'return=representation' }, body: patch
    });
  }
  var d = localData();
  d[table] = d[table].map(function (r) {
    return String(r.id) === String(id) ? Object.assign({}, r, patch) : r;
  });
  localSave(d);
  return Promise.resolve();
}
function deleteRow(table, id) {
  if (cloudOn()) return api(table + '?id=eq.' + encodeURIComponent(id), { method: 'DELETE' });
  var d = localData();
  d[table] = d[table].filter(function (r) { return String(r.id) !== String(id); });
  localSave(d);
  return Promise.resolve();
}

/* ---------------- 状态 ---------------- */
var state = {
  me: '', view: 'home', calY: 0, calM: 0,
  dayKey: '', mood: '', traceMode: 'tip', traceQuest: null,
  data: emptyDB(), loading: false, gateReady: false
};

function statusOf(owner) {
  var l = state.data.status || [];
  for (var i = 0; i < l.length; i++) if (l[i].owner === owner) return l[i];
  return null;
}
function nameOf(owner) {
  var s = statusOf(owner);
  if (s && s.name) return s.name;
  if (owner === getMe() && localStorage.getItem(LS.name)) return localStorage.getItem(LS.name);
  return owner === state.me ? '我' : 'TA';
}
function dayOf(owner, key) {
  var l = state.data.days || [];
  for (var i = 0; i < l.length; i++) if (l[i].owner === owner && l[i].date === key) return l[i];
  return null;
}
function walletOf(uid) {
  var l = state.data.wallet || [];
  for (var i = 0; i < l.length; i++) if (l[i].owner === uid) return l[i];
  return null;
}
function balanceOf(uid) { var w = walletOf(uid); return w ? Number(w.balance || 0) : 0; }
function tokensOf(uid) { var w = walletOf(uid); return w ? Number(w.tokens || 0) : 0; }
function traceOf(uid) { var w = walletOf(uid); return w ? Number(w.trace || 0) : 0; }

function ensureWallet() {
  if (!state.me || walletOf(state.me)) return Promise.resolve();
  var row = { owner: state.me, balance: 520, tokens: 3, trace: 0, updated_at: new Date().toISOString() };
  return insert('wallet', row).then(function (res) {
    var saved = (res && res[0]) ? res[0] : row;
    state.data.wallet = (state.data.wallet || []).filter(function (w) { return w.owner !== state.me; });
    state.data.wallet.push(saved);
  }).catch(function () {});
}

function saveWallet(uid, patch) {
  var w = walletOf(uid) || {};
  var row = {
    owner: uid,
    balance: w.balance == null ? 0 : Number(w.balance),
    tokens: w.tokens == null ? 0 : Number(w.tokens),
    trace: w.trace == null ? 0 : Number(w.trace),
    updated_at: new Date().toISOString()
  };
  Object.assign(row, patch);
  var idx = -1;
  for (var k = 0; k < state.data.wallet.length; k++) if (state.data.wallet[k].owner === uid) idx = k;
  if (idx >= 0) state.data.wallet[idx] = Object.assign({}, state.data.wallet[idx], row);
  else state.data.wallet.push(row);
  return upsert('wallet', row, 'owner');
}

/* ---------------- 渲染：顶栏 & 角色 ---------------- */
var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function annivDays() {
  var a = ANNIV_FIXED;
  if (!a) return 0;
  var st = new Date(a + 'T00:00:00');
  if (isNaN(st.getTime())) return 0;
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var days = Math.floor((today - st) / 86400000) + 1;
  return days > 0 ? days : 0;
}

/* 纪念日清单：日历时设置的会存在 chi_annivs，再并上恋爱周年 */
function annivList() {
  var out = [];
  try {
    var raw = JSON.parse(localStorage.getItem('chi_annivs') || '[]');
    if (Array.isArray(raw)) out = raw.slice();
  } catch (e) {}
  var a = ANNIV_FIXED;
  if (a) {
    var st = new Date(a + 'T00:00:00');
    if (!isNaN(st.getTime())) out.push({ name: '恋爱周年', month: st.getMonth() + 1, day: st.getDate() });
  }
  return out;
}

function nextAnniv() {
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var best = null;
  annivList().forEach(function (it) {
    if (!it) return;
    var m = Number(it.month || it.m || 0), d = Number(it.day || it.d || 0);
    if (!m || !d) {
      var p = String(it.date || '').split('-').map(Number);
      if (p.length === 3) { m = p[1]; d = p[2]; }
      else if (p.length === 2) { m = p[0]; d = p[1]; }
    }
    if (!m || !d) return;
    var t = new Date(today.getFullYear(), m - 1, d);
    if (t.getTime() < today.getTime()) t = new Date(today.getFullYear() + 1, m - 1, d);
    var left = Math.round((t - today) / 86400000);
    if (!best || left < best.left) best = { name: it.name || '纪念日', left: left };
  });
  return best;
}

function renderHeader() {
  var d = new Date();
  $('#dateLabel').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WEEK[d.getDay()];
  var days = annivDays();
  if (days) {
    $('#daysBox').hidden = false;
    $('#daysText').textContent = '我们的第 ' + days + ' 天';
  } else $('#daysBox').hidden = true;
}

/* 我给对方起的备注，只有自己看得到；按"谁在看"分开存，换角色不会串 */
function remarkKey() { return 'chi_remark_' + (state.me || 'x'); }
function remarkOf() {
  var k = remarkKey();
  var v = localStorage.getItem(k);
  if (v == null) {
    var legacy = localStorage.getItem('chi_remark');
    if (legacy) { localStorage.setItem(k, legacy); localStorage.removeItem('chi_remark'); return legacy; }
    return '';
  }
  return v;
}
function setRemark(v) {
  var k = remarkKey();
  if (v) localStorage.setItem(k, v);
  else localStorage.removeItem(k);
}
function nickOf(owner) {
  if (state.me && owner === otherOf(state.me)) {
    var r = remarkOf();
    if (r) return r;
  }
  return nameOf(owner);
}

function renderPair() {
  ['a', 'b'].forEach(function (owner) {
    var card = $('.who[data-owner="' + owner + '"]');
    if (!card) return;
    var s = statusOf(owner);
    $('[data-name="' + owner + '"]').textContent = nameOf(owner);
    var tx = $('[data-text="' + owner + '"]');
    if (s && s.text) tx.textContent = s.text;
    else tx.textContent = owner === state.me ? '我在干什么！' : 'TA在干什么T T！';
    $('[data-time="' + owner + '"]').textContent = (s && s.updated_at) ? fmtTime(s.updated_at) : '—';

    var img = $('[data-ava="' + owner + '"]');
    var ph = $('[data-ph="' + owner + '"]');
    var av = (s && s.avatar) ? s.avatar : localStorage.getItem('chi_ava_' + owner);
    if (av) { img.src = av; img.hidden = false; ph.hidden = true; }
    else { img.hidden = true; img.removeAttribute('src'); ph.hidden = false; }

    card.classList.toggle('is-me', owner === state.me);
    card.style.order = owner === state.me ? '1' : '2';
  });
}

function treasureBox() {
  var box = 0;
  (state.data.quests || []).forEach(function (q) {
    if (q.status === 'open' || q.status === 'submitted' || q.status === 'cut_pending') {
      box += Number(q.reward || 0);
    }
  });
  return box;
}

var BAG_ITEMS = [
  { key: 'token', name: '委托令', unit: '枚', desc: '发布委托要消耗 1 枚' },
  { key: 'trace', name: '追溯令', unit: '枚', desc: '超过一小时再追溯' }
];

function renderBag() {
  var me = state.me;
  $('#bagBalance').textContent = balanceOf(me);
  if ($('#treasureNum')) $('#treasureNum').textContent = treasureBox();

  var owned = (state.data.redemptions || []).filter(function (r) { return r.buyer === me; });
  var cnt = {}, pic = {}, order = [];
  owned.forEach(function (r) {
    var k = String(r.item_name || '物件');
    if (cnt[k] == null) { cnt[k] = 0; order.push(k); }
    cnt[k]++;
    if (!pic[k] && r.photo) pic[k] = r.photo;
  });
  /* 早先兑换的没有存图，用商店里同名道具的图补上 */
  order.forEach(function (k) {
    if (pic[k]) return;
    var it = (state.data.items || []).filter(function (x) { return x.name === k && x.photo; })[0];
    if (it) pic[k] = it.photo;
  });

  var h = '';
  BAG_ITEMS.forEach(function (g) {
    var n = g.key === 'token' ? tokensOf(me) : traceOf(me);
    h += '<div class="bag-cell">' +
      '<div class="img-slot">图</div>' +
      '<div class="bag-name">' + esc(g.name) + '</div>' +
      '<div class="bag-num">' + n + '<i>' + g.unit + '</i></div>' +
    '</div>';
  });
  order.forEach(function (k) {
    h += '<div class="bag-cell">' +
      (pic[k]
        ? '<div class="shop-thumb"><img src="' + pic[k] + '" alt="" /></div>'
        : '<div class="img-slot">图</div>') +
      '<div class="bag-name">' + esc(k) + '</div>' +
      '<div class="bag-num">' + cnt[k] + '<i>个</i></div>' +
    '</div>';
  });
  $('#bagItems').innerHTML = h;
}

function renderUs() {
  var days = annivDays();
  var big = $('#usDaysBig');
  if (days) {
    big.innerHTML = '我们的第 <em>' + days + '</em> 天';
  } else {
    big.innerHTML = '<span style="font-size:19px;letter-spacing:.06em">还没填纪念日</span>';
  }

  var a = ANNIV_FIXED;
  if (a) {
    var st = new Date(a + 'T00:00:00');
    $('#usDaysSub').textContent = st.getFullYear() + '年' + (st.getMonth() + 1) + '月' + st.getDate() + '日开始恋爱';
  }

  var nx = nextAnniv();
  $('#usDaysLeft').textContent = nx
    ? (nx.left === 0 ? '就是今天 · ' + nx.name : '还有 ' + nx.left + ' 天 · ' + nx.name)
    : '—';

  ['a', 'b'].forEach(function (owner) {
    var card = $('.us-card[data-uscard="' + owner + '"]');
    if (card) card.style.order = owner === state.me ? '1' : '2';
    var s = statusOf(owner);
    var nick = nickOf(owner), real = nameOf(owner);
    $('[data-nick="' + owner + '"]').textContent = nick;
    var realEl = $('[data-real="' + owner + '"]');
    if (nick !== real) realEl.textContent = real;
    else realEl.textContent = owner === state.me ? '我' : '';
    $('[data-usst="' + owner + '"]').textContent = (s && s.text) ? s.text : '还没写状态';

    var img = $('[data-ava-us="' + owner + '"]');
    var ph = $('[data-ph-us="' + owner + '"]');
    var av = (s && s.avatar) ? s.avatar : localStorage.getItem('chi_ava_' + owner);
    if (av) { img.src = av; img.hidden = false; ph.hidden = true; }
    else { img.hidden = true; img.removeAttribute('src'); ph.hidden = false; }
  });
}

/* ---------------- 渲染：委托 ---------------- */
function traceWindow(q) {
  if (!q.done_at) return false;
  return Date.now() - new Date(q.done_at).getTime() < 3600 * 1000;
}

function renderQuests() {
  var me = state.me;
  var qs = (state.data.quests || []).slice();

  var toReview = qs.filter(function (q) { return q.from_user === me && q.status === 'submitted'; });
  var cutReview = qs.filter(function (q) { return q.to_user === me && q.status === 'cut_pending'; });
  var waiting = qs.filter(function (q) { return q.to_user === me && q.status === 'submitted'; });
  var myTodo = qs.filter(function (q) { return q.to_user === me && q.status === 'open'; });
  var mySent = qs.filter(function (q) { return q.from_user === me && q.status === 'open'; });
  var myCutSent = qs.filter(function (q) { return q.from_user === me && q.status === 'cut_pending'; });
  var doneList = qs.filter(function (q) {
    return q.status === 'done' && (q.to_user === me || q.from_user === me);
  }).sort(function (a, b) { return new Date(b.done_at || 0) - new Date(a.done_at || 0); });

  var html = '';

  if (cutReview.length) {
    html += '<div class="sec-head"><div class="sec-title">对方想克扣<i>同意或拒绝</i></div></div>';
    cutReview.forEach(function (q) { html += questCard(q, 'cutReview'); });
  }

  if (toReview.length) {
    html += '<div class="sec-head"><div class="sec-title">等你审核<i>' + toReview.length + ' 个</i></div></div>';
    toReview.forEach(function (q) { html += questCard(q, 'review'); });
  }

  if (waiting.length) {
    html += '<div class="sec-head"><div class="sec-title">等对方审核<i>我交的工</i></div></div>';
    waiting.forEach(function (q) { html += questCard(q, 'waiting'); });
  }

  html += '<div class="sec-head"><div class="sec-title">委托板<i>有 ' + myTodo.length + ' 个待完成</i></div></div>';
  if (!myTodo.length) html += '<div class="empty">暂时没有 TA 派来的活</div>';
  myTodo.forEach(function (q) { html += questCard(q, 'todo'); });

  if (myCutSent.length) {
    html += '<div class="sec-head"><div class="sec-title">克扣待同意<i>等 TA 点头</i></div></div>';
    myCutSent.forEach(function (q) { html += questCard(q, 'cutsent'); });
  }

  if (mySent.length) {
    html += '<div class="sec-head"><div class="sec-title">我的委托<i>等待勇士中！</i></div></div>';
    mySent.forEach(function (q) { html += questCard(q, 'sent'); });
  }

  if (doneList.length) {
    html += '<div class="sec-head"><div class="sec-title">已完成<i>审核后一小时内可追溯</i></div></div>';
    doneList.slice(0, 10).forEach(function (q) { html += questCard(q, 'done'); });
  }

  $('#questList').innerHTML = html;

  $$('#questList [data-act]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.dataset.id, act = b.dataset.act;
      if (act === 'finish') finishQuest(id);
      if (act === 'approve') approveQuest(id);
      if (act === 'reject') rejectQuest(id);
      if (act === 'trace') openTrace(id);
      if (act === 'acceptcut') acceptCut(id);
      if (act === 'refusecut') refuseCut(id);
    });
  });
}

function questCard(q, mode) {
  var me = state.me;
  var lv = Number(q.level || 5);
  var price = '<div class="q-price">奖励：' + Number(q.reward || 0) + ' 赞赏</div>';
  var cls = 'q', btn = '', meta = '', extra = '';

  if (mode === 'review') {
    cls += ' urgent';
    meta = esc(nickOf(q.to_user)) + ' 已交工 · ' + fmtMin(q.submitted_at || q.created_at);
    btn = '<button class="mini main" data-act="approve" data-id="' + q.id + '" type="button">通过</button>' +
          '<button class="mini ghost" data-act="reject" data-id="' + q.id + '" type="button">打回</button>';
  } else if (mode === 'waiting') {
    meta = '等待勇士中！· ' + fmtMin(q.submitted_at || q.created_at);
  } else if (mode === 'todo') {
    meta = '来自 ' + esc(nickOf(q.from_user)) + ' · ' + fmtMin(q.created_at);
    btn = '<button class="mini wood" data-act="finish" data-id="' + q.id + '" type="button">做完了</button>';
  } else if (mode === 'sent') {
    meta = '等待勇士中！· ' + fmtMin(q.created_at);
  } else if (mode === 'cutsent') {
    meta = '等 ' + esc(nickOf(q.to_user)) + ' 同意 · 原报酬 ' + q.reward + ' 赞赏';
    extra = '<div class="reason">想扣 ' + q.cut_amount + ' 赞赏：' + esc(q.cut_reason || '') + '</div>';
  } else if (mode === 'done') {
    cls += ' muted';
    var mine = q.from_user === me;
    var win = traceWindow(q);
    meta = (mine ? '给了 ' + esc(nickOf(q.to_user)) : '来自 ' + esc(nickOf(q.from_user))) +
      ' · ' + fmtMin(q.done_at || q.created_at);
    if (mine) {
      btn = '<button class="mini ghost" data-act="trace" data-id="' + q.id + '" type="button">' +
        (win ? '追溯' : '追溯（需令）') + '</button>';
    }
    if (Number(q.cut_amount) > 0) {
      extra = '<div class="reason">已克扣 ' + q.cut_amount + ' 赞赏：' + esc(q.cut_reason || '') + '</div>';
    } else if (Number(q.tip) > 0) {
      extra = '<div class="reason" style="background:#EDF3E7;color:#5C7A4E">追加小费 ' + q.tip + ' 赞赏</div>';
    }
  } else if (mode === 'cutReview') {
    cls += ' urgent';
    meta = '来自 ' + esc(nickOf(q.from_user)) + ' · 原报酬 ' + q.reward + ' 赞赏';
    extra = '<div class="reason">想扣你 ' + q.cut_amount + ' 赞赏：' + esc(q.cut_reason || '') + '</div>';
    btn = '<button class="mini main" data-act="acceptcut" data-id="' + q.id + '" type="button">同意</button>' +
          '<button class="mini ghost" data-act="refusecut" data-id="' + q.id + '" type="button">不同意</button>';
  }

  return '<div class="' + cls + '">' +
    '<div class="q-top"><div class="q-title">' + lv + '级委托：【' + esc(q.title) + '】</div>' + price + '</div>' +
    '<div class="q-note">委托内容：【' + (q.note ? esc(q.note) : (q.subtype || '—')) + '】</div>' +
    (q.photo ? '<div class="q-photo"><img src="' + q.photo + '" alt="" /></div>' : '') +
    extra +
    '<div class="q-foot"><span class="q-meta">' + meta + '</span>' + btn + '</div>' +
  '</div>';
}

/* ---------------- 委托动作 ---------------- */
function findQuest(id) {
  var l = state.data.quests || [];
  for (var i = 0; i < l.length; i++) if (String(l[i].id) === String(id)) return l[i];
  return null;
}

function finishQuest(id) {
  var q = findQuest(id);
  if (!q) return;
  if (!confirm('交工了？要等 ' + nameOf(q.from_user) + ' 审核通过才算完成')) return;
  var now = new Date().toISOString();
  patchRow('quests', id, { status: 'submitted', submitted_at: now }).then(function () {
    q.status = 'submitted'; q.submitted_at = now;
    renderQuests(); renderBag(); toast('已交工，等审核');
  }).catch(function () { toast('操作失败'); });
}

function approveQuest(id) {
  var q = findQuest(id);
  if (!q) return;
  if (!confirm('确认通过？' + q.reward + ' 赞赏会转给 ' + nameOf(q.to_user))) return;
  var now = new Date().toISOString();
  var to = q.to_user;
  patchRow('quests', id, { status: 'done', done_at: now }).then(function () {
    q.status = 'done'; q.done_at = now;
    return saveWallet(to, { balance: balanceOf(to) + Number(q.reward || 0) });
  }).then(function () {
    renderAll(); toast('已通过，报酬转过去了');
  }).catch(function () { toast('操作失败'); });
}

function rejectQuest(id) {
  var q = findQuest(id);
  if (!q) return;
  if (!confirm('打回让 TA 重做？报酬继续留在报酬箱')) return;
  patchRow('quests', id, { status: 'open', submitted_at: null }).then(function () {
    q.status = 'open'; q.submitted_at = null;
    renderQuests(); toast('已打回');
  }).catch(function () { toast('操作失败'); });
}

function openTrace(id) {
  var q = findQuest(id);
  if (!q) return;
  state.traceQuest = q;
  state.traceMode = 'tip';
  $('#traceAmount').value = '';
  $('#traceReason').value = '';
  $('#traceReasonBox').hidden = true;
  $$('#traceMode .tab').forEach(function (t) { t.classList.toggle('active', t.dataset.tm === 'tip'); });

  var win = traceWindow(q);
  $('#traceSub').textContent = win ? '还在审核后一小时内，可以直接调整' : '已超过一小时，需要消耗 1 枚追溯令';
  $('#traceHint').textContent = '当前追溯令 ' + traceOf(state.me) + ' 枚，钱包 ' + balanceOf(state.me) + ' 赞赏';
  openSheet('#sheetTrace');
}

$$('#traceMode .tab').forEach(function (t) {
  t.addEventListener('click', function () {
    state.traceMode = t.dataset.tm;
    $$('#traceMode .tab').forEach(function (x) { x.classList.toggle('active', x === t); });
    $('#traceReasonBox').hidden = state.traceMode !== 'cut';
  });
});

$('#btnSaveTrace').addEventListener('click', function () {
  var q = state.traceQuest;
  if (!q) return;
  var amount = parseInt($('#traceAmount').value, 10);
  if (!amount || amount <= 0) { toast('填个金额'); return; }
  var me = state.me;
  var win = traceWindow(q);
  var needToken = !win;

  if (needToken && traceOf(me) <= 0) { toast('超过一小时了，先去商店买追溯令'); return; }

  if (state.traceMode === 'tip') {
    if (balanceOf(me) < amount) { toast('钱包不够，加不了这么多小费'); return; }
    if (!confirm('给 ' + nameOf(q.to_user) + ' 追加 ' + amount + ' 赞赏小费？')) return;
    var patch = { tip: Number(q.tip || 0) + amount };
    patchRow('quests', q.id, patch).then(function () {
      q.tip = patch.tip;
      return saveWallet(me, { balance: balanceOf(me) - amount });
    }).then(function () {
      return saveWallet(q.to_user, { balance: balanceOf(q.to_user) + amount });
    }).then(function () {
      if (needToken) return saveWallet(me, { trace: traceOf(me) - 1 });
    }).then(function () {
      closeSheet(); renderAll(); toast('小费已到账');
    }).catch(function () { toast('操作失败'); });
    return;
  }

  // 克扣
  var reason = $('#traceReason').value.trim();
  if (!reason) { toast('克扣要写个理由'); return; }
  if (amount >= Number(q.reward || 0)) { toast('扣得不能比报酬还多'); return; }
  if (!confirm('申请克扣 ' + amount + ' 赞赏？要 ' + nameOf(q.to_user) + ' 同意才行')) return;
  patchRow('quests', q.id, {
    status: 'cut_pending', cut_amount: amount, cut_reason: reason
  }).then(function () {
    if (needToken) return saveWallet(me, { trace: traceOf(me) - 1 });
  }).then(function () {
    closeSheet(); renderAll(); toast('已提交，等对方审核');
  }).catch(function () { toast('操作失败'); });
});

function acceptCut(id) {
  var q = findQuest(id);
  if (!q) return;
  var cut = Number(q.cut_amount || 0);
  if (!confirm('同意扣 ' + cut + ' 赞赏？剩下的 ' + (q.reward - cut) + ' 归你')) return;
  patchRow('quests', id, { status: 'done' }).then(function () {
    q.status = 'done';
    return saveWallet(q.to_user, { balance: balanceOf(q.to_user) - cut });
  }).then(function () {
    return saveWallet(q.from_user, { balance: balanceOf(q.from_user) + cut });
  }).then(function () {
    renderAll(); toast('已同意，扣款完成');
  }).catch(function () { toast('操作失败'); });
}

function refuseCut(id) {
  var q = findQuest(id);
  if (!q) return;
  if (!confirm('不同意这次克扣？')) return;
  patchRow('quests', id, { status: 'done', cut_amount: null, cut_reason: null }).then(function () {
    q.status = 'done'; q.cut_amount = null; q.cut_reason = null;
    renderAll(); toast('已拒绝');
  }).catch(function () { toast('操作失败'); });
}

/* ---------------- 发布委托 ---------------- */
var questPic = '';
function setPicSlot(slotSel, dataUrl, hint) {
  var el = $(slotSel);
  if (hint) el.dataset.hint = hint;
  if (dataUrl) {
    el.innerHTML = '<img src="' + dataUrl + '" alt="" /><button class="pic-x" type="button">×</button>';
    el.classList.remove('img-slot');
    var x = $('.pic-x', el);
    x.addEventListener('click', function (ev) {
      ev.stopPropagation();
      setPicSlot(slotSel, '');
    });
  } else {
    el.innerHTML = '点这里加图片<br />' + (el.dataset.hint || '不加也可以');
    el.classList.add('img-slot');
  }
}
$('#questPicSlot').addEventListener('click', function () {
  if ($('#questPicSlot').querySelector('img')) return;
  pickImage(function (url) { questPic = url; setPicSlot('#questPicSlot', url); }, 640);
});

/* 委托类型：大类 → 小类（等级由小类决定） */
var QUEST_TYPES = {
  '采集': [{ name: '提醒', level: 5 }, { name: '请求', level: 5 }],
  '除草': [],
  '酒馆': [],
  '装配': [],
  '烹饪': [],
  '讨伐': []
};
var questType = { cat: '', sub: '', level: 0 };

function renderQuestTypes() {
  var cr = $('#questCatRow');
  cr.innerHTML = '';
  Object.keys(QUEST_TYPES).forEach(function (k) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill' + (questType.cat === k ? ' on' : '');
    b.textContent = k;
    b.addEventListener('click', function () {
      questType.cat = k; questType.sub = ''; questType.level = 0;
      renderQuestTypes();
    });
    cr.appendChild(b);
  });

  var sr = $('#questSubRow');
  sr.innerHTML = '';
  var subs = QUEST_TYPES[questType.cat] || [];
  if (questType.cat && !subs.length) {
    sr.innerHTML = '<span class="set-hint" style="margin:2px 0 0">这个大类的小类还在做</span>';
  }
  subs.forEach(function (s) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill' + (questType.sub === s.name ? ' on' : '');
    b.textContent = s.name + '（' + s.level + '级）';
    b.addEventListener('click', function () {
      questType.sub = s.name; questType.level = s.level;
      renderQuestTypes();
    });
    sr.appendChild(b);
  });

  $('#questLevelHint').textContent = questType.level
    ? '委托等级：' + questType.level + ' 级 · ' + questType.cat + ' / ' + questType.sub
    : '委托等级：先选类型';
}

$('#btnNewQuest').addEventListener('click', function () {
  $('#questTitle').value = '';
  $('#questReward').value = '';
  $('#questNote').value = '';
  questPic = '';
  questType = { cat: '', sub: '', level: 0 };
  renderQuestTypes();
  setPicSlot('#questPicSlot', '', '说明委托内容');
  $('#questStep1').hidden = false;
  $('#questStep2').hidden = true;
  $('#questHint').textContent = tokensOf(state.me) + ' 枚委托令， ' + balanceOf(state.me) + ' 赞赏';
  openSheet('#sheetQuest');
});

$('#btnQuestNext').addEventListener('click', function () {
  var title = $('#questTitle').value.trim();
  var reward = parseInt($('#questReward').value, 10);
  if (!questType.level) { toast('先选一下委托类型'); return; }
  if (!title) { toast('委托标题要写'); return; }
  if (!reward || reward <= 0) { toast('报酬要填个大于 0 的数'); return; }
  if (tokensOf(state.me) < 1) { toast('委托令用完了，去商店买一个'); return; }
  if (balanceOf(state.me) < reward) { toast('钱包不够，先少给一点'); return; }

  var note = $('#questNote').value.trim();
  $('#questCfmCard').innerHTML =
    '<div class="cfm-row"><span class="k">交给</span><span class="v">' + esc(nickOf(otherOf(state.me))) + '</span></div>' +
    '<div class="cfm-row"><span class="k">等级</span><span class="v">' + questType.level + ' 级 · ' + esc(questType.cat) + ' / ' + esc(questType.sub) + '</span></div>' +
    '<div class="cfm-row"><span class="k">标题</span><span class="v">' + esc(title) + '</span></div>' +
    '<div class="cfm-row"><span class="k">报酬</span><span class="v">' + reward + ' 赞赏</span></div>' +
    (note ? '<div class="cfm-row"><span class="k">备注</span><span class="v">' + esc(note) + '</span></div>' : '') +
    '<div class="cfm-row"><span class="k">消耗</span><span class="v">1 枚委托令</span></div>' +
    (questPic ? '<div class="cfm-pic"><img src="' + questPic + '" alt="" /></div>' : '');
  $('#questStep1').hidden = true;
  $('#questStep2').hidden = false;
});

$('#btnQuestBack').addEventListener('click', function () {
  $('#questStep1').hidden = false;
  $('#questStep2').hidden = true;
});

$('#btnSaveQuest').addEventListener('click', function () {
  var title = $('#questTitle').value.trim();
  var reward = parseInt($('#questReward').value, 10);
  if (!questType.level) { toast('先选一下委托类型'); return; }
  if (!title) { toast('委托标题要写'); return; }
  if (!reward || reward <= 0) { toast('报酬要填个大于 0 的数'); return; }
  if (tokensOf(state.me) < 1) { toast('委托令用完了，去商店买一个'); return; }
  if (balanceOf(state.me) < reward) { toast('钱包不够，先少给一点'); return; }

  var row = {
    from_user: state.me,
    to_user: otherOf(state.me),
    title: title,
    reward: reward,
    note: $('#questNote').value.trim(),
    status: 'open',
    photo: questPic || null,
    category: questType.cat,
    subtype: questType.sub,
    level: questType.level,
    created_at: new Date().toISOString()
  };
  insert('quests', row).then(function (res) {
    var saved = (res && res[0]) ? res[0] : row;
    state.data.quests = [saved].concat(state.data.quests || []);
    return saveWallet(state.me, {
      balance: balanceOf(state.me) - reward,
      tokens: tokensOf(state.me) - 1
    });
  }).then(function () {
    questPic = '';
    closeSheet(); renderAll(); toast('发出去了，报酬进了报酬箱');
  }).catch(function (e) { toast('发布失败：' + String(e.message || '').slice(0, 26)); });
});

/* ---------------- 商店 ---------------- */
var SYS_GOODS = [
  { key: 'token', name: '委托令', price: 52, unit: '枚', desc: '发布委托的必需凭证，发布1次委托消耗1枚委托令。' },
  { key: 'trace', name: '追溯令', price: 5, unit: '枚', desc: '委托完成超过一小时追溯赞赏或克扣的必须凭证，追溯1次委托消耗1枚追溯令。' }
];

function renderShop() {
  var me = state.me;

  var sg = '';
  SYS_GOODS.forEach(function (g) {
    var can = balanceOf(me) >= g.price;
    sg += '<div class="goods">' +
      '<div class="img-slot" style="width:42px;height:42px;flex:0 0 auto">图</div>' +
      '<div class="goods-main"><div class="goods-name">' + g.name + '</div>' +
        '<div class="goods-desc">' + g.desc + '</div>' +
        '<div class="goods-price">' + g.price + ' 赞赏/' + g.unit + '</div></div>' +
      '<button class="mini ' + (can ? 'main' : 'ghost') + '" data-sys="' + g.key + '" type="button">' +
        (can ? '购买' : '钱包不够') + '</button>' +
    '</div>';
  });
  $('#systemGoods').innerHTML = sg;

  var items = (state.data.items || []).slice().sort(function (a, b) {
    return new Date(b.created_at || 0) - new Date(a.created_at || 0);
  });

  if (!items.length) {
    $('#residentGoods').innerHTML = '<div class="empty">还没有人上架东西</div>';
  } else {
    var h = '';
    items.forEach(function (it) {
      var mine = it.owner === me;
      h += '<button class="bag-cell shop-cell" data-item="' + it.id + '" type="button">' +
        (it.photo
          ? '<div class="shop-thumb"><img src="' + it.photo + '" alt="" /></div>'
          : '<div class="img-slot">图</div>') +
        '<div class="bag-name">' + esc(it.name) + '</div>' +
        '<div class="bag-num">' + Number(it.price || 0) + '<i>赞赏</i></div>' +
        '<div class="shop-owner">' + (mine ? '我上架的' : esc(nickOf(it.owner))) + '</div>' +
      '</button>';
    });
    $('#residentGoods').innerHTML = h;
  }

  $$('#systemGoods [data-sys]').forEach(function (b) {
    b.addEventListener('click', function () { buySystem(b.dataset.sys); });
  });
  $$('#residentGoods [data-item]').forEach(function (b) {
    b.addEventListener('click', function () {
      var it = items.filter(function (x) { return String(x.id) === String(b.dataset.item); })[0];
      if (!it) return;
      if (it.owner === me) delItem(it.id);
      else buyItem(it.id);
    });
  });
}

function buySystem(key) {
  var g = SYS_GOODS.filter(function (x) { return x.key === key; })[0];
  if (!g) return;
  if (balanceOf(state.me) < g.price) { toast('钱包不够'); return; }
  if (!confirm('花 ' + g.price + ' 赞赏买 1 个' + g.name + '？')) return;
  var patch = { balance: balanceOf(state.me) - g.price };
  if (key === 'token') patch.tokens = tokensOf(state.me) + 1;
  else patch.trace = traceOf(state.me) + 1;
  saveWallet(state.me, patch).then(function () {
    renderAll(); toast('买好了');
  }).catch(function () { toast('购买失败'); });
}

function buyItem(id) {
  var it = (state.data.items || []).filter(function (x) { return String(x.id) === String(id); })[0];
  if (!it) return;
  if (balanceOf(state.me) < Number(it.price)) { toast('钱包不够'); return; }
  if (!confirm('用 ' + it.price + ' 赞赏兑换「' + it.name + '」？')) return;
  var row = {
    item_id: it.id, item_name: it.name, price: Number(it.price),
    buyer: state.me, seller: it.owner, created_at: new Date().toISOString()
  };
  if (it.photo) row.photo = it.photo;
  insert('redemptions', row).then(function (res) {
    var saved = (res && res[0]) ? res[0] : row;
    state.data.redemptions = [saved].concat(state.data.redemptions || []);
    return saveWallet(state.me, { balance: balanceOf(state.me) - Number(it.price) });
  }).then(function () {
    return saveWallet(it.owner, { balance: balanceOf(it.owner) + Number(it.price) });
  }).then(function () {
    renderAll(); toast('兑换成功');
  }).catch(function () { toast('兑换失败'); });
}

function delItem(id) {
  if (!confirm('下架这个道具？')) return;
  deleteRow('items', id).then(function () {
    state.data.items = state.data.items.filter(function (x) { return String(x.id) !== String(id); });
    renderShop(); toast('已下架');
  }).catch(function () { toast('操作失败'); });
}

var itemPic = '';
$('#itemPicSlot').addEventListener('click', function () {
  if ($('#itemPicSlot').querySelector('img')) return;
  pickImage(function (url) { itemPic = url; setPicSlot('#itemPicSlot', url); }, 640);
});

$('#btnAddItem').addEventListener('click', function () {
  $('#itemName').value = ''; $('#itemPrice').value = ''; $('#itemDesc').value = '';
  itemPic = '';
  setPicSlot('#itemPicSlot', '', '说明这个道具');
  $('#itemStep1').hidden = false;
  $('#itemStep2').hidden = true;
  openSheet('#sheetItem');
});

$('#btnItemNext').addEventListener('click', function () {
  var name = $('#itemName').value.trim();
  var price = parseInt($('#itemPrice').value, 10);
  if (!name) { toast('给道具起个名字'); return; }
  if (!price || price <= 0) { toast('价格要大于 0'); return; }
  var desc = $('#itemDesc').value.trim();
  $('#itemCfmCard').innerHTML =
    '<div class="cfm-row"><span class="k">道具</span><span class="v">' + esc(name) + '</span></div>' +
    '<div class="cfm-row"><span class="k">价格</span><span class="v">' + price + ' 赞赏</span></div>' +
    (desc ? '<div class="cfm-row"><span class="k">说明</span><span class="v">' + esc(desc) + '</span></div>' : '') +
    (itemPic ? '<div class="cfm-pic"><img src="' + itemPic + '" alt="" /></div>' : '');
  $('#itemStep1').hidden = true;
  $('#itemStep2').hidden = false;
});

$('#btnItemBack').addEventListener('click', function () {
  $('#itemStep1').hidden = false;
  $('#itemStep2').hidden = true;
});

$('#btnSaveItem').addEventListener('click', function () {
  var name = $('#itemName').value.trim();
  var price = parseInt($('#itemPrice').value, 10);
  if (!name) { toast('给道具起个名字'); return; }
  if (!price || price <= 0) { toast('价格要大于 0'); return; }
  var row = {
    owner: state.me, name: name, price: price,
    description: $('#itemDesc').value.trim(),
    photo: itemPic || null,
    created_at: new Date().toISOString()
  };
  insert('items', row).then(function (res) {
    var saved = (res && res[0]) ? res[0] : row;
    state.data.items = [saved].concat(state.data.items || []);
    itemPic = '';
    closeSheet(); renderShop(); toast('上架好了');
  }).catch(function (e) { toast('上架失败：' + String(e.message || '').slice(0, 26)); });
});

/* ---------------- 日历 ---------------- */
/* 一条奇美拉记录就是一条：开始日期 + 结束日期（可空） + 备注 */
function cycEnd(c) {
  if (c.end_date) return c.end_date;
  if (c.length) return addDaysKey(c.start_date, Number(c.length) - 1);
  return c.start_date;
}
function cycDays(c) {
  return Math.round((new Date(cycEnd(c) + 'T00:00:00') - new Date(c.start_date + 'T00:00:00')) / 86400000) + 1;
}
function allCycles() {
  return (state.data.cycles || []).slice().sort(function (a, b) {
    return a.start_date < b.start_date ? 1 : -1;
  });
}
/* 最近一条记录的最后一天距今 ≤ 2 天，就算这次还没结束 */
function activeCycle() {
  var list = allCycles();
  if (!list.length) return null;
  var c = list[0];
  var gap = Math.round((new Date(todayKey() + 'T00:00:00') - new Date(cycEnd(c) + 'T00:00:00')) / 86400000);
  if (gap <= 2) return c;
  return null;
}
function inCycle(owner, key) {
  var l = state.data.cycles || [];
  for (var i = 0; i < l.length; i++) {
    var c = l[i];
    if (c.owner !== owner) continue;
    if (key >= c.start_date && key <= cycEnd(c)) return true;
  }
  return false;
}

/* 预测：最近几次间隔平均当周期，最近几次长度平均当经期天数 */
function cycleStats() {
  var list = allCycles();
  if (list.length < 2) return { ok: false };
  var gaps = [];
  for (var i = 0; i < list.length - 1 && gaps.length < 4; i++) {
    var g = Math.round((new Date(list[i].start_date + 'T00:00:00') - new Date(list[i + 1].start_date + 'T00:00:00')) / 86400000);
    if (g > 10 && g < 90) gaps.push(g);
  }
  if (!gaps.length) return { ok: false };
  var avgCycle = Math.round(gaps.reduce(function (a, b) { return a + b; }, 0) / gaps.length);

  var lens = [];
  list.slice(0, 3).forEach(function (c) {
    var n = cycDays(c);
    if (n > 0 && n < 20) lens.push(n);
  });
  var avgLen = lens.length ? Math.round(lens.reduce(function (a, b) { return a + b; }, 0) / lens.length) : 5;

  return { ok: true, next: addDaysKey(list[0].start_date, avgCycle), len: avgLen, cycle: avgCycle };
}

function renderCycles() {
  var list = allCycles();
  var sub = $('#cycleSub'), pred = $('#cyclePred');
  var act = activeCycle();

  if (act) {
    var s = new Date(act.start_date + 'T00:00:00');
    sub.textContent = '这次从 ' + (s.getMonth() + 1) + ' 月 ' + s.getDate() + ' 日开始，已经记了 ' + cycDays(act) + ' 天';
  } else if (list.length) {
    var s2 = new Date(list[0].start_date + 'T00:00:00');
    sub.textContent = '上次 ' + (s2.getMonth() + 1) + ' 月 ' + s2.getDate() + ' 日开始，已经结束';
  } else {
    sub.textContent = '还没有记录';
  }

  var st = cycleStats();
  if (!st.ok) {
    pred.textContent = '待预测';
  } else {
    var nd = new Date(st.next + 'T00:00:00');
    pred.textContent = '预计 ' + (nd.getMonth() + 1) + ' 月 ' + nd.getDate() + ' 日左右来，每次约 ' + st.len + ' 天';
  }

  var box = $('#cycleList');
  if (!list.length) {
    box.innerHTML = '<div class="empty-line">还没有记录过奇美拉</div>';
    return;
  }
  var h = '';
  list.slice(0, 8).forEach(function (c) {
    var s = new Date(c.start_date + 'T00:00:00');
    var e = new Date(cycEnd(c) + 'T00:00:00');
    h += '<button class="day-row" data-cyc="' + c.id + '" type="button">' +
      '<div class="dr-date">' + (s.getMonth() + 1) + '/' + s.getDate() + '</div>' +
      '<div class="dr-main">' +
        '<div class="dr-who">' + (s.getMonth() + 1) + '月' + s.getDate() + '日 — ' + (e.getMonth() + 1) + '月' + e.getDate() + '日' +
          '<i>共 ' + cycDays(c) + ' 天</i></div>' +
        '<div class="dr-note">' + (c.note ? esc(c.note) : '没写备注') + '</div>' +
      '</div>' +
    '</button>';
  });
  box.innerHTML = h;
  $$('#cycleList [data-cyc]').forEach(function (b) {
    b.addEventListener('click', function () { openCycleEdit(b.dataset.cyc); });
  });
}

function renderCal() {
  var y = state.calY, m = state.calM;
  $('#calTitle').textContent = y + '年' + (m + 1) + '月';
  var grid = $('#calGrid');
  grid.innerHTML = '';

  var startDow = new Date(y, m, 1).getDay();
  var total = new Date(y, m + 1, 0).getDate();
  var tk = todayKey();

  for (var i = 0; i < startDow; i++) {
    var b = document.createElement('button');
    b.className = 'cal-cell blank'; b.type = 'button';
    grid.appendChild(b);
  }
  for (var d = 1; d <= total; d++) {
    (function (dd) {
      var key = y + '-' + pad(m + 1) + '-' + pad(dd);
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cal-cell';
      if (key === tk) btn.classList.add('today');
      if (inCycle(state.me, key) || inCycle(otherOf(state.me), key)) btn.classList.add('cycle');

      var num = document.createElement('span');
      num.textContent = dd;
      btn.appendChild(num);

      var dots = document.createElement('span');
      dots.className = 'dots';
      if (dayOf(state.me, key)) { var x1 = document.createElement('i'); x1.className = 'dot dot-a'; dots.appendChild(x1); }
      if (dayOf(otherOf(state.me), key)) { var x2 = document.createElement('i'); x2.className = 'dot dot-b'; dots.appendChild(x2); }
      btn.appendChild(dots);

      btn.addEventListener('click', function () { openDay(key); });
      grid.appendChild(btn);
    })(d);
  }

  renderCycles();
  renderRecentDays();
}

function renderRecentDays() {
  var box = $('#recentDays');
  if (!box) return;
  box.innerHTML = '';
  var rows = (state.data.days || []).slice().sort(function (p, q) {
    if (p.date !== q.date) return p.date < q.date ? 1 : -1;
    return (p.created_at || '') < (q.created_at || '') ? 1 : -1;
  }).slice(0, 12);

  if (!rows.length) {
    box.innerHTML = '<div class="empty-line">还没有任何记录</div>';
    return;
  }

  rows.forEach(function (r) {
    var d = new Date(r.date + 'T00:00:00');
    var item = document.createElement('button');
    item.type = 'button';
    item.className = 'day-row';
    var mood = r.mood || '';
    item.innerHTML =
      '<div class="dr-date">' + (d.getMonth() + 1) + '/' + d.getDate() + '</div>' +
      '<div class="dr-main">' +
        '<div class="dr-who">' + esc(nameOf(r.owner)) +
          '<i>' + esc(mood) + '</i></div>' +
        '<div class="dr-note">' + (r.note ? esc(r.note) : '没留话') + '</div>' +
      '</div>';
    item.addEventListener('click', function () { openDay(r.date); });
    box.appendChild(item);
  });
}

$('#calPrev').addEventListener('click', function () {
  state.calM--; if (state.calM < 0) { state.calM = 11; state.calY--; } renderCal();
});
$('#calNext').addEventListener('click', function () {
  state.calM++; if (state.calM > 11) { state.calM = 0; state.calY++; } renderCal();
});
$('#calPrevY').addEventListener('click', function () { state.calY--; renderCal(); });
$('#calNextY').addEventListener('click', function () { state.calY++; renderCal(); });

var MOODS = [
  { k: '开心', c: '' }, { k: '平静', c: 'mood-quiet' }, { k: '想你', c: '' },
  { k: '有点累', c: 'mood-quiet' }, { k: '不开心', c: 'mood-sad' }, { k: '生气', c: 'mood-sad' }
];

function openDay(key) {
  state.dayKey = key;
  var mine = dayOf(state.me, key);
  var other = dayOf(otherOf(state.me), key);
  state.mood = mine ? (mine.mood || '') : '';

  var d = new Date(key + 'T00:00:00');
  $('#dayTitle').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WEEK[d.getDay()];

  var row = $('#dayMoodRow');
  row.innerHTML = '';
  MOODS.forEach(function (m) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill ' + m.c + (state.mood === m.k ? ' on' : '');
    b.textContent = m.k;
    b.addEventListener('click', function () {
      state.mood = (state.mood === m.k) ? '' : m.k;
      $$('#dayMoodRow .pill').forEach(function (x) { x.classList.toggle('on', x.textContent === state.mood); });
    });
    row.appendChild(b);
  });

  $('#dayNote').value = mine ? (mine.note || '') : '';
  $('#dayOtherName').textContent = nameOf(otherOf(state.me)) + ' 这天';
  if (other) {
    var t = [];
    if (other.mood) t.push('心情：' + other.mood);
    if (other.note) t.push(other.note);
    $('#dayOtherRo').innerHTML = t.length ? '<b>' + esc(t.join(' · ')) + '</b>' : '这天没有留下什么';
  } else {
    $('#dayOtherRo').textContent = '这一天 TA 还没有记录';
  }

  var inCyc = inCycle(state.me, key) || inCycle(otherOf(state.me), key);
  $('#btnCycleDay').textContent = inCyc ? '这天已经在记录里' : '记这天为奇美拉来袭';
  openSheet('#sheetDay');
}

$('#btnSaveDay').addEventListener('click', function () {
  var key = state.dayKey;
  var note = $('#dayNote').value.trim();
  if (!state.mood && !note) { toast('选个心情或写一句话'); return; }
  var row = { owner: state.me, date: key, mood: state.mood || '', note: note, created_at: new Date().toISOString() };
  upsert('days', row, 'owner,date').then(function () {
    var list = (state.data.days || []).slice();
    var found = false;
    list = list.map(function (d) {
      if (d.owner === row.owner && d.date === row.date) { found = true; return Object.assign({}, d, row); }
      return d;
    });
    if (!found) list.push(row);
    state.data.days = list;
    closeSheet(); renderCal(); toast('记下了');
  }).catch(function (e) { toast('保存失败：' + String(e.message || '').slice(0, 26)); });
});

/* 在日历里点某天时，顺手把奇美拉的记录补到这天 */
$('#btnCycleDay').addEventListener('click', function () {
  var key = state.dayKey;
  var act = activeCycle();
  if (act) {
    if (key <= cycEnd(act) && key >= act.start_date) { toast('这天已经在记录里了'); return; }
    var e = key > cycEnd(act) ? key : cycEnd(act);
    patchRow('cycles', act.id, { end_date: e }).then(function () {
      act.end_date = e;
      closeSheet(); renderCal(); toast('记到 ' + key.slice(5) + ' 了');
    }).catch(function () { toast('操作失败'); });
    return;
  }
  var row = { owner: state.me, start_date: key, end_date: null, note: '', created_at: new Date().toISOString() };
  insert('cycles', row).then(function (res) {
    var saved = (res && res[0]) ? res[0] : row;
    state.data.cycles = [saved].concat(state.data.cycles || []);
    closeSheet(); renderCal(); toast('从这天开始记录');
  }).catch(function (e) { toast('记录失败：' + String(e.message || '').slice(0, 24)); });
});

/* 今天还在经期：续到今天就结束，没有记录才新建一条 */
$('#btnCycleOn').addEventListener('click', function () {
  var tk = todayKey();
  var act = activeCycle();
  if (act) {
    if (cycEnd(act) === tk) { toast('今天已经记过了'); return; }
    patchRow('cycles', act.id, { end_date: tk }).then(function () {
      act.end_date = tk;
      renderCal(); toast('续到今天了，一共 ' + cycDays(act) + ' 天');
    }).catch(function () { toast('没记上，检查一下网络'); });
    return;
  }
  var row = { owner: state.me, start_date: tk, end_date: null, note: '', created_at: new Date().toISOString() };
  insert('cycles', row).then(function (res) {
    var saved = (res && res[0]) ? res[0] : row;
    state.data.cycles = [saved].concat(state.data.cycles || []);
    renderCal(); toast('开始记录了，明天再点一次');
  }).catch(function () { toast('记录失败'); });
});

/* 奇美拉结束了：结束日期定格在最后一次记录的日期 */
$('#btnCycleOff').addEventListener('click', function () {
  var act = activeCycle();
  if (!act) { toast('现在没有在记录的奇美拉'); return; }
  var last = cycEnd(act);
  patchRow('cycles', act.id, { end_date: last }).then(function () {
    act.end_date = last;
    renderCal();
    toast('这次结束了，共 ' + cycDays(act) + ' 天');
  }).catch(function () { toast('保存失败'); });
});

var cycEditing = null;
function openCycleEdit(id) {
  var c = (state.data.cycles || []).filter(function (x) { return String(x.id) === String(id); })[0];
  if (!c) return;
  cycEditing = id;
  $('#cycStart').value = c.start_date || '';
  $('#cycEnd').value = c.end_date || '';
  $('#cycNote').value = c.note || '';
  openSheet('#sheetCycle');
}

$('#btnSaveCycle').addEventListener('click', function () {
  var s = $('#cycStart').value, e = $('#cycEnd').value;
  if (!s) { toast('开始日期要填'); return; }
  if (e && e < s) { toast('结束不能早于开始'); return; }
  var patch = { start_date: s, end_date: e || null, note: $('#cycNote').value.trim() };
  patchRow('cycles', cycEditing, patch).then(function () {
    state.data.cycles = (state.data.cycles || []).map(function (c) {
      return String(c.id) === String(cycEditing) ? Object.assign({}, c, patch) : c;
    });
    closeSheet(); renderCal(); toast('改好了');
  }).catch(function () { toast('保存失败'); });
});

$('#btnDelCycle').addEventListener('click', function () {
  if (!cycEditing) return;
  if (!confirm('删掉这条记录？')) return;
  deleteRow('cycles', cycEditing).then(function () {
    state.data.cycles = (state.data.cycles || []).filter(function (c) { return String(c.id) !== String(cycEditing); });
    closeSheet(); renderCal(); toast('删掉了');
  }).catch(function () { toast('删除失败'); });
});

/* ---------------- 状态 & 设置 ---------------- */
var CHIPS = ['想你了！', '学习中！', '睡觉啦！', '打游戏！', '吃饭呢！', '好无聊！', '在摸鱼！'];

function myChips() {
  var extra = [];
  try { extra = JSON.parse(localStorage.getItem('chi_chips') || '[]') || []; } catch (e) { extra = []; }
  return CHIPS.concat(extra.filter(function (x) { return x && CHIPS.indexOf(x) < 0; }));
}

function renderChips() {
  var cr = $('#chipRow');
  cr.innerHTML = '';
  myChips().forEach(function (c) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = c;
    b.addEventListener('click', function () { $('#statusInput').value = c; });
    b.addEventListener('dblclick', function (ev) {
      ev.preventDefault();
      if (CHIPS.indexOf(c) >= 0) return;
      var list = (JSON.parse(localStorage.getItem('chi_chips') || '[]') || []).filter(function (x) { return x !== c; });
      localStorage.setItem('chi_chips', JSON.stringify(list));
      renderChips(); toast('删掉了');
    });
    cr.appendChild(b);
  });
  var add = document.createElement('button');
  add.type = 'button'; add.className = 'chip chip-add'; add.textContent = '＋ 自定义';
  add.addEventListener('click', function () {
    var v = prompt('加一个自己的预设，比如：在逛街！');
    if (v === null) return;
    v = v.trim();
    if (!v) { toast('空的话就写自己想说的'); return; }
    var list = JSON.parse(localStorage.getItem('chi_chips') || '[]') || [];
    if (list.indexOf(v) < 0) list.push(v);
    localStorage.setItem('chi_chips', JSON.stringify(list));
    renderChips();
  });
  cr.appendChild(add);
}

function openStatus() {
  var s = statusOf(state.me);
  $('#statusInput').value = (s && s.text) ? s.text : '';
  renderChips();
  openSheet('#sheetStatus');
}

$('#btnSaveStatus').addEventListener('click', function () {
  var text = $('#statusInput').value.trim();
  if (!text) { toast('先写一句状态吧'); return; }
  var old = statusOf(state.me) || {};
  var row = {
    owner: state.me, name: old.name || nameOf(state.me), text: text,
    avatar: old.avatar || localStorage.getItem('chi_ava_' + state.me) || null,
    updated_at: new Date().toISOString()
  };
  upsert('status', row, 'owner').then(function () {
    var list = (state.data.status || []).slice();
    var found = false;
    list = list.map(function (s) { if (s.owner === row.owner) { found = true; return Object.assign({}, s, row); } return s; });
    if (!found) list.push(row);
    state.data.status = list;
    closeSheet(); renderPair(); toast('写好了');
  }).catch(function (e) { toast('保存失败：' + String(e.message || '').slice(0, 26)); });
});

function renderSettingAvatar() {
  var box = $('#myAvaBtn');
  var url = localStorage.getItem('chi_ava_' + state.me);
  if (url) {
    box.innerHTML = '';
    var im = document.createElement('img');
    im.src = url;
    box.appendChild(im);
  } else box.innerHTML = '<span>上传</span>';
}
function openSetting() {
  $('#setMyName').value = nameOf(state.me);
  $('#setOtherRemark').value = remarkOf();
  var c = cloudCfg();
  $('#setUrl').value = c.url;
  $('#setKey').value = c.key;
  renderSettingAvatar();
  openSheet('#sheetSetting');
}
$('#setOtherRemark').addEventListener('change', function () {
  var v = this.value.trim();
  if (v) setRemark(v);
  else setRemark('');
  renderUs(); renderQuests(); renderShop();
  toast(v ? '备注改好了' : '备注清掉了');
});
$('#setMyName').addEventListener('change', function () {
  var v = this.value.trim();
  if (!v) return;
  localStorage.setItem(LS.name, v);
  var old = statusOf(state.me) || {};
  var row = {
    owner: state.me, name: v, text: old.text || '',
    avatar: old.avatar || localStorage.getItem('chi_ava_' + state.me) || null,
    updated_at: old.updated_at || new Date().toISOString()
  };
  upsert('status', row, 'owner').then(function () {
    var list = (state.data.status || []).slice();
    var found = false;
    list = list.map(function (s) { if (s.owner === row.owner) { found = true; return Object.assign({}, s, row); } return s; });
    if (!found) list.push(row);
    state.data.status = list;
    renderAll(); toast('名字改好了');
  }).catch(function () { toast('没保存到云端'); });
});
$('#myAvaBtn').addEventListener('click', function () {
  pickImage(function (d) { applyMyAvatar(d); toast('换好了'); });
});

function pickImage(cb, size) {
  var inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = function () {
    var f = inp.files && inp.files[0];
    if (!f) return;
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        var S = size || 220, cv = document.createElement('canvas');
        cv.width = S; cv.height = S;
        var ctx = cv.getContext('2d');
        var m = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S);
        cb(cv.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { toast('这张图读不出来'); };
      img.src = fr.result;
    };
    fr.readAsDataURL(f);
  };
  inp.click();
}

function applyMyAvatar(url) {
  localStorage.setItem('chi_ava_' + state.me, url);
  var old = statusOf(state.me) || {};
  var row = {
    owner: state.me, name: old.name || nameOf(state.me), text: old.text || '',
    avatar: url, updated_at: old.updated_at || new Date().toISOString()
  };
  upsert('status', row, 'owner').catch(function () {});
  var list = (state.data.status || []).slice();
  var found = false;
  list = list.map(function (s) { if (s.owner === row.owner) { found = true; return Object.assign({}, s, row); } return s; });
  if (!found) list.push(row);
  state.data.status = list;
  renderPair(); renderUs(); renderSettingAvatar();
}

$('#btnTestCloud').addEventListener('click', function () {
  var url = $('#setUrl').value.trim().replace(/\/+$/, '');
  var key = $('#setKey').value.trim();
  if (!url || !key) { toast('两个都要填'); return; }
  localStorage.setItem(LS.cfg, JSON.stringify({ url: url, key: key }));
  fetch(url + '/rest/v1/status?select=owner', { headers: { 'apikey': key, 'Authorization': 'Bearer ' + key } })
    .then(function (r) { toast(r.ok ? '连接成功' : '连接失败（' + r.status + '）'); })
    .catch(function () { toast('连不上，检查网址'); });
});
$('#btnSaveCloud').addEventListener('click', function () {
  var url = $('#setUrl').value.trim().replace(/\/+$/, '');
  var key = $('#setKey').value.trim();
  if (!url || !key) localStorage.removeItem(LS.cfg);
  else localStorage.setItem(LS.cfg, JSON.stringify({ url: url, key: key }));
  refresh().then(function () { toast(cloudOn() ? '已切到云端' : '已切回本机'); });
});
$('#btnCloseSetting').addEventListener('click', closeSheet);

/* ---------------- 视图 / sheet ---------------- */
var VIEWS = { home: 'viewHome', us: 'viewUs', bag: 'viewBag', cal: 'viewCal', quest: 'viewQuest', shop: 'viewShop' };
function switchView(v) {
  if (!VIEWS[v]) v = 'home';
  state.view = v;
  Object.keys(VIEWS).forEach(function (k) { $('#' + VIEWS[k]).hidden = k !== v; });
  $$('.tabbar button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
  window.scrollTo(0, 0);
  if (v === 'cal') renderCal();
  if (v === 'shop') renderShop();
  if (v === 'us') renderUs();
  if (v === 'bag') renderBag();
  if (v === 'quest' || v === 'home') renderQuests();
}
$$('.tabbar button').forEach(function (b) {
  b.addEventListener('click', function () { switchView(b.dataset.view); });
});

function openSheet(sel) {
  var m = $('#mask');
  m.hidden = false;
  requestAnimationFrame(function () { m.classList.add('show'); });
  var el = $(sel);
  el.hidden = false;
  requestAnimationFrame(function () { el.classList.add('show'); });
  document.body.style.overflow = 'hidden';
}
function closeSheet() {
  var m = $('#mask');
  m.classList.remove('show');
  $$('.sheet').forEach(function (s) { s.classList.remove('show'); });
  document.body.style.overflow = '';
  setTimeout(function () {
    m.hidden = true;
    $$('.sheet').forEach(function (s) { if (!s.classList.contains('show')) s.hidden = true; });
  }, 300);
}
$('#mask').addEventListener('click', closeSheet);

/* ---------------- 刷新 ---------------- */
var loadingNow = false;
function refresh(silent) {
  if (loadingNow) return Promise.resolve();
  loadingNow = true;
  $$('.spin').forEach(function () {});
  ['#btnRefresh', '#btnRefresh2', '#btnRefresh3', '#btnRefresh4', '#btnRefresh5'].forEach(function (s) {
    var b = $(s); if (b) b.classList.add('spin');
  });
  return loadAll().then(function (d) {
    state.data = d;
    reconcileIdentity(d);
    return ensureWallet();
  }).then(function () {
    renderAll();
  }).catch(function (e) {
    if (!silent) toast('读取失败：' + String(e.message || '').slice(0, 30));
  }).then(function () {
    loadingNow = false;
    ['#btnRefresh', '#btnRefresh2', '#btnRefresh3', '#btnRefresh4', '#btnRefresh5'].forEach(function (s) {
      var b = $(s); if (b) b.classList.remove('spin');
    });
  });
}

function renderAll() {
  renderHeader();
  renderPair();
  renderBag();
  renderUs();
  renderQuests();
  renderCal();
  renderShop();
}

['#btnRefresh', '#btnRefresh2', '#btnRefresh3', '#btnRefresh4', '#btnRefresh5'].forEach(function (s) {
  var b = $(s);
  if (b) b.addEventListener('click', function () { refresh().then(function () { toast('刷新好了'); }); });
});
/* ---------------- 调试台（正式上线前整段删掉） ---------------- */
$$('#debugZone [data-dbg]').forEach(function (b) {
  b.addEventListener('click', function () {
    var k = b.dataset.dbg;
    if (!state.me) { toast('还没选身份，刷新一下再来'); return; }

    if (k === 'reset') {
      if (!confirm('从头开始？本机所有数据都会清掉，再点一次「确定」才会真的清。')) return;
      Object.keys(localStorage).forEach(function (key) {
        if (key.indexOf('chi_') === 0) localStorage.removeItem(key);
      });
      toast('清空了，从头开始');
      setTimeout(function () { location.reload(); }, 600);
      return;
    }

    if (k === 'role') {
      var nt = otherOf(state.me);
      var s = statusOf(nt);
      if (!s || !s.name || !s.avatar) {
        /* 对方还没注册过，先把 TA 的名字头像补上 */
        state.gateReady = true;
        gateAvatarUrl = '';
        $('#gateName').value = '';
        renderGateAvatar();
        checkGate();
        $('#gate').classList.add('on');
        toast('TA 还没注册，先填一下名字和头像');
        return;
      }
      setMe(nt);
      state.me = nt;
      if (s && s.name) localStorage.setItem(LS.name, s.name);
      refresh(true).then(function () { toast('现在是 ' + nameOf(nt)); });
      return;
    }

    var nb = balanceOf(state.me) + (k === 'add' ? 100 : -100);
    if (nb < 0) nb = 0;
    saveWallet(state.me, { balance: nb }).then(function () {
      renderBag(); renderUs();
      toast('我的钱包 ' + nb + ' 赞赏');
    }).catch(function () {
      renderBag(); renderUs();
      toast('只改了本机，云端没连上');
    });
  });
});

$('#btnSetting').addEventListener('click', openSetting);

$$('.us-card').forEach(function (card) {
  card.addEventListener('click', function () {
    var owner = card.dataset.uscard;
    if (owner === state.me) { openStatus(); return; }
    var v = prompt('给 ' + nameOf(owner) + ' 起个只有你看得到的备注', remarkOf() || nameOf(owner));
    if (v === null) return;
    v = v.trim();
    if (v && v !== nameOf(owner)) setRemark(v);
    else setRemark('');
    renderUs(); renderQuests(); renderShop();
    toast(v ? '备注改好了' : '用回本名');
  });
});

$$('.who').forEach(function (card) {
  card.addEventListener('click', function () {
    if (card.dataset.owner === state.me) openStatus();
    else toast(nameOf(card.dataset.owner) + ' 的状态只能 TA 自己改');
  });
});

/* ---------------- 引导 ---------------- */
var gateAvatarUrl = '';
function renderGateAvatar() {
  var box = $('#gateAvatar');
  var img = $('#gateAvatarImg');
  var text = $('#gateAvatarText');
  if (gateAvatarUrl) {
    img.src = gateAvatarUrl;
    img.hidden = false;
    text.hidden = true;
    box.classList.add('has-photo');
  } else {
    img.hidden = true;
    img.removeAttribute('src');
    text.hidden = false;
    box.classList.remove('has-photo');
  }
}
function checkGate() {
  var ready = state.gateReady && gateAvatarUrl && $('#gateName').value.trim();
  $('#gateGo').disabled = !ready;
  $('#gateGo').textContent = state.gateReady ? '好了' : '正在准备…';
}
$('#gateAvatar').addEventListener('click', function () {
  pickImage(function (data) {
    gateAvatarUrl = data;
    renderGateAvatar();
    checkGate();
  }, 320);
});
$('#gateName').addEventListener('input', checkGate);
$('#gateGo').addEventListener('click', function () {
  var n = $('#gateName').value.trim();
  if (!n || !gateAvatarUrl || !state.gateReady) return;
  var role = autoPickIdentity(state.data, n);
  setMe(role);
  localStorage.setItem(LS.name, n);
  localStorage.setItem('chi_ava_' + role, gateAvatarUrl);
  state.me = role;
  $('#gate').classList.remove('on');
  upsert('status', {
    owner: role, name: n, text: '',
    avatar: gateAvatarUrl,
    updated_at: new Date().toISOString()
  }, 'owner').then(function () { return refresh(); }).catch(function () { refresh(); });
});

/* ---------------- 启动 ---------------- */
(function init() {
  var now = new Date();
  state.calY = now.getFullYear();
  state.calM = now.getMonth();
  state.me = getMe();

  if (!state.me) {
    $('#gate').classList.add('on');
    $('#gateName').value = localStorage.getItem(LS.name) || '';
    renderHeader();
    renderGateAvatar();
    checkGate();
    loadAll().then(function (d) {
      state.data = d;
    }).catch(function () {}).then(function () {
      state.gateReady = true;
      checkGate();
    });
  } else {
    renderAll();
    refresh(true);
  }

  setInterval(function () {
    if (document.hidden || !state.me) return;
    if (document.querySelector('.sheet.show')) return;
    refresh(true);
  }, 15000);

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.me) { renderHeader(); refresh(true); }
  });
})();
