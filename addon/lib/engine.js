// Shared matching engine: finds grammar patterns in a string of text.
// Returns [{p: pattern, ranges: [[start, end], ...]}]; marker ranges never overlap an earlier match.
var GPEngine = (function () {
  var compiled = null;
  function compile(list) {
    // two-part frames before single words, then harder levels first, so the more specific pattern wins a clash
    compiled = list.map(function (p, i) { return { p: p, i: i, n: p.hl[0] === 0 ? 2 : p.hl.length, re: new RegExp(p.re, 'gd') }; })
      .sort(function (a, b) { return (b.n - a.n) || (b.p.lv - a.p.lv) || (a.i - b.i); });
  }
  function find(text, allow) {
    var taken = [], out = [];
    function free(s, e) { for (var i = 0; i < taken.length; i++) if (s < taken[i][1] && e > taken[i][0]) return false; return true; }
    for (var k = 0; k < compiled.length; k++) {
      var c = compiled[k];
      if (allow && !allow(c.p)) continue;
      c.re.lastIndex = 0;
      var m;
      while ((m = c.re.exec(text))) {
        if (m[0].length === 0) { c.re.lastIndex++; continue; }
        var rs = [];
        c.p.hl.forEach(function (g) { var ix = m.indices[g]; if (ix && ix[1] > ix[0]) rs.push([ix[0], ix[1]]); });
        if (rs.length && rs.every(function (r) { return free(r[0], r[1]); })) {
          rs.forEach(function (r) { taken.push(r); });
          out.push({ p: c.p, ranges: rs });
        }
        c.re.lastIndex = m.index + 1;
      }
    }
    return out;
  }
  return { compile: compile, find: find };
})();
if (typeof module !== 'undefined') module.exports = GPEngine;
