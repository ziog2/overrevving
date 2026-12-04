# Overrevving — Agent Handoff & Technical Specification

> **Scopo di questo documento:** fornire a un nuovo agente AI (o sviluppatore) tutto il contesto architetturale, i vincoli di prodotto, le invarianti critiche del codice, gli schemi dati e le procedure operative per continuare lo sviluppo di **Overrevving** (`ziog2/overrevving`) in totale sicurezza e continuità.

---

## 1. Contesto Generale & Produzione

- **Repository:** `ziog2/overrevving` (branch di produzione unico: `main`)
- **Dominio Live:** `https://overrevving.it` (GitHub Pages via `CNAME`)
- **Stack:** Jamstack puro, **zero build step** (nessun Webpack/Vite/React). Solo HTML5, CSS3, Vanilla JS ES6+, HTML5 Canvas 2D, Chart.js locale (`js/chart.min.js`), SortableJS, PDF.js (`js/pdf.min.js`), più script backend Python 3.11 e Node.js 20 eseguiti da GitHub Actions.
- **Lingua con l'utente:** **Italiano** (risposte concise, concrete, orientate ai fatti). L'UI pubblica del sito usa etichette in **inglese** coerenti con il broadcast MotoGP/F1 (`Standings`, `Combined Session`, `Avg Pace`, `True Pace & Peak`, `Top Speed Analysis`, ecc.), mentre `admin.html` e `guida.html` sono in italiano.
- **Database:** pattern **Git-as-a-Database**. I dati risiedono in `data/` (JSON) e in `js/` (bundle `window.* = ...` per caricamento sincrono e compatibilità locale `file://`), più export BI in `exports/`.

---

## 2. Regole d'Oro & Vincoli Utente (NON negoziabili)

Rispetta rigorosamente questi vincoli emersi durante lo sviluppo:

1. **Nessun dato inventato o stimato:** se Dorna non pubblica un `Analysis.pdf` (es. `T05 SESSION 1` di Valencia, HTTP 404) o non pubblica le mescole gomme (tutti i Test MotoGP), **non stimare né fabbricare dati**. Mostra un avviso pulito di dato non disponibile.
2. **Filtro rigoroso sui piloti preferiti (`★`) in `test_event.html`:**
   - Nei 4 grafici principali (`Stints Progression`, `Pace Degradation`, `Lap Times Range & Density`, `True Pace & Peak`) e nella modalità `Favorites (★)` di `Track Sectors` e `Top Speed`, vanno mostrati **esclusivamente** i piloti contrassegnati con `★`.
   - **MAI** fare fallback automatico sui primi 3/5 piloti in classifica quando nessun preferito è selezionato: mostrare invece il prompt pulito che invita a cliccare `★` (o a cambiare modalità su Settori / Top Speed).
3. **Colori e tratteggi piloti centralizzati e versionati per anno:**
   - Tutte le pagine MotoGP (`motogp.html`, `event.html`, `test_event.html` + `js/test_analysis.js`) devono risolvere colore e `borderDash` **esclusivamente** da `js/motogp_rider_styles.js` (`getMotoGPRiderStyle(name, year, fallbackIdx)`).
   - I colori sono costanti all'interno dello stesso anno di calendario (`2026`, `2027`, ...) ma **devono restare separati per stagione**, così gli anni passati conservano per sempre le proprie livree anche dopo i cambi team del 2027.
   - Su `test_event.html`, usa `window.currentDisplayYear` (dal query param `?year=2026`), **NON** `ev.apiSeason` (perché Valencia Test `T05` ha `apiSeason: 2027` su Dorna ma appartiene al calendario 2026).
4. **Coerenza estetica totale:** tema dark (`#1e1e22`, card `#272730` / `#2c2c32`, bordi `#363642`, font `Inter`), stesse proporzioni, badge e interazioni di `event.html` e `motogp.html`.
5. **Su `test_event.html` NON mettere:**
   - la barra dei documenti PDF ufficiali Dorna;
   - heatmap o legende mescole gomme (non presenti nei test).
6. **Git workflow su `main`:** i bot di GitHub Actions committano spesso su `main` (in particolare `update-news.yaml` ogni ora al minuto `:00`). Esegui **sempre** `git pull --rebase origin main && git push origin main` prima di pushare.

---

## 3. Mappa Completa del Repository

### 3.1 Pagine HTML
| File | Ruolo | Note importanti |
|---|---|---|
| `index.html` | Dashboard pubblica a **10 colonne** (`motogp`, `moto2`, `moto3`, `sbk`, `mxgp`, `mx2`, `sx450`, `sx250e`, `sx250w`, `f1`), Drag & Drop SortableJS, sidebar, preferiti `★`, countdown 2026, feed notizie (`js/news.js`). | Legge `data/standings_latest.json`. |
| `motogp.html` | Hub MotoGP: Piloti/Costruttori/Team, grafico progressione punti (Chart.js + `motogp_rider_styles.js`), **Season calendar** (22 GP) e **Test calendar** (5 Test 2026 con link a `test_event.html?year=2026&test=T01..T05`). | Aggiornato da `update_event_data.py` per il meteo dei GP. |
| `category.html` | Hub generico via `?cat=...` per Moto2, Moto3, SBK, MXGP, MX2, SX450, SX250E, SX250W, F1. | Linka `event_moto2.html` e `event_moto3.html`. |
| `event.html` | Dettaglio GP MotoGP (~57k righe, contiene dati inline aggiornati dai bot + carica `js/motogp_{fp1,pr,fp2}_{data,sectors}.js` e `js/motogp_rider_styles.js`). | **File molto grande:** fare solo edit mirati, mai riscrittura integrale. |
| `event_moto2.html` | Dettaglio GP Moto2 (~101k righe) + `js/fp1_analysis.js` + `js/moto2_*`. | Stesso vincolo di edit mirati. |
| `event_moto3.html` | Dettaglio GP Moto3 (~94k righe) + `js/fp1_analysis.js` + `js/moto3_*`. | Stesso vincolo di edit mirati. |
| `test_event.html` | Dettaglio Test Ufficiali MotoGP (`?year=2026&test=T01..T05`). Top hero, colonne sessioni + `COMBINED SESSION` + `AVG PACE`, blocchi grafici delegati a `js/test_analysis.js`. | Pulito e modulare (~1.624 righe). |
| `admin.html` | Pannello admin protetto da password (`ADMIN_PWD`), fetch API live, parser PDF.js (SBK e stats Dorna), editor manuale. | — |
| `guida.html` | Enciclopedia tecnica HTML stile Wikipedia (aggiornata allo stato attuale). | — |

### 3.2 Moduli JavaScript Principali (`js/`)
| File | Scopo |
|---|---|
| `js/motogp_rider_styles.js` | **Single source of truth** per colori, codici (`MM93`, `FB63`, ...) e `borderDash` MotoGP indicizzati per anno (`MOTOGP_RIDER_STYLES_BY_YEAR[2026]` e `[2027]`). Esporta `getMotoGPRiderStyles(year)` e `getMotoGPRiderStyle(name, year, fallbackIdx)`. |
| `js/test_analysis.js` | Motore completo dei **6 grafici per sessione** di `test_event.html` (~1.766 righe). Esporta su `window`: `buildSessionAnalysisBlockHtml`, `toggleTestSessionMinimize`, `setTestDensityMode`, `setTestTruePaceK`, `setTestSectorMode`, `setTestSpeedMode`, `renderAllTestStintsCharts`, `renderAllTestAnalysisCharts`. |
| `js/fp1_analysis.js` | Motore condiviso analisi `FP1`/`PR`/`FP2` senza gomme per `event_moto2.html` e `event_moto3.html`. |
| `js/motogp_tests_data.js` | `window.MOTOGP_TESTS_DATA` — classifiche ufficiali e meteo delle 15 sessioni dei 5 test 2026 (`T01`–`T05`). |
| `js/motogp_tests_laps.js` | `window.MOTOGP_TESTS_LAPS` — array ordinati dei giri lanciati validi per pilota (tutto il test) + `availableSessions` / `missingSessions` per `AVG PACE`. |
| `js/motogp_tests_stints.js` | `window.MOTOGP_TESTS_STINTS` — stint run-by-run per test e sessione (14/15 sessioni). |
| `js/motogp_tests_sectors.js` | `window.MOTOGP_TESTS_SECTORS` — settori `T1`–`T4` e velocità `spd` giro per giro + `maxSpeed`/`avgSpeed`/`speedsCount` (14/15 sessioni). |
| `js/motogp_{fp1,pr,fp2}_{data,sectors}.js` | Dati GP MotoGP (aggiornati da `update_motogp_sessions.py`). |
| `js/moto2_*` / `js/moto3_*` | Dati GP Moto2 e Moto3 (aggiornati da `update_motogp_sessions.py`). |
| `js/news.js` | Feed notizie motorsport (aggiornato ogni ora da `update-news.yaml`). |
| `js/chart.min.js`, `js/pdf.min.js`, `js/pdf.worker.min.js` | Dipendenze vendored locali. |

### 3.3 Dati & Export (`data/`, `exports/`)
- `data/standings_latest.json`: master classifiche per tutte le 10 categorie + costruttori/team + `_updated`.
- `data/<cat>/2026.json`: storico stagionale per ciascuna delle 10 categorie (`motogp`, `moto2`, `moto3`, `sbk`, `f1`, `mxgp`, `mx2`, `sx450`, `sx250e`, `sx250w`).
- `data/motogp_tests_{2026,laps_2026,stints_2026,sectors_2026}.json`: sorgenti JSON dei 4 file `js/motogp_tests_*.js`.
- `data/{motogp,moto2,moto3}_{fp1,pr,fp2}_{compact,stints,sectors}.json`: dataset intermedi GP.
- `data/news.json`: notizie motorsport JSON.
- `exports/csv/`: `season_standings.csv`, `race_results_points.csv`, `calendar_events.csv`, `motogp_fp1_stints.csv`.
- `exports/motorsport_database_2026.xlsx`: cartella Excel multi-foglio.

### 3.4 GitHub Actions & Script Backend (`.github/`)
| Workflow | Schedule | Script |
|---|---|---|
| `.github/workflows/update-f1-v3.yaml` | `15,45 * * * 5,6,0` + `workflow_dispatch` | `update_standings.js` (Node 20 + `pdfjs-dist@3.11.174`) → `update_event_data.py` → `update_motogp_sessions.py` → `export_database.py` (Python 3.11 + `pypdf==6.21.2`, `openpyxl`). |
| `.github/workflows/update-motogp.yaml` | `7,22,37,52 * * * 5,6,0` + `workflow_dispatch` | `update_motogp_sessions.py` (sessioni live, stint, gomme, settori MotoGP/Moto2/Moto3). |
| `.github/workflows/update-news.yaml` | `0 * * * *` + `workflow_dispatch` | `fetch_news.py` (pure stdlib Python) → `data/news.json` + `js/news.js`. |

---

## 4. Dettaglio del Sottosistema Test Ufficiali MotoGP

### 4.1 I 5 Test Ufficiali 2026 (`TEST_EVENTS` in `test_event.html` e `TEST_CALENDAR` in `motogp.html`)
| Round | Nome | Codice Dorna | `apiSeason` | Date | Sessioni | PDF `Analysis.pdf` disponibili |
|---|---|---|---|---|---|---|
| `T01` | Sepang Official Test | `MY2` | `2026` | 03–05 Feb 2026 | 6 (`s1`–`s6`) | 6 / 6 |
| `T02` | Buriram Official Test | `TH1` | `2026` | 21–22 Feb 2026 | 4 (`s1`–`s4`) | 4 / 4 |
| `T03` | Jerez Official Test | `ES3` | `2026` | 27 Apr 2026 | 2 (`s1`–`s2`) | 2 / 2 |
| `T04` | Barcelona Official Test | `CT1` | `2026` | 18 May 2026 | 1 (`s1`) | 1 / 1 |
| `T05` | Valencia Official Test | `VC1` | `2027` | 01 Dec 2026 | 2 (`s1`–`s2`) | **1 / 2** (`s1` = `2027/VC1/MotoGP/FP1/Analysis.pdf` è HTTP 404 su Dorna; `s2` disponibile) |

> **Audit integrità dati:** tutti i 4.832 giri con settori estratti dai 14 PDF disponibili sono stati validati con `0` errori sulla somma `t1 + t2 + t3 + t4 == sec`. I giri con `**` (standing start / pit exit senza speed trap) sono esclusi dai flying laps validi (allineamento 100% con Dorna `Full laps`).

### 4.2 Classifiche in `test_event.html`
1. **Colonne sessioni (`⏱️`):** una colonna per sessione con meteo (`Air`, `Track`, `Humidity`), `#`, `Rider`, `Laps`, `Time`, `Gap`, stella `★`.
2. **`🏆 COMBINED SESSION`:** miglior tempo assoluto per pilota nell'intero test, somma totale `Laps` di tutte le sessioni, nessuna fascia meteo.
3. **`📊 AVG PACE`:** toggle `Top 3 | Top 5 | Top 8 | Top 10`, calcola la media dei migliori `N` giri lanciati validi dell'intero test tra le sessioni con PDF disponibile; mostra il banner ambra `.pace-note` se `missingSessions.length > 0` (es. Valencia `T05`).

### 4.3 I 6 Grafici per Sessione in `js/test_analysis.js`
Ogni blocco sessione (`#test-analysis-${sessId}`) è collassabile (minimize/expand) e sincronizzato con la sidebar delle sessioni:
1. **Stints Progression** (`renderStintsChart`, Canvas 2D) — stile Moto2 senza gomme, run-by-run, classificazione `PACE` (`#a855f7`) / `TA` (`#ff7a00`), solo `★`.
2. **Pace Degradation** (`renderDegradationChart`, Canvas 2D) — regressione lineare sui giri lanciati significativi (`<= sessionMin * 1.035`), linee con colori & `borderDash` stagionali, tooltip su proiezione lineare e strip `.deg-stats-row` (`s/l` e `deg/10L`), solo `★`.
3. **Lap Times Range & Density** (`renderDensityChart`, Chart.js + `densityTicksPlugin`) — toggle `Progression` (`runs`) / `Overall` (`overall`), solo `★`.
4. **True Pace & Peak** (`renderTruePaceChart`, Chart.js + `truePaceForkPlugin`) — toggle **`Top 3 | Top 5 | Top 8 | Top 10`** (default `Top 5`), capsule da Best Single Lap a True Pace Avg con `Δ` al centro; se un pilota ha meno di `K` giri significativi, usa quelli disponibili e mostra `Top usedK/K` nel tooltip. Solo `★`.
5. **Track Sectors (`T1`, `T2`, `T3`, `T4`)** (`renderSectorCharts`, 4 istanze Chart.js) — split per stint con separatori verticali, toggle `Favorites (★) | Top 5 | All Riders`.
6. **Top Speed Analysis (km/h)** (`renderSpeedChart`, Chart.js barre orizzontali floating + `speedLabelsPlugin`):
   - Badge accanto al titolo: `Min – Max Range · Avg on Top 5 Laps`.
   - `extractRiderSpeedStats(rd)` raccoglie tutti gli `spd` dei giri lanciati (più `rd.maxSpeed` se il picco assoluto era su un in-lap/parziale) e calcola `minSpeed`, `maxSpeed` e `top5AvgSpeed` (media delle top 5 velocità).
   - Barra floating da `minSpeed` a `maxSpeed` (`borderSkipped: false`); se `minSpeed === maxSpeed`, usa `[minSpeed - 0.3, maxSpeed]` per mantenerla visibile.
   - Tacca verticale **bianca** (`#ffffff` con contorno scuro) alla posizione `top5AvgSpeed`, valore minimo a sinistra della barra (se spazio `>= 34px`), etichetta `${maxSpeed} km/h (avg ${top5AvgSpeed})` a destra (`layout.padding.right: 148`).
   - Asse X con margine esatto di **`5 km/h`** su entrambi i lati: `xMin = Math.floor(minSpd - 5)`, `xMax = Math.ceil(maxSpd + 5)`.
   - Toggle `Favorites (★) | Top 10 | All Riders`.

### 4.4 Persistenza Client (`localStorage`)
- `overrevving_favorites`: JSON array di stringhe `["motogp:Marc Marquez", ...]` condiviso tra tutte le pagine.
- `overrevving_order`: ordine colonne Drag & Drop di `index.html`.
- `overrevving_champs`: visibilità colonne sidebar di `index.html`.

---

## 5. Invarianti Critiche & Trappole Note (LEGGI PRIMA DI MODIFICARE)

1. **Marker di `update_event_data.py` dentro `event.html`, `event_moto2.html`, `event_moto3.html`:**
   Lo script Python fa string-search/replace sui marker:
   - `const SESSION_WEATHER_DATA =`
   - `const STATIC_EVENT_DATA =`
   - `const EVENT_LAP_CHARTS_DATA =`
   - `const EVENT_SPR_LAPS_DATA =` (solo `event.html`)
   - `const EVENT_LAPS_DATA =`
   - `function initEventPage()`
   **Non rinominare o spostare questi marker** o romperai il workflow `update-f1-v3.yaml`.

2. **Regex di `update_file_calendar_weather()` in `update_event_data.py`:**
   Cerca `name: '<GP_NAME>'` in `motogp.html` e `category.html` per iniettare il meteo dei GP. In `motogp.html`, i nomi in `TEST_CALENDAR` usano intenzionalmente il suffisso `Test` (`'Sepang Test'`, `'Buriram Test'`, `'Jerez Test'`, `'Barcelona Test'`, `'Valencia Test'`) così da **non collidere mai** con i nomi dei GP (`'Malaysia'`, `'Thailand'`, `'Spain'`, `'Catalunya'`, `'Valencia'`). Mantieni sempre questa convenzione.

3. **Pulselive API UUIDs (Stagione 2026):**
   - `SEASON_2026 = "e88b4e43-2209-47aa-8e83-0e0b1cedde6e"`
   - `CAT_MOTOGP = "e8c110ad-64aa-4e8e-8a86-f2f152f6a942"`
   - `CAT_MOTO2 = "549640b8-fd9c-4245-acfd-60e4bc38b25c"`
   - `CAT_MOTO3 = "954f7e65-2ef2-4423-b949-4961cc603e45"`
   - Per interrogare i test via API Pulselive: aggiungere `?test=true` all'endpoint `/events`. Per Valencia Test `T05` (`VC1`), interrogare il Season UUID 2027 con `?test=true`.

4. **Interfaccia globale tra `test_event.html` e `js/test_analysis.js`:**
   `test_event.html` espone su `window`:
   - `window.isRiderFavorite`
   - `window.formatName`
   - `window.currentTestEventObj`
   - `window.currentDisplayYear`
   - `window.currentTestSessions`
   `js/test_analysis.js` legge questi valori e i global `MOTOGP_TESTS_STINTS`, `MOTOGP_TESTS_SECTORS`, `getMotoGPRiderStyle`. Non rompere questo contratto.

5. **Conflitti Git con il cron orario `update-news.yaml`:**
   Ogni ora il bot pusha `data/news.json` e `js/news.js` su `main`. Esegui sempre `git pull --rebase origin main` prima del `git push origin main`.

---

## 6. Verifica & Testing Locale

Non esiste una suite npm/jest preconfigurata: verifica sempre ogni modifica prima di committare con:

```bash
# 1. Controllo sintassi JS
node --check js/test_analysis.js js/motogp_rider_styles.js js/motogp_tests_sectors.js

# 2. Controllo sintassi script inline + bilancio graffe CSS in test_event.html
node -e '
const fs = require("fs"), vm = require("vm");
const html = fs.readFileSync("test_event.html", "utf8");
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
let d = 0; for (const c of css) { if (c === "{") d++; else if (c === "}") d--; if (d < 0) throw "CSS brace"; }
if (d !== 0) throw "CSS unbalanced: " + d;
const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
new vm.Script(js, { filename: "test_event.html" });
console.log("test_event.html CSS & JS OK");
'

# 3. Controllo sintassi Python per modifiche a .github/scripts/
python3 -m py_compile .github/scripts/*.py
```

Per modifiche sostanziali a `js/test_analysis.js` o `test_event.html`, esegui uno smoke test in Node `vm` caricando i bundle `js/motogp_rider_styles.js`, `js/motogp_tests_*.js`, `js/test_analysis.js` e lo script inline di `test_event.html` con un mock minimale di DOM/Canvas/Chart.js, verificando:
- **0 preferiti su `T05`:** 0 istanze `Chart` create, messaggi `★` su `s2`, avvisi PDF mancante su `s1`.
- **Con preferiti su `T01`–`T05`:** tutti i 6 grafici renderizzati per ciascuna delle 14 sessioni disponibili, tutti i toggle (`setTestDensityMode`, `setTestTruePaceK` 3/5/8/10, `setTestSectorMode`, `setTestSpeedMode`, `toggleTestSessionMinimize`, `switchPaceAvg`, `toggleFav`) funzionanti e tutti gli `onclick="..."` presenti su `window`.

---

## 7. Stato Attuale & Possibili Prossimi Passi

### Completato e live su `main` (dicembre 2026)
- Dashboard 10 campionati + feed notizie orario (`index.html`).
- Hub MotoGP (`motogp.html`) con Season calendar (22 GP) e Test calendar (5 Test 2026).
- Dettaglio GP MotoGP, Moto2 e Moto3 (`event.html`, `event_moto2.html`, `event_moto3.html`) con automazione live ogni 15/30 minuti nei weekend di gara.
- Dettaglio Test Ufficiali MotoGP completo (`test_event.html` + `js/test_analysis.js`) con classifiche sessioni, `COMBINED SESSION`, `AVG PACE` (`Top 3/5/8/10`) e tutti i 6 grafici per sessione (inclusi True Pace `Top 3/5/8/10` e Top Speed floating `Min–Max` + media Top 5 bianca + margine asse X `5 km/h`).
- Palette stagionali centralizzate in `js/motogp_rider_styles.js` (`2026` completo + `2027` predisposto).
- Documentazione completa aggiornata in `guida.html` e questo `AGENT_HANDOFF.md`.

### Possibili evoluzioni future (solo su richiesta utente)
- **Stagione 2027:** confermare la griglia definitiva 2027 in `MOTOGP_RIDER_STYLES_BY_YEAR[2027]` (`js/motogp_rider_styles.js`), aggiungere Season UUID 2027 e calendari GP/Test 2027, eventualmente con selettore anno nelle pagine.
- **Automazione estrazione Test Ufficiali:** creare uno script dedicato `.github/scripts/update_motogp_tests.py` (oggi i 5 test 2026 sono già stati estratti e salvati staticamente in `data/motogp_tests_*_2026.json` e `js/motogp_tests_*.js`).
- **Test Moto2 / Moto3:** estendere il modello di `test_event.html` + `js/test_analysis.js` anche ai test ufficiali Moto2/Moto3 se richiesto.
- **Refactoring opzionale di `event.html`:** estrarre progressivamente la logica grafici di `event.html` in moduli esterni come già fatto per `test_event.html` (facendo massima attenzione ai marker di `update_event_data.py`).
