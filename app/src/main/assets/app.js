/* NBA Hoops — estadísticas al estilo Basketball-Reference */
(function () {
'use strict';

const WEB = 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba';
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const STAND = 'https://site.api.espn.com/apis/v2/sports/basketball/nba/standings';
const SEARCH = 'https://site.web.api.espn.com/apis/common/v3/search';
const BYATH = WEB + '/statistics/byathlete?region=us&lang=en&contentorigin=espn';

const $app = document.getElementById('app');

/* ---------- red ---------- */
const cache = new Map();
const pending = {};
let reqId = 0;
window.__hoopsResolve = function (id, ok, body) {
  const p = pending[id]; if (!p) return; delete pending[id];
  if (!ok) return p.reject(new Error(body || 'Error de red'));
  try { p.resolve(JSON.parse(body)); } catch (e) { p.reject(new Error('Respuesta inválida')); }
};
function getJSON(url, ttl) {
  ttl = ttl || 5 * 60 * 1000;
  const c = cache.get(url);
  if (c && Date.now() - c.t < ttl) return c.p;
  let p;
  if (window.HoopsNative && window.HoopsNative.fetch) {
    p = new Promise((resolve, reject) => {
      const id = 'r' + (++reqId);
      pending[id] = { resolve, reject };
      window.HoopsNative.fetch(id, url);
      setTimeout(() => { if (pending[id]) { delete pending[id]; reject(new Error('Tiempo agotado')); } }, 30000);
    });
  } else {
    p = fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  p.catch(() => cache.delete(url));
  cache.set(url, { t: Date.now(), p });
  return p;
}

/* ---------- utilidades ---------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { if (v == null || v === '' || v === '-' || v === '--') return NaN; const n = parseFloat(String(v).replace(/,/g, '')); return isNaN(n) ? NaN : n; };
const fx = (n, d) => isFinite(n) ? n.toFixed(d == null ? 1 : d) : '—';
const pctTxt = n => isFinite(n) ? (n >= 1 ? n.toFixed(1) : n.toFixed(3).replace(/^0/, '')) : '—';
const headshot = id => 'https://a.espncdn.com/i/headshots/nba/players/full/' + id + '.png';
const loading = (t) => { $app.innerHTML = '<div class="loading"><div class="spin"></div>' + esc(t || 'Cargando…') + '</div>'; };
const errorBox = (e, retry) => {
  $app.innerHTML = '<div class="err"><b>No se pudieron cargar los datos.</b><br>' + esc(e && e.message || e) +
    '<br><br><button class="pri" id="retry">Reintentar</button></div>';
  const b = document.getElementById('retry'); if (b) { b.onclick = retry; b.focus(); }
};
function currentSeason() { const d = new Date(); return d.getMonth() >= 9 ? d.getFullYear() + 1 : d.getFullYear(); }
const seasonLabel = y => (y - 1) + '-' + String(y).slice(2);
const store = {
  get(k, d) { try { const v = localStorage.getItem('hoops_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('hoops_' + k, JSON.stringify(v)); } catch (e) {} }
};
function favs() { return store.get('favs', []); }
function isFav(id) { return favs().some(f => String(f.id) === String(id)); }
function toggleFav(p) {
  let f = favs();
  if (isFav(p.id)) f = f.filter(x => String(x.id) !== String(p.id)); else f.unshift(p);
  store.set('favs', f); return isFav(p.id);
}

/* ---------- byathlete (líderes / tabla de temporada) ---------- */
function parseByAthlete(data) {
  const names = {};
  (data.categories || []).forEach(c => { names[c.name] = c.names || []; });
  const rows = (data.athletes || []).map(a => {
    const at = a.athlete || {};
    const m = {};
    (a.categories || []).forEach(c => {
      const nm = names[c.name] || [];
      nm.forEach((k, i) => {
        m[k] = { v: c.values ? c.values[i] : NaN, d: c.totals ? c.totals[i] : '' };
        m[c.name + '.' + k] = m[k];
      });
    });
    return {
      id: at.id, name: at.displayName || at.shortName, team: at.teamShortName || '',
      pos: (at.position && at.position.abbreviation) || '', img: (at.headshot && at.headshot.href) || headshot(at.id), m
    };
  });
  return { rows, pagination: data.pagination || {} };
}
const val = (r, k) => (r.m[k] ? num(r.m[k].v) : NaN);
const disp = (r, k, d) => {
  const o = r.m[k]; if (!o) return '—';
  const n = num(o.v); if (!isFinite(n)) return o.d || '—';
  return d === 'pct' ? n.toFixed(1) : (d === 0 ? String(Math.round(n)) : n.toFixed(d == null ? 1 : d));
};
function byAthleteURL(opts) {
  const p = [
    'isqualified=' + (opts.qualified === false ? 'false' : 'true'),
    'page=' + (opts.page || 1), 'limit=' + (opts.limit || 50),
    'sort=' + encodeURIComponent(opts.sort || 'offensive.avgPoints:desc')
  ];
  if (opts.season) p.push('season=' + opts.season);
  if (opts.type) p.push('seasontype=' + opts.type);
  return BYATH + '&' + p.join('&');
}

/* ---------- INICIO: líderes ---------- */
const LEADERS = [
  { t: 'Puntos', s: 'offensive.avgPoints', k: 'avgPoints', u: 'PPG' },
  { t: 'Rebotes', s: 'general.avgRebounds', k: 'avgRebounds', u: 'RPG' },
  { t: 'Asistencias', s: 'offensive.avgAssists', k: 'avgAssists', u: 'APG' },
  { t: 'Robos', s: 'defensive.avgSteals', k: 'avgSteals', u: 'SPG' },
  { t: 'Tapones', s: 'defensive.avgBlocks', k: 'avgBlocks', u: 'BPG' },
  { t: 'Triples anotados', s: 'offensive.avgThreePointFieldGoalsMade', k: 'avgThreePointFieldGoalsMade', u: '3PM' },
  { t: '% de campo', s: 'offensive.fieldGoalPct', k: 'fieldGoalPct', u: 'FG%', pct: true },
  { t: '% de tres', s: 'offensive.threePointFieldGoalPct', k: 'threePointFieldGoalPct', u: '3P%', pct: true },
  { t: '% de tiro libre', s: 'offensive.freeThrowPct', k: 'freeThrowPct', u: 'FT%', pct: true },
  { t: 'Minutos', s: 'general.avgMinutes', k: 'avgMinutes', u: 'MPG' },
  { t: 'Doble-dobles', s: 'general.doubleDouble', k: 'doubleDouble', u: 'DD2', int: true },
  { t: 'Pérdidas', s: 'offensive.avgTurnovers', k: 'avgTurnovers', u: 'TOV' }
];
async function viewHome() {
  const season = currentSeason();
  $app.innerHTML = '<h1>Líderes de la NBA <small style="font-weight:400;color:var(--muted)">' + seasonLabel(season) + '</small></h1>' +
    '<p class="sub">Promedios por partido · jugadores calificados · temporada regular</p>' +
    '<div class="grid leaders" id="ld">' + LEADERS.map((l, i) =>
      '<div class="card leader" id="ld' + i + '"><h3>' + esc(l.t) + '<a href="#/stats?sort=' + encodeURIComponent(l.s) + '">Ver todos ›</a></h3><div class="loading" style="padding:20px"><div class="spin"></div></div></div>').join('') + '</div>';
  LEADERS.forEach((l, i) => {
    getJSON(byAthleteURL({ sort: l.s + ':desc', limit: 10 })).then(d => {
      const { rows } = parseByAthlete(d);
      const el = document.getElementById('ld' + i); if (!el) return;
      if (!rows.length) { el.querySelector('.loading').outerHTML = '<div class="empty">Sin datos todavía</div>'; return; }
      const f = rows[0];
      const fmt = r => l.pct ? disp(r, l.k, 'pct') : disp(r, l.k, l.int ? 0 : 1);
      el.querySelector('.loading').outerHTML =
        '<div class="top1"><img loading="lazy" src="' + esc(f.img) + '" alt=""><div><a href="#/jugador/' + f.id + '"><b>' + esc(f.name) + '</b></a><br><span class="tm">' + esc(f.team) + '</span></div></div>' +
        '<ol>' + rows.map((r, j) => '<li><span class="rk">' + (j + 1) + '</span><span class="nm"><a href="#/jugador/' + r.id + '">' + esc(r.name) + '</a><span class="tm">' + esc(r.team) + '</span></span><span class="vl">' + fmt(r) + '</span></li>').join('') + '</ol>';
    }).catch(e => {
      const el = document.getElementById('ld' + i);
      if (el) el.querySelector('.loading').outerHTML = '<div class="err">' + esc(e.message) + '</div>';
    });
  });
}

/* ---------- ESTADÍSTICAS: tabla de temporada ---------- */
const SEASON_COLS = [
  { h: 'GP', k: 'gamesPlayed', s: 'general.gamesPlayed', d: 0 },
  { h: 'MP', k: 'avgMinutes', s: 'general.avgMinutes' },
  { h: 'PTS', k: 'avgPoints', s: 'offensive.avgPoints' },
  { h: 'TRB', k: 'avgRebounds', s: 'general.avgRebounds' },
  { h: 'AST', k: 'avgAssists', s: 'offensive.avgAssists' },
  { h: 'STL', k: 'avgSteals', s: 'defensive.avgSteals' },
  { h: 'BLK', k: 'avgBlocks', s: 'defensive.avgBlocks' },
  { h: 'TOV', k: 'avgTurnovers', s: 'offensive.avgTurnovers' },
  { h: 'FG', k: 'avgFieldGoalsMade', s: 'offensive.avgFieldGoalsMade' },
  { h: 'FGA', k: 'avgFieldGoalsAttempted', s: 'offensive.avgFieldGoalsAttempted' },
  { h: 'FG%', k: 'fieldGoalPct', s: 'offensive.fieldGoalPct', d: 'pct' },
  { h: '3P', k: 'avgThreePointFieldGoalsMade', s: 'offensive.avgThreePointFieldGoalsMade' },
  { h: '3PA', k: 'avgThreePointFieldGoalsAttempted', s: 'offensive.avgThreePointFieldGoalsAttempted' },
  { h: '3P%', k: 'threePointFieldGoalPct', s: 'offensive.threePointFieldGoalPct', d: 'pct' },
  { h: 'FT', k: 'avgFreeThrowsMade', s: 'offensive.avgFreeThrowsMade' },
  { h: 'FTA', k: 'avgFreeThrowsAttempted', s: 'offensive.avgFreeThrowsAttempted' },
  { h: 'FT%', k: 'freeThrowPct', s: 'offensive.freeThrowPct', d: 'pct' },
  { h: 'PF', k: 'avgFouls', s: 'general.avgFouls' },
  { h: 'DD2', k: 'doubleDouble', s: 'general.doubleDouble', d: 0 },
  { h: 'TD3', k: 'tripleDouble', s: 'general.tripleDouble', d: 0 },
  { h: 'TS%', calc: r => { const p = val(r, 'avgPoints'), a = val(r, 'avgFieldGoalsAttempted'), t = val(r, 'avgFreeThrowsAttempted'); return 100 * p / (2 * (a + 0.44 * t)); }, d: 'pct' },
  { h: 'eFG%', calc: r => 100 * (val(r, 'avgFieldGoalsMade') + 0.5 * val(r, 'avgThreePointFieldGoalsMade')) / val(r, 'avgFieldGoalsAttempted'), d: 'pct' }
];
async function viewStats(q) {
  const st = {
    season: +(q.season || store.get('season', currentSeason())),
    type: q.type || '2',
    sort: q.sort || 'offensive.avgPoints',
    qualified: q.all !== '1',
    page: 1, rows: [], pageCount: 1
  };
  const seasons = []; for (let y = currentSeason(); y >= 2002; y--) seasons.push(y);
  $app.innerHTML = '<h1>Estadísticas por partido</h1>' +
    '<div class="ctrls">' +
    '<select id="ss" aria-label="Temporada">' + seasons.map(y => '<option value="' + y + '"' + (y === st.season ? ' selected' : '') + '>' + seasonLabel(y) + '</option>').join('') + '</select>' +
    '<div class="seg" id="tp"><button data-v="2">Temporada regular</button><button data-v="3">Playoffs</button></div>' +
    '<div class="seg" id="ql"><button data-v="1">Calificados</button><button data-v="0">Todos</button></div>' +
    '</div><div id="tbl"><div class="loading"><div class="spin"></div>Cargando…</div></div>' +
    '<p class="note">Toca el encabezado de una columna para ordenar. TS% y eFG% calculados por NBA Hoops.</p>';
  const segOn = () => {
    document.querySelectorAll('#tp button').forEach(b => b.classList.toggle('on', b.dataset.v === st.type));
    document.querySelectorAll('#ql button').forEach(b => b.classList.toggle('on', (b.dataset.v === '1') === st.qualified));
  };
  segOn();
  document.getElementById('ss').onchange = e => { st.season = +e.target.value; store.set('season', st.season); reload(); };
  document.querySelectorAll('#tp button').forEach(b => b.onclick = () => { st.type = b.dataset.v; segOn(); reload(); });
  document.querySelectorAll('#ql button').forEach(b => b.onclick = () => { st.qualified = b.dataset.v === '1'; segOn(); reload(); });

  let localSort = null;
  function render() {
    const wrap = document.getElementById('tbl'); if (!wrap) return;
    if (!st.rows.length) { wrap.innerHTML = '<div class="empty">No hay datos para esta selección.</div>'; return; }
    let rows = st.rows.slice();
    if (localSort) {
      const c = SEASON_COLS[localSort];
      rows.sort((a, b) => { const x = c.calc(a), y = c.calc(b); return (isFinite(y) ? y : -1e9) - (isFinite(x) ? x : -1e9); });
    }
    const best = {};
    SEASON_COLS.forEach((c, i) => {
      if (c.h === 'TOV' || c.h === 'PF') return;
      let m = -Infinity; rows.forEach(r => { const v = c.calc ? c.calc(r) : val(r, c.k); if (isFinite(v) && v > m) m = v; }); best[i] = m;
    });
    wrap.innerHTML = '<div class="tw"><table class="st"><thead><tr><th class="l">Rk</th><th class="l fix">Jugador</th><th class="l">Pos</th><th class="l">Tm</th>' +
      SEASON_COLS.map((c, i) => '<th class="sortable' + ((c.s === st.sort && localSort == null) || localSort === i ? ' sorted' : '') + '" data-i="' + i + '" tabindex="0">' + c.h + '</th>').join('') +
      '</tr></thead><tbody>' + rows.map((r, j) => '<tr><td class="l rk">' + (j + 1) + '</td><td class="l fix"><a href="#/jugador/' + r.id + '">' + esc(r.name) + '</a></td><td class="l">' + esc(r.pos) + '</td><td class="l">' + esc(r.team) + '</td>' +
        SEASON_COLS.map((c, i) => {
          const v = c.calc ? c.calc(r) : val(r, c.k);
          const t = c.calc ? fx(v, 1) : disp(r, c.k, c.d);
          return '<td' + (isFinite(v) && v === best[i] ? ' class="best"' : '') + '>' + t + '</td>';
        }).join('') + '</tr>').join('') + '</tbody></table></div>' +
      (st.page < st.pageCount ? '<div style="text-align:center;margin-top:10px"><button class="pri" id="more">Cargar más jugadores</button></div>' : '');
    wrap.querySelectorAll('th.sortable').forEach(th => {
      const go = () => {
        const c = SEASON_COLS[+th.dataset.i];
        if (c.calc) { localSort = +th.dataset.i; render(); } else { localSort = null; st.sort = c.s; reload(); }
      };
      th.onclick = go; th.onkeydown = e => { if (e.key === 'Enter') go(); };
    });
    const mb = document.getElementById('more');
    if (mb) mb.onclick = () => { mb.disabled = true; mb.textContent = 'Cargando…'; st.page++; load(true); };
  }
  function load(append) {
    return getJSON(byAthleteURL({ season: st.season, type: st.type, sort: st.sort + ':desc', qualified: st.qualified, page: st.page, limit: 50 }))
      .then(d => {
        const r = parseByAthlete(d);
        st.rows = append ? st.rows.concat(r.rows) : r.rows;
        st.pageCount = r.pagination.pages || r.pagination.pageCount || (r.rows.length >= 50 ? st.page + 1 : st.page);
        render();
      }).catch(e => { const w = document.getElementById('tbl'); if (w) w.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
  }
  function reload() { st.page = 1; localSort = null; const w = document.getElementById('tbl'); if (w) w.innerHTML = '<div class="loading"><div class="spin"></div>Cargando…</div>'; load(false); }
  load(false);
}

/* ---------- JUGADOR ---------- */
const COMBO = { 'FG': ['FG', 'FGA'], '3PT': ['3P', '3PA'], 'FT': ['FT', 'FTA'] };
const LABEL_ES = { 'GP': 'G', 'GS': 'GS', 'MIN': 'MP', 'OR': 'ORB', 'DR': 'DRB', 'REB': 'TRB', 'TO': 'TOV', 'PF': 'PF', 'PTS': 'PTS', 'AST': 'AST', 'STL': 'STL', 'BLK': 'BLK' };
const COMBO_RE = /^-?\d+(\.\d+)?-\d+(\.\d+)?$/;

// Convierte una categoría ESPN en columnas tipo B-Ref (FG "7.9-18.9" => FG y FGA)
function normCategory(cat, teams) {
  const labels = cat.labels || [];
  const rowsRaw = (cat.statistics || []).map(s => ({
    season: s.season || {}, team: teamAbbr(teams, s.teamSlug, s.teamId), stats: s.stats || []
  }));
  const totalsRaw = cat.totals || [];
  const cols = [];
  labels.forEach((lab, i) => {
    const sample = rowsRaw.map(r => r.stats[i]).filter(v => v != null && v !== '' && v !== '-');
    const isCombo = sample.length && sample.every(v => COMBO_RE.test(String(v)));
    if (isCombo) {
      const n = COMBO[lab] || [lab + 'M', lab + 'A'];
      cols.push({ h: n[0], i, part: 0 }); cols.push({ h: n[1], i, part: 1 });
    } else cols.push({ h: LABEL_ES[lab] || lab, i, part: -1 });
  });
  const pick = (arr, c) => {
    const v = arr[c.i]; if (v == null) return '';
    if (c.part < 0) return String(v);
    const m = String(v).match(/^(-?[\d.]+)-([\d.]+)$/); return m ? m[c.part + 1] : String(v);
  };
  const rows = rowsRaw.map(r => ({ season: r.season, team: r.team, cells: cols.map(c => pick(r.stats, c)) }));
  const totals = totalsRaw.length ? cols.map(c => pick(totalsRaw, c)) : null;
  return { name: cat.name, title: cat.displayName || cat.name, cols: cols.map(c => c.h), rows, totals };
}
function teamAbbr(teams, slug, id) {
  if (!teams) return '';
  if (slug && teams[slug]) return teams[slug].abbreviation || '';
  for (const k in teams) if (String(teams[k].id) === String(id)) return teams[k].abbreviation || '';
  return '';
}
function statTable(t, opts) {
  opts = opts || {};
  if (!t.rows.length) return '<div class="empty">Sin datos.</div>';
  const noBest = /^(PF|TOV|GS)$/;
  const best = t.cols.map((h, ci) => {
    if (noBest.test(h)) return null;
    let m = -Infinity; t.rows.forEach(r => { const v = num(r.cells[ci]); if (isFinite(v) && v > m) m = v; });
    return m;
  });
  return '<div class="tw"><table class="st"><thead><tr><th class="l fix">Temp.</th><th class="l">Tm</th>' + t.cols.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    t.rows.map(r => '<tr><td class="l fix">' + esc(r.season.displayName || r.season.year || '') + '</td><td class="l">' + esc(r.team) + '</td>' +
      r.cells.map((v, ci) => '<td' + (best[ci] != null && isFinite(num(v)) && num(v) === best[ci] && t.rows.length > 1 ? ' class="best"' : '') + '>' + esc(v === '' ? '—' : v) + '</td>').join('') + '</tr>').join('') +
    '</tbody>' + (t.totals ? '<tfoot><tr><td class="l fix">' + (opts.totLabel || 'Carrera') + '</td><td class="l"></td>' + t.totals.map(v => '<td>' + esc(v || '') + '</td>').join('') + '</tr></tfoot>' : '') +
    '</table></div>';
}
// Avanzadas calculadas a partir de promedios por temporada
function advancedFrom(t) {
  const ix = h => t.cols.indexOf(h);
  const g = (cells, h) => { const i = ix(h); return i < 0 ? NaN : num(cells[i]); };
  const cols = ['TS%', 'eFG%', '3PAr', 'FTr', 'AST/TOV', 'PTS/36', 'TRB/36', 'AST/36', 'STK/36', 'PTS+TRB+AST'];
  const calc = cells => {
    const pts = g(cells, 'PTS'), fga = g(cells, 'FGA'), fgm = g(cells, 'FG'), tpm = g(cells, '3P'), tpa = g(cells, '3PA'), fta = g(cells, 'FTA'),
      mp = g(cells, 'MP'), trb = g(cells, 'TRB'), ast = g(cells, 'AST'), tov = g(cells, 'TOV'), stl = g(cells, 'STL'), blk = g(cells, 'BLK');
    const p36 = x => mp > 0 ? x * 36 / mp : NaN;
    return [
      fx(100 * pts / (2 * (fga + 0.44 * fta)), 1), fx(100 * (fgm + 0.5 * tpm) / fga, 1), fx(tpa / fga, 3), fx(fta / fga, 3),
      fx(ast / tov, 2), fx(p36(pts), 1), fx(p36(trb), 1), fx(p36(ast), 1), fx(p36(stl + blk), 1), fx(pts + trb + ast, 1)
    ].map(s => s === '—' ? '' : s);
  };
  return {
    name: 'advanced', title: 'Avanzadas', cols,
    rows: t.rows.map(r => ({ season: r.season, team: r.team, cells: calc(r.cells) })),
    totals: t.totals ? calc(t.totals) : null
  };
}
function lineChart(t, key) {
  const i = t.cols.indexOf(key);
  const pts = t.rows.map(r => ({ x: r.season.displayName || '', y: num(r.cells[i]) })).filter(p => isFinite(p.y));
  if (pts.length < 2) return '<div class="empty">No hay suficientes temporadas para la gráfica.</div>';
  const W = 640, H = 220, L = 34, R = 10, T = 14, B = 34;
  const max = Math.max.apply(null, pts.map(p => p.y)) * 1.12 || 1;
  const X = j => L + j * (W - L - R) / (pts.length - 1), Y = v => T + (H - T - B) * (1 - v / max);
  const grid = [0, .25, .5, .75, 1].map(f => { const v = max * f; return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#EEE9DE"/><text x="' + (L - 4) + '" y="' + (Y(v) + 3) + '" text-anchor="end">' + v.toFixed(0) + '</text>'; }).join('');
  const path = pts.map((p, j) => (j ? 'L' : 'M') + X(j).toFixed(1) + ',' + Y(p.y).toFixed(1)).join('');
  const area = path + 'L' + X(pts.length - 1) + ',' + Y(0) + 'L' + X(0) + ',' + Y(0) + 'Z';
  const step = Math.ceil(pts.length / 9);
  const mx = Math.max.apply(null, pts.map(p => p.y));
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(key) + ' por temporada">' + grid +
    '<path d="' + area + '" fill="#F2711C" opacity=".12"/><path d="' + path + '" fill="none" stroke="#F2711C" stroke-width="2.5"/>' +
    pts.map((p, j) => '<circle cx="' + X(j) + '" cy="' + Y(p.y) + '" r="' + (p.y === mx ? 5 : 3) + '" fill="' + (p.y === mx ? '#14213D' : '#F2711C') + '"><title>' + esc(p.x) + ': ' + p.y + '</title></circle>' +
      (p.y === mx ? '<text x="' + X(j) + '" y="' + (Y(p.y) - 9) + '" text-anchor="middle" style="font-weight:700;fill:#14213D">' + p.y + '</text>' : '') +
      (j % step === 0 || j === pts.length - 1 ? '<text x="' + X(j) + '" y="' + (H - 12) + '" text-anchor="middle">' + esc(p.x.slice(2)) + '</text>' : '')).join('') + '</svg>';
}

async function viewPlayer(id) {
  loading('Cargando jugador…');
  let bio, stats;
  try {
    [bio, stats] = await Promise.all([
      getJSON(WEB + '/athletes/' + id).catch(() => ({})),
      getJSON(WEB + '/athletes/' + id + '/stats')
    ]);
  } catch (e) { return errorBox(e, () => viewPlayer(id)); }
  const a = bio.athlete || {};
  const team = a.team || {};
  const tc = team.color ? '#' + team.color : '';
  const cats = (stats.categories || []).map(c => normCategory(c, stats.teams));
  const avg = cats.find(c => c.name === 'averages') || cats[0];
  const tot = cats.find(c => c.name === 'totals');
  const misc = cats.find(c => c.name === 'miscellaneous');
  const name = a.displayName || (avg && '') || 'Jugador';
  const lastRow = avg && avg.rows[avg.rows.length - 1];
  const col = h => avg ? avg.cols.indexOf(h) : -1;
  const sm = (lab, h, row) => { const i = col(h); const v = row && i >= 0 ? row[i] : ''; return '<div' + (row === (avg && avg.totals) ? ' class="car"' : '') + '><b>' + esc(v || '—') + '</b><span>' + lab + '</span></div>'; };
  const meta = [
    ['Posición', a.position && a.position.displayName], ['Equipo', team.displayName], ['Número', a.jersey ? '#' + a.jersey : ''],
    ['Estatura', a.displayHeight], ['Peso', a.displayWeight], ['Edad', a.age], ['Nacimiento', [a.displayDOB, a.displayBirthPlace].filter(Boolean).join(' · ')],
    ['Universidad', a.college && (a.college.name || a.college.shortName)], ['Draft', a.displayDraft], ['Experiencia', a.displayExperience]
  ].filter(m => m[1]);
  const favData = { id, name, team: team.abbreviation || '', pos: a.position && a.position.abbreviation || '' };

  $app.innerHTML =
    '<div class="ph" style="--tc:' + esc(tc || 'var(--navy)') + '"><img class="hs" src="' + esc((a.headshot && a.headshot.href) || headshot(id)) + '" alt="" onerror="this.remove()">' +
    '<div style="flex:1;min-width:0"><h1>' + esc(name) + ' <button class="fav' + (isFav(id) ? ' on' : '') + '" id="fav" aria-label="Favorito" title="Favorito">★</button></h1>' +
    '<div class="meta">' + meta.map(m => '<div><b>' + m[0] + ':</b> ' + (m[0] === 'Equipo' && team.id ? '<a href="#/equipo/' + team.id + '">' + esc(m[1]) + '</a>' : esc(m[1])) + '</div>').join('') + '</div>' +
    (avg ? '<div class="summ">' +
      (lastRow ? sm('PTS ' + esc(String(lastRow.season.displayName || '').slice(2)), 'PTS', lastRow.cells) + sm('TRB', 'TRB', lastRow.cells) + sm('AST', 'AST', lastRow.cells) : '') +
      (avg.totals ? sm('PTS carrera', 'PTS', avg.totals) + sm('TRB', 'TRB', avg.totals) + sm('AST', 'AST', avg.totals) : '') + '</div>' : '') +
    '</div></div>' +
    '<div class="ctrls" style="margin-top:14px"><div class="seg" id="ptabs">' +
    '<button data-t="pg" class="on">Por partido</button><button data-t="tot">Totales</button><button data-t="adv">Avanzadas</button><button data-t="misc">Misc.</button><button data-t="po">Playoffs</button><button data-t="log">Game log</button><button data-t="graf">Gráfica</button>' +
    '</div></div><div id="pbody"></div>';

  document.getElementById('fav').onclick = e => { e.currentTarget.classList.toggle('on', toggleFav(favData)); };

  const body = () => document.getElementById('pbody');
  const tabs = {
    pg: () => { body().innerHTML = '<h2>Por partido <small>Temporada regular · máximos de carrera resaltados</small></h2>' + (avg ? statTable(avg) : '<div class="empty">Sin datos.</div>'); },
    tot: () => { body().innerHTML = '<h2>Totales <small>Temporada regular</small></h2>' + (tot ? statTable(tot) : '<div class="empty">Sin datos.</div>'); },
    adv: () => {
      body().innerHTML = '<h2>Avanzadas <small>calculadas por NBA Hoops</small></h2>' + (avg ? statTable(advancedFrom(avg)) : '<div class="empty">Sin datos.</div>') +
        '<p class="note">TS% = PTS / (2 × (FGA + 0.44 × FTA)) · eFG% = (FG + 0.5 × 3P) / FGA · 3PAr = 3PA/FGA · FTr = FTA/FGA · STK = STL + BLK · /36 = por 36 minutos.</p>';
    },
    misc: () => { body().innerHTML = '<h2>Misceláneas <small>Temporada regular</small></h2>' + (misc ? statTable(misc) : '<div class="empty">Sin datos.</div>'); },
    po: async () => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Cargando playoffs…</div>';
      try {
        const d = await getJSON(WEB + '/athletes/' + id + '/stats?seasontype=3');
        const pc = (d.categories || []).map(c => normCategory(c, d.teams || stats.teams));
        const pa = pc.find(c => c.name === 'averages'), pt = pc.find(c => c.name === 'totals');
        const same = pa && avg && JSON.stringify(pa.rows.map(r => r.cells)) === JSON.stringify(avg.rows.map(r => r.cells));
        if (!pa || !pa.rows.length || same) { body().innerHTML = '<div class="empty">Este jugador no tiene estadísticas de playoffs.</div>'; return; }
        body().innerHTML = '<h2>Playoffs · por partido</h2>' + statTable(pa) + (pt ? '<h2>Playoffs · totales</h2>' + statTable(pt) : '') +
          '<h2>Playoffs · avanzadas <small>calculadas</small></h2>' + statTable(advancedFrom(pa));
      } catch (e) { body().innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
    },
    log: async (season) => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Cargando game log…</div>';
      try { body().innerHTML = await gameLog(id, season, avg); bindLog(); }
      catch (e) { body().innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
    },
    graf: () => {
      if (!avg) { body().innerHTML = '<div class="empty">Sin datos.</div>'; return; }
      const keys = ['PTS', 'TRB', 'AST', 'STL', 'BLK', 'FG%', '3P%', 'MP'].filter(k => avg.cols.includes(k));
      body().innerHTML = '<h2>Progresión por temporada</h2><div class="ctrls"><div class="seg" id="gk">' + keys.map((k, i) => '<button data-k="' + k + '"' + (i ? '' : ' class="on"') + '>' + k + '</button>').join('') + '</div></div><div class="chart" id="gc">' + lineChart(avg, keys[0]) + '</div>';
      document.querySelectorAll('#gk button').forEach(b => b.onclick = () => {
        document.querySelectorAll('#gk button').forEach(x => x.classList.toggle('on', x === b));
        document.getElementById('gc').innerHTML = lineChart(avg, b.dataset.k);
      });
    }
  };
  function bindLog() {
    const s = document.getElementById('logss');
    if (s) s.onchange = () => tabs.log(s.value);
  }
  document.querySelectorAll('#ptabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#ptabs button').forEach(x => x.classList.toggle('on', x === b));
    tabs[b.dataset.t]();
  });
  tabs.pg();
}

async function gameLog(id, season, avg) {
  const url = WEB + '/athletes/' + id + '/gamelog' + (season ? '?season=' + season : '');
  const d = await getJSON(url);
  const labels = d.labels || [];
  const evs = d.events || {};
  const list = [];
  (d.seasonTypes || []).forEach(stp => {
    const tname = stp.displayName || '';
    (stp.categories || []).forEach(cat => {
      if (cat.type && cat.type !== 'event') return;
      (cat.events || []).forEach(e => {
        const ev = evs[e.eventId] || {};
        list.push({ type: tname, ev, stats: e.stats || [] });
      });
    });
  });
  list.sort((a, b) => new Date(b.ev.gameDate || 0) - new Date(a.ev.gameDate || 0));
  // Separar FG "9-18" en columnas
  const cols = [];
  labels.forEach((l, i) => {
    const sample = list.map(r => r.stats[i]).filter(v => v != null && v !== '');
    if (sample.length && sample.every(v => COMBO_RE.test(String(v)))) {
      const n = COMBO[l] || [l + 'M', l + 'A']; cols.push({ h: n[0], i, p: 1 }); cols.push({ h: n[1], i, p: 2 });
    } else cols.push({ h: LABEL_ES[l] || l, i, p: 0 });
  });
  const cell = (s, c) => { const v = s[c.i]; if (v == null) return ''; if (!c.p) return String(v); const m = String(v).match(/^(-?[\d.]+)-([\d.]+)$/); return m ? m[c.p] : String(v); };
  const seasons = avg ? avg.rows.map(r => r.season).filter(s => s.year).reverse() : [];
  const sel = seasons.length ? '<select id="logss" aria-label="Temporada">' + seasons.map(s => '<option value="' + s.year + '"' + (String(s.year) === String(season || (seasons[0] && seasons[0].year)) ? ' selected' : '') + '>' + esc(s.displayName) + '</option>').join('') + '</select>' : '';
  if (!list.length) return '<h2>Game log ' + sel + '</h2><div class="empty">No hay partidos para esta temporada.</div>';
  const pi = cols.findIndex(c => c.h === 'PTS');
  let maxPts = -1; if (pi >= 0) list.forEach(r => { const v = num(cell(r.stats, cols[pi])); if (v > maxPts) maxPts = v; });
  const fmtD = s => { if (!s) return ''; const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('es-PR', { day: '2-digit', month: 'short' }); };
  return '<h2>Game log ' + sel + ' <small>' + list.length + ' partidos</small></h2><div class="tw"><table class="st"><thead><tr><th class="l">Rk</th><th class="l fix">Fecha</th><th class="l"></th><th class="l">Opp</th><th class="l">Res.</th>' +
    cols.map(c => '<th>' + esc(c.h) + '</th>').join('') + '</tr></thead><tbody>' +
    list.map((r, j) => {
      const ev = r.ev, op = ev.opponent || {};
      const res = (ev.gameResult || '') + ' ' + (ev.score || '');
      return '<tr><td class="l rk">' + (list.length - j) + '</td><td class="l fix">' + fmtD(ev.gameDate) + (/post/i.test(r.type) ? ' <small style="color:var(--orange)">PO</small>' : '') + '</td><td class="l">' + esc(ev.atVs || '') + '</td><td class="l">' + esc(op.abbreviation || '') + '</td>' +
        '<td class="l" style="color:' + (ev.gameResult === 'W' ? '#1C7C3A' : ev.gameResult === 'L' ? '#B3261E' : 'inherit') + '">' + esc(res.trim()) + '</td>' +
        cols.map((c, ci) => { const v = cell(r.stats, c); return '<td' + (ci === pi && num(v) === maxPts ? ' class="best"' : '') + '>' + esc(v) + '</td>'; }).join('') + '</tr>';
    }).join('') + '</tbody></table></div>';
}

/* ---------- EQUIPOS ---------- */
async function viewTeams() {
  loading('Cargando equipos…');
  try {
    const d = await getJSON(SITE + '/teams', 24 * 3600e3);
    const teams = (((d.sports || [])[0] || {}).leagues || [{}])[0].teams || [];
    const list = teams.map(t => t.team).sort((a, b) => a.displayName.localeCompare(b.displayName));
    $app.innerHTML = '<h1>Equipos</h1><div class="grid teams">' + list.map(t =>
      '<a class="team" href="#/equipo/' + t.id + '" style="--tc:#' + esc(t.color || '999') + '"><img loading="lazy" src="' + esc((t.logos && t.logos[0] && t.logos[0].href) || '') + '" alt=""><span>' + esc(t.displayName) + '</span></a>').join('') + '</div>';
  } catch (e) { errorBox(e, viewTeams); }
}
async function viewTeam(id) {
  loading('Cargando plantilla…');
  try {
    const [r, ti] = await Promise.all([getJSON(SITE + '/teams/' + id + '/roster'), getJSON(SITE + '/teams/' + id).catch(() => ({}))]);
    const t = (ti.team) || r.team || {};
    let ath = r.athletes || [];
    if (ath.length && ath[0].items) ath = ath.reduce((a, g) => a.concat(g.items), []);
    const rec = t.record && t.record.items && t.record.items[0] && t.record.items[0].summary;
    const logo = (t.logos && t.logos[0] && t.logos[0].href) || t.logo || '';
    $app.innerHTML = '<div class="th" style="--tc:#' + esc(t.color || '14213D') + '"><img src="' + esc(logo) + '" alt=""><div><h1>' + esc(t.displayName || 'Equipo') + '</h1>' +
      (rec ? '<div>Récord: <b>' + esc(rec) + '</b>' + (t.standingSummary ? ' · ' + esc(t.standingSummary) : '') + '</div>' : '') + '</div></div>' +
      '<h2>Plantilla <small>' + ath.length + ' jugadores</small></h2>' +
      '<div class="tw"><table class="st"><thead><tr><th class="l">No.</th><th class="l fix">Jugador</th><th class="l">Pos</th><th class="l">Alt.</th><th class="l">Peso</th><th>Edad</th><th>Exp</th><th class="l">Universidad</th></tr></thead><tbody>' +
      ath.map(p => '<tr><td class="l">' + esc(p.jersey || '') + '</td><td class="l fix pl"><img loading="lazy" src="' + esc((p.headshot && p.headshot.href) || headshot(p.id)) + '" alt="" onerror="this.style.visibility=\'hidden\'"><a href="#/jugador/' + p.id + '">' + esc(p.displayName || p.fullName) + '</a></td><td class="l">' + esc(p.position && p.position.abbreviation || '') + '</td>' +
        '<td class="l">' + esc(p.displayHeight || '') + '</td><td class="l">' + esc(p.displayWeight || '') + '</td><td>' + esc(p.age || '') + '</td><td>' + esc(p.experience ? (p.experience.years === 0 ? 'R' : p.experience.years) : '') + '</td><td class="l">' + esc(p.college && (p.college.name || p.college.shortName) || '') + '</td></tr>').join('') +
      '</tbody></table></div><p class="note">Toca un jugador para ver todas sus estadísticas.</p>';
  } catch (e) { errorBox(e, () => viewTeam(id)); }
}

/* ---------- POSICIONES ---------- */
async function viewStandings() {
  loading('Cargando posiciones…');
  try {
    const d = await getJSON(STAND + '?season=' + currentSeason());
    const confs = d.children || [];
    if (!confs.length) throw new Error('Sin datos de posiciones');
    const S = (e, ...ks) => { const st = e.stats || []; for (const k of ks) { const s = st.find(x => x.name === k || x.type === k || x.abbreviation === k); if (s) return s; } return null; };
    const V = (e, ...ks) => { const s = S(e, ...ks); return s ? (s.displayValue != null ? s.displayValue : (s.summary || s.value)) : ''; };
    const N = (e, ...ks) => { const s = S(e, ...ks); return s ? num(s.value) : NaN; };
    $app.innerHTML = '<h1>Posiciones ' + seasonLabel(currentSeason()) + '</h1>' + confs.map(c => {
      const ents = ((c.standings || {}).entries || []).slice();
      ents.sort((a, b) => { const sa = N(a, 'playoffSeed'), sb = N(b, 'playoffSeed'); if (isFinite(sa) && isFinite(sb) && sa !== sb) return sa - sb; return (N(b, 'winPercent') || 0) - (N(a, 'winPercent') || 0); });
      return '<h2>' + esc((c.name || '').replace('Eastern Conference', 'Conferencia Este').replace('Western Conference', 'Conferencia Oeste')) + '</h2>' +
        '<div class="tw"><table class="st"><thead><tr><th class="l">#</th><th class="l fix">Equipo</th><th>W</th><th>L</th><th>W/L%</th><th>GB</th><th>PS/G</th><th>PA/G</th><th>DIF</th><th class="l">Casa</th><th class="l">Visita</th><th class="l">Últ. 10</th><th class="l">Racha</th></tr></thead><tbody>' +
        ents.map((e, i) => {
          const t = e.team || {}; const logo = t.logos && t.logos[0] && t.logos[0].href;
          const dif = N(e, 'differential', 'pointDifferential');
          return '<tr' + (i === 5 || i === 9 ? ' style="border-bottom:2px solid #9a8f77"' : '') + '><td class="l rk">' + (i + 1) + '</td><td class="l fix pl">' + (logo ? '<img src="' + esc(logo) + '" alt="" style="width:22px;height:22px;object-fit:contain;background:none">' : '') + '<a href="#/equipo/' + t.id + '">' + esc(t.displayName || t.name) + '</a></td>' +
            '<td>' + esc(V(e, 'wins')) + '</td><td>' + esc(V(e, 'losses')) + '</td><td>' + esc(V(e, 'winPercent')) + '</td><td>' + esc(V(e, 'gamesBehind')) + '</td><td>' + esc(V(e, 'avgPointsFor')) + '</td><td>' + esc(V(e, 'avgPointsAgainst')) + '</td>' +
            '<td style="color:' + (dif > 0 ? '#1C7C3A' : dif < 0 ? '#B3261E' : 'inherit') + '">' + esc(V(e, 'differential', 'pointDifferential')) + '</td><td class="l">' + esc(V(e, 'home', 'Home')) + '</td><td class="l">' + esc(V(e, 'road', 'Road', 'away')) + '</td><td class="l">' + esc(V(e, 'lasttengames', 'Last Ten Games', 'L10')) + '</td><td class="l">' + esc(V(e, 'streak')) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }).join('') + '<p class="note">Líneas: puestos 1-6 a playoffs, 7-10 al play-in.</p>';
  } catch (e) { errorBox(e, viewStandings); }
}

/* ---------- FAVORITOS ---------- */
function viewFavs() {
  const f = favs();
  $app.innerHTML = '<h1>Favoritos</h1>' + (f.length ?
    '<div class="tw"><table class="st"><thead><tr><th class="l fix">Jugador</th><th class="l">Pos</th><th class="l">Tm</th><th></th></tr></thead><tbody>' +
    f.map(p => '<tr><td class="l fix pl"><img src="' + headshot(p.id) + '" alt="" onerror="this.style.visibility=\'hidden\'"><a href="#/jugador/' + p.id + '">' + esc(p.name) + '</a></td><td class="l">' + esc(p.pos) + '</td><td class="l">' + esc(p.team) + '</td><td><button data-id="' + p.id + '" class="rm">Quitar</button></td></tr>').join('') +
    '</tbody></table></div>' : '<div class="empty">Toca la ★ en la página de un jugador para guardarlo aquí.</div>');
  document.querySelectorAll('.rm').forEach(b => b.onclick = () => { store.set('favs', favs().filter(x => String(x.id) !== b.dataset.id)); viewFavs(); });
}

/* ---------- BÚSQUEDA ---------- */
function searchURL(q, limit) { return SEARCH + '?query=' + encodeURIComponent(q) + '&limit=' + (limit || 8) + '&mode=prefix&type=player&sport=basketball&league=nba'; }
function teamOf(it) { const tr = it.teamRelationships && it.teamRelationships[0]; return tr ? (tr.core && tr.core.abbreviation) || tr.abbreviation || tr.displayName || '' : ''; }
async function viewSearch(q) {
  loading('Buscando “' + q + '”…');
  try {
    const d = await getJSON(searchURL(q, 40));
    const items = (d.items || []).filter(i => !i.type || i.type === 'player');
    $app.innerHTML = '<h1>Resultados: “' + esc(q) + '”</h1>' + (items.length ?
      '<div class="tw"><table class="st"><thead><tr><th class="l fix">Jugador</th><th class="l">Pos</th><th class="l">Equipo</th><th class="l">No.</th></tr></thead><tbody>' +
      items.map(i => '<tr><td class="l fix pl"><img src="' + esc((i.image && (i.image.default || i.image.href)) || headshot(i.id)) + '" alt="" onerror="this.style.visibility=\'hidden\'"><a href="#/jugador/' + i.id + '">' + esc(i.displayName) + '</a></td><td class="l">' + esc(i.position && (i.position.abbreviation || i.position.displayName) || i.position || '') + '</td><td class="l">' + esc(teamOf(i)) + '</td><td class="l">' + esc(i.jersey || '') + '</td></tr>').join('') +
      '</tbody></table></div>' : '<div class="empty">No se encontraron jugadores. Prueba con el apellido.</div>');
  } catch (e) { errorBox(e, () => viewSearch(q)); }
}
(function setupSearch() {
  const inp = document.getElementById('q'), box = document.getElementById('suggest');
  let timer, last = '';
  const hide = () => { box.hidden = true; };
  inp.addEventListener('input', () => {
    clearTimeout(timer);
    const q = inp.value.trim();
    if (q.length < 2) return hide();
    timer = setTimeout(async () => {
      last = q;
      try {
        const d = await getJSON(searchURL(q, 8));
        if (last !== q) return;
        const items = (d.items || []).filter(i => !i.type || i.type === 'player');
        if (!items.length) { box.innerHTML = '<a>Sin resultados</a>'; box.hidden = false; return; }
        box.innerHTML = items.map(i => '<a href="#/jugador/' + i.id + '"><img src="' + esc((i.image && (i.image.default || i.image.href)) || headshot(i.id)) + '" alt="" onerror="this.style.visibility=\'hidden\'"><span>' + esc(i.displayName) + '<small>' + esc(teamOf(i)) + (i.jersey ? ' · #' + esc(i.jersey) : '') + '</small></span></a>').join('');
        box.hidden = false;
      } catch (e) { hide(); }
    }, 250);
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const q = inp.value.trim(); if (q) { hide(); inp.blur(); location.hash = '#/buscar?q=' + encodeURIComponent(q); } }
    if (e.key === 'ArrowDown' && !box.hidden) { const a = box.querySelector('a[href]'); if (a) { e.preventDefault(); a.focus(); } }
    if (e.key === 'Escape') hide();
  });
  box.addEventListener('click', e => { if (e.target.closest('a[href]')) { hide(); inp.value = ''; } });
  document.addEventListener('click', e => { if (!e.target.closest('.search')) hide(); });
})();


/* ---------- ACTUALIZACIÓN ---------- */
const REPO_API = 'https://api.github.com/repos/baskettv23/Nba-Hoops/releases/latest';
const Upd = (function () {
  const btn = document.getElementById('upd'), modal = document.getElementById('updm'), box = document.getElementById('updc');
  let info = null;
  const native = () => window.HoopsNative && window.HoopsNative.versionCode;
  const curCode = () => { try { return native() ? window.HoopsNative.versionCode() : 0; } catch (e) { return 0; } };
  const curName = () => { try { return window.HoopsNative ? window.HoopsNative.version() : 'web'; } catch (e) { return '?'; } };
  const open = html => { box.innerHTML = html; modal.hidden = false; const f = box.querySelector('button.pri') || box.querySelector('button'); if (f) f.focus(); };
  const close = () => { modal.hidden = true; };
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });

  async function check(silent) {
    btn.classList.add('busy');
    try {
      const r = await getJSON(REPO_API + (silent ? '' : '?t=' + Date.now()), 60 * 1000);
      const tag = r.tag_name || '';
      const code = parseInt((tag.match(/(\d+)\s*$/) || [])[1] || '0', 10);
      const apk = (r.assets || []).find(a => /\.apk$/i.test(a.name));
      info = { tag, code, url: apk && apk.browser_download_url, size: apk && apk.size, notes: r.body || '', name: r.name || tag };
      const newer = code > curCode() && !!info.url;
      btn.querySelector('.dot').hidden = !newer;
      if (!silent) show(newer);
      return newer;
    } catch (e) {
      if (!silent) open('<h3>No se pudo revisar</h3><p>' + esc(e.message) + '</p><div class="acts"><button id="uc">Cerrar</button><button class="pri" id="ur">Reintentar</button></div>'),
        document.getElementById('uc').onclick = close, document.getElementById('ur').onclick = () => check(false);
      return false;
    } finally { btn.classList.remove('busy'); }
  }
  function show(newer) {
    const vers = '<div class="vers"><div>Instalada<b>v' + esc(curName()) + '</b></div><div class="' + (newer ? 'new' : '') + '">Disponible<b>' + esc(info.tag || '—') + '</b></div></div>';
    if (!newer) {
      open('<h3>✅ Estás al día</h3><p>Tienes la versión más reciente de NBA Hoops.</p>' + vers + '<div class="acts"><button class="pri" id="uc">Listo</button></div>');
      document.getElementById('uc').onclick = close; return;
    }
    const mb = info.size ? ' (' + (info.size / 1048576).toFixed(1) + ' MB)' : '';
    open('<h3>🔥 ¡Nueva versión disponible!</h3>' + vers + (info.notes ? '<div class="notes">' + esc(info.notes) + '</div>' : '') +
      '<div id="ust"></div><div class="acts"><button id="uc">Luego</button><button class="pri" id="ug">Descargar e instalar' + mb + '</button></div>');
    document.getElementById('uc').onclick = close;
    document.getElementById('ug').onclick = () => {
      if (window.HoopsNative && window.HoopsNative.downloadUpdate) {
        document.getElementById('ug').disabled = true;
        window.HoopsNative.downloadUpdate(info.url);
      } else window.open(info.url, '_blank');
    };
  }
  window.__hoopsDl = function (state, pct) {
    const st = document.getElementById('ust'); if (!st) return;
    const g = document.getElementById('ug');
    if (state === 'descargando') st.innerHTML = '<div class="bar"><i style="width:' + pct + '%"></i></div><small>Descargando… ' + pct + '%</small>';
    else if (state === 'instalando') st.innerHTML = '<div class="bar"><i style="width:100%"></i></div><small>Descarga lista. Toca <b>Instalar</b> en la ventana de Android.</small>';
    else if (state === 'permiso') { st.innerHTML = '<p class="note">Activa <b>“Permitir de esta fuente”</b> para NBA Hoops y regresa a la app: la descarga empieza sola.</p>'; if (g) g.disabled = false; }
    else if (state.indexOf('error') === 0) { st.innerHTML = '<p class="err" style="padding:8px">' + esc(state.replace(/^error:?/, '') || 'Error') + '</p>'; if (g) { g.disabled = false; g.textContent = 'Reintentar'; } }
  };
  btn.onclick = () => check(false);
  return { check };
})();
setTimeout(() => Upd.check(true), 2500);

/* ---------- router ---------- */
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const q = {}; (qs || '').split('&').forEach(p => { if (!p) return; const [k, v] = p.split('='); q[decodeURIComponent(k)] = decodeURIComponent(v || ''); });
  return { parts: (path || '').split('/').filter(Boolean), q };
}
function route() {
  const { parts, q } = parseHash();
  const r = parts[0] || 'home';
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === r || (r === 'equipo' && a.dataset.r === 'equipos')));
  window.scrollTo(0, 0);
  switch (r) {
    case 'stats': return viewStats(q);
    case 'equipos': return viewTeams();
    case 'equipo': return viewTeam(parts[1]);
    case 'jugador': return viewPlayer(parts[1]);
    case 'posiciones': return viewStandings();
    case 'favoritos': return viewFavs();
    case 'buscar': return viewSearch(q.q || '');
    default: return viewHome();
  }
}
window.addEventListener('hashchange', route);
try { if (window.HoopsNative) document.getElementById('ver').textContent = 'v' + window.HoopsNative.version(); } catch (e) {}
route();
})();
