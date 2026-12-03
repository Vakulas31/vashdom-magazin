// Поиск по строкам прайса: дефис и пробел — один и тот же знак.
//
// В search_name лежит написание из файла (меняется только ё → е).
// Запрос «сити-2» раньше искал кусок «сити-2» и не находил «Сити 2».
// «сити 2» и так находило «Сити-2»: слова проверяются по отдельности.
// Строки прайса не переписываем. Для каждого дефиса в куске запроса
// в ilike остаются оба знака.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.PriceSearch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е');
  }

  // Дефис и пробел в одном месте. «сити-2» и «сити 2» становятся одной строкой.
  function fold(s) {
    return norm(s).replace(/-/g, ' ');
  }

  function textHit(hay, needle) {
    if (needle == null || needle === '') return false;
    return fold(hay).indexOf(fold(needle)) >= 0;
  }

  // Как глобальный поиск: слова по пробелам, каждое должно найтись.
  // Внутри слова дефис равен пробелу.
  function queryMatches(query, name) {
    var words = String(query || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return false;
    return words.every(function (w) { return textHit(name, w); });
  }

  // Каждый «-» — либо дефис, либо пробел. Звёздочки фразы («тумба*для*обуви») не трогаем.
  function hyphenVariants(v) {
    var idxs = [];
    for (var i = 0; i < v.length; i++) if (v.charAt(i) === '-') idxs.push(i);
    if (!idxs.length) return [v];
    if (idxs.length > 4) return [v, v.replace(/-/g, ' ')];
    var out = [];
    var n = idxs.length;
    var limit = 1 << n;
    for (var mask = 0; mask < limit; mask++) {
      var chars = v.split('');
      for (var b = 0; b < n; b++) if (mask & (1 << b)) chars[idxs[b]] = ' ';
      var s = chars.join('');
      if (out.indexOf(s) < 0) out.push(s);
    }
    return out;
  }

  // Тот же шаблон, что _ilikePat в index.html: PostgREST читает * как %.
  function ilikeQuoted(v) {
    return encodeURIComponent('"' + '*' + String(v).replace(/(["\\])/g, '\\$1') + '*' + '"');
  }

  function ilikeParts(col, v) {
    return hyphenVariants(norm(v)).map(function (x) {
      return col + '.ilike.' + ilikeQuoted(x);
    });
  }

  function colIlike(col, v) {
    var parts = ilikeParts(col, v);
    if (parts.length === 1) return parts[0];
    return 'or(' + parts.join(',') + ')';
  }

  return {
    norm: norm,
    fold: fold,
    textHit: textHit,
    queryMatches: queryMatches,
    hyphenVariants: hyphenVariants,
    ilikeQuoted: ilikeQuoted,
    ilikeParts: ilikeParts,
    colIlike: colIlike
  };
});
