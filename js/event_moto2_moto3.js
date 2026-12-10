// Shared page logic for event_moto2.html and event_moto3.html.
// Each page defines EVENT_CLASS (id, label, apiCategory, rac2Rounds, riderStyles)
// and loads its own js/<class>_event_data.js before this file.
    const logoImg = new Image();
    logoImg.src = 'logo.png';

    const watermarkPlugin = {
      id: 'watermarkLogo',
      beforeDraw: (chart) => {
        if (!logoImg.complete || logoImg.naturalWidth === 0) return;
        const ctx = chart.ctx;
        const { chartArea } = chart;
        if (!chartArea) return;

        ctx.save();
        ctx.globalAlpha = 0.09;
        const targetWidth = Math.min(220, (chartArea.right - chartArea.left) * 0.45);
        const targetHeight = (logoImg.naturalHeight / logoImg.naturalWidth) * targetWidth;
        const x = chartArea.left + 12;
        const y = chartArea.top + 10;
        ctx.drawImage(logoImg, x, y, targetWidth, targetHeight);
        ctx.restore();
      }
    };

    logoImg.onload = () => {
      if (typeof racLapChartInstance !== 'undefined' && racLapChartInstance) {
        try { racLapChartInstance.update('none'); } catch(e) {}
      }
      if (typeof racGapChartInstance !== 'undefined' && racGapChartInstance) {
        try { racGapChartInstance.update('none'); } catch(e) {}
      }
      if (typeof sectorChartInstances !== 'undefined') {
        for (let key in sectorChartInstances) {
          if (sectorChartInstances[key]) {
            try { sectorChartInstances[key].update('none'); } catch(e) {}
          }
        }
      }
      const cur = window.CURRENT_EVENT_SHORT || (typeof gp !== 'undefined' && gp ? gp.short : null);
      if (cur) {
        if (typeof renderAllPracticeAnalysisSections === 'function') renderAllPracticeAnalysisSections(cur);
        else if (typeof renderFp1AnalysisSection === 'function') renderFp1AnalysisSection(cur);
        if (typeof renderRacLapChart === 'function') renderRacLapChart(cur);
        if (typeof renderRacGapChart === 'function') renderRacGapChart(cur);
        if (typeof renderSectorCharts === 'function') renderSectorCharts(cur);
      }
    };

    const SEASON_2026 = "e88b4e43-2209-47aa-8e83-0e0b1cedde6e";
    const CAT_CLASS = EVENT_CLASS.apiCategory;

    // Grand Prix list of the season: data/calendars/<year>.json (motogp_rounds)
    let GP_ROUNDS = [];

    const CIRCUIT_SPECS = {
      THA: { length: '4.55 km', corners: '12 (5 left &middot; 7 right)', straight: '1000 m' },
      BRA: { length: '3.84 km', corners: '12 (4 left &middot; 8 right)', straight: '1000 m' },
      USA: { length: '5.51 km', corners: '20 (11 left &middot; 9 right)', straight: '1200 m' },
      SPA: { length: '4.42 km', corners: '13 (5 left &middot; 8 right)', straight: '607 m' },
      FRA: { length: '4.19 km', corners: '14 (5 left &middot; 9 right)', straight: '674 m' },
      CAT: { length: '4.66 km', corners: '14 (6 left &middot; 8 right)', straight: '1047 m' },
      ITA: { length: '5.25 km', corners: '15 (6 left &middot; 9 right)', straight: '1141 m' },
      HUN: { length: '4.11 km', corners: '16 (6 left &middot; 10 right)', straight: '760 m' },
      CZE: { length: '5.40 km', corners: '14 (6 left &middot; 8 right)', straight: '636 m' },
      NED: { length: '4.54 km', corners: '18 (6 left &middot; 12 right)', straight: '487 m' },
      GER: { length: '3.67 km', corners: '13 (10 left &middot; 3 right)', straight: '700 m' },
      GBR: { length: '5.90 km', corners: '18 (8 left &middot; 10 right)', straight: '770 m' },
      ARA: { length: '5.08 km', corners: '17 (10 left &middot; 7 right)', straight: '968 m' },
      RSM: { length: '4.23 km', corners: '16 (6 left &middot; 10 right)', straight: '530 m' },
      AUT: { length: '4.35 km', corners: '10 (3 left &middot; 7 right)', straight: '626 m' },
      JPN: { length: '4.80 km', corners: '14 (6 left &middot; 8 right)', straight: '762 m' },
      INA: { length: '4.30 km', corners: '17 (6 left &middot; 11 right)', straight: '507 m' },
      AUS: { length: '4.45 km', corners: '12 (7 left &middot; 5 right)', straight: '900 m' },
      MAL: { length: '5.54 km', corners: '15 (5 left &middot; 10 right)', straight: '920 m' },
      QAT: { length: '5.38 km', corners: '16 (6 left &middot; 10 right)', straight: '1068 m' },
      POR: { length: '4.59 km', corners: '15 (6 left &middot; 9 right)', straight: '970 m' },
      VAL: { length: '4.01 km', corners: '14 (9 left &middot; 5 right)', straight: '876 m' },
      AME: { length: '5.51 km', corners: '20 (11 left &middot; 9 right)', straight: '1200 m' },
      ARG: { length: '4.81 km', corners: '14 (5 left &middot; 9 right)', straight: '1076 m' },
      EMI: { length: '4.23 km', corners: '16 (6 left &middot; 10 right)', straight: '530 m' },
      SLD: { length: '4.66 km', corners: '14 (6 left &middot; 8 right)', straight: '1047 m' }
    };

    

    

    

    

    const EVENT_SESSIONS = [
      { id: 'fp1', label: 'FP1', color: '#8e44ad', width: '350px' },
      { id: 'pr', label: 'PR', color: '#d35400', width: '350px' },
      { id: 'fp2', label: 'FP2', color: '#16a085', width: '350px' },
      { id: 'q1', label: 'Q1', color: '#0984e3', width: '350px' },
      { id: 'q2', label: 'Q2', color: '#6c5ce7', width: '350px' },
      { id: 'grid', label: 'Starting Grid', color: '#2980b9', width: '350px' },
      { id: 'race', label: 'Race', color: '#c0392b', width: '325px' }
    ];

    let visibleSessions = new Set(
      JSON.parse(localStorage.getItem(`overrevving_event_${EVENT_CLASS.id}_sessions`) ||
      JSON.stringify(EVENT_SESSIONS.map(s => s.id)))
    );

    function saveSessionPrefs() {
      localStorage.setItem(`overrevving_event_${EVENT_CLASS.id}_sessions`, JSON.stringify([...visibleSessions]));
    }

    function buildSidebarList() {
      const list = document.getElementById('session-list');
      if (!list) return;
      list.innerHTML = '';
      EVENT_SESSIONS.forEach(sess => {
        const active = visibleSessions.has(sess.id);
        const div = document.createElement('div');
        div.className = 'champ-toggle' + (active ? ' active' : '');
        div.dataset.id = sess.id;
        div.innerHTML = `
          <div class="champ-dot" style="background:${sess.color}"></div>
          <span class="champ-label">${sess.label}</span>
          <div class="champ-check"></div>`;
        div.onclick = () => toggleSession(sess.id, div);
        list.appendChild(div);
      });
    }

    function toggleSession(id, el) {
      if (visibleSessions.has(id)) {
        visibleSessions.delete(id);
        el.classList.remove('active');
      } else {
        visibleSessions.add(id);
        el.classList.add('active');
      }
      saveSessionPrefs();
      applySessionVisibility();
      const cur = window.CURRENT_EVENT_SHORT;
      if (cur) {
        if (typeof renderRacLapChart === 'function') renderRacLapChart(cur);
        if (typeof renderRacGapChart === 'function') renderRacGapChart(cur);
        if (typeof renderSectorCharts === 'function') renderSectorCharts(cur);
      }
    }

    function selectAllSessions() {
      EVENT_SESSIONS.forEach(s => visibleSessions.add(s.id));
      buildSidebarList();
      saveSessionPrefs();
      applySessionVisibility();
      const cur = window.CURRENT_EVENT_SHORT;
      if (cur) {
        if (typeof renderRacLapChart === 'function') renderRacLapChart(cur);
        if (typeof renderRacGapChart === 'function') renderRacGapChart(cur);
        if (typeof renderSectorCharts === 'function') renderSectorCharts(cur);
      }
    }

    function clearAllSessions() {
      visibleSessions.clear();
      buildSidebarList();
      saveSessionPrefs();
      applySessionVisibility();
      const cur = window.CURRENT_EVENT_SHORT;
      if (cur) {
        if (typeof renderRacLapChart === 'function') renderRacLapChart(cur);
        if (typeof renderRacGapChart === 'function') renderRacGapChart(cur);
        if (typeof renderSectorCharts === 'function') renderSectorCharts(cur);
      }
    }

    function applySessionVisibility() {
      EVENT_SESSIONS.forEach(sess => {
        const col = document.querySelector(`.col-card[data-session="${sess.id}"]`);
        if (col) col.style.display = visibleSessions.has(sess.id) ? '' : 'none';
      });
      const activeWidths = EVENT_SESSIONS.filter(s => visibleSessions.has(s.id)).map(s => s.width);
      const gridEl = document.querySelector('.grid-event-col');
      if (gridEl) {
        gridEl.style.gridTemplateColumns = activeWidths.length ? activeWidths.join(' ') : '350px';
      }
    }

    function toggleSidebar() {
      const sb = document.getElementById('sidebar');
      const sbo = document.getElementById('sidebar-overlay');
      if (sb) sb.classList.toggle('open');
      if (sbo) sbo.classList.toggle('open');
    }

    const LINE_COLORS = [
      '#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6',
      '#e67e22', '#1abc9c', '#e84393', '#00cec9', '#fdcb6e',
      '#6c5ce7', '#d63031', '#00b894', '#e17055', '#0984e3'
    ];

    const RIDER_STYLES = EVENT_CLASS.riderStyles;

    let racLapChartInstance = null;
    let racGapChartInstance = null;
    let racPaceChartInstance = null;
    let racDensityChartInstance = null;

    const raceBoundariesPlugin = {
      id: 'raceBoundaries',
      beforeDraw: (chart) => {
        const info = chart.raceBoundariesInfo;
        if (!info || !info.totalLaps || info.totalLaps < 4) return;
        const { ctx, chartArea, scales: { x } } = chart;
        if (!x || !chartArea) return;

        const p1End = info.part1EndLap;
        const p2End = info.part2EndLap;
        if (!p1End || !p2End || p1End <= 1) return;

        // Start of pace (between L1 and L2)
        const xStart = (x.getPixelForValue(0) + x.getPixelForValue(1)) / 2;
        // Boundary between 1/3 and 2/3 (between p1End and p1End+1)
        const xCut1 = (x.getPixelForValue(p1End - 1) + x.getPixelForValue(p1End)) / 2;
        // Boundary between 2/3 and 3/3 (between p2End and p2End+1)
        const xCut2 = (x.getPixelForValue(p2End - 1) + x.getPixelForValue(p2End)) / 2;
        const xEnd = chartArea.right;

        ctx.save();
        // Subtle background tint for alternating race parts
        ctx.fillStyle = 'rgba(255, 255, 255, 0.012)';
        ctx.fillRect(xStart, chartArea.top, xCut1 - xStart, chartArea.bottom - chartArea.top);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.038)';
        ctx.fillRect(xCut1, chartArea.top, xCut2 - xCut1, chartArea.bottom - chartArea.top);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.012)';
        ctx.fillRect(xCut2, chartArea.top, xEnd - xCut2, chartArea.bottom - chartArea.top);

        // Vertical boundary lines
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        [xStart, xCut1, xCut2].forEach(xp => {
          ctx.beginPath();
          ctx.moveTo(xp, chartArea.top);
          ctx.lineTo(xp, chartArea.bottom);
          ctx.stroke();
        });
        ctx.restore();
      },
      afterDatasetsDraw: (chart) => {
        const info = chart.raceBoundariesInfo;
        if (!info || !info.totalLaps || info.totalLaps < 4) return;
        const { ctx, chartArea, scales: { x } } = chart;
        if (!x || !chartArea) return;

        const p1End = info.part1EndLap;
        const p2End = info.part2EndLap;
        if (!p1End || !p2End || p1End <= 1) return;

        const xStart = (x.getPixelForValue(0) + x.getPixelForValue(1)) / 2;
        const xCut1 = (x.getPixelForValue(p1End - 1) + x.getPixelForValue(p1End)) / 2;
        const xCut2 = (x.getPixelForValue(p2End - 1) + x.getPixelForValue(p2End)) / 2;
        const xEnd = chartArea.right;

        // Bottom stint labels (where indicated by user)
        const labelY = chartArea.bottom - 13;
        const stints = [
          { text: '1/3 race', x: (xStart + xCut1) / 2 },
          { text: '2/3 race', x: (xCut1 + xCut2) / 2 },
          { text: '3/3 race', x: (xCut2 + xEnd) / 2 }
        ];

        stints.forEach(st => {
          ctx.save();
          ctx.font = '600 10.5px Inter, sans-serif';
          const textW = ctx.measureText(st.text).width;
          const bgW = textW + 14;
          const bgH = 18;

          ctx.fillStyle = 'rgba(20, 24, 33, 0.85)';
          if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(st.x - bgW / 2, labelY - bgH / 2, bgW, bgH, 4);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
            ctx.lineWidth = 1;
            ctx.stroke();
          } else {
            ctx.fillRect(st.x - bgW / 2, labelY - bgH / 2, bgW, bgH);
          }

          ctx.fillStyle = '#b0b8c4';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(st.text, st.x, labelY);
          ctx.restore();
        });
      }
    };
    let sectorChartInstances = {};

    function extractLapTimeSec(lapObj) {
      if (!lapObj) return null;
      if (typeof lapObj.t1 === 'number' && typeof lapObj.t2 === 'number' && typeof lapObj.t3 === 'number' && typeof lapObj.t4 === 'number') {
        const sum = lapObj.t1 + lapObj.t2 + lapObj.t3 + lapObj.t4;
        if (sum > 0) return Math.round(sum * 1000) / 1000;
      }
      if (lapObj.time) {
        const m = String(lapObj.time).trim().match(/(?:(\d+)[':])?(\d+)\.(\d+)/);
        if (m) {
          const mins = m[1] ? parseInt(m[1], 10) : 0;
          const secs = parseInt(m[2], 10);
          const ms = parseFloat('0.' + m[3]);
          return Math.round((mins * 60 + secs + ms) * 1000) / 1000;
        }
      }
      return null;
    }

    function renderSingleLapChart(sessionKey, canvasId, currentGpShort, activeFavRiders) {
      const canvasEl = document.getElementById(canvasId);
      if (!canvasEl) return;

      const sessionData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
      if (!sessionData || !sessionData.riders || sessionData.totalLaps === 0) {
        return;
      }

      const chartFavRiders = activeFavRiders.filter(r => {
        return !!sessionData.riders[r] || Object.keys(sessionData.riders).some(k => k.toLowerCase() === r.toLowerCase());
      });
      if (chartFavRiders.length === 0) return;

      let totalLaps = sessionData.totalLaps;
      let actualMaxLap = 0;
      for (let rk in sessionData.riders) {
        const rArr = sessionData.riders[rk] || [];
        for (let li = rArr.length - 1; li >= 0; li--) {
          if (rArr[li] !== null && rArr[li] !== undefined) {
            if (li + 1 > actualMaxLap) actualMaxLap = li + 1;
            break;
          }
        }
      }
      if (actualMaxLap > 0 && actualMaxLap < totalLaps) totalLaps = actualMaxLap;
      const labels = [];
      for (let i = 1; i <= totalLaps; i++) {
        labels.push('L' + i);
      }

      let totalRidersInSession = 27;
      for (let rName in sessionData.riders) {
        (sessionData.riders[rName] || []).forEach(p => {
          if (p && p > totalRidersInSession) totalRidersInSession = p;
        });
      }

      let maxSelectedPos = 1;
      const datasets = chartFavRiders.map((rName, idx) => {
        const normKey = Object.keys(sessionData.riders).find(k => k.toLowerCase() === rName.toLowerCase()) || rName;
        const posData = (sessionData.riders[normKey] || []).slice(0, totalLaps);
        posData.forEach(p => {
          if (p && p > maxSelectedPos) maxSelectedPos = p;
        });

        const style = RIDER_STYLES[rName] || {};
        const color = style.color || (typeof LINE_COLORS !== 'undefined' ? LINE_COLORS[idx % LINE_COLORS.length] : ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6'][idx % 5]);

        const ds = {
          label: formatName(rName),
          data: posData,
          borderColor: color,
          backgroundColor: color + '15',
          borderWidth: 3,
          tension: 0,
          pointRadius: 4,
          pointHoverRadius: 7,
          fill: false,
          spanGaps: false
        };

        if (style.borderDash) {
          ds.borderDash = style.borderDash;
        }
        return ds;
      });

      let maxPosToShow = maxSelectedPos + 1;
      if (maxPosToShow > totalRidersInSession) {
        maxPosToShow = totalRidersInSession;
      }
      if (maxPosToShow < 2) {
        maxPosToShow = 2;
      }

      if (racLapChartInstance) {
        try { racLapChartInstance.destroy(); } catch(e) {}
        racLapChartInstance = null;
      }

      const ctx = canvasEl.getContext('2d');
      racLapChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
          labels: labels,
          datasets: datasets
        },
        plugins: [watermarkPlugin, raceBoundariesPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 300 },
          interaction: {
            mode: 'index',
            intersect: false
          },
          plugins: {
            legend: {
              display: true,
              position: 'top',
              labels: {
                color: '#ccc',
                font: { family: 'Inter', size: 12 },
                boxWidth: 24,
                padding: 16
              }
            },
            tooltip: {
              backgroundColor: '#1e1e22',
              titleColor: '#fff',
              bodyColor: '#ddd',
              borderColor: '#3a3a42',
              borderWidth: 1,
              padding: 10,
              callbacks: {
                label: function(context) {
                  if (context.parsed.y === null || isNaN(context.parsed.y)) {
                    return ' ' + context.dataset.label + ': OUT';
                  }
                  return ' ' + context.dataset.label + ': P' + context.parsed.y;
                }
              }
            }
          },
          layout: {
            padding: {
              top: 10,
              bottom: 6,
              left: 4,
              right: 12
            }
          },
          scales: {
            x: {
              grid: { color: 'rgba(255, 255, 255, 0.06)' },
              ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' } }
            },
            y: {
              reverse: true,
              min: 1 - Math.min(0.5, Math.max(0.12, (maxPosToShow - 1) * 0.04)),
              max: maxPosToShow + Math.min(0.5, Math.max(0.12, (maxPosToShow - 1) * 0.04)),
              afterBuildTicks: function(axis) {
                const tickVals = [];
                for (let i = 1; i <= maxPosToShow; i++) {
                  tickVals.push(i);
                }
                axis.ticks = tickVals.map(v => ({ value: v }));
              },
              grid: { color: 'rgba(255, 255, 255, 0.06)' },
              ticks: {
                autoSkip: false,
                color: '#999',
                font: { family: 'Inter', size: 11, weight: '600' },
                callback: function(val) {
                  return 'P' + val;
                }
              }
            }
          }
        }
      });

      const availLaps = [];
      for (let i = 2; i <= totalLaps; i++) availLaps.push(i);
      const cut1 = Math.round(availLaps.length / 3);
      const cut2 = Math.round((2 * availLaps.length) / 3);
      racLapChartInstance.raceBoundariesInfo = {
        totalLaps: totalLaps,
        part1EndLap: availLaps[cut1 - 1],
        part2EndLap: availLaps[cut2 - 1]
      };
    }

    function renderSingleGapChart(sessionKey, canvasId, currentGpShort, activeFavRiders) {
      const canvasEl = document.getElementById(canvasId);
      if (!canvasEl) return;

      const rawLapsData = (typeof EVENT_LAPS_DATA !== 'undefined') ? EVENT_LAPS_DATA[currentGpShort] : null;
      if (!rawLapsData || Object.keys(rawLapsData).length === 0) {
        return;
      }

      const chartFavRiders = activeFavRiders.filter(r => {
        return !!rawLapsData[r] || Object.keys(rawLapsData).some(k => k.toLowerCase() === r.toLowerCase());
      });
      if (chartFavRiders.length === 0) return;

      let maxLaps = 0;
      for (let r in rawLapsData) {
        const laps = rawLapsData[r];
        if (Array.isArray(laps)) {
          laps.forEach((l, idx) => {
            const lapNum = (l && typeof l.lap === 'number') ? l.lap : (idx + 1);
            if (lapNum > maxLaps) maxLaps = lapNum;
          });
        }
      }

      const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
      if (sessionLapData && sessionLapData.totalLaps > maxLaps) {
        maxLaps = sessionLapData.totalLaps;
      }

      if (maxLaps === 0) return;

      const allCumTimes = {};
      for (let r in rawLapsData) {
        const laps = rawLapsData[r] || [];
        let cum = 0;
        let isRiderActive = true;
        const arr = [];
        for (let lapNum = 1; lapNum <= maxLaps; lapNum++) {
          let lMatch = laps.find(l => l && l.lap === lapNum);
          if (!lMatch && laps[lapNum - 1] && laps[lapNum - 1].lap == null) lMatch = laps[lapNum - 1];
          const sec = extractLapTimeSec(lMatch);
          if (sec !== null && sec > 0 && isRiderActive) {
            cum += sec;
            arr.push(Math.round(cum * 1000) / 1000);
          } else {
            isRiderActive = false;
            arr.push(null);
          }
        }
        allCumTimes[r] = arr;
      }

      const leaderCumPerLap = [];
      for (let lapIdx = 0; lapIdx < maxLaps; lapIdx++) {
        let minCum = Infinity;
        for (let r in allCumTimes) {
          const c = allCumTimes[r][lapIdx];
          if (c !== null && c > 0 && c < minCum) {
            minCum = c;
          }
        }
        leaderCumPerLap.push(minCum < Infinity ? minCum : null);
      }

      const labels = [];
      for (let i = 1; i <= maxLaps; i++) {
        labels.push('L' + i);
      }

      const GAP_OUTLIER_THRESHOLD = 40;
      let maxGapFound = 0;
      let maxRawGapFound = 0;
      const datasets = chartFavRiders.map((rName, idx) => {
        const normKey = Object.keys(allCumTimes).find(k => k.toLowerCase() === rName.toLowerCase()) || rName;
        const riderCum = allCumTimes[normKey] || [];
        const gaps = [];
        for (let lapIdx = 0; lapIdx < maxLaps; lapIdx++) {
          const c = riderCum[lapIdx];
          const lead = leaderCumPerLap[lapIdx];
          if (c !== null && lead !== null) {
            const gap = Math.max(0, Math.round((c - lead) * 1000) / 1000);
            gaps.push(gap);
            if (gap > maxRawGapFound) maxRawGapFound = gap;
            if (gap <= GAP_OUTLIER_THRESHOLD && gap > maxGapFound) {
              maxGapFound = gap;
            }
          } else {
            gaps.push(null);
          }
        }

        const style = RIDER_STYLES[rName] || {};
        const color = style.color || (typeof LINE_COLORS !== 'undefined' ? LINE_COLORS[idx % LINE_COLORS.length] : ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6'][idx % 5]);

        const ds = {
          label: formatName(rName),
          data: gaps,
          borderColor: color,
          backgroundColor: color + '15',
          borderWidth: 3,
          tension: 0,
          pointRadius: 4,
          pointHoverRadius: 7,
          fill: false,
          spanGaps: false
        };

        if (style.borderDash) {
          ds.borderDash = style.borderDash;
        }
        return ds;
      });

      if (racGapChartInstance) {
        try { racGapChartInstance.destroy(); } catch(e) {}
        racGapChartInstance = null;
      }

      const effectiveMaxGap = maxGapFound > 0 ? maxGapFound : Math.min(maxRawGapFound, GAP_OUTLIER_THRESHOLD);
      let yAxisMax = Math.min(GAP_OUTLIER_THRESHOLD, Math.ceil(effectiveMaxGap + 1));
      if (yAxisMax < 1) yAxisMax = 1;
      const yAxisHeadroom = Math.max(0.08, Math.round(yAxisMax * 0.04 * 100) / 100);
      const yAxisBottom = yAxisMax + Math.max(0.15, Math.round(yAxisMax * 0.04 * 100) / 100);

      const ctx = canvasEl.getContext('2d');
      racGapChartInstance = new Chart(ctx, {
        type: 'line',
        data: {
          labels: labels,
          datasets: datasets
        },
        plugins: [watermarkPlugin, raceBoundariesPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 300 },
          interaction: {
            mode: 'index',
            intersect: false
          },
          plugins: {
            legend: {
              display: true,
              position: 'top',
              labels: {
                color: '#ccc',
                font: { family: 'Inter', size: 12 },
                boxWidth: 24,
                padding: 16
              }
            },
            tooltip: {
              backgroundColor: '#1e1e22',
              titleColor: '#fff',
              bodyColor: '#ddd',
              borderColor: '#3a3a42',
              borderWidth: 1,
              padding: 10,
              callbacks: {
                label: function(context) {
                  if (context.parsed.y === null || isNaN(context.parsed.y)) {
                    return ' ' + context.dataset.label + ': OUT';
                  }
                  if (context.parsed.y === 0) {
                    return ' ' + context.dataset.label + ': LEAD (0.000s)';
                  }
                  return ' ' + context.dataset.label + ': +' + context.parsed.y.toFixed(3) + 's';
                }
              }
            }
          },
          layout: {
            padding: {
              top: 10,
              bottom: 6,
              left: 4,
              right: 12
            }
          },
          scales: {
            x: {
              grid: { color: 'rgba(255, 255, 255, 0.06)' },
              ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' } }
            },
            y: {
              reverse: true,
              min: -yAxisHeadroom,
              max: yAxisBottom,
              afterBuildTicks: function(axis) {
                axis.ticks = axis.ticks.filter(t => t.value >= 0);
                if (!axis.ticks.some(t => t.value === 0)) {
                  axis.ticks.unshift({ value: 0 });
                }
              },
              grid: {
                color: function(c) {
                  if (c.tick && c.tick.value === 0) return 'rgba(46, 204, 113, 0.35)';
                  return 'rgba(255, 255, 255, 0.06)';
                }
              },
              ticks: {
                color: function(c) {
                  if (c.tick && c.tick.value === 0) return '#2ecc71';
                  return '#999';
                },
                font: { family: 'Inter', size: 11, weight: '600' },
                callback: function(val) {
                  if (val === 0) return 'LEAD';
                  if (val > 0) return '+' + val + 's';
                  return '';
                }
              }
            }
          }
        }
      });

      const availGapLaps = [];
      for (let i = 2; i <= maxLaps; i++) availGapLaps.push(i);
      const cutGap1 = Math.round(availGapLaps.length / 3);
      const cutGap2 = Math.round((2 * availGapLaps.length) / 3);
      racGapChartInstance.raceBoundariesInfo = {
        totalLaps: maxLaps,
        part1EndLap: availGapLaps[cutGap1 - 1],
        part2EndLap: availGapLaps[cutGap2 - 1]
      };
    }


    const paceBarBorderPlugin = {
      id: 'paceBarBorder',
      afterDatasetsDraw: (chart) => {
        const ctx = chart.ctx;
        chart.data.datasets.forEach((dataset, dIdx) => {
          const meta = chart.getDatasetMeta(dIdx);
          if (!meta || !meta.data || meta.hidden) return;
          const style = dataset.riderStyle || {};
          const color = style.color || '#3498db';
          const borderDash = style.borderDash || [];

          meta.data.forEach((bar, idx) => {
            if (!bar || bar.skip || isNaN(bar.x) || isNaN(bar.y) || isNaN(bar.base)) return;
            const val = dataset.data[idx];
            if (val === null || isNaN(val)) return;

            const left = bar.x - bar.width / 2;
            const top = Math.min(bar.y, bar.base);
            const height = Math.abs(bar.y - bar.base);
            const width = bar.width;

            if (width <= 0) return;

            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.8;

            if (borderDash && borderDash.length) {
              ctx.setLineDash(borderDash);
            } else {
              ctx.setLineDash([]);
            }

            if (height < 1.5) {
              ctx.beginPath();
              ctx.moveTo(left, bar.base);
              ctx.lineTo(left + width, bar.base);
              ctx.stroke();
            } else {
              if (ctx.roundRect) {
                ctx.beginPath();
                ctx.roundRect(left, top, width, height, 3);
                ctx.stroke();
              } else {
                ctx.strokeRect(left, top, width, height);
              }
            }

            if (width >= 16) {
              ctx.save();
              ctx.setLineDash([]);
              ctx.fillStyle = '#ffffff';
              ctx.font = '600 9.5px Inter, sans-serif';
              ctx.textAlign = 'center';
              let valStr;
              if (width >= 26) {
                valStr = val === 0 ? '0.000s' : (val > 0 ? '+' + val.toFixed(3) + 's' : val.toFixed(3) + 's');
              } else {
                valStr = val === 0 ? '0.00s' : (val > 0 ? '+' + val.toFixed(2) + 's' : val.toFixed(2) + 's');
              }
              let textY = val >= 0 ? (top - 4) : (top + height + 11);
              if (textY < chart.chartArea.top + 10) {
                textY = Math.min(top + 11, bar.base - 4);
              }
              ctx.fillText(valStr, bar.x, textY);
              ctx.restore();
            }

            ctx.restore();
          });
        });
      }
    };

    function formatLapTime(sec) {
      if (sec === null || isNaN(sec)) return '-';
      const mins = Math.floor(sec / 60);
      const remSec = (sec % 60).toFixed(3);
      const remSecStr = (sec % 60) < 10 ? '0' + remSec : remSec;
      return mins > 0 ? (mins + "'" + remSecStr) : (remSecStr + 's');
    }

    function findResultInList(rName, list) {
      if (!list || !list.length) return null;
      const target = rName.toLowerCase().trim();
      for (let item of list) {
        const raw = item.rider ? (typeof item.rider === 'string' ? item.rider : (item.rider.full_name || item.name)) : (item.name || '');
        if (raw && raw.toLowerCase().trim() === target) return item;
      }
      const normTarget = target.normalize("NFD").replace(/[̀-ͯ]/g, "");
      for (let item of list) {
        const raw = item.rider ? (typeof item.rider === 'string' ? item.rider : (item.rider.full_name || item.name)) : (item.name || '');
        if (raw && raw.toLowerCase().trim().normalize("NFD").replace(/[̀-ͯ]/g, "") === normTarget) return item;
      }
      const parts = target.split(' ');
      const lastName = parts[parts.length - 1];
      if (lastName.length > 2) {
        for (let item of list) {
          const raw = item.rider ? (typeof item.rider === 'string' ? item.rider : (item.rider.full_name || item.name)) : (item.name || '');
          if (raw && raw.toLowerCase().includes(lastName)) return item;
        }
      }
      return null;
    }

    function getSessionWinner(sessionKey, rawLapsData, currentGpShort) {
      const results = (typeof window !== 'undefined' && window.CURRENT_RACE_RESULTS && window.CURRENT_RACE_RESULTS.length)
        ? window.CURRENT_RACE_RESULTS
        : ((typeof STATIC_EVENT_DATA !== 'undefined' && currentGpShort && STATIC_EVENT_DATA[currentGpShort] && STATIC_EVENT_DATA[currentGpShort].race) || []);
      if (results && results.length) {
        for (let item of results) {
          const isDNF = item.pos === 'NC' || item.status === 'OUTSTND' || item.position === null || item.status === 'NOTFINISHFIRST';
          const pos = item.pos || item.position;
          if (!isDNF && (pos === 1 || pos === '1' || results.indexOf(item) === 0)) {
            const raw = item.rider ? (typeof item.rider === 'string' ? item.rider : (item.rider.full_name || item.name)) : (item.name || '');
            for (let r in rawLapsData) {
              if (r.toLowerCase().trim() === raw.toLowerCase().trim()) return r;
              if (r.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase() === raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()) return r;
            }
          }
        }
      }
      const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
      if (sessionLapData && sessionLapData.riders && sessionLapData.totalLaps > 0) {
        const lastLapIdx = sessionLapData.totalLaps - 1;
        for (let r in sessionLapData.riders) {
          if (sessionLapData.riders[r][lastLapIdx] === 1) return r;
        }
      }
      return Object.keys(rawLapsData)[0];
    }

    function getRiderRankAndPos(rName, sessionKey, rawLapsData, currentGpShort) {
      const results = (typeof window !== 'undefined' && window.CURRENT_RACE_RESULTS && window.CURRENT_RACE_RESULTS.length)
        ? window.CURRENT_RACE_RESULTS
        : ((typeof STATIC_EVENT_DATA !== 'undefined' && currentGpShort && STATIC_EVENT_DATA[currentGpShort] && STATIC_EVENT_DATA[currentGpShort].race) || []);
      const resItem = findResultInList(rName, results);
      if (resItem) {
        const isDNF = resItem.pos === 'NC' || resItem.status === 'OUTSTND' || resItem.position === null || resItem.status === 'NOTFINISHFIRST';
        const posNum = parseInt(resItem.pos || resItem.position || (results.indexOf(resItem) + 1), 10);
        if (isDNF) {
          return { rank: 1000 + results.indexOf(resItem), posLabel: 'DNF' };
        }
        const finalPos = isNaN(posNum) ? (results.indexOf(resItem) + 1) : posNum;
        return { rank: finalPos, posLabel: 'P' + finalPos };
      }
      const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
      if (sessionLapData && sessionLapData.riders && sessionLapData.riders[rName]) {
        const lastPos = sessionLapData.riders[rName][sessionLapData.totalLaps - 1];
        if (typeof lastPos === 'number') {
          return { rank: lastPos, posLabel: 'P' + lastPos };
        }
      }
      return { rank: 999, posLabel: 'P?' };
    }

    function renderPaceSection(sessionKey, currentGpShort, passedFavRiders) {
      if (!currentGpShort) currentGpShort = (window.CURRENT_EVENT_SHORT || (typeof gp !== 'undefined' && gp ? gp.short : 'THA'));
      const cardEl = document.getElementById('rac-pace-card');
      const gridEl = document.getElementById('rac-progression-grid');
      const canvasEl = document.getElementById('chart-rac-pace');
      if (!cardEl || !canvasEl) return;

      const rawLapsData = (typeof EVENT_LAPS_DATA !== 'undefined') ? EVENT_LAPS_DATA[currentGpShort] : null;

      if (!rawLapsData || Object.keys(rawLapsData).length === 0) {
        cardEl.style.display = 'none';
        if (gridEl) gridEl.classList.add('no-pace');
        return;
      }

      const allRiderNames = Object.keys(rawLapsData);
      let activeFavRiders = allRiderNames.filter(r => isRiderFavorite(r));
      if (activeFavRiders.length === 0 && passedFavRiders && passedFavRiders.length > 0) {
        activeFavRiders = passedFavRiders.filter(r => allRiderNames.includes(r) || allRiderNames.some(k => k.toLowerCase() === r.toLowerCase()));
      }

      if (activeFavRiders.length === 0) {
        cardEl.style.display = 'none';
        if (gridEl) gridEl.classList.add('no-pace');
        return;
      }

      let totalLaps = 0;
      allRiderNames.forEach(r => {
        (rawLapsData[r] || []).forEach((l, idx) => {
          const lapNum = (l && typeof l.lap === 'number') ? l.lap : (idx + 1);
          if (lapNum > totalLaps) totalLaps = lapNum;
        });
      });
      const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
      if (sessionLapData && sessionLapData.totalLaps > totalLaps) {
        totalLaps = sessionLapData.totalLaps;
      }

      if (totalLaps < 4) {
        cardEl.style.display = 'none';
        if (gridEl) gridEl.classList.add('no-pace');
        return;
      }

      cardEl.style.display = '';
      if (gridEl) gridEl.classList.remove('no-pace');

      const availableLaps = [];
      for (let i = 2; i <= totalLaps; i++) availableLaps.push(i);
      const totalAvail = availableLaps.length;
      const cut1 = Math.round(totalAvail / 3);
      const cut2 = Math.round((2 * totalAvail) / 3);
      const partsLaps = [
        availableLaps.slice(0, cut1),
        availableLaps.slice(cut1, cut2),
        availableLaps.slice(cut2)
      ];

      const badgeEl = document.getElementById('rac-pace-badge');
      if (badgeEl && availableLaps.length) {
        badgeEl.textContent = 'L' + availableLaps[0] + ' - L' + availableLaps[availableLaps.length - 1] + ' · Excludes Lap 1';
      }

      const lapMinTime = {};
      for (let i = 2; i <= totalLaps; i++) {
        let minT = Infinity;
        allRiderNames.forEach(r => {
          const laps = rawLapsData[r] || [];
          let l = laps.find(x => x && x.lap === i);
          if (!l && laps[i - 1] && laps[i - 1].lap == null) l = laps[i - 1];
          const s = extractLapTimeSec(l);
          if (s !== null && s > 0 && s < minT) minT = s;
        });
        lapMinTime[i] = minT;
      }

      function getRiderStintAvg(riderName, stintLaps) {
        const laps = rawLapsData[riderName] || [];
        const validSecs = [];
        stintLaps.forEach(lapNum => {
          let l = laps.find(x => x && x.lap === lapNum);
          if (!l && laps[lapNum - 1] && laps[lapNum - 1].lap == null) l = laps[lapNum - 1];
          const sec = extractLapTimeSec(l);
          const minT = lapMinTime[lapNum];
          const maxAllowed = (minT && minT < Infinity) ? (minT * 1.25) : 300;
          if (sec !== null && sec > 0 && sec <= maxAllowed) {
            validSecs.push(sec);
          }
        });
        if (validSecs.length === 0) return null;
        return validSecs.reduce((a, b) => a + b, 0) / validSecs.length;
      }

      const allStintAvgs = {};
      allRiderNames.forEach(r => {
        allStintAvgs[r] = [
          getRiderStintAvg(r, partsLaps[0]),
          getRiderStintAvg(r, partsLaps[1]),
          getRiderStintAvg(r, partsLaps[2])
        ];
      });

      const winnerName = getSessionWinner(sessionKey, rawLapsData, currentGpShort);
      const winnerAvgs = allStintAvgs[winnerName] || [null, null, null];
      for (let p = 0; p < 3; p++) {
        if (winnerAvgs[p] === null) {
          let bestAvg = Infinity;
          allRiderNames.forEach(r => {
            const a = allStintAvgs[r][p];
            if (a !== null && a < bestAvg) bestAvg = a;
          });
          winnerAvgs[p] = bestAvg < Infinity ? bestAvg : 90;
        }
      }

      const activeFavObjects = activeFavRiders.map(rName => {
        const info = getRiderRankAndPos(rName, sessionKey, rawLapsData, currentGpShort);
        return {
          name: rName,
          rank: info.rank,
          posLabel: info.posLabel
        };
      });
      activeFavObjects.sort((a, b) => a.rank - b.rank);

      let globalMin = 0;
      let globalMax = 0;
      for (let p = 0; p < 3; p++) {
        const wAvg = winnerAvgs[p];
        activeFavObjects.forEach(r => {
          const avg = allStintAvgs[r.name][p];
          if (avg !== null && wAvg !== null) {
            const delta = avg - wAvg;
            if (delta < globalMin) globalMin = delta;
            if (delta > globalMax) globalMax = delta;
          }
        });
      }
      const yMin = globalMin < 0 ? (Math.floor((globalMin - 0.15) * 10) / 10) : 0;
      const yMax = Math.max(0.5, Math.ceil((globalMax + 0.25) * 10) / 10);

      // Stint labels on the shared X axis
      const xLabels = [
        ['1/3 race', 'L' + partsLaps[0][0] + ' - L' + partsLaps[0][partsLaps[0].length - 1]],
        ['2/3 race', 'L' + partsLaps[1][0] + ' - L' + partsLaps[1][partsLaps[1].length - 1]],
        ['3/3 race', 'L' + partsLaps[2][0] + ' - L' + partsLaps[2][partsLaps[2].length - 1]]
      ];

      // Grouped bars: each Rider is a Dataset across the 3 stints
      const datasets = activeFavObjects.map((r, idx) => {
        const style = RIDER_STYLES[r.name] || {};
        const color = style.color || ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6'][idx % 5];
        const borderDash = style.borderDash || [];
        const riderStyle = { color, borderDash, rName: r.name, posLabel: r.posLabel };

        const riderDeltas = [0, 1, 2].map(p => {
          const wAvg = winnerAvgs[p];
          const avg = allStintAvgs[r.name][p];
          if (avg !== null && wAvg !== null) {
            return Math.round((avg - wAvg) * 1000) / 1000;
          }
          return null;
        });

        const riderAvgs = [0, 1, 2].map(p => allStintAvgs[r.name][p]);

        return {
          label: r.posLabel + ' ' + formatName(r.name),
          data: riderDeltas,
          backgroundColor: color + '99',
          borderColor: color,
          borderWidth: 0,
          borderRadius: 4,
          categoryPercentage: 0.82,
          barPercentage: 0.90,
          riderStyle: riderStyle,
          rawAverages: riderAvgs,
          winnerAvgs: winnerAvgs
        };
      });

      if (racPaceChartInstance) {
        try { racPaceChartInstance.destroy(); } catch(e) {}
        racPaceChartInstance = null;
      }

      const ctx = canvasEl.getContext('2d');
      const chartInst = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: xLabels,
          datasets: datasets
        },
        plugins: [watermarkPlugin, paceBarBorderPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 300 },
          plugins: {
            legend: {
              display: true,
              position: 'top',
              labels: {
                color: '#ddd',
                font: { size: 11, family: 'Inter' },
                boxWidth: 12,
                padding: 10,
                generateLabels: function(chart) {
                  return chart.data.datasets.map((ds, idx) => {
                    const style = ds.riderStyle || {};
                    const hasDash = style.borderDash && style.borderDash.length > 0;
                    return {
                      text: ds.label,
                      fillStyle: style.color ? (style.color + 'aa') : '#3498db',
                      strokeStyle: style.color || '#3498db',
                      lineWidth: 1.5,
                      lineDash: hasDash ? [3, 2] : [],
                      fontColor: '#ddd',
                      hidden: !chart.isDatasetVisible(idx),
                      datasetIndex: idx
                    };
                  });
                }
              }
            },
            tooltip: {
              backgroundColor: '#1e1e22',
              titleColor: '#fff',
              bodyColor: '#ddd',
              borderColor: '#3a3a42',
              borderWidth: 1,
              padding: 10,
              callbacks: {
                title: function(items) {
                  if (!items.length) return '';
                  const item = items[0];
                  const stintIdx = item.dataIndex;
                  const stintNames = ['1/3 race', '2/3 race', '3/3 race'];
                  const lapsStr = partsLaps[stintIdx] ? (' (L' + partsLaps[stintIdx][0] + ' - L' + partsLaps[stintIdx][partsLaps[stintIdx].length - 1] + ')') : '';
                  return item.dataset.label + ' · ' + stintNames[stintIdx] + lapsStr;
                },
                label: function(context) {
                  const val = context.parsed.y;
                  if (val === null || isNaN(val)) return ' DNF / No laps completed';
                  const ds = context.dataset;
                  const rAvg = ds.rawAverages ? ds.rawAverages[context.dataIndex] : null;
                  const sign = val > 0 ? '+' : '';
                  const valStr = val === 0 ? '0.000s (Winner ref.)' : (sign + val.toFixed(3) + 's');
                  let text = ' Pace delta: ' + valStr;
                  if (rAvg !== null) {
                    text += ' (Pace: ' + formatLapTime(rAvg) + ')';
                  }
                  return text;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { color: 'rgba(255, 255, 255, 0.08)' },
              ticks: {
                color: '#ccc',
                font: { family: 'Inter', size: 11, weight: '700' }
              }
            },
            y: {
              min: yMin,
              max: yMax,
              grid: {
                color: function(c) {
                  if (c.tick && c.tick.value === 0) return 'rgba(46, 204, 113, 0.4)';
                  return 'rgba(255, 255, 255, 0.06)';
                }
              },
              ticks: {
                color: function(c) {
                  if (c.tick && c.tick.value === 0) return '#2ecc71';
                  return '#999';
                },
                font: { family: 'Inter', size: 11, weight: '600' },
                callback: function(val) {
                  if (val === 0) return '0.000s';
                  if (val > 0) return '+' + val.toFixed(2) + 's';
                  return val.toFixed(2) + 's';
                }
              }
            }
          }
        }
      });

      racPaceChartInstance = chartInst;
    }

    const densityTicksPlugin = {
      id: 'densityTicks',
      afterDatasetsDraw: (chart) => {
        const ctx = chart.ctx;
        const meta = chart.getDatasetMeta(0);
        if (!meta || !meta.data) return;
        const yAxis = chart.scales.y;
        const ridersList = chart.densityRidersData || [];

        meta.data.forEach((bar, idx) => {
          if (!bar || bar.skip || isNaN(bar.x)) return;
          const r = ridersList[idx];
          if (!r || !r.laps || !r.laps.length) return;

          const left = bar.x - bar.width / 2;
          const right = bar.x + bar.width / 2;
          const width = bar.width;
          const top = Math.min(bar.y, bar.base);
          const height = Math.abs(bar.y - bar.base);

          if (width <= 0) return;

          // 1. Draw custom border around the bar matching rider style
          ctx.save();
          ctx.strokeStyle = r.color;
          ctx.lineWidth = 1.8;
          if (r.borderDash && r.borderDash.length) {
            ctx.setLineDash(r.borderDash);
          } else {
            ctx.setLineDash([]);
          }

          if (height < 1.5) {
            ctx.beginPath();
            ctx.moveTo(left, bar.base);
            ctx.lineTo(right, bar.base);
            ctx.stroke();
          } else {
            if (ctx.roundRect) {
              ctx.beginPath();
              ctx.roundRect(left, top, width, height, 4);
              ctx.stroke();
            } else {
              ctx.strokeRect(left, top, width, height);
            }
          }
          ctx.restore();

          // 2. Draw density ticks in rider's assigned color, continuous (solid) line
          ctx.save();
          ctx.setLineDash([]);
          ctx.strokeStyle = r.color;
          ctx.globalAlpha = 0.85;
          ctx.lineWidth = 1.4;
          r.laps.forEach(lObj => {
            const lTime = lObj.time;
            const yTick = yAxis.getPixelForValue(lTime);
            if (yTick >= chart.chartArea.top && yTick <= chart.chartArea.bottom) {
              ctx.beginPath();
              ctx.moveTo(left + 2, yTick);
              ctx.lineTo(right - 2, yTick);
              ctx.stroke();
            }
          });
          ctx.restore();

          // 3. Draw GIRO MEDIO (Average Lap) line and label visible in the bar at exact height
          const yAvg = yAxis.getPixelForValue(r.avg);
          if (yAvg >= chart.chartArea.top && yAvg <= chart.chartArea.bottom) {
            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
            ctx.shadowBlur = 4;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(left - 3, yAvg);
            ctx.lineTo(right + 3, yAvg);
            ctx.stroke();

            if (width >= 24) {
              const avgText = formatLapTime(r.avg);
              ctx.font = '700 8.5px Inter, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              ctx.strokeStyle = '#111114';
              ctx.lineWidth = 2.5;
              ctx.strokeText(avgText, bar.x, yAvg - 2);
              ctx.fillStyle = '#ffffff';
              ctx.fillText(avgText, bar.x, yAvg - 2);
            } else {
              ctx.fillStyle = '#ffffff';
              ctx.beginPath();
              ctx.moveTo(bar.x, yAvg - 3.5);
              ctx.lineTo(bar.x + 3.5, yAvg);
              ctx.lineTo(bar.x, yAvg + 3.5);
              ctx.lineTo(bar.x - 3.5, yAvg);
              ctx.closePath();
              ctx.fill();
            }
            ctx.restore();
          }

          // 4. Draw fastest and slowest labels
          if (width >= 16) {
            ctx.save();
            ctx.font = '600 9px Inter, sans-serif';
            ctx.textAlign = 'center';

            const yFast = yAxis.getPixelForValue(r.fastest);
            const ySlow = yAxis.getPixelForValue(r.slowest);

            // Fastest at top (green)
            ctx.fillStyle = '#2ecc71';
            let fastY = yFast - 5;
            if (fastY < chart.chartArea.top + 9) fastY = yFast + 11;
            ctx.fillText(formatLapTime(r.fastest), bar.x, fastY);

            // Slowest at bottom (red)
            ctx.fillStyle = '#e74c3c';
            let slowY = ySlow + 11;
            if (slowY > chart.chartArea.bottom - 3) slowY = ySlow - 5;
            ctx.fillText(formatLapTime(r.slowest), bar.x, slowY);

            ctx.restore();
          }
        });
      }
    };

    function renderDensitySection(sessionKey, currentGpShort, passedFavRiders) {
      if (!currentGpShort) currentGpShort = (window.CURRENT_EVENT_SHORT || (typeof gp !== 'undefined' && gp ? gp.short : 'THA'));
      const cardEl = document.getElementById('rac-density-card');
      const gridEl = document.getElementById('rac-progression-grid');
      const canvasEl = document.getElementById('chart-rac-density');
      if (!cardEl || !canvasEl) return;

      const rawLapsData = (typeof EVENT_LAPS_DATA !== 'undefined') ? EVENT_LAPS_DATA[currentGpShort] : null;

      if (!rawLapsData || Object.keys(rawLapsData).length === 0) {
        cardEl.style.display = 'none';
        return;
      }

      const allRiderNames = Object.keys(rawLapsData);
      let activeFavRiders = allRiderNames.filter(r => isRiderFavorite(r));
      if (activeFavRiders.length === 0 && passedFavRiders && passedFavRiders.length > 0) {
        activeFavRiders = passedFavRiders.filter(r => allRiderNames.includes(r) || allRiderNames.some(k => k.toLowerCase() === r.toLowerCase()));
      }

      if (activeFavRiders.length === 0) {
        cardEl.style.display = 'none';
        return;
      }

      // Check min flying lap time across all riders to filter crash/outlier pit laps (> minT * 1.25)
      let minFlyingLap = Infinity;
      let maxFlyingLapNum = 0;
      allRiderNames.forEach(r => {
        (rawLapsData[r] || []).forEach((l, idx) => {
          const lapNum = (l && typeof l.lap === 'number') ? l.lap : (idx + 1);
          if (lapNum > maxFlyingLapNum) maxFlyingLapNum = lapNum;
          if (lapNum >= 2) {
            const sec = extractLapTimeSec(l);
            if (sec !== null && sec > 0 && sec < minFlyingLap) minFlyingLap = sec;
          }
        });
      });

      if (minFlyingLap === Infinity || maxFlyingLapNum < 4) {
        cardEl.style.display = 'none';
        return;
      }

      const maxAllowedLap = minFlyingLap * 1.25;

      // Filter and map favorite riders sorted by rank
      const activeFavObjects = activeFavRiders.map(rName => {
        const info = getRiderRankAndPos(rName, 'RAC', rawLapsData, currentGpShort);
        return {
          name: rName,
          rank: info.rank,
          posLabel: info.posLabel
        };
      });
      activeFavObjects.sort((a, b) => a.rank - b.rank);

      // Collect valid flying laps (L2 to End) for each favorite rider
      const densityRiders = [];
      let globalFastest = Infinity;
      let globalSlowest = 0;

      activeFavObjects.forEach((rObj, idx) => {
        const laps = rawLapsData[rObj.name] || [];
        const validLaps = [];

        laps.forEach((l, lIdx) => {
          const lapNum = (l && typeof l.lap === 'number') ? l.lap : (lIdx + 1);
          if (lapNum >= 2) {
            const sec = extractLapTimeSec(l);
            if (sec !== null && sec > 0 && sec <= maxAllowedLap) {
              validLaps.push({ lap: lapNum, time: sec });
              if (sec < globalFastest) globalFastest = sec;
              if (sec > globalSlowest) globalSlowest = sec;
            }
          }
        });

        if (validLaps.length > 0) {
          const times = validLaps.map(x => x.time);
          const fastest = Math.min(...times);
          const slowest = Math.max(...times);
          const avg = times.reduce((a, b) => a + b, 0) / times.length;
          const bestLapObj = validLaps.find(x => x.time === fastest);
          const worstLapObj = validLaps.find(x => x.time === slowest);

          const style = (typeof RIDER_STYLES !== 'undefined' && RIDER_STYLES[rObj.name]) || {};
          const color = style.color || ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6', '#ff6600', '#1abc9c'][idx % 7];
          const borderDash = style.borderDash || [];

          densityRiders.push({
            name: rObj.name,
            posLabel: rObj.posLabel,
            formattedName: formatName(rObj.name),
            color: color,
            borderDash: borderDash,
            laps: validLaps,
            fastest: fastest,
            slowest: slowest,
            avg: avg,
            bestLapNum: bestLapObj ? bestLapObj.lap : null,
            worstLapNum: worstLapObj ? worstLapObj.lap : null
          });
        }
      });

      if (densityRiders.length === 0) {
        cardEl.style.display = 'none';
        return;
      }

      cardEl.style.display = '';

      // Update badge
      const badgeEl = document.getElementById('rac-density-badge');
      if (badgeEl) {
        badgeEl.innerHTML = 'L2 - L' + maxFlyingLapNum + ' · Excludes Lap 1 · <span style="text-transform:none">σ</span> = consistency';
      }

      // Compute Y scale bounds
      const yMin = Math.floor((globalFastest - 0.25) * 2) / 2;
      const yMax = Math.ceil((globalSlowest + 0.3) * 2) / 2;

      // X Labels: 2-line array ['P1', 'A. Ogura'] for clean display
      // Consistency σ (clean laps) under each rider: lower = steadier
      densityRiders.forEach(r => { r.sigma = (typeof getRiderConsistency === 'function') ? getRiderConsistency(currentGpShort, sessionKey, r.name, r.laps) : null; });
      const xLabels = densityRiders.map(r => r.sigma != null ? [r.posLabel, r.formattedName, '\u03C3 ' + r.sigma.toFixed(3)] : [r.posLabel, r.formattedName]);

      const chartData = {
        labels: xLabels,
        datasets: [{
          label: 'Lap Time Range',
          data: densityRiders.map(r => [r.fastest, r.slowest]),
          backgroundColor: densityRiders.map(r => r.color + '33'),
          borderWidth: 0,
          borderRadius: 4,
          barPercentage: 0.65,
          categoryPercentage: 0.82
        }]
      };

      if (racDensityChartInstance) {
        try { racDensityChartInstance.destroy(); } catch(e) {}
        racDensityChartInstance = null;
      }

      const ctx = canvasEl.getContext('2d');
      const chartInst = new Chart(ctx, {
        type: 'bar',
        data: chartData,
        plugins: [watermarkPlugin, densityTicksPlugin],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 300 },
          interaction: {
            mode: 'index',
            intersect: false
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#1e1e22',
              titleColor: '#fff',
              bodyColor: '#ddd',
              borderColor: '#3a3a42',
              borderWidth: 1,
              padding: 10,
              callbacks: {
                title: function(items) {
                  if (!items.length) return '';
                  const r = densityRiders[items[0].dataIndex];
                  return r ? (r.posLabel + ' ' + r.name) : '';
                },
                label: function(context) {
                  const r = densityRiders[context.dataIndex];
                  if (!r) return '';
                  const deltaEscursione = (r.slowest - r.fastest).toFixed(3);
                  return [
                    ' Average lap: ' + formatLapTime(r.avg),
                    ' Best lap: ' + formatLapTime(r.fastest) + (r.bestLapNum ? (' (Lap ' + r.bestLapNum + ')') : ''),
                    ' Slowest lap: ' + formatLapTime(r.slowest) + (r.worstLapNum ? (' (Lap ' + r.worstLapNum + ')') : ''),
                    ' Lap time spread: +' + deltaEscursione + 's',
                    ' Valid laps: ' + r.laps.length,
                    ...(r.sigma != null ? [' Consistency \u03C3: ' + r.sigma.toFixed(3) + 's (clean laps: no lap 1, no last lap, within 107% of median)'] : [])
                  ];
                }
              }
            }
          },
          scales: {
            x: {
              grid: { color: 'rgba(255, 255, 255, 0.08)' },
              ticks: {
                color: '#ccc',
                font: { family: 'Inter', size: 10, weight: '700' }
              }
            },
            y: {
              reverse: true,
              min: yMin,
              max: yMax,
              grid: { color: 'rgba(255, 255, 255, 0.06)' },
              ticks: {
                color: '#999',
                font: { family: 'Inter', size: 10, weight: '600' },
                callback: function(v) {
                  if (typeof v !== 'number' || isNaN(v) || v <= 0) return '';
                  const mins = Math.floor(v / 60);
                  const remSec = (v % 60).toFixed(1);
                  const remSecStr = (v % 60) < 10 ? '0' + remSec : remSec;
                  return mins > 0 ? (mins + "'" + remSecStr) : (remSecStr + 's');
                }
              }
            }
          }
        }
      });

      chartInst.densityRidersData = densityRiders;
      racDensityChartInstance = chartInst;
    }

    function renderRacDensityChart(currentGpShort) {
      renderDensitySection('RAC', currentGpShort);
    }

    function renderSectorCharts(currentGpShort) {
      const sectionEl = document.getElementById('sector-section');
      if (!sectionEl) return;
      if (!currentGpShort) currentGpShort = window.CURRENT_EVENT_SHORT;
      if (!currentGpShort || typeof EVENT_LAPS_DATA === 'undefined' || !EVENT_LAPS_DATA[currentGpShort]) {
        sectionEl.style.display = 'none';
        return;
      }

      const gpLaps = EVENT_LAPS_DATA[currentGpShort];
      const normKeys = Object.keys(gpLaps);
      const activeFavRiders = [];
      for (let rName of normKeys) {
        if (isRiderFavorite(rName)) {
          activeFavRiders.push(rName);
        }
      }

      if (activeFavRiders.length === 0) {
        const raceList = (typeof STATIC_EVENT_DATA !== 'undefined' && STATIC_EVENT_DATA[currentGpShort] && STATIC_EVENT_DATA[currentGpShort].race) || [];
        for (let item of raceList) {
          const rName = item.rider;
          const matched = normKeys.find(k => k.toLowerCase() === (rName || '').toLowerCase());
          if (matched && !activeFavRiders.includes(matched)) {
            activeFavRiders.push(matched);
            if (activeFavRiders.length >= 3) break;
          }
        }
        if (activeFavRiders.length === 0) {
          activeFavRiders.push(...normKeys.slice(0, 3));
        }
      }

      if (activeFavRiders.length === 0) {
        sectionEl.style.display = 'none';
        return;
      }

      sectionEl.style.display = 'block';

      const sectors = ['t1', 't2', 't3', 't4'];
      sectors.forEach(secKey => {
        const canvasId = 'chart-sector-' + secKey;
        const canvasEl = document.getElementById(canvasId);
        if (!canvasEl) return;

        let maxLaps = 0;
        activeFavRiders.forEach(r => {
          const matched = normKeys.find(k => k.toLowerCase() === r.toLowerCase());
          if (matched && gpLaps[matched]) {
            const valid = gpLaps[matched].slice(1, -1);
            if (valid.length > maxLaps) maxLaps = valid.length;
          }
        });

        if (maxLaps === 0) return;
        const labels = Array.from({ length: maxLaps }, (_, i) => `L${i + 2}`);

        const datasets = [];
        activeFavRiders.forEach((rName, idx) => {
          const matched = normKeys.find(k => k.toLowerCase() === rName.toLowerCase());
          if (!matched || !gpLaps[matched]) return;

          const data = gpLaps[matched].slice(1, -1).map(l => {
            const val = l[secKey];
            return val ? parseFloat(val) : null;
          });

          const style = RIDER_STYLES[rName] || {};
          const color = style.color || (typeof LINE_COLORS !== 'undefined' ? LINE_COLORS[idx % LINE_COLORS.length] : ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6'][idx % 5]);
          const borderDash = style.borderDash || [];

          datasets.push({
            label: formatName(rName),
            data: data,
            borderColor: color,
            backgroundColor: color + '15',
            borderDash: borderDash,
            borderWidth: 3,
            pointRadius: 4,
            pointHoverRadius: 7,
            tension: 0,
            spanGaps: true
          });
        });

        if (sectorChartInstances[secKey]) {
          try { sectorChartInstances[secKey].destroy(); } catch(e) {}
        }

        const ctx = canvasEl.getContext('2d');
        sectorChartInstances[secKey] = new Chart(ctx, {
          type: 'line',
          data: { labels, datasets },
          plugins: [watermarkPlugin],
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 300 },
            layout: {
              padding: {
                top: 14,
                bottom: 8,
                left: 4,
                right: 12
              }
            },
            scales: {
              x: {
                grid: { color: 'rgba(255, 255, 255, 0.06)' },
                ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' } }
              },
              y: {
                grid: { color: 'rgba(255, 255, 255, 0.06)' },
                ticks: {
                  color: '#999',
                  font: { family: 'Inter', size: 11, weight: '600' },
                  callback: (v) => v.toFixed(1) + 's'
                }
              }
            },
            plugins: {
              legend: {
                position: 'top',
                labels: {
                  color: '#ccc',
                  font: { family: 'Inter', size: 12 },
                  boxWidth: 24,
                  padding: 16
                }
              },
              tooltip: {
                backgroundColor: '#1e1e22',
                titleColor: '#fff',
                bodyColor: '#ddd',
                borderColor: '#3a3a42',
                borderWidth: 1,
                padding: 10,
                callbacks: {
                  label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y ? ctx.parsed.y.toFixed(3) + 's' : '-'}`
                }
              }
            }
          }
        });
      });
    }
    function renderRacProgression(currentGpShort) {
      const sectionEl = document.getElementById('rac-progression-section');
      if (!sectionEl) return;
      if (!currentGpShort) currentGpShort = window.CURRENT_EVENT_SHORT;
      if (typeof updateFavoriteHints === 'function') updateFavoriteHints(currentGpShort);
      if (typeof renderRaceInsights === 'function') renderRaceInsights(currentGpShort);
      if (typeof renderManufacturersCard === 'function') renderManufacturersCard(currentGpShort, 'RAC');
      if (typeof renderRaceSpeedCard === 'function') renderRaceSpeedCard(currentGpShort, 'RAC');
      if (!currentGpShort) return;

      const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA['RAC']) ? EVENT_LAP_CHARTS_DATA['RAC'][currentGpShort] : null;
      const rawLapsData = (typeof EVENT_LAPS_DATA !== 'undefined') ? EVENT_LAPS_DATA[currentGpShort] : null;

      if (!sessionLapData && !rawLapsData) {
        sectionEl.style.display = 'none';
        return;
      }

      const ridersPool = new Set([
        ...Object.keys((sessionLapData && sessionLapData.riders) || {}),
        ...Object.keys(rawLapsData || {})
      ]);

      const activeFavRiders = [];
      for (let rName of ridersPool) {
        if (isRiderFavorite(rName)) {
          activeFavRiders.push(rName);
        }
      }

      if (activeFavRiders.length === 0) {
        const raceList = (typeof STATIC_EVENT_DATA !== 'undefined' && STATIC_EVENT_DATA[currentGpShort] && STATIC_EVENT_DATA[currentGpShort].race) || [];
        for (let item of raceList) {
          const rName = item.rider;
          if (rName) {
            const matched = Array.from(ridersPool).find(k => k.toLowerCase() === rName.toLowerCase());
            if (matched && !activeFavRiders.includes(matched)) {
              activeFavRiders.push(matched);
              if (activeFavRiders.length >= 3) break;
            }
          }
        }
        if (activeFavRiders.length === 0) {
          activeFavRiders.push(...Array.from(ridersPool).slice(0, 3));
        }
      }

      if (activeFavRiders.length === 0) {
        sectionEl.style.display = 'none';
        return;
      }

      sectionEl.style.display = 'block';
      if (localStorage.getItem('overrevving_rac_progression_minimized') === '1' && !sectionEl.classList.contains('minimized')) {
        toggleRacProgressionMinimize();
      }

      // Environmental conditions (Weather: condition, air temp, track temp)
      const racWeatherData = (typeof SESSION_WEATHER_DATA !== 'undefined' && SESSION_WEATHER_DATA[currentGpShort]) ? SESSION_WEATHER_DATA[currentGpShort] : {};
      const rawRacW = racWeatherData.race || '';
      const cleanRacW = rawRacW.replace(/&#xB0;/g, '°').replace(/Â°/g, '°').replace(/Â/g, '').replace(/°C°C/g, '°C').trim();
      ['rac-section-weather', 'sector-section-weather'].forEach(elId => {
        const wEl = document.getElementById(elId);
        if (!wEl) return;
        if (cleanRacW && cleanRacW !== 'Dry | Air: -- | Track: --') {
          wEl.textContent = cleanRacW;
          wEl.style.display = 'inline-flex';
        } else {
          wEl.style.display = 'none';
        }
      });

      renderSingleLapChart('RAC', 'chart-rac-lapchart', currentGpShort, activeFavRiders);
      if (typeof renderRaceLapTimesBlock === 'function') renderRaceLapTimesBlock('rac', rawLapsData, activeFavRiders);
      renderSingleGapChart('RAC', 'chart-rac-gapchart', currentGpShort, activeFavRiders);
      renderPaceSection('RAC', currentGpShort, activeFavRiders);
      renderDensitySection('RAC', currentGpShort, activeFavRiders);
    }

    function toggleRacProgressionMinimize() {
      const section = document.getElementById('rac-progression-section');
      if (!section) return;
      const isMin = section.classList.toggle('minimized');
      const btn = document.querySelector('#rac-progression-section .win-btn');
      const icon = document.getElementById('rac-progression-min-icon');
      if (isMin) {
        if (btn) btn.setAttribute('title', 'Expand');
        if (icon) icon.innerHTML = '<path d="M2 6H10M6 2V10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
      } else {
        if (btn) btn.setAttribute('title', 'Minimize');
        if (icon) icon.innerHTML = '<path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
        if (racLapChartInstance) { try { racLapChartInstance.resize(); } catch(e) {} }
        if (racGapChartInstance) { try { racGapChartInstance.resize(); } catch(e) {} }
        if (racPaceChartInstance) { try { racPaceChartInstance.resize(); } catch(e) {} }
        if (racDensityChartInstance) { try { racDensityChartInstance.resize(); } catch(e) {} }
      }
      try { localStorage.setItem('overrevving_rac_progression_minimized', isMin ? '1' : '0'); } catch(e) {}
    }

    function toggleSectorMinimize() {
      const sec = document.getElementById('sector-section');
      if (sec) sec.classList.toggle('minimized');
    }

    function renderRacLapChart(cur) { renderRacProgression(cur); }
    function renderRacGapChart(cur) { renderRacProgression(cur); }

    
    function getFavoritesSet() {
      try {
        return siteLoadFavs(); // favourites of the season shown (js/season.js)
      } catch(e) {
        return new Set();
      }
    }

    function isRiderFavorite(riderName) {
      if (!riderName) return false;
      const favs = getFavoritesSet();
      const nameTrim = riderName.trim();
      if (favs.has(`${EVENT_CLASS.id}:${nameTrim}`) || favs.has(nameTrim)) return true;
      for (let item of favs) {
        const cleanItem = item.includes(':') ? item.split(':')[1] : item;
        if (cleanItem.toLowerCase() === nameTrim.toLowerCase()) return true;
      }
      return false;
    }

    function toggleFav(btn, riderName) {
      if (!riderName) return;
      const nameTrim = riderName.trim();
      const favKey = `${EVENT_CLASS.id}:${nameTrim}`;
      const favs = getFavoritesSet();
      let isFavNow = false;

      if (isRiderFavorite(nameTrim)) {
        favs.delete(favKey);
        favs.delete(nameTrim);
        for (let item of Array.from(favs)) {
          const cleanItem = item.includes(':') ? item.split(':')[1] : item;
          if (cleanItem.toLowerCase() === nameTrim.toLowerCase()) favs.delete(item);
        }
        isFavNow = false;
      } else {
        favs.add(favKey);
        isFavNow = true;
      }

      try {
        siteSaveFavs(favs);
      } catch(e) {}

      document.querySelectorAll(`tr[data-rider-name]`).forEach(tr => {
        if (tr.dataset.riderName.toLowerCase() === nameTrim.toLowerCase()) {
          tr.classList.toggle('favorite', isFavNow);
          const b = tr.querySelector('.fav-btn');
          if (b) b.classList.toggle('active', isFavNow);
        }
      });

      if (typeof renderAllPracticeAnalysisSections === 'function') renderAllPracticeAnalysisSections();
      else if (typeof renderFp1AnalysisSection === 'function') renderFp1AnalysisSection();
      renderRacProgression();
      renderSectorCharts();
    }

    function formatName(fullName) {
      if (!fullName) return '';
      const parts = fullName.trim().split(' ');
      if (parts.length < 2) return fullName;
      const normalized = parts.map(w =>
        w === w.toUpperCase() && w.length > 1 ? w.charAt(0) + w.slice(1).toLowerCase() : w
      );
      return normalized[0][0].toUpperCase() + '. ' + normalized.slice(1).join(' ');
    }

    function calculateRacePts(pos) {
      const ptsMap = { 1: 25, 2: 20, 3: 16, 4: 13, 5: 11, 6: 10, 7: 9, 8: 8, 9: 7, 10: 6, 11: 5, 12: 4, 13: 3, 14: 2, 15: 1 };
      return ptsMap[pos] || 0;
    }

    function parseLapTimeToSeconds(timeStr) {
      if (!timeStr || timeStr === '-' || !timeStr.includes(':')) return null;
      const parts = timeStr.trim().split(':');
      if (parts.length < 2) return null;
      const min = parseFloat(parts[0]);
      const sec = parseFloat(parts[1]);
      return min * 60 + sec;
    }

    function calculateGap(p1TimeStr, riderTimeStr) {
      const p1Sec = parseLapTimeToSeconds(p1TimeStr);
      const rSec = parseLapTimeToSeconds(riderTimeStr);
      if (p1Sec === null || rSec === null) return '-';
      const diff = rSec - p1Sec;
      if (diff <= 0.0001) return '-';
      return '+' + diff.toFixed(3);
    }

    function renderPageLayout(year, gp, prevGp, nextGp, weather, fp1Results, prResults, fp2Results, q1Results, q2Results, gridResults, raceResults) {
      const gpWeather = (typeof SESSION_WEATHER_DATA !== 'undefined' && SESSION_WEATHER_DATA[gp.short]) ? SESSION_WEATHER_DATA[gp.short] : {};
      const isRaceCancelled = Boolean(gpWeather.race && gpWeather.race.toLowerCase().includes('cancel'));
      const cleanW = (txt, hasData) => {
        if (txt && (txt.toLowerCase() === 'cancelled' || txt.toLowerCase() === 'canceled')) {
          return 'Cancelled';
        }
        if (!txt || !txt.trim() || txt.trim().startsWith('|')) {
          return hasData ? 'Dry | Air: -- | Track: --' : 'Not started yet';
        }
        return txt.replace(/&#xB0;/g, '°').replace(/Â°/g, '°').replace(/Â/g, '').replace(/°C°C/g, '°C');
      };

      const fp1W = cleanW(gpWeather.fp1, fp1Results.length > 0);
      const prW = cleanW(gpWeather.pr, prResults.length > 0);
      const fp2W = cleanW(gpWeather.fp2, fp2Results.length > 0);
      const q1W = cleanW(gpWeather.q1, q1Results.length > 0);
      const q2W = cleanW(gpWeather.q2, q2Results.length > 0);
      const gridW = cleanW(gpWeather.grid, gridResults.length > 0);
      const raceW = cleanW(gpWeather.race, raceResults.length > 0);

      window.CURRENT_EVENT_SHORT = gp.short;

      function renderStandardRows(items) {
        if (!items || items.length === 0) {
          return '<tr><td colspan="6" style="text-align:center; padding: 24px; color: var(--text-sub);">No session data available yet.</td></tr>';
        }
        const p1TimeStr = (items[0] && items[0].time && items[0].time !== '-') ? items[0].time : (items[0] && items[0].best_lap ? items[0].best_lap.time : null);
        let html = '';
        items.forEach((r, idx) => {
          const isNC = r.pos === 'NC' || r.status === 'OUTSTND' || r.position === null;
          const posNum = isNC ? 'NC' : (r.pos || r.position || idx + 1);
          const posCell = isNC 
            ? `<span class="pos-dnf">NC</span>` 
            : `<span class="${posNum === 1 ? 'pos-1' : posNum === 2 ? 'pos-2' : posNum === 3 ? 'pos-3' : ''}">${posNum}</span>`;
          const rawName = r.rider ? (typeof r.rider === 'string' ? r.rider : (r.rider.full_name || r.name)) : (r.name || 'Rider');
          const isFav = isRiderFavorite(rawName);
          const totalLaps = r.laps !== undefined ? r.laps : (r.total_laps !== undefined ? r.total_laps : '-');
          const lapTime = r.time || (r.best_lap ? r.best_lap.time : '-');
          const gapStr = calculateGap(p1TimeStr, lapTime);

          html += `<tr class="${isFav ? 'favorite' : ''}" data-rider-name="${rawName.replace(/"/g, '&quot;')}">
            <td class="star-col">
              <button class="fav-btn ${isFav ? 'active' : ''}" onclick="toggleFav(this, '${rawName.replace(/'/g, "\\'")}')" title="Favorite">&#x2605;</button>
            </td>
            <td class="pos-cell">${posCell}</td>
            <td>
              <div class="rider-name">${formatName(rawName)}</div>
            </td>
            <td class="laps-cell">${totalLaps}</td>
            <td class="time-cell">${lapTime}</td>
            <td class="gap-cell">${gapStr}</td>
          </tr>`;
        });
        return html;
      }

      function renderGridRows(items) {
        if (!items || items.length === 0) {
          return '<tr><td colspan="5" style="text-align:center; padding: 24px; color: var(--text-sub);">No Starting Grid data available for this round.</td></tr>';
        }
        const p1TimeStr = (items[0] && items[0].time && items[0].time !== '-') ? items[0].time : (items[0] && items[0].best_lap ? items[0].best_lap.time : null);
        let html = '';
        items.forEach((r, idx) => {
          const isNC = r.pos === 'NC' || r.status === 'OUTSTND' || r.position === null;
          const posNum = isNC ? 'NC' : (r.pos || r.position || idx + 1);
          const posCell = isNC 
            ? `<span class="pos-dnf">NC</span>` 
            : `<span class="${posNum === 1 ? 'pos-1' : posNum === 2 ? 'pos-2' : posNum === 3 ? 'pos-3' : ''}">${posNum}</span>`;
          const rawName = r.rider ? (typeof r.rider === 'string' ? r.rider : (r.rider.full_name || r.name)) : (r.name || 'Rider');
          const isFav = isRiderFavorite(rawName);
          const lapTime = r.time || (r.best_lap ? r.best_lap.time : '-');
          const gapStr = calculateGap(p1TimeStr, lapTime);

          html += `<tr class="${isFav ? 'favorite' : ''}" data-rider-name="${rawName.replace(/"/g, '&quot;')}">
            <td class="star-col">
              <button class="fav-btn ${isFav ? 'active' : ''}" onclick="toggleFav(this, '${rawName.replace(/'/g, "\\'")}')" title="Favorite">&#x2605;</button>
            </td>
            <td class="pos-cell">${posCell}</td>
            <td>
              <div class="rider-name">${formatName(rawName)}</div>
            </td>
            <td class="time-cell">${lapTime}</td>
            <td class="gap-cell">${gapStr}</td>
          </tr>`;
        });
        return html;
      }

      function renderRaceRows(items) {
        if (isRaceCancelled) {
          return `<tr><td colspan="5" style="text-align:center; padding: 32px 16px;">
            <div style="display:inline-block; padding: 6px 14px; background: rgba(231, 76, 60, 0.15); border: 1px solid rgba(231, 76, 60, 0.4); border-radius: 6px; color: #ff6b6b; font-weight: 600; font-size: 13px; margin-bottom: 6px;">
              🛑 Race Cancelled
            </div>
            <div style="color: var(--text-sub); font-size: 12px; margin-top: 4px;">
              Cancelled by Race Direction due to severe weather.
            </div>
          </td></tr>`;
        }
        if (!items || items.length === 0) {
          return '<tr><td colspan="5" style="text-align:center; padding: 24px; color: var(--text-sub);">No Race data available for this round.</td></tr>';
        }
        let html = '';
        items.forEach((r, idx) => {
          const isDNF = r.pos === 'NC' || r.status === 'OUTSTND' || r.position === null || r.status === 'NOTFINISHFIRST';
          const posNum = r.pos || r.position || idx + 1;
          const posCell = isDNF 
            ? `<span class="pos-dnf">DNF</span>` 
            : `<span class="${posNum === 1 ? 'pos-1' : posNum === 2 ? 'pos-2' : posNum === 3 ? 'pos-3' : ''}">${posNum}</span>`;
          const pts = isDNF ? '-' : (r.pts !== undefined && r.pts !== null ? r.pts : calculateRacePts(posNum));
          const rawName = r.rider ? (typeof r.rider === 'string' ? r.rider : (r.rider.full_name || r.name)) : (r.name || 'Rider');
          const isFav = isRiderFavorite(rawName);

          html += `<tr class="${isFav ? 'favorite' : ''}" data-rider-name="${rawName.replace(/"/g, '&quot;')}">
            <td class="star-col">
              <button class="fav-btn ${isFav ? 'active' : ''}" onclick="toggleFav(this, '${rawName.replace(/'/g, "\\'")}')" title="Favorite">&#x2605;</button>
            </td>
            <td class="pos-cell">${posCell}</td>
            <td>
              <div class="rider-name">${formatName(rawName)}</div>
            </td>
            ${gridGainCell(gridPosMap, rawName, posNum, isDNF)}
            <td class="pts-scored" style="${isDNF ? 'color: #666;' : ''}">${pts}</td>
          </tr>`;
        });
        return html;
      }

      const fp1Rows = renderStandardRows(fp1Results);
      const prRows = renderStandardRows(prResults);
      const fp2Rows = renderStandardRows(fp2Results);
      const q1Rows = renderStandardRows(q1Results);
      const q2Rows = renderStandardRows(q2Results);
      const gridRows = renderGridRows(gridResults);
      const gridPosMap = (typeof buildGridPosMap === 'function') ? buildGridPosMap(gridResults) : {};
      const raceRows = renderRaceRows(raceResults);

      const flagHtml = gp.countryCode ? `<img src="https://flagcdn.com/w20/${gp.countryCode}.png" srcset="https://flagcdn.com/w40/${gp.countryCode}.png 2x" class="flag-img" alt="${gp.location}">` : '';
      const specs = (typeof CIRCUIT_SPECS !== 'undefined' && CIRCUIT_SPECS[gp.short]) ? CIRCUIT_SPECS[gp.short] : { length: '4.55 km', corners: '12 (5 left &middot; 7 right)', straight: '1000 m' };
      const racFolder = (String(year) === String(EVENT_CLASS.season) && (EVENT_CLASS.rac2Rounds || []).includes(gp.short)) ? 'RAC2' : 'RAC';
      const pdfBase = `https://resources.motogp.com/files/results/${year}/${gp.short}/${EVENT_CLASS.label}/${racFolder}`;

      const mainEl = document.getElementById('event-main');
      mainEl.innerHTML = `
        <div class="hero-card">
          ${eventNavHtml(GP_ROUNDS.map(r => ({ round: r.round, name: r.name, label: r.name })), gp.round, r => `event_${EVENT_CLASS.id}.html?year=${year}&round=${r.round}`)}
          <div class="hero-top">
            <div>
              <span class="cat-badge">${EVENT_CLASS.label.toUpperCase()}</span>
              <span class="round-badge">${gp.round} &middot; ${year}</span>
              <h1 class="event-title">${gp.name}</h1>
              <div class="event-meta">
                <span class="meta-item">${flagHtml} ${gp.circuit} &middot; ${gp.location}</span>
                <span class="meta-item">📅 ${gp.date}</span>${window.EVENT_ROUND_UPDATED ? `<span class="meta-item meta-updated">Updated <b>${window.EVENT_ROUND_UPDATED}</b></span>` : ''}
              </div>
            </div>
          </div>
          <div class="event-details-grid">
            <div class="detail-item">
              <span class="detail-label">Circuit Length</span>
              <span class="detail-val">${specs.length}</span>
            </div>
            <div class="detail-item">
              <span class="detail-label">Corners</span>
              <span class="detail-val">${specs.corners}</span>
            </div>
            <div class="detail-item">
              <span class="detail-label">Longest Straight</span>
              <span class="detail-val">${specs.straight}</span>
            </div>
            <div class="detail-item">
              <span class="detail-label">Category</span>
              <span class="detail-val">${EVENT_CLASS.label} World Championship</span>
            </div>
          </div>
        </div>

        <div class="pdf-bar">
          <div class="pdf-title">📄 Official Dorna PDF Documents:</div>
          <div class="pdf-links">
            <a href="${pdfBase}/Classification.pdf" target="_blank" class="pdf-btn">📊 Classification.pdf</a>
            <a href="${pdfBase}/Analysis.pdf" target="_blank" class="pdf-btn">⏱️ Analysis.pdf</a>
            <a href="${pdfBase}/MaximumSpeed.pdf" target="_blank" class="pdf-btn">🚀 TopSpeed.pdf</a>
            <a href="${pdfBase}/Grid.pdf" target="_blank" class="pdf-btn">🏁 Grid.pdf</a>
            <a href="https://resources.motogp.com/files/results/${year}/${gp.short}/${EVENT_CLASS.label}/WorldStanding.pdf" target="_blank" class="pdf-btn">🏆 WorldStanding.pdf</a>
            <a href="https://resources.motogp.com/files/results/${year}/${gp.short}/CircuitInformation.pdf" target="_blank" class="pdf-btn">📍 CircuitInformation.pdf</a>
          </div>
        </div>

        <div class="grid-wrapper-event">
          <div class="grid-event-col">
            <!-- COLUMN 1: FP1 -->
            <div class="col-card" data-session="fp1">
              <div class="col-header fp1-header"><div class="col-header-title">&#x23F1;&#xFE0F; FP1</div><div class="col-header-sub" id="fp1-weather">${fp1W}</div></div>
              <table class="standings-table" style="table-layout: fixed;">
                <colgroup><col style="width: 22px;"><col style="width: 22px;"><col style="width: 130px;"><col style="width: 42px;"><col style="width: 72px;"><col style="width: 62px;"></colgroup>
                <thead>
                  <tr>
                    <th class="star-col"></th>
                    <th style="text-align:center">#</th>
                    <th>Rider</th>
                    <th style="text-align:center">Laps</th>
                    <th style="text-align:right">Time</th>
                    <th style="text-align:right">Gap</th>
                  </tr>
                </thead>
                <tbody>${fp1Rows}</tbody>
              </table>
            </div>

            <!-- COLUMN 2: PR -->
            <div class="col-card" data-session="pr">
              <div class="col-header pr-header"><div class="col-header-title">&#x23F1;&#xFE0F; PR</div><div class="col-header-sub" id="pr-weather">${prW}</div></div>
              <table class="standings-table" style="table-layout: fixed;">
                <colgroup><col style="width: 22px;"><col style="width: 22px;"><col style="width: 130px;"><col style="width: 42px;"><col style="width: 72px;"><col style="width: 62px;"></colgroup>
                <thead>
                  <tr>
                    <th class="star-col"></th>
                    <th style="text-align:center">#</th>
                    <th>Rider</th>
                    <th style="text-align:center">Laps</th>
                    <th style="text-align:right">Time</th>
                    <th style="text-align:right">Gap</th>
                  </tr>
                </thead>
                <tbody>${prRows}</tbody>
              </table>
            </div>

            <!-- COLUMN 3: FP2 -->
            <div class="col-card" data-session="fp2">
              <div class="col-header fp2-header"><div class="col-header-title">&#x23F1;&#xFE0F; FP2</div><div class="col-header-sub" id="fp2-weather">${fp2W}</div></div>
              <table class="standings-table" style="table-layout: fixed;">
                <colgroup><col style="width: 22px;"><col style="width: 22px;"><col style="width: 130px;"><col style="width: 42px;"><col style="width: 72px;"><col style="width: 62px;"></colgroup>
                <thead>
                  <tr>
                    <th class="star-col"></th>
                    <th style="text-align:center">#</th>
                    <th>Rider</th>
                    <th style="text-align:center">Laps</th>
                    <th style="text-align:right">Time</th>
                    <th style="text-align:right">Gap</th>
                  </tr>
                </thead>
                <tbody>${fp2Rows}</tbody>
              </table>
            </div>

            <!-- COLUMN 4: Q1 -->
            <div class="col-card" data-session="q1">
              <div class="col-header q1-header"><div class="col-header-title">&#x23F1;&#xFE0F; Q1</div><div class="col-header-sub" id="q1-weather">${q1W}</div></div>
              <table class="standings-table" style="table-layout: fixed;">
                <colgroup><col style="width: 22px;"><col style="width: 22px;"><col style="width: 130px;"><col style="width: 42px;"><col style="width: 72px;"><col style="width: 62px;"></colgroup>
                <thead>
                  <tr>
                    <th class="star-col"></th>
                    <th style="text-align:center">#</th>
                    <th>Rider</th>
                    <th style="text-align:center">Laps</th>
                    <th style="text-align:right">Time</th>
                    <th style="text-align:right">Gap</th>
                  </tr>
                </thead>
                <tbody>${q1Rows}</tbody>
              </table>
            </div>

            <!-- COLUMN 5: Q2 -->
            <div class="col-card" data-session="q2">
              <div class="col-header q2-header"><div class="col-header-title">&#x23F1;&#xFE0F; Q2</div><div class="col-header-sub" id="q2-weather">${q2W}</div></div>
              <table class="standings-table" style="table-layout: fixed;">
                <colgroup><col style="width: 22px;"><col style="width: 22px;"><col style="width: 130px;"><col style="width: 42px;"><col style="width: 72px;"><col style="width: 62px;"></colgroup>
                <thead>
                  <tr>
                    <th class="star-col"></th>
                    <th style="text-align:center">#</th>
                    <th>Rider</th>
                    <th style="text-align:center">Laps</th>
                    <th style="text-align:right">Time</th>
                    <th style="text-align:right">Gap</th>
                  </tr>
                </thead>
                <tbody>${q2Rows}</tbody>
              </table>
            </div>

            <!-- COLUMN 6: STARTING GRID -->
            <div class="col-card" data-session="grid">
              <div class="col-header grid-header"><div class="col-header-title">&#x1F3C1; STARTING GRID</div><div class="col-header-sub" id="grid-weather">${gridW}</div></div>
              <table class="standings-table" style="table-layout: fixed;">
                <colgroup><col style="width: 22px;"><col style="width: 24px;"><col style="width: 150px;"><col style="width: 84px;"><col style="width: 70px;"></colgroup>
                <thead>
                  <tr>
                    <th class="star-col"></th>
                    <th style="text-align:center">#</th>
                    <th>Rider</th>
                    <th style="text-align:right">Time</th>
                    <th style="text-align:right">Gap</th>
                  </tr>
                </thead>
                <tbody>${gridRows}</tbody>
              </table>
            </div>

            <!-- COLUMN 7: RACE -->
            <div class="col-card" data-session="race">
              <div class="col-header race-header"><div class="col-header-title">&#x1F3C1; RACE</div><div class="col-header-sub" id="race-weather">${raceW}</div></div>
              <table class="standings-table" style="table-layout: fixed;">
                <colgroup><col style="width: 22px;"><col style="width: 24px;"><col style="width: 180px;"><col style="width: 34px;"><col style="width: 65px;"></colgroup>
                <thead>
                  <tr>
                    <th class="star-col"></th>
                    <th style="text-align:center">#</th>
                    <th>Rider</th>
                    <th style="text-align:center" title="Places gained (▲) or lost (▼) from the grid">±</th>
                  <th style="text-align:right">Pts</th>
                  </tr>
                </thead>
                <tbody>${raceRows}</tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- RACE INSIGHTS (js/event_stats.js) -->
        <div id="race-insights"></div>

        <!-- FP1 ANALYSIS & STINTS STRATEGY SECTION -->
        <div class="sector-section" id="fp1-analysis-section" style="display: none;">
          <div class="sector-header">
            <div>
              <div class="sector-title">
                <span id="fp1-section-title-text">&#x23F1; FP1 - Free Practice 1 Analysis &amp; Stints Strategy</span>
                <span class="fp1-weather-badge" id="fp1-section-weather" style="display: none;"></span>
              </div>
              <div class="sector-subtitle" id="fp1-section-subtitle">Comparing favorite riders (&#x2605;) &middot; Stints progression, pace degradation, lap times density &amp; fastest lap per run</div>
            </div>
            <button class="win-btn" id="fp1-analysis-min-btn" onclick="toggleFp1AnalysisMinimize()" title="Minimize / Expand">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="fp1-analysis-min-icon">
                <path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
          </div>
          <div class="progression-grid-unified" id="fp1-analysis-grid">
            <!-- CARD 1: STINTS PROGRESSION -->
            <div class="sector-card" id="fp1-stints-card">
              <div class="sector-card-title">
                <span id="fp1-stints-title">Stints Progression</span>
                <span class="sector-card-badge" id="fp1-stints-badge">Run by Run &middot; Laps &amp; Pace</span>
              </div>
              <div class="progression-canvas-container">
                <canvas id="chart-fp1-stints"></canvas>
                <div id="fp1-tooltip"></div>
              </div>
            </div>

            <!-- CARD 2: TYRE CHOICES HEATMAP (shown automatically if Dorna publishes tyre compounds) -->
            <div class="sector-card" id="fp1-heatmap-card" style="display: none;">
              <div class="sector-card-title">
                <span>Tyre Choices Heatmap</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="fp1-heatmap-btn-matrix" onclick="setFp1HeatmapMode('matrix')">Matrix 3&times;3</button>
                  <button type="button" class="fp1-toggle-btn" id="fp1-heatmap-btn-riders" onclick="setFp1HeatmapMode('riders')">Riders</button>
                </div>
              </div>
              <div class="progression-canvas-container">
                <canvas id="chart-fp1-heatmap"></canvas>
                <div id="fp1-heatmap-tooltip"></div>
              </div>
            </div>

            <!-- CARD 3: PACE / TYRE DEGRADATION -->
            <div class="sector-card" id="fp1-deg-card">
              <div class="sector-card-title">
                <span id="fp1-deg-title">Pace Degradation</span>
                <div class="fp1-toggle-group" id="fp1-deg-filter-group"></div>
              </div>
              <div class="progression-canvas-container" style="height: 258px;">
                <canvas id="chart-fp1-deg"></canvas>
                <div id="fp1-deg-tooltip"></div>
              </div>
              <div class="deg-stats-row" id="deg-stats-strip"></div>
            </div>

            <!-- CARD 4: LAP TIMES RANGE & DENSITY -->
            <div class="sector-card" id="fp1-density-card">
              <div class="sector-card-title">
                <span>Lap Times Range &amp; Density</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="fp1-density-btn-runs" onclick="setFp1DensityMode('runs')">Progression</button>
                  <button type="button" class="fp1-toggle-btn" id="fp1-density-btn-overall" onclick="setFp1DensityMode('overall')">Overall</button>
                </div>
              </div>
              <div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;">
                <canvas id="chart-fp1-density" style="width: 100%; height: 100%; display: block;"></canvas>
              </div>
            </div>

            <!-- CARD 5: TRUE PACE & PEAK -->
            <div class="sector-card" id="fp1-truepace-card">
              <div class="sector-card-title">
                <span>True Pace &amp; Peak</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="fp1-truepace-btn-top5" onclick="setFp1TruePaceK(5)">Top 5</button>
                  <button type="button" class="fp1-toggle-btn" id="fp1-truepace-btn-top8" onclick="setFp1TruePaceK(8)">Top 8</button>
                </div>
              </div>
              <div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;">
                <canvas id="chart-fp1-truepace" style="width: 100%; height: 100%; display: block;"></canvas>
              </div>
            </div>
          </div>

          <!-- FP1 TRACK SECTORS SUB-SECTION (T1, T2, T3, T4) -->
          <div class="fp1-sectors-block" id="fp1-sectors-container" style="margin-top: 24px; padding-top: 18px; border-top: 1px solid rgba(255, 255, 255, 0.08);">
            <div class="sector-card-title" style="margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 13px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: #fff;">&#x23F1;&#xFE0F; Track Sectors Analysis (T1 &middot; T2 &middot; T3 &middot; T4)</span>
                <span class="sector-card-badge" style="background: rgba(255,255,255,0.06); color: #94a3b8; font-size: 10px; font-weight: 700;">Stints Progression &amp; Split Times</span>
              </div>
              <div class="fp1-toggle-group" id="fp1-sector-filter-group">
                <button type="button" class="fp1-toggle-btn active" id="fp1-sec-btn-favs" onclick="setFp1SectorRiderMode('favs')">Favorites (&#x2605;)</button>
                <button type="button" class="fp1-toggle-btn" id="fp1-sec-btn-top5" onclick="setFp1SectorRiderMode('top5')">Top 5</button>
                <button type="button" class="fp1-toggle-btn" id="fp1-sec-btn-all" onclick="setFp1SectorRiderMode('all')">All Riders</button>
              </div>
            </div>

            <div class="sector-grid-1row" id="fp1-sector-grid">
              <div class="sector-card sector-card-t1">
                <div class="sector-card-title">
                  <span>Sector 1 (T1)</span>
                  <span class="sector-card-badge badge-t1">T1</span>
                </div>
                <div class="sector-canvas-container">
                  <canvas id="chart-fp1-sec-t1"></canvas>
                </div>
              </div>
              <div class="sector-card sector-card-t2">
                <div class="sector-card-title">
                  <span>Sector 2 (T2)</span>
                  <span class="sector-card-badge badge-t2">T2</span>
                </div>
                <div class="sector-canvas-container">
                  <canvas id="chart-fp1-sec-t2"></canvas>
                </div>
              </div>
              <div class="sector-card sector-card-t3">
                <div class="sector-card-title">
                  <span>Sector 3 (T3)</span>
                  <span class="sector-card-badge badge-t3">T3</span>
                </div>
                <div class="sector-canvas-container">
                  <canvas id="chart-fp1-sec-t3"></canvas>
                </div>
              </div>
              <div class="sector-card sector-card-t4">
                <div class="sector-card-title">
                  <span>Sector 4 (T4)</span>
                  <span class="sector-card-badge badge-t4">T4</span>
                </div>
                <div class="sector-canvas-container">
                  <canvas id="chart-fp1-sec-t4"></canvas>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- PR ANALYSIS & STINTS STRATEGY SECTION -->
        <div class="sector-section" id="pr-analysis-section" style="display: none;">
          <div class="sector-header">
            <div>
              <div class="sector-title">
                <span id="pr-section-title-text">&#x23F1; PR - Practice Analysis &amp; Stints Strategy</span>
                <span class="fp1-weather-badge" id="pr-section-weather" style="display: none;"></span>
              </div>
              <div class="sector-subtitle" id="pr-section-subtitle">Comparing favorite riders (&#x2605;) &middot; Stints progression, pace degradation, lap times density &amp; fastest lap per run</div>
            </div>
            <button class="win-btn" id="pr-analysis-min-btn" onclick="togglePrAnalysisMinimize()" title="Minimize / Expand">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="pr-analysis-min-icon">
                <path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
          </div>
          <div class="progression-grid-unified" id="pr-analysis-grid">
            <div class="sector-card" id="pr-stints-card">
              <div class="sector-card-title">
                <span id="pr-stints-title">Stints Progression</span>
                <span class="sector-card-badge" id="pr-stints-badge">Run by Run &middot; Laps &amp; Pace</span>
              </div>
              <div class="progression-canvas-container">
                <canvas id="chart-pr-stints"></canvas>
                <div id="pr-tooltip"></div>
              </div>
            </div>

            <div class="sector-card" id="pr-heatmap-card" style="display: none;">
              <div class="sector-card-title">
                <span>Tyre Choices Heatmap</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="pr-heatmap-btn-matrix" onclick="setPrHeatmapMode('matrix')">Matrix 3&times;3</button>
                  <button type="button" class="fp1-toggle-btn" id="pr-heatmap-btn-riders" onclick="setPrHeatmapMode('riders')">Riders</button>
                </div>
              </div>
              <div class="progression-canvas-container">
                <canvas id="chart-pr-heatmap"></canvas>
                <div id="pr-heatmap-tooltip"></div>
              </div>
            </div>

            <div class="sector-card" id="pr-deg-card">
              <div class="sector-card-title">
                <span id="pr-deg-title">Pace Degradation</span>
                <div class="fp1-toggle-group" id="pr-deg-filter-group"></div>
              </div>
              <div class="progression-canvas-container" style="height: 258px;">
                <canvas id="chart-pr-deg"></canvas>
                <div id="pr-deg-tooltip"></div>
              </div>
              <div class="deg-stats-row" id="pr-deg-stats-strip"></div>
            </div>

            <div class="sector-card" id="pr-density-card">
              <div class="sector-card-title">
                <span>Lap Times Range &amp; Density</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="pr-density-btn-runs" onclick="setPrDensityMode('runs')">Progression</button>
                  <button type="button" class="fp1-toggle-btn" id="pr-density-btn-overall" onclick="setPrDensityMode('overall')">Overall</button>
                </div>
              </div>
              <div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;">
                <canvas id="chart-pr-density" style="width: 100%; height: 100%; display: block;"></canvas>
              </div>
            </div>

            <div class="sector-card" id="pr-truepace-card">
              <div class="sector-card-title">
                <span>True Pace &amp; Peak</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="pr-truepace-btn-top5" onclick="setPrTruePaceK(5)">Top 5</button>
                  <button type="button" class="fp1-toggle-btn" id="pr-truepace-btn-top8" onclick="setPrTruePaceK(8)">Top 8</button>
                </div>
              </div>
              <div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;">
                <canvas id="chart-pr-truepace" style="width: 100%; height: 100%; display: block;"></canvas>
              </div>
            </div>
          </div>

          <div class="fp1-sectors-block pr-sectors-block" id="pr-sectors-container" style="margin-top: 24px; padding-top: 18px; border-top: 1px solid rgba(255, 255, 255, 0.08);">
            <div class="sector-card-title" style="margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 13px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: #fff;">&#x23F1;&#xFE0F; Track Sectors Analysis (T1 &middot; T2 &middot; T3 &middot; T4)</span>
                <span class="sector-card-badge" style="background: rgba(255,255,255,0.06); color: #94a3b8; font-size: 10px; font-weight: 700;">Stints Progression &amp; Split Times</span>
              </div>
              <div class="fp1-toggle-group" id="pr-sector-filter-group">
                <button type="button" class="fp1-toggle-btn active" id="pr-sec-btn-favs" onclick="setPrSectorRiderMode('favs')">Favorites (&#x2605;)</button>
                <button type="button" class="fp1-toggle-btn" id="pr-sec-btn-top5" onclick="setPrSectorRiderMode('top5')">Top 5</button>
                <button type="button" class="fp1-toggle-btn" id="pr-sec-btn-all" onclick="setPrSectorRiderMode('all')">All Riders</button>
              </div>
            </div>

            <div class="sector-grid-1row" id="pr-sector-grid">
              <div class="sector-card sector-card-t1">
                <div class="sector-card-title"><span>Sector 1 (T1)</span><span class="sector-card-badge badge-t1">T1</span></div>
                <div class="sector-canvas-container"><canvas id="chart-pr-sec-t1"></canvas></div>
              </div>
              <div class="sector-card sector-card-t2">
                <div class="sector-card-title"><span>Sector 2 (T2)</span><span class="sector-card-badge badge-t2">T2</span></div>
                <div class="sector-canvas-container"><canvas id="chart-pr-sec-t2"></canvas></div>
              </div>
              <div class="sector-card sector-card-t3">
                <div class="sector-card-title"><span>Sector 3 (T3)</span><span class="sector-card-badge badge-t3">T3</span></div>
                <div class="sector-canvas-container"><canvas id="chart-pr-sec-t3"></canvas></div>
              </div>
              <div class="sector-card sector-card-t4">
                <div class="sector-card-title"><span>Sector 4 (T4)</span><span class="sector-card-badge badge-t4">T4</span></div>
                <div class="sector-canvas-container"><canvas id="chart-pr-sec-t4"></canvas></div>
              </div>
            </div>
          </div>
        </div>

        <!-- FP2 ANALYSIS & STINTS STRATEGY SECTION -->
        <div class="sector-section" id="fp2-analysis-section" style="display: none;">
          <div class="sector-header">
            <div>
              <div class="sector-title">
                <span id="fp2-section-title-text">&#x23F1; FP2 - Free Practice 2 Analysis &amp; Stints Strategy</span>
                <span class="fp1-weather-badge" id="fp2-section-weather" style="display: none;"></span>
              </div>
              <div class="sector-subtitle" id="fp2-section-subtitle">Comparing favorite riders (&#x2605;) &middot; Stints progression, pace degradation, lap times density &amp; fastest lap per run</div>
            </div>
            <button class="win-btn" id="fp2-analysis-min-btn" onclick="toggleFp2AnalysisMinimize()" title="Minimize / Expand">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="fp2-analysis-min-icon">
                <path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
              </svg>
            </button>
          </div>
          <div class="progression-grid-unified" id="fp2-analysis-grid">
            <div class="sector-card" id="fp2-stints-card">
              <div class="sector-card-title">
                <span id="fp2-stints-title">Stints Progression</span>
                <span class="sector-card-badge" id="fp2-stints-badge">Run by Run &middot; Laps &amp; Pace</span>
              </div>
              <div class="progression-canvas-container">
                <canvas id="chart-fp2-stints"></canvas>
                <div id="fp2-tooltip"></div>
              </div>
            </div>

            <div class="sector-card" id="fp2-heatmap-card" style="display: none;">
              <div class="sector-card-title">
                <span>Tyre Choices Heatmap</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="fp2-heatmap-btn-matrix" onclick="setFp2HeatmapMode('matrix')">Matrix 3&times;3</button>
                  <button type="button" class="fp1-toggle-btn" id="fp2-heatmap-btn-riders" onclick="setFp2HeatmapMode('riders')">Riders</button>
                </div>
              </div>
              <div class="progression-canvas-container">
                <canvas id="chart-fp2-heatmap"></canvas>
                <div id="fp2-heatmap-tooltip"></div>
              </div>
            </div>

            <div class="sector-card" id="fp2-deg-card">
              <div class="sector-card-title">
                <span id="fp2-deg-title">Pace Degradation</span>
                <div class="fp1-toggle-group" id="fp2-deg-filter-group"></div>
              </div>
              <div class="progression-canvas-container" style="height: 258px;">
                <canvas id="chart-fp2-deg"></canvas>
                <div id="fp2-deg-tooltip"></div>
              </div>
              <div class="deg-stats-row" id="fp2-deg-stats-strip"></div>
            </div>

            <div class="sector-card" id="fp2-density-card">
              <div class="sector-card-title">
                <span>Lap Times Range &amp; Density</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="fp2-density-btn-runs" onclick="setFp2DensityMode('runs')">Progression</button>
                  <button type="button" class="fp1-toggle-btn" id="fp2-density-btn-overall" onclick="setFp2DensityMode('overall')">Overall</button>
                </div>
              </div>
              <div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;">
                <canvas id="chart-fp2-density" style="width: 100%; height: 100%; display: block;"></canvas>
              </div>
            </div>

            <div class="sector-card" id="fp2-truepace-card">
              <div class="sector-card-title">
                <span>True Pace &amp; Peak</span>
                <div class="fp1-toggle-group">
                  <button type="button" class="fp1-toggle-btn active" id="fp2-truepace-btn-top5" onclick="setFp2TruePaceK(5)">Top 5</button>
                  <button type="button" class="fp1-toggle-btn" id="fp2-truepace-btn-top8" onclick="setFp2TruePaceK(8)">Top 8</button>
                </div>
              </div>
              <div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;">
                <canvas id="chart-fp2-truepace" style="width: 100%; height: 100%; display: block;"></canvas>
              </div>
            </div>
          </div>

          <div class="fp1-sectors-block fp2-sectors-block" id="fp2-sectors-container" style="margin-top: 24px; padding-top: 18px; border-top: 1px solid rgba(255, 255, 255, 0.08);">
            <div class="sector-card-title" style="margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 13px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: #fff;">&#x23F1;&#xFE0F; Track Sectors Analysis (T1 &middot; T2 &middot; T3 &middot; T4)</span>
                <span class="sector-card-badge" style="background: rgba(255,255,255,0.06); color: #94a3b8; font-size: 10px; font-weight: 700;">Stints Progression &amp; Split Times</span>
              </div>
              <div class="fp1-toggle-group" id="fp2-sector-filter-group">
                <button type="button" class="fp1-toggle-btn active" id="fp2-sec-btn-favs" onclick="setFp2SectorRiderMode('favs')">Favorites (&#x2605;)</button>
                <button type="button" class="fp1-toggle-btn" id="fp2-sec-btn-top5" onclick="setFp2SectorRiderMode('top5')">Top 5</button>
                <button type="button" class="fp1-toggle-btn" id="fp2-sec-btn-all" onclick="setFp2SectorRiderMode('all')">All Riders</button>
              </div>
            </div>

            <div class="sector-grid-1row" id="fp2-sector-grid">
              <div class="sector-card sector-card-t1">
                <div class="sector-card-title"><span>Sector 1 (T1)</span><span class="sector-card-badge badge-t1">T1</span></div>
                <div class="sector-canvas-container"><canvas id="chart-fp2-sec-t1"></canvas></div>
              </div>
              <div class="sector-card sector-card-t2">
                <div class="sector-card-title"><span>Sector 2 (T2)</span><span class="sector-card-badge badge-t2">T2</span></div>
                <div class="sector-canvas-container"><canvas id="chart-fp2-sec-t2"></canvas></div>
              </div>
              <div class="sector-card sector-card-t3">
                <div class="sector-card-title"><span>Sector 3 (T3)</span><span class="sector-card-badge badge-t3">T3</span></div>
                <div class="sector-canvas-container"><canvas id="chart-fp2-sec-t3"></canvas></div>
              </div>
              <div class="sector-card sector-card-t4">
                <div class="sector-card-title"><span>Sector 4 (T4)</span><span class="sector-card-badge badge-t4">T4</span></div>
                <div class="sector-canvas-container"><canvas id="chart-fp2-sec-t4"></canvas></div>
              </div>
            </div>
          </div>
        </div>

        <!-- RACE: POSITION PROGRESSION & GAP TO LEADER -->
        <div class="sector-section" id="rac-progression-section" style="display: none;">
          <div class="sector-header">
            <div>
              <div class="sector-title">
                <span>📊 RACE - Progression, Gap to Leader, Pace Delta &amp; Lap Times Density</span>
                <span class="fp1-weather-badge" id="rac-section-weather" style="display: none;"></span>
              </div>
              <div class="sector-subtitle">Comparing favorite riders (★) &middot; Lap Chart, Gap to Leader, 3-Part Pace Delta &amp; Lap Time Distribution &middot; Excludes Lap 1 for Pace</div>
            </div>
            <button class="win-btn" onclick="toggleRacProgressionMinimize()" title="Minimize / Expand">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="rac-progression-min-icon"><path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
            </button>
          </div>
          <div class="progression-grid-unified" id="rac-progression-grid">
            <div class="sector-card">
              <div class="sector-card-title"><span>Position Progression (Lap Chart)</span></div>
              <div class="progression-canvas-container">
                <canvas id="chart-rac-lapchart"></canvas>
              </div>
            </div>
            <div class="sector-card">
              <div class="sector-card-title"><span>Gap to Leader</span></div>
              <div class="progression-canvas-container">
                <canvas id="chart-rac-gapchart"></canvas>
              </div>
            </div>
            <div class="sector-card" id="rac-pace-card">
              <div class="sector-card-title">
                <span>Pace Delta [3 Part Race]</span>
                <span class="sector-card-badge" id="rac-pace-badge">1/3 &middot; 2/3 &middot; 3/3</span>
              </div>
              <div class="progression-canvas-container">
                <canvas id="chart-rac-pace"></canvas>
              </div>
            </div>
            <div class="sector-card" id="rac-density-card">
              <div class="sector-card-title">
                <span>Lap Times Range &amp; Density</span>
                <span class="sector-card-badge" id="rac-density-badge">L2 - End &middot; Excludes Lap 1</span>
              </div>
              <div class="progression-canvas-container">
                <canvas id="chart-rac-density"></canvas>
              </div>
            </div>
          </div>
          <!-- TOP SPEED (js/fp1_analysis.js renderRaceSpeedCard) -->
          <div class="laptimes-block" id="rac-laptimes"></div>
          <div class="speed-block" id="rac-speed"></div>
          <!-- MANUFACTURERS (js/event_stats.js) -->
          <div class="ins-man-block" id="rac-manufacturers"></div>
        </div>

        <!-- RACE: SECTOR TIMES COMPARISON -->
        <div class="sector-section" id="sector-section" style="display: none;">
          <div class="sector-header">
            <div>
              <div class="sector-title">
                <span>⏱️ RACE - Lap-by-Lap Sector Times Comparison</span>
                <span class="fp1-weather-badge" id="sector-section-weather" style="display: none;"></span>
              </div>
              <div class="sector-subtitle">Comparing favorite riders (★) &middot; Sectors T1, T2, T3, T4 &middot; Excludes Lap 1 &amp; Final Lap</div>
            </div>
            <button class="win-btn" onclick="toggleSectorMinimize()" title="Minimize / Expand">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
            </button>
          </div>
          <div class="sector-grid-2x2">
            <div class="sector-card">
              <div class="sector-card-title"><span>Sector 1 (T1)</span><span class="sector-card-badge badge-t1">T1</span></div>
              <div class="sector-canvas-container"><canvas id="chart-sector-t1"></canvas></div>
            </div>
            <div class="sector-card">
              <div class="sector-card-title"><span>Sector 2 (T2)</span><span class="sector-card-badge badge-t2">T2</span></div>
              <div class="sector-canvas-container"><canvas id="chart-sector-t2"></canvas></div>
            </div>
            <div class="sector-card">
              <div class="sector-card-title"><span>Sector 3 (T3)</span><span class="sector-card-badge badge-t3">T3</span></div>
              <div class="sector-canvas-container"><canvas id="chart-sector-t3"></canvas></div>
            </div>
            <div class="sector-card">
              <div class="sector-card-title"><span>Sector 4 (T4)</span><span class="sector-card-badge badge-t4">T4</span></div>
              <div class="sector-canvas-container"><canvas id="chart-sector-t4"></canvas></div>
            </div>
          </div>
        </div>

        <div class="round-nav-bar">
          
          <div class="footer-social-inline">
            <div class="footer-social-title">Get in touch with ZioG</div>
            <div class="social-icons">
              <a class="social-icon" href="https://www.instagram.com/ziog.2/" target="_blank" rel="noopener" title="Instagram" style="color:#e1306c">
                <svg viewBox="0 0 24 24"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>
              </a>
              <a class="social-icon" href="https://www.youtube.com/@ZioG91" target="_blank" rel="noopener" title="YouTube" style="color:#ff0000">
                <svg viewBox="0 0 24 24"><path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z"/></svg>
              </a>
              <a class="social-icon" href="https://www.tiktok.com/@ziog91" target="_blank" rel="noopener" title="TikTok" style="color:#ccc">
                <svg viewBox="0 0 24 24"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.75a4.85 4.85 0 0 1-1.01-.06z"/></svg>
              </a>
              <a class="social-icon" href="https://www.facebook.com/mrandreagalassi/" target="_blank" rel="noopener" title="Facebook" style="color:#1877f2">
                <svg viewBox="0 0 24 24"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
              </a>
            </div>
          </div>
        </div>
      `;

      buildSidebarList();
      applySessionVisibility();
      if (typeof renderAllPracticeAnalysisSections === 'function') renderAllPracticeAnalysisSections(gp.short);
      else if (typeof renderFp1AnalysisSection === 'function') renderFp1AnalysisSection(gp.short);
      renderRacProgression(gp.short);
      renderSectorCharts(gp.short);
    }

    function getQueryParams() {
      const params = new URLSearchParams(window.location.search);
      let r = params.get('round') || '';
      if (/^\d+$/.test(r)) {
        r = 'R' + r.padStart(2, '0');
      }
      return {
        year: params.get('year') || '',
        round: r.toUpperCase()
      };
    }

    async function initEventPage() {
      const params = getQueryParams();
      const year = params.year || await siteSeasonYear();
      const seasonCal = await loadSeasonCalendar(year);
      GP_ROUNDS = (seasonCal && seasonCal.motogp_rounds) || [];
      if (!GP_ROUNDS.length) {
        document.body.insertAdjacentHTML('beforeend', '<p style="text-align:center;padding:40px;color:var(--text-sub)">No calendar available for ' + year + '.</p>');
        return;
      }
      let round = params.round;
      // No round in the link: open the latest GP that already has results.
      if (!round) {
        const latest = await latestRoundWithData(EVENT_CLASS.id, year, GP_ROUNDS);
        round = latest ? latest.round : GP_ROUNDS[0].round;
      }
      const roundIdx = GP_ROUNDS.findIndex(r => r.round === round || String(r.short || '').toUpperCase() === round);
      const gp = GP_ROUNDS[roundIdx >= 0 ? roundIdx : 0];
      // Shareable address: put year and GP in the link if they were not there
      if (!params.round || !params.year || params.round !== gp.round) {
        const q = new URLSearchParams(location.search);
        q.set('year', year); q.set('round', gp.round);
        history.replaceState(null, '', location.pathname + '?' + q.toString() + location.hash);
      }
      // Only this GP's data is downloaded (data/rounds/<year>/<class>/<SHORT>.json).
      await loadEventRoundData(EVENT_CLASS.id, year, gp.short);
      if (String(year) !== String(EVENT_CLASS.season)) await applySeasonRiderStyles(RIDER_STYLES, EVENT_CLASS.id, year);
      const prevGp = roundIdx > 0 ? GP_ROUNDS[roundIdx - 1] : null;
      const nextGp = roundIdx < GP_ROUNDS.length - 1 ? GP_ROUNDS[roundIdx + 1] : null;

      document.title = `${year} ${EVENT_CLASS.label} ${gp.round} · ${gp.name} · Overrevving`;
      if (window.SEO) SEO.update({
        title: `${EVENT_CLASS.label} ${gp.name} ${year}: results & analysis · Overrevving`,
        description: `${EVENT_CLASS.label} ${gp.name} ${year} at ${gp.circuit}: results, lap charts, sectors, race pace, stints and weather of every session.`,
        event: { name: `${EVENT_CLASS.label} ${gp.name} ${year}`, circuit: gp.circuit, location: gp.location, country: (gp.countryCode || '').toUpperCase(), dateText: gp.date, superEvent: `${EVENT_CLASS.label} World Championship ${year}` },
        breadcrumb: [['Overrevving', ''], [EVENT_CLASS.label, `category.html?cat=${EVENT_CLASS.id}`], [gp.name, null]]
      });

      let fp1Results = [];
      let prResults = [];
      let fp2Results = [];
      let q1Results = [];
      let q2Results = [];
      let gridResults = [];
      let raceResults = [];
      let weatherInfo = { track: 'Dry', weather: 'Partly-Cloudy', air: '34°C', ground: '54°C', humidity: '42%' };

      if (typeof STATIC_EVENT_DATA !== 'undefined' && STATIC_EVENT_DATA[gp.short]) {
        const evData = STATIC_EVENT_DATA[gp.short];
        if (evData.fp1) fp1Results = evData.fp1;
        if (evData.pr) prResults = evData.pr;
        if (evData.fp2) fp2Results = evData.fp2;
        if (evData.q1) q1Results = evData.q1;
        if (evData.q2) q2Results = evData.q2;
        if (evData.grid) gridResults = evData.grid;
        if (evData.race) raceResults = evData.race;
      }

      renderPageLayout(year, gp, prevGp, nextGp, weatherInfo, fp1Results, prResults, fp2Results, q1Results, q2Results, gridResults, raceResults);
    }

    document.addEventListener('DOMContentLoaded', initEventPage);
