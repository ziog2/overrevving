// Overrevving – the dictionaries of the site (js/lang/): same keys in the three languages, and the
// same tags and values as the English text. Run it after adding a text: node .github/scripts/check_languages.js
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
console.log(errors.length ? errors.join('\n') : `✓ ${keys.size} texts in 3 languages`);
process.exit(errors.length ? 1 : 0);
