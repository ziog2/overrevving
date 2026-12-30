// Overrevving – the dictionaries of the site (js/lang/): same keys in the three languages, and the
// same tags and values as the English text. Also: files addressed from the root (/data/…, /js/…), or the
// pages in /it/, /de/, /fr/ do not find them. Run it after adding a text: node .github/scripts/check_languages.js
'use strict';
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', '..', 'js', 'lang');
const dict = {};
for (const lang of ['it', 'de', 'fr']) {
  new Function('I18N', fs.readFileSync(path.join(dir, lang + '.js'), 'utf8'))({ add: d => { dict[lang] = d; } });
}
const errors = [], keys = new Set(Object.values(dict).flatMap(Object.keys));
const tags = s => (s.match(/<\/?[a-z]\/?>/g) || []).sort().join('');
for (const k of keys) {
  for (const lang in dict) {
    const v = dict[lang][k];
    if (v === undefined) { errors.push(`${lang}: missing "${k}"`); continue; }
    if (tags(k) !== tags(v)) errors.push(`${lang}: different tags in "${k}"`);
    const values = (k.match(/\{\}|#/g) || []).length;
    const byPlace = (v.match(/\{\d+\}/g) || []).map(x => +x.slice(1, -1)), inOrder = (v.match(/\{\}|#/g) || []).length;
    if (Math.max(0, ...byPlace) > values || inOrder > values) errors.push(`${lang}: too many values in "${k}"`);
    if (byPlace.length && inOrder) errors.push(`${lang}: {} and {1} together in "${k}"`);
  }
}
const root = path.join(dir, '..', '..');
const code = [...fs.readdirSync(root).filter(f => f.endsWith('.html') && f !== 'admin.html'),
  ...fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js') && !/\.min\.js$|_(data|sectors|laps|stints)\.js$/.test(f) || f === 'event_round_data.js').map(f => 'js/' + f)];
for (const f of code) fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((line, n) => {
  const m = /['"`]((?:data|js|css|img|fonts)\/|logo\.png|sw\.js|manifest\.webmanifest)[^\s]*/.exec(line);
  if (m && !/^\s*(\/\/|\*|\/\*)/.test(line)) errors.push(`${f}:${n + 1}: address without / in front: ${m[0].slice(0, 60)}`);
});
console.log(errors.length ? errors.join('\n') : `✓ ${keys.size} texts in 3 languages`);
process.exit(errors.length ? 1 : 0);
