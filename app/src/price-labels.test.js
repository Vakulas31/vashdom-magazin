'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');

// Run the actual inline form/render/save/print functions from the published entry point,
// with local storage and an isolated DOM adapter. No real database or print dialog.
function app(){
  const nodes = {}, values = new Map(), prints = [], notices = [];
  function input(id){
    if(!nodes[id])nodes[id]={value:'',checked:false,style:{},innerHTML:'',textContent:'',
      querySelectorAll(){return[]},querySelector(){return this},focus(){},select(){},scrollIntoView(){}};
    return nodes[id];
  }
  input('pl-format').value='half';input('pl-template').value='classic';input('pl-copies').value='1';
  input('pl-chiptype').value='sofa';input('pl-persheet').value='2';
  const ctx=vm.createContext({document:{getElementById:input},localStorage:{getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)},
    LOGO:'logo.png',qrDataUrl:(t)=>'qr-'+t,toast:(t)=>notices.push(t),confirm:()=>false,
    sbGet:async()=>[], _auth:null,retailFromOpt:x=>Math.ceil(x*1.5/100)*100});
  ctx.window=ctx;
  const lib=html.slice(html.indexOf('var LABEL_MAX_FEATS=4;'),html.indexOf('// ── ПЕЧАТЬ ЖУРНАЛА ЗАКАЗОВ (в работе / все) ──────────────',html.indexOf('var LABEL_MAX_FEATS=4;')));
  for(const name of ['fmt','esc','_eNorm','kitCompatText'])vm.runInContext(html.match(new RegExp('^function '+name+'\\([^\\n]*','m'))[0],ctx);
  vm.runInContext(lib,ctx);
  ctx._openPrintWindow=(h)=>{prints.push(h)};
  ctx._plSavedInDb=false;ctx._plCatalogMatch=async()=>null;
  return {ctx,input,values,prints,notices};
}
const pos=(s,needle)=>{const i=s.indexOf(needle);assert.ok(i>=0,needle);return i};
const data={v:2,name:'Диван Восток',kind:'Фабрика',dims:'2100×930×900 мм',dimsOrder:'whd',sleep:'1860×1200 мм',mech:'Книжка',color:'Серый',mat:'Микровелюр',features:'Гарантия 18 мес\nЯщик для белья',price:'18000',oldprice:'20000',copies:1};

test('селектор имеет текущий макет первым; форма Ш×В×Г, поля банка нет',()=>{
  const selector=html.match(/<select id="pl-template"[\s\S]*?<\/select>/)[0];
  assert.ok(pos(selector,'value="classic"')<pos(selector,'value="topPrice"'));
  assert.ok(html.includes('Размер (Ш×В×Г)'));
  assert.ok(!html.includes('id="pl-bank"'));
  assert.ok(!html.includes('Размер (Ш×Г×В)'));
});
test('обе схемы сохраняют настоящие цены, скидку и QR; цена перемещается только в выбранном макете',()=>{
  const {ctx}=app();
  for(const spec of [ctx._labelSpec2(),ctx._labelSpec4(),ctx._labelSpecSmall()]){
    const old=ctx._labelHtml(spec,{...data,qr:'ABC',bank:'ОТП'});
    const next=ctx._labelHtml(spec,{...data,qr:'ABC',template:'topPrice',bank:'ОТП'});
    assert.ok(pos(old,'class="bd"')<pos(old,'class="pb"'));
    assert.ok(pos(next,'class="pb"')<pos(next,'class="bd"'));
    assert.ok(next.includes('class="lbl top-price'));
    for(const result of [old,next]){
      assert.match(result,/18\s000 ₽/);assert.match(result,/20\s000 ₽/);assert.match(result,/Выгода 2\s000 ₽/);
      assert.match(result,/qr-ABC/);assert.ok(!result.includes('ОТП'));assert.ok(!/рассроч|кредит/i.test(result));
      assert.ok(result.includes('Ш×В×Г'));assert.ok(result.includes('Книжка'));
    }
    const reg=ctx._labelHtml(spec,{...data,template:'topPrice',oldprice:'17000'});
    assert.ok(!reg.includes('Выгода'));assert.match(reg,/18\s000 ₽/);
  }
  assert.match(ctx._labelCss(ctx._labelSpec2()),/\.lbl\.top-price \.logo\{filter:grayscale\(100%\)/);
  assert.match(ctx._labelCss(ctx._labelSpec2()),/\.lbl\.top-price \.np\.sale\{color:#000(?:;[^}]*)?\}/);
});
test('рассрочка/кредит не печатаются даже в старом promo; реальные преимущества остаются',()=>{
 const {ctx}=app();
 for(const template of ['classic','topPrice']){
   const legacy={name:'Модель',features:'Ящик для белья,Рассрочка без %,Съёмный чехол',promo:'Гарантия 18 мес, кредит 0% · Пружинная змейка',bank:'ОТП Банк',incl:'Столешница; Рассрочка 12 мес',price:'5500',template};
   const result=ctx._labelHtml(ctx._labelSpec2(),legacy);
   assert.ok(!/рассроч|кредит|ОТП/i.test(result));
   for(const f of ['Ящик для белья','Съёмный чехол','Гарантия 18 мес','Пружинная змейка','Столешница'])assert.ok(result.includes(f),f);
   assert.ok(legacy.features.includes('Рассрочка')); // не чистим запись в базе при печати
 }
});
test('структурированные размеры и подписанные величины Ш×В×Г, непонятная тройка без перестановки',()=>{
 const {ctx}=app();
 assert.equal(ctx._plDimsStr(800,2080,570),'800×2080×570 мм');
 assert.equal(ctx._plDimsStr(800,2080,null),'800×2080×— мм');
 const d=ctx._plParsePriceRow({product_name:'Шкаф',dim_w:800,dim_h:2080,dim_d:570});
 assert.equal(d.dims,'800×2080×570 мм');assert.equal(d.dimsOrder,'whd');
 const info=ctx._plDimsInfoFromText('Ширина 150 см Глубина 83 см Высота 80 см');
 assert.equal(info.value,'1500×800×830 мм');assert.equal(info.order,'whd');
 const mixed=ctx._plDimsInfoFromText('Ширина 150 см Глубина 830 мм Высота 0,8 м');
 assert.equal(mixed.value,'1500×800×830 мм');assert.equal(mixed.order,'whd');
 const raw=ctx._plDimsInfoFromText('2100x900x930 мм');
 assert.equal(raw.value,'2100×900×930 мм');assert.equal(raw.order,'');
 assert.equal(ctx._plParsePriceRow({product_name:'Диван',article:'2100x900x930 мм'}).dimsOrder,'');
});
test('предпросмотр, повторное открытие и сохранение не меняют старые неподтверждённые размеры',async()=>{
 const {ctx,input}=app(); const legacy={...data,dims:'2100×900×930 мм',dimsOrder:'',template:undefined};
 ctx._fillLabelForm(legacy);
 assert.equal(input('pl-template').value,'classic');assert.equal(input('pl-dims').value,legacy.dims);
 assert.equal(input('pl-dims-whd').checked,false);assert.ok(input('pl-warn').innerHTML.includes('Проверьте порядок размеров'));
 assert.ok(!input('pl-preview').innerHTML.includes('размер (Ш×В×Г)'));
 input('pl-template').value='topPrice';ctx.renderPriceLabel();assert.match(input('pl-preview').innerHTML,/class="lbl top-price/);
 await ctx.saveCurrentLabel();const rec=ctx._plSaved[0];assert.equal(rec.data.template,'topPrice');assert.equal(rec.data.dims,legacy.dims);assert.equal(rec.data.dimsOrder,'');
 assert.equal(rec.price,18000);ctx.clearPriceLabel();assert.equal(input('pl-template').value,'classic');
 ctx.loadSavedLabel(0);assert.equal(input('pl-template').value,'topPrice');assert.equal(input('pl-dims').value,legacy.dims);
 input('pl-dims').value='2100×930×900 мм';ctx.plDimsEdited();assert.equal(input('pl-dims-whd').checked,false);
 input('pl-dims-whd').checked=true;ctx.renderPriceLabel();assert.ok(input('pl-preview').innerHTML.includes('размер (Ш×В×Г)'));
 assert.equal(ctx._labelData().dimsOrder,'whd');
});
test('предпросмотр/одиночная печать/смешанный лист 2 и 4 на А4 и загрузка из очереди',()=>{
 const {ctx,input,prints,values}=app();
 ctx._fillLabelForm({...data,copies:2});ctx.addLabelToQueue();
 input('pl-template').value='topPrice';ctx.renderPriceLabel();ctx.printPriceLabel();
 assert.equal((prints[0].match(/class="lbl top-price/g)||[]).length,2);
 ctx.addLabelToQueue();
 for(const per of ['2','4']){
   input('pl-persheet').value=per;ctx.printLabelSheet();const h=prints.at(-1);
   assert.equal((h.match(/class="lbl top-price/g)||[]).length,2);
   assert.equal((h.match(/class="lbl(?: wide)?"/g)||[]).length,2);
   if(per==='4')assert.ok(h.includes('class="grid"'));
 }
 assert.equal(JSON.parse(values.get('vd_label_queue'))[1].template,'topPrice');
 ctx.loadLabelQ(0);assert.equal(input('pl-template').value,'classic');
 ctx.loadLabelQ(1);assert.equal(input('pl-template').value,'topPrice');
 input('pl-format').value='small';ctx.printPriceLabel();assert.ok(prints.at(-1).includes('@page{size:60mm 80mm'));
});
test('автозаполнение: из прайса с подписанными полями или каталога; сырой текст не считается проверенным',async()=>{
 const {ctx,input}=app();input('pl-template').value='topPrice';
 ctx._plFindRows=[{product_name:'Шкаф',price_opt:1000,dim_w:800,dim_h:2080,dim_d:570,article:'SKU1'},
 {product_name:'Диван',price_opt:2000,article:'2100×900×930 мм'}, {product_name:'Стул',price_opt:100}];
 await ctx.plPickFromPrice(0);assert.equal(input('pl-template').value,'topPrice');assert.equal(input('pl-dims').value,'800×2080×570 мм');assert.equal(input('pl-dims-whd').checked,true);assert.equal(input('pl-price').value,'1500');
 await ctx.plPickFromPrice(1);assert.equal(input('pl-dims').value,'2100×900×930 мм');assert.equal(input('pl-dims-whd').checked,false);
 ctx._plCatalogMatch=async()=>({dim_w:400,dim_h:850,dim_d:450});
 await ctx.plPickFromPrice(2);assert.equal(input('pl-dims').value,'400×850×450 мм');assert.equal(input('pl-dims-whd').checked,true);
});
