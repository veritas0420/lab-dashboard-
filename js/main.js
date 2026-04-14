/* ═══════════════════════════════════════════════════════════════════════════
   main.js — App state, filter wiring, initial render
   ═══════════════════════════════════════════════════════════════════════════ */

/* ── App State ─────────────────────────────────────────────────────────── */
const APP = {
  dimension: 'location',   // 'location' | 'weekday' | 'test'
  groupA: 'Medical',
  groupB: 'Hospital',
  absoluteScale: true,
  showDefects: true,
  bpStage: 'all',          // 'all' | 'dur_total_tat'
  paretoView: 'count',     // 'count' | 'rate'
};

/* ── Stage Config ──────────────────────────────────────────────────────── */
const STAGES = [
  { key: 'dur_order_collect',   label: 'Order → Collect',   short: 'Order→Collect',   color: '#818cf8' },
  { key: 'dur_collect_receipt', label: 'Collect → Receipt', short: 'Collect→Receipt', color: '#38bdf8' },
  { key: 'dur_receipt_result',  label: 'Receipt → Result',  short: 'Receipt→Result',  color: '#34d399' },
  { key: 'dur_result_verify',   label: 'Result → Verify',   short: 'Result→Verify',   color: '#fbbf24' },
];

/* ── Dim → data key map ─────────────────────────────────────────────────── */
const DIM_KEY = {
  location: 'by_location',
  weekday:  'by_weekday',
  test:     'by_test',
};

/* ── Tooltip helper ─────────────────────────────────────────────────────── */
const tooltip = document.getElementById('tooltip');

function showTip(html, event) {
  tooltip.innerHTML = html;
  tooltip.classList.add('visible');
  moveTip(event);
}

function moveTip(event) {
  const vw = window.innerWidth, vh = window.innerHeight;
  const tw = tooltip.offsetWidth + 20, th = tooltip.offsetHeight + 20;
  let x = event.clientX + 16, y = event.clientY + 16;
  if (x + tw > vw) x = event.clientX - tw;
  if (y + th > vh) y = event.clientY - th - 10;
  tooltip.style.left = x + 'px';
  tooltip.style.top  = y + 'px';
}

function hideTip() { tooltip.classList.remove('visible'); }

window.TIP = { show: showTip, move: moveTip, hide: hideTip };

/* ── Format helpers ────────────────────────────────────────────────────── */
function fmtMin(m) {
  if (m == null || isNaN(m)) return '—';
  if (m < 60) return Math.round(m) + ' min';
  const h = m / 60;
  if (h < 24) return h.toFixed(1) + ' h';
  return (h / 24).toFixed(1) + ' d';
}

function fmtNum(n) {
  if (n == null) return '—';
  return n >= 1e6 ? (n/1e6).toFixed(1)+'M' : n >= 1e3 ? (n/1e3).toFixed(1)+'K' : String(n);
}

window.FMT = { min: fmtMin, num: fmtNum };

/* ── Bootstrap KPIs ────────────────────────────────────────────────────── */
function initKPIs() {
  const s = DATA_META.overall_stats;
  document.getElementById('kpi-orders').textContent    = fmtNum(s.total_orders);
  document.getElementById('kpi-tat').textContent       = fmtMin(DATA_META.overall_stats.median_tat_hours * 60);
  document.getElementById('kpi-cancel').textContent    = s.cancel_rate_pct + '%';
  document.getElementById('kpi-accessions').textContent = fmtNum(s.unique_accessions);
}

/* ── Stage Legend ──────────────────────────────────────────────────────── */
function initLegend() {
  const el = document.getElementById('stage-legend');
  STAGES.forEach(s => {
    const item = document.createElement('div');
    item.className = 'legend-item';
    item.innerHTML = `<div class="legend-swatch" style="background:${s.color}"></div><span>${s.label}</span>`;
    el.appendChild(item);
  });
}

/* ── Build group select options for a given dimension ──────────────────── */
function buildOptions(dim) {
  const key = DIM_KEY[dim];
  const entries = Object.keys(DATA_STAGESTATS[key] || {});
  // Sort by sample size descending
  entries.sort((a, b) => (DATA_STAGESTATS[key][b]?.n ?? 0) - (DATA_STAGESTATS[key][a]?.n ?? 0));
  return entries;
}

function populateSelects(dim) {
  const opts = buildOptions(dim);
  const selA = document.getElementById('group-a-select');
  const selB = document.getElementById('group-b-select');
  [selA, selB].forEach(sel => {
    sel.innerHTML = '';
    opts.forEach(o => {
      const opt = document.createElement('option');
      opt.value = o;
      const stats = DATA_STAGESTATS[DIM_KEY[dim]][o];
      opt.textContent = `${o}  (n=${fmtNum(stats?.n)})`;
      sel.appendChild(opt);
    });
  });
  // Defaults
  if (dim === 'location') {
    selA.value = opts.includes('Medical')  ? 'Medical'  : opts[0];
    selB.value = opts.includes('Hospital') ? 'Hospital' : opts[1] || opts[0];
  } else if (dim === 'weekday') {
    selA.value = 'Weekday';
    selB.value = 'Weekend';
  } else {
    selA.value = opts[0];
    selB.value = opts[1] || opts[0];
  }
  APP.groupA = selA.value;
  APP.groupB = selB.value;
  updateGroupStats();
}

function updateGroupStats() {
  const key = DIM_KEY[APP.dimension];
  const dA = DATA_STAGESTATS[key]?.[APP.groupA];
  const dB = DATA_STAGESTATS[key]?.[APP.groupB];

  function statLine(d) {
    if (!d) return '—';
    const tat = d.dur_total_tat;
    const cr = d.n > 0 ? ((d.cancelled / d.n) * 100).toFixed(1) : '—';
    return `n = ${fmtNum(d.n)} · Median TAT: ${fmtMin(tat?.median)} · Cancel: ${cr}%`;
  }
  document.getElementById('group-a-stat').textContent = statLine(dA);
  document.getElementById('group-b-stat').textContent = statLine(dB);
}

/* ── Dimension radio ────────────────────────────────────────────────────── */
function initRadios() {
  document.querySelectorAll('.radio-item').forEach(el => {
    el.addEventListener('click', () => {
      document.querySelectorAll('.radio-item').forEach(r => r.classList.remove('active'));
      el.classList.add('active');
      APP.dimension = el.dataset.dim;
      populateSelects(APP.dimension);
      renderAll();
    });
  });
}

/* ── Select change handlers ─────────────────────────────────────────────── */
function initSelects() {
  document.getElementById('group-a-select').addEventListener('change', e => {
    APP.groupA = e.target.value;
    updateGroupStats();
    renderAll();
  });
  document.getElementById('group-b-select').addEventListener('change', e => {
    APP.groupB = e.target.value;
    updateGroupStats();
    renderAll();
  });
}

/* ── Toggle handlers ────────────────────────────────────────────────────── */
function initToggles() {
  document.getElementById('toggle-absolute').addEventListener('change', e => {
    APP.absoluteScale = e.target.checked;
    renderTimeline();
  });
  document.getElementById('toggle-defects').addEventListener('change', e => {
    APP.showDefects = e.target.checked;
    renderTimeline();
    renderPareto();
  });
}

/* ── Segmented controls ─────────────────────────────────────────────────── */
function initSegmented() {
  document.querySelectorAll('#bp-stage-control .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#bp-stage-control .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      APP.bpStage = btn.dataset.stage;
      renderBoxPlot();
    });
  });
  document.querySelectorAll('#pareto-view-control .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#pareto-view-control .seg-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      APP.paretoView = btn.dataset.view;
      renderPareto();
    });
  });
}

/* ── Resize handler ─────────────────────────────────────────────────────── */
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(renderAll, 250);
});

/* ── Render all charts ──────────────────────────────────────────────────── */
function renderAll() {
  renderTimeline();
  renderBoxPlot();
  renderPareto();
}

/* ── Data accessors ─────────────────────────────────────────────────────── */
function getStats(dim, group) {
  return DATA_STAGESTATS[DIM_KEY[dim]]?.[group] ?? null;
}

function getRawTAT(dim, group) {
  const key = DIM_KEY[dim];
  return DATA_TATRAW[key]?.[group] ?? [];
}

window.APP    = APP;
window.STAGES = STAGES;
window.getStats  = getStats;
window.getRawTAT = getRawTAT;

/* ── Init ───────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  initKPIs();
  initLegend();
  initRadios();
  populateSelects('location');
  initSelects();
  initToggles();
  initSegmented();
  renderAll();
});
