// Overrevving – search engine and social preview tags, shared by every public page.
// Loaded in <head> (no defer, ~3 KB) so the canonical URL is in place before the page renders.
//  - canonical URL + og:url: clean address, only the parameters that change the content (year, round, cat, test).
//    A page that uses these parameters must have no <link rel="canonical"> in its HTML: Google reads it first and the two would differ
//  - the same page in the other languages (/it/, /de/, /fr/: js/i18n.js): hreflang links, canonical of the language shown
//  - SEO.update({title, description, event, breadcrumb}): page scripts call it once they know which
//    GP / championship is shown; it sets <title>, description, Open Graph / Twitter text and schema.org JSON-LD.
(function () {
  'use strict';
  var SITE = 'https://overrevving.it';
  var KEEP = ['cat', 'year', 'round', 'test'];
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  var LANGS = { en: 'en_GB', it: 'it_IT', de: 'de_DE', fr: 'fr_FR' };

  var FOLDER = /^\/(it|de|fr)(?=\/|$)/;
  var LANG = (FOLDER.exec(location.pathname) || [])[1] || 'en';

  function canonicalUrl(lang) {
    var path = location.pathname.replace(FOLDER, '').replace(/\/index\.html$/, '/');
    var q = new URLSearchParams(location.search), out = [];
    KEEP.forEach(function (k) { var v = q.get(k); if (v) out.push(k + '=' + encodeURIComponent(v)); });
    return SITE + (lang === 'en' ? '' : '/' + lang) + path + (out.length ? '?' + out.join('&') : '');
  }

  function tag(selector, create) {
    var el = document.head.querySelector(selector);
    if (!el && create) { el = create(); document.head.appendChild(el); }
    return el;
  }
  function meta(attr, name, value) {
    if (!value) return;
    tag('meta[' + attr + '="' + name + '"]', function () {
      var m = document.createElement('meta'); m.setAttribute(attr, name); return m;
    }).setAttribute('content', value);
  }
  function jsonLd(id, data) {
    var s = document.getElementById(id);
    if (!s) { s = document.createElement('script'); s.type = 'application/ld+json'; s.id = id; document.head.appendChild(s); }
    s.textContent = JSON.stringify(data);
  }

  var url = canonicalUrl(LANG);
  tag('link[rel="canonical"]', function () {
    var l = document.createElement('link'); l.rel = 'canonical'; return l;
  }).href = url;
  meta('property', 'og:url', url);
  meta('property', 'og:locale', LANGS[LANG]);
  ['x-default'].concat(Object.keys(LANGS)).forEach(function (l) {
    var a = document.createElement('link');
    a.rel = 'alternate'; a.hreflang = l; a.href = canonicalUrl(l === 'x-default' ? 'en' : l);
    document.head.appendChild(a);
  });

  // "27 Feb - 01 Mar 2026" / "06 - 08 Mar 2026" / "2026-03-08" -> {start, end} as YYYY-MM-DD
  function parseRange(str) {
    if (!str) return null;
    var iso = String(str).match(/^(\d{4}-\d{2}-\d{2})/);
    if (iso) return { start: iso[1], end: iso[1] };
    var m = String(str).match(/(\d{1,2})\s*([A-Za-z]{3})?\s*[-–]\s*(\d{1,2})\s*([A-Za-z]{3})\s*(\d{4})/);
    if (!m) return null;
    var y = +m[5], m2 = MONTHS[m[4].toLowerCase()], m1 = m[2] ? MONTHS[m[2].toLowerCase()] : m2;
    if (!m1 || !m2) return null;
    var y1 = m1 > m2 ? y - 1 : y;
    function d(yy, mm, dd) { return yy + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0'); }
    return { start: d(y1, m1, +m[1]), end: d(y, m2, +m[3]) };
  }

  function update(o) {
    o = o || {};
    if (o.title) { document.title = o.title; meta('property', 'og:title', o.title); meta('name', 'twitter:title', o.title); }
    if (o.description) {
      meta('name', 'description', o.description);
      meta('property', 'og:description', o.description);
      meta('name', 'twitter:description', o.description);
    }
    var ev = o.event;
    if (ev && ev.name) {
      var dates = ev.dates || parseRange(ev.dateText) || {};
      var place = { '@type': 'Place', name: ev.circuit || ev.location || ev.name };
      if (ev.location || ev.country) {
        place.address = { '@type': 'PostalAddress' };
        if (ev.location) place.address.addressLocality = ev.location;
        if (ev.country) place.address.addressCountry = ev.country;
      }
      var data = {
        '@context': 'https://schema.org', '@type': 'SportsEvent', name: ev.name, url: url,
        sport: ev.sport || 'Motorcycle racing', location: place,
        eventStatus: ev.cancelled ? 'https://schema.org/EventCancelled' : 'https://schema.org/EventScheduled',
        eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
        image: SITE + '/img/og-image.png'
      };
      if (dates.start) data.startDate = dates.start;
      if (dates.end) data.endDate = dates.end;
      if (o.description) data.description = o.description;
      if (ev.superEvent) data.superEvent = { '@type': 'SportsEvent', name: ev.superEvent };
      if (data.startDate) jsonLd('ld-event', data);
    }
    if (o.breadcrumb && o.breadcrumb.length) {
      jsonLd('ld-breadcrumb', {
        '@context': 'https://schema.org', '@type': 'BreadcrumbList',
        itemListElement: o.breadcrumb.map(function (b, i) {
          return { '@type': 'ListItem', position: i + 1, name: b[0], item: b[1] ? SITE + (LANG === 'en' ? '/' : '/' + LANG + '/') + b[1] : url };
        })
      });
    }
  }

  window.SEO = { update: update, parseRange: parseRange, url: url };
})();
