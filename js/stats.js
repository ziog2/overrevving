/* Overrevving - statistiche visite leggere (CountAPI, nessun cookie, nessun dato personale).
 * Incluso in tutte le pagine pubbliche con <script src="js/stats.js" defer></script>.
 * - ogni pagina vista: page_<pagina>, page_<pagina>_<data>
 * - pagine diverse da index: anche i contatori base (visite giorno, unici, ora, dispositivo),
 *   che index.html gestisce già da sé per mostrarli in home
 * - una volta per sessione: provenienza, lingua, area geografica (dal fuso orario), browser, sistema
 * - una volta al giorno per browser: visitatore nuovo o di ritorno
 * - click verso lo shop Etsy e sulle notizie
 * I contatori vengono letti da admin.html e salvati nel database da snapshot_analytics.py.
 */
(function () {
  'use strict';
  var API = 'https://countapi.mileshilliard.com/api/v1/hit/overrevving_';
  if (/^(localhost|127\.|192\.168\.)/.test(location.hostname) && !window.OVR_STATS_FORCE) return; // niente conteggi in locale

  function hit(key) {
    try { fetch(API + encodeURIComponent(key), { keepalive: true, mode: 'cors' }).catch(function () {}); } catch (e) {}
  }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function ss(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } }

  var tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  var today, hour;
  try {
    today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
    hour = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false }).format(new Date());
  } catch (e) {
    var d = new Date();
    today = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    hour = ('0' + d.getHours()).slice(-2);
  }
  if (hour === '24') hour = '00';

  // Pagina corrente
  var file = (location.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '') || 'index';
  var PAGES = ['index', 'category', 'motogp', 'event', 'event_moto2', 'event_moto3', 'test_event'];
  var page = PAGES.indexOf(file) >= 0 ? file : 'other';
  hit('page_' + page);

  // Contatori base per le pagine diverse dalla home (stesse chiavi e regole di index.html)
  if (page !== 'index') {
    hit('daily_' + today);
    hit('hour_' + hour);
    var mobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth <= 768;
    hit(mobile ? 'device_mobile' : 'device_desktop');
    if (!ls('overrevving_day_seen_' + today)) { ls('overrevving_day_seen_' + today, '1'); hit('daily_unique_' + today); }
    if (!ls('overrevving_unique_visited')) { ls('overrevving_unique_visited', new Date().toISOString()); hit('unique_visitors'); }
  }

  // Nuovo o di ritorno (una volta al giorno per browser)
  if (!ls('ovr_nr_' + today)) {
    var first = ls('ovr_first_seen');
    hit((first && first < today ? 'ret_' : 'new_') + today);
    if (!first) ls('ovr_first_seen', today);
    ls('ovr_nr_' + today, '1');
  }

  // Una volta per sessione: provenienza, lingua, area, browser, sistema
  if (!ss('ovr_session')) {
    ss('ovr_session', '1');
    var ref = '', src = 'direct';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) {}
    // Arrivato a un indirizzo inglese e passato alla cartella della sua lingua (js/i18n.js): provenienza vera
    var from = ss('ovr_ref');
    if (from != null) { try { ref = from ? new URL(from).hostname : ''; } catch (e) {} }
    if (ref && ref !== location.hostname) {
      if (/google\./.test(ref)) src = 'google';
      else if (/bing\.|duckduckgo|yahoo\.|ecosia|qwant|yandex|baidu/.test(ref)) src = 'search';
      else if (/facebook|instagram|t\.co$|twitter|x\.com|reddit|tiktok|youtube|linkedin|whatsapp|telegram|threads/.test(ref)) src = 'social';
      else if (/etsy\./.test(ref)) src = 'etsy';
      else src = 'other';
    } else if (ref === location.hostname) src = 'internal';
    hit('src_' + src);

    var lang = (navigator.language || 'xx').slice(0, 2).toLowerCase();
    hit('lang_' + (['it', 'en', 'es', 'fr', 'de', 'pt', 'nl'].indexOf(lang) >= 0 ? lang : 'other'));

    var TZ = {
      'Europe/Rome': 'IT', 'Europe/Vatican': 'IT', 'Europe/San_Marino': 'IT', 'Europe/Madrid': 'ES', 'Atlantic/Canary': 'ES',
      'Europe/Paris': 'FR', 'Europe/Berlin': 'DE', 'Europe/London': 'GB', 'Europe/Amsterdam': 'NL', 'Europe/Lisbon': 'PT',
      'Europe/Zurich': 'CH', 'Europe/Vienna': 'AT', 'Europe/Brussels': 'BE', 'America/Sao_Paulo': 'BR',
      'America/Argentina/Buenos_Aires': 'AR', 'Asia/Tokyo': 'JP', 'Asia/Jakarta': 'ID', 'Asia/Bangkok': 'TH', 'Asia/Kuala_Lumpur': 'MY'
    };
    var area = TZ[tz];
    if (!area) {
      if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit|Indiana|Anchorage)/.test(tz)) area = 'US';
      else if (/^Australia\//.test(tz)) area = 'AU';
      else if (/^Europe\//.test(tz)) area = 'EU';
      else if (/^America\//.test(tz)) area = 'AM';
      else if (/^Asia\//.test(tz)) area = 'AS';
      else if (/^Africa\//.test(tz)) area = 'AF';
      else area = 'OT';
    }
    hit('geo_' + area);

    var ua = navigator.userAgent;
    var br = /Edg\//.test(ua) ? 'edge' : /SamsungBrowser/.test(ua) ? 'samsung' : /OPR\/|Opera/.test(ua) ? 'opera'
      : /Firefox\//.test(ua) ? 'firefox' : /Chrome\/|CriOS/.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
    hit('br_' + br);
    var os = /Windows/.test(ua) ? 'windows' : /iPhone|iPad|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android'
      : /Mac OS X|Macintosh/.test(ua) ? 'macos' : /Linux|CrOS/.test(ua) ? 'linux' : 'other';
    hit('os_' + os);
  }

  // Click verso Etsy e sulle notizie (delegato: funziona anche con contenuti generati dopo)
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a) return;
    if (/etsy\.com/i.test(a.href)) { hit('etsy_click'); hit('etsy_click_' + today); return; }
    var nid = a.getAttribute('data-nid');
    if (nid) {
      hit('news_' + nid.replace(/[^\w-]/g, '').slice(0, 24));
      hit('news_click_' + today);
    }
  }, true);
})();
