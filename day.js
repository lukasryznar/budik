'use strict';
/* =====================================================================
   DENNÍ OBRAZOVKA – ikony počasí, graf na 24 h, dlaždice, výuka.
   Používá globální proměnné a funkce z app.js (W, S, lessons, hm, pad…),
   volá se z renderWeather() v app.js.
   ===================================================================== */

/* ---------- SVG ikony počasí ---------- */
const IC = {
  sun: '<circle cx="24" cy="24" r="9.5" fill="#FFC53D"/>' +
    [0, 45, 90, 135, 180, 225, 270, 315].map(a =>
      `<line x1="24" y1="4.5" x2="24" y2="9.5" stroke="#FFC53D" stroke-width="3" stroke-linecap="round" transform="rotate(${a} 24 24)"/>`).join(''),
  moon: '<path d="M29 7a15 15 0 1 0 12 23 12.5 12.5 0 0 1-12-23z" fill="#E4E8F7"/>',
  cloud: (fill, dx = 0, dy = 0, sc = 1) =>
    `<path transform="translate(${dx} ${dy}) scale(${sc})" d="M14 38h21a8.5 8.5 0 0 0 1.2-16.9A11.5 11.5 0 0 0 14.3 19 9.6 9.6 0 0 0 14 38z" fill="${fill}"/>`,
  rain: (len = 8) => [15, 23, 31].map(x =>
    `<line x1="${x}" y1="37" x2="${x - 3}" y2="${37 + len}" stroke="#5AC8FA" stroke-width="3" stroke-linecap="round"/>`).join(''),
  drizzle: () => [15, 23, 31].map(x => `<circle cx="${x}" cy="40" r="2" fill="#5AC8FA"/>`).join(''),
  snow: () => [[14, 39], [24, 42], [34, 39], [19, 47], [29, 47]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.3" fill="#fff"/>`).join(''),
  fog: () => [40, 45].map(y => `<line x1="9" y1="${y}" x2="39" y2="${y}" stroke="#9AA4B2" stroke-width="3" stroke-linecap="round"/>`).join(''),
  bolt: '<polygon points="26,32 18,43 23.5,43 20,52 31,38.5 25.5,38.5 29,32" fill="#FFD60A"/>'
};

function wxIcon(code, night = false, size = 48, attrs = '') {
  const body = night ? IC.moon : IC.sun;
  const small = g => `<g transform="translate(0 -1) scale(.62)">${g}</g>`;
  let g;
  if (code === 0) g = body;
  else if (code === 1) g = small(body) + IC.cloud('#E3E9F1', 6, 6, 0.85);
  else if (code === 2) g = small(body) + IC.cloud('#E3E9F1', 3, 4);
  else if (code === 3) g = IC.cloud('#7F8A9A', -3, -6, 0.9) + IC.cloud('#D5DCE6', 3, 2);
  else if (code === 45 || code === 48) g = IC.cloud('#B8C1CC', 0, -5) + IC.fog();
  else if (code >= 51 && code <= 57) g = IC.cloud('#C9D2DD', 0, -5) + IC.drizzle();
  else if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82))
    g = (code >= 80 && !night ? small(IC.sun) : '') + IC.cloud(code >= 65 ? '#8E9AAB' : '#AEB9C7', 0, -5) + IC.rain(code === 61 ? 6 : 9);
  else if ((code >= 71 && code <= 77) || code === 85 || code === 86) g = IC.cloud('#D5DCE6', 0, -5) + IC.snow();
  else if (code >= 95) g = IC.cloud('#7C889A', 0, -5) + IC.bolt;
  else g = IC.cloud('#D5DCE6');
  return `<svg ${attrs} width="${size}" height="${size}" viewBox="-2 -2 52 56" overflow="visible" xmlns="http://www.w3.org/2000/svg">${g}</svg>`;
}

const wxTheme = c => c >= 95 ? 'storm' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow'
  : (c >= 51 && c <= 67) || (c >= 80 && c <= 82) ? 'rain' : c === 45 || c === 48 ? 'fog' : c === 3 ? 'cloud' : 'clear';

// Je v daný okamžik tma? (podle východu a západu slunce)
function isNightAt(ms) {
  if (!W || !W.daily) return false;
  const di = W.daily.time.indexOf(dateKey(new Date(ms)));
  if (di < 0) { const h = new Date(ms).getHours(); return h < 8 || h >= 16; }
  return ms < new Date(W.daily.sunrise[di]).getTime() || ms > new Date(W.daily.sunset[di]).getTime();
}

/* ---------- Velká karta s aktuálním počasím ---------- */
function heroHtml() {
  const c = W.current, d = W.daily, night = isNightAt(Date.now());
  const offline = Date.now() - W.fetched > 2 * HOUR ? `<div class="heroNote">⚠︎ offline · data z ${hm(new Date(W.fetched))}</div>` : '';
  return `<div class="heroTop">
      <div class="heroIcon">${wxIcon(c.weather_code, night, 92)}</div>
      <div class="heroMain">
        <div class="heroTemp">${Math.round(c.temperature_2m)}°</div>
        <div class="heroDesc">${wmo(c.weather_code)[1]}</div>
      </div>
      <div class="heroSide">
        <div>Pocitově <b>${Math.round(c.apparent_temperature)}°</b></div>
        <div>↑ <b>${Math.round(d.temperature_2m_max[0])}°</b> ↓ <b>${Math.round(d.temperature_2m_min[0])}°</b></div>
        <div class="heroCity">${esc(S.city)}</div>
      </div>
    </div>
    <div class="heroSentence">${weatherSentence()}</div>${offline}`;
}

/* ---------- Graf na 24 hodin: teplota + srážky + noc ---------- */
function smoothPath(pts) {
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

function hourChart() {
  const h = W.hourly, now = Date.now();
  const i0 = h.time.findIndex(t => new Date(t).getTime() + HOUR > now);
  if (i0 < 0) return '';
  const idx = []; for (let i = i0; i < i0 + 25 && i < h.time.length; i++) idx.push(i);
  if (idx.length < 4) return '';
  const VW = 640, VH = 200, L = 16, R = 16, step = (VW - L - R) / (idx.length - 1);
  const x = k => L + k * step;
  const temps = idx.map(i => h.temperature_2m[i]);
  let lo = Math.min(...temps), hi = Math.max(...temps);
  if (hi - lo < 4) { const m = (hi + lo) / 2; lo = m - 2; hi = m + 2; }
  const yT = t => 76 + (1 - (t - lo) / (hi - lo)) * 52;            // pásmo křivky 76–128
  const precs = idx.map(i => h.precipitation[i] || 0), maxP = Math.max(2, ...precs);
  const base = 170, barMax = 34;

  let s = `<svg viewBox="0 0 ${VW} ${VH}" xmlns="http://www.w3.org/2000/svg" font-family="-apple-system,system-ui" class="chartSvg">
    <defs>
      <linearGradient id="tFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB340" stop-opacity=".35"/><stop offset="1" stop-color="#FFB340" stop-opacity="0"/></linearGradient>
    </defs>`;
  // den = teplejší pruh (noc zůstane tmavá)
  idx.forEach((i, k) => {
    if (!isNightAt(new Date(h.time[i]).getTime() + HOUR / 2))
      s += `<rect x="${(x(k) - step / 2).toFixed(1)}" y="0" width="${(step + 0.6).toFixed(1)}" height="${base + 2}" fill="#FFC53D" fill-opacity=".08"/>`;
  });
  // srážky
  idx.forEach((i, k) => {
    const p = precs[k]; if (p < 0.1) return;
    const bh = Math.max(3, (p / maxP) * barMax);
    const snow = (h.snowfall[i] || 0) > 0;
    s += `<rect x="${(x(k) - step * 0.3).toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${(step * 0.6).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${snow ? '#E5F0FF' : '#5AC8FA'}" fill-opacity=".85"/>`;
  });
  s += `<line x1="${L}" x2="${VW - R}" y1="${base}" y2="${base}" stroke="#ffffff" stroke-opacity=".12"/>`;
  // teplota
  const pts = idx.map((i, k) => [x(k), yT(temps[k])]);
  const line = smoothPath(pts);
  s += `<path d="${line} L${x(idx.length - 1)},${base} L${x(0)},${base} Z" fill="url(#tFill)"/>`;
  s += `<path d="${line}" fill="none" stroke="#FFB340" stroke-width="3" stroke-linecap="round"/>`;
  s += `<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="5" fill="#FFB340" stroke="#000" stroke-width="2"/>`;
  // každé 3 hodiny: ikona, teplota, čas
  idx.forEach((i, k) => {
    if (k % 3) return;
    const t = new Date(h.time[i]);
    s += wxIcon(h.weather_code[i], isNightAt(t.getTime() + HOUR / 2), 40, `x="${(x(k) - 20).toFixed(1)}" y="0"`);
    s += `<text x="${x(k).toFixed(1)}" y="${(pts[k][1] - 11).toFixed(1)}" fill="#fff" font-size="17" font-weight="600" text-anchor="middle">${Math.round(temps[k])}°</text>`;
    s += `<text x="${x(k).toFixed(1)}" y="${VH - 6}" fill="#8e8e93" font-size="15" text-anchor="middle">${k === 0 ? 'teď' : t.getHours() + ':00'}</text>`;
  });
  return s + '</svg>';
}

/* ---------- Dlaždice: vítr, srážky, světlo ---------- */
const DIRS = ['S', 'SV', 'V', 'JV', 'J', 'JZ', 'Z', 'SZ'];
function tilesHtml() {
  const c = W.current, h = W.hourly, d = W.daily, now = Date.now();

  // Vítr
  const dir = c.wind_direction_10m ?? 0;
  const windTile = `<div class="tile2">
      <div class="tLabel">Vítr</div>
      <div class="tValue"><svg class="windArrow" viewBox="0 0 24 24" width="22" height="22" style="transform:rotate(${dir + 180}deg)"><path d="M12 3l6 15-6-3.5L6 18z" fill="#64D2FF"/></svg>${Math.round(c.wind_speed_10m)}<small> m/s</small></div>
      <div class="tSub">od ${DIRS[Math.round(dir / 45) % 8]}${c.wind_gusts_10m != null ? ` · nárazy ${Math.round(c.wind_gusts_10m)} m/s` : ''}</div>
    </div>`;

  // Srážky na 24 h
  const i0 = Math.max(0, h.time.findIndex(t => new Date(t).getTime() + HOUR > now));
  let rain = 0, snow = 0, peak = -1;
  for (let i = i0; i < i0 + 24 && i < h.time.length; i++) {
    rain += h.precipitation[i] || 0; snow += h.snowfall[i] || 0;
    if (peak < 0 || (h.precipitation[i] || 0) > (h.precipitation[peak] || 0)) peak = i;
  }
  const rainTxt = rain < 10 ? rain.toFixed(1).replace('.', ',') : Math.round(rain);
  const precTile = `<div class="tile2">
      <div class="tLabel">Srážky 24 h</div>
      <div class="tValue">${snow >= 0.5 ? `${Math.round(snow)}<small> cm</small>` : `${rainTxt}<small> mm</small>`}</div>
      <div class="tSub">${rain < 0.2 ? 'sucho' : `nejvíc kolem ${new Date(h.time[peak]).getHours()}:00`}</div>
    </div>`;

  // Světlo: oblouk slunce od východu po západ
  const sr = new Date(d.sunrise[0]).getTime(), ss = new Date(d.sunset[0]).getTime();
  const f = Math.min(1, Math.max(0, (now - sr) / (ss - sr)));
  const ang = Math.PI * (1 - f), cx = 50 + 40 * Math.cos(ang), cy = 44 - 40 * Math.sin(ang);
  const up = now >= sr && now <= ss;
  const arc = `<svg viewBox="0 0 100 50" class="sunArc">
      <path d="M10 44 A40 40 0 0 1 90 44" fill="none" stroke="#ffffff" stroke-opacity=".18" stroke-width="3" stroke-dasharray="2 5" stroke-linecap="round"/>
      ${up ? `<path d="M10 44 A40 40 0 0 1 ${cx.toFixed(1)} ${cy.toFixed(1)}" fill="none" stroke="#FFC53D" stroke-width="3" stroke-linecap="round"/>
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5" fill="#FFC53D"/>` : ''}
    </svg>`;
  let lightSub;
  if (now < sr) lightSub = `východ v ${d.sunrise[0].slice(11)}`;
  else if (now <= ss) lightSub = `západ za ${fmtDur((ss - now) / MIN)}`;
  else lightSub = `zítra východ ${d.sunrise[1] ? d.sunrise[1].slice(11) : ''}`;
  const lightTile = `<div class="tile2">
      <div class="tLabel">Světlo</div>
      ${arc}
      <div class="tSub">${d.sunrise[0].slice(11)} – ${d.sunset[0].slice(11)} · ${lightSub}</div>
    </div>`;

  return windTile + precTile + lightTile;
}

/* ---------- Výuka ---------- */
function lessonsHtml(now) {
  if (!lessons.length) return null;
  const today = lessonsOn(now), m = now.getHours() * 60 + now.getMinutes();
  const room = l => l.room ? `<span class="lRoom">${esc(l.room)}</span>` : '';
  if (today.length && today.some(l => toMin(l.end) > m)) {
    return `<div class="cardTitle">Výuka dnes</div>` + today.map(l => {
      const done = toMin(l.end) <= m, cur = toMin(l.start) <= m && !done;
      const nxt = !done && !cur && today.find(x => toMin(x.start) > m) === l;
      const tag = cur ? '<span class="lTag now">teď</span>' : nxt ? `<span class="lTag">za ${fmtDur(toMin(l.start) - m)}</span>` : '';
      return `<div class="lItem${done ? ' done' : ''}${cur ? ' cur' : ''}">
          <span class="lTime">${esc(l.start)}<small>${esc(l.end)}</small></span>
          <span class="lName">${esc(l.name)}${room(l)}</span>${tag}</div>`;
    }).join('');
  }
  for (let i = 1; i <= 7; i++) {
    const d = addDays(now, i), list = lessonsOn(d);
    if (list.length) return `<div class="cardTitle">${today.length ? 'Dnes hotovo · ' : 'Dnes volno · '}${cap(dayLabel(d, now))}</div>` +
      list.map(l => `<div class="lItem"><span class="lTime">${esc(l.start)}<small>${esc(l.end)}</small></span><span class="lName">${esc(l.name)}${room(l)}</span></div>`).join('');
  }
  return null;
}

/* ---------- Vykreslení celé denní obrazovky ---------- */
function renderDay() {
  const now = new Date(), dv = $('dayView');
  const ok = W && W.current && W.hourly;
  if (ok) {
    dv.dataset.wx = wxTheme(W.current.weather_code);
    dv.dataset.night = isNightAt(now.getTime()) ? '1' : '0';
    $('weatherCard').innerHTML = heroHtml();
    $('hourChart').innerHTML = hourChart();
    $('tiles').innerHTML = tilesHtml();
  } else {
    $('weatherCard').innerHTML = `<div class="muted">${W ? 'Počasí nedostupné, zkusím to znovu' : 'Načítám počasí…'}</div>`;
  }
  $('hourChart').hidden = !ok; $('tiles').hidden = !ok;

  const fc = forecastHtml(now);
  $('forecastCard').hidden = !fc;
  if (fc) $('forecastCard').innerHTML = `<div class="cardTitle">${fc.includes('fDay') ? (now.getHours() < 5 ? 'Noc a dnešek' : 'Večer, noc a zítřek') : 'Večer a noc'}</div>` + fc;

  const lh = lessonsHtml(now);
  $('lessonCard').hidden = !lh;
  if (lh) $('lessonCard').innerHTML = lh;

  // když vpravo nic není (přes den bez výuky), přesunou se tam dlaždice pod sebe
  const sideEmpty = !fc && !lh, tiles = $('tiles');
  const target = document.querySelector(sideEmpty ? '#dayView .colC' : '#dayView .colB');
  if (tiles.parentElement !== target) target.appendChild(tiles);
  tiles.classList.toggle('vertical', sideEmpty);
}
