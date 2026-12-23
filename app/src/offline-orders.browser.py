"""Integration test: synthetic orders and isolated Chromium origin, never the live database.
Run only in an isolated QA copy with OWNER_DIGEST = SHA-256("owner-a"),
then python -m http.server 8765 --bind 127.0.0.1 there. Never modify production allowlist."""
import json,os,base64,time
from pathlib import Path
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
U='http://127.0.0.1:8765/'
def token(uid):
    b=lambda x:base64.urlsafe_b64encode(json.dumps(x).encode()).decode().rstrip('=')
    return b({'alg':'none'})+'.'+b({'sub':uid})+'.fixture'
def auth(uid='owner-a',expiry=3600):
    return {'access_token':token(uid),'refresh_token':'synthetic','email':'fixture@example.test','expires_at':int(time.time()*1000)+expiry*1000}
orders=[
 {'id':2,'order_number':'TEST-002','client_name':'Тестовый покупатель','client_phone':'+79990001234','client_phone2':'','client_address':'Тестовая улица 1','order_date':'2026-12-22','delivery_date':'2026-12-23','created_at':'2026-12-22T13:00:00Z','status':'В работе','remainder':2500,'prepayment':3300,'goods_total':5800,'goods_discounted':5800,'delivery_cost':200,'lifting_cost':100,'delivery_our':True,'delivery_paid':'no','order_items':[{'id':201,'product_name':'Тестовый шкаф','qty':1,'price_retail':5800,'color':'Белый','dims':'1200 × 2000 × 500'}]},
 {'id':1,'order_number':'TEST-001','client_name':'Закрытый тест','status':'🏁 Выполнен','remainder':0,'goods_total':500,'created_at':'2026-12-21T13:00:00Z','order_items':[]}]
state={'calls':0,'writes':0,'lost':False,'denied':False,'partial':False,'uid':'owner-a'}
def route(r):
    url=r.request.url; p=urlparse(url)
    if p.hostname=='127.0.0.1':return r.continue_()
    # all external requests denied except a simulated Supabase response; no real outbound traffic.
    if 'supabase' not in p.hostname:return r.abort()
    state['calls']+=1
    if state['lost']:return r.abort()
    cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS'}
    if r.request.method=='OPTIONS':return r.fulfill(status=200,headers=cors)
    if '/auth/v1/token' in p.path:
      if state['denied']:return r.fulfill(status=400,json={'error':'invalid_grant'},headers=cors)
      return r.fulfill(status=200,json={'access_token':token(state['uid']),'refresh_token':'synthetic','expires_in':3600,'user':{'email':'fixture@example.test'}},headers=cors)
    if r.request.method!='GET':state['writes']+=1;return r.fulfill(status=400,json={'message':'test prohibits writes'},headers=cors)
    tab=p.path.split('/')[-1];q=parse_qs(p.query);data=[]
    if tab=='orders':
      data=[o for o in orders if 'id' not in q or o['id']<int(q['id'][0].split('.')[1])]
    elif tab=='order_payments':
      if state['partial']:return r.fulfill(status=503,json={'message':'temporary error'},headers=cors)
      data=[]
    elif tab=='app_roles':data=[{'role':'owner'}]
    elif tab=='app_settings':data=[{'key':'markup_pct','value':'50'}]
    return r.fulfill(status=200,json=data,headers=cors)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    c=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1,service_workers='allow')
    c.route('**/*',route)
    pg=c.new_page();pg.goto(U,wait_until='domcontentloaded')
    pg.evaluate('a=>{localStorage.setItem("vd_auth",JSON.stringify(a));localStorage.setItem("vd_observer","1")}',auth())
    pg.reload(wait_until='domcontentloaded')
    pg.wait_for_function('document.getElementById("conn-status").textContent.includes("Онлайн")')
    pg.evaluate('navigator.serviceWorker.ready')
    pg.wait_for_function('!!navigator.serviceWorker.controller')
    assert pg.locator('#vd-offline-button').is_visible()
    rect=pg.locator('#vd-offline-button').bounding_box();assert rect['x']>=0 and rect['x']+rect['width']<390,rect
    pg.locator('#vd-offline-button').click()
    pg.get_by_label('Пароль офлайн-доступа').fill('TestSecurePass123')
    pg.get_by_label('Повторите пароль').fill('TestSecurePass123')
    pg.get_by_role('button',name='Включить и сохранить').click()
    pg.get_by_text('Копия успешно сохранена.',exact=False).wait_for(timeout=20000)
    saved=pg.evaluate('localStorage.getItem("vd_offline_orders_v1")')
    assert 'Тестовый покупатель' not in saved and '79990001234' not in saved and 'TestSecurePass' not in saved
    pg.get_by_role('button',name='Закрыть',exact=True).click()
    # Simulate cold restart and expired authorization while the connection is genuinely absent.
    pg.evaluate('()=>{let a=JSON.parse(localStorage.getItem("vd_auth"));a.expires_at=0;localStorage.setItem("vd_auth",JSON.stringify(a))}')
    state['lost']=True;c.set_offline(True)
    pg.close();pg=c.new_page();pg.goto(U,wait_until='domcontentloaded')
    pg.get_by_role('heading',name='Заказы без интернета').wait_for(timeout=20000)
    pg.get_by_label('Пароль офлайн-доступа').fill('BadPass000000')
    pg.get_by_role('button',name='Открыть заказы').click()
    pg.get_by_text('Не удалось открыть: проверьте пароль и срок копии.').wait_for(timeout=10000)
    assert 'Тестовый покупатель' not in pg.locator('#vd-offline-dialog').inner_text()
    pg.wait_for_timeout(1200)
    pg.get_by_label('Пароль офлайн-доступа').fill('TestSecurePass123')
    pg.get_by_role('button',name='Открыть заказы').click()
    pg.get_by_role('heading',name='Активные заказы · офлайн').wait_for(timeout=15000)
    body=pg.locator('#vd-offline-dialog').inner_text()
    assert 'Тестовый покупатель' in body and 'Тестовая улица 1' in body and '2 800' in body and '3 300' in body,body
    assert 'Закрытый тест' not in body
    assert pg.get_by_role('link',name='+79990001234').get_attribute('href')=='tel:+79990001234'
    search=pg.get_by_role('searchbox',name='Имя, номер заказа, телефон или адрес');search.fill('нет совпадения')
    assert 'Найдено: 0 из 1' in pg.locator('#vd-offline-dialog').inner_text();search.fill('TEST-002')
    assert 'Тестовый шкаф' in pg.locator('#vd-offline-dialog').inner_text()
    assert pg.evaluate('VdOffline.blocked()')
    refused=pg.evaluate("sbPatch('orders',{remainder:0},'id=eq.2').then(()=>false,()=>true)")
    assert refused and state['writes']==0
    pg.screenshot(path='/tmp/vd-offline-mobile.png')
    # Reconnection updates encrypted snapshot, then a confirmed return to the ordinary app.
    orders[0]['remainder']=500;state['lost']=False
    c.set_offline(False)
    pg.get_by_text('Связь восстановлена. Копия обновлена;',exact=False).wait_for(timeout=20000)
    pg.get_by_role('button',name='Вернуться в онлайн-журнал').click()
    pg.wait_for_function('!document.querySelector("#vd-offline-dialog[open]") && document.getElementById("conn-status").textContent.includes("Онлайн")',timeout=20000)
    assert pg.evaluate('JSON.parse(localStorage.getItem("vd_offline_orders_v1")).snapshot.stamp')>=json.loads(saved)['snapshot']['stamp']
    # Explicitly simulate retrieval failure; previous ciphertext remains recoverable.
    old=pg.evaluate('localStorage.getItem("vd_offline_orders_v1")')
    state['partial']=True
    assert not pg.evaluate('VdOffline.refresh()')
    assert pg.evaluate('localStorage.getItem("vd_offline_orders_v1")')==old
    state['partial']=False
    # Change owner: cached account is forgotten even if same browser profile is reused.
    pg.evaluate('a=>_authSave({access_token:a.access_token,refresh_token:a.refresh_token,expires_in:3600,user:{email:a.email}})',auth('user-b'))
    assert pg.evaluate('localStorage.getItem("vd_offline_orders_v1")') is None
    # Enrollment, then explicit logout clears all private offline state.
    assert not pg.locator('#vd-offline-button').is_visible()
    state['uid']='owner-a';pg.evaluate('a=>_authSave({access_token:a.access_token,refresh_token:a.refresh_token,expires_in:3600,user:{email:a.email}})',auth())
    pg.reload(wait_until='domcontentloaded');pg.wait_for_function('document.getElementById("conn-status").textContent.includes("Онлайн")')
    pg.locator('#vd-offline-button').click()
    pg.get_by_label('Пароль офлайн-доступа').fill('TestSecurePass123')
    pg.get_by_label('Повторите пароль').fill('TestSecurePass123')
    pg.get_by_role('button',name='Включить и сохранить').click()
    pg.get_by_text('Копия успешно сохранена.',exact=False).wait_for(timeout=20000)
    pg.get_by_role('button',name='Закрыть',exact=True).click()
    pg.once('dialog',lambda d:d.accept());pg.evaluate('authLogout()')
    pg.wait_for_function('!localStorage.getItem("vd_offline_orders_v1")')
    assert state['writes']==0,state
    browser.close()
print('PASS: mobile installable app; encrypted storage, actual offline cold restart with expired token, password check, search, debts, read-only guard, reconnect, failed complete refresh, changed account, logout, no writes.')
