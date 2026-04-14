/* ═══════════════════════════════════════════════════════════════════════════
   pareto.js — Cancellation Pareto chart (bars + cumulative %)
   ═══════════════════════════════════════════════════════════════════════════ */

function renderPareto() {
  const container = document.getElementById('pareto-chart');
  container.innerHTML = '';

  if (!APP.showDefects) {
    container.innerHTML = `<div class="chart-loading" style="height:140px">
      Cancellation analysis hidden — enable "Show cancellations" in the sidebar</div>`;
    return;
  }

  /* ── Build source data ──────────────────────────────────────────────── */
  const summary = DATA_DEFECTS.summary;

  // By location: count + rate
  let rawData = DATA_DEFECTS.by_location.map(d => {
    const locStats = DATA_STAGESTATS.by_location?.[d.location];
    const total = locStats?.n ?? 0;
    return {
      label: d.location,
      count: d.count,
      rate:  total > 0 ? (d.count / total) * 100 : 0,
      total,
    };
  });

  // Filter to top 15 by selected metric
  rawData = rawData
    .filter(d => d.count >= 5)
    .sort((a, b) => (APP.paretoView === 'rate' ? b.rate - a.rate : b.count - a.count))
    .slice(0, 15);

  if (!rawData.length) {
    container.innerHTML = '<div class="chart-loading">No cancellation data</div>';
    return;
  }

  /* ── Cumulative % ────────────────────────────────────────────────────── */
  const totalForCumul = rawData.reduce((s, d) =>
    s + (APP.paretoView === 'rate' ? d.rate : d.count), 0);
  let runningSum = 0;
  rawData.forEach(d => {
    const val = APP.paretoView === 'rate' ? d.rate : d.count;
    runningSum += val;
    d.cumPct = (runningSum / totalForCumul) * 100;
  });

  /* ── Dimensions ─────────────────────────────────────────────────────── */
  const totalW = container.clientWidth || 800;
  const margin = { top: 20, right: 68, bottom: 88, left: 68 };
  const svgH   = 320;
  const chartW = totalW - margin.left - margin.right;
  const chartH = svgH - margin.top - margin.bottom;

  const svg = d3.select(container).append('svg')
    .attr('width', totalW).attr('height', svgH)
    .attr('class', 'chart-svg');

  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

  /* ── Scales ──────────────────────────────────────────────────────────── */
  const maxVal = d3.max(rawData, d => APP.paretoView === 'rate' ? d.rate : d.count);

  const xScale = d3.scaleBand()
    .domain(rawData.map(d => d.label))
    .range([0, chartW])
    .padding(.28);

  const yLeft = d3.scaleLinear()
    .domain([0, maxVal * 1.1])
    .range([chartH, 0]).nice();

  const yRight = d3.scaleLinear()
    .domain([0, 100])
    .range([chartH, 0]);

  /* ── Grid ────────────────────────────────────────────────────────────── */
  yLeft.ticks(5).forEach(t => {
    g.append('line').attr('class', 'grid-line')
      .attr('x1', 0).attr('x2', chartW)
      .attr('y1', yLeft(t)).attr('y2', yLeft(t));
  });

  /* ── Bars ────────────────────────────────────────────────────────────── */
  // Color gradient by rank (vivid red → muted)
  const barColorScale = d3.scaleSequential()
    .domain([0, rawData.length - 1])
    .interpolator(d3.interpolateRgb('#dc2626', '#fca5a5'));

  // Identify selected groups
  const selectedGroups = new Set([APP.groupA, APP.groupB]);

  rawData.forEach((d, i) => {
    const bx = xScale(d.label);
    const bw = xScale.bandwidth();
    const val = APP.paretoView === 'rate' ? d.rate : d.count;
    const by = yLeft(val);
    const bh = chartH - by;
    const isSelected = selectedGroups.has(d.label);
    const barColor = isSelected ? '#dc2626' : barColorScale(i);

    const barG = g.append('g').attr('class', 'pareto-bar');

    // Bar body
    barG.append('rect')
      .attr('x', bx).attr('y', by)
      .attr('width', bw).attr('height', Math.max(0, bh))
      .attr('rx', 4)
      .attr('fill', barColor)
      .attr('opacity', isSelected ? 1 : .82);

    // Highlight ring for selected groups
    if (isSelected) {
      barG.append('rect')
        .attr('x', bx - 1).attr('y', by - 1)
        .attr('width', bw + 2).attr('height', bh + 2)
        .attr('rx', 5).attr('fill', 'none')
        .attr('stroke', '#b91c1c').attr('stroke-width', 2)
        .attr('pointer-events', 'none');
    }

    // Value label on top of bar (if bar is tall enough)
    if (bh > 18) {
      barG.append('text')
        .attr('x', bx + bw / 2).attr('y', by - 5)
        .attr('text-anchor', 'middle')
        .attr('font-size', 10.5).attr('font-weight', 600)
        .attr('fill', barColor)
        .text(APP.paretoView === 'rate' ? val.toFixed(1) + '%' : FMT.num(val));
    }

    // Tooltip
    barG.on('mouseover', (event) => {
      TIP.show(`
        <div class="tooltip-title">${d.label}</div>
        <div class="tooltip-row"><span>Cancellations</span><span class="tval">${FMT.num(d.count)}</span></div>
        <div class="tooltip-row"><span>Rate</span><span class="tval">${d.rate.toFixed(1)}%</span></div>
        <div class="tooltip-row"><span>Total orders</span><span class="tval">${FMT.num(d.total)}</span></div>
        <div class="tooltip-row"><span>Cumul. share</span><span class="tval">${d.cumPct.toFixed(1)}%</span></div>
        ${isSelected ? '<div style="margin-top:6px;color:#fcd34d;font-size:11px">★ Selected group</div>' : ''}
      `, event);
    })
    .on('mousemove', TIP.move)
    .on('mouseout', TIP.hide);
  });

  /* ── Pareto line ─────────────────────────────────────────────────────── */
  const lineGen = d3.line()
    .x(d => xScale(d.label) + xScale.bandwidth() / 2)
    .y(d => yRight(d.cumPct))
    .curve(d3.curveMonotoneX);

  g.append('path').attr('class', 'pareto-line')
    .datum(rawData)
    .attr('d', lineGen)
    .attr('stroke', '#f59e0b')
    .attr('opacity', .9);

  // Dots on line
  rawData.forEach(d => {
    g.append('circle').attr('class', 'pareto-dot')
      .attr('cx', xScale(d.label) + xScale.bandwidth() / 2)
      .attr('cy', yRight(d.cumPct))
      .attr('r', 4)
      .attr('fill', '#f59e0b');
  });

  /* ── 80% reference line ──────────────────────────────────────────────── */
  g.append('line').attr('class', 'pareto-80-line')
    .attr('x1', 0).attr('x2', chartW)
    .attr('y1', yRight(80)).attr('y2', yRight(80));

  g.append('text')
    .attr('x', chartW + 4).attr('y', yRight(80) + 4)
    .attr('font-size', 10).attr('fill', '#ef4444').attr('font-weight', 600)
    .text('80%');

  /* ── Axes ────────────────────────────────────────────────────────────── */
  // Left axis
  const yLeftFmt = APP.paretoView === 'rate'
    ? d => d.toFixed(0) + '%'
    : FMT.num;

  g.append('g')
    .call(d3.axisLeft(yLeft).ticks(5).tickFormat(yLeftFmt).tickSize(4))
    .call(ax => ax.select('.domain').remove())
    .call(ax => ax.selectAll('text').attr('fill', '#94a3b8').attr('font-size', 11))
    .call(ax => ax.selectAll('.tick line').attr('stroke', '#e2e8f0'));

  // Left axis label
  g.append('text')
    .attr('transform', 'rotate(-90)')
    .attr('x', -chartH / 2).attr('y', -52)
    .attr('text-anchor', 'middle').attr('fill', '#94a3b8').attr('font-size', 11)
    .text(APP.paretoView === 'rate' ? 'Cancellation Rate (%)' : 'Cancellation Count');

  // Right axis
  g.append('g')
    .attr('transform', `translate(${chartW},0)`)
    .call(d3.axisRight(yRight).ticks(5).tickFormat(d => d + '%').tickSize(4))
    .call(ax => ax.select('.domain').remove())
    .call(ax => ax.selectAll('text').attr('fill', '#f59e0b').attr('font-size', 11))
    .call(ax => ax.selectAll('.tick line').attr('stroke', '#e2e8f0'));

  // Right axis label
  g.append('text')
    .attr('transform', 'rotate(-90)')
    .attr('x', -chartH / 2).attr('y', chartW + 58)
    .attr('text-anchor', 'middle').attr('fill', '#f59e0b').attr('font-size', 11)
    .text('Cumulative %');

  // Bottom axis (x)
  g.append('g')
    .attr('transform', `translate(0,${chartH})`)
    .call(d3.axisBottom(xScale).tickSize(0))
    .call(ax => ax.select('.domain').attr('stroke', '#e2e8f0'))
    .call(ax => ax.selectAll('text')
      .attr('fill', '#64748b').attr('font-size', 11).attr('font-weight', 500)
      .attr('transform', 'rotate(-35)')
      .attr('text-anchor', 'end')
      .attr('dy', '0.5em').attr('dx', '-0.4em'));

  /* ── Summary annotation ──────────────────────────────────────────────── */
  const total   = summary.total_orders;
  const totalC  = summary.cancelled;
  const cr      = summary.cancel_rate_pct;
  const annG    = g.append('g').attr('transform', `translate(${chartW - 4}, 6)`);

  annG.append('text')
    .attr('text-anchor', 'end').attr('font-size', 11.5)
    .attr('fill', '#ef4444').attr('font-weight', 700)
    .text(`${FMT.num(totalC)} total cancellations (${cr}%)`);

  annG.append('text')
    .attr('y', 16).attr('text-anchor', 'end').attr('font-size', 10)
    .attr('fill', '#94a3b8')
    .text(`out of ${FMT.num(total)} orders`);

  /* ── Legend row ──────────────────────────────────────────────────────── */
  const legG = g.append('g').attr('transform', `translate(0,${chartH + 68})`);

  // Bar legend
  legG.append('rect').attr('x', 0).attr('y', -8)
    .attr('width', 12).attr('height', 12).attr('rx', 2).attr('fill', '#dc2626').attr('opacity', .82);
  legG.append('text').attr('x', 18).attr('y', 3)
    .attr('font-size', 11).attr('fill', '#64748b')
    .text(`Cancellations by location (top 15 shown)`);

  // Line legend
  legG.append('line').attr('x1', 240).attr('x2', 258).attr('y1', -2).attr('y2', -2)
    .attr('stroke', '#f59e0b').attr('stroke-width', 2.5);
  legG.append('circle').attr('cx', 249).attr('cy', -2).attr('r', 4)
    .attr('fill', '#f59e0b').attr('stroke', '#fff').attr('stroke-width', 1.5);
  legG.append('text').attr('x', 264).attr('y', 3)
    .attr('font-size', 11).attr('fill', '#64748b').text('Cumulative %');

  // Highlight legend
  legG.append('rect').attr('x', 380).attr('y', -8)
    .attr('width', 12).attr('height', 12).attr('rx', 2)
    .attr('fill', '#dc2626').attr('stroke', '#b91c1c').attr('stroke-width', 1.5);
  legG.append('text').attr('x', 398).attr('y', 3)
    .attr('font-size', 11).attr('fill', '#64748b').text('Selected group');
}
