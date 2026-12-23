'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const o=require('./offline-orders');
const fs=require('node:fs');
const DATA=[{number:'Тест-1',name:'Тестовый клиент',phone:'80000000000',address:'Тестовый адрес',debt:2700,paid:3300,items:[]}];
let rec,stamp=Date.now();
test('Зашифрованная копия, без пароля и данных клиента в открытом виде',async()=>{
  rec=await o.enroll('user-a','SafeTestPass123');
  rec.snapshot=await o.seal(rec,DATA,stamp);
  const serialized=JSON.stringify(rec);
  assert(!serialized.includes('Тестовый клиент')&&!serialized.includes('80000000000')&&!serialized.includes('SafeTestPass123'));
  assert.deepEqual((await o.openRecord(rec,'SafeTestPass123','user-a',stamp)).orders,DATA);
});
test('Неверный пароль, другой пользователь, истёкший срок, подмена времени отклоняются',async()=>{
  await assert.rejects(o.openRecord(rec,'WrongPass12345','user-a',stamp));
  await assert.rejects(o.openRecord(rec,'SafeTestPass123','user-b',stamp),/недоступна/);
  await assert.rejects(o.openRecord(rec,'SafeTestPass123','user-a',stamp+o.MAX_AGE+1),/устарела/);
  const tampered=structuredClone(rec);tampered.snapshot.stamp+=1;
  await assert.rejects(o.openRecord(tampered,'SafeTestPass123','user-a',stamp+1));
});
test('Новая копия сохраняется без пароля, повторное открытие расшифровывает новую версию',async()=>{
  rec.snapshot=await o.seal(rec,[{...DATA[0],debt:1200}],stamp+2000);
  assert.equal((await o.openRecord(rec,'SafeTestPass123','user-a',stamp+2000)).orders[0].debt,1200);
});
test('Только активные заказы и разрешённые поля, действующие расчёты долга и оплаты',()=>{
  let raw=[{order_number:123,client_name:'Клиент',client_address:'Адрес',client_phone:'123',status:'В работе',opt:999,notes:'НЕ ХРАНИТЬ',order_items:[{product_name:'шкаф',qty:2,opt:111}],order_payments:[{comment:'НЕ ХРАНИТЬ'}]},
    {order_number:456,status:'Выполнен'}, {order_number:789,status:'Отменён'}];
  let p=o.project(raw,{closed:x=>x.status!=='В работе',debt:()=>123,paid:()=>456,qty:x=>x.qty});
  assert.equal(p.length,1);assert.equal(p[0].debt,123);assert.equal(p[0].paid,456);assert.equal(p[0].items[0].qty,2);
  assert(!JSON.stringify(p).includes('НЕ ХРАНИТЬ'));assert(!JSON.stringify(p).includes('"opt"'));
});
test('Отказ от простого кода, кэширование оболочки и запрет Supabase в SW',()=>{
  assert.equal(o.validPass('1234567890'),false);assert.equal(o.validPass('1111111111'),false);assert.equal(o.validPass('123456'),false);
  assert.equal(o.validPass('Unique121212'),true);
  let sw=fs.readFileSync(__dirname+'/../../sw.js','utf8');
  assert.match(sw,/vashdom-8\.38/);assert.match(sw,/app\/src\/offline-orders\.js/);assert.match(sw,/hostname\.indexOf\('supabase'\) >= 0\) return/);
});
test('Владелец: только точный профиль + свежая серверная роль; другие профили и отзыв роли не сохраняют копию',async()=>{
  // Изолированный синтетический профиль, замена allowlist только внутри тестового контекста.
  const vm=require('node:vm'),crypto=require('node:crypto');
  const hash=crypto.createHash('sha256').update('test-owner-id').digest('hex');
  const source=fs.readFileSync(__dirname+'/offline-orders.js','utf8').replace(/var OWNER_DIGEST='[0-9a-f]{64}'/,"var OWNER_DIGEST='"+hash+"'");
  const storage=new Map();let uid='test-owner-id',result;
  const ctx=vm.createContext({module:{exports:{}},crypto:crypto.webcrypto,TextEncoder,TextDecoder,atob,btoa,Date,setTimeout,clearTimeout,
    localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    _authUserId:()=>uid, navigator:{onLine:true}});
  vm.runInContext(source,ctx);result=ctx.module.exports;
  assert.equal(await result.namedOwner('test-owner-id'),true);
  assert.equal(await result.roleResult(uid,'seller'),false);
  assert.equal(await result.roleResult(uid,'owner'),true);
  storage.set(result.KEY,JSON.stringify({v:1,owner:uid,snapshot:{stamp:Date.now()}}));
  assert.equal(result.available(),true);
  result.roleFailed(uid);assert.equal(result.available(),true,'temporary network failure retains encrypted owner copy');
  assert.equal(await result.roleResult(uid,'seller'),false);assert.equal(storage.has(result.KEY),false);
  uid='another-owner';assert.equal(await result.roleResult(uid,'owner'),false,'a different account cannot use the feature even with owner role');
  storage.set(result.KEY,JSON.stringify({v:1,owner:uid,snapshot:{stamp:Date.now()}}));
  await result.accountChanged();assert.equal(storage.has(result.KEY),false);assert.equal(result.available(),false);
});
