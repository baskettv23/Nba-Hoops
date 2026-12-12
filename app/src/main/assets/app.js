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
      id: at.id, name: at.displayName || at.shortName, team: at.teamShortName || '', teamId: at.teamId,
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
    '<div class="actbar"><button id="shr">📤 Compartir imagen</button><a class="btn" href="#/comparar?ids=' + id + '">⚖️ Comparar</a></div>' +
    '</div></div>' +
    '<div class="ctrls" style="margin-top:14px"><div class="seg" id="ptabs">' +
    '<button data-t="pg" class="on">Por partido</button><button data-t="tot">Totales</button><button data-t="adv">Avanzadas</button><button data-t="misc">Misc.</button><button data-t="po">Playoffs</button><button data-t="log">Game log</button><button data-t="tiros">Tiros</button><button data-t="split">Splits</button><button data-t="prem">Premios</button><button data-t="graf">Gráfica</button>' +
    '</div></div><div id="pbody"></div>';

  document.getElementById('fav').onclick = e => { e.currentTarget.classList.toggle('on', toggleFav(favData)); syncAlerts(); };
  document.getElementById('shr').onclick = async e => {
    const b = e.currentTarget; b.disabled = true; b.textContent = 'Creando imagen…';
    const ci = h => avg ? avg.cols.indexOf(h) : -1;
    const v = (row, h) => row && ci(h) >= 0 ? row[ci(h)] : '';
    try {
      await sharePlayerCard({ id, name, team: team.abbreviation || '', pos: a.position && a.position.abbreviation, jersey: a.jersey, color: tc, img: (a.headshot && a.headshot.href) || headshot(id),
        seasonLabel: lastRow ? lastRow.season.displayName : '',
        season: [['PTS', v(lastRow && lastRow.cells, 'PTS')], ['REB', v(lastRow && lastRow.cells, 'TRB')], ['AST', v(lastRow && lastRow.cells, 'AST')], ['FG%', v(lastRow && lastRow.cells, 'FG%')]],
        career: [['PTS', v(avg && avg.totals, 'PTS')], ['REB', v(avg && avg.totals, 'TRB')], ['AST', v(avg && avg.totals, 'AST')], ['G', v(avg && avg.totals, 'G')]] });
    } catch (err) { alert('No se pudo crear la imagen: ' + err.message); }
    b.disabled = false; b.textContent = '📤 Compartir imagen';
  };

  const body = () => document.getElementById('pbody');
  const tabs = {
    pg: () => { body().innerHTML = '<h2>Por partido <small>Temporada regular · máximos de carrera resaltados</small></h2>' + (avg ? statTable(avg) : '<div class="empty">Sin datos.</div>'); },
    tot: () => { body().innerHTML = '<h2>Totales <small>Temporada regular</small></h2>' + (tot ? statTable(tot) : '<div class="empty">Sin datos.</div>'); },
    adv: () => {
      body().innerHTML = '<h2>Avanzadas <small>calculadas por NBA Hoops</small></h2>' + (avg ? statTable(advancedFrom(avg)) : '<div class="empty">Sin datos.</div>') +
        '<p class="note">TS% = PTS / (2 × (FGA + 0.44 × FTA)) · eFG% = (FG + 0.5 × 3P) / FGA · 3PAr = 3PA/FGA · FTr = FTA/FGA · STK = STL + BLK · /36 = por 36 minutos.</p><div id="advlg"><div class="loading" style="padding:16px"><div class="spin"></div>Calculando PER y Win Shares con toda la liga…</div></div>';
      playerAdvancedHTML(id).then(h => { const el = document.getElementById('advlg'); if (el) el.innerHTML = h || ''; }).catch(() => { const el = document.getElementById('advlg'); if (el) el.innerHTML = ''; });
      const offWrap = document.createElement('div'); offWrap.id = 'advnba';
      offWrap.innerHTML = '<h2>Oficiales NBA.com <small>' + seasonLabel(currentSeason()) + '</small></h2><div class="loading" style="padding:16px"><div class="spin"></div>Conectando con NBA.com…</div>';
      body().appendChild(offWrap);
      playerOfficialHTML(name).then(h => { const el = document.getElementById('advnba'); if (el) el.innerHTML = '<h2>Oficiales NBA.com <small>' + seasonLabel(currentSeason()) + '</small></h2>' + h; })
        .catch(e => { const el = document.getElementById('advnba'); if (el) el.innerHTML = '<h2>Oficiales NBA.com</h2><p class="note">NBA.com no respondió ahora mismo (' + esc(e.message) + '). Vuelve a abrir esta pestaña en un rato.</p>'; });
    },
    tiros: async (n) => {
      n = n || 5;
      body().innerHTML = '<h2>Mapa de tiros <small>últimos partidos</small></h2><div class="ctrls"><div class="seg" id="tn">' + [3, 5, 10].map(k => '<button data-n="' + k + '"' + (k === n ? ' class="on"' : '') + '>Últimos ' + k + '</button>').join('') + '</div></div><div id="tbx"><div class="loading"><div class="spin"></div>Cargando tiros…</div></div>';
      document.querySelectorAll('#tn button').forEach(b => b.onclick = () => tabs.tiros(+b.dataset.n));
      try { const h = await playerShotsHTML(id, n); const el = document.getElementById('tbx'); if (el) el.innerHTML = h; }
      catch (e) { const el = document.getElementById('tbx'); if (el) el.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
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
    split: async (season) => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Cargando splits…</div>';
      try {
        body().innerHTML = '<h2>Splits <small>casa/visita, por mes, por rival…</small></h2>' + await splitsHTML(id, season, avg);
        const ss = document.getElementById('spss'); if (ss) ss.onchange = () => tabs.split(ss.value);
        document.querySelectorAll('#spc button').forEach(b => b.onclick = () => { document.querySelectorAll('#spc button').forEach(x => x.classList.toggle('on', x === b)); document.querySelectorAll('.spt').forEach(t => t.hidden = t.dataset.i !== b.dataset.i); });
      } catch (e) { body().innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
    },
    prem: async () => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Cargando premios y honores…</div>';
      try { body().innerHTML = '<h2>Premios y honores</h2>' + await awardsHTML(id); }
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
    '</tbody></table></div>' : '<div class="empty">Toca la ★ en la página de un jugador para guardarlo aquí.</div>') +
    '<h2>Equipos favoritos</h2>' + (favTeams().length ? '<div class="chips">' + favTeams().map(t => '<a class="chip" href="#/equipo/' + t.id + '"><b>★</b>' + esc(t.name) + '</a>').join('') + '</div>' : '<div class="empty">Toca la ★ en la página de un equipo para seguirlo y recibir alertas.</div>');
  document.querySelectorAll('.rm').forEach(b => b.onclick = () => { store.set('favs', favs().filter(x => String(x.id) !== b.dataset.id)); syncAlerts(); viewFavs(); });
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



/* ================= NUEVAS FUNCIONES ================= */
const CORE = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba';
const https = u => String(u || '').replace(/^http:/, 'https:');
const pending2 = {};
window.__hoopsResolveRaw = function (id, ok, body) {
  const p = pending2[id]; if (!p) return; delete pending2[id];
  ok ? p.resolve(body) : p.reject(new Error(body || 'Error'));
};
function getDataURL(url) {
  if (window.HoopsNative && window.HoopsNative.fetchB64) {
    return new Promise((resolve, reject) => {
      const id = 'b' + (++reqId); pending2[id] = { resolve, reject };
      window.HoopsNative.fetchB64(id, url);
      setTimeout(() => { if (pending2[id]) { delete pending2[id]; reject(new Error('Tiempo agotado')); } }, 20000);
    });
  }
  return fetch(url).then(r => r.blob()).then(b => new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); }));
}
async function teamsMap() {
  const d = await getJSON(SITE + '/teams', 24 * 3600e3);
  const m = {};
  ((((d.sports || [])[0] || {}).leagues || [{}])[0].teams || []).forEach(t => { const x = t.team; m[x.id] = { id: x.id, abbr: x.abbreviation, name: x.displayName, logo: x.logos && x.logos[0] && x.logos[0].href, color: x.color }; });
  return m;
}
const ymd = d => d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
let liveTimer = null;
function clearLive() { if (liveTimer) { clearInterval(liveTimer); liveTimer = null; } }
function stillOn(prefix) { return location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[0] === prefix; }
const fmtTime = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleTimeString('es-PR', { hour: 'numeric', minute: '2-digit' }); };
const fmtDay = s => { const d = new Date(s); return isNaN(d) ? '' : d.toLocaleDateString('es-PR', { weekday: 'short', day: 'numeric', month: 'short' }); };

/* ---------- 1. MARCADORES ---------- */
async function viewToday(q) {
  const d = q.d && q.d.length === 8 ? new Date(+q.d.slice(0, 4), +q.d.slice(4, 6) - 1, +q.d.slice(6, 8)) : new Date();
  const key = ymd(d);
  const prev = new Date(d); prev.setDate(d.getDate() - 1);
  const next = new Date(d); next.setDate(d.getDate() + 1);
  const isoV = key.slice(0, 4) + '-' + key.slice(4, 6) + '-' + key.slice(6, 8);
  $app.innerHTML = '<h1>Marcadores</h1><p class="sub">' + esc((x => x.charAt(0).toUpperCase() + x.slice(1))(d.toLocaleDateString('es-PR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))) + '</p>' +
    '<div class="ctrls datenav"><a class="btn" href="#/hoy?d=' + ymd(prev) + '">‹ Anterior</a><input type="date" id="dpick" value="' + isoV + '" aria-label="Fecha"><a class="btn" href="#/hoy?d=' + ymd(next) + '">Siguiente ›</a><a class="btn pri" href="#/hoy">Hoy</a></div>' +
    '<div id="sb"><div class="loading"><div class="spin"></div>Cargando juegos…</div></div>';
  document.getElementById('dpick').onchange = e => { if (e.target.value) location.hash = '#/hoy?d=' + e.target.value.replace(/-/g, ''); };
  async function load() {
    try {
      const r = await getJSON(SITE + '/scoreboard?dates=' + key, 15000);
      const box = document.getElementById('sb'); if (!box) return;
      const evs = r.events || [];
      if (!evs.length) { box.innerHTML = '<div class="empty">No hay juegos este día.</div>'; return; }
      let anyLive = false;
      box.innerHTML = '<div class="grid games">' + evs.map(ev => {
        const st = (ev.status || {}).type || {}; const comp = (ev.competitions || [])[0] || {};
        const cs = (comp.competitors || []).slice().sort((a, b) => (a.homeAway === 'away' ? -1 : 1));
        if (st.state === 'in') anyLive = true;
        const status = st.state === 'in' ? '<span class="live">EN VIVO · ' + esc(st.shortDetail || '') + '</span>' : st.state === 'post' ? '<span>' + esc(st.shortDetail === 'Final' ? 'Final' : st.shortDetail || 'Final') + '</span>' : '<span>' + esc(fmtTime(ev.date)) + '</span>';
        const bc = (comp.broadcasts || []).map(b => (b.names || []).join(', ')).filter(Boolean).join(' · ');
        const scores = cs.map(c => num(c.score));
        const rows = cs.map((c, i) => {
          const t = c.team || {}; const lose = st.state === 'post' && scores[i] < scores[1 - i];
          const rec = c.records && c.records[0] && c.records[0].summary;
          return '<div class="tr' + (lose ? ' lose' : '') + '"><img loading="lazy" src="' + esc(t.logo || '') + '" alt=""><span class="nm">' + esc(t.shortDisplayName || t.displayName || t.abbreviation) + (rec ? '<small>' + esc(rec) + '</small>' : '') + '</span><span class="sc">' + (st.state === 'pre' ? '' : esc(c.score || '0')) + '</span></div>';
        }).join('');
        const lds = cs.map(c => { const l = (c.leaders || []).find(x => x.name === 'points' || x.name === 'pointsPerGame') || (c.leaders || [])[0]; const x = l && l.leaders && l.leaders[0]; return x ? esc((x.athlete && (x.athlete.shortName || x.athlete.displayName)) || '') + ' ' + esc(x.displayValue || '') : ''; }).filter(Boolean).join(' · ');
        return '<a class="game" href="#/juego/' + ev.id + '"><div class="gs">' + status + '<span>' + esc(bc) + '</span></div>' + rows + (lds ? '<div class="ld">⭐ ' + lds + '</div>' : '') + '</a>';
      }).join('') + '</div>' + (anyLive ? '<p class="note">Se actualiza solo cada 30 segundos.</p>' : '');
      clearLive();
      if (anyLive) liveTimer = setInterval(() => { if (stillOn('hoy')) load(); else clearLive(); }, 30000);
    } catch (e) { const b = document.getElementById('sb'); if (b) b.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
  }
  load();
}

function splitCols(labels, rows) {
  const cols = [];
  labels.forEach((l, i) => {
    const sample = rows.map(r => r[i]).filter(v => v != null && v !== '' && v !== '--');
    if (sample.length && sample.every(v => COMBO_RE.test(String(v)))) { const n = COMBO[l] || [l + 'M', l + 'A']; cols.push({ h: n[0], i, p: 1 }); cols.push({ h: n[1], i, p: 2 }); }
    else cols.push({ h: LABEL_ES[l] || l, i, p: 0 });
  });
  const cell = (s, c) => { const v = s && s[c.i]; if (v == null) return ''; if (!c.p) return String(v); const m = String(v).match(/^(-?[\d.]+)-([\d.]+)$/); return m ? m[c.p] : String(v); };
  return { cols, cell };
}

async function viewGame(id) {
  loading('Cargando box score…');
  async function load(first) {
    let d;
    try { d = await getJSON(SITE + '/summary?event=' + id, 15000); } catch (e) { if (first) errorBox(e, () => viewGame(id)); return; }
    if (!stillOn('juego')) return;
    const hc = ((d.header || {}).competitions || [])[0] || {};
    const st = (hc.status || {}).type || {};
    const cs = (hc.competitors || []).slice().sort((a, b) => (a.homeAway === 'away' ? -1 : 1));
    const logo = t => (t.logos && t.logos[0] && t.logos[0].href) || t.logo || '';
    const mid = st.state === 'in' ? '<span class="live">● EN VIVO</span><br>' + esc(st.shortDetail || '') : esc(st.state === 'pre' ? fmtDay(hc.date) + ' ' + fmtTime(hc.date) : (st.shortDetail || 'Final'));
    let html = '<div class="bxh">' + cs.map((c, i) => '<div class="t"><a href="#/equipo/' + (c.team || {}).id + '"><img src="' + esc(logo(c.team || {})) + '" alt=""><b>' + esc((c.team || {}).displayName || '') + '</b></a>' + (c.record && c.record[0] ? '<small>' + esc(c.record[0].displayValue || c.record[0].summary || '') + '</small>' : '') + '</div>' + (i === 0 ? '<div><div class="sc">' + esc(cs[0].score || '–') + ' – ' + esc((cs[1] || {}).score || '–') + '</div><div class="mid">' + mid + '</div></div>' : '')).join('') + '</div>';
    const nick = c => ((c.team || {}).name || (c.team || {}).shortDisplayName || (c.team || {}).abbreviation || '');
    html += '<div class="actbar"><a class="btn" href="#/envivo?tab=nba&q=' + encodeURIComponent(nick(cs[1] || cs[0] || {})) + '">📺 Buscar en mis listas</a>' + (st.state === 'pre' ? '<a class="btn" href="#/apuestas">🎲 Ver líneas</a>' : '') + '</div>';
    // Parciales
    const per = Math.max(0, ...cs.map(c => (c.linescores || []).length));
    if (per) {
      html += '<h2>Por cuarto</h2><div class="tw"><table class="st"><thead><tr><th class="l fix">Equipo</th>' + Array.from({ length: per }, (_, i) => '<th>' + (i < 4 ? i + 1 : 'OT' + (i - 3 > 1 ? i - 3 : '')) + '</th>').join('') + '<th>T</th></tr></thead><tbody>' +
        cs.map(c => '<tr><td class="l fix">' + esc((c.team || {}).abbreviation || '') + '</td>' + Array.from({ length: per }, (_, i) => '<td>' + esc(((c.linescores || [])[i] || {}).displayValue || '') + '</td>').join('') + '<td><b>' + esc(c.score || '') + '</b></td></tr>').join('') + '</tbody></table></div>';
    }
    // Box score por equipo
    const bx = (d.boxscore || {}).players || [];
    if (!bx.length) html += '<div class="empty" style="margin-top:14px">El box score aparece cuando empieza el juego.</div>';
    const high = {};
    bx.forEach(tm => { const s0 = (tm.statistics || [])[0] || {}; (s0.labels || []).forEach((l, i) => { if (['PTS', 'REB', 'AST'].includes(l)) (s0.athletes || []).forEach(a => { const v = num((a.stats || [])[i]); if (isFinite(v) && v > (high[l] || -1)) high[l] = v; }); }); });
    bx.forEach(tm => {
      const s0 = (tm.statistics || [])[0] || {}; const ath = s0.athletes || [];
      const { cols, cell } = splitCols(s0.labels || [], ath.map(a => a.stats || []));
      const t = tm.team || {};
      let benchStarted = false;
      html += '<h2><img src="' + esc(t.logo || '') + '" alt="" style="width:24px;height:24px;object-fit:contain"> ' + esc(t.displayName || '') + '</h2><div class="tw"><table class="st"><thead><tr><th class="l fix">Jugador</th>' + cols.map(c => '<th>' + esc(c.h) + '</th>').join('') + '</tr></thead><tbody>' +
        ath.map(a => {
          const at = a.athlete || {};
          let sep = '';
          if (!a.starter && !benchStarted) { benchStarted = true; sep = ' class="bench-sep"'; }
          const name = '<td class="l fix"><a href="#/jugador/' + at.id + '">' + esc(at.shortName || at.displayName) + '</a>' + (a.starter ? ' <small style="color:var(--muted)">' + esc((at.position || {}).abbreviation || '') + '</small>' : '') + '</td>';
          if (a.didNotPlay || !(a.stats || []).length) return '<tr class="dnp"' + (sep ? ' style="border-top:2px solid var(--bd)"' : '') + '>' + name + '<td class="l" colspan="' + cols.length + '">' + esc(a.reason || 'No jugó') + '</td></tr>';
          return '<tr' + sep + '>' + name + cols.map(c => { const v = cell(a.stats, c); const hi = ['PTS', 'TRB', 'AST'].includes(c.h) && num(v) === high[c.h === 'TRB' ? 'REB' : c.h]; return '<td' + (hi ? ' class="best"' : '') + '>' + esc(v) + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody>' + ((s0.totals || []).length ? '<tfoot><tr><td class="l fix">Totales</td>' + cols.map(c => '<td>' + esc(cell(s0.totals, c)) + '</td>').join('') + '</tr></tfoot>' : '') + '</table></div>';
    });
    // Comparación de equipo
    const bt = (d.boxscore || {}).teams || [];
    if (bt.length === 2 && bx.length) {
      const a = bt.find(x => x.homeAway === 'away') || bt[0], h = bt.find(x => x.homeAway === 'home') || bt[1];
      html += '<h2>Estadísticas de equipo</h2><div class="tw"><table class="st"><thead><tr><th class="l">Estadística</th><th>' + esc((a.team || {}).abbreviation) + '</th><th>' + esc((h.team || {}).abbreviation) + '</th></tr></thead><tbody>' +
        (a.statistics || []).map((s, i) => '<tr><td class="l">' + esc(s.label || s.name) + '</td><td>' + esc(s.displayValue) + '</td><td>' + esc(((h.statistics || [])[i] || {}).displayValue || '') + '</td></tr>').join('') + '</tbody></table></div>';
    }
    const shots = extractShots(d);
    if (shots.length) {
      const pl = {}; bx.forEach(tm => (((tm.statistics || [])[0] || {}).athletes || []).forEach(a => { if (a.athlete) pl[a.athlete.id] = { n: a.athlete.shortName || a.athlete.displayName, t: (tm.team || {}).abbreviation }; }));
      const shooters = [...new Set(shots.map(x => String(x.pid)))].filter(i => pl[i]).sort((a, b) => pl[a].t.localeCompare(pl[b].t) || pl[a].n.localeCompare(pl[b].n));
      html += '<h2>Mapa de tiros</h2><div class="ctrls"><select id="shf"><option value="">Todos los tiros</option>' + cs.map(c => '<option value="t' + (c.team || {}).id + '">' + esc((c.team || {}).displayName || '') + '</option>').join('') +
        shooters.map(i => '<option value="p' + i + '">' + esc(pl[i].t + ' · ' + pl[i].n) + '</option>').join('') + '</select></div><div id="shc"></div>';
    }
    if (st.state === 'in') html += '<p class="note">Se actualiza solo cada 30 segundos.</p>';
    const prevSel = (document.getElementById('shf') || {}).value || '';
    const y = window.scrollY; $app.innerHTML = html; if (!first) window.scrollTo(0, y);
    const shf = document.getElementById('shf');
    if (shf) {
      const drawSh = () => { const v = shf.value; const f = !v ? shots : v[0] === 't' ? shots.filter(x => String(x.team) === v.slice(1)) : shots.filter(x => String(x.pid) === v.slice(1)); document.getElementById('shc').innerHTML = shotPanel(f); };
      if (prevSel) shf.value = prevSel; shf.onchange = drawSh; drawSh();
    }
    clearLive();
    if (st.state === 'in') liveTimer = setInterval(() => { if (stillOn('juego')) load(false); else clearLive(); }, 30000);
  }
  load(true);
}

/* ---------- 2. COMPARAR ---------- */
const CMP_COLORS = ['#F2711C', '#2F80ED', '#27AE60'];
async function loadPlayerPack(id) {
  const [bio, stats] = await Promise.all([getJSON(WEB + '/athletes/' + id).catch(() => ({})), getJSON(WEB + '/athletes/' + id + '/stats')]);
  const cats = (stats.categories || []).map(c => normCategory(c, stats.teams));
  const a = bio.athlete || {};
  return { id, name: a.displayName || 'Jugador', team: (a.team || {}).abbreviation || '', img: (a.headshot && a.headshot.href) || headshot(id), avg: cats.find(c => c.name === 'averages'), tot: cats.find(c => c.name === 'totals') };
}
function multiLine(series, key) {
  const data = series.map(s => { const i = s.avg ? s.avg.cols.indexOf(key) : -1; return { c: s.color, n: s.name, pts: s.avg ? s.avg.rows.map((r, j) => ({ x: j + 1, y: num(r.cells[i]), s: r.season.displayName })).filter(p => isFinite(p.y)) : [] }; });
  const maxX = Math.max(2, ...data.map(d => d.pts.length));
  const maxY = Math.max(1, ...data.flatMap(d => d.pts.map(p => p.y))) * 1.12;
  const W = 640, H = 240, L = 34, R = 10, T = 12, B = 30;
  const X = x => L + (x - 1) * (W - L - R) / (maxX - 1), Y = v => T + (H - T - B) * (1 - v / maxY);
  let g = [0, .25, .5, .75, 1].map(f => '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(maxY * f) + '" y2="' + Y(maxY * f) + '" stroke="var(--tb)"/><text x="' + (L - 4) + '" y="' + (Y(maxY * f) + 3) + '" text-anchor="end">' + (maxY * f).toFixed(maxY < 5 ? 1 : 0) + '</text>').join('');
  for (let x = 1; x <= maxX; x += Math.ceil(maxX / 10)) g += '<text x="' + X(x) + '" y="' + (H - 10) + '" text-anchor="middle">' + x + '</text>';
  return '<svg viewBox="0 0 ' + W + ' ' + H + '">' + g + data.map(d => d.pts.length ? '<path d="' + d.pts.map((p, j) => (j ? 'L' : 'M') + X(p.x).toFixed(1) + ',' + Y(p.y).toFixed(1)).join('') + '" fill="none" stroke="' + d.c + '" stroke-width="2.5"/>' + d.pts.map(p => '<circle cx="' + X(p.x) + '" cy="' + Y(p.y) + '" r="3" fill="' + d.c + '"><title>' + esc(d.n + ' ' + p.s + ': ' + p.y) + '</title></circle>').join('') : '').join('') +
    '<text x="' + (W - R) + '" y="' + (H - 0) + '" text-anchor="end">temporada nº</text></svg>';
}
async function viewCompare(q) {
  const ids = (q.ids || '').split(',').filter(Boolean).slice(0, 3);
  const setIds = arr => { location.hash = '#/comparar?ids=' + arr.join(','); };
  $app.innerHTML = '<h1>Comparar jugadores</h1><p class="sub">Escoge hasta 3 jugadores</p><div class="cmp-slots" id="slots"></div><div id="cmpb"></div>';
  const slots = document.getElementById('slots');
  slots.innerHTML = [0, 1, 2].map(i => ids[i] ? '<div class="slot c' + i + '" id="sl' + i + '"><div class="loading" style="padding:8px">…</div></div>' :
    '<div class="slot c' + i + '"><input class="inp" placeholder="+ Agregar jugador ' + (i + 1) + '" data-i="' + i + '" autocomplete="off"><div class="suggest" hidden></div></div>').join('');
  slots.querySelectorAll('input').forEach(inp => {
    const box = inp.nextElementSibling; let t;
    inp.oninput = () => {
      clearTimeout(t); const qq = inp.value.trim(); if (qq.length < 2) { box.hidden = true; return; }
      t = setTimeout(async () => {
        try {
          const d = await getJSON(searchURL(qq, 6)); const items = (d.items || []).filter(x => !x.type || x.type === 'player');
          box.innerHTML = items.map(x => '<a href="javascript:void 0" data-id="' + x.id + '"><img src="' + esc((x.image && (x.image.default || x.image.href)) || headshot(x.id)) + '" alt="" onerror="this.style.visibility=\'hidden\'"><span>' + esc(x.displayName) + '<small>' + esc(teamOf(x)) + '</small></span></a>').join('') || '<a>Sin resultados</a>';
          box.hidden = false;
          box.querySelectorAll('a[data-id]').forEach(a => a.onclick = () => { if (!ids.includes(a.dataset.id)) setIds(ids.concat(a.dataset.id)); });
        } catch (e) { box.hidden = true; }
      }, 250);
    };
  });
  if (!ids.length) { document.getElementById('cmpb').innerHTML = '<div class="empty">Busca y agrega jugadores para compararlos lado a lado: promedios de carrera, totales, avanzadas y gráfica temporada por temporada.</div>'; return; }
  const packs = await Promise.all(ids.map(id => loadPlayerPack(id).catch(() => null)));
  packs.forEach((p, i) => {
    const el = document.getElementById('sl' + i); if (!el) return;
    el.innerHTML = p ? '<button class="x" aria-label="Quitar" data-i="' + i + '">✕</button><div class="who"><img src="' + esc(p.img) + '" alt="" onerror="this.style.visibility=\'hidden\'"><div><a href="#/jugador/' + p.id + '"><b>' + esc(p.name) + '</b></a><br><small>' + esc(p.team) + ' · ' + (p.avg ? p.avg.rows.length : 0) + ' temporadas</small></div></div>' : '<button class="x" data-i="' + i + '">✕</button>No se pudo cargar';
  });
  slots.querySelectorAll('.x').forEach(b => b.onclick = () => setIds(ids.filter((_, j) => j !== +b.dataset.i)));
  const ok = packs.map((p, i) => p && Object.assign(p, { color: CMP_COLORS[i] })).filter(Boolean);
  const pick = (t, h) => { if (!t || !t.totals) return NaN; const i = t.cols.indexOf(h); return i < 0 ? NaN : num(t.totals[i]); };
  const advT = p => p.avg ? advancedFrom(p.avg).totals : null;
  const advI = h => ['TS%', 'eFG%', '3PAr', 'FTr', 'AST/TOV', 'PTS/36', 'TRB/36', 'AST/36', 'STK/36', 'PTS+TRB+AST'].indexOf(h);
  const ROWS = [
    ['Por partido (carrera)'], ['Temporadas', p => p.avg ? p.avg.rows.length : NaN, 0], ['Partidos', p => pick(p.avg, 'G'), 0], ['MP', p => pick(p.avg, 'MP')], ['PTS', p => pick(p.avg, 'PTS')], ['TRB', p => pick(p.avg, 'TRB')], ['AST', p => pick(p.avg, 'AST')], ['STL', p => pick(p.avg, 'STL')], ['BLK', p => pick(p.avg, 'BLK')], ['TOV', p => pick(p.avg, 'TOV'), 1, true], ['FG%', p => pick(p.avg, 'FG%')], ['3P%', p => pick(p.avg, '3P%')], ['FT%', p => pick(p.avg, 'FT%')],
    ['Avanzadas (carrera)'], ['TS%', p => num((advT(p) || [])[advI('TS%')])], ['eFG%', p => num((advT(p) || [])[advI('eFG%')])], ['PTS/36', p => num((advT(p) || [])[advI('PTS/36')])], ['AST/TOV', p => num((advT(p) || [])[advI('AST/TOV')]), 2],
    ['Totales (carrera)'], ['PTS', p => pick(p.tot, 'PTS'), 0], ['TRB', p => pick(p.tot, 'TRB'), 0], ['AST', p => pick(p.tot, 'AST'), 0], ['STL', p => pick(p.tot, 'STL'), 0], ['BLK', p => pick(p.tot, 'BLK'), 0], ['3P', p => pick(p.tot, '3P'), 0]
  ];
  const fmtN = (v, d) => !isFinite(v) ? '—' : d === 0 ? Math.round(v).toLocaleString('en-US') : v.toFixed(d || 1);
  const keys = ['PTS', 'TRB', 'AST', 'STL', 'BLK', 'FG%', '3P%', 'MP'];
  document.getElementById('cmpb').innerHTML = '<div class="tw"><table class="st"><thead><tr><th class="l fix">Estadística</th>' + ok.map(p => '<th style="color:' + p.color + '">' + esc(p.name) + '</th>').join('') + '</tr></thead><tbody>' +
    ROWS.map(r => {
      if (r.length === 1) return '<tr><td class="l fix" colspan="' + (ok.length + 1) + '" style="background:var(--th);font-weight:700">' + r[0] + '</td></tr>';
      const vals = ok.map(p => r[1](p)); const fin = vals.filter(isFinite);
      const best = fin.length > 1 ? (r[3] ? Math.min(...fin) : Math.max(...fin)) : null;
      return '<tr><td class="l fix">' + r[0] + '</td>' + vals.map(v => '<td' + (best != null && v === best ? ' class="best"' : '') + '>' + fmtN(v, r[2]) + '</td>').join('') + '</tr>';
    }).join('') + '</tbody></table></div>' +
    '<h2>Temporada por temporada</h2><div class="ctrls"><div class="seg" id="ck">' + keys.map((k, i) => '<button data-k="' + k + '"' + (i ? '' : ' class="on"') + '>' + k + '</button>').join('') + '</div></div>' +
    '<div class="lg">' + ok.map(p => '<span style="color:' + p.color + '">' + esc(p.name) + '</span>').join('') + '</div><div class="chart" id="cc">' + multiLine(ok, 'PTS') + '</div><p class="note">Eje horizontal: número de temporada en la carrera (1ª, 2ª, 3ª…). Resaltado = mejor valor.</p>';
  document.querySelectorAll('#ck button').forEach(b => b.onclick = () => { document.querySelectorAll('#ck button').forEach(x => x.classList.toggle('on', x === b)); document.getElementById('cc').innerHTML = multiLine(ok, b.dataset.k); });
}

/* ---------- 3. EQUIPO COMPLETO ---------- */
function favTeams() { return store.get('favTeams', []); }
function isFavTeam(id) { return favTeams().some(t => String(t.id) === String(id)); }
function toggleFavTeam(t) { let f = favTeams(); if (isFavTeam(t.id)) f = f.filter(x => String(x.id) !== String(t.id)); else f.unshift(t); store.set('favTeams', f); syncAlerts(); return isFavTeam(t.id); }

async function viewTeamFull(id, q) {
  loading('Cargando equipo…');
  let r, ti;
  try { [r, ti] = await Promise.all([getJSON(SITE + '/teams/' + id + '/roster'), getJSON(SITE + '/teams/' + id).catch(() => ({}))]); }
  catch (e) { return errorBox(e, () => viewTeamFull(id, q)); }
  const t = ti.team || r.team || {};
  let ath = r.athletes || [];
  if (ath.length && ath[0].items) ath = ath.reduce((a, g) => a.concat(g.items), []);
  const rec = t.record && t.record.items && t.record.items[0] && t.record.items[0].summary;
  const logo = (t.logos && t.logos[0] && t.logos[0].href) || t.logo || '';
  const tab = q.tab || 'plantilla';
  $app.innerHTML = '<div class="th" style="--tc:#' + esc(t.color || '14213D') + '"><img src="' + esc(logo) + '" alt=""><div style="flex:1"><h1>' + esc(t.displayName || 'Equipo') + ' <button class="fav' + (isFavTeam(id) ? ' on' : '') + '" id="tfav" title="Equipo favorito" style="color:' + (isFavTeam(id) ? '#FFD23F' : 'rgba(255,255,255,.5)') + '">★</button></h1>' +
    (rec ? '<div>Récord: <b>' + esc(rec) + '</b>' + (t.standingSummary ? ' · ' + esc(t.standingSummary) : '') + '</div>' : '') + '</div></div>' +
    '<div class="ctrls" style="margin-top:12px"><div class="seg" id="ttabs">' + [['plantilla', 'Plantilla'], ['stats', 'Estadísticas y líderes'], ['cal', 'Calendario'], ['quint', 'Quintetos'], ['les', 'Lesiones'], ['news', 'Noticias']].map(x => '<button data-t="' + x[0] + '"' + (x[0] === tab ? ' class="on"' : '') + '>' + x[1] + '</button>').join('') + '</div></div><div id="tbody"></div>';
  document.getElementById('tfav').onclick = e => { const on = toggleFavTeam({ id, abbr: t.abbreviation, name: t.displayName }); e.currentTarget.style.color = on ? '#FFD23F' : 'rgba(255,255,255,.5)'; };
  const body = () => document.getElementById('tbody');
  const tabs = {
    plantilla: () => {
      body().innerHTML = '<div class="tw"><table class="st"><thead><tr><th class="l">No.</th><th class="l fix">Jugador</th><th class="l">Pos</th><th class="l">Alt.</th><th class="l">Peso</th><th>Edad</th><th>Exp</th><th class="l">Universidad</th></tr></thead><tbody>' +
        ath.map(p => '<tr><td class="l">' + esc(p.jersey || '') + '</td><td class="l fix pl"><img loading="lazy" src="' + esc((p.headshot && p.headshot.href) || headshot(p.id)) + '" alt="" onerror="this.style.visibility=\'hidden\'"><a href="#/jugador/' + p.id + '">' + esc(p.displayName || p.fullName) + '</a></td><td class="l">' + esc(p.position && p.position.abbreviation || '') + '</td><td class="l">' + esc(p.displayHeight || '') + '</td><td class="l">' + esc(p.displayWeight || '') + '</td><td>' + esc(p.age || '') + '</td><td>' + esc(p.experience ? (p.experience.years === 0 ? 'R' : p.experience.years) : '') + '</td><td class="l">' + esc(p.college && (p.college.name || p.college.shortName) || '') + '</td></tr>').join('') + '</tbody></table></div>';
    },
    stats: async () => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Cargando estadísticas de ' + ath.length + ' jugadores…</div>';
      const res = await Promise.all(ath.map(p => getJSON(WEB + '/athletes/' + p.id + '/stats').then(s => ({ p, s })).catch(() => null)));
      const season = currentSeason();
      const rows = res.filter(Boolean).map(({ p, s }) => {
        const c = (s.categories || []).find(x => x.name === 'averages'); if (!c) return null;
        const n = normCategory(c, s.teams);
        let row = n.rows.filter(r => r.season.year === season); row = row[row.length - 1];
        if (!row) return null;
        const g = h => { const i = n.cols.indexOf(h); return i < 0 ? '' : row.cells[i]; };
        return { p, g };
      }).filter(Boolean);
      if (!rows.length) { body().innerHTML = '<div class="empty">Todavía no hay estadísticas de esta temporada.</div>'; return; }
      rows.sort((a, b) => num(b.g('PTS')) - num(a.g('PTS')));
      const C = ['G', 'GS', 'MP', 'PTS', 'TRB', 'AST', 'STL', 'BLK', 'TOV', 'FG%', '3P%', 'FT%'];
      const best = {}; C.forEach(h => { if (h === 'TOV') return; best[h] = Math.max(...rows.map(r => num(r.g(h))).filter(isFinite)); });
      const lead = ['PTS', 'TRB', 'AST', 'STL', 'BLK'].map(h => { const top = rows.slice().sort((a, b) => (num(b.g(h)) || 0) - (num(a.g(h)) || 0))[0]; return '<div class="chip"><b>' + esc(top.g(h)) + ' ' + h + '</b><a href="#/jugador/' + top.p.id + '">' + esc(top.p.displayName) + '</a></div>'; }).join('');
      body().innerHTML = '<h2>Líderes del equipo <small>' + seasonLabel(season) + '</small></h2><div class="chips">' + lead + '</div><h2>Por partido <small>' + seasonLabel(season) + '</small></h2><div class="tw"><table class="st"><thead><tr><th class="l fix">Jugador</th>' + C.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' +
        rows.map(r => '<tr><td class="l fix"><a href="#/jugador/' + r.p.id + '">' + esc(r.p.displayName) + '</a></td>' + C.map(h => { const v = r.g(h); return '<td' + (best[h] != null && num(v) === best[h] ? ' class="best"' : '') + '>' + esc(v || '—') + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table></div>';
    },
    cal: async () => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Cargando calendario…</div>';
      try {
        const d = await getJSON(SITE + '/teams/' + id + '/schedule');
        const evs = d.events || [];
        if (!evs.length) { body().innerHTML = '<div class="empty">Sin juegos.</div>'; return; }
        let w = 0, l = 0;
        body().innerHTML = '<div class="tw"><table class="st"><thead><tr><th class="l">G</th><th class="l fix">Fecha</th><th class="l"></th><th class="l">Rival</th><th class="l">Resultado</th><th class="l">Récord</th></tr></thead><tbody>' +
          evs.map((ev, j) => {
            const c = (ev.competitions || [])[0] || {}; const cs = c.competitors || [];
            const me = cs.find(x => String((x.team || {}).id) === String(id)) || cs[0] || {}; const op = cs.find(x => x !== me) || {};
            const st = (c.status || {}).type || {};
            const sc = x => x.score && typeof x.score === 'object' ? x.score.displayValue : x.score;
            let res = esc(fmtTime(ev.date)), recTxt = '';
            if (st.completed) { const win = me.winner === true || num(sc(me)) > num(sc(op)); win ? w++ : l++; res = '<b style="color:' + (win ? '#1C7C3A' : '#B3261E') + '">' + (win ? 'G' : 'P') + '</b> ' + esc(sc(me)) + '-' + esc(sc(op)); recTxt = w + '-' + l; }
            const ol = (op.team || {}).logos && op.team.logos[0] && op.team.logos[0].href;
            return '<tr><td class="l rk">' + (j + 1) + '</td><td class="l fix"><a href="#/juego/' + ev.id + '">' + esc(fmtDay(ev.date)) + '</a></td><td class="l">' + (me.homeAway === 'home' ? 'vs' : '@') + '</td><td class="l pl">' + (ol ? '<img src="' + esc(ol) + '" alt="" style="width:20px;height:20px;object-fit:contain;background:none">' : '') + '<a href="#/equipo/' + (op.team || {}).id + '">' + esc((op.team || {}).displayName || '') + '</a></td><td class="l">' + res + '</td><td class="l">' + recTxt + '</td></tr>';
          }).join('') + '</tbody></table></div><p class="note">G = ganado, P = perdido. Toca la fecha para ver el box score.</p>';
      } catch (e) { body().innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
    },
    quint: async () => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Conectando con NBA.com…</div>';
      primeEspnNames();
      try { body().innerHTML = await teamLineupsHTML(t.abbreviation); }
      catch (e) { body().innerHTML = nbaErr(e); document.getElementById('nbar').onclick = () => tabs.quint(); }
    },
    news: async () => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Cargando noticias…</div>';
      try { const d = await getJSON(SITE + '/news?limit=25&team=' + id, 5 * 60e3); body().innerHTML = newsCards(d.articles || []); }
      catch (e) { body().innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
    },
    les: async () => {
      body().innerHTML = '<div class="loading"><div class="spin"></div>Cargando lesiones…</div>';
      try {
        const d = await getJSON(SITE + '/injuries', 10 * 60e3);
        const tm = (d.injuries || []).find(x => String(x.id) === String(id) || x.displayName === t.displayName);
        body().innerHTML = tm && (tm.injuries || []).length ? '<div class="card">' + tm.injuries.map(injRow).join('') + '</div>' : '<div class="empty">✅ Sin lesionados reportados.</div>';
      } catch (e) { body().innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
    }
  };
  document.querySelectorAll('#ttabs button').forEach(b => b.onclick = () => { document.querySelectorAll('#ttabs button').forEach(x => x.classList.toggle('on', x === b)); history.replaceState(null, '', '#/equipo/' + id + '?tab=' + b.dataset.t); tabs[b.dataset.t](); });
  (tabs[tab] || tabs.plantilla)();
}

/* ---------- 4. RÉCORDS DE TODOS LOS TIEMPOS ---------- */
// Jugadores retirados: totales finales de temporada regular. Activos/recientes: se calculan en vivo desde ESPN.
const ALLTIME = {
  PTS: { t: 'Puntos', ret: [['Kareem Abdul-Jabbar', 38387], ['Karl Malone', 36928], ['Kobe Bryant', 33643], ['Michael Jordan', 32292], ['Dirk Nowitzki', 31560], ['Wilt Chamberlain', 31419], ["Shaquille O'Neal", 28596], ['Carmelo Anthony', 28289], ['Moses Malone', 27409], ['Elvin Hayes', 27313], ['Hakeem Olajuwon', 26946], ['Oscar Robertson', 26710], ['Dominique Wilkins', 26668], ['Tim Duncan', 26496], ['Paul Pierce', 26397], ['John Havlicek', 26395], ['Kevin Garnett', 26071], ['Vince Carter', 25728], ['Alex English', 25613], ['Reggie Miller', 25279], ['Jerry West', 25192], ['Patrick Ewing', 24815], ['Ray Allen', 24505], ['Allen Iverson', 24368]], act: [1966, 3202, 3992, 3468, 3975, 3978, 6606, 3032977, 2779] },
  TRB: { t: 'Rebotes', ret: [['Wilt Chamberlain', 23924], ['Bill Russell', 21620], ['Kareem Abdul-Jabbar', 17440], ['Elvin Hayes', 16279], ['Moses Malone', 16212], ['Tim Duncan', 15091], ['Karl Malone', 14968], ['Robert Parish', 14715], ['Kevin Garnett', 14662], ['Dwight Howard', 14627], ['Nate Thurmond', 14464], ['Walt Bellamy', 14241], ['Wes Unseld', 13769], ['Hakeem Olajuwon', 13748], ["Shaquille O'Neal", 13099], ['Buck Williams', 13017], ['Jerry Lucas', 12942], ['Bob Pettit', 12849], ['Charles Barkley', 12546], ['Dikembe Mutombo', 12359]], act: [1966, 6585, 3442, 3468, 3032976, 3112335, 3202, 3032977, 6583] },
  AST: { t: 'Asistencias', ret: [['John Stockton', 15806], ['Jason Kidd', 12091], ['Steve Nash', 10335], ['Mark Jackson', 10334], ['Magic Johnson', 10141], ['Oscar Robertson', 9887], ['Isiah Thomas', 9061], ['Gary Payton', 8966], ['Andre Miller', 8524], ['Rod Strickland', 7987], ['Rajon Rondo', 7584], ['Maurice Cheeks', 7392], ['Lenny Wilkens', 7211], ['Terry Porter', 7160], ['Tim Hardaway', 7095], ['Tony Parker', 7036], ['Bob Cousy', 6955], ['Guy Rodgers', 6917]], act: [2779, 1966, 3468, 3992, 3012, 3195, 3975, 3112335] },
  STL: { t: 'Robos', ret: [['John Stockton', 3265], ['Jason Kidd', 2684], ['Michael Jordan', 2514], ['Gary Payton', 2445], ['Maurice Cheeks', 2310], ['Scottie Pippen', 2307], ['Clyde Drexler', 2207], ['Hakeem Olajuwon', 2162], ['Alvin Robertson', 2112], ['Karl Malone', 2085], ['Mookie Blaylock', 2075], ['Allen Iverson', 1983], ['Derek Harper', 1957], ['Kevin Garnett', 1859]], act: [2779, 1966, 3468, 3992, 3012] },
  BLK: { t: 'Tapones', ret: [['Hakeem Olajuwon', 3830], ['Dikembe Mutombo', 3289], ['Kareem Abdul-Jabbar', 3189], ['Mark Eaton', 3064], ['Tim Duncan', 3020], ['David Robinson', 2954], ['Patrick Ewing', 2894], ["Shaquille O'Neal", 2732], ['Tree Rollins', 2542], ['Robert Parish', 2361], ['Alonzo Mourning', 2356], ['Marcus Camby', 2331], ['Dwight Howard', 2228], ['Ben Wallace', 2137], ['Shawn Bradley', 2119], ['Manute Bol', 2086], ['Kevin Garnett', 2037]], act: [3448, 6583, 1966, 3032976, 3133628, 3202] },
  '3P': { t: 'Triples anotados', ret: [['Ray Allen', 2973], ['Reggie Miller', 2560], ['Kyle Korver', 2450], ['Vince Carter', 2290], ['Jason Terry', 2282], ['Jamal Crawford', 2221], ['Paul Pierce', 2143], ['Jason Kidd', 1988], ['Joe Johnson', 1978], ['JJ Redick', 1950]], act: [3975, 3992, 6606, 1966, 3202, 6475, 4251, 3012, 2990969] }
};
async function liveCareer(id) {
  const [bio, s] = await Promise.all([getJSON(WEB + '/athletes/' + id, 6 * 3600e3), getJSON(WEB + '/athletes/' + id + '/stats', 6 * 3600e3)]);
  const c = (s.categories || []).find(x => x.name === 'totals'); if (!c) return null;
  const n = normCategory(c, s.teams);
  const a = bio.athlete || {};
  const get = h => { const i = n.cols.indexOf(h); return i < 0 || !n.totals ? NaN : num(n.totals[i]); };
  return { id, name: a.displayName, active: a.active !== false, PTS: get('PTS'), TRB: get('TRB'), AST: get('AST'), STL: get('STL'), BLK: get('BLK'), '3P': get('3P') };
}
async function viewRecords(body) {
  body.innerHTML = '<div class="loading"><div class="spin"></div>Calculando récords con datos en vivo…</div>';
  const ids = [...new Set(Object.values(ALLTIME).flatMap(x => x.act))];
  const live = (await Promise.all(ids.map(id => liveCareer(id).catch(() => null)))).filter(Boolean);
  const html = Object.keys(ALLTIME).map(k => {
    const A = ALLTIME[k];
    const list = A.ret.map(([n, v]) => ({ n, v, live: false }));
    live.forEach(p => { if (A.act.includes(+p.id) && isFinite(p[k]) && !list.some(x => x.n === p.name)) list.push({ n: p.name, v: p[k], live: true, id: p.id, active: p.active }); });
    list.sort((a, b) => b.v - a.v);
    return '<div class="card leader"><h3>' + A.t + '</h3><ol>' + list.slice(0, 15).map((x, i) => '<li><span class="rk">' + (i + 1) + '</span><span class="nm">' + (x.id ? '<a href="#/jugador/' + x.id + '">' + esc(x.n) + '</a>' : esc(x.n)) + (x.live && x.active ? ' <span class="tag dtd" title="En activo, se actualiza en vivo">activo</span>' : '') + '</span><span class="vl">' + Math.round(x.v).toLocaleString('en-US') + '</span></li>').join('') + '</ol></div>';
  }).join('');
  body.innerHTML = '<p class="sub">Temporada regular, carrera completa. Los jugadores marcados <span class="tag dtd">activo</span> se actualizan en vivo.</p><div class="grid leaders">' + html + '</div>';
}

/* ---------- 8. CAMPEONES ---------- */
const CHAMPS = [
  [2026, 'New York Knicks', 'San Antonio Spurs', '4-1', 'Jalen Brunson'], [2025, 'Oklahoma City Thunder', 'Indiana Pacers', '4-3', 'Shai Gilgeous-Alexander'], [2024, 'Boston Celtics', 'Dallas Mavericks', '4-1', 'Jaylen Brown'], [2023, 'Denver Nuggets', 'Miami Heat', '4-1', 'Nikola Jokić'],
  [2022, 'Golden State Warriors', 'Boston Celtics', '4-2', 'Stephen Curry'], [2021, 'Milwaukee Bucks', 'Phoenix Suns', '4-2', 'Giannis Antetokounmpo'], [2020, 'Los Angeles Lakers', 'Miami Heat', '4-2', 'LeBron James'], [2019, 'Toronto Raptors', 'Golden State Warriors', '4-2', 'Kawhi Leonard'],
  [2018, 'Golden State Warriors', 'Cleveland Cavaliers', '4-0', 'Kevin Durant'], [2017, 'Golden State Warriors', 'Cleveland Cavaliers', '4-1', 'Kevin Durant'], [2016, 'Cleveland Cavaliers', 'Golden State Warriors', '4-3', 'LeBron James'], [2015, 'Golden State Warriors', 'Cleveland Cavaliers', '4-2', 'Andre Iguodala'],
  [2014, 'San Antonio Spurs', 'Miami Heat', '4-1', 'Kawhi Leonard'], [2013, 'Miami Heat', 'San Antonio Spurs', '4-3', 'LeBron James'], [2012, 'Miami Heat', 'Oklahoma City Thunder', '4-1', 'LeBron James'], [2011, 'Dallas Mavericks', 'Miami Heat', '4-2', 'Dirk Nowitzki'],
  [2010, 'Los Angeles Lakers', 'Boston Celtics', '4-3', 'Kobe Bryant'], [2009, 'Los Angeles Lakers', 'Orlando Magic', '4-1', 'Kobe Bryant'], [2008, 'Boston Celtics', 'Los Angeles Lakers', '4-2', 'Paul Pierce'], [2007, 'San Antonio Spurs', 'Cleveland Cavaliers', '4-0', 'Tony Parker'],
  [2006, 'Miami Heat', 'Dallas Mavericks', '4-2', 'Dwyane Wade'], [2005, 'San Antonio Spurs', 'Detroit Pistons', '4-3', 'Tim Duncan'], [2004, 'Detroit Pistons', 'Los Angeles Lakers', '4-1', 'Chauncey Billups'], [2003, 'San Antonio Spurs', 'New Jersey Nets', '4-2', 'Tim Duncan'],
  [2002, 'Los Angeles Lakers', 'New Jersey Nets', '4-0', "Shaquille O'Neal"], [2001, 'Los Angeles Lakers', 'Philadelphia 76ers', '4-1', "Shaquille O'Neal"], [2000, 'Los Angeles Lakers', 'Indiana Pacers', '4-2', "Shaquille O'Neal"], [1999, 'San Antonio Spurs', 'New York Knicks', '4-1', 'Tim Duncan'],
  [1998, 'Chicago Bulls', 'Utah Jazz', '4-2', 'Michael Jordan'], [1997, 'Chicago Bulls', 'Utah Jazz', '4-2', 'Michael Jordan'], [1996, 'Chicago Bulls', 'Seattle SuperSonics', '4-2', 'Michael Jordan'], [1995, 'Houston Rockets', 'Orlando Magic', '4-0', 'Hakeem Olajuwon'],
  [1994, 'Houston Rockets', 'New York Knicks', '4-3', 'Hakeem Olajuwon'], [1993, 'Chicago Bulls', 'Phoenix Suns', '4-2', 'Michael Jordan'], [1992, 'Chicago Bulls', 'Portland Trail Blazers', '4-2', 'Michael Jordan'], [1991, 'Chicago Bulls', 'Los Angeles Lakers', '4-1', 'Michael Jordan'],
  [1990, 'Detroit Pistons', 'Portland Trail Blazers', '4-1', 'Isiah Thomas'], [1989, 'Detroit Pistons', 'Los Angeles Lakers', '4-0', 'Joe Dumars'], [1988, 'Los Angeles Lakers', 'Detroit Pistons', '4-3', 'James Worthy'], [1987, 'Los Angeles Lakers', 'Boston Celtics', '4-2', 'Magic Johnson'],
  [1986, 'Boston Celtics', 'Houston Rockets', '4-2', 'Larry Bird'], [1985, 'Los Angeles Lakers', 'Boston Celtics', '4-2', 'Kareem Abdul-Jabbar'], [1984, 'Boston Celtics', 'Los Angeles Lakers', '4-3', 'Larry Bird'], [1983, 'Philadelphia 76ers', 'Los Angeles Lakers', '4-0', 'Moses Malone'],
  [1982, 'Los Angeles Lakers', 'Philadelphia 76ers', '4-2', 'Magic Johnson'], [1981, 'Boston Celtics', 'Houston Rockets', '4-2', 'Cedric Maxwell'], [1980, 'Los Angeles Lakers', 'Philadelphia 76ers', '4-2', 'Magic Johnson'], [1979, 'Seattle SuperSonics', 'Washington Bullets', '4-1', 'Dennis Johnson'],
  [1978, 'Washington Bullets', 'Seattle SuperSonics', '4-3', 'Wes Unseld'], [1977, 'Portland Trail Blazers', 'Philadelphia 76ers', '4-2', 'Bill Walton'], [1976, 'Boston Celtics', 'Phoenix Suns', '4-2', 'Jo Jo White'], [1975, 'Golden State Warriors', 'Washington Bullets', '4-0', 'Rick Barry'],
  [1974, 'Boston Celtics', 'Milwaukee Bucks', '4-3', 'John Havlicek'], [1973, 'New York Knicks', 'Los Angeles Lakers', '4-1', 'Willis Reed'], [1972, 'Los Angeles Lakers', 'New York Knicks', '4-1', 'Wilt Chamberlain'], [1971, 'Milwaukee Bucks', 'Baltimore Bullets', '4-0', 'Kareem Abdul-Jabbar'],
  [1970, 'New York Knicks', 'Los Angeles Lakers', '4-3', 'Willis Reed'], [1969, 'Boston Celtics', 'Los Angeles Lakers', '4-3', 'Jerry West'], [1968, 'Boston Celtics', 'Los Angeles Lakers', '4-2', ''], [1967, 'Philadelphia 76ers', 'San Francisco Warriors', '4-2', ''],
  [1966, 'Boston Celtics', 'Los Angeles Lakers', '4-3', ''], [1965, 'Boston Celtics', 'Los Angeles Lakers', '4-1', ''], [1964, 'Boston Celtics', 'San Francisco Warriors', '4-1', ''], [1963, 'Boston Celtics', 'Los Angeles Lakers', '4-2', ''],
  [1962, 'Boston Celtics', 'Los Angeles Lakers', '4-3', ''], [1961, 'Boston Celtics', 'St. Louis Hawks', '4-1', ''], [1960, 'Boston Celtics', 'St. Louis Hawks', '4-3', ''], [1959, 'Boston Celtics', 'Minneapolis Lakers', '4-0', ''],
  [1958, 'St. Louis Hawks', 'Boston Celtics', '4-2', ''], [1957, 'Boston Celtics', 'St. Louis Hawks', '4-3', ''], [1956, 'Philadelphia Warriors', 'Fort Wayne Pistons', '4-1', ''], [1955, 'Syracuse Nationals', 'Fort Wayne Pistons', '4-3', ''],
  [1954, 'Minneapolis Lakers', 'Syracuse Nationals', '4-3', ''], [1953, 'Minneapolis Lakers', 'New York Knicks', '4-1', ''], [1952, 'Minneapolis Lakers', 'New York Knicks', '4-3', ''], [1951, 'Rochester Royals', 'New York Knicks', '4-3', ''],
  [1950, 'Minneapolis Lakers', 'Syracuse Nationals', '4-2', ''], [1949, 'Minneapolis Lakers', 'Washington Capitols', '4-2', ''], [1948, 'Baltimore Bullets', 'Philadelphia Warriors', '4-2', ''], [1947, 'Philadelphia Warriors', 'Chicago Stags', '4-1', '']
];
// Franquicia actual para el conteo de títulos
const FRANCHISE = { 'Minneapolis Lakers': 'Los Angeles Lakers', 'Philadelphia Warriors': 'Golden State Warriors', 'San Francisco Warriors': 'Golden State Warriors', 'Syracuse Nationals': 'Philadelphia 76ers', 'Rochester Royals': 'Sacramento Kings', 'St. Louis Hawks': 'Atlanta Hawks', 'Seattle SuperSonics': 'Oklahoma City Thunder', 'Washington Bullets': 'Washington Wizards', 'Baltimore Bullets': 'Washington Wizards*' };
function viewChamps(body) {
  const cnt = {};
  CHAMPS.forEach(c => { const f = c[1] === 'Baltimore Bullets' && c[0] === 1948 ? 'Baltimore Bullets (1948, desaparecido)' : (FRANCHISE[c[1]] || c[1]).replace('*', ''); cnt[f] = (cnt[f] || 0) + 1; });
  const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
  body.innerHTML = '<h2>Títulos por franquicia</h2><div class="chips">' + top.map(([f, n], i) => '<div class="chip' + (i < 3 ? ' gold' : '') + '"><b>' + n + ' 🏆</b>' + esc(f) + '</div>').join('') + '</div>' +
    '<h2>Campeones de la NBA <small>1947–2026</small></h2><div class="tw"><table class="st champ"><thead><tr><th class="l">Año</th><th class="l fix">Campeón</th><th class="l">Subcampeón</th><th>Serie</th><th class="l">MVP de las Finales</th></tr></thead><tbody>' +
    CHAMPS.map(c => '<tr><td class="l">' + c[0] + '</td><td class="l fix"><b>' + esc(c[1]) + '</b></td><td class="l">' + esc(c[2]) + '</td><td>' + c[3] + '</td><td class="l">' + esc(c[4] || '—') + '</td></tr>').join('') +
    '</tbody></table></div><p class="note">El MVP de las Finales se entrega desde 1969. Antes de 1950 la liga se llamaba BAA.</p>';
}

/* ---------- 7. DRAFT ---------- */
async function viewDraft(body, year) {
  const ys = []; for (let y = currentSeason() - 1; y >= 2005; y--) ys.push(y);
  year = +year || ys[0];
  body.innerHTML = '<div class="ctrls"><select id="dy" aria-label="Año del draft">' + ys.map(y => '<option' + (y === year ? ' selected' : '') + '>' + y + '</option>').join('') + '</select></div><div id="dbody"><div class="loading"><div class="spin"></div>Cargando draft ' + year + '…</div></div>';
  document.getElementById('dy').onchange = e => { history.replaceState(null, '', '#/historia?tab=draft&y=' + e.target.value); viewDraft(body, e.target.value); };
  try {
    const [d, tm] = await Promise.all([getJSON(CORE + '/seasons/' + year + '/draft/rounds', 24 * 3600e3), teamsMap()]);
    const picks = (d.items || []).flatMap(r => (r.picks || []).map(p => Object.assign({ rd: r.number }, p)));
    if (!picks.length) { document.getElementById('dbody').innerHTML = '<div class="empty">No hay datos de este draft.</div>'; return; }
    const tid = p => ((p.team && p.team.$ref) || '').match(/teams\/(\d+)/);
    document.getElementById('dbody').innerHTML = '<div class="tw"><table class="st"><thead><tr><th>Pk</th><th class="l">Rd</th><th class="l">Equipo</th><th class="l fix">Jugador</th><th class="l">Pos</th><th class="l">Alt.</th><th class="l">Procedencia</th></tr></thead><tbody>' +
      picks.map((p, i) => { const t = tm[(tid(p) || [])[1]] || {}; return '<tr id="dp' + i + '"><td>' + p.overall + '</td><td class="l">' + p.rd + '</td><td class="l pl">' + (t.logo ? '<img src="' + esc(t.logo) + '" alt="" style="width:20px;height:20px;object-fit:contain;background:none">' : '') + esc(t.abbr || '') + (p.tradeNote ? ' <small style="color:var(--muted)">' + esc(p.tradeNote) + '</small>' : '') + '</td><td class="l fix">…</td><td class="l"></td><td class="l"></td><td class="l"></td></tr>'; }).join('') + '</tbody></table></div>';
    picks.forEach((p, i) => {
      if (!p.athlete || !p.athlete.$ref) return;
      getJSON(https(p.athlete.$ref), 24 * 3600e3).then(a => {
        const tr = document.getElementById('dp' + i); if (!tr) return;
        const real = ((a.athlete && a.athlete.$ref) || '').match(/athletes\/(\d+)/);
        const td = tr.children;
        td[3].innerHTML = real ? '<a href="#/jugador/' + real[1] + '">' + esc(a.displayName) + '</a>' : esc(a.displayName || '');
        td[4].textContent = (a.position && a.position.abbreviation) || '';
        td[5].textContent = a.displayHeight || '';
        td[6].textContent = a.leagueAffiliation || (a.college && a.college.name) || a.team && a.team.name || '';
      }).catch(() => {});
    });
  } catch (e) { document.getElementById('dbody').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
}

async function viewHistory(q) {
  const tab = q.tab || 'records';
  $app.innerHTML = '<h1>Historia</h1><div class="ctrls"><div class="seg" id="htabs">' + [['records', 'Récords de todos los tiempos'], ['campeones', 'Campeones'], ['draft', 'Draft']].map(x => '<button data-t="' + x[0] + '"' + (x[0] === tab ? ' class="on"' : '') + '>' + x[1] + '</button>').join('') + '</div></div><div id="hbody"></div>';
  const body = document.getElementById('hbody');
  const go = t => { if (t === 'records') viewRecords(body); else if (t === 'campeones') viewChamps(body); else viewDraft(body, q.y); };
  document.querySelectorAll('#htabs button').forEach(b => b.onclick = () => { document.querySelectorAll('#htabs button').forEach(x => x.classList.toggle('on', x === b)); history.replaceState(null, '', '#/historia?tab=' + b.dataset.t); go(b.dataset.t); });
  go(tab);
}

/* ---------- 5 y 6. PREMIOS Y SPLITS (pestañas del jugador) ---------- */
async function awardsHTML(id) {
  const first = await getJSON(CORE + '/athletes/' + id + '/awards?limit=200', 24 * 3600e3);
  let items = first.items || [];
  for (let pg = 2; pg <= (first.pageCount || 1) && pg <= 5; pg++) { const m = await getJSON(CORE + '/athletes/' + id + '/awards?limit=200&page=' + pg, 24 * 3600e3).catch(() => ({})); items = items.concat(m.items || []); }
  if (!items.length) return '<div class="empty">Este jugador no tiene premios registrados.</div>';
  const res = await Promise.all(items.map(it => getJSON(https(it.$ref), 7 * 24 * 3600e3).then(a => ({ name: a.name || a.description, y: +((it.$ref.match(/seasons\/(\d+)/) || [])[1]) })).catch(() => null)));
  const g = {};
  res.filter(Boolean).forEach(a => { (g[a.name] = g[a.name] || []).push(a.y); });
  const ES = { 'MVP': 'MVP', 'Finals MVP': 'MVP de las Finales', 'NBA Champion': 'Campeón NBA', 'All-Star': 'All-Star', 'Rookie of the Year': 'Novato del Año', 'Defensive Player of the Year': 'Defensor del Año', 'Sixth Man of the Year': 'Sexto Hombre', 'Most Improved Player': 'Jugador de Mayor Progreso', 'All-NBA 1st Team': 'All-NBA 1er equipo', 'All-NBA 2nd Team': 'All-NBA 2º equipo', 'All-NBA 3rd Team': 'All-NBA 3er equipo', 'All-Defensive 1st Team': 'All-Defensive 1er equipo', 'All-Defensive 2nd Team': 'All-Defensive 2º equipo', 'All-Rookie 1st Team': 'All-Rookie 1er equipo', 'All-Rookie 2nd Team': 'All-Rookie 2º equipo', 'All-Star MVP': 'MVP del All-Star', 'Scoring Champion': 'Campeón de anotación' };
  const prio = n => /^MVP$|Most Valuable Player$/i.test(n) ? 0 : /Finals MVP/i.test(n) ? 1 : /Champion/i.test(n) ? 2 : /All-NBA/i.test(n) ? 4 : /All-Star/i.test(n) ? 3 : /Year/i.test(n) ? 3.5 : 6;
  const list = Object.entries(g).sort((a, b) => prio(a[0]) - prio(b[0]) || b[1].length - a[1].length);
  return '<div class="chips">' + list.map(([n, ys]) => '<div class="chip' + (prio(n) <= 2 ? ' gold' : '') + '"><b>' + (ys.length > 1 ? ys.length + '× ' : '') + esc(ES[n] || n) + '</b>' + ys.sort().map(y => seasonLabel(y)).join(', ') + '</div>').join('') + '</div>';
}
const SPLIT_ES = { split: 'General', byMonth: 'Por mes', byResult: 'Resultado', byPosition: 'Posición', byDay: 'Día', byOpponent: 'Rival' };
const SPLITNAME_ES = { 'All Splits': 'Todos', 'Home': 'Casa', 'Road': 'Visita', 'Away': 'Visita', 'Wins': 'Victorias', 'Losses': 'Derrotas', 'Pre All-Star': 'Antes del All-Star', 'Post All-Star': 'Después del All-Star', 'Starter': 'Titular', 'Bench': 'Banca', 'October': 'Octubre', 'November': 'Noviembre', 'December': 'Diciembre', 'January': 'Enero', 'February': 'Febrero', 'March': 'Marzo', 'April': 'Abril', 'May': 'Mayo', 'June': 'Junio', 'Monday': 'Lunes', 'Tuesday': 'Martes', 'Wednesday': 'Miércoles', 'Thursday': 'Jueves', 'Friday': 'Viernes', 'Saturday': 'Sábado', 'Sunday': 'Domingo' };
async function splitsHTML(id, season, avg) {
  const d = await getJSON(WEB + '/athletes/' + id + '/splits' + (season ? '?season=' + season : ''));
  const cats = d.splitCategories || [];
  const seasons = avg ? avg.rows.map(r => r.season).filter(s => s.year).reverse() : [];
  const sel = seasons.length ? '<select id="spss" aria-label="Temporada">' + seasons.map(s => '<option value="' + s.year + '"' + (String(s.year) === String(season || seasons[0].year) ? ' selected' : '') + '>' + esc(s.displayName) + '</option>').join('') + '</select>' : '';
  if (!cats.length) return '<div class="ctrls">' + sel + '</div><div class="empty">Sin splits para esta temporada.</div>';
  const allRows = cats.flatMap(c => (c.splits || []).map(s => s.stats || []));
  const { cols, cell } = splitCols(d.labels || [], allRows);
  return '<div class="ctrls">' + sel + '<div class="seg" id="spc">' + cats.map((c, i) => '<button data-i="' + i + '"' + (i ? '' : ' class="on"') + '>' + esc(SPLIT_ES[c.name] || c.displayName) + '</button>').join('') + '</div></div>' +
    cats.map((c, i) => '<div class="spt" data-i="' + i + '"' + (i ? ' hidden' : '') + '><div class="tw"><table class="st"><thead><tr><th class="l fix">Split</th>' + cols.map(x => '<th>' + esc(x.h) + '</th>').join('') + '</tr></thead><tbody>' +
      (c.splits || []).map(s => '<tr><td class="l fix">' + esc(SPLITNAME_ES[s.displayName] || s.displayName) + '</td>' + cols.map(x => '<td>' + esc(cell(s.stats, x)) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div></div>').join('');
}

/* ---------- 9. LESIONES ---------- */
function injRow(it) {
  const a = it.athlete || {};
  const idm = JSON.stringify(a.links || []).match(/\/id\/(\d+)/);
  const st = it.status || '';
  const cls = /out/i.test(st) ? 'out' : /day/i.test(st) ? 'dtd' : 'oth';
  const stEs = { 'Out': 'Fuera', 'Day-To-Day': 'Día a día', 'Questionable': 'Duda', 'Doubtful': 'Improbable', 'Probable': 'Probable', 'Suspension': 'Suspendido' }[st] || st;
  const ret = it.details && it.details.returnDate;
  return '<div class="p">' + (idm ? '<a href="#/jugador/' + idm[1] + '"><b>' + esc(a.displayName) + '</b></a>' : '<b>' + esc(a.displayName) + '</b>') + ' <small>' + esc((a.position || {}).abbreviation || '') + '</small><span class="tag ' + cls + '">' + esc(stEs) + '</span>' +
    '<div style="color:var(--muted);margin-top:2px">' + esc(it.shortComment || (it.details && [it.details.type, it.details.detail].filter(Boolean).join(' – ')) || '') + '</div>' +
    (ret ? '<small>Regreso estimado: <b>' + esc(new Date(ret).toLocaleDateString('es-PR', { day: 'numeric', month: 'short' })) + '</b></small>' : '') + '</div>';
}
async function viewInjuries() {
  loading('Cargando lesiones…');
  try {
    const [d, tm] = await Promise.all([getJSON(SITE + '/injuries', 10 * 60e3), teamsMap().catch(() => ({}))]);
    const teams = (d.injuries || []).filter(t => (t.injuries || []).length).sort((a, b) => a.displayName.localeCompare(b.displayName));
    const byName = {}; Object.values(tm).forEach(t => byName[t.name] = t);
    const total = teams.reduce((s, t) => s + t.injuries.length, 0);
    $app.innerHTML = '<h1>Lesionados</h1><p class="sub">' + total + ' jugadores en ' + teams.length + ' equipos</p><div class="ctrls"><select id="injf"><option value="">Todos los equipos</option>' + teams.map(t => '<option>' + esc(t.displayName) + '</option>').join('') + '</select></div>' +
      '<div class="inj" id="injg">' + teams.map(t => { const x = byName[t.displayName] || {}; return '<div class="card" data-t="' + esc(t.displayName) + '"><h3>' + (x.logo ? '<img src="' + esc(x.logo) + '" alt="">' : '') + (x.id ? '<a href="#/equipo/' + x.id + '">' + esc(t.displayName) + '</a>' : esc(t.displayName)) + '</h3>' + t.injuries.map(injRow).join('') + '</div>'; }).join('') + '</div>';
    document.getElementById('injf').onchange = e => document.querySelectorAll('#injg .card').forEach(c => c.hidden = !!e.target.value && c.dataset.t !== e.target.value);
  } catch (e) { errorBox(e, viewInjuries); }
}

/* ---------- 10. ALERTAS ---------- */
function alertCfg() { return store.get('alerts', { start: false, final: false, big: false }); }
function syncAlerts() {
  const c = alertCfg();
  const cfg = { start: !!c.start, final: !!c.final, big: !!c.big, teams: favTeams().map(t => ({ id: t.id, abbr: t.abbr })), players: favs().map(p => ({ id: p.id, name: p.name, team: p.team })) };
  try { if (window.HoopsNative && window.HoopsNative.setAlerts) window.HoopsNative.setAlerts(JSON.stringify(cfg)); } catch (e) {}
}

/* ---------- 11. MODO OSCURO ---------- */
function applyTheme() {
  const t = store.get('theme', 'auto');
  const dark = t === 'dark' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}
applyTheme();
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); } catch (e) {}

function viewSettings() {
  const c = alertCfg(); const th = store.get('theme', 'auto');
  const sw = (k, on) => '<button class="sw' + (on ? ' on' : '') + '" data-k="' + k + '" role="switch" aria-checked="' + on + '"></button>';
  const ft = favTeams(), fp = favs();
  $app.innerHTML = '<h1>Ajustes</h1>' +
    '<h2>Apariencia</h2><div class="card"><div class="set"><div>Tema<small>Automático sigue el modo de tu teléfono o TV</small></div><div class="seg" id="thm">' + [['auto', 'Auto'], ['light', 'Claro'], ['dark', 'Oscuro']].map(x => '<button data-v="' + x[0] + '"' + (x[0] === th ? ' class="on"' : '') + '>' + x[1] + '</button>').join('') + '</div></div></div>' +
    '<h2>Alertas</h2><div class="card">' +
    '<div class="set"><div>Inicio de partidos<small>Aviso ~30 min antes del juego de tus equipos favoritos</small></div>' + sw('start', c.start) + '</div>' +
    '<div class="set"><div>Resultado final<small>Marcador final de tus equipos favoritos</small></div>' + sw('final', c.final) + '</div>' +
    '<div class="set"><div>Juegos grandes<small>Tus jugadores favoritos con 30+ puntos, triple-doble, 15+ rebotes, 12+ asistencias o 5+ tapones/robos</small></div>' + sw('big', c.big) + '</div>' +
    '<div class="set"><div>Probar notificación</div><button id="tnot">Enviar prueba</button></div></div>' +
    '<p class="note">Equipos favoritos (★ en la página del equipo): ' + (ft.length ? ft.map(t => '<a href="#/equipo/' + t.id + '">' + esc(t.name) + '</a>').join(', ') : '<i>ninguno todavía</i>') + '<br>Jugadores favoritos (★ en su página): ' + (fp.length ? fp.map(p => esc(p.name)).join(', ') : '<i>ninguno todavía</i>') + '<br>La app revisa los juegos cada 15 minutos aunque esté cerrada.</p>' +
    '<h2>Aplicación</h2><div class="card"><div class="set"><div>Versión<small>v' + esc((function () { try { return window.HoopsNative ? window.HoopsNative.version() : 'web'; } catch (e) { return '?'; } })()) + '</small></div><button class="pri" id="supd">Buscar actualización</button></div></div>';
  document.querySelectorAll('#thm button').forEach(b => b.onclick = () => { store.set('theme', b.dataset.v); applyTheme(); document.querySelectorAll('#thm button').forEach(x => x.classList.toggle('on', x === b)); });
  document.querySelectorAll('.sw').forEach(b => b.onclick = () => {
    const cfg = alertCfg(); cfg[b.dataset.k] = !cfg[b.dataset.k]; store.set('alerts', cfg);
    b.classList.toggle('on', cfg[b.dataset.k]); b.setAttribute('aria-checked', cfg[b.dataset.k]); syncAlerts();
  });
  document.getElementById('tnot').onclick = () => { if (window.HoopsNative && window.HoopsNative.testNotif) window.HoopsNative.testNotif(); else alert('Solo funciona en la app instalada'); };
  document.getElementById('supd').onclick = () => document.getElementById('upd').click();
}

/* ---------- 12. COMPARTIR COMO IMAGEN ---------- */
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
async function sharePlayerCard(p) {
  const W = 1080, H = 1350; const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
  const tc = p.color || '#14213D';
  const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0B1020'); g.addColorStop(0.6, '#1B1442'); g.addColorStop(1, '#2A0F2E'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.save(); c.translate(W * 0.75, 380); for (let i = 0; i < 16; i++) { c.rotate(Math.PI / 8); c.fillStyle = 'rgba(242,113,28,0.05)'; c.beginPath(); c.moveTo(0, 0); c.lineTo(1400, -90); c.lineTo(1400, 90); c.fill(); } c.restore();
  c.fillStyle = tc; c.fillRect(0, 0, W, 16);
  try {
    const img = new Image(); img.src = await getDataURL(p.img); await new Promise((r, j) => { img.onload = r; img.onerror = j; });
    const ih = 560, iw = img.width * ih / img.height; c.drawImage(img, W - iw + 40, 110, iw, ih);
  } catch (e) {}
  const fade = c.createLinearGradient(0, 520, 0, 700); fade.addColorStop(0, 'rgba(11,16,32,0)'); fade.addColorStop(1, 'rgba(20,16,50,1)'); c.fillStyle = fade; c.fillRect(0, 520, W, 180);
  // balón
  c.save(); c.translate(100, 110); const bg = c.createRadialGradient(-12, -12, 4, 0, 0, 44); bg.addColorStop(0, '#FFC27A'); bg.addColorStop(0.5, '#F2711C'); bg.addColorStop(1, '#A8380A'); c.fillStyle = bg; c.beginPath(); c.arc(0, 0, 42, 0, 7); c.fill(); c.strokeStyle = '#1A0A05'; c.lineWidth = 4; c.stroke(); c.beginPath(); c.moveTo(-42, 0); c.lineTo(42, 0); c.moveTo(0, -42); c.lineTo(0, 42); c.stroke(); c.restore();
  c.font = '800 44px system-ui,sans-serif'; c.fillStyle = '#fff'; c.fillText('NBA', 160, 126); c.fillStyle = '#F2711C'; c.fillText('HOOPS', 262, 126);
  const words = p.name.split(' '); const first = words.shift(); const last = words.join(' ');
  c.fillStyle = 'rgba(255,255,255,.85)'; c.font = '600 54px system-ui,sans-serif'; c.fillText(first, 70, 300);
  c.fillStyle = '#fff'; let fs = 120; c.font = '900 ' + fs + 'px system-ui,sans-serif'; while (c.measureText(last.toUpperCase()).width > 620 && fs > 60) { fs -= 6; c.font = '900 ' + fs + 'px system-ui,sans-serif'; } c.fillText(last.toUpperCase(), 66, 300 + fs);
  c.font = '600 38px system-ui,sans-serif'; c.fillStyle = '#F2711C'; c.fillText([p.team, p.pos, p.jersey ? '#' + p.jersey : ''].filter(Boolean).join('  ·  '), 70, 300 + fs + 70);
  const box = (y, title, items, hl) => {
    c.font = '700 34px system-ui,sans-serif'; c.fillStyle = 'rgba(255,255,255,.7)'; c.fillText(title, 70, y);
    const bw = (W - 140 - 24 * (items.length - 1)) / items.length;
    items.forEach((it, i) => { const x = 70 + i * (bw + 24); rr(c, x, y + 22, bw, 170, 24); c.fillStyle = hl ? '#F2711C' : 'rgba(255,255,255,.08)'; c.fill(); c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = '800 66px ui-monospace,monospace'; c.fillText(it[1] || '—', x + bw / 2, y + 122); c.font = '700 28px system-ui,sans-serif'; c.fillStyle = hl ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.6)'; c.fillText(it[0], x + bw / 2, y + 170); c.textAlign = 'left'; });
  };
  box(760, 'TEMPORADA ' + (p.seasonLabel || ''), p.season, true);
  box(1010, 'CARRERA', p.career, false);
  c.font = '600 28px system-ui,sans-serif'; c.fillStyle = 'rgba(255,255,255,.45)'; c.fillText('Estadísticas: ESPN · Hecho con NBA Hoops', 70, H - 50);
  const url = cv.toDataURL('image/png');
  if (window.HoopsNative && window.HoopsNative.shareImage) window.HoopsNative.shareImage(url, p.name + ' — estadísticas en NBA Hoops 🏀');
  else { const a = document.createElement('a'); a.href = url; a.download = 'nba-hoops-' + p.id + '.png'; a.click(); }
}


/* ================= FUNCIONES 5–11 ================= */
const DIV = { BOS: ['Este', 'Atlántico'], BKN: ['Este', 'Atlántico'], NY: ['Este', 'Atlántico'], PHI: ['Este', 'Atlántico'], TOR: ['Este', 'Atlántico'],
  CHI: ['Este', 'Central'], CLE: ['Este', 'Central'], DET: ['Este', 'Central'], IND: ['Este', 'Central'], MIL: ['Este', 'Central'],
  ATL: ['Este', 'Sureste'], CHA: ['Este', 'Sureste'], MIA: ['Este', 'Sureste'], ORL: ['Este', 'Sureste'], WSH: ['Este', 'Sureste'],
  DEN: ['Oeste', 'Noroeste'], MIN: ['Oeste', 'Noroeste'], OKC: ['Oeste', 'Noroeste'], POR: ['Oeste', 'Noroeste'], UTAH: ['Oeste', 'Noroeste'],
  GS: ['Oeste', 'Pacífico'], LAC: ['Oeste', 'Pacífico'], LAL: ['Oeste', 'Pacífico'], PHX: ['Oeste', 'Pacífico'], SAC: ['Oeste', 'Pacífico'],
  DAL: ['Oeste', 'Suroeste'], HOU: ['Oeste', 'Suroeste'], MEM: ['Oeste', 'Suroeste'], NO: ['Oeste', 'Suroeste'], SA: ['Oeste', 'Suroeste'] };

/* ---------- Datos de la liga: jugadores + equipos ---------- */
async function teamStatsAll() {
  const tm = await teamsMap();
  const [rows, stand] = await Promise.all([
    Promise.all(Object.values(tm).map(t => getJSON(SITE + '/teams/' + t.id + '/statistics', 3600e3).then(d => ({ t, d })).catch(() => null))),
    getJSON(STAND + '?season=' + currentSeason(), 3600e3).catch(() => ({}))
  ]);
  const rec = {};
  (stand.children || []).forEach(c => ((c.standings || {}).entries || []).forEach(e => {
    const g = n => { const s = (e.stats || []).find(x => x.name === n); return s ? num(s.value) : NaN; };
    rec[(e.team || {}).id] = { w: g('wins'), l: g('losses'), opp: g('avgPointsAgainst'), pf: g('avgPointsFor') };
  }));
  return rows.filter(Boolean).map(({ t, d }) => {
    const m = {};
    ((((d.results || {}).stats || {}).categories) || []).forEach(c => (c.stats || []).forEach(s => { m[s.name] = num(s.value); }));
    const r = rec[t.id] || {};
    const T = {
      id: t.id, abbr: t.abbr, name: t.name, logo: t.logo, w: r.w, l: r.l,
      gp: m.gamesPlayed || ((r.w || 0) + (r.l || 0)) || 1,
      PTS: m.avgPoints, FG: m.avgFieldGoalsMade, FGA: m.avgFieldGoalsAttempted, TP: m.avgThreePointFieldGoalsMade, TPA: m.avgThreePointFieldGoalsAttempted,
      FT: m.avgFreeThrowsMade, FTA: m.avgFreeThrowsAttempted, ORB: m.avgOffensiveRebounds, DRB: m.avgDefensiveRebounds, TRB: m.avgRebounds,
      AST: m.avgAssists, TOV: m.avgTurnovers, STL: m.avgSteals, BLK: m.avgBlocks, PF: m.avgFouls, OPP: r.opp
    };
    if (!isFinite(T.ORB) && isFinite(m.offensiveRebounds)) T.ORB = m.offensiveRebounds / T.gp;
    if (!isFinite(T.DRB) && isFinite(m.defensiveRebounds)) T.DRB = m.defensiveRebounds / T.gp;
    T.POSS = T.FGA + 0.44 * T.FTA - T.ORB + T.TOV;
    T.ORTG = 100 * T.PTS / T.POSS; T.DRTG = 100 * T.OPP / T.POSS; T.NET = T.ORTG - T.DRTG;
    T.EFG = 100 * (T.FG + 0.5 * T.TP) / T.FGA; T.TS = 100 * T.PTS / (2 * (T.FGA + 0.44 * T.FTA));
    T.FGP = 100 * T.FG / T.FGA; T.TPP = 100 * T.TP / T.TPA; T.FTP = 100 * T.FT / T.FTA;
    return T;
  }).filter(T => isFinite(T.PTS));
}

let leagueCache = null;
async function loadLeague() {
  if (leagueCache && Date.now() - leagueCache.t < 3600e3) return leagueCache.p;
  const p = (async () => {
    const [raw, teams] = await Promise.all([getJSON(byAthleteURL({ qualified: false, limit: 600, sort: 'offensive.avgPoints:desc' }), 3600e3), teamStatsAll()]);
    const data = parseByAthlete(raw);
    const byT = {}; teams.forEach(t => byT[t.id] = t);
    const n = teams.length || 1;
    const avg = k => teams.reduce((s, t) => s + (isFinite(t[k]) ? t[k] : 0), 0) / n;
    const L = { PTS: avg('PTS'), FG: avg('FG'), FGA: avg('FGA'), FT: avg('FT'), FTA: avg('FTA'), ORB: avg('ORB'), TRB: avg('TRB'), AST: avg('AST'), TOV: avg('TOV'), PF: avg('PF'), POSS: avg('POSS') };
    L.VOP = L.PTS / (L.FGA - L.ORB + L.TOV + 0.44 * L.FTA);
    L.DRBP = (L.TRB - L.ORB) / L.TRB;
    L.FACTOR = (2 / 3) - (0.5 * (L.AST / L.FG)) / (2 * (L.FG / L.FT));
    L.PPP = L.PTS / L.POSS;
    const g = (r, k) => { const v = val(r, k); return isFinite(v) ? v : 0; };
    const P = data.rows.map(r => {
      const T = byT[r.teamId];
      const o = {
        id: r.id, name: r.name, team: r.team, teamId: r.teamId, pos: r.pos, img: r.img,
        G: g(r, 'gamesPlayed'), MP: g(r, 'avgMinutes'), PTS: g(r, 'avgPoints'), FG: g(r, 'avgFieldGoalsMade'), FGA: g(r, 'avgFieldGoalsAttempted'),
        TP: g(r, 'avgThreePointFieldGoalsMade'), TPA: g(r, 'avgThreePointFieldGoalsAttempted'), FT: g(r, 'avgFreeThrowsMade'), FTA: g(r, 'avgFreeThrowsAttempted'),
        TRB: g(r, 'avgRebounds'), AST: g(r, 'avgAssists'), STL: g(r, 'avgSteals'), BLK: g(r, 'avgBlocks'), TOV: g(r, 'avgTurnovers'), PF: g(r, 'avgFouls'),
        DD2: g(r, 'doubleDouble'), TD3: g(r, 'tripleDouble')
      };
      const orb = val(r, 'avgOffensiveRebounds');
      o.ORB = isFinite(orb) ? orb : o.TRB * 0.25; o.DRB = o.TRB - o.ORB;
      o.FGP = o.FGA ? 100 * o.FG / o.FGA : NaN; o.TPP = o.TPA ? 100 * o.TP / o.TPA : NaN; o.FTP = o.FTA ? 100 * o.FT / o.FTA : NaN;
      o.TS = (o.FGA + o.FTA) ? 100 * o.PTS / (2 * (o.FGA + 0.44 * o.FTA)) : NaN;
      o.EFG = o.FGA ? 100 * (o.FG + 0.5 * o.TP) / o.FGA : NaN;
      o.T = T;
      return o;
    });
    // PER
    P.forEach(o => {
      const T = o.T; if (!T || !o.MP) { o.aPER = NaN; return; }
      const ta = T.AST / T.FG;
      const u = (1 / o.MP) * (o.TP + (2 / 3) * o.AST + (2 - L.FACTOR * ta) * o.FG + o.FT * 0.5 * (1 + (1 - ta) + (2 / 3) * ta)
        - L.VOP * o.TOV - L.VOP * L.DRBP * (o.FGA - o.FG) - L.VOP * 0.44 * (0.44 + 0.56 * L.DRBP) * (o.FTA - o.FT)
        + L.VOP * (1 - L.DRBP) * (o.TRB - o.ORB) + L.VOP * L.DRBP * o.ORB + L.VOP * o.STL + L.VOP * L.DRBP * o.BLK
        - o.PF * ((L.FT / L.PF) - 0.44 * (L.FTA / L.PF) * L.VOP));
      o.aPER = u * (L.POSS / T.POSS);
    });
    let wsum = 0, msum = 0; P.forEach(o => { if (isFinite(o.aPER)) { wsum += o.aPER * o.MP * o.G; msum += o.MP * o.G; } });
    const lgA = wsum / msum;
    // Win Shares (estimadas), con créditos normalizados por equipo
    const tsum = {};
    P.forEach(o => { if (!o.T) return; const s = tsum[o.teamId] = tsum[o.teamId] || { pp: 0, ps: 0, mp: 0 }; const gfac = o.G / o.T.gp; s.pp += (o.PTS + 0.5 * o.AST) * gfac; s.ps += (o.FGA + 0.44 * o.FTA + o.TOV) * gfac; });
    P.forEach(o => {
      o.PER = isFinite(o.aPER) ? o.aPER * 15 / lgA : NaN;
      const T = o.T;
      if (!T || !o.MP) { o.USG = o.ASTP = o.TRBP = o.OWS = o.DWS = o.WS = o.WS48 = NaN; return; }
      o.USG = 100 * (o.FGA + 0.44 * o.FTA + o.TOV) * 48 / (o.MP * (T.FGA + 0.44 * T.FTA + T.TOV));
      o.ASTP = 100 * o.AST / ((o.MP / 48) * T.FG - o.FG);
      o.TRBP = 100 * o.TRB * 48 / (o.MP * (T.TRB + L.TRB));
      o.STLP = 100 * o.STL * 48 / (o.MP * T.POSS);
      o.BLKP = 100 * o.BLK * 48 / (o.MP * (L.FGA - L.FGA * 0.38));
      const s = tsum[o.teamId];
      const mpw = 0.32 * L.PTS * (T.POSS / L.POSS);
      const pprod = (o.PTS + 0.5 * o.AST) * T.PTS / (s.pp || 1);
      const poss = (o.FGA + 0.44 * o.FTA + o.TOV) * T.POSS / (s.ps || 1);
      o.OWS = (pprod - 0.92 * L.PPP * poss) * o.G / mpw;
      const share = o.MP / 240;
      const teamDef = T.POSS * 1.08 * L.PPP - T.OPP;
      const stk = (o.STL + 0.6 * o.BLK + 0.2 * o.DRB) - share * (T.STL + 0.6 * T.BLK + 0.2 * T.DRB);
      o.DWS = isFinite(teamDef) ? (share * teamDef + stk * L.PPP * 0.6) * o.G / mpw : NaN;
      o.WS = o.OWS + o.DWS;
      o.WS48 = o.WS * 48 / (o.MP * o.G);
    });
    return { players: P, teams, L };
  })();
  p.catch(() => { leagueCache = null; });
  leagueCache = { t: Date.now(), p };
  return p;
}

const ADV_COLS = [
  { h: 'G', k: 'G', d: 0 }, { h: 'MP', k: 'MP' }, { h: 'PER', k: 'PER' }, { h: 'TS%', k: 'TS' }, { h: 'eFG%', k: 'EFG' }, { h: 'USG%', k: 'USG' },
  { h: 'AST%', k: 'ASTP' }, { h: 'TRB%', k: 'TRBP' }, { h: 'STL%', k: 'STLP' }, { h: 'OWS', k: 'OWS' }, { h: 'DWS', k: 'DWS' }, { h: 'WS', k: 'WS' }, { h: 'WS/48', k: 'WS48', d: 3 }
];
function playerTable(rows, cols, sortK, onSort, rankLimit) {
  const best = {}; cols.forEach(c => { const v = rows.map(r => r[c.k]).filter(isFinite); best[c.k] = v.length ? Math.max(...v) : null; });
  return '<div class="tw"><table class="st"><thead><tr><th class="l">Rk</th><th class="l fix">Jugador</th><th class="l">Tm</th><th class="l">Pos</th>' +
    cols.map(c => '<th class="sortable' + (c.k === sortK ? ' sorted' : '') + '" data-k="' + c.k + '" tabindex="0">' + c.h + '</th>').join('') + '</tr></thead><tbody>' +
    rows.slice(0, rankLimit || 1e9).map((r, i) => '<tr><td class="l rk">' + (i + 1) + '</td><td class="l fix"><a href="#/jugador/' + r.id + '">' + esc(r.name) + '</a></td><td class="l">' + esc(r.team) + '</td><td class="l">' + esc(r.pos) + '</td>' +
      cols.map(c => { const v = r[c.k]; return '<td' + (isFinite(v) && v === best[c.k] && !['G', 'MP', 'TOV'].includes(c.h) ? ' class="best"' : '') + '>' + (isFinite(v) ? v.toFixed(c.d == null ? 1 : c.d) : '—') + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table></div>';
}
function bindSort(root, cb) { root.querySelectorAll('th.sortable').forEach(th => { const go = () => cb(th.dataset.k); th.onclick = go; th.onkeydown = e => { if (e.key === 'Enter') go(); }; }); }

/* ---------- 5. AVANZADAS ---------- */
async function viewAdvanced(q) {
  $app.innerHTML = '<h1>Estadísticas avanzadas <small style="font-weight:400;color:var(--muted)">' + seasonLabel(currentSeason()) + '</small></h1>' +
    '<div class="ctrls"><label>Mín. minutos/partido <select id="amp"><option>0</option><option>10</option><option selected>20</option><option>28</option></select></label><label>Mín. partidos <select id="ag"><option>1</option><option selected>10</option><option>20</option><option>40</option></select></label></div>' +
    '<p class="note" style="margin-top:-6px">¿Buscas los números oficiales? Mira <a href="#/oficial">Stats oficiales NBA.com</a> (NetRtg, PIE, clutch, quintetos).</p><div id="advb"><div class="loading"><div class="spin"></div>Calculando PER, Win Shares y uso de toda la liga…</div></div>' +
    '<p class="note"><b>PER</b>: eficiencia de Hollinger (promedio de la liga = 15). <b>USG%</b>: % de jugadas que usa en cancha. <b>AST%/TRB%/STL%</b>: % de asistencias, rebotes y robos mientras juega. <b>OWS/DWS/WS</b>: victorias aportadas en ofensiva, defensa y total; <b>WS/48</b>: por 48 min (promedio ≈ .100). Calculadas por NBA Hoops con datos de ESPN; WS, TRB% y STL% son estimados.</p>';
  let L;
  try { L = await loadLeague(); } catch (e) { const b = document.getElementById('advb'); if (b) b.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; return; }
  let sortK = q.sort || 'PER';
  const render = () => {
    const mp = +document.getElementById('amp').value, gg = +document.getElementById('ag').value;
    const rows = L.players.filter(p => p.MP >= mp && p.G >= gg).sort((a, b) => (isFinite(b[sortK]) ? b[sortK] : -1e9) - (isFinite(a[sortK]) ? a[sortK] : -1e9));
    const b = document.getElementById('advb'); if (!b) return;
    b.innerHTML = '<p class="sub">' + rows.length + ' jugadores</p>' + playerTable(rows, ADV_COLS, sortK, null, 250);
    bindSort(b, k => { sortK = k; render(); });
  };
  document.getElementById('amp').onchange = render; document.getElementById('ag').onchange = render;
  render();
}
async function playerAdvancedHTML(id) {
  const L = await loadLeague();
  const p = L.players.find(x => String(x.id) === String(id));
  if (!p) return '';
  const rank = k => { const arr = L.players.filter(x => x.MP >= 15 && x.G >= 10 && isFinite(x[k])).sort((a, b) => b[k] - a[k]); const i = arr.findIndex(x => x.id === p.id); return i >= 0 ? (i + 1) + 'º' : ''; };
  const chip = (lab, k, d) => '<div class="chip"><b>' + (isFinite(p[k]) ? p[k].toFixed(d == null ? 1 : d) : '—') + '</b>' + lab + (rank(k) ? ' <small style="color:var(--muted)">· ' + rank(k) + ' en la NBA</small>' : '') + '</div>';
  return '<h2>Temporada ' + seasonLabel(currentSeason()) + ' · nivel liga <small>calculado con toda la NBA</small></h2><div class="chips">' +
    chip('PER', 'PER') + chip('Win Shares', 'WS') + chip('WS/48', 'WS48', 3) + chip('Uso (USG%)', 'USG') + chip('TS%', 'TS') + chip('AST%', 'ASTP') + chip('TRB%', 'TRBP') + chip('OWS', 'OWS') + chip('DWS', 'DWS') + '</div>';
}

/* ---------- 6. ESTADÍSTICAS DE EQUIPOS ---------- */
const TEAM_COLS = [
  { h: 'W', k: 'w', d: 0 }, { h: 'L', k: 'l', d: 0, low: 1 }, { h: 'PTS', k: 'PTS' }, { h: 'OPP', k: 'OPP', low: 1 }, { h: 'Ritmo', k: 'POSS' }, { h: 'ORtg', k: 'ORTG' }, { h: 'DRtg', k: 'DRTG', low: 1 }, { h: 'NetRtg', k: 'NET' },
  { h: 'FG%', k: 'FGP' }, { h: '3P%', k: 'TPP' }, { h: 'FT%', k: 'FTP' }, { h: 'eFG%', k: 'EFG' }, { h: 'TS%', k: 'TS' }, { h: '3PA', k: 'TPA' },
  { h: 'TRB', k: 'TRB' }, { h: 'ORB', k: 'ORB' }, { h: 'AST', k: 'AST' }, { h: 'TOV', k: 'TOV', low: 1 }, { h: 'STL', k: 'STL' }, { h: 'BLK', k: 'BLK' }, { h: 'PF', k: 'PF', low: 1 }
];
async function viewLeagueTeams() {
  $app.innerHTML = '<h1>Estadísticas de equipos <small style="font-weight:400;color:var(--muted)">' + seasonLabel(currentSeason()) + '</small></h1><div id="ltb"><div class="loading"><div class="spin"></div>Cargando los 30 equipos…</div></div>' +
    '<p class="note">Por partido. <b>Ritmo</b>: posesiones por juego (estimado). <b>ORtg/DRtg</b>: puntos anotados/permitidos por 100 posesiones; <b>NetRtg</b>: la diferencia. Verde = mejor de la liga, rojo = peor.</p>';
  let teams; try { teams = await teamStatsAll(); } catch (e) { const b = document.getElementById('ltb'); if (b) b.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; return; }
  let sk = 'NET';
  const render = () => {
    const c = TEAM_COLS.find(x => x.k === sk) || {};
    const rows = teams.slice().sort((a, b) => c.low ? (a[sk] - b[sk]) : (b[sk] - a[sk]));
    const ext = {}; TEAM_COLS.forEach(x => { const v = teams.map(t => t[x.k]).filter(isFinite); ext[x.k] = [Math.max(...v), Math.min(...v)]; });
    const b = document.getElementById('ltb'); if (!b) return;
    b.innerHTML = '<div class="tw"><table class="st"><thead><tr><th class="l">Rk</th><th class="l fix">Equipo</th>' + TEAM_COLS.map(x => '<th class="sortable' + (x.k === sk ? ' sorted' : '') + '" data-k="' + x.k + '" tabindex="0">' + x.h + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map((t, i) => '<tr><td class="l rk">' + (i + 1) + '</td><td class="l fix pl">' + (t.logo ? '<img src="' + esc(t.logo) + '" alt="" style="width:20px;height:20px;object-fit:contain;background:none">' : '') + '<a href="#/equipo/' + t.id + '">' + esc(t.abbr) + '</a></td>' +
        TEAM_COLS.map(x => { const v = t[x.k]; const [mx, mn] = ext[x.k]; const good = x.low ? v === mn : v === mx, bad = x.low ? v === mx : v === mn; return '<td style="' + (good ? 'background:rgba(39,174,96,.18);font-weight:800' : bad ? 'background:rgba(229,56,59,.15)' : '') + '">' + (isFinite(v) ? v.toFixed(x.d == null ? 1 : x.d) : '—') + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table></div>';
    bindSort(b, k => { sk = k; render(); });
  };
  render();
}

/* ---------- 7. MAPA DE TIROS ---------- */
function extractShots(summary) {
  return ((summary || {}).plays || []).filter(p => p.shootingPlay && p.coordinate && p.coordinate.x > -100 && p.coordinate.y > -100 && !/free throw/i.test(p.text || (p.type || {}).text || ''))
    .map(p => {
      const x = +p.coordinate.x, y = +p.coordinate.y;
      const dist = Math.hypot(x - 25, y);
      const three = p.scoreValue === 3 || /three point/i.test(p.text || '') || (Math.abs(x - 25) >= 22 && y <= 9) || dist >= 23.75;
      return { x, y, made: !!p.scoringPlay, three, dist, team: (p.team || {}).id, pid: ((p.participants || [])[0] || {}).athlete ? p.participants[0].athlete.id : null, text: p.text || '' };
    });
}
function courtSVG(shots) {
  // cancha media: 50 pies de ancho, aro en (25,0), línea de fondo en y=-5.25
  const S = 10, W = 50 * S, H = 40 * S, oy = 5.25 * S;
  const X = x => x * S, Y = y => oy + y * S;
  const line = 'stroke="var(--muted)" stroke-width="2" fill="none" opacity=".6"';
  const ang = Math.asin(22 / 23.75);
  const arcY = 23.75 * Math.cos(ang);
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="court"><rect x="0" y="0" width="' + W + '" height="' + H + '" fill="var(--card)"/>' +
    '<rect x="' + X(17) + '" y="0" width="' + (16 * S) + '" height="' + Y(13.75) + '" ' + line + '/>' +
    '<circle cx="' + X(25) + '" cy="' + Y(13.75) + '" r="' + (6 * S) + '" ' + line + '/>' +
    '<line x1="' + X(3) + '" y1="0" x2="' + X(3) + '" y2="' + Y(arcY) + '" ' + line + '/><line x1="' + X(47) + '" y1="0" x2="' + X(47) + '" y2="' + Y(arcY) + '" ' + line + '/>' +
    '<path d="M' + X(3) + ',' + Y(arcY) + ' A' + (23.75 * S) + ',' + (23.75 * S) + ' 0 0 0 ' + X(47) + ',' + Y(arcY) + '" ' + line + '/>' +
    '<circle cx="' + X(25) + '" cy="' + Y(0) + '" r="' + (0.75 * S) + '" stroke="#F2711C" stroke-width="2.5" fill="none"/><line x1="' + X(22) + '" y1="' + Y(-1.25) + '" x2="' + X(28) + '" y2="' + Y(-1.25) + '" stroke="var(--muted)" stroke-width="3"/>' +
    '<path d="M' + X(21) + ',' + Y(0) + ' A' + (4 * S) + ',' + (4 * S) + ' 0 0 0 ' + X(29) + ',' + Y(0) + '" ' + line + '/>';
  shots.forEach(p => {
    const cx = X(Math.max(0, Math.min(50, p.x))), cy = Y(Math.max(-5, Math.min(34.5, p.y)));
    s += p.made ? '<circle cx="' + cx + '" cy="' + cy + '" r="6" fill="#27AE60" stroke="#fff" stroke-width="1.2"><title>' + esc(p.text) + '</title></circle>'
      : '<g stroke="#E5383B" stroke-width="2.6" stroke-linecap="round"><title>' + esc(p.text) + '</title><line x1="' + (cx - 5) + '" y1="' + (cy - 5) + '" x2="' + (cx + 5) + '" y2="' + (cy + 5) + '"/><line x1="' + (cx + 5) + '" y1="' + (cy - 5) + '" x2="' + (cx - 5) + '" y2="' + (cy + 5) + '"/></g>';
  });
  return s + '</svg>';
}
function zoneTable(shots) {
  const Z = [['Pintura (< 8 pies)', p => !p.three && p.dist < 8], ['Media distancia', p => !p.three && p.dist >= 8], ['Triple de esquina', p => p.three && p.y <= 9], ['Triple sobre el arco', p => p.three && p.y > 9], ['Total', () => true]];
  return '<div class="tw" style="margin-top:8px"><table class="st"><thead><tr><th class="l">Zona</th><th>Anot.</th><th>Int.</th><th>%</th></tr></thead><tbody>' +
    Z.map(([n, f]) => { const a = shots.filter(f), m = a.filter(p => p.made).length; return '<tr' + (n === 'Total' ? ' style="font-weight:700"' : '') + '><td class="l">' + n + '</td><td>' + m + '</td><td>' + a.length + '</td><td>' + (a.length ? (100 * m / a.length).toFixed(1) : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>';
}
function shotPanel(shots, legend) {
  const m = shots.filter(p => p.made).length;
  return '<div class="shotwrap"><div class="chart">' + courtSVG(shots) + '<div class="lg"><span style="color:#27AE60">Anotado (' + m + ')</span><span style="color:#E5383B">Fallado (' + (shots.length - m) + ')</span>' + (legend ? '<span style="color:var(--muted)">' + esc(legend) + '</span>' : '') + '</div></div>' + zoneTable(shots) + '</div>';
}
async function playerShotsHTML(id, n) {
  const gl = await getJSON(WEB + '/athletes/' + id + '/gamelog');
  const evs = gl.events || {};
  const ids = Object.keys(evs).sort((a, b) => new Date(evs[b].gameDate || 0) - new Date(evs[a].gameDate || 0)).slice(0, n);
  if (!ids.length) return '<div class="empty">No hay juegos recientes.</div>';
  const sums = await Promise.all(ids.map(e => getJSON(SITE + '/summary?event=' + e, 24 * 3600e3).catch(() => null)));
  const shots = sums.filter(Boolean).flatMap(extractShots).filter(p => String(p.pid) === String(id));
  if (!shots.length) return '<div class="empty">No hay datos de tiros para estos juegos.</div>';
  return shotPanel(shots, 'Últimos ' + ids.length + ' juegos');
}

/* ---------- 8. BUSCADOR AVANZADO ---------- */
const FIELDS = [['PTS', 'Puntos'], ['TRB', 'Rebotes'], ['AST', 'Asistencias'], ['STL', 'Robos'], ['BLK', 'Tapones'], ['TOV', 'Pérdidas'], ['MP', 'Minutos'], ['G', 'Partidos'],
  ['FGP', 'FG%'], ['TPP', '3P%'], ['FTP', 'FT%'], ['TPA', 'Triples intentados'], ['TP', 'Triples anotados'], ['FTA', 'Tiros libres intentados'], ['TS', 'TS%'], ['EFG', 'eFG%'],
  ['PER', 'PER'], ['USG', 'USG%'], ['WS', 'Win Shares'], ['WS48', 'WS/48'], ['DD2', 'Doble-dobles'], ['TD3', 'Triple-dobles']];
const PRESETS = [
  ['25+ PTS y 40% de tres', [['PTS', '>=', 25], ['TPP', '>=', 40], ['TPA', '>=', 3]]],
  ['Promedio de doble-doble', [['PTS', '>=', 10], ['TRB', '>=', 10]]],
  ['Tiradores élite', [['TPP', '>=', 40], ['TPA', '>=', 5]]],
  ['Club 50-40-90', [['FGP', '>=', 50], ['TPP', '>=', 40], ['FTP', '>=', 90], ['G', '>=', 10]]],
  ['Pasadores', [['AST', '>=', 8]]],
  ['Defensores (robos+tapones)', [['STL', '>=', 1.3], ['BLK', '>=', 1]]],
  ['Ultra eficientes', [['TS', '>=', 65], ['MP', '>=', 20]]],
  ['Banca anotadora (< 26 min, 14+ PTS)', [['MP', '<=', 26], ['PTS', '>=', 14]]]
];
async function viewFinder(q) {
  let filters = store.get('finder', PRESETS[0][1]).map(f => f.slice());
  $app.innerHTML = '<h1>Buscador avanzado</h1><p class="sub">Encuentra jugadores que cumplan todas tus condiciones (promedios de esta temporada)</p>' +
    '<div class="ctrls" id="pre">' + PRESETS.map((p, i) => '<button data-i="' + i + '">' + esc(p[0]) + '</button>').join('') + '</div>' +
    '<div class="card" id="flt"></div><div id="fres" style="margin-top:12px"><div class="loading"><div class="spin"></div>Cargando la liga…</div></div>';
  let L; let sortK = 'PTS';
  const drawFilters = () => {
    document.getElementById('flt').innerHTML = filters.map((f, i) => '<div class="ctrls frow" data-i="' + i + '"><select class="ff">' + FIELDS.map(x => '<option value="' + x[0] + '"' + (x[0] === f[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select>' +
      '<select class="fo"><option' + (f[1] === '>=' ? ' selected' : '') + '>&gt;=</option><option' + (f[1] === '<=' ? ' selected' : '') + '>&lt;=</option></select><input class="inp fv" type="number" step="0.1" value="' + f[2] + '" style="width:90px"><button class="fx" aria-label="Quitar">✕</button></div>').join('') +
      '<div class="ctrls" style="margin:6px 0 0"><button id="fadd">+ Agregar condición</button><button class="pri" id="fgo">Buscar</button></div>';
    document.querySelectorAll('.frow').forEach(r => {
      const i = +r.dataset.i;
      r.querySelector('.ff').onchange = e => { filters[i][0] = e.target.value; };
      r.querySelector('.fo').onchange = e => { filters[i][1] = e.target.value; };
      r.querySelector('.fv').oninput = e => { filters[i][2] = parseFloat(e.target.value); };
      r.querySelector('.fx').onclick = () => { filters.splice(i, 1); drawFilters(); run(); };
    });
    document.getElementById('fadd').onclick = () => { if (filters.length < 6) { filters.push(['PTS', '>=', 10]); drawFilters(); } };
    document.getElementById('fgo').onclick = run;
  };
  const run = () => {
    store.set('finder', filters);
    const box = document.getElementById('fres'); if (!box || !L) return;
    const rows = L.players.filter(p => p.G >= 1 && filters.every(([k, op, v]) => isFinite(p[k]) && (op === '<=' ? p[k] <= v : p[k] >= v)))
      .sort((a, b) => (isFinite(b[sortK]) ? b[sortK] : -1e9) - (isFinite(a[sortK]) ? a[sortK] : -1e9));
    const keys = [...new Set(['G', 'MP', 'PTS', 'TRB', 'AST'].concat(filters.map(f => f[0])).concat(['TS', 'PER']))];
    const cols = keys.map(k => ({ h: (FIELDS.find(f => f[0] === k) || [k, k])[1].replace('Puntos', 'PTS').replace('Rebotes', 'TRB').replace('Asistencias', 'AST').replace('Minutos', 'MP').replace('Partidos', 'G'), k, d: ['G', 'DD2', 'TD3'].includes(k) ? 0 : k === 'WS48' ? 3 : 1 }));
    box.innerHTML = '<h2>' + rows.length + ' jugador' + (rows.length === 1 ? '' : 'es') + ' encontrado' + (rows.length === 1 ? '' : 's') + '</h2>' + (rows.length ? playerTable(rows, cols, sortK) : '<div class="empty">Nadie cumple todas las condiciones. Prueba bajando algún valor.</div>');
    bindSort(box, k => { sortK = k; run(); });
  };
  document.querySelectorAll('#pre button').forEach(b => b.onclick = () => { filters = PRESETS[+b.dataset.i][1].map(f => f.slice()); drawFilters(); run(); });
  drawFilters();
  try { L = await loadLeague(); run(); } catch (e) { const b = document.getElementById('fres'); if (b) b.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
}

/* ---------- 9 y 10. JUEGOS: TRIVIA y ADIVINA EL JUGADOR ---------- */
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const shuffle = (a, r) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const todaySeed = () => +ymd(new Date());

function buildTrivia(r, L) {
  const Q = [];
  const teamsAll = [...new Set(CHAMPS.flatMap(c => [c[1], c[2]]))];
  const pickN = (arr, n, exclude) => shuffle(arr.filter(x => !exclude.includes(x)), r).slice(0, n);
  const modern = CHAMPS.filter(c => c[0] >= 1975);
  for (let i = 0; i < 3; i++) { const c = modern[Math.floor(r() * modern.length)]; Q.push({ q: '¿Quién ganó el campeonato de la NBA en ' + c[0] + '?', a: c[1], o: pickN(teamsAll, 3, [c[1]]) }); }
  const fm = CHAMPS.filter(c => c[4]); const fmNames = [...new Set(fm.map(c => c[4]))];
  for (let i = 0; i < 2; i++) { const c = fm[Math.floor(r() * fm.length)]; Q.push({ q: '¿Quién fue el MVP de las Finales de ' + c[0] + ' (' + c[1] + ')?', a: c[4], o: pickN(fmNames, 3, [c[4]]) }); }
  { const c = modern[Math.floor(r() * modern.length)]; Q.push({ q: 'En las Finales de ' + c[0] + ', ¿a quién le ganaron los ' + c[1] + '?', a: c[2], o: pickN(teamsAll, 3, [c[2], c[1]]) }); }
  for (let i = 0; i < 2; i++) {
    const k = shuffle(Object.keys(ALLTIME), r)[0], A = ALLTIME[k];
    const four = shuffle(A.ret, r).slice(0, 4); const top = four.slice().sort((x, y) => y[1] - x[1])[0];
    Q.push({ q: 'De estos cuatro, ¿quién tiene más ' + A.t.toLowerCase() + ' en su carrera?', a: top[0], o: four.filter(x => x !== top).map(x => x[0]), note: four.map(x => x[0] + ': ' + x[1].toLocaleString('en-US')).join(' · ') });
  }
  { const cnt = {}; CHAMPS.forEach(c => { const f = (FRANCHISE[c[1]] || c[1]).replace('*', ''); cnt[f] = (cnt[f] || 0) + 1; });
    const f = shuffle(Object.keys(cnt).filter(k => cnt[k] >= 2), r)[0]; const n = cnt[f];
    const opts = shuffle([n - 2, n - 1, n + 1, n + 2, n + 3].filter(x => x > 0 && x !== n), r).slice(0, 3);
    Q.push({ q: '¿Cuántos campeonatos tienen los ' + f + '?', a: String(n), o: opts.map(String) }); }
  if (L) {
    const qual = L.players.filter(p => p.G >= 10 && p.MP >= 20);
    [['PTS', 'puntos'], ['TRB', 'rebotes'], ['AST', 'asistencias'], ['BLK', 'tapones']].forEach(([k, t], i) => {
      if (i > 1 && r() < 0.5) return;
      const s = qual.slice().sort((a, b) => b[k] - a[k]);
      if (s.length > 6) Q.push({ q: '¿Quién promedia más ' + t + ' esta temporada?', a: s[0].name, o: shuffle(s.slice(1, 8), r).slice(0, 3).map(p => p.name), note: s[0].name + ': ' + s[0][k].toFixed(1) });
    });
  }
  return shuffle(Q, r).slice(0, 10).map(x => Object.assign(x, { opts: shuffle([x.a].concat(x.o), r) }));
}
function trivia(box, L, seed, daily) {
  const qs = buildTrivia(rng(seed), L);
  let i = 0, score = 0;
  const key = 'trivia_' + seed;
  const done = daily && store.get(key, null);
  if (done) { box.innerHTML = '<div class="card" style="text-align:center"><h3>🏆 Trivia de hoy completada</h3><div class="sc-big">' + done + '/10</div><p>Vuelve mañana para preguntas nuevas.</p><button class="pri" id="tagain">Jugar ronda libre</button></div>' + triviaStats(); document.getElementById('tagain').onclick = () => trivia(box, L, Date.now() & 0xffffff, false); return; }
  const show = () => {
    if (i >= qs.length) {
      const st = store.get('triviaStats', { games: 0, best: 0, total: 0 });
      st.games++; st.total += score; st.best = Math.max(st.best, score); store.set('triviaStats', st);
      if (daily) store.set(key, score);
      box.innerHTML = '<div class="card" style="text-align:center"><h3>' + (score >= 8 ? '🔥 ¡Nivel MVP!' : score >= 5 ? '👏 ¡Buen juego!' : '💪 ¡A practicar!') + '</h3><div class="sc-big">' + score + '/' + qs.length + '</div><button class="pri" id="tagain">Otra ronda</button></div>' + triviaStats();
      document.getElementById('tagain').onclick = () => trivia(box, L, Date.now() & 0xffffff, false); return;
    }
    const q = qs[i];
    box.innerHTML = '<div class="card"><div class="tq-h"><span>Pregunta ' + (i + 1) + ' de ' + qs.length + '</span><span>✅ ' + score + '</span></div><div class="bar"><i style="width:' + (100 * i / qs.length) + '%"></i></div><h3 class="tq">' + esc(q.q) + '</h3><div class="topts">' +
      q.opts.map(o => '<button class="topt" data-v="' + esc(o) + '">' + esc(o) + '</button>').join('') + '</div><div id="tfb"></div></div>';
    const bs = box.querySelectorAll('.topt'); if (bs[0]) bs[0].focus();
    bs.forEach(b => b.onclick = () => {
      const ok = b.dataset.v === q.a; if (ok) score++;
      bs.forEach(x => { x.disabled = true; if (x.dataset.v === q.a) x.classList.add('ok'); else if (x === b) x.classList.add('bad'); });
      document.getElementById('tfb').innerHTML = '<p class="note">' + (ok ? '¡Correcto! ' : 'Respuesta: <b>' + esc(q.a) + '</b>. ') + esc(q.note || '') + '</p><button class="pri" id="tnext">' + (i + 1 < qs.length ? 'Siguiente ›' : 'Ver resultado') + '</button>';
      const n = document.getElementById('tnext'); n.focus(); n.onclick = () => { i++; show(); };
    });
  };
  show();
}
function triviaStats() { const s = store.get('triviaStats', { games: 0, best: 0, total: 0 }); return s.games ? '<p class="note" style="text-align:center">Partidas: ' + s.games + ' · Mejor: ' + s.best + '/10 · Promedio: ' + (s.total / s.games).toFixed(1) + '</p>' : ''; }

const posGroup = p => { p = String(p || '').toUpperCase(); const g = new Set(); if (/G/.test(p)) g.add('G'); if (/F/.test(p)) g.add('F'); if (/C/.test(p)) g.add('C'); return g; };
function guessGame(box, L, seed, daily) {
  const pool = L.players.filter(p => p.G >= 8 && p.MP >= 22 && DIV[p.team]).sort((a, b) => b.PTS - a.PTS).slice(0, 160);
  if (pool.length < 10) { box.innerHTML = '<div class="empty">Todavía no hay suficientes datos de esta temporada.</div>'; return; }
  const r = rng(seed); const target = pool[Math.floor(r() * pool.length)];
  const key = 'guess_' + seed;
  let guesses = daily ? store.get(key, []) : [];
  const MAX = 8;
  const cmp = (g) => {
    const tg = DIV[target.team], gg = DIV[g.team];
    const num3 = (a, b, tol) => Math.abs(a - b) <= tol ? 'ok' : Math.abs(a - b) <= tol * 3 ? 'near' : 'no';
    const ar = (a, b) => a < b ? ' ↑' : a > b ? ' ↓' : '';
    const pg = posGroup(g.pos), pt = posGroup(target.pos); const posI = [...pg].filter(x => pt.has(x)).length;
    return [
      { v: g.team, c: g.team === target.team ? 'ok' : 'no' },
      { v: gg[0], c: gg[0] === tg[0] ? 'ok' : 'no' },
      { v: gg[1], c: gg[1] === tg[1] ? 'ok' : 'no' },
      { v: g.pos, c: g.pos === target.pos ? 'ok' : posI ? 'near' : 'no' },
      { v: g.PTS.toFixed(1) + ar(g.PTS, target.PTS), c: num3(g.PTS, target.PTS, 1) },
      { v: g.TRB.toFixed(1) + ar(g.TRB, target.TRB), c: num3(g.TRB, target.TRB, 0.7) },
      { v: g.AST.toFixed(1) + ar(g.AST, target.AST), c: num3(g.AST, target.AST, 0.7) }
    ];
  };
  const draw = () => {
    const won = guesses.includes(String(target.id)), lost = !won && guesses.length >= MAX;
    const rowsH = guesses.map(id => { const g = L.players.find(p => String(p.id) === id); return g ? '<tr><td class="l fix">' + esc(g.name) + '</td>' + cmp(g).map(c => '<td class="gc ' + c.c + '">' + esc(c.v) + '</td>').join('') + '</tr>' : ''; }).join('');
    box.innerHTML = '<div class="card"><div class="tq-h"><span>' + (daily ? 'Jugador del día' : 'Ronda libre') + '</span><span>Intento ' + Math.min(guesses.length + (won || lost ? 0 : 1), MAX) + ' de ' + MAX + '</span></div>' +
      (won || lost ? '<div class="reveal"><img src="' + esc(target.img) + '" alt="" onerror="this.remove()"><div><h3>' + (won ? '🎉 ¡Lo adivinaste!' : '😅 Era…') + '</h3><a href="#/jugador/' + target.id + '"><b style="font-size:20px">' + esc(target.name) + '</b></a><br>' + esc(target.team) + ' · ' + esc(target.pos) + ' · ' + target.PTS.toFixed(1) + ' PTS</div></div><button class="pri" id="gagain">Jugar otra</button>'
        : '<div class="search" style="max-width:none;margin:10px 0"><input class="inp" id="gin" placeholder="Escribe un jugador…" autocomplete="off" style="width:100%"><div class="suggest" id="gsug" hidden></div></div>') +
      '</div><div class="tw" style="margin-top:10px"><table class="st guess"><thead><tr><th class="l fix">Jugador</th><th>Equipo</th><th>Conf.</th><th>División</th><th>Pos</th><th>PTS</th><th>REB</th><th>AST</th></tr></thead><tbody>' + rowsH + '</tbody></table></div>' +
      '<p class="note">🟩 igual · 🟨 cerca (posición parecida o número cercano) · ⬜ no. Las flechas ↑↓ dicen si el número del jugador misterioso es mayor o menor. Solo jugadores con 22+ minutos esta temporada.</p>';
    const again = document.getElementById('gagain'); if (again) again.onclick = () => guessGame(box, L, Date.now() & 0xffffff, false);
    const inp = document.getElementById('gin'); if (!inp) return;
    const sug = document.getElementById('gsug');
    inp.oninput = () => {
      const s = inp.value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      if (s.length < 2) { sug.hidden = true; return; }
      const m = pool.filter(p => !guesses.includes(String(p.id)) && p.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(s)).slice(0, 7);
      sug.innerHTML = m.map(p => '<a href="javascript:void 0" data-id="' + p.id + '"><span>' + esc(p.name) + '<small>' + esc(p.team) + '</small></span></a>').join('') || '<a>Sin resultados</a>';
      sug.hidden = false;
      sug.querySelectorAll('a[data-id]').forEach(a => a.onclick = () => { guesses.push(a.dataset.id); if (daily) store.set(key, guesses); draw(); const ni = document.getElementById('gin'); if (ni) ni.focus(); });
    };
    inp.onkeydown = e => { if (e.key === 'ArrowDown') { const a = sug.querySelector('a[data-id]'); if (a) { e.preventDefault(); a.focus(); } } };
    inp.focus();
  };
  draw();
}
async function viewGames(q) {
  const tab = q.tab || 'trivia';
  $app.innerHTML = '<h1>Juegos NBA</h1><div class="ctrls"><div class="seg" id="gtabs"><button data-t="trivia"' + (tab === 'trivia' ? ' class="on"' : '') + '>🧠 Trivia diaria</button><button data-t="adivina"' + (tab === 'adivina' ? ' class="on"' : '') + '>🕵️ Adivina el jugador</button></div></div><div id="gbody"><div class="loading"><div class="spin"></div>Preparando…</div></div>';
  const body = document.getElementById('gbody');
  const go = async t => {
    body.innerHTML = '<div class="loading"><div class="spin"></div>Preparando…</div>';
    let L = null; try { L = await loadLeague(); } catch (e) { if (t === 'adivina') { body.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; return; } }
    if (!document.getElementById('gbody')) return;
    t === 'trivia' ? trivia(body, L, todaySeed(), true) : guessGame(body, L, todaySeed() * 7, true);
  };
  document.querySelectorAll('#gtabs button').forEach(b => b.onclick = () => { document.querySelectorAll('#gtabs button').forEach(x => x.classList.toggle('on', x === b)); history.replaceState(null, '', '#/juegos?tab=' + b.dataset.t); go(b.dataset.t); });
  go(tab);
}

/* ---------- 11. NOTICIAS ---------- */
const ago = s => { const d = (Date.now() - new Date(s)) / 60000; if (!isFinite(d)) return ''; if (d < 60) return 'hace ' + Math.max(1, Math.round(d)) + ' min'; if (d < 1440) return 'hace ' + Math.round(d / 60) + ' h'; return 'hace ' + Math.round(d / 1440) + ' d'; };
function newsCards(arts) {
  if (!arts.length) return '<div class="empty">No hay noticias ahora mismo.</div>';
  return '<div class="news">' + arts.map(a => {
    const img = a.images && a.images[0] && a.images[0].url; const href = a.links && a.links.web && a.links.web.href;
    const tms = (a.categories || []).filter(c => c.type === 'team' && c.team).map(c => c.team.description || c.team.abbreviation || '').filter(Boolean).slice(0, 2).join(' · ');
    return '<a class="nw" href="' + esc(href || '#') + '" target="_blank" rel="noopener">' + (img ? '<img loading="lazy" src="' + esc(img) + '" alt="">' : '') + '<div><small>' + esc(ago(a.published)) + (tms ? ' · ' + esc(tms) : '') + '</small><h3>' + esc(a.headline) + '</h3><p>' + esc(a.description || '') + '</p></div></a>';
  }).join('') + '</div><p class="note">Noticias de ESPN (en inglés). Se abren en el navegador.</p>';
}
async function viewNews(q) {
  const fav = favTeams();
  const teamId = q.team || '';
  $app.innerHTML = '<h1>Noticias</h1><div class="ctrls"><div class="seg" id="ntabs"><button data-t=""' + (!teamId ? ' class="on"' : '') + '>Toda la NBA</button>' + fav.map(t => '<button data-t="' + t.id + '"' + (String(teamId) === String(t.id) ? ' class="on"' : '') + '>★ ' + esc(t.abbr) + '</button>').join('') + '</div></div><div id="nbody"><div class="loading"><div class="spin"></div>Cargando noticias…</div></div>' +
    (fav.length ? '' : '<p class="note">Marca equipos con ★ para ver sus noticias aquí.</p>');
  document.querySelectorAll('#ntabs button').forEach(b => b.onclick = () => { location.hash = '#/noticias' + (b.dataset.t ? '?team=' + b.dataset.t : ''); });
  try {
    const d = await getJSON(SITE + '/news?limit=40' + (teamId ? '&team=' + teamId : ''), 5 * 60e3);
    const b = document.getElementById('nbody'); if (b) b.innerHTML = newsCards(d.articles || []);
  } catch (e) { const b = document.getElementById('nbody'); if (b) b.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
}


/* ================= NBA.COM (stats oficiales) ================= */
const NBA_STATS = 'https://stats.nba.com/stats/';
const NBA_HEADERS = { 'Referer': 'https://www.nba.com/', 'Origin': 'https://www.nba.com', 'x-nba-stats-origin': 'stats', 'x-nba-stats-token': 'true' };
const NBA_TEAM = { ATL: 1610612737, BOS: 1610612738, CLE: 1610612739, NO: 1610612740, CHI: 1610612741, DAL: 1610612742, DEN: 1610612743, GS: 1610612744, HOU: 1610612745, LAC: 1610612746,
  LAL: 1610612747, MIA: 1610612748, MIL: 1610612749, MIN: 1610612750, BKN: 1610612751, NY: 1610612752, ORL: 1610612753, IND: 1610612754, PHI: 1610612755, PHX: 1610612756,
  POR: 1610612757, SAC: 1610612758, SA: 1610612759, OKC: 1610612760, TOR: 1610612761, UTAH: 1610612762, MEM: 1610612763, WSH: 1610612764, DET: 1610612765, CHA: 1610612766 };
const NBA_ABBR_TO_ESPN = { GSW: 'GS', NOP: 'NO', NYK: 'NY', SAS: 'SA', UTA: 'UTAH', WAS: 'WSH' };
function getNBA(url, ttl) {
  ttl = ttl || 30 * 60e3;
  const key = 'nba:' + url;
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttl) return c.p;
  let p;
  if (window.HoopsNative && window.HoopsNative.fetchH) {
    p = new Promise((resolve, reject) => {
      const id = 'n' + (++reqId); pending[id] = { resolve, reject };
      window.HoopsNative.fetchH(id, url, JSON.stringify(NBA_HEADERS));
      setTimeout(() => { if (pending[id]) { delete pending[id]; reject(new Error('NBA.com no respondió a tiempo')); } }, 40000);
    });
  } else {
    p = fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  p.catch(() => cache.delete(key));
  cache.set(key, { t: Date.now(), p });
  return p;
}
function nbaParams(extra) {
  const base = { College: '', Conference: '', Country: '', DateFrom: '', DateTo: '', Division: '', DraftPick: '', DraftYear: '', GameScope: '', GameSegment: '', Height: '', LastNGames: 0, LeagueID: '00',
    Location: '', Month: 0, OpponentTeamID: 0, Outcome: '', PORound: 0, PaceAdjust: 'N', PerMode: 'PerGame', Period: 0, PlayerExperience: '', PlayerPosition: '', PlusMinus: 'N', Rank: 'N',
    Season: seasonLabel(currentSeason()), SeasonSegment: '', SeasonType: 'Regular Season', ShotClockRange: '', StarterBench: '', TeamID: 0, TwoWay: 0, VsConference: '', VsDivision: '', Weight: '' };
  const o = Object.assign(base, extra || {});
  return Object.keys(o).map(k => k + '=' + encodeURIComponent(o[k])).join('&');
}
function nbaRows(d) {
  const rs = (d.resultSets || [d.resultSet || {}])[0] || {};
  const H = rs.headers || [];
  return (rs.rowSet || []).map(r => { const o = {}; H.forEach((h, i) => o[h] = r[i]); return o; });
}
const pctKey = k => /_PCT$|^PIE$|_RATIO$/.test(k) && !/AST_RATIO/.test(k);
const normName = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '').replace(/(jr|sr|ii|iii|iv)$/, '');
let espnByName = null;
function espnIdFor(name) { return espnByName ? espnByName[normName(name)] : null; }
function primeEspnNames() {
  if (espnByName) return Promise.resolve();
  return loadLeague().then(L => { espnByName = {}; L.players.forEach(p => espnByName[normName(p.name)] = p.id); }).catch(() => {});
}
const nbaLink = name => { const id = espnIdFor(name); return id ? '<a href="#/jugador/' + id + '">' + esc(name) + '</a>' : '<a href="#/buscar?q=' + encodeURIComponent(name) + '">' + esc(name) + '</a>'; };
const nbaErr = (e, retry) => '<div class="err"><b>NBA.com no respondió.</b> A veces bloquea conexiones por un rato; prueba de nuevo en unos minutos o con otra red (Wi-Fi/datos).<br><small>' + esc(e && e.message || '') + '</small><br><br><button class="pri" id="nbar">Reintentar</button></div>';

function nbaTable(rows, cols, sortK, lowKeys, nameCol) {
  const fmt = (c, v) => { if (v == null || v === '' || !isFinite(+v)) return v == null ? '—' : esc(v); v = +v; if (pctKey(c.k) && Math.abs(v) <= 1.5) v *= 100; return v.toFixed(c.d == null ? 1 : c.d); };
  const raw = (c, v) => { v = +v; if (pctKey(c.k) && Math.abs(v) <= 1.5) v *= 100; return v; };
  const ext = {}; cols.forEach(c => { const v = rows.map(r => raw(c, r[c.k])).filter(isFinite); ext[c.k] = v.length ? [Math.max(...v), Math.min(...v)] : [null, null]; });
  return '<div class="tw"><table class="st"><thead><tr><th class="l">Rk</th><th class="l fix">' + (nameCol || 'Jugador') + '</th><th class="l">Tm</th>' +
    cols.map(c => '<th class="sortable' + (c.k === sortK ? ' sorted' : '') + '" data-k="' + c.k + '" tabindex="0">' + c.h + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r, i) => '<tr><td class="l rk">' + (i + 1) + '</td><td class="l fix">' + (r.GROUP_NAME ? '<div class="lu">' + r.GROUP_NAME.split(' - ').map(esc).join('<br>') + '</div>' : nbaLink(r.PLAYER_NAME)) + '</td><td class="l">' + esc(NBA_ABBR_TO_ESPN[r.TEAM_ABBREVIATION] || r.TEAM_ABBREVIATION || '') + '</td>' +
      cols.map(c => { const v = raw(c, r[c.k]); const [mx, mn] = ext[c.k]; const good = !c.noHl && isFinite(v) && (lowKeys.includes(c.k) ? v === mn : v === mx); return '<td' + (good ? ' class="best"' : '') + '>' + fmt(c, r[c.k]) + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table></div>';
}
function sortRows(rows, k, low) { return rows.slice().sort((a, b) => { const x = +a[k], y = +b[k]; return low ? (isFinite(x) ? x : 1e9) - (isFinite(y) ? y : 1e9) : (isFinite(y) ? y : -1e9) - (isFinite(x) ? x : -1e9); }); }

const OFF_COLS = [{ h: 'G', k: 'GP', d: 0, noHl: 1 }, { h: 'MP', k: 'MIN', noHl: 1 }, { h: 'ORtg', k: 'OFF_RATING' }, { h: 'DRtg', k: 'DEF_RATING' }, { h: 'NetRtg', k: 'NET_RATING' }, { h: 'PIE', k: 'PIE' },
  { h: 'USG%', k: 'USG_PCT' }, { h: 'TS%', k: 'TS_PCT' }, { h: 'eFG%', k: 'EFG_PCT' }, { h: 'AST%', k: 'AST_PCT' }, { h: 'AST/TO', k: 'AST_TO', d: 2 }, { h: 'OREB%', k: 'OREB_PCT' }, { h: 'DREB%', k: 'DREB_PCT' }, { h: 'REB%', k: 'REB_PCT' }, { h: 'TOV%', k: 'TM_TOV_PCT' }, { h: 'Ritmo', k: 'PACE', noHl: 1 }];
const CLUTCH_COLS = [{ h: 'G', k: 'GP', d: 0, noHl: 1 }, { h: 'W', k: 'W', d: 0 }, { h: 'L', k: 'L', d: 0, noHl: 1 }, { h: 'MP', k: 'MIN', noHl: 1 }, { h: 'PTS', k: 'PTS' }, { h: 'FG', k: 'FGM' }, { h: 'FGA', k: 'FGA', noHl: 1 }, { h: 'FG%', k: 'FG_PCT' },
  { h: '3P', k: 'FG3M' }, { h: '3P%', k: 'FG3_PCT' }, { h: 'FT', k: 'FTM' }, { h: 'FT%', k: 'FT_PCT' }, { h: 'TRB', k: 'REB' }, { h: 'AST', k: 'AST' }, { h: 'TOV', k: 'TOV' }, { h: 'STL', k: 'STL' }, { h: 'BLK', k: 'BLK' }, { h: '+/-', k: 'PLUS_MINUS' }];
const LINEUP_COLS = [{ h: 'G', k: 'GP', d: 0, noHl: 1 }, { h: 'MIN', k: 'MIN', d: 0 }, { h: 'ORtg', k: 'OFF_RATING' }, { h: 'DRtg', k: 'DEF_RATING' }, { h: 'NetRtg', k: 'NET_RATING' }, { h: 'Ritmo', k: 'PACE', noHl: 1 }, { h: 'TS%', k: 'TS_PCT' }, { h: 'eFG%', k: 'EFG_PCT' }, { h: 'AST%', k: 'AST_PCT' }, { h: 'REB%', k: 'REB_PCT' }, { h: 'TOV%', k: 'TM_TOV_PCT' }];
const LOW = ['DEF_RATING', 'TM_TOV_PCT', 'TOV'];

async function viewOfficial(q) {
  const tab = q.tab || 'adv';
  $app.innerHTML = '<h1>Stats oficiales NBA.com <small style="font-weight:400;color:var(--muted)">' + seasonLabel(currentSeason()) + '</small></h1>' +
    '<div class="ctrls"><div class="seg" id="otabs">' + [['adv', 'Avanzadas oficiales'], ['clutch', 'Clutch'], ['lineups', 'Mejores quintetos']].map(x => '<button data-t="' + x[0] + '"' + (x[0] === tab ? ' class="on"' : '') + '>' + x[1] + '</button>').join('') + '</div></div>' +
    '<div class="ctrls" id="ofl"></div><div id="obody"></div>';
  document.querySelectorAll('#otabs button').forEach(b => b.onclick = () => { location.hash = '#/oficial?tab=' + b.dataset.t; });
  const body = document.getElementById('obody'), fl = document.getElementById('ofl');
  body.innerHTML = '<div class="loading"><div class="spin"></div>Conectando con NBA.com…</div>';
  primeEspnNames();
  let url, cols, sortK, notes, filt;
  if (tab === 'adv') {
    url = NBA_STATS + 'leaguedashplayerstats?' + nbaParams({ MeasureType: 'Advanced' });
    cols = OFF_COLS; sortK = 'PIE';
    fl.innerHTML = '<label>Mín. minutos <select id="omp"><option>0</option><option>10</option><option selected>20</option><option>28</option></select></label><label>Mín. partidos <select id="og"><option>1</option><option selected>10</option><option>20</option></select></label>';
    filt = r => +r.MIN >= +document.getElementById('omp').value && +r.GP >= +document.getElementById('og').value;
    notes = '<b>ORtg/DRtg</b>: puntos que su equipo anota/permite por 100 posesiones con él en cancha; <b>NetRtg</b>: la diferencia. <b>PIE</b>: impacto del jugador (% de lo que pasa en el juego que le corresponde). Fuente: NBA.com (oficial).';
  } else if (tab === 'clutch') {
    url = NBA_STATS + 'leaguedashplayerclutch?' + nbaParams({ MeasureType: 'Base', AheadBehind: 'Ahead or Behind', ClutchTime: 'Last 5 Minutes', PointDiff: 5 });
    cols = CLUTCH_COLS; sortK = 'PTS';
    fl.innerHTML = '<label>Mín. partidos clutch <select id="og"><option>1</option><option selected>5</option><option>10</option></select></label>';
    filt = r => +r.GP >= +document.getElementById('og').value;
    notes = '<b>Clutch</b> = últimos 5 minutos del 4º cuarto o tiempo extra con el marcador a 5 puntos o menos. Promedios por partido solo en ese tramo. Fuente: NBA.com (oficial).';
  } else {
    url = NBA_STATS + 'leaguedashlineups?' + nbaParams({ MeasureType: 'Advanced', GroupQuantity: 5, PerMode: 'Totals' });
    cols = LINEUP_COLS; sortK = 'NET_RATING';
    fl.innerHTML = '<label>Mín. minutos juntos <select id="omp"><option>50</option><option selected>100</option><option>200</option><option>300</option></select></label>';
    filt = r => +r.MIN >= +document.getElementById('omp').value;
    notes = 'Quintetos de 5 jugadores que han jugado juntos. <b>NetRtg</b> = diferencia de puntos por 100 posesiones con esos 5 en cancha. Fuente: NBA.com (oficial).';
  }
  let rows;
  const load = async () => {
    body.innerHTML = '<div class="loading"><div class="spin"></div>Conectando con NBA.com…</div>';
    try { rows = nbaRows(await getNBA(url)); }
    catch (e) { if (!document.getElementById('obody')) return; body.innerHTML = nbaErr(e); document.getElementById('nbar').onclick = load; return; }
    await Promise.race([primeEspnNames(), new Promise(r => setTimeout(r, 2500))]);
    render();
  };
  const render = () => {
    if (!rows || !document.getElementById('obody')) return;
    const list = sortRows(rows.filter(filt), sortK, LOW.includes(sortK));
    body.innerHTML = '<p class="sub">' + list.length + (tab === 'lineups' ? ' quintetos' : ' jugadores') + '</p>' + (list.length ? nbaTable(list.slice(0, 250), cols, sortK, LOW, tab === 'lineups' ? 'Quinteto' : null) : '<div class="empty">Sin datos con estos filtros.</div>') + '<p class="note">' + notes + '</p>';
    bindSort(body, k => { sortK = k; render(); });
  };
  fl.querySelectorAll('select').forEach(s => s.onchange = render);
  load();
}

async function teamLineupsHTML(abbr) {
  const tid = NBA_TEAM[abbr];
  if (!tid) return '<div class="empty">Equipo no encontrado en NBA.com.</div>';
  const rows = nbaRows(await getNBA(NBA_STATS + 'leaguedashlineups?' + nbaParams({ MeasureType: 'Advanced', GroupQuantity: 5, PerMode: 'Totals', TeamID: tid })));
  if (!rows.length) return '<div class="empty">Todavía no hay datos de quintetos.</div>';
  const top = sortRows(rows, 'MIN').slice(0, 15);
  const best = sortRows(rows.filter(r => +r.MIN >= 40), 'NET_RATING').slice(0, 5);
  return '<h2>Más usados <small>los 15 con más minutos juntos</small></h2>' + nbaTable(top, LINEUP_COLS, 'MIN', LOW, 'Quinteto') +
    (best.length ? '<h2>Mejores por NetRtg <small>mín. 40 minutos juntos</small></h2>' + nbaTable(best, LINEUP_COLS, 'NET_RATING', LOW, 'Quinteto') : '') +
    '<p class="note">ORtg/DRtg/NetRtg = puntos anotados, permitidos y diferencia por 100 posesiones con esos 5 en cancha. Fuente: NBA.com (oficial).</p>';
}

async function playerOfficialHTML(name) {
  const [adv, cl] = await Promise.all([
    getNBA(NBA_STATS + 'leaguedashplayerstats?' + nbaParams({ MeasureType: 'Advanced' })).then(nbaRows),
    getNBA(NBA_STATS + 'leaguedashplayerclutch?' + nbaParams({ MeasureType: 'Base', AheadBehind: 'Ahead or Behind', ClutchTime: 'Last 5 Minutes', PointDiff: 5 })).then(nbaRows).catch(() => [])
  ]);
  const n = normName(name);
  const a = adv.find(r => normName(r.PLAYER_NAME) === n);
  if (!a) return '<div class="empty">NBA.com no tiene datos oficiales de este jugador esta temporada.</div>';
  const c = cl.find(r => normName(r.PLAYER_NAME) === n);
  const pc = v => isFinite(+v) ? (Math.abs(+v) <= 1.5 ? (+v * 100) : +v).toFixed(1) : '—';
  const f1 = v => isFinite(+v) ? (+v).toFixed(1) : '—';
  const qual = adv.filter(r => +r.GP >= 10 && +r.MIN >= 15);
  const rk = (k, low) => { const s = sortRows(qual, k, low); const i = s.findIndex(r => r === a); return i >= 0 ? ' <small style="color:var(--muted)">· ' + (i + 1) + 'º</small>' : ''; };
  const chip = (lab, v, k, low) => '<div class="chip"><b>' + v + '</b>' + lab + (k ? rk(k, low) : '') + '</div>';
  return '<div class="chips">' + chip('NetRtg', f1(a.NET_RATING), 'NET_RATING') + chip('ORtg', f1(a.OFF_RATING), 'OFF_RATING') + chip('DRtg', f1(a.DEF_RATING), 'DEF_RATING', true) +
    chip('PIE', pc(a.PIE), 'PIE') + chip('USG%', pc(a.USG_PCT), 'USG_PCT') + chip('TS%', pc(a.TS_PCT), 'TS_PCT') + chip('AST%', pc(a.AST_PCT), 'AST_PCT') + chip('REB%', pc(a.REB_PCT), 'REB_PCT') + '</div>' +
    (c ? '<h2>Clutch <small>últimos 5 min, juego a 5 pts o menos</small></h2><div class="chips">' + chip('partidos (' + c.W + '-' + c.L + ')', c.GP) + chip('PTS', f1(c.PTS)) + chip('FG%', pc(c.FG_PCT)) + chip('3P%', pc(c.FG3_PCT)) + chip('FT%', pc(c.FT_PCT)) + chip('+/-', f1(c.PLUS_MINUS)) + '</div>' : '') +
    '<p class="note">Fuente: NBA.com (oficial). El número º es su lugar entre jugadores con 10+ partidos y 15+ minutos.</p>';
}


/* ================= EN VIVO: listas M3U del usuario ================= */
const NBA_TEAMS_RE = 'Hawks|Celtics|Nets|Hornets|Bulls|Cavaliers|Cavs|Mavericks|Mavs|Nuggets|Pistons|Warriors|Rockets|Pacers|Clippers|Lakers|Grizzlies|Heat|Bucks|Timberwolves|Wolves|Pelicans|Knicks|Thunder|Magic|76ers|Sixers|Suns|Trail Blazers|Blazers|Kings|Spurs|Raptors|Jazz|Wizards';
const RE_NBA_STRICT = '\\bNBA\\b|League ?Pass|NBA ?TV';
const RE_SPORTS_CORE = 'sport|deport|\\bESPN|fox ?sports|\\bFS[12]\\b|bein|dazn|tudn|nbc ?sports|cbs ?sports|bally|fanduel ?sports|\\bMSG\\b|YES ?Network|altitude|root ?sports|spectrum ?sports|monumental|space ?city|marquee|\\bNESN\\b|\\bSNY\\b|sportsnet|\\bTSN\\d?\\b|gol ?tv|win ?sports|claro ?sports|movistar ?(deportes|laliga|liga|sport|golf|f1)|tnt ?sports|\\bTyC\\b|fanatiz|\\bNFL\\b|\\bMLB\\b|\\bNHL\\b|\\bWNBA\\b|\\bUFC\\b|\\bWWE\\b|boxing|boxeo|\\bgolf\\b|tennis|\\bF1\\b|formula ?1|nba|basket|b[aá]squet|baloncesto|futbol|f[uú]tbol|soccer|liga|premier league|champions|laliga|serie a|bundesliga';
const RE_SPORTS = RE_NBA_STRICT + '|' + RE_SPORTS_CORE + '|' + NBA_TEAMS_RE;
// grupos que son películas, series, VOD, novelas, infantiles, adultos…
const RE_EXCLUDE_GROUP = 'vod|movie|pel[ií]cul|\\bcine|cinema|film|series|\\bserie|novela|telenovela|kids|infantil|niños|ni[nñ]os|cartoon|anime|adult|xxx|\\+18|18\\+|documental|documentar|music|m[uú]sica|religi|24/7|radio';
const reStrict = new RegExp(RE_NBA_STRICT, 'i'), reCore = new RegExp(RE_SPORTS_CORE, 'i'), reTeam = new RegExp('\\b(' + NBA_TEAMS_RE + ')\\b', 'i'), reExG = new RegExp(RE_EXCLUDE_GROUP, 'i');
const reVodName = /\bS\d{1,2}\s?E\d{1,3}\b|\(\d{4}\)\s*$/i, reVodUrl = /\/(movie|movies|series|vod)\/|\.(mp4|mkv|avi|mov)(\?|$)/i;
function isVod(c) { return reExG.test(c.g || '') || reVodName.test(c.n || '') || reVodUrl.test(c.u || ''); }
// Nombre de equipo solo cuenta si el grupo es de deportes o el canal es un partido (vs / @)
function teamCtx(c) { return reTeam.test(c.n) && (reCore.test(c.g || '') || reStrict.test(c.g || '') || /\bvs\.?\b|\s@\s/i.test(c.n)); }
function isSportsCh(c) { if (isVod(c)) return false; const t = c.n + ' | ' + (c.g || ''); return reStrict.test(t) || reCore.test(t) || teamCtx(c); }
function isNBACh(c) { if (isVod(c)) return false; return reStrict.test(c.n + ' | ' + (c.g || '')) || teamCtx(c); }
function m3uLists() { return store.get('m3u', []); }
function liveFavs() { return store.get('liveFavs', []); }
function getM3U(url, ua) {
  if (window.HoopsNative && window.HoopsNative.fetchM3U) {
    return new Promise((resolve, reject) => {
      const id = 'm' + (++reqId); pending[id] = { resolve, reject };
      window.HoopsNative.fetchM3U(id, url, RE_SPORTS, ua || '', RE_EXCLUDE_GROUP);
      setTimeout(() => { if (pending[id]) { delete pending[id]; reject(new Error('La lista tardó demasiado')); } }, 120000);
    });
  }
  // Navegador: parsear aquí
  return fetch(url).then(r => r.text()).then(t => {
    const re = new RegExp(RE_SPORTS, 'i'); const items = []; let inf = null, total = 0;
    t.split(/\r?\n/).forEach(l => { l = l.trim(); if (l.startsWith('#EXTINF')) { inf = l; return; } if (!l || l[0] === '#' || !inf) return; total++;
      const c = inf.lastIndexOf(','); const n = c >= 0 ? inf.slice(c + 1).trim() : ''; const g = (inf.match(/group-title="([^"]*)"/i) || [])[1] || ''; const lg = (inf.match(/tvg-logo="([^"]*)"/i) || [])[1] || '';
      if (re.test(n + ' | ' + g)) items.push({ n, g, l: lg, u: l }); inf = null; });
    return { total, items: items.filter(isSportsCh) };
  });
}
function playChannel(ch) {
  const hist = store.get('liveHist', []).filter(x => x.u !== ch.u); hist.unshift(ch); store.set('liveHist', hist.slice(0, 12));
  if (window.HoopsNative && window.HoopsNative.play) window.HoopsNative.play(ch.u, ch.n, ch.ua || '');
  else window.open(ch.u, '_blank');
}
async function viewLive(q) {
  const lists = m3uLists();
  const tab = q.tab || (lists.length ? 'nba' : 'listas');
  const tabs = [['nba', '🏀 NBA'], ['dep', 'Deportes'], ['fav', '★ Favoritos'], ['rec', 'Recientes'], ['listas', '⚙ Mis listas']];
  $app.innerHTML = '<h1>📺 En vivo</h1><p class="sub">Canales de NBA y deportes de tus propias listas M3U/IPTV</p>' +
    '<div class="ctrls"><div class="seg" id="ltabs">' + tabs.map(x => '<button data-t="' + x[0] + '"' + (x[0] === tab ? ' class="on"' : '') + '>' + x[1] + '</button>').join('') + '</div></div><div id="lbody"></div>';
  document.querySelectorAll('#ltabs button').forEach(b => b.onclick = () => { location.hash = '#/envivo?tab=' + b.dataset.t; });
  const body = document.getElementById('lbody');
  if (tab === 'listas') return liveListsUI(body);
  if (!lists.length) { body.innerHTML = '<div class="empty">Todavía no tienes listas. Ve a <a href="#/envivo?tab=listas">⚙ Mis listas</a> y agrega el enlace de tu lista M3U.</div>'; return; }
  let chans = [];
  if (tab === 'fav') chans = liveFavs().filter(c => !isVod(c));
  else if (tab === 'rec') chans = store.get('liveHist', []).filter(c => !isVod(c));
  else {
    body.innerHTML = '<div class="loading"><div class="spin"></div>Cargando tus listas y buscando canales de ' + (tab === 'nba' ? 'NBA' : 'deportes') + '…</div>';
    const res = await Promise.all(lists.map(l => {
      const cached = store.get('m3uc_' + l.id, null);
      if (cached && cached.v === 2 && Date.now() - cached.t < 6 * 3600e3) return Promise.resolve({ l, items: cached.items });
      return getM3U(l.url, l.ua).then(r => { const items = r.items.filter(isSportsCh); store.set('m3uc_' + l.id, { t: Date.now(), items, total: r.total, v: 2 }); return { l, items }; }).catch(e => ({ l, err: e.message, items: (cached && cached.items) || [] }));
    }));
    if (!document.getElementById('lbody')) return;
    const errs = res.filter(r => r.err).map(r => '<div class="err" style="margin-bottom:8px">No se pudo cargar <b>' + esc(r.l.name) + '</b>: ' + esc(r.err) + '</div>').join('');
    res.forEach(r => r.items.forEach(c => chans.push(Object.assign({ ua: r.l.ua || '', list: r.l.name }, c))));
    chans = chans.filter(isSportsCh);
    if (tab === 'nba') chans = chans.filter(isNBACh);
    body.innerHTML = errs;
  }
  const qv = q.q || '';
  const wrap = document.createElement('div'); body.appendChild(wrap);
  const draw = (filter) => {
    const f = (filter || '').toLowerCase();
    const list = chans.filter(c => !f || (c.n + ' ' + c.g).toLowerCase().includes(f)).slice(0, 600);
    const favU = new Set(liveFavs().map(x => x.u));
    wrap.innerHTML = '<div class="ctrls"><input class="inp" id="lq" placeholder="Buscar canal (ej. Lakers, ESPN)…" value="' + esc(filter || '') + '" style="flex:1;min-width:200px"><span class="note">' + list.length + ' canales</span></div>' +
      (list.length ? '<div class="chs">' + list.map((c, i) => '<div class="ch"><button class="chp" data-i="' + i + '">' + (c.l ? '<img loading="lazy" src="' + esc(c.l) + '" alt="" onerror="this.remove()">' : '<span class="chi">📺</span>') + '<span class="chn">' + esc(c.n) + '<small>' + esc(c.g || c.list || '') + '</small></span></button><button class="chf' + (favU.has(c.u) ? ' on' : '') + '" data-i="' + i + '" aria-label="Favorito">★</button></div>').join('') + '</div>'
        : '<div class="empty">' + (tab === 'fav' ? 'Marca canales con ★ para tenerlos aquí.' : tab === 'rec' ? 'Aquí salen los últimos canales que viste.' : 'No hay canales que coincidan. Revisa la pestaña Deportes o busca por otro nombre.') + '</div>');
    wrap.querySelectorAll('.chp').forEach(b => b.onclick = () => playChannel(list[+b.dataset.i]));
    wrap.querySelectorAll('.chf').forEach(b => b.onclick = () => {
      const c = list[+b.dataset.i]; let fv = liveFavs();
      if (fv.some(x => x.u === c.u)) fv = fv.filter(x => x.u !== c.u); else fv.unshift({ n: c.n, g: c.g, l: c.l, u: c.u, ua: c.ua });
      store.set('liveFavs', fv); b.classList.toggle('on');
    });
    const inp = document.getElementById('lq'); let t;
    inp.oninput = () => { clearTimeout(t); t = setTimeout(() => { draw(inp.value); const n = document.getElementById('lq'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  };
  draw(qv);
}
function liveListsUI(body) {
  const lists = m3uLists();
  body.innerHTML = '<div class="card"><h3 style="margin-top:0">Agregar lista</h3>' +
    '<div class="ctrls"><input class="inp" id="mln" placeholder="Nombre (ej. Mi IPTV)" style="flex:1;min-width:160px"></div>' +
    '<div class="ctrls"><input class="inp" id="mlu" placeholder="Enlace M3U (http://…/get.php?…&type=m3u_plus)" style="flex:1;min-width:220px"></div>' +
    '<details><summary class="note">Opciones avanzadas</summary><div class="ctrls"><input class="inp" id="mla" placeholder="User-Agent (opcional)" style="flex:1"></div></details>' +
    '<button class="pri" id="mladd">Agregar lista</button></div>' +
    '<h2>Mis listas</h2>' + (lists.length ? '<div class="card">' + lists.map(l => { const c = store.get('m3uc_' + l.id, null); return '<div class="set"><div><b>' + esc(l.name) + '</b><small style="word-break:break-all">' + esc(l.url.replace(/(password|pass|pwd)=[^&]+/i, '$1=•••')) + '</small><small>' + (c ? c.items.length + ' canales de deportes/NBA' + (c.total ? ' de ' + c.total + ' en total' : '') + ' · actualizada ' + ago(c.t) : 'Sin cargar') + '</small></div><div class="ctrls" style="margin:0;flex-wrap:nowrap"><button data-r="' + l.id + '">↻</button><button data-d="' + l.id + '">🗑</button></div></div>'; }).join('') + '</div>' : '<div class="empty">No tienes listas todavía.</div>') +
    '<p class="note">La app guarda solo canales de NBA y deportes de cada lista: quita películas, series, VOD, novelas, infantiles y adultos (así carga rápido) y los actualiza cada 6 horas. Usa listas a las que tengas derecho de acceso. NBA Hoops no incluye ni vende canales.</p>';
  document.getElementById('mladd').onclick = () => {
    const name = document.getElementById('mln').value.trim() || 'Lista ' + (lists.length + 1);
    const url = document.getElementById('mlu').value.trim();
    if (!/^https?:\/\//i.test(url)) { alert('Pon un enlace que empiece con http:// o https://'); return; }
    const l = { id: Date.now().toString(36), name, url, ua: document.getElementById('mla').value.trim() };
    store.set('m3u', lists.concat(l)); location.hash = '#/envivo?tab=nba';
  };
  body.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { if (!confirm('¿Borrar esta lista?')) return; store.set('m3u', m3uLists().filter(x => x.id !== b.dataset.d)); try { localStorage.removeItem('hoops_m3uc_' + b.dataset.d); } catch (e) {} liveListsUI(body); });
  body.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { try { localStorage.removeItem('hoops_m3uc_' + b.dataset.r); } catch (e) {} location.hash = '#/envivo?tab=nba'; });
}

/* ================= APUESTAS ================= */
const amToDec = o => { o = +o; if (!isFinite(o) || o === 0) o = -110; return o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o); };
const decToAm = d => d >= 2 ? '+' + Math.round((d - 1) * 100) : '-' + Math.round(100 / (d - 1));
const amTxt = o => { o = +o; return !isFinite(o) ? '-110' : (o > 0 ? '+' : '') + Math.round(o); };
const lineTxt = v => (v > 0 ? '+' : '') + v;
function bank() { return store.get('bank', 1000); }
function setBank(v) { store.set('bank', Math.round(v * 100) / 100); }
function bets() { return store.get('bets', []); }
let slip = store.get('slip', []);
function saveSlip() { store.set('slip', slip); drawSlip(); }

async function oddsFor(eid) {
  const d = await getJSON(CORE + '/events/' + eid + '/competitions/' + eid + '/odds', 10 * 60e3);
  const o = (d.items || []).sort((a, b) => ((a.provider || {}).priority || 9) - ((b.provider || {}).priority || 9))[0];
  if (!o) return null;
  const A = o.awayTeamOdds || {}, H = o.homeTeamOdds || {};
  const hs = isFinite(+o.spread) ? +o.spread : (H.current && parseFloat(H.current.pointSpread)) || NaN;
  return {
    prov: (o.provider || {}).name || '', details: o.details || '',
    spH: hs, spA: isFinite(hs) ? -hs : NaN, spHo: H.spreadOdds || (H.current && H.current.spread && H.current.spread.american) || -110, spAo: A.spreadOdds || (A.current && A.current.spread && A.current.spread.american) || -110,
    tot: +o.overUnder, ov: o.overOdds || -110, un: o.underOdds || -110,
    mlH: H.moneyLine, mlA: A.moneyLine
  };
}
function selKey(s) { return s.eid + ':' + s.market + ':' + s.side; }
function toggleSel(s) {
  const k = selKey(s);
  if (slip.some(x => selKey(x) === k)) slip = slip.filter(x => selKey(x) !== k);
  else { slip = slip.filter(x => !(x.eid === s.eid && x.market === s.market)); slip.push(s); }
  saveSlip();
  document.querySelectorAll('.ob').forEach(b => b.classList.toggle('on', slip.some(x => selKey(x) === b.dataset.k)));
}
function legTxt(s) {
  if (s.market === 'ml') return s.team + ' (ganador)';
  if (s.market === 'sp') return s.team + ' ' + lineTxt(s.line);
  return (s.side === 'over' ? 'Más de ' : 'Menos de ') + s.line + ' pts';
}

function drawSlip() {
  let el = document.getElementById('slip');
  if (!stillOn('apuestas')) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'slip'; document.body.appendChild(el); }
  if (!slip.length) { el.innerHTML = ''; el.className = ''; return; }
  const games = new Set(slip.map(s => s.eid));
  const canParlay = slip.length >= 2 && games.size === slip.length;
  let mode = store.get('slipMode', 'parlay'); if (!canParlay) mode = 'directa';
  const stake = +store.get('slipStake', 50);
  const dec = slip.reduce((p, s) => p * amToDec(s.odds), 1);
  const pay = mode === 'parlay' ? stake * dec : slip.reduce((t, s) => t + stake * amToDec(s.odds), 0);
  const cost = mode === 'parlay' ? stake : stake * slip.length;
  el.className = 'slip' + (store.get('slipOpen', true) ? ' open' : '');
  el.innerHTML = '<button class="sh" id="slipT">🎟️ Boleto · ' + slip.length + ' selecci' + (slip.length === 1 ? 'ón' : 'ones') + (mode === 'parlay' ? ' · Parlay ' + decToAm(dec) : '') + '<span>' + (store.get('slipOpen', true) ? '▾' : '▴') + '</span></button>' +
    '<div class="sb">' + slip.map((s, i) => '<div class="sl"><div><b>' + esc(legTxt(s)) + '</b><small>' + esc(s.game) + ' · ' + esc({ ml: 'Moneyline', sp: 'Spread', tot: 'Total' }[s.market]) + '</small></div><span class="od">' + amTxt(s.odds) + '</span><button data-x="' + i + '" aria-label="Quitar">✕</button></div>').join('') +
    (slip.length >= 2 ? '<div class="seg" style="margin:8px 0"><button data-m="parlay"' + (mode === 'parlay' ? ' class="on"' : '') + (canParlay ? '' : ' disabled') + '>Parlay</button><button data-m="directa"' + (mode === 'directa' ? ' class="on"' : '') + '>Directas</button></div>' + (canParlay ? '' : '<p class="note">No se puede hacer parlay con 2 selecciones del mismo juego.</p>') : '') +
    '<div class="ctrls" style="margin:8px 0"><label>Monto ' + (mode === 'directa' && slip.length > 1 ? 'por apuesta' : '') + ' <input class="inp" id="stk" type="number" min="1" value="' + stake + '" style="width:90px"></label>' + [10, 50, 100].map(v => '<button data-s="' + v + '">' + v + '</button>').join('') + '</div>' +
    '<div class="sum"><span>Costo: <b>' + cost.toFixed(0) + ' 🪙</b></span><span>Cobro posible: <b>' + pay.toFixed(2) + ' 🪙</b></span></div>' +
    '<div class="ctrls" style="margin:8px 0 0"><button id="sclr">Limpiar</button><button id="scalc">Calcular con $</button><button class="pri" id="sbet" style="flex:1">Apostar ' + cost.toFixed(0) + ' 🪙</button></div><p class="note" style="margin:6px 0 0">Saldo: ' + bank().toFixed(0) + ' 🪙 · monedas virtuales, sin dinero real</p></div>';
  document.getElementById('slipT').onclick = () => { store.set('slipOpen', !store.get('slipOpen', true)); drawSlip(); };
  el.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { slip.splice(+b.dataset.x, 1); saveSlip(); document.querySelectorAll('.ob').forEach(x => x.classList.toggle('on', slip.some(s => selKey(s) === x.dataset.k))); });
  el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { store.set('slipMode', b.dataset.m); drawSlip(); });
  el.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { store.set('slipStake', +b.dataset.s); drawSlip(); });
  const stk = document.getElementById('stk'); stk.onchange = () => { store.set('slipStake', Math.max(1, +stk.value || 1)); drawSlip(); };
  document.getElementById('sclr').onclick = () => { slip = []; saveSlip(); document.querySelectorAll('.ob.on').forEach(x => x.classList.remove('on')); };
  document.getElementById('scalc').onclick = () => { store.set('calcLegs', slip.map(s => ({ o: amTxt(s.odds), t: legTxt(s) }))); location.hash = '#/apuestas?tab=calc'; };
  document.getElementById('sbet').onclick = () => {
    if (cost > bank()) { alert('No tienes suficientes monedas. Saldo: ' + bank().toFixed(0)); return; }
    const now = Date.now(); const all = bets();
    if (mode === 'parlay') all.unshift({ id: now.toString(36), t: now, type: 'parlay', stake, legs: slip.map(s => Object.assign({}, s)), status: 'pend' });
    else slip.forEach((s, i) => all.unshift({ id: (now + i).toString(36), t: now, type: 'directa', stake, legs: [Object.assign({}, s)], status: 'pend' }));
    store.set('bets', all); setBank(bank() - cost);
    slip = []; saveSlip(); document.querySelectorAll('.ob.on').forEach(x => x.classList.remove('on'));
    toast('✅ Apuesta hecha. Se cobra sola cuando terminen los juegos.');
  };
}
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10); setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3500);
}

// Cobro automático
async function settleBets(silent) {
  const all = bets(); const pend = all.filter(b => b.status === 'pend'); if (!pend.length) return 0;
  const eids = [...new Set(pend.flatMap(b => b.legs.map(l => l.eid)))];
  const res = {};
  await Promise.all(eids.map(e => getJSON(SITE + '/summary?event=' + e, 60e3).then(d => {
    const hc = ((d.header || {}).competitions || [])[0] || {};
    const st = (hc.status || {}).type || {};
    if (!st.completed) return;
    const cs = hc.competitors || []; const H = cs.find(c => c.homeAway === 'home') || {}, A = cs.find(c => c.homeAway === 'away') || {};
    res[e] = { h: num(H.score), a: num(A.score) };
  }).catch(() => {})));
  let won = 0, settledN = 0;
  all.forEach(b => {
    if (b.status !== 'pend') return;
    if (!b.legs.every(l => res[l.eid])) {
      if (b.type === 'parlay' && b.legs.some(l => res[l.eid] && grade(l, res[l.eid]) === 'L')) { b.status = 'L'; b.legs.forEach(l => { if (res[l.eid]) l.r = grade(l, res[l.eid]); }); settledN++; }
      return;
    }
    b.legs.forEach(l => l.r = grade(l, res[l.eid]));
    settledN++;
    if (b.legs.some(l => l.r === 'L')) { b.status = 'L'; b.pay = 0; return; }
    const live = b.legs.filter(l => l.r === 'W');
    if (!live.length) { b.status = 'P'; b.pay = b.stake; }
    else { b.status = 'W'; b.pay = b.stake * live.reduce((p, l) => p * amToDec(l.odds), 1); }
    setBank(bank() + b.pay); if (b.status === 'W') won += b.pay;
  });
  store.set('bets', all);
  if (!silent && settledN) toast(won > 0 ? '🎉 ¡Cobraste ' + won.toFixed(2) + ' 🪙!' : 'Se cobraron ' + settledN + ' apuesta(s).');
  return settledN;
}
function grade(l, r) {
  const me = l.side === 'home' ? r.h : r.a, op = l.side === 'home' ? r.a : r.h;
  if (l.market === 'ml') return me > op ? 'W' : 'L';
  if (l.market === 'sp') { const v = me + l.line - op; return v > 0 ? 'W' : v < 0 ? 'L' : 'P'; }
  const t = r.h + r.a; return t === l.line ? 'P' : (l.side === 'over' ? (t > l.line ? 'W' : 'L') : (t < l.line ? 'W' : 'L'));
}

async function viewBets(q) {
  const tab = q.tab || 'lineas';
  $app.innerHTML = '<h1>🎲 Apuestas</h1><div class="wallet"><div><small>Tu saldo (práctica)</small><b>' + bank().toFixed(0) + ' 🪙</b></div><button id="wre">Reiniciar a 1,000</button></div>' +
    '<div class="ctrls"><div class="seg" id="btabs">' + [['lineas', 'Líneas y apostar'], ['picks', '💡 Recomendaciones'], ['mis', 'Mis apuestas'], ['calc', 'Calculadora de parlay']].map(x => '<button data-t="' + x[0] + '"' + (x[0] === tab ? ' class="on"' : '') + '>' + x[1] + '</button>').join('') + '</div></div><div id="bbody"></div>' +
    '<p class="note">Las apuestas de práctica usan monedas virtuales: no se gana ni se pierde dinero real. Si apuestas de verdad, hazlo solo en casas con licencia y con responsabilidad. ¿Problemas con el juego? Llama al 1-800-GAMBLER.</p>';
  document.querySelectorAll('#btabs button').forEach(b => b.onclick = () => { location.hash = '#/apuestas?tab=' + b.dataset.t; });
  document.getElementById('wre').onclick = () => { if (confirm('¿Reiniciar tu saldo a 1,000 monedas? Tus apuestas pendientes se mantienen.')) { setBank(1000); store.set('resets', store.get('resets', 0) + 1); viewBets(q); } };
  const body = document.getElementById('bbody');
  settleBets(false).then(n => { if (n && stillOn('apuestas')) { const w = document.querySelector('.wallet b'); if (w) w.textContent = bank().toFixed(0) + ' 🪙'; if (tab === 'mis' && document.getElementById('bbody')) myBets(document.getElementById('bbody')); } });
  if (tab === 'mis') return myBets(body);
  if (tab === 'calc') return parlayCalc(body);
  if (tab === 'picks') return betPicks(body);
  // Líneas
  const d = q.d && q.d.length === 8 ? new Date(+q.d.slice(0, 4), +q.d.slice(4, 6) - 1, +q.d.slice(6, 8)) : new Date();
  const key = ymd(d); const prev = new Date(d); prev.setDate(d.getDate() - 1); const next = new Date(d); next.setDate(d.getDate() + 1);
  body.innerHTML = '<div class="ctrls"><a class="btn" href="#/apuestas?d=' + ymd(prev) + '">‹</a><b style="text-transform:capitalize">' + esc(d.toLocaleDateString('es-PR', { weekday: 'long', day: 'numeric', month: 'short' })) + '</b><a class="btn" href="#/apuestas?d=' + ymd(next) + '">›</a><a class="btn" href="#/apuestas">Hoy</a></div><div id="lines"><div class="loading"><div class="spin"></div>Cargando líneas…</div></div>';
  drawSlip();
  try {
    const sb = await getJSON(SITE + '/scoreboard?dates=' + key, 60e3);
    const evs = sb.events || [];
    const box = document.getElementById('lines'); if (!box) return;
    if (!evs.length) { box.innerHTML = '<div class="empty">No hay juegos este día.</div>'; return; }
    box.innerHTML = '<div class="grid games">' + evs.map(ev => '<div class="game bet" id="bg' + ev.id + '"><div class="loading" style="padding:10px"><div class="spin"></div></div></div>').join('') + '</div>';
    evs.forEach(async ev => {
      const el = document.getElementById('bg' + ev.id); if (!el) return;
      const st = (ev.status || {}).type || {}; const comp = (ev.competitions || [])[0] || {};
      const H = (comp.competitors || []).find(c => c.homeAway === 'home') || {}, A = (comp.competitors || []).find(c => c.homeAway === 'away') || {};
      const ta = A.team || {}, th = H.team || {};
      const open = st.state === 'pre';
      let o = null; try { o = await oddsFor(ev.id); } catch (e) {}
      const game = (ta.abbreviation || '') + ' @ ' + (th.abbreviation || '');
      const mk = (market, side, team, line, odds, label) => {
        const s = { eid: ev.id, date: key, market, side, team, line, odds: +odds || -110, game };
        const k = selKey(s); const has = isFinite(market === 'ml' ? +odds : line);
        return '<button class="ob' + (slip.some(x => selKey(x) === k) ? ' on' : '') + '" data-k="' + k + '" data-s=\'' + esc(JSON.stringify(s)) + '\'' + (open && has ? '' : ' disabled') + '><span>' + label + '</span><b>' + (has ? amTxt(odds) : '—') + '</b></button>';
      };
      const head = '<div class="gs"><span>' + (st.state === 'pre' ? esc(fmtTime(ev.date)) : st.state === 'in' ? '<span class="live">EN VIVO · cerrado</span>' : 'Final: ' + esc(A.score) + '-' + esc(H.score)) + '</span><span>' + esc(o ? o.prov : '') + '</span></div>';
      const row = (c, t, side) => '<div class="br"><span class="bt"><img src="' + esc(t.logo || '') + '" alt="">' + esc(t.abbreviation || '') + '</span>' +
        (o ? mk('sp', side, t.abbreviation, side === 'home' ? o.spH : o.spA, side === 'home' ? o.spHo : o.spAo, isFinite(o.spH) ? lineTxt(side === 'home' ? o.spH : o.spA) : '') +
          mk('tot', side === 'away' ? 'over' : 'under', '', o.tot, side === 'away' ? o.ov : o.un, isFinite(o.tot) ? (side === 'away' ? 'O ' : 'U ') + o.tot : '') +
          mk('ml', side, t.abbreviation, null, side === 'home' ? o.mlH : o.mlA, 'ML') : '') + '</div>';
      el.innerHTML = head + '<div class="bh"><span></span><span>Spread</span><span>Total</span><span>Ganador</span></div>' + row(A, ta, 'away') + row(H, th, 'home') + (o ? '' : '<p class="note">Sin líneas publicadas todavía.</p>');
      el.querySelectorAll('.ob').forEach(b => b.onclick = () => toggleSel(JSON.parse(b.dataset.s)));
    });
  } catch (e) { const b = document.getElementById('lines'); if (b) b.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
}
function myBets(body) {
  const all = bets();
  const done = all.filter(b => b.status !== 'pend'), pend = all.filter(b => b.status === 'pend');
  const w = done.filter(b => b.status === 'W').length, l = done.filter(b => b.status === 'L').length;
  const staked = done.reduce((s, b) => s + b.stake, 0), ret = done.reduce((s, b) => s + (b.pay || 0), 0);
  const card = b => '<div class="card bc ' + b.status + '"><div class="tq-h"><span>' + (b.type === 'parlay' ? '🎯 Parlay de ' + b.legs.length : '📌 Directa') + ' · ' + new Date(b.t).toLocaleDateString('es-PR', { day: 'numeric', month: 'short' }) + '</span><span class="tag ' + ({ W: 'win', L: 'out', P: 'oth', pend: 'dtd' }[b.status]) + '">' + ({ W: 'Ganada', L: 'Perdida', P: 'Empate', pend: 'Pendiente' }[b.status]) + '</span></div>' +
    b.legs.map(x => '<div class="sl"><div><b>' + esc(legTxt(x)) + '</b><small>' + esc(x.game) + '</small></div><span class="od">' + amTxt(x.odds) + '</span><span>' + ({ W: '✅', L: '❌', P: '➖' }[x.r] || '⏳') + '</span></div>').join('') +
    '<div class="sum"><span>Apostado: <b>' + b.stake + ' 🪙</b></span><span>' + (b.status === 'pend' ? 'Cobro posible: <b>' + (b.stake * b.legs.reduce((p, x) => p * amToDec(x.odds), 1)).toFixed(2) : 'Cobrado: <b>' + (b.pay || 0).toFixed(2)) + ' 🪙</b></span></div></div>';
  body.innerHTML = '<div class="chips"><div class="chip"><b>' + w + '-' + l + '</b>Récord</div><div class="chip"><b>' + (ret - staked >= 0 ? '+' : '') + (ret - staked).toFixed(0) + ' 🪙</b>Ganancia</div><div class="chip"><b>' + (staked ? ((ret - staked) / staked * 100).toFixed(1) : '0') + '%</b>ROI</div><div class="chip"><b>' + pend.length + '</b>Pendientes</div></div>' +
    '<h2>Pendientes</h2>' + (pend.length ? pend.map(card).join('') : '<div class="empty">No tienes apuestas pendientes. Ve a <a href="#/apuestas">Líneas y apostar</a>.</div>') +
    (done.length ? '<h2>Historial</h2>' + done.slice(0, 60).map(card).join('') : '');
}
function parlayCalc(body) {
  let legs = store.get('calcLegs', [{ o: '-110' }, { o: '-110' }]);
  const draw = () => {
    const stake = +store.get('calcStake', 10);
    const decs = legs.map(l => amToDec(parseFloat(l.o)));
    const dec = decs.reduce((p, d) => p * d, 1);
    const pay = stake * dec;
    const prob = decs.reduce((p, d) => p * (1 / d), 1);
    body.innerHTML = '<div class="card">' + legs.map((l, i) => '<div class="ctrls frow"><span style="min-width:60px">Pierna ' + (i + 1) + '</span><input class="inp co" data-i="' + i + '" value="' + esc(l.o) + '" inputmode="numeric" style="width:90px" aria-label="Odds americanas">' + (l.t ? '<small class="note" style="flex:1">' + esc(l.t) + '</small>' : '<span style="flex:1"></span>') + '<button data-x="' + i + '">✕</button></div>').join('') +
      '<div class="ctrls"><button id="cadd">+ Agregar pierna</button><button id="cimp">Importar mi boleto</button></div>' +
      '<div class="ctrls"><label>Apuesta $ <input class="inp" id="cst" type="number" min="1" value="' + stake + '" style="width:100px"></label></div></div>' +
      '<div class="calc"><div><small>Odds del parlay</small><b>' + decToAm(dec) + '</b><small>decimal ' + dec.toFixed(2) + '</small></div><div><small>Cobro total</small><b>$' + pay.toFixed(2) + '</b></div><div><small>Ganancia</small><b>$' + (pay - stake).toFixed(2) + '</b></div><div><small>Prob. implícita</small><b>' + (prob * 100).toFixed(1) + '%</b></div></div>' +
      '<p class="note">Escribe las odds americanas de cada selección (ej. -110, +150). La probabilidad implícita incluye el margen de la casa, así que la real suele ser menor.</p>';
    body.querySelectorAll('.co').forEach(inp => inp.onchange = () => { legs[+inp.dataset.i].o = inp.value; store.set('calcLegs', legs); draw(); });
    body.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { legs.splice(+b.dataset.x, 1); if (!legs.length) legs.push({ o: '-110' }); store.set('calcLegs', legs); draw(); });
    document.getElementById('cadd').onclick = () => { legs.push({ o: '-110' }); store.set('calcLegs', legs); draw(); };
    document.getElementById('cimp').onclick = () => { if (!slip.length) { alert('Tu boleto está vacío. Escoge selecciones en Líneas y apostar.'); return; } legs = slip.map(s => ({ o: amTxt(s.odds), t: legTxt(s) + ' · ' + s.game })); store.set('calcLegs', legs); draw(); };
    const cst = document.getElementById('cst'); cst.onchange = () => { store.set('calcStake', Math.max(1, +cst.value || 1)); draw(); };
  };
  draw();
}


/* ================= RECOMENDACIONES Y PICKS DE EXPERTOS ================= */
function normCdf(x) { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }
function normInv(p) { p = Math.min(0.999, Math.max(0.001, p)); let lo = -5, hi = 5; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; normCdf(m) < p ? lo = m : hi = m; } return (lo + hi) / 2; }
const SD_MARGIN = 12.5, SD_TOTAL = 18;

const EXPERT_SITES = () => {
  const d = new Date(); const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'][d.getMonth()];
  return [
    { n: 'Covers — Mejores parlays NBA de hoy', d: 'Parlays de 3 selecciones de sus analistas para la jornada de hoy (spreads, totales y props).', u: 'https://www.covers.com/nba/top-parlays-combos-' + mon + '-' + d.getDate() + '-' + d.getFullYear() },
    { n: 'BettingPros — NBA Parlay Wizard', d: 'Arma parlays con selecciones de expertos y filtros por tendencia de los últimos juegos.', u: 'https://www.bettingpros.com/nba/same-game-parlay/' },
    { n: 'Action Network — Picks NBA', d: 'Picks diarios, parlays y modelos de proyección de sus expertos.', u: 'https://www.actionnetwork.com/nba' },
    { n: 'DraftKings Network — Parlays NBA del día', d: 'Parlays destacados del día: moneyline, props de jugadores y longshots.', u: 'https://dknetwork.draftkings.com/' },
    { n: 'CBS Sports / SportsLine — Picks NBA', d: 'Parlays del modelo de SportsLine, que simula cada juego 10,000 veces.', u: 'https://www.cbssports.com/nba/' }
  ];
};

async function gameAnalysis(ev, teamsById) {
  const comp = (ev.competitions || [])[0] || {};
  const H = (comp.competitors || []).find(c => c.homeAway === 'home') || {}, A = (comp.competitors || []).find(c => c.homeAway === 'away') || {};
  const th = H.team || {}, ta = A.team || {};
  const [o, sum] = await Promise.all([oddsFor(ev.id).catch(() => null), getJSON(SITE + '/summary?event=' + ev.id, 10 * 60e3).catch(() => ({}))]);
  const pr = sum.predictor || {};
  const bpiH = num((pr.homeTeam || {}).gameProjection) / 100;
  const TH = teamsById[th.id], TA = teamsById[ta.id];
  const game = (ta.abbreviation || '') + ' @ ' + (th.abbreviation || '');
  const out = { ev, th, ta, o, bpiH, game, picks: [] };
  if (!o) return out;
  // Margen proyectado (local): promedio del modelo BPI y de los ratings netos
  const margins = [];
  if (isFinite(bpiH) && bpiH > 0) margins.push(SD_MARGIN * normInv(bpiH));
  if (TH && TA && isFinite(TH.NET) && isFinite(TA.NET)) { const pace = (TH.POSS + TA.POSS) / 2; margins.push((TH.NET - TA.NET) * pace / 100 + 2.2); }
  out.margin = margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : NaN;
  if (TH && TA && isFinite(TH.ORTG) && isFinite(TA.DRTG)) { const pace = (TH.POSS + TA.POSS) / 2; out.total = pace * (TH.ORTG + TA.DRTG + TA.ORTG + TH.DRTG) / 200; }
  const pWinH = isFinite(bpiH) && bpiH > 0 ? bpiH : (isFinite(out.margin) ? normCdf(out.margin / SD_MARGIN) : NaN);
  const add = (market, side, team, line, odds, prob, why, opp) => {
    if (!isFinite(prob) || !isFinite(+odds)) return;
    const dec = amToDec(odds);
    // mezcla 50/50 con la probabilidad del mercado (sin comisión) para no exagerar el valor
    const im = 1 / dec, io = 1 / amToDec(isFinite(+opp) ? opp : -110);
    prob = 0.5 * prob + 0.5 * (im / (im + io));
    const ev2 = prob * dec - 1;
    out.picks.push({ s: { eid: ev.id, date: ymd(new Date(ev.date)), market, side, team, line, odds: +odds, game }, prob, ev: ev2, why });
  };
  // Moneyline
  if (isFinite(pWinH)) {
    add('ml', 'home', th.abbreviation, null, o.mlH, pWinH, 'El modelo le da ' + (pWinH * 100).toFixed(0) + '% de ganar', o.mlA);
    add('ml', 'away', ta.abbreviation, null, o.mlA, 1 - pWinH, 'El modelo le da ' + ((1 - pWinH) * 100).toFixed(0) + '% de ganar', o.mlH);
  }
  // Spread
  if (isFinite(out.margin) && isFinite(o.spH)) {
    const pH = normCdf((out.margin + o.spH) / SD_MARGIN);
    add('sp', 'home', th.abbreviation, o.spH, o.spHo, pH, 'Margen proyectado ' + th.abbreviation + ' ' + (out.margin >= 0 ? '+' : '') + out.margin.toFixed(1) + ' vs línea ' + lineTxt(-o.spH), o.spAo);
    add('sp', 'away', ta.abbreviation, o.spA, o.spAo, 1 - pH, 'Margen proyectado ' + ta.abbreviation + ' ' + (-out.margin >= 0 ? '+' : '') + (-out.margin).toFixed(1) + ' vs línea ' + lineTxt(-o.spA), o.spHo);
  }
  // Total
  if (isFinite(out.total) && isFinite(o.tot)) {
    const pO = 1 - normCdf((o.tot - out.total) / SD_TOTAL);
    add('tot', 'over', '', o.tot, o.ov, pO, 'Total proyectado ' + out.total.toFixed(1) + ' vs línea ' + o.tot, o.un);
    add('tot', 'under', '', o.tot, o.un, 1 - pO, 'Total proyectado ' + out.total.toFixed(1) + ' vs línea ' + o.tot, o.ov);
  }
  out.picks.sort((a, b) => b.ev - a.ev);
  return out;
}

async function betPicks(body) {
  body.innerHTML = '<div class="loading"><div class="spin"></div>Analizando los juegos con el modelo…</div>';
  try {
    let day = new Date(), sb = await getJSON(SITE + '/scoreboard?dates=' + ymd(day), 60e3);
    let evs = (sb.events || []).filter(e => ((e.status || {}).type || {}).state === 'pre');
    if (!evs.length) { day.setDate(day.getDate() + 1); sb = await getJSON(SITE + '/scoreboard?dates=' + ymd(day), 60e3); evs = (sb.events || []).filter(e => ((e.status || {}).type || {}).state === 'pre'); }
    const teams = await teamStatsAll().catch(() => []);
    const byId = {}; teams.forEach(t => byId[t.id] = t);
    const res = await Promise.all(evs.map(e => gameAnalysis(e, byId).catch(() => null)));
    if (!document.getElementById('bbody')) return;
    const games = res.filter(g => g && g.o);
    const all = games.flatMap(g => g.picks.slice(0, 1)).filter(p => p.ev > 0.02 && p.prob >= 0.5).sort((a, b) => b.ev - a.ev);
    const parlay = []; const seen = new Set();
    for (const p of all) { if (!seen.has(p.s.eid)) { parlay.push(p); seen.add(p.s.eid); } if (parlay.length === 3) break; }
    const stars = e => e > 0.08 ? '★★★' : e > 0.04 ? '★★' : '★';
    const pickRow = p => '<div class="sl"><div><b>' + esc(legTxt(p.s)) + '</b><small>' + esc(p.s.game) + ' · ' + esc(p.why) + '</small></div><span class="od">' + amTxt(p.s.odds) + '</span><span class="tag win" title="Valor esperado">' + stars(p.ev) + '</span></div>';
    let html = '<p class="sub">Juegos del ' + esc(day.toLocaleDateString('es-PR', { weekday: 'long', day: 'numeric', month: 'short' })) + '</p>';
    if (!games.length) html += '<div class="empty">Todavía no hay líneas publicadas para los próximos juegos. Vuelve más tarde.</div>';
    else {
      const dec = parlay.reduce((p, x) => p * amToDec(x.s.odds), 1), prob = parlay.reduce((p, x) => p * x.prob, 1);
      html += parlay.length >= 2 ? '<div class="card sug"><h3>🎯 Parlay sugerido por NBA Hoops <span class="od">' + decToAm(dec) + '</span></h3>' + parlay.map(pickRow).join('') +
        '<div class="sum"><span>Prob. estimada: <b>' + (prob * 100).toFixed(1) + '%</b></span><span>Valor esperado: <b>' + ((prob * dec - 1) * 100 >= 0 ? '+' : '') + ((prob * dec - 1) * 100).toFixed(1) + '%</b></span></div>' +
        '<div class="ctrls" style="margin:10px 0 0"><button class="pri" id="sugadd" style="flex:1">Agregar al boleto</button></div></div>'
        : '<div class="empty">Hoy el modelo no ve suficiente valor para armar un parlay. Mira abajo el análisis de cada juego.</div>';
      html += '<h2>Mejores selecciones individuales</h2>' + (all.length ? '<div class="card">' + all.slice(0, 8).map(pickRow).join('') + '</div>' : '<div class="empty">Sin selecciones con valor claro.</div>');
      html += '<h2>Análisis por juego</h2><div class="grid games">' + games.map(g => {
        const best = g.picks[0];
        return '<div class="game"><div class="gs"><span>' + esc(g.game) + ' · ' + esc(fmtTime(g.ev.date)) + '</span><span>' + esc(g.o.prov) + '</span></div>' +
          '<div class="an"><span>Prob. de ganar (modelo)</span><b>' + (isFinite(g.bpiH) ? esc(g.ta.abbreviation) + ' ' + ((1 - g.bpiH) * 100).toFixed(0) + '% · ' + esc(g.th.abbreviation) + ' ' + (g.bpiH * 100).toFixed(0) + '%' : '—') + '</b></div>' +
          '<div class="an"><span>Margen proyectado</span><b>' + (isFinite(g.margin) ? esc(g.margin >= 0 ? g.th.abbreviation : g.ta.abbreviation) + ' por ' + Math.abs(g.margin).toFixed(1) : '—') + '</b></div>' +
          '<div class="an"><span>Línea</span><b>' + esc(g.o.details || '') + '</b></div>' +
          '<div class="an"><span>Total proyectado / línea</span><b>' + (isFinite(g.total) ? g.total.toFixed(1) : '—') + ' / ' + (isFinite(g.o.tot) ? g.o.tot : '—') + '</b></div>' +
          (best && best.ev > 0 ? '<div class="ld">👉 Mejor valor: <b>' + esc(legTxt(best.s)) + '</b> ' + amTxt(best.s.odds) + ' (' + (best.prob * 100).toFixed(0) + '% estimado)</div>' : '<div class="ld">Sin valor claro en este juego.</div>') + '</div>';
      }).join('') + '</div>';
    }
    html += '<h2>Picks de expertos <small>se abren en el navegador</small></h2><div class="news">' + EXPERT_SITES().map(x => '<a class="nw" href="' + esc(x.u) + '" target="_blank" rel="noopener"><div><small>' + esc(new URL(x.u).hostname.replace('www.', '')) + '</small><h3>' + esc(x.n) + '</h3><p>' + esc(x.d) + '</p></div></a>').join('') + '</div>' +
      '<p class="note"><b>Cómo funciona:</b> NBA Hoops combina la probabilidad del modelo BPI de ESPN con los ratings ofensivos y defensivos de cada equipo para proyectar el margen y el total, y mezcla esa probabilidad 50/50 con la de la casa para no exagerar. Luego busca dónde la línea paga más de lo que debería. ★ = valor esperado positivo (★★★ el más alto). Es un modelo estadístico, no una garantía: ningún pick es seguro.</p>';
    body.innerHTML = html;
    const b = document.getElementById('sugadd');
    if (b) b.onclick = () => { parlay.forEach(p => { slip = slip.filter(x => !(x.eid === p.s.eid && x.market === p.s.market)); slip.push(p.s); }); store.set('slipMode', 'parlay'); saveSlip(); location.hash = '#/apuestas'; toast('🎟️ Parlay sugerido agregado al boleto'); };
  } catch (e) { body.innerHTML = '<div class="err">' + esc(e.message) + '</div>'; }
}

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
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.dataset.r === r || (r === 'equipo' && a.dataset.r === 'equipos') || (r === 'juego' && a.dataset.r === 'hoy')));
  window.scrollTo(0, 0);
  clearLive();
  if (r !== 'apuestas') { const sl = document.getElementById('slip'); if (sl) sl.remove(); }
  switch (r) {
    case 'hoy': return viewToday(q);
    case 'envivo': return viewLive(q);
    case 'apuestas': return viewBets(q);
    case 'avanzadas': return viewAdvanced(q);
    case 'oficial': return viewOfficial(q);
    case 'liga': return viewLeagueTeams();
    case 'buscador': return viewFinder(q);
    case 'juegos': return viewGames(q);
    case 'noticias': return viewNews(q);
    case 'juego': return viewGame(parts[1]);
    case 'comparar': return viewCompare(q);
    case 'historia': return viewHistory(q);
    case 'lesiones': return viewInjuries();
    case 'ajustes': return viewSettings();
    case 'stats': return viewStats(q);
    case 'equipos': return viewTeams();
    case 'equipo': return viewTeamFull(parts[1], q);
    case 'jugador': return viewPlayer(parts[1]);
    case 'posiciones': return viewStandings();
    case 'favoritos': return viewFavs();
    case 'buscar': return viewSearch(q.q || '');
    default: return viewHome();
  }
}
window.addEventListener('hashchange', route);
try { if (window.HoopsNative) document.getElementById('ver').textContent = 'v' + window.HoopsNative.version(); } catch (e) {}
syncAlerts();
route();
setTimeout(() => settleBets(true), 4000);
})();
