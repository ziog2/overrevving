// Overrevving – round navigation at the top of the event pages, like F1: ← [round list] →
(function () {
  'use strict';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // rounds: [{ round, name, text? }], href(round) -> url (text: option label, default "<round> · <label or name>")
  window.eventNavHtml = function (rounds, current, href) {
    var i = rounds.findIndex(function (r) { return r.round === current; });
    var prev = i > 0 ? rounds[i - 1] : null, next = i >= 0 && i < rounds.length - 1 ? rounds[i + 1] : null;
    var opts = rounds.map(function (r) {
      return '<option value="' + esc(href(r)) + '"' + (r.round === current ? ' selected' : '') + '>' +
        esc(r.text || (r.round + ' · ' + (r.label || r.name))) + '</option>';
    }).join('');
    return '<div class="event-nav">' +
      (prev ? '<a href="' + esc(href(prev)) + '" title="Previous: ' + esc(prev.name) + '">←</a>' : '<a class="disabled">←</a>') +
      '<select aria-label="Choose round" onchange="if(this.value)location.href=this.value">' + opts + '</select>' +
      (next ? '<a href="' + esc(href(next)) + '" title="Next: ' + esc(next.name) + '">→</a>' : '<a class="disabled">→</a>') +
      '</div>';
  };
})();
