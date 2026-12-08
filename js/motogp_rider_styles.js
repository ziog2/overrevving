// Season-scoped MotoGP rider colors & line dash styles.
// Keeping styles indexed by season year guarantees that each season (2026, 2027, ...)
// permanently preserves its own livery colors and teammate dash assignments.
(function (root) {
  const FALLBACK_COLORS = [
    '#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6',
    '#1abc9c', '#e67e22', '#00b0ff', '#ec4899', '#84cc16'
  ];

  const MOTOGP_RIDER_STYLES_BY_YEAR = {
    2026: {
      // Ducati Lenovo Team
      'Marc Marquez':          { color: '#e74c3c', code: 'MM93' },
      'Francesco Bagnaia':     { color: '#e74c3c', borderDash: [6, 4], code: 'FB63' },
      'Michele Pirro':         { color: '#e74c3c', borderDash: [4, 4], code: 'MP51' },

      // Aprilia Racing
      'Marco Bezzecchi':       { color: '#a8b0bd', code: 'MB72' },
      'Jorge Martin':          { color: '#a8b0bd', borderDash: [6, 4], code: 'JM89' },
      'Lorenzo Savadori':      { color: '#a8b0bd', borderDash: [4, 4], code: 'LS32' },

      // Pertamina Enduro VR46 Racing Team
      'Fabio Di Giannantonio': { color: '#d8ff00', code: 'FG49' },
      'Franco Morbidelli':     { color: '#d8ff00', borderDash: [6, 4], code: 'FM21' },

      // Trackhouse MotoGP Team
      'Ai Ogura':              { color: '#8ec0e4', code: 'AO79' },
      'Raul Fernandez':        { color: '#8ec0e4', borderDash: [6, 4], code: 'RF25' },

      // Red Bull KTM Factory Racing
      'Pedro Acosta':          { color: '#ff6600', code: 'PA37' },
      'Brad Binder':           { color: '#ff6600', borderDash: [6, 4], code: 'BB33' },
      'Pol Espargaro':         { color: '#ff6600', borderDash: [4, 4], code: 'PE44' },
      'Dani Pedrosa':          { color: '#ff6600', borderDash: [3, 3], code: 'DP26' },

      // Honda HRC Castrol
      'Luca Marini':           { color: '#ff0000', code: 'LM10' },
      'Joan Mir':              { color: '#ff0000', borderDash: [6, 4], code: 'JM36' },
      'Aleix Espargaro':       { color: '#ff0000', borderDash: [4, 4], code: 'AE41' },

      // BK8 Gresini Racing MotoGP
      'Alex Marquez':          { color: '#9cb2e6', code: 'AM73' },
      'Fermin Aldeguer':       { color: '#9cb2e6', borderDash: [6, 4], code: 'FA54' },

      // Red Bull KTM Tech3
      'Enea Bastianini':       { color: '#ff9f43', code: 'EB23' },
      'Maverick Viñales':      { color: '#ff9f43', borderDash: [6, 4], code: 'MV12' },
      'Maverick Vinales':      { color: '#ff9f43', borderDash: [6, 4], code: 'MV12' },

      // Monster Energy Yamaha MotoGP
      'Fabio Quartararo':      { color: '#0055ff', code: 'FQ20' },
      'Alex Rins':             { color: '#0055ff', borderDash: [6, 4], code: 'AR42' },
      'Augusto Fernandez':     { color: '#0055ff', borderDash: [4, 4], code: 'AF47' },
      'Andrea Dovizioso':      { color: '#0055ff', borderDash: [3, 3], code: 'AD04' },

      // Prima Pramac Yamaha MotoGP
      'Jack Miller':           { color: '#3388ff', code: 'JM43' },
      'Toprak Razgatlioglu':   { color: '#3388ff', borderDash: [6, 4], code: 'TR07' },

      // LCR Honda
      'Diogo Moreira':         { color: '#ffffff', code: 'DM11' },
      'Johann Zarco':          { color: '#ffffff', borderDash: [6, 4], code: 'JZ5' },
      'Somkiat Chantra':       { color: '#ffffff', borderDash: [6, 4], code: 'SC35' },
      'Cal Crutchlow':         { color: '#ffffff', borderDash: [6, 4], code: 'CC35' },

      // 2026 Post-Season Test Debutants / Guests (distinct colors without clashing with 2026 regulars)
      'Nicolo Bulega':         { color: '#2ecc71', code: 'NB16' },
      'Daniel Holgado':        { color: '#00b0ff', code: 'DH96' },
      'David Alonso':          { color: '#1abc9c', code: 'DA80' },
      'Senna Agius':           { color: '#ec4899', code: 'SA81' },
      'Izan Guevara':          { color: '#9b59b6', code: 'IG28' }
    },

    2027: {
      // Ducati Lenovo Team
      'Marc Marquez':          { color: '#e74c3c', code: 'MM93' },
      'Pedro Acosta':          { color: '#e74c3c', borderDash: [6, 4], code: 'PA37' },

      // Aprilia Racing
      'Marco Bezzecchi':       { color: '#a8b0bd', code: 'MB72' },
      'Francesco Bagnaia':     { color: '#a8b0bd', borderDash: [6, 4], code: 'FB63' },

      // Pertamina Enduro VR46 Racing Team
      'Fermin Aldeguer':       { color: '#d8ff00', code: 'FA54' },
      'Nicolo Bulega':         { color: '#d8ff00', borderDash: [6, 4], code: 'NB16' },

      // Trackhouse MotoGP Team
      'Raul Fernandez':        { color: '#8ec0e4', code: 'RF25' },
      'Enea Bastianini':       { color: '#8ec0e4', borderDash: [6, 4], code: 'EB33' },

      // Red Bull KTM Factory Racing
      'Fabio Di Giannantonio': { color: '#ff6600', code: 'FG49' },
      'Alex Marquez':          { color: '#ff6600', borderDash: [6, 4], code: 'AM73' },
      'Pol Espargaro':         { color: '#ff6600', borderDash: [4, 4], code: 'PE44' },

      // Honda HRC Castrol
      'Fabio Quartararo':      { color: '#ff0000', code: 'FQ20' },
      'Diogo Moreira':         { color: '#ff0000', borderDash: [6, 4], code: 'DM11' },

      // BK8 Gresini Racing MotoGP
      'Daniel Holgado':        { color: '#9cb2e6', code: 'DH96' },
      'Joan Mir':              { color: '#9cb2e6', borderDash: [6, 4], code: 'JM36' },

      // Tech3 Racing
      'Senna Agius':           { color: '#ff9f43', code: 'SA81' },
      'Luca Marini':           { color: '#ff9f43', borderDash: [6, 4], code: 'LM10' },

      // Yamaha Factory Racing Team
      'Ai Ogura':              { color: '#0055ff', code: 'AO79' },
      'Jorge Martin':          { color: '#0055ff', borderDash: [6, 4], code: 'JM89' },

      // Prima Pramac Yamaha MotoGP
      'Augusto Fernandez':     { color: '#3388ff', code: 'AF47' },
      'Izan Guevara':          { color: '#3388ff', borderDash: [6, 4], code: 'IG28' },

      // LCR Honda
      'Johann Zarco':          { color: '#ffffff', code: 'JZ5' },
      'David Alonso':          { color: '#ffffff', borderDash: [6, 4], code: 'DA80' }
    }
  };

  function normalizeKey(name) {
    if (!name) return '';
    return String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function getMotoGPRiderStyles(year) {
    // Missing year: the season shown by the site (OVR_SEASON_YEAR), else the latest season
    // that has already started by calendar year, so next year's line-ups never leak into this one.
    const years = Object.keys(MOTOGP_RIDER_STYLES_BY_YEAR).map(Number).sort((a, b) => b - a);
    const thisYear = new Date().getFullYear();
    const y = Number(year) || Number(root.OVR_SEASON_YEAR) || years.find(v => v <= thisYear) || years[years.length - 1];
    // A season without its own table (e.g. 2024, 2025) gets an empty one, filled
    // with that season's team colours by applySeasonRiderStyles (js/team_colors.js):
    // never the colours of another season.
    if (!MOTOGP_RIDER_STYLES_BY_YEAR[y] && Number(year)) {
      MOTOGP_RIDER_STYLES_BY_YEAR[y] = Object.defineProperty({}, '__auto', { value: true });
    }
    return MOTOGP_RIDER_STYLES_BY_YEAR[y] || MOTOGP_RIDER_STYLES_BY_YEAR[years[0]];
  }

  // True when the season has a hand-made colour table.
  function hasMotoGPRiderStyles(year) {
    const t = MOTOGP_RIDER_STYLES_BY_YEAR[Number(year)];
    return Boolean(t && !t.__auto);
  }

  function getMotoGPRiderStyle(riderName, year, fallbackIdx) {
    const palette = getMotoGPRiderStyles(year);
    if (riderName) {
      if (palette[riderName]) return palette[riderName];
      const target = normalizeKey(riderName);
      for (const k of Object.keys(palette)) {
        if (normalizeKey(k) === target) return palette[k];
      }
    }
    const idx = typeof fallbackIdx === 'number' ? fallbackIdx : 0;
    return { color: FALLBACK_COLORS[idx % FALLBACK_COLORS.length] };
  }

  root.MOTOGP_RIDER_STYLES_BY_YEAR = MOTOGP_RIDER_STYLES_BY_YEAR;
  root.getMotoGPRiderStyles = getMotoGPRiderStyles;
  root.getMotoGPRiderStyle = getMotoGPRiderStyle;
  root.hasMotoGPRiderStyles = hasMotoGPRiderStyles;
})(typeof window !== 'undefined' ? window : globalThis);
