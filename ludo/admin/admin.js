// লুডু আড্ডা admin panel. It signs in with an email and password that you make
// in Supabase (Authentication > Users), and works only for accounts listed in
// the admins table. The database itself checks every change (row level
// security), so this page can be public without risk.
import { CONFIG, cloudConfigured } from '../src/config.js?v=21';
import { Board, PAL } from '../src/board.js?v=21';
import { DEFAULT_AI, EVENTS, normalizeAi, speak, canSpeak } from '../src/ai.js?v=21';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n || 0).toLocaleString('bn-BD');
const COLOR_BN = { red: 'লাল', green: 'সবুজ', yellow: 'হলুদ', blue: 'নীল' };
let sb = null, me = null, tab = 'dash';

function toast(t, bad = false) {
  const el = $('#toast');
  el.textContent = t; el.classList.toggle('bad', bad); el.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), 3000);
}
function ago(t) {
  if (!t) return '';
  const s = Math.max(0, (Date.now() - new Date(t)) / 1000);
  if (s < 120) return 'এখন অনলাইনে';
  if (s < 3600) return num(Math.floor(s / 60)) + ' মিনিট আগে';
  if (s < 86400) return num(Math.floor(s / 3600)) + ' ঘণ্টা আগে';
  return num(Math.floor(s / 86400)) + ' দিন আগে';
}
const when = t => t ? new Date(t).toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' }) : '';
// <input type=datetime-local> works in the computer's own time
const toLocalInput = t => { if (!t) return ''; const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocalInput = v => v ? new Date(v).toISOString() : null;

async function q(p) {
  const { data, error } = await p;
  if (error) { toast(error.message || 'সমস্যা হয়েছে', true); throw error; }
  return data;
}
const rpc = (fn, args) => q(sb.rpc(fn, args));

function modal(html, wire) {
  $('#modal-card').innerHTML = html;
  $('#modal').classList.remove('hidden');
  wire && wire($('#modal-card'));
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-card').innerHTML = ''; liveRoom = null; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });

// ---------------------------------------------------------------- sign in
async function boot() {
  if (!cloudConfigured()) { $('#setup').classList.remove('hidden'); $$('#login-form input, #btn-login').forEach(e => { e.disabled = true; }); return; }
  $('#btn-login').disabled = true;
  await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = '../vendor/supabase.min.js?v=21'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
  sb = globalThis.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { storageKey: 'ludo-admin', persistSession: true, autoRefreshToken: true } });
  const { data: { session } } = await sb.auth.getSession();
  $('#btn-login').disabled = false;
  if (session && session.user && session.user.email) await enter(session.user);
}
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  $('#login-err').textContent = '';
  const { data, error } = await sb.auth.signInWithPassword({ email: $('#in-email').value.trim(), password: $('#in-pass').value });
  if (error) { $('#login-err').textContent = 'লগইন হয়নি: ইমেইল বা পাসওয়ার্ড ভুল।'; return; }
  await enter(data.session.user);
});
async function enter(user) {
  const { data } = await sb.from('admins').select('user_id').eq('user_id', user.id);
  if (!data || !data.length) {
    await sb.auth.signOut();
    $('#login').classList.remove('hidden');
    $('#login-err').textContent = 'এই আইডি অ্যাডমিন হিসেবে যোগ করা নেই। Supabase-এর SQL Editor-এ অ্যাডমিন যোগের লাইনটা চালাও।';
    return;
  }
  me = user;
  $('#login').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#who').textContent = user.email || '';
  show('dash');
  listenRooms();
  setInterval(() => { if (tab === 'dash') loadStats(); if (tab === 'rooms') loadRooms(); }, 30000);
}
$('#btn-logout').onclick = async () => { await sb.auth.signOut(); location.reload(); };
$('#btn-pass').onclick = () => modal(`<h2>পাসওয়ার্ড বদলাও</h2>
  <label>নতুন পাসওয়ার্ড (অন্তত ১০ অক্ষর)<input id="np1" type="password" autocomplete="new-password"></label>
  <label>আবার লেখো<input id="np2" type="password" autocomplete="new-password"></label>
  <p class="err" id="np-err"></p>
  <div class="row"><button class="primary" id="np-save">বদলাও</button><button id="np-cancel">বাতিল</button></div>`, card => {
  card.querySelector('#np-cancel').onclick = closeModal;
  card.querySelector('#np-save').onclick = async () => {
    const a = card.querySelector('#np1').value, b = card.querySelector('#np2').value, err = card.querySelector('#np-err');
    if (a.length < 10) { err.textContent = 'পাসওয়ার্ড অন্তত ১০ অক্ষরের দাও।'; return; }
    if (a !== b) { err.textContent = 'দুইবার একই পাসওয়ার্ড লেখো।'; return; }
    const { error } = await sb.auth.updateUser({ password: a });
    if (error) { err.textContent = 'বদলানো যায়নি: ' + (error.message || ''); return; }
    closeModal(); toast('পাসওয়ার্ড বদলেছে। পরের বার নতুনটা দিয়ে লগইন করো।');
  };
});

function show(t) {
  tab = t;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $$('main > section').forEach(s => s.classList.toggle('hidden', s.id !== 'tab-' + t));
  ({ dash: loadStats, rooms: loadRooms, players: loadPlayers, events: loadEvents, offers: loadOffers, notify: loadSent, ai: loadAi, config: loadConfig })[t]();
}
$$('#tabs button').forEach(b => b.onclick = () => show(b.dataset.tab));

// ---------------------------------------------------------------- dashboard
async function loadStats() {
  const s = await rpc('admin_stats');
  const items = [
    ['online', 'এখন অনলাইনে', 'live'], ['games_playing', 'এখন খেলা চলছে', 'live'], ['rooms_live', 'খোলা রুম'],
    ['players', 'মোট খেলোয়াড়'], ['new_today', 'আজ নতুন'], ['coins_today', 'আজ দেওয়া কয়েন'],
    ['coins_total', 'সবার কাছে মোট কয়েন'], ['purchases_today', 'আজ কেনা'], ['tables_today', 'আজ কয়েনের টেবিল'],
    ['fee_today', 'আজ অ্যাডমিন ফি (কয়েন)'], ['banned', 'নিষেধ করা'],
  ];
  $('#stats').innerHTML = items.map(([k, l, c]) => `<div class="stat ${c || ''}"><b>${num(s[k])}</b><span>${l}</span></div>`).join('');
}

// ---------------------------------------------------------------- live rooms
let rooms = new Map(), liveRoom = null, roomsTimer = null;
function boardSvg(state, cls = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  if (cls) svg.setAttribute('class', cls);
  const b = new Board(svg);
  if (state && state.colors) b.reset(state);
  svg._b = b;
  return svg;
}
function people(r) {
  return (r.players || []).map(p => `<span class="${p.connected === false ? 'off' : ''}" style="--c:${(PAL[p.color] || {}).main || '#888'}">${esc(p.avatar)} ${esc(p.kind === 'bot' ? 'কম্পিউটার' : p.name)}</span>`).join('');
}
function statusPill(r) {
  if (r.closed) return '<span class="pill closed">বন্ধ করা</span>';
  return { playing: '<span class="pill playing">খেলা চলছে</span>', lobby: '<span class="pill lobby">অপেক্ষায়</span>', ended: '<span class="pill">শেষ</span>' }[r.status] || '';
}
async function loadRooms() {
  let qy = sb.from('rooms').select('*').order('updated_at', { ascending: false }).limit(60);
  if (!$('#chk-ended').checked) qy = qy.neq('status', 'ended');
  const list = await q(qy);
  rooms = new Map(list.map(r => [r.code, r]));
  renderRooms();
}
$('#chk-ended').onchange = loadRooms;
function renderRooms() {
  const el = $('#room-list');
  const list = [...rooms.values()].filter(r => $('#chk-ended').checked || r.status !== 'ended');
  if (!list.length) { el.innerHTML = '<p class="hint">এখন কোনো অনলাইন রুম খোলা নেই।</p>'; return; }
  el.innerHTML = '';
  for (const r of list) {
    const d = document.createElement('div');
    d.className = 'room';
    d.innerHTML = `<div class="rh"><span class="code">${esc(r.code)}</span>${statusPill(r)}</div>`;
    d.appendChild(boardSvg(r.state));
    d.insertAdjacentHTML('beforeend', `<div class="ppl">${people(r)}</div><small class="hint" style="margin:0">${esc(r.mode)} · শুরু ${r.started_at ? when(r.started_at) : 'হয়নি'} · শেষ খবর ${ago(r.updated_at)}</small>`);
    d.onclick = () => openRoom(r.code);
    el.appendChild(d);
  }
}
function openRoom(code) {
  const r = rooms.get(code);
  if (!r) return;
  liveRoom = code;
  modal(`<div class="bar"><h2>রুম ${esc(r.code)}</h2><span id="lr-pill">${statusPill(r)}</span></div>
    <div id="lr-board"></div>
    <div class="ppl room" style="cursor:default;padding:0;border:0;background:none"><div class="ppl" id="lr-ppl">${people(r)}</div></div>
    <p class="hint" id="lr-turn"></p>
    <label>রুম বন্ধ করার কারণ (খেলোয়াড়রা দেখবে)<input id="lr-reason" maxlength="120" placeholder="যেমন: নিয়ম ভাঙা হয়েছে"></label>
    <div class="acts"><button class="danger" id="lr-close" ${r.closed || r.status === 'ended' ? 'disabled' : ''}>রুম বন্ধ করো</button><button id="lr-x">ঠিক আছে</button></div>`, c => {
    c.querySelector('#lr-board').appendChild(boardSvg(r.state, 'big'));
    renderTurn(r);
    c.querySelector('#lr-x').onclick = closeModal;
    c.querySelector('#lr-close').onclick = async () => {
      if (!confirm(`রুম ${r.code} বন্ধ করবে? সবার খেলা থেমে যাবে।`)) return;
      await rpc('admin_close_room', { p_code: r.code, p_reason: c.querySelector('#lr-reason').value.trim() });
      toast('রুম বন্ধ করা হয়েছে');
      closeModal(); loadRooms();
    };
  });
}
function renderTurn(r) {
  const el = $('#lr-turn');
  if (!el) return;
  const s = r.state;
  if (!s || !s.colors) { el.textContent = 'খেলা এখনো শুরু হয়নি।'; return; }
  const c = s.colors[s.turn];
  el.textContent = s.phase === 'over' ? 'খেলা শেষ।' : `এখন ${COLOR_BN[c] || c}-এর চাল${s.dice ? `, ছক্কায় উঠেছে ${num(s.dice)}` : ''}।`;
}
function onRoomRow(row) {
  if (!row || !row.code) return;
  rooms.set(row.code, { ...(rooms.get(row.code) || {}), ...row });
  if (tab === 'rooms') {
    clearTimeout(roomsTimer);
    roomsTimer = setTimeout(renderRooms, 400);
  }
  if (liveRoom === row.code) {
    const r = rooms.get(row.code);
    const svg = $('#lr-board svg');
    if (svg && r.state && r.state.colors) svg._b.reset(r.state);
    $('#lr-ppl') && ($('#lr-ppl').innerHTML = people(r));
    $('#lr-pill') && ($('#lr-pill').innerHTML = statusPill(r));
    renderTurn(r);
  }
}
function listenRooms() {
  sb.channel('admin-rooms')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, p => onRoomRow(p.new))
    .subscribe();
}

// ---------------------------------------------------------------- players
let searchT = null;
$('#in-search').addEventListener('input', () => { clearTimeout(searchT); searchT = setTimeout(loadPlayers, 300); });
async function loadPlayers() {
  const s = $('#in-search').value.trim();
  let qy = sb.from('profiles').select('*').order('last_seen', { ascending: false }).limit(100);
  if (s) qy = /^[A-Za-z0-9]{6}$/.test(s) ? qy.eq('code', s.toUpperCase()) : qy.ilike('name', '%' + s.replace(/[%_]/g, '') + '%');
  const list = await q(qy);
  $('#player-rows').innerHTML = list.length ? list.map(p => `<tr class="${p.banned ? 'banned' : ''}" data-id="${esc(p.id)}">
      <td class="av">${esc(p.avatar)}</td><td>${esc(p.name)}${p.banned ? ' <span class="pill closed">নিষেধ</span>' : ''}<br><small class="hint">${esc(p.platform || '')}</small></td>
      <td>${esc(p.code)}</td><td>${num(p.coins)}</td><td>${num(p.played)} / ${num(p.won)}</td><td>${ago(p.last_seen)}</td>
      <td><button class="small">খোলো</button></td></tr>`).join('') : '<tr><td colspan="7" class="hint">কাউকে পাওয়া যায়নি</td></tr>';
  $$('#player-rows tr[data-id]').forEach(tr => tr.querySelector('button').onclick = () => openPlayer(list.find(p => p.id === tr.dataset.id)));
}
async function openPlayer(p) {
  const tx = await q(sb.from('coin_tx').select('*').eq('user_id', p.id).order('id', { ascending: false }).limit(50));
  const why = { start: 'শুরুর কয়েন', daily: 'ডেইলি বোনাস', game: 'খেলা', ad: 'বিজ্ঞাপন', purchase: 'কেনা', admin: 'অ্যাডমিন' };
  modal(`<h2>${esc(p.avatar)} ${esc(p.name)}</h2>
    <p class="hint" style="margin:0">কোড ${esc(p.code)} · ${num(p.coins)} কয়েন · লেভেলের XP ${num(p.xp)} · যোগ দিয়েছে ${when(p.created_at)}</p>
    <h3>কয়েন বাড়াও বা কমাও</h3>
    <div class="row2"><label>কত (কমাতে চাইলে মাইনাস, যেমন -100)<input id="pp-delta" type="number" step="1"></label><label>কারণ<input id="pp-reason" maxlength="120" placeholder="যেমন: প্রতিযোগিতার পুরস্কার"></label></div>
    <div class="acts"><button class="primary" id="pp-apply">কয়েন বদলাও</button></div>
    <h3>কয়েনের হিসাব (শেষ ৫০টা)</h3>
    <div class="tx-list">${tx.map(t => `<div><span>${esc(why[t.reason] || t.reason)}${t.ref ? ' · ' + esc(t.ref) : ''}</span><span class="${t.delta >= 0 ? 'plus' : 'minus'}">${t.delta >= 0 ? '+' : ''}${num(t.delta)}</span><small>${when(t.created_at)}</small></div>`).join('') || '<p class="hint">কিছু নেই</p>'}</div>
    <div class="acts"><button class="${p.banned ? '' : 'danger'}" id="pp-ban">${p.banned ? 'নিষেধ তুলে নাও' : 'নিষেধ করো'}</button><button id="pp-x">বন্ধ করো</button></div>`, c => {
    c.querySelector('#pp-x').onclick = closeModal;
    c.querySelector('#pp-apply').onclick = async () => {
      const d = parseInt(c.querySelector('#pp-delta').value, 10);
      if (!d) { toast('একটা সংখ্যা লেখো', true); return; }
      if (Math.abs(d) > 1000000) { toast('সংখ্যাটা অনেক বড়', true); return; }
      const reason = c.querySelector('#pp-reason').value.trim();
      if (!confirm(`${p.name}-এর কয়েন ${d > 0 ? '+' : ''}${d} করবে?`)) return;
      try { await rpc('admin_adjust_coins', { p_user: p.id, p_delta: d, p_reason: reason }); } catch { return; }
      toast('কয়েন বদলানো হয়েছে'); closeModal(); loadPlayers();
    };
    c.querySelector('#pp-ban').onclick = async () => {
      if (!confirm(p.banned ? `${p.name}-এর নিষেধ তুলে নেবে?` : `${p.name}-কে নিষেধ করবে? সে অনলাইন একাউন্ট আর কয়েন ব্যবহার করতে পারবে না, তার খোলা রুম বন্ধ হবে।`)) return;
      await rpc('admin_ban', { p_user: p.id, p_banned: !p.banned });
      toast(p.banned ? 'নিষেধ তোলা হয়েছে' : 'নিষেধ করা হয়েছে'); closeModal(); loadPlayers();
    };
  });
}

// ---------------------------------------------------------------- events
async function loadEvents() {
  const list = await q(sb.from('events').select('*').order('starts_at', { ascending: false }).limit(100));
  const now = Date.now();
  $('#event-list').innerHTML = list.length ? list.map(e => {
    const live = e.active && new Date(e.starts_at) <= now && new Date(e.ends_at) > now;
    return `<div class="item" data-id="${e.id}"><span class="em">${esc(e.emoji)}</span><span class="tx"><b>${esc(e.title)} ${live ? '<span class="pill playing">এখন চলছে</span>' : e.active ? '' : '<span class="pill">বন্ধ</span>'}</b>
      <small>${esc(e.body)}</small><small>${when(e.starts_at)} থেকে ${when(e.ends_at)} · কয়েন ${num(e.coin_multiplier)}× · ডেইলি +${num(e.daily_bonus_extra)}</small></span>
      <span class="acts"><button class="small ed">বদলাও</button><button class="small danger del">মুছে ফেলো</button></span></div>`;
  }).join('') : '<p class="hint">কোনো ইভেন্ট নেই।</p>';
  $$('#event-list .item').forEach(it => {
    const e = list.find(x => String(x.id) === it.dataset.id);
    it.querySelector('.ed').onclick = () => editEvent(e);
    it.querySelector('.del').onclick = async () => { if (!confirm(`"${e.title}" মুছে ফেলবে?`)) return; await q(sb.from('events').delete().eq('id', e.id)); toast('মুছে ফেলা হয়েছে'); loadEvents(); };
  });
}
$('#btn-new-event').onclick = () => editEvent(null);
function editEvent(e) {
  const d = e || { title: '', body: '', emoji: '🎉', starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 7 * 864e5).toISOString(), coin_multiplier: 2, daily_bonus_extra: 0, active: true };
  modal(`<h2>${e ? 'ইভেন্ট বদলাও' : 'নতুন ইভেন্ট'}</h2>
    <div class="row2"><label>নাম<input id="ev-title" maxlength="60" value="${esc(d.title)}"></label><label>ইমোজি<input id="ev-emoji" maxlength="4" value="${esc(d.emoji)}"></label></div>
    <label>লেখা (খেলোয়াড়রা দেখবে)<input id="ev-body" maxlength="120" value="${esc(d.body)}"></label>
    <div class="row2"><label>শুরু<input id="ev-start" type="datetime-local" value="${toLocalInput(d.starts_at)}"></label><label>শেষ<input id="ev-end" type="datetime-local" value="${toLocalInput(d.ends_at)}"></label></div>
    <div class="row2"><label>খেলার কয়েন কত গুণ (১ থেকে ৫)<input id="ev-mult" type="number" min="1" max="5" step="0.5" value="${d.coin_multiplier}"></label><label>ডেইলি বোনাসে বাড়তি (০ থেকে ১০০০)<input id="ev-extra" type="number" min="0" max="1000" step="10" value="${d.daily_bonus_extra}"></label></div>
    <label class="chk"><input type="checkbox" id="ev-active" ${d.active ? 'checked' : ''}> চালু</label>
    <label class="chk"><input type="checkbox" id="ev-notify" ${e ? '' : 'checked'}> সবাইকে খবর পাঠাও</label>
    <div class="acts"><button id="ev-x">বাতিল</button><button class="primary" id="ev-save">সেভ করো</button></div>`, c => {
    c.querySelector('#ev-x').onclick = closeModal;
    c.querySelector('#ev-save').onclick = async () => {
      const row = {
        title: c.querySelector('#ev-title').value.trim(), body: c.querySelector('#ev-body').value.trim(), emoji: c.querySelector('#ev-emoji').value.trim() || '🎉',
        starts_at: fromLocalInput(c.querySelector('#ev-start').value), ends_at: fromLocalInput(c.querySelector('#ev-end').value),
        coin_multiplier: Math.min(5, Math.max(1, +c.querySelector('#ev-mult').value || 1)), daily_bonus_extra: Math.min(1000, Math.max(0, parseInt(c.querySelector('#ev-extra').value, 10) || 0)),
        active: c.querySelector('#ev-active').checked,
      };
      if (!row.title || !row.starts_at || !row.ends_at) { toast('নাম, শুরু আর শেষ লাগবে', true); return; }
      if (new Date(row.ends_at) <= new Date(row.starts_at)) { toast('শেষের সময় শুরুর পরে হতে হবে', true); return; }
      try { e ? await q(sb.from('events').update(row).eq('id', e.id)) : await q(sb.from('events').insert(row)); } catch { return; }
      if (c.querySelector('#ev-notify').checked) await rpc('admin_notify', { p_user: null, p_title: `${row.emoji} ${row.title}`, p_body: row.body, p_kind: 'event' }).catch(() => {});
      toast('সেভ হয়েছে'); closeModal(); loadEvents();
    };
  });
}

// ---------------------------------------------------------------- offers
async function loadOffers() {
  const list = await q(sb.from('offers').select('*').order('sort', { ascending: true }).order('id', { ascending: true }));
  $('#offer-list').innerHTML = list.length ? list.map(o => `<div class="item" data-id="${o.id}"><span class="em">🪙</span><span class="tx">
      <b>${esc(o.title)} ${o.badge ? `<span class="pill lobby">${esc(o.badge)}</span>` : ''} ${o.active ? '' : '<span class="pill">বন্ধ</span>'}</b>
      <small>প্রোডাক্ট আইডি: ${esc(o.product_id)} · ${num(o.coins)} কয়েন${o.bonus ? ' + ' + num(o.bonus) + ' বোনাস' : ''} · ক্রম ${num(o.sort)}</small>
      <small>${when(o.starts_at)} থেকে${o.ends_at ? ' ' + when(o.ends_at) + ' পর্যন্ত' : ', শেষের তারিখ নেই'}</small></span>
      <span class="acts"><button class="small ed">বদলাও</button><button class="small danger del">মুছে ফেলো</button></span></div>`).join('') : '<p class="hint">কোনো অফার নেই। Play Console-এ in-app product বানিয়ে এখানে যোগ করো।</p>';
  $$('#offer-list .item').forEach(it => {
    const o = list.find(x => String(x.id) === it.dataset.id);
    it.querySelector('.ed').onclick = () => editOffer(o);
    it.querySelector('.del').onclick = async () => { if (!confirm(`"${o.title}" মুছে ফেলবে? এর বদলে "বন্ধ" করে রাখাও যায়।`)) return; await q(sb.from('offers').delete().eq('id', o.id)); toast('মুছে ফেলা হয়েছে'); loadOffers(); };
  });
}
$('#btn-new-offer').onclick = () => editOffer(null);
function editOffer(o) {
  const d = o || { product_id: '', title: '', coins: 1000, bonus: 0, badge: '', starts_at: new Date().toISOString(), ends_at: null, active: true, sort: 0 };
  modal(`<h2>${o ? 'অফার বদলাও' : 'নতুন অফার'}</h2>
    <div class="row2"><label>প্রোডাক্ট আইডি (Play Console-এর মতো হুবহু)<input id="of-pid" maxlength="100" value="${esc(d.product_id)}" placeholder="যেমন coins_1000"></label><label>নাম<input id="of-title" maxlength="40" value="${esc(d.title)}" placeholder="যেমন এক থলে কয়েন"></label></div>
    <div class="row2"><label>কয়েন<input id="of-coins" type="number" min="1" value="${d.coins}"></label><label>বোনাস কয়েন<input id="of-bonus" type="number" min="0" value="${d.bonus}"></label></div>
    <div class="row2"><label>ছোট লেবেল (যেমন "সেরা দাম")<input id="of-badge" maxlength="16" value="${esc(d.badge)}"></label><label>ক্রম (ছোট সংখ্যা আগে)<input id="of-sort" type="number" value="${d.sort}"></label></div>
    <div class="row2"><label>শুরু<input id="of-start" type="datetime-local" value="${toLocalInput(d.starts_at)}"></label><label>শেষ (খালি = শেষ নেই)<input id="of-end" type="datetime-local" value="${toLocalInput(d.ends_at)}"></label></div>
    <label class="chk"><input type="checkbox" id="of-active" ${d.active ? 'checked' : ''}> চালু</label>
    <div class="acts"><button id="of-x">বাতিল</button><button class="primary" id="of-save">সেভ করো</button></div>`, c => {
    c.querySelector('#of-x').onclick = closeModal;
    c.querySelector('#of-save').onclick = async () => {
      const row = {
        product_id: c.querySelector('#of-pid').value.trim(), title: c.querySelector('#of-title').value.trim(),
        coins: parseInt(c.querySelector('#of-coins').value, 10) || 0, bonus: Math.max(0, parseInt(c.querySelector('#of-bonus').value, 10) || 0),
        badge: c.querySelector('#of-badge').value.trim(), sort: parseInt(c.querySelector('#of-sort').value, 10) || 0,
        starts_at: fromLocalInput(c.querySelector('#of-start').value) || new Date().toISOString(), ends_at: fromLocalInput(c.querySelector('#of-end').value),
        active: c.querySelector('#of-active').checked,
      };
      if (!/^[a-z0-9][a-z0-9._]{0,99}$/.test(row.product_id)) { toast('প্রোডাক্ট আইডিতে ছোট হাতের ইংরেজি অক্ষর, সংখ্যা, _ আর . চলে', true); return; }
      if (!row.title || row.coins < 1) { toast('নাম আর কয়েন লাগবে', true); return; }
      try { o ? await q(sb.from('offers').update(row).eq('id', o.id)) : await q(sb.from('offers').insert(row)); } catch { return; }
      toast('সেভ হয়েছে'); closeModal(); loadOffers();
    };
  });
}

// ---------------------------------------------------------------- notifications
$('#nt-to').onchange = () => $('#nt-code-row').classList.toggle('hidden', $('#nt-to').value !== 'one');
$('#notify-form').addEventListener('submit', async e => {
  e.preventDefault();
  let user = null, who = 'সবাইকে';
  if ($('#nt-to').value === 'one') {
    const code = $('#nt-code').value.trim().toUpperCase();
    const p = await q(sb.from('profiles').select('id,name').eq('code', code).maybeSingle());
    if (!p) { toast('এই কোডে কাউকে পাওয়া যায়নি', true); return; }
    user = p.id; who = p.name + '-কে';
  }
  const title = $('#nt-title').value.trim(), body = $('#nt-body').value.trim(), kind = $('#nt-kind').value;
  if (!title) return;
  if (!confirm(`${who} এই খবর পাঠাবে?\n\n${title}\n${body}`)) return;
  try { await rpc('admin_notify', { p_user: user, p_title: title, p_body: body, p_kind: kind }); } catch { return; }
  let note = 'খবর পাঠানো হয়েছে।';
  if ($('#nt-push').checked) {
    const { data, error } = await sb.functions.invoke('send-push', { body: { user_id: user, title, body } });
    note += error ? ' ফোনে পুশ যায়নি: send-push ফাংশন চালু আছে কিনা দেখো।' : ` ফোনে পুশ গেছে ${num((data && data.sent) || 0)} জনকে।`;
  }
  $('#nt-msg').textContent = note;
  toast('পাঠানো হয়েছে');
  $('#nt-title').value = ''; $('#nt-body').value = '';
  loadSent();
});
async function loadSent() {
  const all = await q(sb.from('notifications').select('*').neq('kind', 'invite').order('id', { ascending: false }).limit(60));
  const list = all.filter(n => ['admin', 'event', 'offer'].includes(n.kind)).slice(0, 30);
  $('#sent-list').innerHTML = list.length ? list.map(n => `<div class="item" data-id="${n.id}"><span class="tx"><b>${esc(n.title)}</b><small>${esc(n.body)}</small><small>${n.user_id ? 'একজনকে' : 'সবাইকে'} · ${when(n.created_at)}</small></span><span class="acts"><button class="small danger">মুছে ফেলো</button></span></div>`).join('') : '<p class="hint">এখনো কিছু পাঠানো হয়নি।</p>';
  $$('#sent-list .item').forEach(it => it.querySelector('button').onclick = async () => { await q(sb.from('notifications').delete().eq('id', it.dataset.id)); loadSent(); });
}

// ---------------------------------------------------------------- settings
async function loadConfig() {
  const list = await q(sb.from('app_config').select('*').order('key', { ascending: true }));
  const SWITCHES = ['ai_mode_enabled', 'local_mode_enabled', 'ai_players_enabled', 'coins_online_only', 'stakes_enabled', 'stake_fee_pct', 'stake_min', 'stake_max'];
  const rank = c => { const i = SWITCHES.indexOf(c.key); return i < 0 ? 99 : i; };
  const rows = list.filter(c => typeof c.value !== 'object' || c.value === null).sort((a, b) => rank(a) - rank(b));
  $('#config-rows').innerHTML = rows.map((c, n) => {
    const v = c.value;
    const input = typeof v === 'boolean'
      ? `<select data-k="${esc(c.key)}" data-t="b"><option value="true" ${v ? 'selected' : ''}>চালু</option><option value="false" ${v ? '' : 'selected'}>বন্ধ</option></select>`
      : `<input data-k="${esc(c.key)}" data-t="n" type="number" step="any" min="0" value="${esc(v)}">`;
    const head = n === 0 && rank(c) < 99 ? '<tr class="cfg-h"><th colspan="2">খেলার ধরন, কয়েন আর টেবিল: চালু বা বন্ধ</th></tr>'
      : rank(c) === 99 && n > 0 && rank(rows[n - 1]) < 99 ? '<tr class="cfg-h"><th colspan="2">কয়েন, বিজ্ঞাপন আর সময়</th></tr>' : '';
    return `${head}<tr class="${rank(c) < 99 ? 'cfg-sw' : ''}"><td>${esc(c.note || c.key)}<small>${esc(c.key)}</small></td><td>${input}</td></tr>`;
  }).join('');
}
$('#btn-save-config').onclick = async () => {
  const rows = $$('#config-rows [data-k]').map(el => ({ key: el.dataset.k, value: el.dataset.t === 'b' ? el.value === 'true' : Number(el.value) }));
  if (rows.some(r => typeof r.value === 'number' && (!isFinite(r.value) || r.value < 0))) { toast('সংখ্যাগুলো ঠিক আছে কিনা দেখো', true); return; }
  for (const r of rows) await q(sb.from('app_config').update({ value: r.value }).eq('key', r.key));
  toast('সেটিংস সেভ হয়েছে');
};

// ---------------------------------------------------------------- AI players
const LEVELS = { 1: 'সহজ', 2: 'মাঝারি', 3: 'কঠিন' };
let aiDraft = [];
async function loadAi() {
  const row = (await q(sb.from('app_config').select('value').eq('key', 'ai_players')))[0];
  aiDraft = normalizeAi(row && row.value).map(a => JSON.parse(JSON.stringify(a)));
  renderAi();
}
function renderAi() {
  $('#ai-list').innerHTML = aiDraft.map((a, i) => `<div class="item ai-item" data-i="${i}">
    <span class="em">${esc(a.avatar)}</span>
    <span class="tx"><b>${esc(a.name)} <i class="ai-tag">AI</i></b><small>${LEVELS[a.level]} · ${Object.values(a.lines).reduce((n, l) => n + l.length, 0)}টা কথা</small></span>
    <span class="acts"><button class="small" data-a="hear">🔊 শোনো</button><button class="small" data-a="edit">বদলাও</button><button class="small danger" data-a="del">মুছে ফেলো</button></span></div>`).join('')
    || '<p class="hint">কোনো AI নেই। সেভ করলে খেলায় আগের ৪ জন বসবে।</p>';
  $$('#ai-list .item').forEach(it => {
    const i = +it.dataset.i;
    it.querySelector('[data-a=edit]').onclick = () => editAi(i);
    it.querySelector('[data-a=del]').onclick = () => { aiDraft.splice(i, 1); renderAi(); toast('মুছে ফেলা হয়েছে, সেভ করতে ভুলো না'); };
    it.querySelector('[data-a=hear]').onclick = () => {
      const a = aiDraft[i], line = (a.lines.start[0] || a.lines.six[0] || a.name);
      if (!speak(line, { pitch: a.pitch, rate: a.rate })) toast(canSpeak() ? 'শোনানো গেল না' : 'এই ব্রাউজারে বাংলা কণ্ঠ নেই। খেলায় তখন কথাগুলো লেখায় দেখায়।', !canSpeak());
    };
  });
}
function editAi(i) {
  const isNew = i == null;
  const a = isNew ? { name: '', avatar: '🦊', level: 2, pitch: 1, rate: 1, lines: Object.fromEntries(Object.keys(EVENTS).map(k => [k, []])) } : aiDraft[i];
  modal(`<h2>${isNew ? 'নতুন AI খেলোয়াড়' : 'AI খেলোয়াড় বদলাও'}</h2>
    <div class="row2"><label>নাম (১৬ অক্ষর)<input id="ai-name" maxlength="16" value="${esc(a.name)}"></label><label>ছবি (একটা ইমোজি)<input id="ai-av" maxlength="4" value="${esc(a.avatar)}"></label></div>
    <div class="row2"><label>কঠিনতা<select id="ai-level">${[1, 2, 3].map(l => `<option value="${l}" ${a.level === l ? 'selected' : ''}>${LEVELS[l]}</option>`).join('')}</select></label>
    <label>কণ্ঠ: উঁচু-নিচু (০.৫ থেকে ২)<input id="ai-pitch" type="number" min="0.5" max="2" step="0.1" value="${a.pitch}"></label></div>
    <label>কথার গতি (০.৬ থেকে ১.৬)<input id="ai-rate" type="number" min="0.6" max="1.6" step="0.1" value="${a.rate}"></label>
    <p class="hint">প্রতিটা ঘরে এক লাইনে একটা কথা। খেলায় ঘটনা ঘটলে এর মধ্যে থেকে একটা বলে।</p>
    ${Object.entries(EVENTS).map(([k, label]) => `<label>${esc(label)}<textarea data-ev="${k}" rows="2" maxlength="1200">${esc(a.lines[k].join('\n'))}</textarea></label>`).join('')}
    <div class="acts"><button id="ai-x">বাতিল</button><button class="primary" id="ai-ok">ঠিক আছে</button></div>`, c => {
    c.querySelector('#ai-x').onclick = closeModal;
    c.querySelector('#ai-ok').onclick = () => {
      const lines = {};
      c.querySelectorAll('[data-ev]').forEach(t => { lines[t.dataset.ev] = t.value.split('\n'); });
      const raw = { name: c.querySelector('#ai-name').value, avatar: c.querySelector('#ai-av').value, level: +c.querySelector('#ai-level').value, pitch: +c.querySelector('#ai-pitch').value, rate: +c.querySelector('#ai-rate').value, lines };
      if (!raw.name.trim()) { toast('নাম লাগবে', true); return; }
      const clean = normalizeAi([raw])[0];
      if (isNew) aiDraft.push(clean); else aiDraft[i] = clean;
      closeModal(); renderAi(); toast('ঠিক আছে, এবার সেভ করো');
    };
  });
}
$('#btn-new-ai').onclick = () => { if (aiDraft.length >= 12) { toast('সর্বোচ্চ ১২ জন', true); return; } editAi(null); };
$('#btn-ai-default').onclick = () => { aiDraft = DEFAULT_AI.map(a => JSON.parse(JSON.stringify(a))); renderAi(); toast('আগের ৪ জন ফিরেছে, সেভ করতে ভুলো না'); };
$('#btn-save-ai').onclick = async () => {
  const value = aiDraft.length ? normalizeAi(aiDraft) : [];
  try { await q(sb.from('app_config').upsert({ key: 'ai_players', value, note: 'AI খেলোয়াড়দের তালিকা (অ্যাডমিনের AI ট্যাব থেকে বদলাও)' }, { onConflict: 'key' })); } catch { return; }
  toast('AI খেলোয়াড় সেভ হয়েছে');
};

boot();
