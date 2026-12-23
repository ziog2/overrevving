// Rider colours of a season worked out from the teams of that season.
// Used for seasons without a hand-made colour table (2024, 2025, ...) and for
// WorldSBK in every season: every
// rider gets the livery colour of the team he raced for that year; team-mates
// share the colour, the first in the standings with a solid line, the others
// dashed. Teams without a known colour get one from a spare palette.
(function (root) {
  'use strict';
  // First match wins: put the more specific names first.
  var TEAM_COLOURS = [
    // WorldSBK (before the generic make names below)
    ['aruba', '#e74c3c'], ['barni', '#f5b7b1'], ['bimota', '#d4145a'], ['kawasaki', '#66cc33'],
    ['pata', '#0055ff'], ['gytr', '#3388ff'], ['grt', '#3388ff'], ['bmw', '#ffffff'],
    ['goeleven', '#f1c40f'], ['motocorsa', '#e67e22'], ['mgm', '#9b59b6'], ['bonovo', '#9b59b6'],
    ['superbike advocates', '#00cec9'], ['motoxracing', '#fd79a8'],
    // Grand Prix
    ['pramac yamaha', '#3388ff'], ['yamaha pramac', '#3388ff'], ['pramac', '#a35bd1'],
    ['ducati lenovo', '#e74c3c'], ['gresini', '#9cb2e6'], ['vr46 master camp', '#0055ff'], ['vr46', '#d8ff00'],
    ['aprilia racing', '#a8b0bd'], ['trackhouse', '#8ec0e4'], ['ktm tech3', '#ff9f43'], ['gasgas', '#c8102e'],
    ['tech3', '#ff9f43'], ['ktm factory', '#ff6600'], ['ktm ajo', '#1f4fd1'], ['ajo', '#1f4fd1'],
    ['monster energy yamaha', '#0055ff'], ['repsol honda', '#ff0000'], ['honda hrc', '#ff0000'], ['lcr', '#ffffff'],
    ['marc vds', '#afb9b9'], ['team asia', '#ff4d4d'], ['intact', '#009bb4'], ['liqui moly', '#009bb4'],
    ['american racing', '#0d34b2'], ['qjmotor', '#d80c24'], ['msi', '#d80c24'], ['italtrans', '#f5f5f5'],
    ['speed up', '#f24d44'], ['fantic', '#133a72'], ['mt helmets', '#106ba9'], ['klint', '#2ecc71'],
    ['sync speed up', '#f24d44'], ['leopard', '#00b4a0'], ['aspar', '#ffd400'], ['cfmoto', '#1abc9c'],
    ['sic58', '#e84393'], ['snipers', '#27ae60'], ['boe', '#e67e22'], ['rivacold', '#f1c40f'],
    ['level up', '#8e44ad'], ['cip', '#7f8c8d'], ['mlav', '#c0392b'], ['gryd', '#16a085'], ['sprinta', '#16a085'],
    ['husqvarna', '#2c3e8f'], ['red bull ktm', '#ff6600'], ['yamaha', '#0055ff'], ['honda', '#ff0000'],
  ];
  // MXGP, MX2 and Supercross: main teams first, then the makes (riders without a known team)
  var OFFROAD_COLOURS = [
    ['star racing', '#0055ff'], ['monster energy yamaha', '#0055ff'], ['hrc', '#ff0000'], ['red bull ktm', '#ff6600'],
    ['pro circuit', '#66cc33'], ['kawasaki racing team', '#66cc33'], ['monster energy kawasaki', '#66cc33'],
    ['nestaan husqvarna', '#ffffff'], ['rockstar energy husqvarna', '#ffffff'], ['ecstar', '#f1c40f'], ['ducati', '#d4145a'],
    ['quad lock', '#ff9aa2'], ['clubmx', '#74b9ff'], ['triumph', '#a8b0bd'], ['fantic', '#00cec9'], ['gasgas', '#e84393'],
    ['suzuki', '#f1c40f'], ['kawasaki', '#66cc33'], ['yamaha', '#0055ff'], ['honda', '#ff0000'], ['ktm', '#ff6600'],
    ['husqvarna', '#ffffff'], ['beta', '#a29bfe'], ['tm moto', '#00b0ff']
  ];
  var SPARE = ['#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#1abc9c', '#e67e22', '#00b0ff', '#ec4899', '#84cc16',
    '#fd79a8', '#00cec9', '#fdcb6e', '#6c5ce7', '#e17055', '#55efc4', '#fab1a0', '#74b9ff', '#a29bfe'];
  var DASHES = [null, [6, 4], [4, 4], [3, 3], [2, 2]];

  function riderCode(name, number) {
    var w = String(name || '').trim().split(/\s+/);
    var init = (w[0] || 'X').charAt(0) + (w[w.length - 1] || 'X').charAt(0);
    return init.toUpperCase() + (number != null && number !== '' ? String(number) : '');
  }

  // riders: standings rows ({ name, team, number }) in championship order.
  function teamRiderStyles(riders, cat) {
    var offroad = root.siteOffroad && root.siteOffroad(cat), colours = offroad ? OFFROAD_COLOURS : TEAM_COLOURS;
    var out = {}, teamColour = {}, used = {}, perTeam = {}, spare = 0;
    (riders || []).forEach(function (r) {
      if (!r || !r.name) return;
      var team = String(r.team || (offroad && r.bike) || '').trim() || ('#' + r.name);
      if (offroad) team = team.replace(/ \([^()]*\)$/, ''); // "Red Bull KTM (Adamo)" and "(Coenen)": one livery
      if (!teamColour[team]) {
        var t = team.toLowerCase(), c = null;
        for (var i = 0; i < colours.length && !c; i++) {
          if (t.indexOf(colours[i][0]) !== -1 && !used[colours[i][1]]) c = colours[i][1];
        }
        while (!c && spare < SPARE.length * 2) {
          var s = SPARE[spare++ % SPARE.length];
          if (!used[s] || spare > SPARE.length) c = s;
        }
        teamColour[team] = c || '#9aa0a6';
        used[teamColour[team]] = true;
      }
      var n = perTeam[team] = (perTeam[team] || 0) + 1;
      var style = { color: teamColour[team], code: riderCode(r.name, r.number) };
      var dash = DASHES[Math.min(n - 1, DASHES.length - 1)];
      if (dash) style.borderDash = dash;
      out[r.name] = style;
    });
    return out;
  }

  // Replaces the content of `target` (the page's colour table) with the colours
  // of `year`, from that season's standings. Resolves to target.
  function applySeasonRiderStyles(target, cat, year) {
    if (typeof root.loadSeasonRecord !== 'function') return Promise.resolve(target);
    return root.loadSeasonRecord(year, [cat]).then(function (rec) {
      var styles = teamRiderStyles((rec && rec[cat]) || [], cat);
      if (!Object.keys(styles).length) return target;
      Object.keys(target).forEach(function (k) { delete target[k]; });
      Object.assign(target, styles);
      return target;
    }).catch(function () { return target; });
  }

  root.riderCode = riderCode;
  root.teamRiderStyles = teamRiderStyles;
  root.applySeasonRiderStyles = applySeasonRiderStyles;
})(typeof window !== 'undefined' ? window : globalThis);
