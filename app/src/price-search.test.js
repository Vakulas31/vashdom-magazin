'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ps = require('./price-search.js');

function decodedInner(encoded) {
  var s = decodeURIComponent(encoded);
  assert.equal(s.charAt(0), '"');
  assert.equal(s.charAt(s.length - 1), '"');
  return s.slice(1, -1);
}

function likeMatch(inner, text) {
  var re = inner.replace(/[.+?^${}()|[\]\\*]/g, '\\$&').replace(/\\\*/g, '[\\s\\S]*');
  return new RegExp('^' + re + '$', 'i').test(String(text).toLowerCase().replace(/ё/g, 'е'));
}

function patterns(filter) {
  var body = filter.indexOf('or(') === 0 ? filter.slice(3, -1) : filter;
  return body.split(',').map(function (part) {
    var i = part.indexOf('.ilike.');
    assert.ok(i > 0, part);
    return decodedInner(part.slice(i + 7));
  });
}

function filterHits(filter, text) {
  return patterns(filter).some(function (p) { return likeMatch(p, text); });
}

test('запрос «сити-2» находит «Сити 2», «сити 2» находит «Сити-2»', function () {
  assert.equal(ps.queryMatches('сити-2', 'Сити 2'), true);
  assert.equal(ps.queryMatches('сити 2', 'Сити-2'), true);
  assert.equal(ps.queryMatches('сити-2', 'Кресло Сити-2'), true);
  assert.equal(ps.queryMatches('сити 2', 'Кресло-кровать Сити-2'), true);
  assert.equal(ps.queryMatches('сити-2', 'Письменный стол Сити-2'), true);
  assert.equal(ps.queryMatches('сити-2', 'Сити 2 мини'), true);
  assert.equal(ps.queryMatches('сити-2', 'Угловой Сити 2'), true);
});

test('прежние совпадения остаются, слитное написание и другая цифра — нет', function () {
  assert.equal(ps.queryMatches('кресло', 'Кресло Сити-2'), true);
  assert.equal(ps.queryMatches('сити-2', 'Кресло-кровать Сити-2'), true);
  assert.equal(ps.queryMatches('бостон', 'Диван Бостон'), true);
  assert.equal(ps.queryMatches('ёлка', 'Елка'), true);
  assert.equal(ps.queryMatches('сити-2', 'Сити 3'), false);
  assert.equal(ps.queryMatches('сити-2', 'Сити2'), false);
  assert.equal(ps.queryMatches('сити-2', 'Сити мини 2'), false);
});

test('в фильтр базы для «сити-2» входят и дефис, и пробел', function () {
  var filter = ps.colIlike('search_name', 'сити-2');
  assert.equal(filterHits(filter, 'Сити 2'), true);
  assert.equal(filterHits(filter, 'Сити-2'), true);
  assert.equal(filterHits(filter, 'Кресло Сити-2'), true);
  assert.equal(filterHits(filter, 'Сити 2 мини'), true);
  assert.equal(filterHits(filter, 'Сити 3'), false);
  assert.equal(filterHits(filter, 'Сити2'), false);
  var inners = patterns(filter);
  assert.ok(inners.some(function (p) { return p.indexOf('сити-2') >= 0; }));
  assert.ok(inners.some(function (p) { return p.indexOf('сити 2') >= 0; }));
});

test('запрос «сити 2» двумя словами по-прежнему находит «Сити-2»', function () {
  var words = 'сити 2'.split(/\s+/);
  assert.equal(words.length, 2);
  assert.ok(words.every(function (w) { return filterHits(ps.colIlike('search_name', w), 'Сити-2'); }));
  assert.ok(words.every(function (w) { return filterHits(ps.colIlike('search_name', w), 'Кресло Сити-2'); }));
});

test('слово без дефиса даёт один прежний шаблон ilike', function () {
  var filter = ps.colIlike('search_name', 'Кресло');
  assert.equal(filter.indexOf('or('), -1);
  assert.equal(patterns(filter).length, 1);
  assert.equal(patterns(filter)[0], '*кресло*');
  assert.equal(ps.colIlike('search_name', 'Ёлка').indexOf('or('), -1);
  assert.equal(patterns(ps.colIlike('search_name', 'Ёлка'))[0], '*елка*');
});

test('глобальный поиск прайса подключён к этому правилу, версия v8.34', function () {
  var html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  assert.ok(html.indexOf('src="app/src/price-search.js"') >= 0);
  assert.ok(html.indexOf('>v8.34<') >= 0);
  assert.ok(html.indexOf('function _gsTokCond') >= 0);
  var cond = html.slice(html.indexOf('function _gsTokCond'), html.indexOf('function _gsTokHit'));
  assert.ok(cond.indexOf('_snParts') >= 0);
  assert.equal(cond.indexOf("_normPat(t.w)"), -1);
  var hit = html.slice(html.indexOf('function _gsTokHit'), html.indexOf('function gsFuzzyPats'));
  assert.ok(hit.indexOf('PriceSearch.textHit') >= 0);
});
