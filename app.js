'use strict';
/* =====================================================================
   Budík – chytrý budík a ranní přehled pro starý iPhone
   Při každé změně zvyš APP_VERSION a stejné číslo dej do version.json,
   telefon pak nabídne „Aktualizovat“.
   ===================================================================== */
const APP_VERSION = '1.2.0';

const $ = id => document.getElementById(id);
const DAYS = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const DAYS_LONG = ['pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota', 'neděle'];
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

/* ---------- Úložiště (vše jen v telefonu) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const DEFAULTS = {
  mode: 'classic',                 // 'classic' | 'smart'
  alarmTime: '07:00', days: [true, true, true, true, true, false, false],
  prep: 90,                        // chytrý režim: minuty před první výukou
  freeMode: 'time', freeTime: '09:00',
  sunrise: 15, sound: 'chime',
  lessonAlert: 20,
  city: 'Bergen', lat: 60.3913, lon: 5.3221,
  nightAuto: true, nightFrom: '23:30', nightTo: '06:30',
  eveFrom: '16:00', tmrwFrom: '20:00'   // od kdy ukazovat předpověď na večer+noc a na zítřek
};
let S = Object.assign({}, DEFAULTS, store.get('settings', {}));
let lessons = store.get('lessons', []);   // {id, name, day (0=Po), start, end, room}
let sleepLog = store.get('sleep', []);    // {id, bed: ms|null, wake: ms|null}
let st = Object.assign({ phase: 'day', phaseSince: Date.now(), plan: null, snoozeUntil: null, lastFired: null, lessonAlerted: {} },
  store.get('state', {}));
// st.plan = jednorázový budík z „Dobrou noc“: {at: ms|null, until: ms}

const saveSettings = () => store.set('settings', S);
const saveLessons = () => store.set('lessons', lessons);
const saveSleep = () => store.set('sleep', sleepLog);
const saveState = () => store.set('state', st);

/* ---------- Pomocné funkce pro čas ---------- */
const pad = n => String(n).padStart(2, '0');
const hm = d => `${d.getHours()}:${pad(d.getMinutes())}`;
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const dayIdx = d => (d.getDay() + 6) % 7;
const atTime = (date, t) => { const d = new Date(date); const [h, m] = t.split(':').map(Number); d.setHours(h, m, 0, 0); return d; };
const addDays = (date, n) => { const d = new Date(date); d.setDate(d.getDate() + n); return d; };
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const fmtDur = mins => { mins = Math.round(mins); const h = Math.floor(mins / 60), m = mins % 60; return h ? `${h} h ${m} min` : `${m} min`; };
const uid = () => Math.random().toString(36).slice(2, 9);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateFmt = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' });
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
function dayLabel(d, now = new Date()) {
  if (sameDay(d, now)) return 'dnes';
  if (sameDay(d, addDays(now, 1))) return 'zítra';
  return DAYS_LONG[dayIdx(d)];
}
const toLocalInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/* =====================================================================
   BUDÍK
   ===================================================================== */
const lessonsOn = date => lessons.filter(l => l.day === dayIdx(date)).sort((a, b) => toMin(a.start) - toMin(b.start));

// Kdy vstávat v daný den podle zvoleného režimu
function wakeFor(date) {
  if (S.mode === 'smart') {
    const first = lessonsOn(date)[0];
    if (first) return { at: new Date(atTime(date, first.start) - S.prep * MIN), reason: `${cap(dayLabel(date))} máš ${first.name} v ${first.start} (+ ${fmtDur(S.prep)} na přípravu)`, lesson: first };
    if (S.freeMode === 'time') return { at: atTime(date, S.freeTime), reason: `${cap(dayLabel(date))} nemáš výuku, výchozí čas` };
    return { at: null, reason: `${cap(dayLabel(date))} nemáš výuku` };
  }
  if (S.days[dayIdx(date)]) return { at: atTime(date, S.alarmTime), reason: 'Klasický budík' };
  return { at: null, reason: `${cap(dayLabel(date))} budík nastavený nemáš` };
}

// Nejbližší budík po čase `from`
function nextAlarm(from = new Date()) {
  if (st.snoozeUntil) return new Date(st.snoozeUntil);
  if (st.plan && from < st.plan.until) return st.plan.at && st.plan.at > from ? new Date(st.plan.at) : null;
  const planEnd = st.plan ? st.plan.until : 0;
  for (let i = 0; i < 8; i++) {
    const w = wakeFor(addDays(from, i));
    if (w.at && w.at > from && w.at > planEnd) return w.at;
  }
  return null;
}

function alarmText(next, now = new Date()) {
  if (!next) return '⏰ budík vypnutý';
  const mins = (next - now) / MIN;
  return `⏰ ${st.snoozeUntil ? 'odloženo · ' : ''}${dayLabel(next, now)} ${hm(next)} · za ${fmtDur(Math.max(0, mins))}${S.mode === 'smart' && !st.snoozeUntil ? ' · chytrý' : ''}`;
}

let ringing = false, ringTimeout = null;
function checkAlarm(now) {
  if (ringing) return;
  const cand = nextAlarm(new Date(now - MIN));
  if (cand && cand <= now && now - cand < 10 * MIN && st.lastFired !== cand.getTime()) {
    st.lastFired = cand.getTime();
    st.snoozeUntil = null;
    saveState();
    startRinging();
    return;
  }
  // Svítání
  const next = nextAlarm(now);
  let op = 0;
  if (next && S.sunrise > 0) {
    const left = (next - now) / MIN;
    if (left <= S.sunrise) op = Math.min(1, Math.max(0, 1 - left / S.sunrise));
  }
  $('sunrise').style.opacity = op;
  document.body.classList.toggle('dawn', op > 0);
}

function startRinging() {
  ringing = true;
  $('ringOverlay').classList.add('show');
  $('sunrise').style.opacity = 1;
  document.body.classList.add('dawn');
  playLoop(S.sound, 60);
  // po 10 minutách zvonění samo ztichne
  clearTimeout(ringTimeout);
  ringTimeout = setTimeout(() => { if (ringing) stopAlarm(); }, 10 * MIN);
  tick();
}
function endRinging() {
  ringing = false; clearTimeout(ringTimeout); stopSound();
  $('ringOverlay').classList.remove('show');
}
function stopAlarm() {
  endRinging();
  st.snoozeUntil = null;
  setPhase('morning');
  unlock();
}
$('stopBtn').onclick = stopAlarm;
$('snoozeBtn').onclick = () => {
  endRinging();
  st.snoozeUntil = Date.now() + 9 * MIN; saveState();
  unlock(); tick();
};

/* ---------- Fáze dne: day / night / morning ---------- */
function setPhase(p) {
  st.phase = p; st.phaseSince = Date.now(); saveState(); render();
}

/* =====================================================================
   DOBROU NOC / DOBRÉ RÁNO
   ===================================================================== */
let gn = null; // rozpracovaný návrh {target, at}
function openGoodNight() {
  unlock();
  const now = new Date();
  const target = now.getHours() < 12 ? now : addDays(now, 1);
  const w = wakeFor(target);
  gn = { target, at: w.at ? w.at.getTime() : null, reason: w.reason };
  renderGoodNight();
  $('goodNightOverlay').classList.add('show');
}
function renderGoodNight() {
  $('gnReason').textContent = gn.reason;
  const t = $('gnTime');
  if (gn.at) {
    t.className = 'gnTime'; t.textContent = hm(new Date(gn.at));
    const mins = (gn.at - Date.now()) / MIN;
    $('gnSleep').textContent = mins > 0 ? `Vyspíš se ${fmtDur(mins)}${mins < 7 * 60 ? ' 😬' : ''}` : '';
  } else {
    t.className = 'gnTime none'; t.textContent = 'Bez budíku 😴';
    $('gnSleep').textContent = 'Ráno klepni na „Dobré ráno“, až vstaneš.';
  }
}
$('gnMinus').onclick = () => { if (!gn.at) gn.at = atTime(gn.target, S.mode === 'smart' ? S.freeTime : S.alarmTime).getTime(); else gn.at -= 15 * MIN; gn.reason = 'Upraveno ručně'; renderGoodNight(); };
$('gnPlus').onclick = () => { if (!gn.at) gn.at = atTime(gn.target, S.mode === 'smart' ? S.freeTime : S.alarmTime).getTime(); else gn.at += 15 * MIN; gn.reason = 'Upraveno ručně'; renderGoodNight(); };
$('gnNone').onclick = () => { gn.at = null; gn.reason = 'Budík vypnutý jen na tuhle noc'; renderGoodNight(); };
$('gnCancel').onclick = () => $('goodNightOverlay').classList.remove('show');
$('gnConfirm').onclick = () => {
  const now = Date.now();
  const until = Math.max(atTime(gn.target, '14:00').getTime(), (gn.at || 0) + 2 * HOUR);
  st.plan = { at: gn.at, until };
  st.snoozeUntil = null;
  const open = openEntry();
  if (open) open.bed = now; else sleepLog.push({ id: uid(), bed: now, wake: null });
  saveSleep();
  $('goodNightOverlay').classList.remove('show');
  setPhase('night');
};

// Otevřený záznam = šel jsem spát v posledních 18 h a ještě jsem nevstal
function openEntry() {
  const e = sleepLog[sleepLog.length - 1];
  return e && e.bed && !e.wake && Date.now() - e.bed < 18 * HOUR ? e : null;
}

function goodMorning() {
  const now = new Date();
  const e = openEntry();
  if (e) e.wake = now.getTime(); else sleepLog.push({ id: uid(), bed: null, wake: now.getTime() });
  saveSleep();
  // vstal jsem → dnešní budíky do 14:00 už nezvoní
  st.snoozeUntil = null;
  if (now.getHours() < 14) st.plan = { at: null, until: atTime(now, '14:00').getTime() };
  setPhase('day');
  $('sunrise').style.opacity = 0;
  showSummary(e);
}
$('goodMorningBtn').onclick = goodMorning;
$('nightMorningBtn').onclick = goodMorning;
$('nightBackBtn').onclick = () => {
  // „Ještě nespím“ – zrušit dnešní „Dobrou noc“
  const e = openEntry(); if (e) { sleepLog = sleepLog.filter(x => x !== e); saveSleep(); }
  st.plan = null; setPhase('day');
};
$('goodNightBtn').onclick = openGoodNight;

// V noci klepnutí ukáže ovládání na pár sekund
let nightCtlTimer = null;
$('nightView').addEventListener('click', e => {
  if (e.target.closest('button')) return;
  $('nightControls').classList.add('show');
  clearTimeout(nightCtlTimer);
  nightCtlTimer = setTimeout(() => $('nightControls').classList.remove('show'), 6000);
});

/* ---------- Ranní přehled ---------- */
function showSummary(entry) {
  $('sumSleep').textContent = entry && entry.bed ? `Spal jsi ${fmtDur((entry.wake - entry.bed) / MIN)} (${hm(new Date(entry.bed))} → ${hm(new Date(entry.wake))})` : '';
  $('sumWeather').innerHTML = W ? weatherBlock(true) : '';
  const today = lessonsOn(new Date());
  $('sumLessons').innerHTML = `<div class="sumBlock"><h3>Dnešní výuka</h3>${today.length
    ? today.map(l => `<div><b>${esc(l.start)}</b> ${esc(l.name)}${l.room ? ` <span class="muted">· ${esc(l.room)}</span>` : ''}</div>`).join('')
    : '<div class="muted">Dnes nemáš žádnou výuku 🎉</div>'}</div>`;
  $('summaryOverlay').classList.add('show');
}
$('sumClose').onclick = () => $('summaryOverlay').classList.remove('show');

/* =====================================================================
   UPOZORNĚNÍ NA VÝUKU
   ===================================================================== */
function checkLessons(now) {
  if (!S.lessonAlert || ringing) return;
  const dk = now.toDateString();
  for (const l of lessonsOn(now)) {
    const start = atTime(now, l.start), alertAt = new Date(start - S.lessonAlert * MIN);
    const key = dk + '|' + l.id;
    if (now >= alertAt && now < start && !st.lessonAlerted[key]) {
      st.lessonAlerted = Object.fromEntries(Object.entries(st.lessonAlerted).filter(([k]) => k.startsWith(dk)));
      st.lessonAlerted[key] = true; saveState();
      const mins = Math.round((start - now) / MIN);
      $('lessonText').textContent = `Za ${mins} min: ${l.name}`;
      $('lessonSub').textContent = `${l.start}–${l.end}${l.room ? ' · ' + l.room : ''}`;
      $('lessonOverlay').classList.add('show');
      playOnce('chime');
    }
  }
}
$('lessonOk').onclick = () => $('lessonOverlay').classList.remove('show');


/* =====================================================================
   POČASÍ (MET Norway model přes Open-Meteo, bez klíče)
   ===================================================================== */
const WMO = {
  0: ['☀️', 'Jasno'], 1: ['🌤️', 'Skoro jasno'], 2: ['⛅', 'Polojasno'], 3: ['☁️', 'Zataženo'],
  45: ['🌫️', 'Mlha'], 48: ['🌫️', 'Mlha s námrazou'], 51: ['🌦️', 'Mrholení'], 53: ['🌦️', 'Mrholení'], 55: ['🌧️', 'Silné mrholení'],
  56: ['🌧️', 'Mrznoucí mrholení'], 57: ['🌧️', 'Mrznoucí mrholení'],
  61: ['🌧️', 'Slabý déšť'], 63: ['🌧️', 'Déšť'], 65: ['🌧️', 'Silný déšť'], 66: ['🌧️', 'Mrznoucí déšť'], 67: ['🌧️', 'Mrznoucí déšť'],
  71: ['🌨️', 'Slabé sněžení'], 73: ['🌨️', 'Sněžení'], 75: ['❄️', 'Silné sněžení'], 77: ['🌨️', 'Sněhová zrna'],
  80: ['🌦️', 'Přeháňky'], 81: ['🌧️', 'Přeháňky'], 82: ['⛈️', 'Prudké přeháňky'], 85: ['🌨️', 'Sněhové přeháňky'], 86: ['🌨️', 'Sněhové přeháňky'],
  95: ['⛈️', 'Bouřka'], 96: ['⛈️', 'Bouřka s kroupami'], 99: ['⛈️', 'Bouřka s kroupami']
};
const wmo = c => WMO[c] || ['🌡️', ''];
let W = store.get('weather', null);

async function loadWeather() {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${S.lat}&longitude=${S.lon}&models=metno_seamless` +
      `&current=temperature_2m,apparent_temperature,weather_code,precipitation,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&hourly=temperature_2m,weather_code,precipitation,snowfall,wind_speed_10m` +
      `&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,daylight_duration,precipitation_sum` +
      `&wind_speed_unit=ms&timezone=auto&forecast_days=3`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(r.status);
    W = await r.json(); W.fetched = Date.now();
    store.set('weather', W);
  } catch (e) { /* zůstanou poslední uložená data */ }
  renderWeather();
}

// Jedna věta: prší/sněží, kdy přestane / začne
function weatherSentence() {
  const h = W.hourly, now = Date.now();
  let i0 = h.time.findIndex(t => new Date(t).getTime() + HOUR > now);
  if (i0 < 0) return '';
  const wet = i => (h.precipitation[i] ?? 0) >= 0.2;
  const snowy = i => (h.snowfall[i] ?? 0) > 0 || [71, 73, 75, 77, 85, 86].includes(h.weather_code[i]) || (wet(i) && h.temperature_2m[i] <= 0.5);
  const at = i => { const d = new Date(h.time[i]); return `${sameDay(d, new Date()) ? '' : d.getHours() < 6 ? 'v noci ' : 'zítra '}kolem ${d.getHours()}:00`; };
  const end = Math.min(h.time.length, i0 + 16);
  if (wet(i0) || (W.current.precipitation ?? 0) >= 0.1) {
    const kind = snowy(i0) ? 'Sněží' : 'Prší';
    for (let j = i0 + 1; j < end; j++) if (!wet(j) && !wet(j + 1)) return `${kind}, přestane ${at(j)}`;
    return `${kind} i dalších ${end - i0} hodin ☂️`;
  }
  for (let j = i0 + 1; j < end; j++) if (wet(j)) return `${cap(at(j))} začne ${snowy(j) ? 'sněžit' : 'pršet'} ☂️`;
  return 'Bez srážek, deštník netřeba';
}

function weatherBlock(big, hideToday) {
  const c = W.current, d = W.daily, [ic, txt] = wmo(c.weather_code);
  const light = d.daylight_duration ? fmtDur(d.daylight_duration[0] / 60) : '';
  const sr = d.sunrise[0].slice(11), ss = d.sunset[0].slice(11);
  if (big) {
    const h = W.hourly, now = Date.now();
    const i0 = Math.max(0, h.time.findIndex(t => new Date(t).getTime() > now));
    let hours = '';
    for (let i = i0; i < i0 + 10 && i < h.time.length; i += 2)
      hours += `<span style="display:inline-block;min-width:52px;text-align:center"><span class="muted">${new Date(h.time[i]).getHours()}:00</span><br>${wmo(h.weather_code[i])[0]} ${Math.round(h.temperature_2m[i])}°</span>`;
    return `<div class="sumBlock"><h3>Počasí · ${esc(S.city)}</h3>
      <div class="wNow"><span class="sumTemp">${ic} ${Math.round(c.temperature_2m)}°</span>
      <span>${txt}<div class="small-muted">pocitově ${Math.round(c.apparent_temperature)}° · vítr ${Math.round(c.wind_speed_10m)} m/s</div></span></div>
      <div class="wSentence"><b>${weatherSentence()}</b></div>
      <div class="small-muted">Dnes ↑ ${Math.round(d.temperature_2m_max[0])}° ↓ ${Math.round(d.temperature_2m_min[0])}° · 🌅 ${sr} · 🌇 ${ss} · světla ${light}</div>
      <div style="margin-top:10px">${hours}</div></div>`;
  }
  return `<div class="wNow"><span class="temp">${ic} ${Math.round(c.temperature_2m)}°</span>
    <span>${txt}<div class="small-muted">pocitově ${Math.round(c.apparent_temperature)}° · vítr ${Math.round(c.wind_speed_10m)} m/s</div></span></div>
    <div class="wSentence">${weatherSentence()}</div>
    ${hideToday ? '' : `<div class="small-muted">↑ ${Math.round(d.temperature_2m_max[0])}° ↓ ${Math.round(d.temperature_2m_min[0])}° · 🌅 ${sr} · 🌇 ${ss} · světla ${light}</div>`}`;
}

function renderWeather() {
  renderDay();   // day.js
  const now = new Date();
  lastFcKey = `${now.getHours()}:${now.getMinutes()}|${W && W.fetched}`;
}

/* ---------- Předpověď na večer, noc a zítřek ---------- */
// závažnost počasí, aby se za období ukázala „nejhorší“ ikonka (bouřka > sníh > déšť > mlha > mraky)
const SEV = c => c >= 95 ? 9 : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 7 : (c >= 61 && c <= 67) || (c >= 80 && c <= 82) ? 6
  : c >= 51 && c <= 57 ? 5 : c === 45 || c === 48 ? 3 : c === 3 ? 2 : c === 2 ? 1 : c === 1 ? 0.5 : 0;
const hourAt = (date, hh) => { const d = new Date(date); d.setHours(hh, 0, 0, 0); return d.getTime(); };
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function periodStats(from, to) {
  const h = W.hourly, idx = [];
  h.time.forEach((t, i) => { const ms = new Date(t).getTime(); if (ms >= from && ms < to) idx.push(i); });
  if (!idx.length) return null;
  const temps = idx.map(i => h.temperature_2m[i]);
  return {
    code: idx.map(i => h.weather_code[i]).reduce((a, b) => SEV(b) > SEV(a) ? b : a),
    tmin: Math.min(...temps), tmax: Math.max(...temps),
    rain: idx.reduce((sum, i) => sum + (h.precipitation[i] || 0), 0),
    snow: idx.reduce((sum, i) => sum + (h.snowfall[i] || 0), 0),
    wind: Math.max(...idx.map(i => (h.wind_speed_10m && h.wind_speed_10m[i]) || 0))
  };
}
const tRange = p => Math.round(p.tmin) === Math.round(p.tmax) ? `${Math.round(p.tmin)}°` : `${Math.round(p.tmin)}° až ${Math.round(p.tmax)}°`;
const precTxt = p => p.snow >= 0.5 ? `❄️ ${Math.round(p.snow)} cm`
  : p.rain >= 0.5 ? `☂️ ${p.rain < 10 ? p.rain.toFixed(1).replace('.', ',') : Math.round(p.rain)} mm` : '';

function fRow(label, range, p, night) {
  return `<div class="fRow"><span class="fIc">${wxIcon(p.code, night, 30)}</span><span class="fLbl">${label} <small>${range}</small></span>
    <span class="fT">${tRange(p)}</span><span class="fP">${precTxt(p)}</span></div>`;
}

// „Déšť dopoledne a večer“ / „Bez srážek“ pro den 6–22 h
function daySentence(date) {
  const parts = [['dopoledne', 6, 12], ['odpoledne', 12, 18], ['večer', 18, 22]]
    .map(([n, a, b]) => [n, periodStats(hourAt(date, a), hourAt(date, b))]).filter(([, p]) => p);
  const wet = parts.filter(([, p]) => p.rain >= 0.5 || p.snow >= 0.3);
  if (!wet.length) return 'Bez srážek';
  const kind = wet.some(([, p]) => p.snow >= 0.3) ? 'Sněžení' : 'Déšť';
  if (wet.length === parts.length && parts.length === 3) return `${kind} celý den`;
  return `${kind} ${wet.map(([n]) => n).join(' a ')}`;
}

function dayBlock(date, label) {
  const p = periodStats(hourAt(date, 6), hourAt(date, 22));
  if (!p) return '';
  const di = W.daily.time.indexOf(dateKey(date));
  const max = di >= 0 ? W.daily.temperature_2m_max[di] : p.tmax, min = di >= 0 ? W.daily.temperature_2m_min[di] : p.tmin;
  const sun = di >= 0 ? ` · 🌅 ${W.daily.sunrise[di].slice(11)} 🌇 ${W.daily.sunset[di].slice(11)}` : '';
  const prec = precTxt(p);
  return `<div class="fDay">
    <div class="fDayHead"><span class="fIc">${wxIcon(p.code, false, 34)}</span><span class="fLbl">${label}</span><span class="fT">↑ ${Math.round(max)}° ↓ ${Math.round(min)}°</span></div>
    <div class="fDaySub"><b>${daySentence(date)}</b>${prec ? ' · ' + prec : ''} · vítr až ${Math.round(p.wind)} m/s${sun}</div>
  </div>`;
}

function forecastHtml(now) {
  if (!W || !W.hourly) return null;
  const m = now.getHours() * 60 + now.getMinutes();
  const afterMidnight = now.getHours() < 5;
  if (!afterMidnight && m < toMin(S.eveFrom)) return null;
  const hourStart = new Date(now); hourStart.setMinutes(0, 0, 0);
  const hs = hourStart.getTime();
  let rows = '', p;
  if (afterMidnight) {
    // po půlnoci: zbytek noci + předpověď na dnešek
    if ((p = periodStats(hs, hourAt(now, 6)))) rows += fRow('Zbytek noci', 'do 6:00', p, true);
    rows += dayBlock(now, `Dnes · ${DAYS_LONG[dayIdx(now)]}`);
  } else {
    const tomorrow = addDays(now, 1);
    const eStart = Math.max(hs, hourAt(now, 18)), eEnd = hourAt(now, 22);
    if (eStart < eEnd && (p = periodStats(eStart, eEnd)))
      rows += fRow(now.getHours() >= 18 ? 'Zbytek večera' : 'Večer', `${new Date(eStart).getHours()}–22`, p, true);
    const nStart = Math.max(hs, hourAt(now, 22));
    if ((p = periodStats(nStart, hourAt(tomorrow, 6))))
      rows += fRow(now.getHours() >= 22 ? 'Zbytek noci' : 'Noc', `${new Date(nStart).getHours()}–6`, p, true);
    if (m >= toMin(S.tmrwFrom)) rows += dayBlock(tomorrow, `Zítra · ${DAYS_LONG[dayIdx(tomorrow)]}`);
  }
  return rows || null;
}

let lastFcKey = '';

async function findCity(name) {
  $('sCityHint').textContent = 'Hledám…';
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=cs`);
    const d = await r.json();
    if (!d.results || !d.results.length) { $('sCityHint').textContent = 'Město nenalezeno.'; return; }
    const c = d.results[0];
    Object.assign(S, { city: c.name, lat: c.latitude, lon: c.longitude }); saveSettings();
    $('sCityHint').textContent = `✓ ${c.name}${c.admin1 ? ', ' + c.admin1 : ''}, ${c.country || ''}`;
    loadWeather();
  } catch (e) { $('sCityHint').textContent = 'Nepodařilo se připojit.'; }
}

/* =====================================================================
   ZVUK (generovaný, bez souborů)
   ===================================================================== */
let ctx = null, master = null, soundTimer = null;
function ensureAudio() {
  // ať zvuk hraje i s přepínačem v tichém režimu
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}
function note(freq, t, dur, vol, type = 'sine') {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
function chirp(t, f0, f1, dur, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.05);
}
const patterns = {
  chime(t) { [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25].forEach((f, i) => note(f, t + i * 0.32, 1.6, 0.35)); return 3.2; },
  birds(t) {
    for (let i = 0; i < 6; i++) {
      const s = t + i * 0.18 + Math.random() * 0.08, base = 2600 + Math.random() * 1400;
      chirp(s, base, base * (1.3 + Math.random() * 0.5), 0.09 + Math.random() * 0.05, 0.25);
    }
    return 1.6 + Math.random() * 1.4;
  },
  beep(t) { for (let i = 0; i < 4; i++) note(880, t + i * 0.22, 0.12, 0.3, 'square'); return 1.4; }
};
function newMaster(startVol) {
  master = ctx.createGain(); master.gain.setValueAtTime(startVol, ctx.currentTime); master.connect(ctx.destination);
}
function playLoop(kind, rampSeconds) {
  ensureAudio(); stopSound();
  newMaster(rampSeconds ? 0.03 : 1);
  if (rampSeconds) master.gain.linearRampToValueAtTime(1, ctx.currentTime + rampSeconds);
  const loop = () => { soundTimer = setTimeout(loop, patterns[kind](ctx.currentTime + 0.05) * 1000); };
  loop();
}
function playOnce(kind) {
  ensureAudio(); if (soundTimer) return; // nepřerušovat budík
  const m = master; newMaster(0.8); patterns[kind](ctx.currentTime + 0.05);
  const mine = master; setTimeout(() => { try { mine.disconnect(); } catch (e) {} }, 5000); master = m;
}
function stopSound() {
  clearTimeout(soundTimer); soundTimer = null;
  if (master) { try { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setValueAtTime(0, ctx.currentTime); master.disconnect(); } catch (e) {} master = null; }
}

/* ---------- Displej nezhasíná + odemčení zvuku ---------- */
async function keepAwake() {
  try { if ('wakeLock' in navigator) await navigator.wakeLock.request('screen'); } catch (e) {}
}
function unlock() {
  ensureAudio();
  const m = master; newMaster(0.0001); note(440, ctx.currentTime, 0.05, 0.0002); master = m;
  keepAwake();
  $('startOverlay').classList.remove('show');
}
$('startBtn').onclick = unlock;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { keepAwake(); if (ctx) ctx.resume(); loadWeather(); checkUpdate(false); }
});

/* =====================================================================
   VYKRESLENÍ
   ===================================================================== */
function render() {
  $('dayView').hidden = st.phase !== 'day';
  $('nightView').hidden = st.phase !== 'night';
  $('morningView').hidden = st.phase !== 'morning';
  tick();
}

function tick() {
  const now = new Date();
  document.querySelectorAll('.hm').forEach(el => el.textContent = hm(now));
  document.querySelectorAll('.sec').forEach(el => el.textContent = pad(now.getSeconds()));
  if (ringing) $('ringClock').textContent = hm(now);

  checkAlarm(now);
  checkLessons(now);
  if (st.phase === 'day' && lastFcKey.split('|')[0] !== `${now.getHours()}:${now.getMinutes()}`) renderWeather();

  const next = nextAlarm(now);
  if (st.phase === 'day') {
    $('date').textContent = cap(dateFmt.format(now));
    $('alarmLine').textContent = alarmText(next, now);
    // ztlumení v noci, i když jsem neklepl na „Dobrou noc“
    const m = now.getHours() * 60 + now.getMinutes(), a = toMin(S.nightFrom), b = toMin(S.nightTo);
    const inNight = a <= b ? (m >= a && m < b) : (m >= a || m < b);
    document.body.classList.toggle('dim', S.nightAuto && inNight && parseFloat($('sunrise').style.opacity || 0) === 0);
    $('goodNightBtn').classList.toggle('big', now.getHours() >= 21 || now.getHours() < 4);
  } else document.body.classList.remove('dim');
  if (st.phase === 'night') $('nightAlarmLine').textContent = alarmText(next, now);
  if (st.phase === 'morning') {
    $('morningLine').innerHTML = W && W.current ? `${wmo(W.current.weather_code)[0]} ${Math.round(W.current.temperature_2m)}° · ${esc(weatherSentence())}` : '';
    if (Date.now() - st.phaseSince > 3 * HOUR) setPhase('day');
  }
}

// Ochrana OLED proti vypálení: drobný posun obsahu každou minutu
setInterval(() => {
  const x = Math.round((Math.random() - 0.5) * 16), y = Math.round((Math.random() - 0.5) * 16);
  document.querySelectorAll('.view').forEach(v => v.style.transform = `translate(${x}px, ${y}px)`);
}, MIN);

/* =====================================================================
   NASTAVENÍ
   ===================================================================== */
function fillSelect(el, items) { el.innerHTML = items.map(([v, t]) => `<option value="${v}">${t}</option>`).join(''); }
fillSelect($('sPrep'), [30, 45, 60, 75, 90, 105, 120, 150, 180].map(m => [m, fmtDur(m)]));
fillSelect($('sLessonAlert'), [[0, 'vypnuto'], ...[5, 10, 15, 20, 25, 30, 45, 60].map(m => [m, m + ' min'])]);
fillSelect($('lDay'), DAYS_LONG.map((d, i) => [i, cap(d)]));

function fillSettings() {
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
  $('classicBox').hidden = S.mode !== 'classic';
  $('smartBox').hidden = S.mode !== 'smart';
  $('modeHint').textContent = S.mode === 'smart'
    ? 'Budík se řídí rozvrhem: zazvoní v čase první výuky minus čas na přípravu. Večer ho při „Dobrou noc“ můžeš upravit.'
    : 'Budík zvoní v nastavený čas ve vybrané dny. Při „Dobrou noc“ ho můžeš na jednu noc posunout nebo vypnout.';
  $('sAlarmTime').value = S.alarmTime;
  $('sDays').innerHTML = '';
  DAYS.forEach((d, i) => {
    const b = document.createElement('button'); b.textContent = d; b.className = S.days[i] ? 'on' : '';
    b.onclick = () => { S.days[i] = !S.days[i]; saveSettings(); fillSettings(); };
    $('sDays').appendChild(b);
  });
  $('sPrep').value = S.prep; $('sFreeMode').value = S.freeMode; $('sFreeTime').value = S.freeTime;
  $('sFreeTimeRow').hidden = S.freeMode !== 'time';
  $('sSunrise').value = S.sunrise; $('sSunriseVal').textContent = S.sunrise ? S.sunrise + ' min' : 'vyp.';
  $('sSound').value = S.sound; $('sLessonAlert').value = S.lessonAlert;
  $('sCity').value = S.city;
  $('sEveFrom').value = S.eveFrom; $('sTmrwFrom').value = S.tmrwFrom;
  $('sNightAuto').checked = S.nightAuto; $('sNightFrom').value = S.nightFrom; $('sNightTo').value = S.nightTo;
  $('versionLabel').textContent = APP_VERSION;
  renderLessons();
}
document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => { S.mode = b.dataset.mode; saveSettings(); fillSettings(); });
const bind = (id, key, conv = v => v, prop = 'value') => $(id).addEventListener('change', e => {
  S[key] = conv(e.target[prop]); saveSettings(); fillSettings(); tick();
});
bind('sAlarmTime', 'alarmTime'); bind('sPrep', 'prep', Number); bind('sFreeMode', 'freeMode'); bind('sFreeTime', 'freeTime');
bind('sSunrise', 'sunrise', Number); bind('sSound', 'sound'); bind('sLessonAlert', 'lessonAlert', Number);
bind('sEveFrom', 'eveFrom'); bind('sTmrwFrom', 'tmrwFrom');
$('sEveFrom').addEventListener('change', renderWeather); $('sTmrwFrom').addEventListener('change', renderWeather);
bind('sNightAuto', 'nightAuto', v => v, 'checked'); bind('sNightFrom', 'nightFrom'); bind('sNightTo', 'nightTo');
$('sSunrise').addEventListener('input', e => $('sSunriseVal').textContent = +e.target.value ? e.target.value + ' min' : 'vyp.');
$('sCity').addEventListener('change', e => e.target.value.trim() && findCity(e.target.value.trim()));

let testing = false;
const stopTest = () => { if (testing) { stopSound(); testing = false; $('testSound').textContent = '▶︎ Přehrát'; } };
$('testSound').onclick = () => {
  if (testing) return stopTest();
  playLoop(S.sound, 0); testing = true; $('testSound').textContent = '■ Stop';
};
$('gearBtn').onclick = () => { fillSettings(); $('settingsOverlay').classList.add('show'); };
$('settingsClose').onclick = () => { stopTest(); $('settingsOverlay').classList.remove('show'); tick(); };

/* ---------- Rozvrh ---------- */
let editingLesson = null;
function renderLessons() {
  const list = [...lessons].sort((a, b) => a.day - b.day || toMin(a.start) - toMin(b.start));
  $('lessonList').innerHTML = list.length ? list.map(l => `
    <div class="lessonRow" data-id="${l.id}">
      <span class="day">${DAYS[l.day]}</span>
      <div class="info"><b>${esc(l.name)}</b><div>${esc(l.start)}–${esc(l.end)}${l.room ? ' · ' + esc(l.room) : ''}</div></div>
      <button data-act="edit" aria-label="Upravit">✎</button>
      <button data-act="del" aria-label="Smazat">✕</button>
    </div>`).join('') : '<div class="emptyNote">Zatím žádná výuka. Přidej ji níže.</div>';
}
$('lessonList').addEventListener('click', e => {
  const btn = e.target.closest('button'); if (!btn) return;
  const id = btn.closest('.lessonRow').dataset.id, l = lessons.find(x => x.id === id);
  if (btn.dataset.act === 'del') {
    if (confirm(`Smazat ${l.name} (${DAYS[l.day]} ${l.start})?`)) { lessons = lessons.filter(x => x.id !== id); saveLessons(); renderLessons(); }
  } else {
    editingLesson = id;
    $('lName').value = l.name; $('lDay').value = l.day; $('lStart').value = l.start; $('lEnd').value = l.end; $('lRoom').value = l.room || '';
    $('lSave').textContent = '✓ Uložit'; $('lCancel').hidden = false; $('lName').focus();
  }
});
function resetLessonForm() {
  editingLesson = null; $('lName').value = ''; $('lRoom').value = '';
  $('lSave').textContent = '+ Přidat'; $('lCancel').hidden = true;
}
$('lCancel').onclick = resetLessonForm;
$('lSave').onclick = () => {
  const name = $('lName').value.trim();
  if (!name) { $('lName').focus(); return; }
  const data = { name, day: Number($('lDay').value), start: $('lStart').value, end: $('lEnd').value, room: $('lRoom').value.trim() };
  if (!data.start || !data.end) return;
  if (editingLesson) Object.assign(lessons.find(x => x.id === editingLesson), data);
  else lessons.push({ id: uid(), ...data });
  saveLessons(); resetLessonForm(); renderLessons(); tick();
};

/* ---------- Záloha ---------- */
$('exportBtn').onclick = async () => {
  const text = JSON.stringify({ app: 'budik', v: APP_VERSION, settings: S, lessons, sleep: sleepLog });
  try {
    if (navigator.share) { await navigator.share({ title: 'Záloha budíku', text }); return; }
    await navigator.clipboard.writeText(text); alert('Záloha je zkopírovaná ve schránce. Vlož si ji třeba do Poznámek.');
  } catch (e) { if (e.name !== 'AbortError') prompt('Zkopíruj si tento text:', text); }
};
$('importBtn').onclick = () => {
  const text = prompt('Vlož text zálohy:');
  if (!text) return;
  try {
    const d = JSON.parse(text);
    if (d.app !== 'budik') throw new Error();
    if (!confirm('Přepsat současná data zálohou?')) return;
    S = Object.assign({}, DEFAULTS, d.settings); lessons = d.lessons || []; sleepLog = d.sleep || [];
    saveSettings(); saveLessons(); saveSleep(); fillSettings(); loadWeather(); tick();
    alert('Hotovo, data obnovena.');
  } catch (e) { alert('Tohle nevypadá jako záloha budíku.'); }
};

/* =====================================================================
   STATISTIKA SPÁNKU
   ===================================================================== */
let statsDays = 7, editingSleep = null;
// minuty od 18:00 (aby se půlnoc dala průměrovat)
const eveMin = ms => { const d = new Date(ms); return ((d.getHours() * 60 + d.getMinutes()) - 18 * 60 + 1440) % 1440; };
const fromEveMin = m => { const t = (Math.round(m) + 18 * 60) % 1440; return `${Math.floor(t / 60)}:${pad(t % 60)}`; };
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;

function renderStats() {
  const since = Date.now() - statsDays * DAY;
  const inRange = sleepLog.filter(e => (e.wake || e.bed) >= since).sort((a, b) => (b.wake || b.bed) - (a.wake || a.bed));
  const full = inRange.filter(e => e.bed && e.wake && e.wake > e.bed);

  // Dlaždice
  let tiles = '';
  if (full.length) {
    const durs = full.map(e => (e.wake - e.bed) / MIN), beds = full.map(e => eveMin(e.bed));
    const wakes = full.map(e => { const d = new Date(e.wake); return d.getHours() * 60 + d.getMinutes(); });
    const mb = avg(beds), sd = Math.sqrt(avg(beds.map(b => (b - mb) ** 2)));
    const mw = avg(wakes);
    tiles = [
      [fmtDur(avg(durs)), 'průměrně spíš'],
      [fromEveMin(mb), 'průměrně usínáš'],
      [`${Math.floor(mw / 60)}:${pad(Math.round(mw % 60))}`, 'průměrně vstáváš'],
      [`± ${Math.round(sd)} min`, 'pravidelnost usínání']
    ].map(([v, k]) => `<div class="tile"><div class="v">${v}</div><div class="k">${k}</div></div>`).join('');
  } else tiles = '<div class="tile" style="grid-column:1/-1"><div class="k">Zatím žádná data. Večer klepni na „Dobrou noc“ a ráno na „Dobré ráno“.</div></div>';
  $('statTiles').innerHTML = tiles;

  // Graf: každá noc jako pruh na ose 20:00 → 14:00
  const W_ = 340, left = 42, right = 40, plotW = W_ - left - right, rowH = statsDays === 7 ? 26 : 10;
  const nights = full.slice(0, statsDays).reverse();
  const H_ = Math.max(1, nights.length) * rowH + 22;
  const span = 18 * 60, x = m => left + (Math.max(0, Math.min(span, m)) / span) * plotW;
  let svg = `<svg viewBox="0 0 ${W_} ${H_}" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system,system-ui" font-size="10">`;
  for (let hh = 0; hh <= 18; hh += 3) {
    const xx = x(hh * 60), label = (20 + hh) % 24;
    svg += `<line x1="${xx}" x2="${xx}" y1="0" y2="${H_ - 16}" stroke="#2c2c2e"/><text x="${xx}" y="${H_ - 4}" fill="#8e8e93" text-anchor="middle">${label}:00</text>`;
  }
  nights.forEach((e, i) => {
    const anchor = new Date(e.wake); anchor.setHours(20, 0, 0, 0);
    if (anchor.getTime() > e.wake - 0) anchor.setDate(anchor.getDate() - 1);
    const b = (e.bed - anchor) / MIN, w = (e.wake - anchor) / MIN, y = i * rowH + 3, bh = rowH - 6;
    const dur = (e.wake - e.bed) / MIN, col = dur >= 7 * 60 ? '#ffb340' : dur >= 6 * 60 ? '#ff9f0a' : '#ff453a';
    svg += `<rect x="${x(b)}" y="${y}" width="${Math.max(2, x(w) - x(b))}" height="${bh}" rx="${Math.min(4, bh / 2)}" fill="${col}"/>`;
    if (statsDays === 7) {
      svg += `<text x="0" y="${y + bh / 2 + 4}" fill="#8e8e93">${DAYS[dayIdx(new Date(e.wake))]} ${new Date(e.wake).getDate()}.</text>`;
      svg += `<text x="${W_}" y="${y + bh / 2 + 4}" fill="#f5f5f7" text-anchor="end">${Math.floor(dur / 60)}:${pad(Math.round(dur % 60))}</text>`;
    }
  });
  svg += '</svg>';
  $('sleepChart').innerHTML = nights.length ? svg : '<div class="hint" style="padding:12px">Graf se ukáže po první celé noci.</div>';

  // Seznam záznamů
  $('sleepList').innerHTML = inRange.length ? inRange.map(e => {
    if (editingSleep === e.id) return `<div class="editBox" data-id="${e.id}">
        <label>Šel jsem spát <input type="datetime-local" data-f="bed" value="${e.bed ? toLocalInput(e.bed) : ''}"></label>
        <label>Vstal jsem <input type="datetime-local" data-f="wake" value="${e.wake ? toLocalInput(e.wake) : ''}"></label>
        <div class="row tight"><button class="btn primary small" data-act="save">Uložit</button><button class="btn small" data-act="cancel">Zrušit</button></div>
      </div>`;
    const ref = new Date(e.wake || e.bed);
    const dur = e.bed && e.wake ? fmtDur((e.wake - e.bed) / MIN) : '<span class="muted">neúplné</span>';
    return `<div class="sleepRow" data-id="${e.id}">
        <span class="d">${DAYS[dayIdx(ref)]} ${ref.getDate()}. ${ref.getMonth() + 1}.<br><span class="muted">${e.bed ? hm(new Date(e.bed)) : '?'} → ${e.wake ? hm(new Date(e.wake)) : '?'}</span></span>
        <span class="dur">${dur}</span>
        <button data-act="edit" aria-label="Upravit">✎</button><button data-act="del" aria-label="Smazat">✕</button>
      </div>`;
  }).join('') : '<div class="emptyNote">Žádné záznamy v tomto období.</div>';
}
$('sleepList').addEventListener('click', e => {
  const btn = e.target.closest('button'); if (!btn) return;
  const row = btn.closest('[data-id]'), id = row.dataset.id, entry = sleepLog.find(x => x.id === id);
  const act = btn.dataset.act;
  if (act === 'edit') editingSleep = id;
  else if (act === 'cancel') editingSleep = null;
  else if (act === 'del') { if (confirm('Smazat tento záznam?')) sleepLog = sleepLog.filter(x => x.id !== id); }
  else if (act === 'save') {
    const val = f => { const v = row.querySelector(`[data-f=${f}]`).value; return v ? new Date(v).getTime() : null; };
    entry.bed = val('bed'); entry.wake = val('wake');
    if (entry.bed && entry.wake && entry.wake <= entry.bed) { alert('Vstávání musí být po usnutí.'); return; }
    editingSleep = null;
  }
  sleepLog.sort((a, b) => (a.bed || a.wake) - (b.bed || b.wake));
  saveSleep(); renderStats();
});
$('addSleep').onclick = () => {
  const today = new Date();
  const e = { id: uid(), bed: atTime(addDays(today, -1), '23:00').getTime(), wake: atTime(today, '07:00').getTime() };
  sleepLog.push(e); sleepLog.sort((a, b) => (a.bed || a.wake) - (b.bed || b.wake));
  editingSleep = e.id; saveSleep(); renderStats();
};
document.querySelectorAll('#statsRange button').forEach(b => b.onclick = () => {
  statsDays = Number(b.dataset.days);
  document.querySelectorAll('#statsRange button').forEach(x => x.classList.toggle('on', x === b));
  renderStats();
});
$('statsBtn').onclick = () => { editingSleep = null; renderStats(); $('statsOverlay').classList.add('show'); };
$('statsClose').onclick = () => $('statsOverlay').classList.remove('show');

/* =====================================================================
   AKTUALIZACE + OFFLINE
   ===================================================================== */
async function checkUpdate(manual) {
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    const v = await r.json();
    if (v.version !== APP_VERSION) { $('updateToast').hidden = false; if (manual) $('settingsOverlay').classList.remove('show'); }
    else if (manual) alert(`Máš nejnovější verzi (${APP_VERSION}).`);
  } catch (e) { if (manual) alert('Nepodařilo se ověřit, zkus to později.'); }
}
async function applyUpdate() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.update();
    const keys = await caches?.keys(); if (keys) await Promise.all(keys.map(k => caches.delete(k)));
  } catch (e) {}
  location.reload();
}
$('updateBtn').onclick = () => checkUpdate(true);
$('updateNow').onclick = applyUpdate;
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* ---------- Start ---------- */
render();
setInterval(tick, 1000);
loadWeather();
setInterval(loadWeather, 15 * MIN);
setInterval(() => checkUpdate(false), 30 * MIN);
