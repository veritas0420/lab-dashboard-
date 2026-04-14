/* ═══════════════════════════════════════════════════════════════════════════
   timeline.js — Specimen Journey Timeline (horizontal stacked bar)
   ═══════════════════════════════════════════════════════════════════════════ */

function renderTimeline() {
  const container = document.getElementById('timeline-chart');
  container.innerHTML = '';

  const statsA = getStats(APP.dimension, APP.groupA);
  const statsB = getStats(APP.dimension, APP.groupB);

  if (!statsA && !statsB) {
    container.innerHTML = '<div class="chart-loading"><div class="spinner"></div>No data available</div>';
    return;
  }

  /* ── Dimensions ─────────────────────────────────────────────────────── */
  const totalW   = container.clientWidth || 800;
  const margin   = { top: 28, right: 140, bottom: 58, left: 130 };
  const laneH    = 52;
  const laneGap  = 28;
  const headerH  = 42;
  const svgH     = margin.top + headerH + laneH + laneGap + laneH + margin.bottom;
  const chartW   = totalW - margin.left - margin.right;

  /* ── Compute stage data ──────────────────────────────────────────────── */
  function buildLane(stats) {
    if (!stats) return null;
    return STAGES.map(s => {
      const d = stats[s.key];
      return { ...s, median: d?.median ?? 0, mean: d?.mean, q1: d?.q1, q3: d?.q3, p10: d?.p10, p90: d?.p90, hasData: !!d };
    });
  }

  const laneA = buildLane(statsA);
  const laneB = buildLane(statsB);

  // Use sum of stage medians for bar width (self-consistent display)
  const sumA = laneA?.reduce((s, d) => s + d.median, 0) ?? 0;
  const sumB = laneB?.reduce((s, d) => s + d.median, 0) ?? 0;
  // Show actual end-to-end TAT in the label (different from stage sum due to partial data)
  const tatA = statsA?.dur_total_tat?.median ?? sumA;
  const tatB = statsB?.dur_total_tat?.median ?? sumB;
  const maxTAT = Math.max(sumA, sumB, 1);

  /* ── Scale ──────────────────────────────────────────────────────────── */
  // Absolute scale: maxTAT maps to chartW
  // Normalized: each lane fills chartW
  const xAbs = d3.scaleLinear().domain([0, maxTAT]).range([0, chartW]);
  function xForLane(lane, absolute) {
    const tot = lane.reduce((s, d) => s + d.median, 0);
    return absolute ? xAbs : d3.scaleLinear().domain([0, tot]).range([0, chartW]);
  }

  /* ── SVG ────────────────────────────────────────────────────────────── */
  const svg = d3.select(container).append('svg')
    .attr('width', totalW)
    .attr('height', svgH)
    .attr('class', 'chart-svg');

  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

  /* ── Stage header row ───────────────────────────────────────────────── */
  const headerG = g.append('g').attr('class', 'tl-headers');

  // Draw stage color blocks as header legend
  function drawHeaders(lane, xScale) {
    if (!lane) return;
    let cx = 0;
    lane.forEach(stage => {
      const w = xScale(cx + stage.median) - xScale(cx);
      if (w > 2) {
        headerG.append('rect')
          .attr('x', xScale(cx) + 1)
          .attr('y', 0)
          .attr('width', Math.max(0, w - 2))
          .attr('height', 6)
          .attr('rx', 2)
          .attr('fill', stage.color)
          .attr('opacity', .7);
        if (w > 50) {
          headerG.append('text')
            .attr('class', 'tl-stage-header')
            .attr('x', xScale(cx) + w / 2)
            .attr('y', 22)
            .attr('text-anchor', 'middle')
            .text(stage.short);
        }
      }
      cx += stage.median;
    });
  }

  // Use the wider lane for headers
  const refLane = (tatA >= tatB ? laneA : laneB) || laneA || laneB;
  const refScale = xForLane(refLane, APP.absoluteScale);
  drawHeaders(refLane, refScale);

  /* ── Draw a lane ────────────────────────────────────────────────────── */
  function drawLane(lane, stats, yOff, groupLabel, groupColor, isA) {
    if (!lane) return;

    const xScale = xForLane(lane, APP.absoluteScale);
    const laneG = g.append('g').attr('transform', `translate(0,${headerH + yOff})`);

    // Group label
    laneG.append('text')
      .attr('class', 'tl-group-label')
      .attr('x', -10)
      .attr('y', laneH / 2 + 4)
      .attr('text-anchor', 'end')
      .attr('fill', groupColor)
      .text(groupLabel.length > 14 ? groupLabel.slice(0, 14) + '…' : groupLabel);

    // Group indicator line
    laneG.append('line')
      .attr('x1', -8).attr('x2', -8)
      .attr('y1', 4).attr('y2', laneH - 4)
      .attr('stroke', groupColor)
      .attr('stroke-width', 3)
      .attr('stroke-linecap', 'round');

    // Lane background
    laneG.append('rect')
      .attr('x', 0).attr('y', 0)
      .attr('width', chartW).attr('height', laneH)
      .attr('fill', '#f8fafc').attr('rx', 6);

    // Segments
    let cx = 0;
    lane.forEach((stage, i) => {
      const x0 = xScale(cx);
      const x1 = xScale(cx + stage.median);
      const sw = Math.max(0, x1 - x0 - (i < lane.length - 1 ? 2 : 0));

      if (sw < 1) { cx += stage.median; return; }

      const seg = laneG.append('g').attr('class', 'tl-segment');

      // Segment rect
      const isFirst = i === 0, isLast = i === lane.length - 1;
      const rx = 5;
      seg.append('rect')
        .attr('x', x0)
        .attr('y', 2)
        .attr('width', sw)
        .attr('height', laneH - 4)
        .attr('rx', rx)
        .attr('fill', stage.color)
        .attr('opacity', stage.hasData ? 1 : 0.25);

      // Inner text (only if wide enough)
      if (sw > 42 && stage.hasData) {
        seg.append('text')
          .attr('class', 'tl-label')
          .attr('x', x0 + sw / 2)
          .attr('y', laneH / 2 + 1)
          .attr('text-anchor', 'middle')
          .attr('dominant-baseline', 'middle')
          .text(FMT.min(stage.median));
      }

      // Tooltip target
      seg.on('mouseover', (event) => {
        const html = `
          <div class="tooltip-title">${stage.label}</div>
          <div class="tooltip-row"><span>Median</span><span class="tval">${FMT.min(stage.median)}</span></div>
          <div class="tooltip-row"><span>Mean</span><span class="tval">${FMT.min(stage.mean)}</span></div>
          <div class="tooltip-row"><span>IQR</span><span class="tval">${FMT.min(stage.q1)} – ${FMT.min(stage.q3)}</span></div>
          <div class="tooltip-row"><span>P10–P90</span><span class="tval">${FMT.min(stage.p10)} – ${FMT.min(stage.p90)}</span></div>
          <div class="tooltip-row"><span>Group</span><span class="tval" style="color:${groupColor}">${groupLabel}</span></div>
          <div class="tooltip-row"><span>n</span><span class="tval">${FMT.num(stats?.n)}</span></div>
        `;
        TIP.show(html, event);
      })
      .on('mousemove', TIP.move)
      .on('mouseout', TIP.hide);

      cx += stage.median;
    });

    // Cancellation bar (thin red strip at bottom if defects on)
    if (APP.showDefects && stats?.cancelled && stats.n) {
      const cancelFrac = stats.cancelled / stats.n;
      const cancelW = xScale.range()[1] * cancelFrac;
      laneG.append('rect')
        .attr('class', 'tl-cancel-bar')
        .attr('x', 0).attr('y', laneH - 4)
        .attr('width', cancelW).attr('height', 4)
        .attr('rx', 2)
        .attr('fill', '#ef4444')
        .attr('title', `Cancellations: ${(cancelFrac*100).toFixed(1)}%`)
        .on('mouseover', (event) => {
          TIP.show(`<div class="tooltip-title">Cancellations</div>
            <div class="tooltip-row"><span>Count</span><span class="tval">${FMT.num(stats.cancelled)}</span></div>
            <div class="tooltip-row"><span>Rate</span><span class="tval">${(cancelFrac*100).toFixed(1)}%</span></div>`, event);
        })
        .on('mousemove', TIP.move)
        .on('mouseout', TIP.hide);
    }

    // TAT label on right
    const tatMedian = stats?.dur_total_tat?.median ?? lane.reduce((s, d) => s + d.median, 0);
    laneG.append('text')
      .attr('class', 'tl-tat-label')
      .attr('x', chartW + 12)
      .attr('y', laneH / 2 - 2)
      .attr('dominant-baseline', 'middle')
      .attr('fill', groupColor)
      .attr('font-weight', 700)
      .attr('font-size', 13)
      .text(FMT.min(tatMedian));

    laneG.append('text')
      .attr('x', chartW + 12)
      .attr('y', laneH / 2 + 13)
      .attr('fill', '#94a3b8')
      .attr('font-size', 10)
      .text('median TAT');
  }

  drawLane(laneA, statsA, 0,       APP.groupA, '#3b82f6', true);
  drawLane(laneB, statsB, laneH + laneGap, APP.groupB, '#f59e0b', false);

  /* ── X-axis ──────────────────────────────────────────────────────────── */
  const axisY = headerH + laneH + laneGap + laneH + 8;
  const axisG = g.append('g').attr('transform', `translate(0,${axisY})`);

  const tickCount = Math.max(4, Math.floor(chartW / 90));
  const xAxisScale = d3.scaleLinear().domain([0, maxTAT]).range([0, chartW]);
  const xAxis = d3.axisBottom(xAxisScale)
    .ticks(tickCount)
    .tickFormat(d => FMT.min(d))
    .tickSize(4);

  axisG.call(xAxis)
    .call(g => g.select('.domain').attr('class', 'axis-line'))
    .call(g => g.selectAll('text').attr('fill', '#94a3b8').attr('font-size', 11))
    .call(g => g.selectAll('.tick line').attr('stroke', '#cbd5e1'));

  // Grid lines
  xAxisScale.ticks(tickCount).forEach(t => {
    g.append('line')
      .attr('class', 'grid-line')
      .attr('x1', xAxisScale(t)).attr('x2', xAxisScale(t))
      .attr('y1', headerH).attr('y2', axisY - 2);
  });

  // Axis label
  axisG.append('text')
    .attr('x', chartW / 2)
    .attr('y', 36)
    .attr('text-anchor', 'middle')
    .attr('fill', '#94a3b8')
    .attr('font-size', 11)
    .text(APP.absoluteScale ? 'Median stage duration · Bar width = cumulative stage time' : 'Relative stage proportion (normalized to 100%)');

  // Data note (bottom right)
  axisG.append('text')
    .attr('x', chartW)
    .attr('y', 36)
    .attr('text-anchor', 'end')
    .attr('fill', '#b0bec5')
    .attr('font-size', 10)
    .text('† Median TAT label shows end-to-end time · hover segments for full stats');

  /* ── Caption ─────────────────────────────────────────────────────────── */
  const n = APP.absoluteScale ? '' : ' · Normalized to 100%';
  document.getElementById('tl-caption').textContent =
    `${APP.groupA} vs ${APP.groupB}${n}`;

  const metaEl = document.getElementById('tl-meta');
  if (statsA && statsB) {
    const diff = tatA - tatB;
    const sign = diff > 0 ? '+' : '';
    metaEl.innerHTML = `<span style="color:#3b82f6;font-weight:600">${APP.groupA}</span> vs
      <span style="color:#f59e0b;font-weight:600">${APP.groupB}</span>
      &nbsp;·&nbsp; Δ TAT: <strong style="color:${diff>0?'#ef4444':'#10b981'}">${sign}${FMT.min(diff)}</strong>`;
  } else {
    metaEl.textContent = '';
  }
}
