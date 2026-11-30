'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const sv = require('./askona-svod.js');

function row(sheet, name, extra) {
  return Object.assign({
    supplier: 'Добрый Дом',
    factory: 'Аскона',
    sheet_name: sheet,
    product_name: name,
    article: 'Длина 186,190,195,200',
    price_opt: 10000
  }, extra || {});
}

function planFrom(sheets) {
  return Object.keys(sheets).map(function (name) {
    return { sheetName: name, rows: sheets[name] };
  });
}

function names(rows) {
  return rows.map(function (r) { return r.product_name; });
}

test('повтор матраса со свода не берётся, Mom\'s Love и Comfort Extra остаются', function () {
  var plan = planFrom({
    HARMONY: [
      row('HARMONY', 'Матрас 200*080 Harmony Meditation', { price_opt: 16000 }),
      row('HARMONY', 'Матрас 200*160 Harmony Meditation', { price_opt: 28000 })
    ],
    'СВОД Матрасы': [
      row('СВОД Матрасы', 'МАТРАС 200*080 HARMONY MEDITATION', { price_opt: 15900, article: 'M1 · SONTERY' }),
      row('СВОД Матрасы', 'Матрас 200*80 Harmony Meditation', { price_opt: 16100, article: 'M2 · SONTERY' }),
      row('СВОД Матрасы', 'Матрас 200*080 Mom\'s Love Baby', { price_opt: 8087, article: 'M358 · Мир Матрасов / SONTERY' }),
      row('СВОД Матрасы', 'МАТРАС 200*080 COMFORT EXTRA', { price_opt: 27337, article: 'M777 · SONTERY' })
    ]
  });
  // «200*080» и «200*80» — один и тот же матрас. Вторая строка свода
  // совпадает с первой коллекционной по названию и размеру.
  var info = sv.filterPlan(plan, { supplier: 'Добрый Дом', factory: 'Аскона' });
  var svod = plan.filter(function (p) { return p.sheetName === 'СВОД Матрасы'; })[0];
  assert.deepEqual(names(svod.rows), [
    'Матрас 200*080 Mom\'s Love Baby',
    'МАТРАС 200*080 COMFORT EXTRA'
  ]);
  assert.equal(plan.filter(function (p) { return p.sheetName === 'HARMONY'; })[0].rows.length, 2);
  assert.equal(info.svod, 2);
  assert.equal(info.promo, 0);
  assert.ok(sv.skipNote(info).indexOf('повторы свода: 2') >= 0);
});

test('другой размер того же названия остаётся', function () {
  var plan = planFrom({
    HARMONY: [row('HARMONY', 'Матрас 200*080 Harmony Energy')],
    'СВОД Матрасы': [
      row('СВОД Матрасы', 'Матрас 200*090 Harmony Energy', { article: 'M9 · SONTERY' }),
      row('СВОД Матрасы', 'Матрас Harmony Energy', { article: '200*090' })
    ]
  });
  // Название без размера в тексте совпадает, размер записан отдельно и другой.
  var sameName = planFrom({
    HARMONY: [row('HARMONY', 'Матрас Harmony Energy', { article: '200*080' })],
    'СВОД Матрасы': [row('СВОД Матрасы', 'Матрас Harmony Energy', { article: '200*090' })]
  });
  sv.filterPlan(plan, { supplier: 'Добрый Дом', factory: 'Аскона' });
  sv.filterPlan(sameName, { supplier: 'Добрый Дом', factory: 'Аскона' });
  assert.deepEqual(names(plan[1].rows), [
    'Матрас 200*090 Harmony Energy',
    'Матрас Harmony Energy'
  ]);
  assert.equal(sameName[1].rows.length, 1);
  assert.equal(sameName[1].rows[0].article, '200*090');
});

test('Harmony Meditation с акции не берётся, другие акционные строки остаются', function () {
  var plan = planFrom({
    HARMONY: [row('HARMONY', 'Матрас 200*080 Harmony Meditation')],
    'Матрацы АКЦИЯ': [
      row('Матрацы АКЦИЯ', 'Матрас 200*080 Harmony Meditation'),
      row('Матрацы АКЦИЯ', 'Матрас 200*160 Harmony Meditation Акция'),
      row('Матрацы АКЦИЯ', 'Матрас 200*080 Harmoni Meditation'),
      row('Матрацы АКЦИЯ', 'Матрас 200*080 Comfort Support Акция', { price_opt: 8900 }),
      row('Матрацы АКЦИЯ', 'Матрас 200*090 Terapia New Cardio', { price_opt: 9650 })
    ]
  });
  var info = sv.filterPlan(plan, { supplier: 'Добрый Дом', factory: 'Аскона' });
  assert.deepEqual(names(plan[1].rows), [
    'Матрас 200*080 Comfort Support Акция',
    'Матрас 200*090 Terapia New Cardio'
  ]);
  assert.equal(info.promo, 3);
  assert.equal(info.svod, 0);
  assert.equal(plan[0].rows.length, 1);
  assert.ok(sv.skipNote(info).indexOf('Harmony Meditation с акции: 3') >= 0);
});

test('кровати и тумбы со свода остаются: название коллекции другое', function () {
  var plan = planFrom({
    'КРОВАТИ  ': [
      row('КРОВАТИ  ', 'Вивиан (без основания с ламелями) необходимо заказать Основание с ламелями', { article: 'Длина 200', price_opt: 16400 }),
      row('КРОВАТИ  ', 'Айрис с ПМ (с бельевым ящиком) комплектуется Основанием с газ. Пружинами next', { article: 'Длина 200', price_opt: 22000 })
    ],
    'СВОД Кровати': [
      row('СВОД Кровати', 'Кровать 200*090 Вивиан 2', { article: 'К405', price_opt: 14003 }),
      row('СВОД Кровати', 'Кровать 200*160 Вивиан 2', { article: 'К406', price_opt: 18000 }),
      row('СВОД Кровати', 'Тумба 200*090 Майли', { article: 'K281 · SONTERY', price_opt: 9989 })
    ]
  });
  var info = sv.filterPlan(plan, { supplier: 'Добрый Дом', factory: 'Аскона' });
  assert.equal(info.total, 0);
  assert.equal(plan[1].rows.length, 3);
  assert.equal(plan[0].rows.length, 2);
});

test('тот же размер у другого поставщика или другой фабрики не считается повтором', function () {
  var plan = planFrom({
    HARMONY: [row('HARMONY', 'Матрас 200*080 Harmony Meditation')],
    'СВОД Матрасы': [
      row('СВОД Матрасы', 'Матрас 200*080 Harmony Meditation', { supplier: 'Мебель Рум', factory: 'Аскона' }),
      row('СВОД Матрасы', 'Матрас 200*080 Harmony Meditation', { supplier: 'Добрый Дом', factory: 'Другая' })
    ]
  });
  var info = sv.filterPlan(plan, { supplier: 'Добрый Дом', factory: 'Аскона' });
  assert.equal(info.svod, 0);
  assert.equal(plan[1].rows.length, 2);
});

test('лист свода не выбрасывается целиком, аксессуар без пары на коллекции остаётся', function () {
  var plan = planFrom({
    'ПОДУШКИ (2)': [row('ПОДУШКИ (2)', 'Подушка Harmony 50*70', { article: '' })],
    'СВОД Аксессуары': [
      row('СВОД Аксессуары', 'Подушка Harmony 50*70', { article: 'A1' }),
      row('СВОД Аксессуары', 'Чехол Mom\'s Love', { article: 'A2' }),
      row('СВОД Аксессуары', 'Подушка Harmony', { article: '70*70' })
    ]
  });
  var info = sv.filterPlan(plan, { supplier: 'Добрый Дом', factory: 'Аскона' });
  assert.equal(info.svod, 1);
  assert.deepEqual(names(plan[1].rows), ['Чехол Mom\'s Love', 'Подушка Harmony']);
  assert.equal(plan.length, 2);
});

test('поиск прячет повтор и Meditation с акции и оставляет уникальное на своде', function () {
  var rows = [
    row('HARMONY', 'Матрас 200*080 Harmony Meditation'),
    row('СВОД Матрасы', 'Матрас 200*080 Harmony Meditation', { price_opt: 15900 }),
    row('СВОД Матрасы', 'Матрас 200*090 Harmony Meditation', { price_opt: 17000 }),
    row('СВОД Матрасы', 'Матрас 200*080 Mom\'s Love Baby'),
    row('СВОД Кровати', 'Кровать 200*090 Вивиан 2'),
    row('Матрацы АКЦИЯ', 'Матрас 200*160 Harmony Meditation Акция'),
    row('Матрацы АКЦИЯ', 'Матрас 200*080 Comfort Support Акция'),
    row('КРОВАТИ  ', 'Вивиан (без основания с ламелями) необходимо заказать Основание с ламелями')
  ];
  var out = sv.filterSearch(rows);
  assert.deepEqual(names(out), [
    'Матрас 200*080 Harmony Meditation',
    'Матрас 200*090 Harmony Meditation',
    'Матрас 200*080 Mom\'s Love Baby',
    'Кровать 200*090 Вивиан 2',
    'Матрас 200*080 Comfort Support Акция',
    'Вивиан (без основания с ламелями) необходимо заказать Основание с ламелями'
  ]);
});

test('коллекция файла, не отмеченная к загрузке, всё равно закрывает повтор свода', function () {
  var plan = planFrom({
    'СВОД Матрасы': [
      row('СВОД Матрасы', 'Матрас 200*080 Harmony Meditation'),
      row('СВОД Матрасы', 'Матрас 200*080 Mom\'s Love Baby')
    ]
  });
  var info = sv.filterPlan(plan, {
    supplier: 'Добрый Дом',
    factory: 'Аскона',
    reference: [{ sheetName: 'HARMONY', rows: [row('HARMONY', 'Матрас 200*080 Harmony Meditation')] }]
  });
  assert.equal(info.svod, 1);
  assert.deepEqual(names(plan[0].rows), ['Матрас 200*080 Mom\'s Love Baby']);
});
