/* ═══════════════════════════════════════════════════════════════════════════
   boxplot.js — TAT Distribution box-and-whisker plots
   ═══════════════════════════════════════════════════════════════════════════ */

/* ── Build box stats from pre-aggregated stage_stats ───────────────────── */
// Returns a stats object in the same shape as the old calcBoxStats, but sourced
// from the full-dataset pre-computed values in stage_stats.json.
function buildBoxStats(precomp, n) {
  if (!precomp) return null;
  return {
    q1:  precomp.q1,
    med: precomp.median,
    q3:  precomp.q3,
    wLo: precomp.wLo,
    wHi: precomp.wHi,
    p10: precomp.p10,
    p90: precomp.p90,
    sampledOut: [],   // filled separately from tat_raw outlier records
    n,
  };
}

/* ── Extract outlier values for one stage from tat_raw outlier records ──── */
// Each record in tat_raw now has at most one key (the stage col it belongs to).
function extractOutliers(records, col) {
  return records
    .map(r => r[col])
    .filter(v => v != null && isFinite(v));
}

/* ── Main render ────────────────────────────────────────────────────────── */
function renderBoxPlot() {
  const container = document.getElementById('boxplot-chart');
  container.innerHTML = '';

  const rawA = getRawTAT(APP.dimension, APP.groupA);
  const rawB = getRawTAT(APP.dimension, APP.groupB);

  if (!rawA.length && !rawB.length) {
    container.innerHTML = '<div class="chart-loading"><div class="spinner"></div>No data available</div>';
    return;
  }

  /* ── Choose stages to show ──────────────────────────────────────────── */
  const stagesShown = APP.bpStage === 'all'
    ? STAGES
    : STAGES.filter(s => s.key === APP.bpStage);

  const totalTATStage = { key: 'dur_total_tat', label: 'Total TAT', short: 'Total TAT', color: '#94a3b8' };
  const allStages = APP.bpStage === 'all'
    ? [...STAGES, totalTATStage]
    : [totalTATStage];

  /* ── Load pre-computed stats for both groups ────────────────────────── */
  const statsA = getStats(APP.dimension, APP.groupA);
  const statsB = getStats(APP.dimension, APP.groupB);

  /* ── Build box data per stage per group ─────────────────────────────── */
  const boxData = allStages.map(stage => {
    const bsA = buildBoxStats(statsA?.[stage.key], statsA?.n);
    const bsB = buildBoxStats(statsB?.[stage.key], statsB?.n);
    // Attach actual outlier dots from tat_raw
    if (bsA) bsA.sampledOut = extractOutliers(rawA, stage.key);
    if (bsB) bsB.sampledOut = extractOutliers(rawB, stage.key);
    return { stage, A: bsA, B: bsB };
  }).filter(d => d.A || d.B);

  if (!boxData.length) {
    container.innerHTML = '<div class="chart-loading">Insufficient data for distribution</div>';
    return;
  }

  /* ── Dimensions ─────────────────────────────────────────────────────── */
  const totalW  = container.clientWidth || 800;
  const margin  = { top: 20, right: 30, bottom: 80, left: 72 };
  const svgH    = 320;
  const chartW  = totalW - margin.left - margin.right;
  const chartH  = svgH - margin.top - margin.bottom;

  const svg = d3.select(container).append('svg')
    .attr('width', totalW).attr('height', svgH)
    .attr('class', 'chart-svg');

  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

  /* ── Y scale (minutes, capped at p90 of max value) ──────────────────── */
  const allVals = boxData.flatMap(d => [
    d.A?.wHi, d.A?.p90, d.B?.wHi, d.B?.p90
  ].filter(v => v != null));
  const yMax = Math.min(d3.max(allVals) * 1.08, 1440); // cap at 24 h

  const yScale = d3.scaleLinear().domain([0, yMax]).range([chartH, 0]).nice();

  /* ── X scale ─────────────────────────────────────────────────────────── */
  const groupNames  = boxData.map(d => d.stage.key);
  const xOuter = d3.scaleBand().domain(groupNames).range([0, chartW]).paddingInner(.3).paddingOuter(.15);
  const xInner = d3.scaleBand().domain(['A', 'B']).range([0, xOuter.bandwidth()]).padding(.12);

  /* ── Grid lines ─────────────────────────────────────────────────────── */
  yScale.ticks(6).forEach(t => {
    g.append('line').attr('class', 'grid-line')
      .attr('x1', 0).attr('x2', chartW)
      .attr('y1', yScale(t)).attr('y2', yScale(t));
  });

  /* ── Y axis ──────────────────────────────────────────────────────────── */
  g.append('g')
    .call(d3.axisLeft(yScale).ticks(6).tickFormat(FMT.min).tickSize(4))
    .call(ax => ax.select('.domain').remove())
    .call(ax => ax.selectAll('text').attr('fill', '#94a3b8').attr('font-size', 11))
    .call(ax => ax.selectAll('.tick line').attr('stroke', '#e2e8f0'));

  // Y axis label
  g.append('text')
    .attr('transform', 'rotate(-90)')
    .attr('x', -chartH / 2).attr('y', -56)
    .attr('text-anchor', 'middle')
    .attr('fill', '#94a3b8').attr('font-size', 11)
    .text('Processing Time');

  /* ── Draw boxes ─────────────────────────────────────────────────────── */
  const COLORS = { A: '#3b82f6', B: '#f59e0b' };
  const boxW = xInner.bandwidth();

  boxData.forEach(d => {
    const xStage = xOuter(d.stage.key);
    const stageG = g.append('g').attr('transform', `translate(${xStage},0)`);

    // Stage background (subtle)
    stageG.append('rect')
      .attr('x', 0).attr('y', 0)
      .attr('width', xOuter.bandwidth()).attr('height', chartH)
      .attr('fill', '#fafbfc').attr('rx', 4);

    // Stage header color
    stageG.append('rect')
      .attr('x', 0).attr('y', chartH + 4)
      .attr('width', xOuter.bandwidth()).attr('height', 4)
      .attr('fill', d.stage.color).attr('rx', 2).attr('opacity', .7);

    ['A', 'B'].forEach(grp => {
      const bs = d[grp];
      if (!bs) return;
      const xPos = xInner(grp);
      const cx   = xPos + boxW / 2;
      const color = COLORS[grp];

      const bxG = stageG.append('g').attr('class', 'bp-box');

      // Whisker lines
      // Lower whisker
      bxG.append('line').attr('class', 'whisker-line')
        .attr('x1', cx).attr('x2', cx)
        .attr('y1', yScale(Math.min(bs.wLo, yMax)))
        .attr('y2', yScale(Math.min(bs.q1,  yMax)))
        .attr('stroke', color).attr('stroke-dasharray', '3,2').attr('stroke-opacity', .7);

      // Upper whisker
      bxG.append('line').attr('class', 'whisker-line')
        .attr('x1', cx).attr('x2', cx)
        .attr('y1', yScale(Math.min(bs.q3,  yMax)))
        .attr('y2', yScale(Math.min(bs.wHi, yMax)))
        .attr('stroke', color).attr('stroke-dasharray', '3,2').attr('stroke-opacity', .7);

      // Whisker caps
      [bs.wLo, bs.wHi].forEach(v => {
        const clampedV = Math.min(v, yMax);
        bxG.append('line')
          .attr('x1', xPos + boxW * .2).attr('x2', xPos + boxW * .8)
          .attr('y1', yScale(clampedV)).attr('y2', yScale(clampedV))
          .attr('stroke', color).attr('stroke-width', 1.5).attr('stroke-opacity', .6);
      });

      // IQR box
      const boxY1 = yScale(Math.min(bs.q3, yMax));
      const boxY2 = yScale(Math.max(Math.min(bs.q1, yMax), 0));
      bxG.append('rect').attr('class', 'box-rect')
        .attr('x', xPos).attr('y', boxY1)
        .attr('width', boxW).attr('height', Math.max(0, boxY2 - boxY1))
        .attr('rx', 4)
        .attr('fill', color).attr('fill-opacity', .18)
        .attr('stroke', color);

      // Median line
      const medY = yScale(Math.min(bs.med, yMax));
      bxG.append('line').attr('class', 'median-line')
        .attr('x1', xPos).attr('x2', xPos + boxW)
        .attr('y1', medY).attr('y2', medY)
        .attr('stroke', color);

      // Outlier dots
      bs.sampledOut.forEach(v => {
        const clampedV = Math.min(v, yMax);
        bxG.append('circle').attr('class', 'outlier-dot')
          .attr('cx', cx + (Math.random() - .5) * boxW * .4)
          .attr('cy', yScale(clampedV))
          .attr('r', 2.5)
          .attr('fill', color);
      });

      // Median label (on top of box)
      bxG.append('text')
        .attr('x', cx).attr('y', medY - 6)
        .attr('text-anchor', 'middle')
        .attr('font-size', 10).attr('fill', color).attr('font-weight', 600)
        .text(FMT.min(bs.med));

      // Tooltip rect (invisible, for hover)
      bxG.append('rect')
        .attr('x', xPos).attr('y', yScale(Math.min(bs.wHi, yMax)) - 4)
        .attr('width', boxW).attr('height', yScale(0) - yScale(Math.min(bs.wHi, yMax)) + 8)
        .attr('fill', 'transparent')
        .attr('cursor', 'pointer')
        .on('mouseover', (event) => {
          const label = grp === 'A' ? APP.groupA : APP.groupB;
          const color = COLORS[grp];
          TIP.show(`
            <div class="tooltip-title">${d.stage.label} — <span style="color:${color}">${label}</span></div>
            <div class="tooltip-row"><span>Median</span><span class="tval">${FMT.min(bs.med)}</span></div>
            <div class="tooltip-row"><span>IQR</span><span class="tval">${FMT.min(bs.q1)} – ${FMT.min(bs.q3)}</span></div>
            <div class="tooltip-row"><span>P10–P90</span><span class="tval">${FMT.min(bs.p10)} – ${FMT.min(bs.p90)}</span></div>
            <div class="tooltip-row"><span>Whiskers</span><span class="tval">${FMT.min(bs.wLo)} – ${FMT.min(bs.wHi)}</span></div>
            <div class="tooltip-row"><span>n (sample)</span><span class="tval">${FMT.num(bs.n)}</span></div>
          `, event);
        })
        .on('mousemove', TIP.move)
        .on('mouseout', TIP.hide);
    });

    // Stage label
    stageG.append('text').attr('class', 'bp-x-label')
      .attr('x', xOuter.bandwidth() / 2)
      .attr('y', chartH + 22)
      .attr('text-anchor', 'middle')
      .text(d.stage.short);
  });

  /* ── X axis line ─────────────────────────────────────────────────────── */
  g.append('line')
    .attr('x1', 0).attr('x2', chartW)
    .attr('y1', chartH).attr('y2', chartH)
    .attr('stroke', '#e2e8f0').attr('stroke-width', 1);

  /* ── Legend ──────────────────────────────────────────────────────────── */
  const legG = g.append('g').attr('transform', `translate(${chartW / 2 - 100}, ${chartH + 50})`);
  [['A', APP.groupA, '#3b82f6'], ['B', APP.groupB, '#f59e0b']].forEach(([grp, label, col], i) => {
    const lx = i * 200;
    legG.append('rect').attr('x', lx).attr('y', 0).attr('width', 14).attr('height', 14)
      .attr('rx', 3).attr('fill', col).attr('fill-opacity', .85);
    legG.append('text').attr('x', lx + 20).attr('y', 11)
      .attr('font-size', 12).attr('font-weight', 600).attr('fill', col)
      .text(`Group ${grp}: ${label}`);
  });

  // "capped" note if any values exceed yMax
  const anyAbove = boxData.some(d =>
    (d.A?.wHi > yMax) || (d.B?.wHi > yMax)
  );
  if (anyAbove) {
    g.append('text')
      .attr('x', chartW).attr('y', -4)
      .attr('text-anchor', 'end')
      .attr('font-size', 10).attr('fill', '#94a3b8')
      .text('* axis capped at 24 h for readability');
  }
}
