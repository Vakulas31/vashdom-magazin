// Повторный импорт прайса Аскона (SONTERY).
//
// Листы «СВОД Матрасы», «СВОД Кровати», «СВОД Аксессуары» — калькулятор
// партнёра. Часть строк повторяет коллекцию того же файла (HARMONY, COMFORT,
// FITNESS, …): то же название без учёта регистра и тот же размер. Такие строки
// в поиск не кладём. Строка свода, у которой совпало только название, а размер
// другой, остаётся. Уникальные товары свода (Mom's Love, Comfort Extra, кровати
// и тумбы, аксессуары с собственным именем) остаются: на коллекции их нет.
//
// С листа «Матрацы АКЦИЯ» не берём Harmony Meditation. Остальные акционные
// строки (Comfort Support Акция, Terapia New Cardio и любые другие) остаются.
// Лист целиком не выбрасываем.
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.askonaSvod = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  }
  function isSvodSheet(name) {
    // \b не видит кириллицу: «свод» для него не слово.
    return /^свод(?:\s|$)/.test(norm(name));
  }
  function isPromoSheet(name) {
    return /^матрац[ыиа]?\s+акци/.test(norm(name));
  }
  function isServiceSheet(name) {
    return /^(примечан|услови|инструкц|как заказ|оглавлен|содержан|информац|важная|маркетинг)/.test(norm(name));
  }
  function sheetKind(name) {
    if (isSvodSheet(name)) return 'svod';
    if (isPromoSheet(name)) return 'promo';
    if (isServiceSheet(name)) return 'service';
    return 'collection';
  }
  function isCollectionSheet(name) {
    return sheetKind(name) === 'collection';
  }
  function looksLikeAskona(sheetNames, factory, fileName) {
    if (/аскона|askona|sontery/.test(norm((factory || '') + ' ' + (fileName || '')))) return true;
    return (sheetNames || []).some(function (sn) { return isSvodSheet(sn) || isPromoSheet(sn); });
  }
  function isMeditation(name) {
    return /(?:harmony|harmoni)\s+meditation/.test(norm(name));
  }
  // «200*080», «200*80», «80×200» — один размер. Список длин «186,190,195,200»
  // парой не является и размер не задаёт.
  function pairKey(a, b) {
    a = parseInt(a, 10);
    b = parseInt(b, 10);
    if (!(a >= 40 && a <= 400 && b >= 40 && b <= 400)) return '';
    return a < b ? (a + 'x' + b) : (b + 'x' + a);
  }
  function pairsIn(text) {
    var keys = [], seen = {}, re = /(\d{2,4})\s*[*xх×]\s*(\d{2,4})/g, m;
    while ((m = re.exec(String(text || '')))) {
      var k = pairKey(m[1], m[2]);
      if (k && !seen[k]) { seen[k] = 1; keys.push(k); }
    }
    keys.sort();
    return keys;
  }
  function nameKey(name) {
    return norm(name).replace(/(\d{2,4})\s*[*xх×]\s*(\d{2,4})/g, function (_, a, b) {
      return pairKey(a, b) || _;
    }).replace(/\s+/g, ' ').trim();
  }
  function sizeKey(row) {
    var seen = {}, all = [];
    pairsIn(row && row.product_name).concat(pairsIn(row && row.article)).forEach(function (k) {
      if (!seen[k]) { seen[k] = 1; all.push(k); }
    });
    all.sort();
    return all.join('+');
  }
  function filled(row, key, fallback) {
    var v = row && row[key];
    if (v != null && String(v).trim() !== '') return norm(v);
    return norm(fallback || '');
  }
  function scopeId(row, scope) {
    return filled(row, 'supplier', scope && scope.supplier) + '\u0001' + filled(row, 'factory', scope && scope.factory);
  }
  function rowKey(row, scope) {
    return scopeId(row, scope) + '\u0001' + nameKey(row && row.product_name) + '\u0001' + sizeKey(row);
  }
  function withDrop(rows, drop) {
    if (!drop) return rows;
    try { Object.defineProperty(rows, '_drop', { value: drop, enumerable: false }); }
    catch (e) { rows._drop = drop; }
    return rows;
  }
  function indexRows(list, sheetName, scope, index) {
    if (sheetKind(sheetName) !== 'collection') return;
    (list || []).forEach(function (row) {
      var stamped = row;
      if ((row.sheet_name || '') !== sheetName) {
        stamped = {};
        for (var k in row) stamped[k] = row[k];
        stamped.sheet_name = sheetName;
      }
      index[rowKey(stamped, scope)] = 1;
    });
  }
  // plan: [{sheetName, rows}]. reference — коллекции этого же файла, которые
  // в эту загрузку не отмечены: по ним тоже узнаём повтор, но сами не пишем.
  // Лист свода или акции остаётся в плане, даже если часть строк снята.
  function filterPlan(plan, scope) {
    scope = scope || {};
    var index = {};
    (plan || []).forEach(function (p) { indexRows(p.rows, p.sheetName, scope, index); });
    (scope.reference || []).forEach(function (p) { indexRows(p.rows, p.sheetName, scope, index); });
    var info = { svod: 0, promo: 0, total: 0, bySheet: {} };
    (plan || []).forEach(function (p) {
      var kind = sheetKind(p.sheetName);
      if (kind !== 'svod' && kind !== 'promo') return;
      var drop = p.rows && p.rows._drop;
      var kept = [], n = 0;
      (p.rows || []).forEach(function (row) {
        var meditation = kind === 'promo' && isMeditation(row.product_name);
        var duplicate = kind === 'svod' && index[rowKey(row, scope)];
        if (meditation || duplicate) {
          n++;
          if (meditation) info.promo++;
          else info.svod++;
          return;
        }
        kept.push(row);
      });
      if (n) {
        info.bySheet[p.sheetName] = (info.bySheet[p.sheetName] || 0) + n;
        p.rows = withDrop(kept, drop);
      }
    });
    info.total = info.svod + info.promo;
    return info;
  }
  // Поиск: прячем повтор, только если в этой же выдаче есть коллекция
  // с тем же поставщиком, фабрикой, названием и размером. Товар, который
  // есть только на своде, остаётся. Harmony Meditation с акции прячем всегда.
  function filterSearch(rows) {
    var list = rows || [];
    var index = {};
    list.forEach(function (row) {
      if (sheetKind(row && row.sheet_name) !== 'collection') return;
      index[rowKey(row, null)] = 1;
    });
    return list.filter(function (row) {
      var kind = sheetKind(row && row.sheet_name);
      if (kind === 'promo' && isMeditation(row && row.product_name)) return false;
      if (kind === 'svod' && index[rowKey(row, null)]) return false;
      return true;
    });
  }
  function skipNote(info) {
    info = info || {};
    var p = [];
    if (info.svod) p.push('повторы свода: ' + info.svod);
    if (info.promo) p.push('Harmony Meditation с акции: ' + info.promo);
    return p.length ? ('пропущены ' + p.join(', ')) : '';
  }

  return {
    norm: norm,
    isSvodSheet: isSvodSheet,
    isPromoSheet: isPromoSheet,
    isCollectionSheet: isCollectionSheet,
    looksLikeAskona: looksLikeAskona,
    isMeditation: isMeditation,
    nameKey: nameKey,
    sizeKey: sizeKey,
    filterPlan: filterPlan,
    filterSearch: filterSearch,
    skipNote: skipNote
  };
});
