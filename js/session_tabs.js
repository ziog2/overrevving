// Overrevving – session tabs on the MotoGP / Moto2 / Moto3 / WorldSBK event pages, like the F1 weekend page:
// a bar of session buttons at the top and one session shown at a time (classification + its analysis).
// On a phone the sessions are side by side in a horizontal scroll-snap track, so you can swipe between them.
// The pages render as before; this script only regroups the session columns and sections they draw.
(function () {
  'use strict';

  // Order of the tabs. cards = data-session of the classification columns, sections = ids of the analysis blocks.
  var GROUPS = [
    { id: 'forecast', label: 'Forecast', cards: ['forecast'], sections: [] },
    { id: 'fp1', label: 'FP1', cards: ['fp1'], sections: ['fp1-analysis-section'] },
    { id: 'pr', label: 'Practice', cards: ['pr'], sections: ['pr-analysis-section'] },
    { id: 'fp2', label: 'FP2', cards: ['fp2'], sections: ['fp2-analysis-section'] },
    { id: 'spq', label: 'Sprint Quali', cards: ['spq'], sections: [] },
    { id: 'fp3', label: 'FP3', cards: ['fp3'], sections: ['fp3-analysis-section'] },
    { id: 'q', label: 'Qualifying', cards: ['q1', 'q2', 'grid'], sections: [] },
    { id: 'sp', label: 'Superpole', cards: ['sp'], sections: ['sp-analysis-section'] },
    { id: 'sprint', label: 'Sprint', cards: ['sprint'], sections: ['spr-progression-section'], race: true },
    { id: 'race1', label: 'Race 1', cards: ['race1'], sections: ['r1-progression-section'], race: true },
    { id: 'wup', label: 'Warm Up', cards: ['wup'], sections: [] },
    { id: 'spr', label: 'SP Race', cards: ['spr'], sections: ['spr-progression-section'], race: true },
    { id: 'race2', label: 'Race 2', cards: ['race2', 'points'], sections: ['r2-progression-section'], race: true },
    { id: 'race', label: 'Race', cards: ['race', 'gp'], sections: ['rac-progression-section', 'sector-section'], race: true }
  ];

  // event_mx.html has its own list (js/event_mx.js)
  if (window.EVENT_SESSION_TABS) GROUPS = window.EVENT_SESSION_TABS;

  // On a computer the classification stands beside the first charts of its section
  var wide = window.matchMedia('(min-width: 1200px)');
  function place(panel) {
    var box = panel.querySelector('.st-cards'), note = panel.querySelector('.gp-ai');
    if (!box) return;
    var section = Array.prototype.filter.call(panel.querySelectorAll('.sector-section'), function (s) {
      return s.style.display !== 'none' && s.querySelector(':scope > .progression-grid-unified');
    })[0];
    panel.querySelectorAll('.st-wide').forEach(function (s) { s.classList.remove('st-wide', 'st-tall'); });
    if (wide.matches && section) {
      section.classList.add('st-wide');
      section.classList.toggle('st-tall', box.children.length > 1);
      section.prepend(box);
      if (note) panel.prepend(note);
    } else {
      panel.prepend(box);
      if (note) box.after(note);
    }
  }
  function announce(built) {
    document.dispatchEvent(new CustomEvent('session-tab', { detail: { id: groups[active].id, built: built } }));
  }

  var bar, track, panels = [], groups = [], active = -1, ro, observer, scrollTimer, trackWidth = 0, building = false;

  function groupOf(id) {
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].id === id || groups[i].cards.indexOf(id) >= 0) return i;
    }
    return -1;
  }

  function cardHasData(card) {
    return Array.prototype.some.call(card.querySelectorAll('tbody tr'), function (tr) { return !tr.querySelector('td[colspan]'); });
  }

  function build() {
    var wrapper = document.querySelector('.grid-wrapper-event');
    if (!wrapper || building) return;
    var main = wrapper.parentElement;
    building = true;
    if (bar) bar.remove();
    if (track) track.remove();
    panels = []; groups = [];

    bar = document.createElement('div');
    bar.className = 'toggle-bar session-bar st-bar';
    bar.setAttribute('role', 'tablist');
    track = document.createElement('div');
    track.className = 'st-track';

    GROUPS.forEach(function (g) {
      var cards = g.cards.map(function (c) { return wrapper.querySelector('.col-card[data-session="' + c + '"]'); }).filter(Boolean);
      var sections = g.sections.map(function (id) { return document.getElementById(id); }).filter(Boolean);
      if (!cards.length) return;
      var panel = document.createElement('div');
      panel.className = 'st-panel';
      panel.setAttribute('role', 'tabpanel');
      if (cards.length) {
        var box = document.createElement('div');
        box.className = 'st-cards';
        cards.forEach(function (c) { box.appendChild(c); });
        panel.appendChild(box);
      }
      sections.forEach(function (s) { if (!panel.contains(s)) panel.appendChild(s); });
      if (g.race) {  // AI commentary, filled by js/event_stats.js
        var note = document.createElement('div');
        note.className = 'gp-ai';
        note.id = 'gp-ai-' + g.id;
        panel.appendChild(note);
      }
      place(panel);
      // The points of the weekend, already there after its first race, do not make the last race run
      var own = cards.filter(function (c) { return !/^(gp|points)$/.test(c.dataset.session); });
      g = Object.assign({}, g, { hasData: (own.length ? own : cards).some(cardHasData) });
      groups.push(g);
      panels.push(panel);
      track.appendChild(panel);
    });
    if (!panels.length) { building = false; return; }

    bar.innerHTML = groups.map(function (g, i) {
      return '<button type="button" role="tab" class="toggle-btn' + (g.hasData ? '' : ' st-empty') + '" data-i="' + i + '">' + g.label + '</button>';
    }).join('');
    wrapper.style.display = 'none';
    document.body.classList.add('has-session-tabs');
    // Tabs first, then what changes with them: key numbers, official PDFs, the session
    wrapper.after.apply(wrapper, [bar, document.getElementById('race-insights'), document.getElementById('pdf-bar'), track].filter(Boolean));

    bar.addEventListener('click', function (e) {
      var b = e.target.closest('.toggle-btn'); if (!b) return;
      select(+b.dataset.i, true, true);
    });
    track.addEventListener('scroll', function () {
      clearTimeout(scrollTimer);
      // The track changed width (phone turned, page hidden for a moment): not a swipe, stay on the session
      if (track.clientWidth !== trackWidth) {
        trackWidth = track.clientWidth;
        if (trackWidth) track.scrollLeft = active * trackWidth;
        return;
      }
      scrollTimer = setTimeout(function () {
        if (!track.clientWidth) return;
        var i = Math.round(track.scrollLeft / track.clientWidth);
        if (i !== active && i >= 0 && i < panels.length) select(i, false, false);
      }, 90);
    }, { passive: true });

    if (!ro && window.ResizeObserver) ro = new ResizeObserver(fitHeight);
    var want = new URLSearchParams(location.search).get('session');
    var start = want ? groupOf(want) : -1;
    if (start < 0) {
      start = 0;
      groups.forEach(function (g, i) { if (g.hasData) start = i; });
    }
    active = -1;
    select(start, false, false, true);
    announce(true);
    building = false;
  }

  function fitHeight() {
    if (track && panels[active]) track.style.height = panels[active].offsetHeight + 'px';
  }

  function select(i, scrollTrack, fromBar, instant) {
    if (i < 0 || i >= panels.length) return;
    if (ro && panels[active]) ro.unobserve(panels[active]);
    active = i;
    trackWidth = track.clientWidth;
    Array.prototype.forEach.call(bar.children, function (b, k) {
      b.classList.toggle('active', k === i);
      b.setAttribute('aria-selected', k === i ? 'true' : 'false');
    });
    panels.forEach(function (p, k) { p.classList.toggle('st-active', k === i); p.setAttribute('aria-hidden', k === i ? 'false' : 'true'); });
    fitHeight();
    if (ro) ro.observe(panels[i]);
    if (scrollTrack || instant) track.scrollTo({ left: i * track.clientWidth, behavior: instant ? 'auto' : 'smooth' });
    var btn = bar.children[i];
    if (btn && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: btn.offsetLeft - (bar.clientWidth - btn.offsetWidth) / 2, behavior: instant ? 'auto' : 'smooth' });
    if (!instant) {
      announce(false);
      var q = new URLSearchParams(location.search);
      q.set('session', groups[i].id);
      history.replaceState(null, '', location.pathname + '?' + q.toString() + location.hash);
      // A swipe keeps the page where it is; only a tap on the bar (scrolled out of view) brings it back
      var top = bar.getBoundingClientRect().top;
      if (fromBar && top < 0) window.scrollBy({ top: top - 80, behavior: 'smooth' });
    }
    // Charts drawn in a panel that was off screen pick up their size
    window.dispatchEvent(new Event('resize'));
    requestAnimationFrame(function () {
      if (!window.Chart || !Chart.getChart || !panels[i]) return;
      Array.prototype.forEach.call(panels[i].querySelectorAll('canvas'), function (c) {
        var chart = Chart.getChart(c), box = c.parentElement;
        if (chart && chart.options.responsive && box.clientWidth && Math.abs(chart.width - box.clientWidth) > 1) chart.resize();
      });
    });
  }

  // Deep links (?session=race) and the 🔗 buttons of the columns
  window.sessionTabsOpen = function (id) {
    var i = groupOf(id);
    if (i >= 0) { select(i, true, false); return true; }
    return false;
  };

  window.sessionTabsCurrent = function () { return groups[active] ? groups[active].id : ''; };

  wide.addEventListener('change', function () {
    panels.forEach(place);
    window.dispatchEvent(new Event('resize'));
  });

  window.addEventListener('resize', function () {
    if (!track || active < 0) return;
    trackWidth = track.clientWidth;
    track.scrollLeft = active * trackWidth;
    fitHeight();
  });

  function watch() {
    // The pages draw their content after loading the data (and may draw it again): regroup each time.
    observer = new MutationObserver(function () {
      var w = document.querySelector('.grid-wrapper-event');
      if (w && w.style.display !== 'none' && !building) build();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    build();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();
})();
