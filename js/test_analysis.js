// Complete per-session MotoGP Test Analysis Engine for test_event.html
// Renders: 1) Stints Progression, 2) Pace Degradation, 3) Lap Times Range & Density,
//          4) True Pace & Peak, 5) Track Sectors (T1-T4), 6) Top Speed (km/h)
(function (root) {
  const STINT_COLOR_PACE = '#a855f7';
  const STINT_COLOR_TA = '#ff7a00';
  const FALLBACK_COLORS = [
    '#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6',
    '#1abc9c', '#e67e22', '#00b0ff', '#ec4899', '#84cc16'
  ];

  const state = {
    densityModes: {},    // sessId -> 'runs' | 'overall'
    truePaceK: {},       // sessId -> 3 | 5 | 8 | 10
    sectorModes: {},     // sessId -> 'favs' | 'top5' | 'all'
    speedModes: {},      // sessId -> 'favs' | 'top10' | 'all'
    densityCharts: {},   // sessId -> Chart
    truePaceCharts: {},  // sessId -> Chart
    sectorCharts: {},    // `${sessId}_${secKey}` -> Chart
    speedCharts: {}      // sessId -> Chart
  };

  const logoImg = typeof Image !== 'undefined' ? new Image() : null;
  if (logoImg) {
    logoImg.src = 'logo.png';
    logoImg.onload = () => {
      [state.densityCharts, state.truePaceCharts, state.sectorCharts, state.speedCharts].forEach(map => {
        Object.values(map).forEach(ch => {
          if (ch) { try { ch.update('none'); } catch (e) {} }
        });
      });
    };
  }

  const watermarkPlugin = {
    id: 'watermarkLogo',
    beforeDraw: (chart) => {
      if (!logoImg || !logoImg.complete || logoImg.naturalWidth === 0) return;
      const ctx = chart.ctx;
      const { chartArea } = chart;
      if (!chartArea) return;
      ctx.save();
      ctx.globalAlpha = 0.09;
      const targetWidth = Math.min(220, (chartArea.right - chartArea.left) * 0.45);
      const targetHeight = (logoImg.naturalHeight / logoImg.naturalWidth) * targetWidth;
      ctx.drawImage(logoImg, chartArea.left + 12, chartArea.top + 10, targetWidth, targetHeight);
      ctx.restore();
    }
  };

  function normKey(name) {
    if (!name) return '';
    return String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function getRiderStyle(rName, fallbackIdx) {
    const yr = root.currentDisplayYear || 2026;
    if (typeof root.getMotoGPRiderStyle === 'function') {
      return root.getMotoGPRiderStyle(rName, yr, fallbackIdx);
    }
    const idx = typeof fallbackIdx === 'number' ? fallbackIdx : 0;
    return { color: FALLBACK_COLORS[idx % FALLBACK_COLORS.length] };
  }

  function getRiderCode(rName, sessStints) {
    if (sessStints && sessStints[rName] && sessStints[rName].code) return sessStints[rName].code;
    const style = getRiderStyle(rName, 0);
    if (style && style.code) return style.code;
    const parts = String(rName || '').trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1].slice(0, 2)).toUpperCase();
    return String(rName || 'RDR').slice(0, 3).toUpperCase();
  }

  function formatLapTimeQuote(sec) {
    if (sec === null || sec === undefined || isNaN(sec) || sec <= 0) return '-';
    const m = Math.floor(sec / 60);
    const rem = (sec - m * 60).toFixed(3).padStart(6, '0');
    return `${m}'${rem}`;
  }

  function formatAxisTime(sec) {
    if (sec === null || sec === undefined || isNaN(sec) || sec <= 0) return '';
    const m = Math.floor(sec / 60);
    const s = (sec - m * 60).toFixed(1);
    return `${m}'${Number(s) < 10 ? '0' : ''}${s}`;
  }

  function getSignificantLaps(flying, runFastestSec, riderPbSec) {
    if (!flying || !flying.length) return [];
    const base = (riderPbSec && riderPbSec > 0 && riderPbSec < 990)
      ? riderPbSec
      : ((runFastestSec && runFastestSec > 0) ? runFastestSec : Math.min(...flying));
    const maxAllowed = Math.min(base * 1.035, base + 3.5);
    return flying.filter(s => s > 0 && s <= maxAllowed);
  }

  function classifyRuns(runs) {
    if (!runs || !runs.length) return [];
    const validFastest = runs.filter(r => r.fastestSec > 0).map(r => r.fastestSec);
    const pbSec = validFastest.length ? Math.min(...validFastest) : 999;
    return runs.map((r, idx) => {
      const flying = (r.flying || []).slice().sort((a, b) => a - b);
      const fastestSec = r.fastestSec || (flying[0] || 999);
      const rhythmLaps = flying.filter(s => s <= fastestSec + 1.25);
      const deltaToPB = +(fastestSec - pbSec).toFixed(3);
      const lapsCount = r.lapsCount || 0;
      let isTA = false;
      if (rhythmLaps.length <= 2 && deltaToPB <= 0.45) isTA = true;
      else if (idx === runs.length - 1 && lapsCount <= 5 && deltaToPB <= 0.05 && rhythmLaps.length <= 3) isTA = true;
      else if (lapsCount <= 4 && deltaToPB <= 0.30) isTA = true;
      return { ...r, isTA, stintType: isTA ? 'TA' : 'PACE' };
    });
  }

  function getRoundStints() {
    const ev = root.currentTestEventObj;
    if (!ev) return {};
    return (root.MOTOGP_TESTS_STINTS && root.MOTOGP_TESTS_STINTS[ev.round]) || {};
  }

  function getRoundSectors() {
    const ev = root.currentTestEventObj;
    if (!ev) return {};
    return (root.MOTOGP_TESTS_SECTORS && root.MOTOGP_TESTS_SECTORS[ev.round]) || {};
  }

  function getSessionObj(sessId) {
    return (root.currentTestSessions || []).find(s => s.id === sessId) || null;
  }

  // Strictly returns ONLY starred favorite riders present in this session, ordered by session standings
  function getSelectedFavoriteNames(sessId, sourceMap, requireRuns) {
    if (!sourceMap) return [];
    const sessObj = getSessionObj(sessId);
    const ordered = [];
    const seen = new Set();
    const isFav = (n) => typeof root.isRiderFavorite === 'function' && root.isRiderFavorite(n);
    const hasData = (n) => {
      const d = sourceMap[n];
      if (!d) return false;
      if (requireRuns) return Array.isArray(d.runs) && d.runs.length > 0;
      return true;
    };

    if (sessObj && Array.isArray(sessObj.results)) {
      sessObj.results.forEach(r => {
        const n = r.rider;
        if (n && hasData(n) && isFav(n)) {
          ordered.push(n);
          seen.add(normKey(n));
        }
      });
    }
    Object.keys(sourceMap).forEach(n => {
      const nk = normKey(n);
      if (!seen.has(nk) && hasData(n) && isFav(n)) {
        ordered.push(n);
        seen.add(nk);
      }
    });
    return ordered;
  }

  function destroyChartIn(map, key) {
    if (map[key]) {
      try { map[key].destroy(); } catch (e) {}
      map[key] = null;
    }
  }

  function isSectionVisible(sessId) {
    const sec = document.getElementById(`test-analysis-${sessId}`);
    return Boolean(sec && sec.style.display !== 'none' && !sec.classList.contains('minimized'));
  }

  // =========================================================================
  // BUILD FULL SESSION ANALYSIS HTML BLOCK
  // =========================================================================
  function buildSessionAnalysisBlockHtml(sess) {
    const weatherBadge = sess.weather
      ? `<span class="fp1-weather-badge">${sess.weather}</span>`
      : '';
    return `
      <div class="sector-section" id="test-analysis-${sess.id}" data-analysis-session="${sess.id}">
        <div class="sector-header">
          <div>
            <div class="sector-title">
              <span>&#x23F1; ${sess.label} - Analysis &amp; Stints Strategy</span>
              ${weatherBadge}
            </div>
            <div class="sector-subtitle">Comparing selected favorite riders (&#x2605;) &middot; Stints progression, pace degradation, lap times density, true pace, sectors &amp; top speed</div>
          </div>
          <button class="win-btn" id="test-min-btn-${sess.id}" onclick="toggleTestSessionMinimize('${sess.id}')" title="Minimize / Expand">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="test-min-icon-${sess.id}">
              <path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
            </svg>
          </button>
        </div>

        <div class="test-analysis-grid">
          <!-- CARD 1: STINTS PROGRESSION -->
          <div class="sector-card">
            <div class="sector-card-title">
              <span>Stints Progression</span>
              <span class="sector-card-badge">Run by Run &middot; Laps &amp; Pace</span>
            </div>
            <div class="progression-canvas-container" id="container-test-${sess.id}-stints">
              <canvas id="chart-test-${sess.id}-stints"></canvas>
              <div class="stints-tooltip" id="tooltip-test-${sess.id}"></div>
              <div class="stints-empty-msg" id="empty-test-${sess.id}" style="display:none;"></div>
            </div>
          </div>

          <!-- CARD 2: PACE DEGRADATION -->
          <div class="sector-card">
            <div class="sector-card-title">
              <span>Pace Degradation</span>
              <span class="sector-card-badge">Stints Trend &middot; s/lap</span>
            </div>
            <div class="progression-canvas-container" id="container-test-${sess.id}-deg" style="height: 258px;">
              <canvas id="chart-test-${sess.id}-deg"></canvas>
              <div class="stints-tooltip" id="tooltip-test-${sess.id}-deg"></div>
              <div class="stints-empty-msg" id="empty-test-${sess.id}-deg" style="display:none;"></div>
            </div>
            <div class="deg-stats-row" id="deg-stats-${sess.id}"></div>
          </div>

          <!-- CARD 3: LAP TIMES RANGE & DENSITY -->
          <div class="sector-card">
            <div class="sector-card-title">
              <span>Lap Times Range &amp; Density</span>
              <div class="fp1-toggle-group">
                <button type="button" class="fp1-toggle-btn active" id="density-btn-${sess.id}-runs" onclick="setTestDensityMode('${sess.id}', 'runs')">Progression</button>
                <button type="button" class="fp1-toggle-btn" id="density-btn-${sess.id}-overall" onclick="setTestDensityMode('${sess.id}', 'overall')">Overall</button>
              </div>
            </div>
            <div class="progression-canvas-container" id="container-test-${sess.id}-density">
              <canvas id="chart-test-${sess.id}-density" style="width: 100%; height: 100%; display: block;"></canvas>
              <div class="stints-empty-msg" id="empty-test-${sess.id}-density" style="display:none;"></div>
            </div>
          </div>

          <!-- CARD 4: TRUE PACE & PEAK -->
          <div class="sector-card">
            <div class="sector-card-title">
              <span>True Pace &amp; Peak</span>
              <div class="fp1-toggle-group">
                <button type="button" class="fp1-toggle-btn" id="truepace-btn-${sess.id}-top3" onclick="setTestTruePaceK('${sess.id}', 3)">Top 3</button>
                <button type="button" class="fp1-toggle-btn active" id="truepace-btn-${sess.id}-top5" onclick="setTestTruePaceK('${sess.id}', 5)">Top 5</button>
                <button type="button" class="fp1-toggle-btn" id="truepace-btn-${sess.id}-top8" onclick="setTestTruePaceK('${sess.id}', 8)">Top 8</button>
                <button type="button" class="fp1-toggle-btn" id="truepace-btn-${sess.id}-top10" onclick="setTestTruePaceK('${sess.id}', 10)">Top 10</button>
              </div>
            </div>
            <div class="progression-canvas-container" id="container-test-${sess.id}-truepace">
              <canvas id="chart-test-${sess.id}-truepace" style="width: 100%; height: 100%; display: block;"></canvas>
              <div class="stints-empty-msg" id="empty-test-${sess.id}-truepace" style="display:none;"></div>
            </div>
          </div>
        </div>

        <!-- TRACK SECTORS SUB-SECTION (T1, T2, T3, T4) -->
        <div class="fp1-sectors-block" id="sectors-block-${sess.id}">
          <div class="sector-card-title" style="margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span style="font-size: 13px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: #fff;">&#x23F1;&#xFE0F; Track Sectors Analysis (T1 &middot; T2 &middot; T3 &middot; T4)</span>
              <span class="sector-card-badge">Stints Progression &amp; Split Times</span>
            </div>
            <div class="fp1-toggle-group">
              <button type="button" class="fp1-toggle-btn active" id="sec-btn-${sess.id}-favs" onclick="setTestSectorMode('${sess.id}', 'favs')">Favorites (&#x2605;)</button>
              <button type="button" class="fp1-toggle-btn" id="sec-btn-${sess.id}-top5" onclick="setTestSectorMode('${sess.id}', 'top5')">Top 5</button>
              <button type="button" class="fp1-toggle-btn" id="sec-btn-${sess.id}-all" onclick="setTestSectorMode('${sess.id}', 'all')">All Riders</button>
            </div>
          </div>
          <div class="stints-empty-msg-inline" id="empty-sectors-${sess.id}" style="display:none;"></div>
          <div class="sector-grid-1row" id="sector-grid-${sess.id}">
            <div class="sector-card">
              <div class="sector-card-title"><span>Sector 1 (T1)</span><span class="sector-card-badge badge-t1">T1</span></div>
              <div class="sector-canvas-container"><canvas id="chart-test-${sess.id}-sec-t1"></canvas></div>
            </div>
            <div class="sector-card">
              <div class="sector-card-title"><span>Sector 2 (T2)</span><span class="sector-card-badge badge-t2">T2</span></div>
              <div class="sector-canvas-container"><canvas id="chart-test-${sess.id}-sec-t2"></canvas></div>
            </div>
            <div class="sector-card">
              <div class="sector-card-title"><span>Sector 3 (T3)</span><span class="sector-card-badge badge-t3">T3</span></div>
              <div class="sector-canvas-container"><canvas id="chart-test-${sess.id}-sec-t3"></canvas></div>
            </div>
            <div class="sector-card">
              <div class="sector-card-title"><span>Sector 4 (T4)</span><span class="sector-card-badge badge-t4">T4</span></div>
              <div class="sector-canvas-container"><canvas id="chart-test-${sess.id}-sec-t4"></canvas></div>
            </div>
          </div>
        </div>

        <!-- TOP SPEED SUB-SECTION -->
        <div class="test-speed-block" id="speed-block-${sess.id}">
          <div class="sector-card-title" style="margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <span style="font-size: 13px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: #fff;">&#x1F680; Top Speed Analysis (km/h)</span>
              <span class="sector-card-badge">Min &ndash; Max Range &middot; Avg on Top 5 Laps</span>
            </div>
            <div class="fp1-toggle-group">
              <button type="button" class="fp1-toggle-btn active" id="speed-btn-${sess.id}-favs" onclick="setTestSpeedMode('${sess.id}', 'favs')">Favorites (&#x2605;)</button>
              <button type="button" class="fp1-toggle-btn" id="speed-btn-${sess.id}-top10" onclick="setTestSpeedMode('${sess.id}', 'top10')">Top 10</button>
              <button type="button" class="fp1-toggle-btn" id="speed-btn-${sess.id}-all" onclick="setTestSpeedMode('${sess.id}', 'all')">All Riders</button>
            </div>
          </div>
          <div class="sector-card">
            <div class="speed-canvas-container" id="container-test-${sess.id}-speed">
              <canvas id="chart-test-${sess.id}-speed" style="width: 100%; height: 100%; display: block;"></canvas>
              <div class="stints-empty-msg" id="empty-test-${sess.id}-speed" style="display:none;"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function toggleTestSessionMinimize(sessId) {
    const section = document.getElementById(`test-analysis-${sessId}`);
    if (!section) return;
    const isMin = section.classList.toggle('minimized');
    const btn = document.getElementById(`test-min-btn-${sessId}`);
    const icon = document.getElementById(`test-min-icon-${sessId}`);
    if (isMin) {
      if (btn) btn.setAttribute('title', 'Expand');
      if (icon) icon.innerHTML = '<rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.6" fill="none"/>';
    } else {
      if (btn) btn.setAttribute('title', 'Minimize');
      if (icon) icon.innerHTML = '<path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
      renderSessionAllCharts(sessId);
    }
  }

  // =========================================================================
  // 1. STINTS PROGRESSION (Moto2 Style, Strictly Favorites)
  // =========================================================================
  function renderStintsChart(sessId) {
    if (!isSectionVisible(sessId)) return;
    const cvs = document.getElementById(`chart-test-${sessId}-stints`);
    const container = document.getElementById(`container-test-${sessId}-stints`);
    const tooltipEl = document.getElementById(`tooltip-test-${sessId}`);
    const emptyEl = document.getElementById(`empty-test-${sessId}`);
    if (!cvs || !container) return;

    const ctx = cvs.getContext('2d');
    const sessStints = getRoundStints()[sessId];
    const sessObj = getSessionObj(sessId);

    const showEmpty = (msgHtml) => {
      container.style.height = '330px';
      cvs.width = 0;
      cvs.height = 0;
      cvs.style.display = 'none';
      cvs.onmousemove = null;
      cvs.onmouseleave = null;
      if (tooltipEl) tooltipEl.style.display = 'none';
      if (emptyEl) { emptyEl.innerHTML = msgHtml; emptyEl.style.display = 'flex'; }
    };

    if (!sessStints || !Object.keys(sessStints).length) {
      const sName = sessObj ? sessObj.label : sessId.toUpperCase();
      showEmpty(`<span>&#x26A0;&#xFE0F; Lap-by-lap stint data is not available for <strong>${sName}</strong>.</span><span style="font-size:11px;color:#666;">Official Dorna Analysis.pdf not published for this session.</span>`);
      return;
    }

    const orderedNames = getSelectedFavoriteNames(sessId, sessStints, true);
    const riders = orderedNames.map(name => ({ name, ...sessStints[name] }));
    if (!riders.length) {
      showEmpty(`<span>&#x2605; No favorite riders selected for this session.</span><span style="font-size:11px;color:#666;">Click &#x2605; next to riders in the tables above to compare their stints.</span>`);
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    cvs.style.display = 'block';

    const targetHeight = Math.max(330, riders.length * 56 + 46);
    container.style.height = targetHeight + 'px';

    const rect = container.getBoundingClientRect();
    const dpr = root.devicePixelRatio || 1;
    const width = rect.width || 360;
    const height = targetHeight;

    cvs.width = Math.round(width * dpr);
    cvs.height = Math.round(height * dpr);
    cvs.style.width = width + 'px';
    cvs.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const leftPad = 54, rightPad = 16, topPad = 25, bottomPad = 16;
    const chartW = width - leftPad - rightPad;
    const chartH = height - topPad - bottomPad;
    const maxLaps = Math.max(...riders.map(r => r.totalLaps || 0), 15);
    const xScale = (lap) => leftPad + (lap / maxLaps) * chartW;

    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.font = '900 24px Inter, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OVERREVVING', width / 2, height / 2);
    ctx.restore();

    // Legend
    const legW = 160;
    const legX = Math.max(leftPad + 10, width - rightPad - legW);
    const legY = 13;
    ctx.save();
    ctx.font = '600 10px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = STINT_COLOR_PACE;
    if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(legX, legY - 2.5, 14, 5, 2); ctx.fill(); }
    else ctx.fillRect(legX, legY - 2.5, 14, 5);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('Pace', legX + 18, legY);

    ctx.fillStyle = STINT_COLOR_TA;
    if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(legX + 62, legY - 2.5, 14, 5, 2); ctx.fill(); }
    else ctx.fillRect(legX + 62, legY - 2.5, 14, 5);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('Time Attack', legX + 80, legY);
    ctx.restore();

    // Grid
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    const tickStep = maxLaps > 25 ? 5 : (maxLaps > 15 ? 3 : 2);
    for (let l = 0; l <= maxLaps; l += tickStep) {
      const x = xScale(l);
      ctx.beginPath(); ctx.moveTo(x, topPad); ctx.lineTo(x, height - bottomPad); ctx.stroke();
    }
    ctx.restore();

    const allFastest = [];
    riders.forEach(r => (r.runs || []).forEach(s => { if (s.lapsCount > 0 && s.fastestSec > 0) allFastest.push(s.fastestSec); }));
    const minFastest = allFastest.length ? Math.min(...allFastest) : 0;
    const maxFastest = allFastest.length ? Math.max(...allFastest) : 0;

    const hitAreas = [];
    const rowGap = 10;
    const rowTotalH = Math.min(46, (chartH - (riders.length - 1) * rowGap) / riders.length);
    const narrowH = Math.round(rowTotalH * 0.38);
    const wideH = rowTotalH - narrowH;
    const stintGap = 4;

    riders.forEach((rider, rIdx) => {
      const rowY = topPad + rIdx * (rowTotalH + rowGap);
      const style = getRiderStyle(rider.name, rIdx);
      const riderColor = style.color || '#3498db';

      const colCenterX = Math.round((leftPad - 8) / 2);
      ctx.save();
      ctx.font = '800 12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(rider.code, colCenterX, rowY + rowTotalH * 0.35);

      const lineW = 26;
      const lineX = colCenterX - lineW / 2;
      const lineY = rowY + rowTotalH * 0.72;
      ctx.strokeStyle = riderColor;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.setLineDash(style.borderDash && Array.isArray(style.borderDash) ? style.borderDash : []);
      ctx.beginPath(); ctx.moveTo(lineX, lineY); ctx.lineTo(lineX + lineW, lineY); ctx.stroke();
      ctx.restore();

      const runs = classifyRuns((rider.runs || []).filter(s => s.lapsCount > 0));
      runs.forEach((stint, sIdx) => {
        const xStart = xScale(stint.startLap - 1) + (sIdx > 0 ? (stintGap / 2) : 0);
        const xEnd = xScale(stint.endLap) - (stintGap / 2);
        const blockW = Math.max(8, xEnd - xStart);

        const isBest = (stint.fastestSec > 0 && stint.fastestSec === minFastest);
        const isWorst = (stint.fastestSec > 0 && stint.fastestSec === maxFastest && maxFastest !== minFastest);
        hitAreas.push({ x: xStart, y: rowY, w: blockW, h: rowTotalH, rider, stint, runNum: sIdx + 1 });

        ctx.save();
        ctx.fillStyle = '#475569';
        if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(xStart, rowY, blockW, narrowH, [4, 4, 0, 0]); ctx.fill(); }
        else ctx.fillRect(xStart, rowY, blockW, narrowH);

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '700 8.5px Inter, sans-serif';
        let fText = '';
        if (blockW >= 58) fText = 'R' + (sIdx + 1) + ' · ' + stint.lapsCount + ' laps';
        else if (blockW >= 34) fText = 'R' + (sIdx + 1) + ' · ' + stint.lapsCount + 'L';
        else if (blockW >= 18) fText = 'R' + (sIdx + 1);
        if (fText) ctx.fillText(fText, xStart + blockW / 2, rowY + narrowH / 2);

        ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(xStart, rowY + narrowH); ctx.lineTo(xStart + blockW, rowY + narrowH); ctx.stroke();

        ctx.fillStyle = '#e2e8f0';
        if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(xStart, rowY + narrowH, blockW, wideH, [0, 0, 4, 4]); ctx.fill(); }
        else ctx.fillRect(xStart, rowY + narrowH, blockW, wideH);

        let rTime = stint.fastest || '-';
        if (blockW < 56 && rTime.includes("'")) rTime = rTime.replace(/^\d+'/, "'");
        const rText = blockW < 26 ? '' : rTime;
        const fontSize = blockW < 36 ? 8 : (blockW < 50 ? 9 : (blockW < 65 ? 10 : 10.5));
        ctx.font = `800 ${fontSize}px Inter, sans-serif`;

        if (isBest || isWorst) {
          const bgBadge = isBest ? '#063818' : '#4a0808';
          const borderBadge = isBest ? '#00e676' : '#ff4d4d';
          const textBadge = isBest ? '#00e676' : '#ff7979';
          const textMetrics = ctx.measureText(rText);
          const bW = Math.max(12, Math.min(blockW - 4, textMetrics.width + (rText.length > 2 ? 10 : 6)));
          const bH = wideH - 5;
          const bX = xStart + (blockW - bW) / 2;
          const bY = rowY + narrowH + (wideH - bH) / 2;
          ctx.fillStyle = bgBadge;
          ctx.strokeStyle = borderBadge;
          ctx.lineWidth = 1;
          if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(bX, bY, bW, bH, 3); ctx.fill(); ctx.stroke(); }
          else { ctx.fillRect(bX, bY, bW, bH); ctx.strokeRect(bX, bY, bW, bH); }
          ctx.fillStyle = textBadge;
          if (rText && blockW >= 16) ctx.fillText(rText, xStart + blockW / 2, rowY + narrowH + wideH / 2);
        } else {
          ctx.fillStyle = '#111114';
          if (rText && blockW >= 16) ctx.fillText(rText, xStart + blockW / 2, rowY + narrowH + wideH / 2);
        }

        const stintTypeColor = stint.isTA ? STINT_COLOR_TA : STINT_COLOR_PACE;
        const lineH = 3.5;
        ctx.fillStyle = stintTypeColor;
        if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(xStart, rowY + rowTotalH - lineH, blockW, lineH, [0, 0, 4, 4]); ctx.fill(); }
        else ctx.fillRect(xStart, rowY + rowTotalH - lineH, blockW, lineH);

        ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.lineWidth = 1;
        if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(xStart, rowY, blockW, rowTotalH, 4); ctx.stroke(); }
        ctx.restore();
      });
    });

    cvs.onmousemove = (e) => {
      const cRect = cvs.getBoundingClientRect();
      const mouseX = e.clientX - cRect.left;
      const mouseY = e.clientY - cRect.top;
      const hit = hitAreas.find(ha => mouseX >= ha.x && mouseX <= ha.x + ha.w && mouseY >= ha.y && mouseY <= ha.y + ha.h);
      if (hit && tooltipEl) {
        const stintTypeLabel = hit.stint.isTA ? 'Time Attack' : 'Pace';
        const stintTypeColor = hit.stint.isTA ? STINT_COLOR_TA : STINT_COLOR_PACE;
        tooltipEl.innerHTML = `
          <div class="tt-title">${hit.rider.code} &middot; ${hit.rider.name} &middot; Run #${hit.runNum}</div>
          <div class="tt-row"><span>Stint Type:</span> <span class="tt-val" style="color:${stintTypeColor}; font-weight:700;">${stintTypeLabel}</span></div>
          <div class="tt-row"><span>Stint Length:</span> <span class="tt-val">${hit.stint.lapsCount} laps</span></div>
          <div class="tt-row"><span>Fastest Lap in Stint:</span> <span class="tt-val" style="color:#2ecc71">${hit.stint.fastest}</span></div>
          <div class="tt-row"><span>Lap Range:</span> <span class="tt-val">L${hit.stint.startLap} - L${hit.stint.endLap}</span></div>
        `;
        tooltipEl.style.display = 'block';
        let ttX = mouseX + 15, ttY = mouseY + 15;
        if (ttX + 220 > cRect.width) ttX = mouseX - 225;
        if (ttX < 10) ttX = 10;
        if (ttY + 110 > cRect.height) ttY = mouseY - 115;
        if (ttY < 10) ttY = 10;
        tooltipEl.style.left = ttX + 'px';
        tooltipEl.style.top = ttY + 'px';
      } else if (tooltipEl) {
        tooltipEl.style.display = 'none';
      }
    };
    cvs.onmouseleave = () => { if (tooltipEl) tooltipEl.style.display = 'none'; };
  }

  // =========================================================================
  // 2. PACE DEGRADATION (Moto2 Style, Strictly Favorites, Linear Regression)
  // =========================================================================
  function renderDegradationChart(sessId) {
    if (!isSectionVisible(sessId)) return;
    const cvs = document.getElementById(`chart-test-${sessId}-deg`);
    const container = document.getElementById(`container-test-${sessId}-deg`);
    const tooltipEl = document.getElementById(`tooltip-test-${sessId}-deg`);
    const emptyEl = document.getElementById(`empty-test-${sessId}-deg`);
    const stripEl = document.getElementById(`deg-stats-${sessId}`);
    if (!cvs || !container) return;

    const ctx = cvs.getContext('2d');
    const sessStints = getRoundStints()[sessId];
    const sessObj = getSessionObj(sessId);

    const showEmpty = (msgHtml) => {
      cvs.width = 0; cvs.height = 0; cvs.style.display = 'none';
      cvs.onmousemove = null; cvs.onmouseleave = null;
      if (tooltipEl) tooltipEl.style.display = 'none';
      if (stripEl) stripEl.innerHTML = '';
      if (emptyEl) { emptyEl.innerHTML = msgHtml; emptyEl.style.display = 'flex'; }
    };

    if (!sessStints || !Object.keys(sessStints).length) {
      const sName = sessObj ? sessObj.label : sessId.toUpperCase();
      showEmpty(`<span>&#x26A0;&#xFE0F; Lap-by-lap data is not available for <strong>${sName}</strong>.</span><span style="font-size:11px;color:#666;">Official Dorna Analysis.pdf not published for this session.</span>`);
      return;
    }

    const orderedNames = getSelectedFavoriteNames(sessId, sessStints, true);
    if (!orderedNames.length) {
      showEmpty(`<span>&#x2605; No favorite riders selected for this session.</span><span style="font-size:11px;color:#666;">Click &#x2605; next to riders in the tables above to compare pace degradation.</span>`);
      return;
    }

    let sessionMin = 999;
    orderedNames.forEach(rName => {
      (sessStints[rName].runs || []).forEach(run => {
        if (run.fastestSec > 0 && run.fastestSec < sessionMin) sessionMin = run.fastestSec;
      });
    });
    if (sessionMin === 999) sessionMin = 118.0;
    const paceCeiling = sessionMin * 1.035;

    const lines = [];
    orderedNames.forEach((rName, rIdx) => {
      const rData = sessStints[rName];
      const style = getRiderStyle(rName, rIdx);
      const riderColor = style.color || '#3b82f6';
      const pts = [];
      (rData.runs || []).forEach(run => {
        (run.flying || []).forEach((sec, idx) => {
          const age = (run.startLap || 1) + 1 + idx;
          if (sec > 0 && sec <= paceCeiling) pts.push({ age, sec });
        });
      });

      if (pts.length >= 2) {
        pts.sort((a, b) => a.age - b.age);
        const xs = pts.map(p => p.age);
        const ys = pts.map(p => p.sec);
        const xM = xs.reduce((a, b) => a + b, 0) / xs.length;
        const yM = ys.reduce((a, b) => a + b, 0) / ys.length;
        const num = xs.reduce((sum, x, i) => sum + (x - xM) * (ys[i] - yM), 0);
        const den = xs.reduce((sum, x) => sum + (x - xM) ** 2, 0);
        const slope = den !== 0 ? (num / den) : 0;
        const intercept = yM - slope * xM;
        const minAge = xs[0];
        const maxAge = xs[xs.length - 1];
        lines.push({
          name: rName,
          code: getRiderCode(rName, sessStints),
          color: riderColor,
          borderDash: style.borderDash || null,
          minAge, maxAge,
          lapsCount: pts.length,
          slope, intercept,
          startPace: intercept + slope * minAge,
          endPace: intercept + slope * maxAge,
          deg10: slope * 10
        });
      }
    });

    if (!lines.length) {
      showEmpty(`<span>Not enough valid flying laps to compute pace trend for the selected riders.</span>`);
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    cvs.style.display = 'block';

    const rect = container.getBoundingClientRect();
    const dpr = root.devicePixelRatio || 1;
    const width = rect.width || 340;
    const height = 258;
    cvs.width = Math.round(width * dpr);
    cvs.height = Math.round(height * dpr);
    cvs.style.width = width + 'px';
    cvs.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.font = '900 18px Inter, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OVERREVVING', width / 2, height / 2);
    ctx.restore();

    const globalMinAge = 1;
    const globalMaxAge = Math.max(16, ...lines.map(l => Math.ceil(l.maxAge)));
    const allPaces = [];
    lines.forEach(l => allPaces.push(l.startPace, l.endPace));
    let minPace = Math.floor(Math.min(...allPaces) * 2) / 2;
    let maxPace = Math.ceil(Math.max(...allPaces) * 2) / 2;
    if (maxPace - minPace < 2.0) maxPace = minPace + 2.0;

    const padLeft = 56, padRight = 44, padTop = 16, padBottom = 24;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    const getX = (age) => padLeft + ((age - globalMinAge) / (globalMaxAge - globalMinAge)) * plotW;
    const getY = (val) => padTop + ((val - minPace) / (maxPace - minPace)) * plotH;

    // Grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.lineWidth = 1;
    const yStep = maxPace - minPace > 4 ? 1.0 : 0.5;
    ctx.font = '600 9px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let yVal = minPace; yVal <= maxPace + 0.001; yVal += yStep) {
      const y = getY(yVal);
      ctx.beginPath(); ctx.moveTo(padLeft, y); ctx.lineTo(width - padRight, y); ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(formatAxisTime(yVal), padLeft - 6, y);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xStep = globalMaxAge > 36 ? 5 : (globalMaxAge > 24 ? 4 : 2);
    for (let age = xStep; age <= globalMaxAge; age += xStep) {
      const x = getX(age);
      ctx.beginPath(); ctx.moveTo(x, padTop); ctx.lineTo(x, height - padBottom); ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(age, x, height - padBottom + 5);
    }

    ctx.font = '800 9px Inter, sans-serif';
    ctx.fillStyle = '#8b949e';
    ctx.textAlign = 'center';
    ctx.fillText('SESSION LAPS →', padLeft + plotW / 2, height - 9);
    ctx.save();
    ctx.translate(11, padTop + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('PACE ↑ FAST', 0, 0);
    ctx.restore();

    lines.sort((a, b) => a.endPace - b.endPace);
    const degLinesData = [];

    lines.forEach((l, idx) => {
      const x1 = getX(l.minAge), y1 = getY(l.startPace);
      const x2 = getX(l.maxAge), y2 = getY(l.endPace);

      ctx.save();
      ctx.strokeStyle = l.color;
      ctx.lineWidth = 5;
      ctx.globalAlpha = 0.18;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = l.color;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      if (l.borderDash && Array.isArray(l.borderDash)) ctx.setLineDash(l.borderDash);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = l.color;
      ctx.beginPath(); ctx.arc(x1, y1, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(x2, y2, 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.stroke();

      let labelY = y2;
      if (idx > 0) {
        const prevY = getY(lines[idx - 1].endPace);
        if (Math.abs(labelY - prevY) < 11) labelY = prevY + 11;
      }
      ctx.font = '800 10px Inter, sans-serif';
      ctx.fillStyle = l.color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(l.code, x2 + 5, labelY);
      ctx.restore();

      degLinesData.push({ line: l, x1, y1, x2, y2 });
    });

    if (stripEl) {
      stripEl.innerHTML = lines.map(l => {
        const slopeStr = l.slope >= 0 ? `+${l.slope.toFixed(3)}s/l` : `${l.slope.toFixed(3)}s/l`;
        const deg10Str = l.deg10 >= 0 ? `+${l.deg10.toFixed(2)}s` : `${l.deg10.toFixed(2)}s`;
        const valColor = l.slope > 0.05 ? '#f87171' : (l.slope <= 0.01 ? '#00e676' : '#ffd600');
        return `
          <div class="deg-stat-pill">
            <div class="deg-stat-head">
              <span class="deg-stat-dot" style="background:${l.color};"></span>
              <span>${l.code}</span>
              <span style="font-size:7px; color:#64748b; margin-left:auto;">${l.lapsCount}L</span>
            </div>
            <div class="deg-stat-val" style="color:${valColor};">${slopeStr}</div>
            <div class="deg-stat-sub">${l.maxAge}L max (${deg10Str}/10L)</div>
          </div>
        `;
      }).join('');
    }

    cvs.onmousemove = (e) => {
      if (!tooltipEl) return;
      const cRect = cvs.getBoundingClientRect();
      const mx = e.clientX - cRect.left;
      const my = e.clientY - cRect.top;
      let bestLine = null, minD = 24;
      degLinesData.forEach(item => {
        const l = item.line;
        if (mx >= item.x1 - 10 && mx <= item.x2 + 20) {
          const span = (item.x2 - item.x1) || 1;
          const clampedT = Math.max(0, Math.min(1, (mx - item.x1) / span));
          const projY = item.y1 + clampedT * (item.y2 - item.y1);
          const dist = Math.abs(my - projY);
          if (dist < minD) {
            minD = dist;
            bestLine = {
              item,
              age: Math.round(l.minAge + clampedT * (l.maxAge - l.minAge)),
              pace: l.startPace + clampedT * (l.endPace - l.startPace)
            };
          }
        }
      });
      if (bestLine) {
        cvs.style.cursor = 'pointer';
        const l = bestLine.item.line;
        const slopeSign = l.slope >= 0 ? '+' : '';
        const deg10Str = l.deg10 >= 0 ? `+${l.deg10.toFixed(2)}s` : `${l.deg10.toFixed(2)}s`;
        tooltipEl.innerHTML = `
          <div class="tt-title"><span style="color:${l.color};">${l.name} (${l.code})</span></div>
          <div class="tt-row"><span>Lap Range:</span><span class="tt-val">Lap ${l.minAge} &rarr; ${l.maxAge} (${l.lapsCount} laps)</span></div>
          <div class="tt-row"><span>At Lap ${bestLine.age}:</span><span class="tt-val" style="color:#ffd600;">${formatLapTimeQuote(bestLine.pace)}</span></div>
          <div class="tt-row"><span>Starting Pace (L${l.minAge}):</span><span class="tt-val">${formatLapTimeQuote(l.startPace)}</span></div>
          <div class="tt-row"><span>Pace Slope:</span><span class="tt-val" style="color:#38bdf8;">${slopeSign}${l.slope.toFixed(3)} s/lap</span></div>
          <div class="tt-row"><span>Projected 10-Lap Deg:</span><span class="tt-val" style="color:${l.slope > 0.05 ? '#f87171' : '#00e676'};">${deg10Str}</span></div>
        `;
        tooltipEl.style.display = 'block';
        let tx = mx + 14, ty = my + 14;
        if (tx + 210 > cRect.width) tx = mx - 215;
        if (ty + 125 > cRect.height) ty = my - 130;
        tooltipEl.style.left = Math.max(4, tx) + 'px';
        tooltipEl.style.top = Math.max(4, ty) + 'px';
      } else {
        cvs.style.cursor = 'default';
        tooltipEl.style.display = 'none';
      }
    };
    cvs.onmouseleave = () => {
      if (tooltipEl) tooltipEl.style.display = 'none';
      cvs.style.cursor = 'default';
    };
  }

  // =========================================================================
  // 3. LAP TIMES RANGE & DENSITY (Progression / Overall, Strictly Favorites)
  // =========================================================================
  const densityTicksPlugin = {
    id: 'testDensityTicks',
    afterDatasetsDraw: (chart) => {
      const ctx = chart.ctx;
      const meta = chart.getDatasetMeta(0);
      if (!meta || !meta.data) return;
      const yAxis = chart.scales.y;
      const items = chart.customDensityItems || [];

      if (chart.customDensityMode === 'runs') {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        for (let i = 0; i < meta.data.length - 1; i++) {
          if (items[i] && items[i + 1] && items[i].riderIdx !== items[i + 1].riderIdx) {
            const divX = (meta.data[i].x + meta.data[i + 1].x) / 2;
            ctx.beginPath(); ctx.moveTo(divX, chart.chartArea.top); ctx.lineTo(divX, chart.chartArea.bottom); ctx.stroke();
          }
        }
        ctx.restore();

        const riderGroups = {};
        meta.data.forEach((bar, idx) => {
          const it = items[idx];
          if (!it) return;
          if (!riderGroups[it.code]) riderGroups[it.code] = [];
          riderGroups[it.code].push({ bar, it });
        });
        ctx.save();
        Object.keys(riderGroups).forEach(code => {
          const group = riderGroups[code];
          if (group.length >= 2) {
            ctx.strokeStyle = group[0].it.color;
            ctx.lineWidth = 2.2;
            ctx.setLineDash([3, 3]);
            ctx.globalAlpha = 0.75;
            ctx.beginPath();
            group.forEach((pt, pIdx) => {
              const x = pt.bar.x, y = yAxis.getPixelForValue(pt.it.avg);
              if (pIdx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1.0;
            ctx.fillStyle = '#ffffff';
            group.forEach(pt => {
              ctx.beginPath(); ctx.arc(pt.bar.x, yAxis.getPixelForValue(pt.it.avg), 3.5, 0, Math.PI * 2); ctx.fill();
            });
          }
        });
        ctx.restore();
      }

      meta.data.forEach((bar, idx) => {
        const it = items[idx];
        if (!it || !it.laps || !it.laps.length) return;
        const left = bar.x - bar.width / 2, right = bar.x + bar.width / 2, width = bar.width;
        const top = Math.min(bar.y, bar.base), height = Math.abs(bar.y - bar.base);
        if (width <= 0) return;

        ctx.save();
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 1.8;
        ctx.fillStyle = it.color + '26';
        if (height < 2) {
          ctx.beginPath(); ctx.moveTo(left, bar.base); ctx.lineTo(right, bar.base); ctx.stroke();
        } else if (ctx.roundRect) {
          ctx.beginPath(); ctx.roundRect(left, top, width, height, 4); ctx.fill(); ctx.stroke();
        } else {
          ctx.fillRect(left, top, width, height); ctx.strokeRect(left, top, width, height);
        }
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = it.color;
        ctx.globalAlpha = 0.9;
        ctx.lineWidth = 1.4;
        it.laps.forEach(lSec => {
          const yTick = yAxis.getPixelForValue(lSec);
          if (yTick >= chart.chartArea.top && yTick <= chart.chartArea.bottom) {
            ctx.beginPath(); ctx.moveTo(left + 2, yTick); ctx.lineTo(right - 2, yTick); ctx.stroke();
          }
        });
        ctx.restore();

        const yAvg = yAxis.getPixelForValue(it.avg);
        if (yAvg >= chart.chartArea.top && yAvg <= chart.chartArea.bottom) {
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.8)'; ctx.shadowBlur = 4;
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.moveTo(left - 3, yAvg); ctx.lineTo(right + 3, yAvg); ctx.stroke();
          const minHForAvgText = chart.customDensityMode === 'runs' ? 36 : 28;
          if (height >= minHForAvgText && width >= 18) {
            const avgText = formatLapTimeQuote(it.avg);
            ctx.font = '700 8.5px Inter, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.strokeStyle = '#111114'; ctx.lineWidth = 2.5;
            ctx.strokeText(avgText, bar.x, yAvg - 2);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(avgText, bar.x, yAvg - 2);
          }
          ctx.restore();
        }

        if (width >= 16) {
          ctx.save();
          ctx.font = '600 8.5px Inter, sans-serif';
          ctx.textAlign = 'center';
          const yFast = yAxis.getPixelForValue(it.fastest);
          const ySlow = yAxis.getPixelForValue(it.slowest);
          ctx.fillStyle = '#00e676';
          let fastY = yFast - 4;
          if (fastY < chart.chartArea.top + 8) fastY = yFast + 11;
          ctx.fillText(formatLapTimeQuote(it.fastest), bar.x, fastY);
          if (height >= 20) {
            ctx.fillStyle = '#ff4d4d';
            let slowY = ySlow + 11;
            if (slowY > chart.chartArea.bottom - 2) slowY = ySlow - 4;
            ctx.fillText(formatLapTimeQuote(it.slowest), bar.x, slowY);
          }
          ctx.restore();
        }
      });
    }
  };

  function setTestDensityMode(sessId, mode) {
    state.densityModes[sessId] = mode;
    const bRuns = document.getElementById(`density-btn-${sessId}-runs`);
    const bOv = document.getElementById(`density-btn-${sessId}-overall`);
    if (bRuns) bRuns.classList.toggle('active', mode === 'runs');
    if (bOv) bOv.classList.toggle('active', mode === 'overall');
    renderDensityChart(sessId);
  }

  function renderDensityChart(sessId) {
    if (!isSectionVisible(sessId)) return;
    const cvs = document.getElementById(`chart-test-${sessId}-density`);
    const emptyEl = document.getElementById(`empty-test-${sessId}-density`);
    if (!cvs) return;

    const showEmpty = (msgHtml) => {
      destroyChartIn(state.densityCharts, sessId);
      cvs.style.display = 'none';
      if (emptyEl) { emptyEl.innerHTML = msgHtml; emptyEl.style.display = 'flex'; }
    };

    const sessStints = getRoundStints()[sessId];
    const sessObj = getSessionObj(sessId);
    if (!sessStints || !Object.keys(sessStints).length) {
      const sName = sessObj ? sessObj.label : sessId.toUpperCase();
      showEmpty(`<span>&#x26A0;&#xFE0F; Lap-by-lap data is not available for <strong>${sName}</strong>.</span><span style="font-size:11px;color:#666;">Official Dorna Analysis.pdf not published for this session.</span>`);
      return;
    }

    const orderedNames = getSelectedFavoriteNames(sessId, sessStints, true);
    if (!orderedNames.length) {
      showEmpty(`<span>&#x2605; No favorite riders selected for this session.</span><span style="font-size:11px;color:#666;">Click &#x2605; next to riders in the tables above to compare lap times density.</span>`);
      return;
    }

    const mode = state.densityModes[sessId] || 'runs';
    const items = [];
    let globalMin = 999, globalMax = 0;

    orderedNames.forEach((rName, rIdx) => {
      const rData = sessStints[rName];
      const style = getRiderStyle(rName, rIdx);
      const color = style.color || '#3498db';
      const code = getRiderCode(rName, sessStints);
      const runs = (rData.runs || []).filter(r => r.lapsCount > 0);
      const validFastest = runs.filter(r => r.fastestSec > 0).map(r => r.fastestSec);
      const riderPbSec = validFastest.length ? Math.min(...validFastest) : 999;

      if (mode === 'runs') {
        runs.forEach((r, idx) => {
          const sig = getSignificantLaps(r.flying, r.fastestSec, riderPbSec);
          if (!sig.length) return;
          const fastest = Math.min(...sig), slowest = Math.max(...sig);
          const avg = sig.reduce((a, b) => a + b, 0) / sig.length;
          if (fastest < globalMin) globalMin = fastest;
          if (slowest > globalMax) globalMax = slowest;
          items.push({ riderName: rName, code, riderIdx: rIdx, color, runIdx: idx + 1, lapsCount: sig.length, laps: sig, fastest, slowest, avg, xLabel: [code, `R${idx + 1} · ${sig.length}L`] });
        });
      } else {
        const allLaps = [];
        runs.forEach(r => allLaps.push(...getSignificantLaps(r.flying, r.fastestSec, riderPbSec)));
        if (!allLaps.length) return;
        const fastest = Math.min(...allLaps), slowest = Math.max(...allLaps);
        const avg = allLaps.reduce((a, b) => a + b, 0) / allLaps.length;
        if (fastest < globalMin) globalMin = fastest;
        if (slowest > globalMax) globalMax = slowest;
        items.push({ riderName: rName, code, riderIdx: rIdx, color, lapsCount: allLaps.length, laps: allLaps, fastest, slowest, avg, xLabel: [code, `${allLaps.length} laps`] });
      }
    });

    if (!items.length || typeof root.Chart === 'undefined') {
      showEmpty(`<span>No valid flying laps found for the selected riders in this session.</span>`);
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    cvs.style.display = 'block';
    destroyChartIn(state.densityCharts, sessId);

    const yMin = Math.floor((globalMin - 0.25) * 2) / 2;
    const yMax = Math.ceil((globalMax + 0.35) * 2) / 2;
    const chart = new root.Chart(cvs.getContext('2d'), {
      type: 'bar',
      data: {
        labels: items.map(it => it.xLabel),
        datasets: [{
          data: items.map(it => [it.fastest, it.slowest]),
          backgroundColor: 'transparent', borderWidth: 0, borderRadius: 4,
          barPercentage: mode === 'runs' ? 0.72 : 0.6, categoryPercentage: 0.86
        }]
      },
      plugins: [watermarkPlugin, densityTicksPlugin],
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1b1c24', titleColor: '#fff', bodyColor: '#ddd',
            borderColor: '#2e2f3d', borderWidth: 1, padding: 10,
            callbacks: {
              title: (ctxList) => {
                const it = items[ctxList[0].dataIndex];
                return it ? (it.riderName + ' · ' + (mode === 'runs' ? ('Run ' + it.runIdx) : 'Overall')) : '';
              },
              label: (c) => {
                const it = items[c.dataIndex];
                if (!it) return '';
                return [
                  ' Average pace: ' + formatLapTimeQuote(it.avg),
                  ' Best lap: ' + formatLapTimeQuote(it.fastest),
                  ' Slowest lap: ' + formatLapTimeQuote(it.slowest),
                  ' Pace dispersion: +' + (it.slowest - it.fastest).toFixed(3) + 's',
                  ' Significant laps: ' + it.lapsCount
                ];
              }
            }
          }
        },
        scales: {
          x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#aaa', font: { family: 'Inter', size: mode === 'runs' ? 8.5 : 10, weight: '700' }, maxRotation: 0 } },
          y: { reverse: true, min: yMin, max: yMax, grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#888', font: { family: 'Inter', size: 9.5, weight: '600' }, callback: formatAxisTime } }
        }
      }
    });
    chart.customDensityItems = items;
    chart.customDensityMode = mode;
    chart.update('none');
    state.densityCharts[sessId] = chart;
  }

  // =========================================================================
  // 4. TRUE PACE & PEAK (Top 5 / Top 8 Toggle, Strictly Favorites)
  // =========================================================================
  const truePaceForkPlugin = {
    id: 'testTruePaceFork',
    afterDatasetsDraw: (chart) => {
      const ctx = chart.ctx;
      const meta = chart.getDatasetMeta(0);
      if (!meta || !meta.data) return;
      const yAxis = chart.scales.y;
      const items = chart.customPaceItems || [];

      meta.data.forEach((bar, idx) => {
        const it = items[idx];
        if (!it) return;
        const left = bar.x - bar.width / 2, right = bar.x + bar.width / 2, width = bar.width;
        const yPeak = yAxis.getPixelForValue(it.bestLap);
        const yPace = yAxis.getPixelForValue(it.truePace);
        const top = Math.min(yPeak, yPace);
        const bottom = Math.max(yPeak, yPace);
        const height = Math.max(4, bottom - top);

        ctx.save();
        ctx.strokeStyle = it.color;
        ctx.lineWidth = 2;
        ctx.fillStyle = it.color + '2e';
        if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(left, top, width, height, 5); ctx.fill(); ctx.stroke(); }
        else { ctx.fillRect(left, top, width, height); ctx.strokeRect(left, top, width, height); }
        ctx.restore();

        // Top Peak Notch (Green)
        ctx.save();
        ctx.strokeStyle = '#00e676'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(left - 2, top); ctx.lineTo(right + 2, top); ctx.stroke();
        ctx.font = '700 8.5px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#00e676';
        let peakY = top - 4;
        if (peakY < chart.chartArea.top + 8) peakY = top + 11;
        ctx.fillText(formatLapTimeQuote(it.bestLap), bar.x, peakY);
        ctx.restore();

        // Bottom Pace Notch (White)
        ctx.save();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(left - 2, bottom); ctx.lineTo(right + 2, bottom); ctx.stroke();
        ctx.font = '700 8.5px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff';
        let paceY = bottom + 11;
        if (paceY > chart.chartArea.bottom - 2) paceY = bottom - 4;
        ctx.fillText(formatLapTimeQuote(it.truePace), bar.x, paceY);
        ctx.restore();

        const diff = (it.truePace - it.bestLap).toFixed(3);
        if (height >= 24 && width >= 18) {
          ctx.save();
          const centerY = (top + bottom) / 2;
          ctx.font = '800 8.5px Inter, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.strokeStyle = '#121318'; ctx.lineWidth = 3;
          const deltaTxt = 'Δ ' + diff + 's';
          ctx.strokeText(deltaTxt, bar.x, centerY);
          ctx.fillStyle = '#ffb74d';
          ctx.fillText(deltaTxt, bar.x, centerY);
          ctx.restore();
        }
      });
    }
  };

  function setTestTruePaceK(sessId, k) {
    state.truePaceK[sessId] = k;
    [3, 5, 8, 10].forEach(val => {
      const btn = document.getElementById(`truepace-btn-${sessId}-top${val}`);
      if (btn) btn.classList.toggle('active', val === k);
    });
    renderTruePaceChart(sessId);
  }

  function renderTruePaceChart(sessId) {
    if (!isSectionVisible(sessId)) return;
    const cvs = document.getElementById(`chart-test-${sessId}-truepace`);
    const emptyEl = document.getElementById(`empty-test-${sessId}-truepace`);
    if (!cvs) return;

    const showEmpty = (msgHtml) => {
      destroyChartIn(state.truePaceCharts, sessId);
      cvs.style.display = 'none';
      if (emptyEl) { emptyEl.innerHTML = msgHtml; emptyEl.style.display = 'flex'; }
    };

    const sessStints = getRoundStints()[sessId];
    const sessObj = getSessionObj(sessId);
    if (!sessStints || !Object.keys(sessStints).length) {
      const sName = sessObj ? sessObj.label : sessId.toUpperCase();
      showEmpty(`<span>&#x26A0;&#xFE0F; Lap-by-lap data is not available for <strong>${sName}</strong>.</span><span style="font-size:11px;color:#666;">Official Dorna Analysis.pdf not published for this session.</span>`);
      return;
    }

    const orderedNames = getSelectedFavoriteNames(sessId, sessStints, true);
    if (!orderedNames.length) {
      showEmpty(`<span>&#x2605; No favorite riders selected for this session.</span><span style="font-size:11px;color:#666;">Click &#x2605; next to riders in the tables above to compare true pace &amp; peak.</span>`);
      return;
    }

    const k = state.truePaceK[sessId] || 5;
    const ridersPace = [];

    orderedNames.forEach((rName, rIdx) => {
      const rData = sessStints[rName];
      const runs = (rData.runs || []).filter(r => r.lapsCount > 0);
      const validFastest = runs.filter(r => r.fastestSec > 0).map(r => r.fastestSec);
      if (!validFastest.length) return;
      const pb = Math.min(...validFastest);

      const sigLaps = [];
      runs.forEach(r => sigLaps.push(...getSignificantLaps(r.flying, r.fastestSec, pb)));
      if (sigLaps.length < 2) return;
      sigLaps.sort((a, b) => a - b);

      const topK = sigLaps.slice(0, Math.min(k, sigLaps.length));
      const truePace = topK.reduce((a, b) => a + b, 0) / topK.length;
      const bestLap = topK[0];
      const spread = topK[topK.length - 1] - topK[0];
      const style = getRiderStyle(rName, rIdx);

      ridersPace.push({
        name: rName,
        code: getRiderCode(rName, sessStints),
        color: style.color || '#3498db',
        bestLap, truePace, spread,
        usedK: topK.length,
        targetK: k,
        totalLaps: sigLaps.length
      });
    });

    if (!ridersPace.length || typeof root.Chart === 'undefined') {
      showEmpty(`<span>Not enough valid flying laps for the selected riders in this session.</span>`);
      return;
    }

    ridersPace.sort((a, b) => a.truePace - b.truePace);
    const p1Pace = ridersPace[0].truePace;
    ridersPace.forEach((r, idx) => {
      r.rank = idx + 1;
      r.delta = +(r.truePace - p1Pace).toFixed(3);
    });

    if (emptyEl) emptyEl.style.display = 'none';
    cvs.style.display = 'block';
    destroyChartIn(state.truePaceCharts, sessId);

    const minT = Math.min(...ridersPace.map(x => x.bestLap));
    const maxT = Math.max(...ridersPace.map(x => x.truePace));
    const yMin = Math.floor((minT - 0.25) * 2) / 2;
    const yMax = Math.ceil((maxT + 0.35) * 2) / 2;
    const labels = ridersPace.map(it => ['P' + it.rank + ' ' + it.code, it.delta === 0 ? 'LEADER' : ('+' + it.delta.toFixed(2) + 's')]);

    const chart = new root.Chart(cvs.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          data: ridersPace.map(it => [it.bestLap, it.truePace]),
          backgroundColor: 'transparent', borderWidth: 0, borderRadius: 5,
          barPercentage: 0.58, categoryPercentage: 0.82
        }]
      },
      plugins: [watermarkPlugin, truePaceForkPlugin],
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 250 },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1b1c24', titleColor: '#fff', bodyColor: '#ddd',
            borderColor: '#2e2f3d', borderWidth: 1, padding: 10,
            callbacks: {
              title: (ctxList) => {
                const it = ridersPace[ctxList[0].dataIndex];
                return it ? ('P' + it.rank + ' ' + it.name + ' (' + it.code + ')') : '';
              },
              label: (c) => {
                const it = ridersPace[c.dataIndex];
                if (!it) return '';
                const kLabel = it.usedK < it.targetK ? `Top ${it.usedK}/${it.targetK}` : `Top ${it.usedK}`;
                return [
                  ` True Pace (${kLabel} Avg): ${formatLapTimeQuote(it.truePace)}`,
                  ` Best Single Lap: ${formatLapTimeQuote(it.bestLap)}`,
                  ` Peak ➔ Pace Gap: +${(it.truePace - it.bestLap).toFixed(3)}s`,
                  ` Gap to P1: ${it.delta === 0 ? 'LEADER' : ('+' + it.delta.toFixed(3) + 's')}`,
                  ` Consistency (${kLabel} Spread): ${it.spread.toFixed(3)}s`
                ];
              }
            }
          }
        },
        scales: {
          x: { grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#aaa', font: { family: 'Inter', size: 8.5, weight: '700' }, maxRotation: 0, autoSkip: false } },
          y: { reverse: true, min: yMin, max: yMax, grid: { color: 'rgba(255, 255, 255, 0.05)' }, ticks: { color: '#888', font: { family: 'Inter', size: 9.5, weight: '600' }, callback: formatAxisTime } }
        }
      }
    });
    chart.customPaceItems = ridersPace;
    chart.update('none');
    state.truePaceCharts[sessId] = chart;
  }

  // =========================================================================
  // 5. TRACK SECTORS ANALYSIS (T1, T2, T3, T4)
  // =========================================================================
  function setTestSectorMode(sessId, mode) {
    state.sectorModes[sessId] = mode;
    ['favs', 'top5', 'all'].forEach(m => {
      const btn = document.getElementById(`sec-btn-${sessId}-${m}`);
      if (btn) btn.classList.toggle('active', m === mode);
    });
    renderSectorCharts(sessId);
  }

  function renderSectorCharts(sessId) {
    if (!isSectionVisible(sessId)) return;
    const gridEl = document.getElementById(`sector-grid-${sessId}`);
    const emptyEl = document.getElementById(`empty-sectors-${sessId}`);
    if (!gridEl) return;

    const rawSectors = getRoundSectors()[sessId];
    const sessStints = getRoundStints()[sessId] || {};
    const sessObj = getSessionObj(sessId);

    const clearAll = (msgHtml) => {
      ['t1', 't2', 't3', 't4'].forEach(sk => destroyChartIn(state.sectorCharts, `${sessId}_${sk}`));
      gridEl.style.display = 'none';
      if (emptyEl) { emptyEl.innerHTML = msgHtml; emptyEl.style.display = 'block'; }
    };

    if (!rawSectors || !Object.keys(rawSectors).length) {
      const sName = sessObj ? sessObj.label : sessId.toUpperCase();
      clearAll(`&#x26A0;&#xFE0F; Track sector data (T1–T4) is not available for <strong>${sName}</strong> (Analysis.pdf not published).`);
      return;
    }

    const mode = state.sectorModes[sessId] || 'favs';
    const allRiders = Object.keys(rawSectors).filter(n => (rawSectors[n].runs || []).length > 0);
    let targetRiders = [];

    if (mode === 'top5') {
      targetRiders = allRiders.map(rName => {
        let best = Infinity;
        (rawSectors[rName].runs || []).forEach(rn => (rn.laps || []).forEach(l => { if (l.sec > 60 && l.sec < best) best = l.sec; }));
        return { name: rName, best };
      }).sort((a, b) => a.best - b.best).slice(0, 5).map(x => x.name);
    } else if (mode === 'all') {
      targetRiders = allRiders;
    } else {
      targetRiders = getSelectedFavoriteNames(sessId, rawSectors, true);
      if (!targetRiders.length) {
        clearAll(`&#x2605; No favorite riders selected. Click &#x2605; next to riders above, or switch to <strong>Top 5</strong> / <strong>All Riders</strong>.`);
        return;
      }
    }

    if (!targetRiders.length || typeof root.Chart === 'undefined') {
      clearAll(`No valid sector splits recorded for this session.`);
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    gridEl.style.display = '';

    // Filter clean flying laps per run
    const riderRunsFlying = {};
    let maxRunNum = 0;

    targetRiders.forEach(rName => {
      const rd = rawSectors[rName];
      riderRunsFlying[rName] = {};
      let bestLapSec = Infinity;
      (rd.runs || []).forEach(r => (r.laps || []).forEach(l => { if (l.sec > 60 && l.sec < bestLapSec) bestLapSec = l.sec; }));
      const maxAllowedSec = bestLapSec < Infinity ? (bestLapSec * 1.045) : Infinity;

      (rd.runs || []).forEach((r, rIdx) => {
        const rNum = r.run || (rIdx + 1);
        if (rNum > maxRunNum) maxRunNum = rNum;
        if (!riderRunsFlying[rName][rNum]) riderRunsFlying[rName][rNum] = [];
        (r.laps || []).forEach(l => {
          if (l.sec <= maxAllowedSec) riderRunsFlying[rName][rNum].push(l);
        });
      });
    });

    const runMaxLaps = {};
    for (let r = 1; r <= maxRunNum; r++) {
      let m = 0;
      targetRiders.forEach(rName => {
        const laps = (riderRunsFlying[rName] && riderRunsFlying[rName][r]) || [];
        if (laps.length > m) m = laps.length;
      });
      runMaxLaps[r] = m;
    }

    const labels = [];
    const runIndices = {};
    for (let r = 1; r <= maxRunNum; r++) {
      const count = runMaxLaps[r] || 0;
      if (count === 0) continue;
      runIndices[r] = [];
      for (let l = 1; l <= count; l++) {
        runIndices[r].push(labels.length);
        labels.push(`R${r}-L${l}`);
      }
      if (r < maxRunNum) labels.push('');
    }

    ['t1', 't2', 't3', 't4'].forEach(secKey => {
      const canvasEl = document.getElementById(`chart-test-${sessId}-sec-${secKey}`);
      if (!canvasEl) return;
      const chartKey = `${sessId}_${secKey}`;
      destroyChartIn(state.sectorCharts, chartKey);

      const datasets = targetRiders.map((rName, rIdx) => {
        const style = getRiderStyle(rName, rIdx);
        const color = style.color || FALLBACK_COLORS[rIdx % FALLBACK_COLORS.length];
        const dataPoints = new Array(labels.length).fill(null);

        for (let r = 1; r <= maxRunNum; r++) {
          const laps = (riderRunsFlying[rName] && riderRunsFlying[rName][r]) || [];
          const indices = runIndices[r] || [];
          laps.forEach((l, idx) => {
            if (idx < indices.length && l[secKey] && l[secKey] > 0) {
              dataPoints[indices[idx]] = l[secKey];
            }
          });
        }

        const ds = {
          label: getRiderCode(rName, sessStints),
          data: dataPoints,
          borderColor: color,
          backgroundColor: color,
          borderWidth: mode === 'all' ? 1.8 : 2.2,
          pointRadius: mode === 'all' ? 2.5 : 3.5,
          pointHoverRadius: 6,
          tension: 0.15,
          spanGaps: false
        };
        if (style.borderDash && mode !== 'all') ds.borderDash = style.borderDash;
        return ds;
      });

      state.sectorCharts[chartKey] = new root.Chart(canvasEl.getContext('2d'), {
        type: 'line',
        data: { labels, datasets },
        plugins: [watermarkPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { left: 8, right: 8, top: 4, bottom: 4 } },
          plugins: {
            legend: {
              display: true,
              position: 'top',
              labels: {
                color: '#aaa',
                font: { family: 'Inter', size: targetRiders.length > 8 ? 7.5 : 9, weight: '700' },
                boxWidth: 10,
                padding: targetRiders.length > 8 ? 6 : 10
              }
            },
            tooltip: {
              backgroundColor: '#1b1c24', titleColor: '#fff', bodyColor: '#ddd',
              borderColor: '#2e2f3d', borderWidth: 1, padding: 8,
              callbacks: {
                title: (items) => {
                  if (!items || !items.length) return '';
                  const lbl = labels[items[0].dataIndex];
                  return lbl ? ('Stint progression: ' + lbl) : '';
                },
                label: (c) => ' ' + c.dataset.label + ': ' + (c.parsed.y ? c.parsed.y.toFixed(3) + 's' : '--')
              }
            }
          },
          scales: {
            x: {
              grid: { color: (ctx) => (ctx.tick && ctx.tick.label === '') ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.04)' },
              ticks: { color: '#888', font: { family: 'Inter', size: 9, weight: '600' }, maxRotation: 0, callback: (val, index) => labels[index] || '' }
            },
            y: {
              grid: { color: 'rgba(255, 255, 255, 0.04)' },
              ticks: { color: '#888', font: { family: 'Inter', size: 9, weight: '600' }, callback: (v) => v.toFixed(2) + 's' }
            }
          }
        }
      });
    });
  }

  // =========================================================================
  // 6. TOP SPEED ANALYSIS (km/h — Min to Max Range + Top 5 Avg Marker)
  // =========================================================================
  function extractRiderSpeedStats(rd) {
    if (!rd) return null;
    const speeds = [];
    (rd.runs || []).forEach(run => {
      (run.laps || []).forEach(lap => {
        if (typeof lap.spd === 'number' && lap.spd > 0) speeds.push(lap.spd);
      });
    });
    if (rd.maxSpeed > 0) {
      const lapsMax = speeds.length ? Math.max(...speeds) : 0;
      if (!speeds.length || rd.maxSpeed > lapsMax + 0.01) {
        speeds.push(rd.maxSpeed);
      }
    }
    if (!speeds.length) return null;
    speeds.sort((a, b) => b - a);
    const maxSpeed = speeds[0];
    const minSpeed = speeds[speeds.length - 1];
    const top5Slice = speeds.slice(0, Math.min(5, speeds.length));
    const top5AvgSpeed = +(top5Slice.reduce((a, b) => a + b, 0) / top5Slice.length).toFixed(1);
    return {
      minSpeed,
      maxSpeed,
      top5AvgSpeed,
      top5Count: top5Slice.length,
      readingsCount: Math.max(rd.speedsCount || 0, speeds.length)
    };
  }

  const speedLabelsPlugin = {
    id: 'testSpeedLabels',
    afterDatasetsDraw: (chart) => {
      const ctx = chart.ctx;
      const meta = chart.getDatasetMeta(0);
      const xScale = chart.scales && chart.scales.x;
      const area = chart.chartArea;
      const items = chart.customSpeedItems || [];
      if (!meta || !meta.data) return;
      ctx.save();
      ctx.textBaseline = 'middle';
      meta.data.forEach((bar, idx) => {
        const it = items[idx];
        if (!it) return;

        // Subtle min speed label to the left of the floating bar
        if (xScale && area) {
          const minX = xScale.getPixelForValue(it.minSpeed);
          if (minX - area.left >= 34) {
            ctx.font = '600 9.5px Inter, sans-serif';
            ctx.fillStyle = '#9ca3af';
            ctx.textAlign = 'right';
            ctx.fillText(it.minSpeed.toFixed(1), minX - 6, bar.y);
          }
        }

        // Crisp white vertical marker for Top 5 speeds average
        if (xScale && it.top5AvgSpeed >= xScale.min && it.top5AvgSpeed <= xScale.max) {
          const avgX = xScale.getPixelForValue(it.top5AvgSpeed);
          ctx.save();
          ctx.strokeStyle = 'rgba(15, 16, 22, 0.85)';
          ctx.lineWidth = 4.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(avgX, bar.y - 9);
          ctx.lineTo(avgX, bar.y + 9);
          ctx.stroke();

          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(avgX, bar.y - 9);
          ctx.lineTo(avgX, bar.y + 9);
          ctx.stroke();
          ctx.restore();
        }

        // Right-side Peak & Top-5 Avg label
        ctx.font = '700 10.5px Inter, sans-serif';
        ctx.fillStyle = '#f0f6fc';
        ctx.textAlign = 'left';
        const txt = `${it.maxSpeed.toFixed(1)} km/h (avg ${it.top5AvgSpeed.toFixed(1)})`;
        ctx.fillText(txt, bar.x + 8, bar.y);
      });
      ctx.restore();
    }
  };

  function setTestSpeedMode(sessId, mode) {
    state.speedModes[sessId] = mode;
    ['favs', 'top10', 'all'].forEach(m => {
      const btn = document.getElementById(`speed-btn-${sessId}-${m}`);
      if (btn) btn.classList.toggle('active', m === mode);
    });
    renderSpeedChart(sessId);
  }

  function renderSpeedChart(sessId) {
    if (!isSectionVisible(sessId)) return;
    const cvs = document.getElementById(`chart-test-${sessId}-speed`);
    const container = document.getElementById(`container-test-${sessId}-speed`);
    const emptyEl = document.getElementById(`empty-test-${sessId}-speed`);
    if (!cvs || !container) return;

    const showEmpty = (msgHtml) => {
      destroyChartIn(state.speedCharts, sessId);
      container.style.height = '140px';
      cvs.style.display = 'none';
      if (emptyEl) { emptyEl.innerHTML = msgHtml; emptyEl.style.display = 'flex'; }
    };

    const rawSectors = getRoundSectors()[sessId];
    const sessStints = getRoundStints()[sessId] || {};
    const sessObj = getSessionObj(sessId);
    if (!rawSectors || !Object.keys(rawSectors).length) {
      const sName = sessObj ? sessObj.label : sessId.toUpperCase();
      showEmpty(`<span>&#x26A0;&#xFE0F; Speed trap data is not available for <strong>${sName}</strong>.</span><span style="font-size:11px;color:#666;">Official Dorna Analysis.pdf not published for this session.</span>`);
      return;
    }

    const mode = state.speedModes[sessId] || 'favs';
    const allSpeedRiders = Object.keys(rawSectors).filter(n => rawSectors[n] && rawSectors[n].maxSpeed > 0);
    let targetRiders = [];

    if (mode === 'favs') {
      targetRiders = getSelectedFavoriteNames(sessId, rawSectors, false).filter(n => rawSectors[n] && rawSectors[n].maxSpeed > 0);
      if (!targetRiders.length) {
        showEmpty(`<span>&#x2605; No favorite riders selected.</span><span style="font-size:11px;color:#666;">Click &#x2605; next to riders above, or switch to <strong>Top 10</strong> / <strong>All Riders</strong>.</span>`);
        return;
      }
    } else if (mode === 'top10') {
      targetRiders = allSpeedRiders.slice().sort((a, b) => rawSectors[b].maxSpeed - rawSectors[a].maxSpeed).slice(0, 10);
    } else {
      targetRiders = allSpeedRiders;
    }

    const items = [];
    targetRiders.forEach((rName, rIdx) => {
      const stats = extractRiderSpeedStats(rawSectors[rName]);
      if (!stats) return;
      const style = getRiderStyle(rName, rIdx);
      items.push({
        name: rName,
        code: getRiderCode(rName, sessStints),
        color: style.color || '#3498db',
        minSpeed: stats.minSpeed,
        maxSpeed: stats.maxSpeed,
        top5AvgSpeed: stats.top5AvgSpeed,
        top5Count: stats.top5Count,
        speedsCount: stats.readingsCount
      });
    });
    items.sort((a, b) => b.maxSpeed - a.maxSpeed || b.top5AvgSpeed - a.top5AvgSpeed);

    if (!items.length || typeof root.Chart === 'undefined') {
      showEmpty(`<span>No speed trap readings available for this session.</span>`);
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    cvs.style.display = 'block';
    const targetH = Math.max(180, items.length * 28 + 56);
    container.style.height = targetH + 'px';
    destroyChartIn(state.speedCharts, sessId);

    const minSpd = Math.min(...items.map(x => x.minSpeed));
    const maxSpd = Math.max(...items.map(x => x.maxSpeed));
    const xMin = Math.floor((minSpd - 10) / 5) * 5;
    const xMax = Math.ceil((maxSpd + 6) / 5) * 5;

    const chart = new root.Chart(cvs.getContext('2d'), {
      type: 'bar',
      data: {
        labels: items.map(it => `${it.code} · ${typeof root.formatName === 'function' ? root.formatName(it.name) : it.name}`),
        datasets: [{
          label: 'Speed Range (Min – Max km/h)',
          data: items.map(it => [it.minSpeed === it.maxSpeed ? +(it.minSpeed - 0.3).toFixed(1) : it.minSpeed, it.maxSpeed]),
          backgroundColor: items.map(it => it.color + 'cc'),
          borderColor: items.map(it => it.color),
          borderWidth: 1.5,
          borderSkipped: false,
          borderRadius: 4,
          barThickness: 16
        }]
      },
      plugins: [watermarkPlugin, speedLabelsPlugin],
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 250 },
        layout: { padding: { right: 148 } },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#1b1c24', titleColor: '#fff', bodyColor: '#ddd',
            borderColor: '#2e2f3d', borderWidth: 1, padding: 10,
            callbacks: {
              title: (ctxList) => {
                const it = items[ctxList[0].dataIndex];
                return it ? `${it.name} (${it.code})` : '';
              },
              label: (c) => {
                const it = items[c.dataIndex];
                if (!it) return '';
                const avgLbl = it.top5Count < 5 ? `Top ${it.top5Count}/5 Avg Speed` : 'Top 5 Avg Speed';
                return [
                  ` Peak Top Speed: ${it.maxSpeed.toFixed(1)} km/h`,
                  ` ${avgLbl}: ${it.top5AvgSpeed.toFixed(1)} km/h`,
                  ` Min Recorded Speed: ${it.minSpeed.toFixed(1)} km/h`,
                  ` Range (Max - Min): ${(it.maxSpeed - it.minSpeed).toFixed(1)} km/h`,
                  ` Delta to Fastest: ${(it.maxSpeed - items[0].maxSpeed).toFixed(1)} km/h`,
                  ` Readings: ${it.speedsCount} laps`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            min: xMin,
            max: xMax,
            grid: { color: 'rgba(255, 255, 255, 0.05)' },
            ticks: { color: '#888', font: { family: 'Inter', size: 10, weight: '600' }, callback: (v) => v + ' km/h' }
          },
          y: {
            grid: { display: false },
            ticks: { color: '#ddd', font: { family: 'Inter', size: 11, weight: '600' } }
          }
        }
      }
    });
    chart.customSpeedItems = items;
    chart.update('none');
    state.speedCharts[sessId] = chart;
  }

  function renderSessionAllCharts(sessId) {
    renderStintsChart(sessId);
    renderDegradationChart(sessId);
    renderDensityChart(sessId);
    renderTruePaceChart(sessId);
    renderSectorCharts(sessId);
    renderSpeedChart(sessId);
  }

  function renderAllTestAnalysisCharts() {
    (root.currentTestSessions || []).forEach(sess => renderSessionAllCharts(sess.id));
  }

  root.buildSessionAnalysisBlockHtml = buildSessionAnalysisBlockHtml;
  root.toggleTestSessionMinimize = toggleTestSessionMinimize;
  root.setTestDensityMode = setTestDensityMode;
  root.setTestTruePaceK = setTestTruePaceK;
  root.setTestSectorMode = setTestSectorMode;
  root.setTestSpeedMode = setTestSpeedMode;
  root.renderAllTestStintsCharts = renderAllTestAnalysisCharts;
  root.renderAllTestAnalysisCharts = renderAllTestAnalysisCharts;
})(typeof window !== 'undefined' ? window : globalThis);
