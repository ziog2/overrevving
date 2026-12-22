const fs = require('fs');
const path = require('path');
const https = require('https');
const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');

const HEADERS_BASE = {
  'Content-Type': 'application/json',
  'User-Agent': 'Mozilla/5.0 (compatible; GitHubActions-MotorsportUpdater/1.0)'
};

function httpsGet(url, extraHeaders = {}, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const options = {
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: 'GET',
      headers: { ...HEADERS_BASE, ...extraHeaders }
    };
    const req = https.request(options, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        return httpsGet(nextUrl, extraHeaders, redirectsLeft - 1).then(resolve, reject);
      }
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(JSON.parse(data)); } catch(e) { resolve(data); }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Timeout ' + url)); });
    req.end();
  });
}

function httpsGetBuffer(url) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const options = {
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: 'GET',
      headers: { 'User-Agent': 'Mozilla/5.0' }
    };
    const req = https.request(options, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(Buffer.concat(chunks));
        } else {
          reject(new Error(`HTTP ${res.statusCode}`));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(); reject(new Error('Timeout ' + url)); });
    req.end();
  });
}

function httpsPut(url, bodyObj, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const bodyStr = JSON.stringify(bodyObj);
    const options = {
      hostname: parsed.hostname,
      path: parsed.pathname + parsed.search,
      method: 'PUT',
      headers: {
        ...HEADERS_BASE,
        'Content-Length': Buffer.byteLength(bodyStr),
        ...extraHeaders
      }
    };
    const req = https.request(options, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(data);
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data}`));
        }
      });
    });
    req.on('error', reject);
    req.write(bodyStr);
    req.end();
  });
}

// ---- Parse Dorna PDF buffer for Constructors & Teams (exact admin.html algorithm) ----
async function parsePdfStatsBuffer(buffer) {
  const data = new Uint8Array(buffer);
  const pdf = await pdfjsLib.getDocument({ data }).promise;

  let targetPage = null;
  let targetTokens = null;
  for (let p = pdf.numPages; p >= 1; p--) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const fullText = content.items.map(it => it.str).join(' ');
    if (fullText.includes('Constructor') && fullText.includes('Team')) {
      targetPage = page;
      targetTokens = content;
      break;
    }
  }
  if (!targetPage) return { teams: [], constructors: [] };

  const pageH = targetPage.getViewport({ scale: 1 }).height;
  const tokens = targetTokens.items
    .filter(it => it.str && it.str.trim())
    .map(it => ({ text: it.str.trim(), x: it.transform[4], y: pageH - it.transform[5] }));

  return parseTeamsAndConstructors(tokens);
}

function parseTeamsAndConstructors(tokens) {
  const constructorHeaderTok = tokens.find(t => t.text === 'Constructor');
  const teamHeaderTok = tokens.find(t => t.text === 'Team');
  if (!constructorHeaderTok || !teamHeaderTok) return { teams: [], constructors: [] };

  const headerRowTokens = tokens
    .filter(t => Math.abs(t.y - constructorHeaderTok.y) <= 6 || Math.abs(t.y - teamHeaderTok.y) <= 6)
    .sort((a, b) => a.x - b.x);

  const constructorNames = [];
  const teamNames = [];
  let mode = null;
  for (const t of headerRowTokens) {
    if (t.text === 'Constructor') { mode = 'constructor'; continue; }
    if (t.text === 'Team') { mode = 'team'; continue; }
    if (mode === 'constructor') constructorNames.push({ x: t.x, name: t.text });
    else if (mode === 'team') teamNames.push({ x: t.x, name: t.text });
  }

  const pointsLabelToks = tokens.filter(t => t.text === 'Points');
  const pointsRowYmin = pointsLabelToks.length ? Math.min(...pointsLabelToks.map(t => t.y)) : 375;
  const pointsRowYmax = pointsLabelToks.length ? Math.max(...pointsLabelToks.map(t => t.y)) : 385;

  const pointsCandidates = tokens.filter(t =>
    /^\d{1,4}(\.\d+)?$/.test(t.text) && t.y > pointsRowYmin - 20 && t.y < pointsRowYmax + 5
  );

  function matchPoints(nameList) {
    return nameList.map(n => {
      let best = null, bestDist = Infinity;
      for (const p of pointsCandidates) {
        const dist = Math.abs(p.x - n.x);
        if (dist < bestDist) { bestDist = dist; best = p; }
      }
      return best && bestDist < 2 ? { name: n.name, pts: parseFloat(best.text) } : null;
    }).filter(Boolean);
  }

  const constructors = matchPoints(constructorNames).sort((a, b) => b.pts - a.pts);
  const teams = matchPoints(teamNames).sort((a, b) => b.pts - a.pts);

  return { teams, constructors };
}

// ---- Main Execution ----
async function main() {
  console.log('Avvio routine aggiornamento classifiche...');

  // 1. Carica database attuale: prima da file locale data/standings_latest.json, poi fallback a JSONBin
  const LOCAL_STANDINGS_PATH = path.resolve(__dirname, '..', '..', 'data', 'standings_latest.json');
  let current = {};
  if (fs.existsSync(LOCAL_STANDINGS_PATH)) {
    try {
      current = JSON.parse(fs.readFileSync(LOCAL_STANDINGS_PATH, 'utf8'));
      console.log('✓ Dati attuali caricati da data/standings_latest.json');
    } catch (err) {
      console.warn('Avviso lettura data/standings_latest.json:', err.message);
    }
  }



  const results = {};

  // 2. API MotoGP / Moto2 / Moto3 Piloti + Session History
  // Season in progress: data/season.json (switched by season_rollover.js)
  const SEASON = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', 'data', 'season.json'), 'utf8'));
  const SEASON_YEAR = Number(SEASON.year);
  const SEASON_UUID = SEASON.motogp_season_uuid;
  const CATEGORY_CONFIG = {
    motogp: { uuid: "e8c110ad-64aa-4e8e-8a86-f2f152f6a942", localPdf: "data/MGP.pdf", pdfCat: "MotoGP", label: "MotoGP" },
    moto2:  { uuid: "549640b8-fd9c-4245-acfd-60e4bc38b25c", localPdf: "data/M2.pdf",  pdfCat: "Moto2",  label: "Moto2" },
    moto3:  { uuid: "954f7e65-2ef2-4423-b949-4961cc603e45", localPdf: "data/M3.pdf",  pdfCat: "Moto3",  label: "Moto3" },
  };

  for (const [catId, cfg] of Object.entries(CATEGORY_CONFIG)) {
    try {
      const eventsUrl = `https://api.motogp.pulselive.com/motogp/v1/results/events?seasonUuid=${SEASON_UUID}&categoryUuid=${cfg.uuid}`;
      const events = await httpsGet(eventsUrl);
      const todayISO = new Date().toISOString().slice(0, 10);
      const finishedEvents = (Array.isArray(events) ? events : []).filter(ev =>
        ev && (ev.status === 'FINISHED' || (ev.status === 'CURRENT' && ev.date_end && ev.date_end <= todayISO)) && !String(ev.short_name || '').endsWith('1') && !String(ev.short_name || '').endsWith('2') && !String(ev.short_name || '').endsWith('3')
      );
      const gpShortNames = finishedEvents.map(ev => ev.short_name);
      const gpEventsMap = {};
      finishedEvents.forEach(ev => { gpEventsMap[ev.short_name] = ev.id; });

      // v1 /results/standings answers 410 "deprecated" since Dec 2026: v2 world-standings.
      const standingsUrl = `https://api.motogp.pulselive.com/motogp/v2/results/world-standings?season=${SEASON_UUID}&category=${cfg.uuid}&type=rider`;
      const standingsData = await httpsGet(standingsUrl);
      const standings = (standingsData.classification && standingsData.classification.rider) || [];

      const officialPts = {};
      const riderInfo = {}; // team, manufacturer, number, nationality for the standings tables
      const own = (o, k) => (o && Object.prototype.hasOwnProperty.call(o, k)) ? o[k] : undefined;
      const pickName = v => (v && typeof v === 'object') ? (v.name || v.full_name || v.short_name || '') : (typeof v === 'string' ? v : '');
      for (const c of standings) {
        if (!c.rider || !c.rider.full_name) continue;
        let name = c.rider.full_name.trim();
        if (name.includes("Vinales") || name.includes("Vi.ales")) name = "Maverick Viñales";
        if (name.includes("Munoz") || name.includes("Mu.oz")) name = "Daniel Muñoz";
        if (name.includes("Oncu") || name.includes(".ncu")) name = "Deniz Öncü";
        officialPts[name] = parseFloat(c.points || 0);
        const info = {};
        const team = pickName(own(c, 'team')) || pickName(own(c, 'team_name'));
        const manu = pickName(own(c, 'constructor')) || pickName(own(c, 'manufacturer')) || pickName(own(own(c, 'team'), 'constructor'));
        const numb = c.rider.number || (c.rider.current_career_step && c.rider.current_career_step.number);
        const nat = (c.rider.country && (c.rider.country.iso || c.rider.country.name)) || c.rider.nationality || '';
        if (team) info.team = String(team).trim();
        if (manu) info.manufacturer = manu.trim();
        if (numb) info.number = numb;
        if (nat && typeof nat === 'string') info.nat = nat;
        riderInfo[name] = info;
      }

      const riderMatrix = {};
      Object.keys(officialPts).forEach(r => {
        riderMatrix[r] = {};
        gpShortNames.forEach(gp => { riderMatrix[r][gp] = { spr: 0.0, rac: 0.0 }; });
      });

      // Rounds ridden for another team than the one of the standings (replacements, sponsor names)
      const otherTeams = {};
      const noteTeam = (name, gp, c) => {
        const team = String(pickName(own(c, 'team')) || pickName(own(c, 'team_name'))).trim();
        if (team && team !== (riderInfo[name] || {}).team) (otherTeams[name] = otherTeams[name] || {})[gpShortNames.indexOf(gp)] = team;
      };

      for (const shortName of gpShortNames) {
        const evId = gpEventsMap[shortName];
        if (!evId) continue;
        const sessionsUrl = `https://api.motogp.pulselive.com/motogp/v1/results/sessions?eventUuid=${evId}&categoryUuid=${cfg.uuid}`;
        let sessions = [];
        try { sessions = await httpsGet(sessionsUrl); } catch(e) { continue; }

        const sprSession = (Array.isArray(sessions) ? sessions : []).find(s => s && s.type === 'SPR' && s.status === 'FINISHED');
        const racSessions = (Array.isArray(sessions) ? sessions : []).filter(s => s && String(s.type || '').startsWith('RAC') && s.status === 'FINISHED');
        const racSession = racSessions.length > 0 ? racSessions[racSessions.length - 1] : null;

        if (sprSession) {
          try {
            const sprRes = await httpsGet(`https://api.motogp.pulselive.com/motogp/v1/results/session/${sprSession.id}/classification?categoryUuid=${cfg.uuid}`);
            for (const c of (sprRes.classification || [])) {
              if (!c.rider || !c.rider.full_name) continue;
              let name = c.rider.full_name.trim();
              if (name.includes("Vinales") || name.includes("Vi.ales")) name = "Maverick Viñales";
              if (name.includes("Munoz") || name.includes("Mu.oz")) name = "Daniel Muñoz";
              if (name.includes("Oncu") || name.includes(".ncu")) name = "Deniz Öncü";
              const ptsVal = parseFloat(c.points || 0);
              if (!riderMatrix[name]) {
                riderMatrix[name] = {};
                gpShortNames.forEach(gp => { riderMatrix[name][gp] = { spr: 0.0, rac: 0.0 }; });
              }
              riderMatrix[name][shortName].spr = ptsVal;
              noteTeam(name, shortName, c);
            }
          } catch(e) {}
        }

        if (racSession) {
          try {
            const racRes = await httpsGet(`https://api.motogp.pulselive.com/motogp/v1/results/session/${racSession.id}/classification?categoryUuid=${cfg.uuid}`);
            for (const c of (racRes.classification || [])) {
              if (!c.rider || !c.rider.full_name) continue;
              let name = c.rider.full_name.trim();
              if (name.includes("Vinales") || name.includes("Vi.ales")) name = "Maverick Viñales";
              if (name.includes("Munoz") || name.includes("Mu.oz")) name = "Daniel Muñoz";
              if (name.includes("Oncu") || name.includes(".ncu")) name = "Deniz Öncü";
              const ptsVal = parseFloat(c.points || 0);
              if (!riderMatrix[name]) {
                riderMatrix[name] = {};
                gpShortNames.forEach(gp => { riderMatrix[name][gp] = { spr: 0.0, rac: 0.0 }; });
              }
              riderMatrix[name][shortName].rac = ptsVal;
              noteTeam(name, shortName, c);
            }
          } catch(e) {}
        }
      }

      const cleanRiders = [];
      for (const [name, gpDict] of Object.entries(riderMatrix)) {
        const sprHist = gpShortNames.map(gp => gpDict[gp].spr);
        const racHist = gpShortNames.map(gp => gpDict[gp].rac);
        const totHist = sprHist.map((s, idx) => s + racHist[idx]);
        const sprPts = sprHist.reduce((a, b) => a + b, 0);
        const racPts = racHist.reduce((a, b) => a + b, 0);
        const officialTotal = officialPts[name] !== undefined ? officialPts[name] : totHist.reduce((a, b) => a + b, 0);

        cleanRiders.push({
          name: name,
          ...(riderInfo[name] || {}),
          ...(otherTeams[name] ? { other_teams: otherTeams[name] } : {}), // round index -> team
          pts: Number.isInteger(officialTotal) ? officialTotal : officialTotal,
          history: totHist,
          sprint_pts: Number.isInteger(sprPts) ? sprPts : sprPts,
          sprint_history: sprHist,
          long_pts: Number.isInteger(racPts) ? racPts : racPts,
          long_history: racHist
        });
      }

      cleanRiders.sort((a, b) => b.pts - a.pts);
      results[catId] = cleanRiders;
      console.log(`✓ ${catId}: ${cleanRiders.length} piloti importati`);

      // ---- Estrazione PDF Costruttori e Team (da file locale o da URL Dorna) ----
      let pdfBuffer = null;
      if (gpShortNames.length) {
        const latestGp = gpShortNames[gpShortNames.length - 1];
        const remotePdfUrl = `https://resources.motogp.com/files/results/${SEASON_YEAR}/${latestGp}/${cfg.pdfCat}/RAC/worldstanding.pdf`;
        try {
          pdfBuffer = await httpsGetBuffer(remotePdfUrl);
          console.log(`Scaricato PDF ufficiale Dorna da ${remotePdfUrl}`);
        } catch (e) {
          console.log(`Download remoto non riuscito (${e.message}), cerco file locale ${cfg.localPdf}`);
        }
      }

      if (!pdfBuffer && fs.existsSync(cfg.localPdf)) {
        pdfBuffer = fs.readFileSync(cfg.localPdf);
        console.log(`Caricato PDF locale da ${cfg.localPdf}`);
      }

      if (pdfBuffer) {
        const { teams, constructors } = await parsePdfStatsBuffer(pdfBuffer);
        if (constructors.length) {
          results[`${catId}_constructors`] = constructors;
          console.log(`✓ ${cfg.label} PDF: ${constructors.length} costruttori estratti dal PDF`);
        }
        if (teams.length) {
          results[`${catId}_teams`] = teams;
          console.log(`✓ ${cfg.label} PDF: ${teams.length} team estratti dal PDF`);
        }
      }

    } catch (err) {
      console.warn(`Errore ${catId}:`, err.message);
    }
  }

  const parseMxgpResultsFirstTable = (html) => {
    const firstTableMatch = html.match(/<table[\s\S]*?<\/table>/i);
    const scope = firstTableMatch ? firstTableMatch[0] : html;
    const rowRe = /<tr[^>]*>\s*<td[^>]*>\d+\s*<\/td>\s*<td[^>]*>#\d+\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<td[^>]*>(\d+)\s*<\/td>\s*<\/tr>/g;
    const riders = [];
    let m;
    while ((m = rowRe.exec(scope)) !== null) {
      const name = m[1].replace(/<[^>]+>/g, '').trim();
      const pts = parseInt(m[2], 10);
      if (name && !isNaN(pts)) riders.push({ name, pts });
    }
    return riders;
  };

  // 3. AMA Supercross (450SX, 250SX East, 250SX West) via mxgpresults.com.
  //    MXGP/MX2: update_series.py (checks which season the page shows).
  const MXGP_RESULTS_SOURCES = [
    { id: 'sx450',  label: 'SX 450',      url: 'https://mxgpresults.com/sx/standings/' },
    { id: 'sx250e', label: 'SX 250 East', url: 'https://mxgpresults.com/sx/standings/250sxe' },
    { id: 'sx250w', label: 'SX 250 West', url: 'https://mxgpresults.com/sx/standings/250sxw' },
  ];

  for (const src of MXGP_RESULTS_SOURCES) {
    try {
      const html = await httpsGet(src.url);
      const riders = parseMxgpResultsFirstTable(html);
      if (riders.length) {
        results[src.id] = riders;
        // Season of these standings, saved together with them
        const season = src.id === 'sx450' && html.match(/<title>[^<]*?(\d{4})/);
        if (season) results.sx_season = Number(season[1]);
        console.log(`✓ ${src.label}: ${riders.length} piloti importati`);
      }
    } catch (err) {
      console.warn(`Errore ${src.label}:`, err.message);
    }
  }

  // 5. F1: drivers' and constructors' standings with per-round history are
  //    written by .github/scripts/update_f1.py (Jolpica + OpenF1).

  if (Object.keys(results).length === 0) {
    console.log('Nessun dato recuperato, esco.');
    return;
  }

  // 6. Unisci con il file esistente e salva.
  //    Si tengono TUTTE le chiavi esistenti (anche quelle scritte dopo da
  //    update_series.py / update_f1.py, es. mxgp_constructors, sx_season):
  //    toglierle faceva sembrare "cambiate" le classifiche a ogni run, il
  //    timestamp si spostava e ogni 5 minuti partivano commit e deploy inutili.
  const cleanCurrent = { ...current };
  Object.assign(cleanCurrent, results);
  cleanCurrent['_season'] = SEASON_YEAR;

  // Local Rome time (handles CET/CEST), format "YYYY-MM-DD HH:MM:SS".
  // The timestamp only moves when the standings really change: an identical
  // run keeps the previous one, so nothing is committed or redeployed.
  const withoutStamp = obj => { const c = { ...obj }; delete c._updated; return JSON.stringify(c); };
  if (current._updated && withoutStamp(cleanCurrent) === withoutStamp(current)) {
    cleanCurrent['_updated'] = current._updated;
    console.log('= Classifiche invariate: timestamp lasciato a ' + current._updated);
  } else {
    const romeTime = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Rome', hour12: false });
    cleanCurrent['_updated'] = romeTime + ' · Auto-update';
  }

  // A. Salvataggio primario su file locale Git
  try {
    const dataDir = path.dirname(LOCAL_STANDINGS_PATH);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(LOCAL_STANDINGS_PATH, JSON.stringify(cleanCurrent, null, 2), 'utf8');
    console.log('✓ Salvato su data/standings_latest.json con successo!');
  } catch (err) {
    console.error('Errore salvataggio su data/standings_latest.json:', err.message);
  }


}

main().catch(console.error);
