const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test')
const html=fs.readFileSync(__dirname+'/../../index.html','utf8').replaceAll('\r\n','\n')
function setup(){
 const el={},ctx=vm.createContext({document:{getElementById:()=>el},el,_hasPreCols:true,cashRequest:0,
 _probeFloorCols(){},_probePreCols(){},renderOrders(){},updateManagerFilter(){},_showTruncNote(){},toast(){},_renderCashUI(){},
 async sbGet(t,q){
  if(ctx.fail===t)throw Error('offline')
  assert.equal(q.split('&order=').length,2)
  const max=Number(q.match(/id=lt\.(\d+)/)?.[1]||2007)-1
  return Array.from({length:Math.min(271,max)},(_,i)=>({id:max-i,order_id:max-i}))
 }})
 for(const f of ['financialRows','loadOrders','loadOrderPays','_cashOrdersQs','_cashOrders','renderCash']){
 const i=html.indexOf((f==='financialRows'?'async ':'')+'function '+f+'(')
 assert.ok(i>=0)
 vm.runInContext(html.slice(i,html.indexOf('\n}',i)+2),ctx)
 }
 return ctx
}
test('Все страницы, включая старые заказы и изъятия',async()=>{
 const c=setup();await c.loadOrders();assert.equal(c.allOrders.length,2006)
 assert.equal(c.allOrders.at(-1).order_payments[0].id,1)
 await c.renderCash()
 for(const rows of Object.values(c._cashRaw))assert.equal(rows.length,2006)
})
test('Сбой не превращается в пустой список и ложный итог',async()=>{
 const c=setup();await c.loadOrders();const old=c.allOrders
 c.fail='order_payments';await assert.rejects(c.loadOrders(),/offline/);assert.equal(c.allOrders,old)
 for(const t of ['order_items','orders','cash_withdrawals','order_payments']){
 c.fail=t;await c.renderCash();assert.equal(c._cashRaw,null);assert.match(c.el.innerHTML,/Повторить загрузку/)
 }
})
test('Повторная страница не дублирует деньги',async()=>{
 const c=setup();c.sbGet=async()=>[{id:5}]
 await assert.rejects(c.loadOrders(),/порядок/)
})
test('Проверка разбивки только при создании',()=>{
 const i=html.indexOf('  if(!editId&&_preTotal')
 const check=new Function('editId','prepay','_preTotal','toast','fmt','btn','_saving',html.slice(i,html.indexOf('  if(prepay>0&&_preTotal',i))+'return true')
 for(const [id,p,t,ok] of [['',10000,12000,false],['',0,2000,false],['',500,500,true],['1',500,600,true]])assert.equal(!!check(id,p,t,()=>{},String,{},true),ok)
})
