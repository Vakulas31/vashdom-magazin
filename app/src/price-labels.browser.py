"""Browser regression test: python app/src/price-labels.browser.py <repo> <output>
Requires playwright and Chrome/Chromium; set CHROMIUM_PATH if not Playwright default.
Only the pricing form and functions are loaded, never the live app/database.
"""
import os,re,sys,json
from pathlib import Path
from playwright.sync_api import sync_playwright
repo=Path(sys.argv[1])
out=Path(sys.argv[2]); out.mkdir(exist_ok=True,parents=True)
html=(repo/'index.html').read_text()
lib=html[html.index('var LABEL_MAX_FEATS=4;'):html.index('// ── ПЕЧАТЬ ЖУРНАЛА ЗАКАЗОВ (в работе / все) ──────────────',html.index('var LABEL_MAX_FEATS=4;'))]
extra='\n'.join(re.search('^function '+n+r'\([^\n]*',html,re.M)[0] for n in ['fmt','esc','_eNorm','kitCompatText'])
logo=re.search('^var LOGO=.*',html,re.M)[0]; qr_lib=re.search(r'<script>(/\* qrcode-generator[\s\S]*?)</script>',html).group(1); qr_fn=html[html.index('function qrDataUrl('):html.index('// ═══ v7.87:')];
fmts=['half','small']
sample={'name':'Диван-книжка "Алиса"','price':'21600','dims':'1800×1200×1000 мм','features':'Ящик для белья\nНезависимый пружинный блок\nПружинная змейка'}
dense={'name':'Диван угловой «Александра Люкс» с оттоманкой и независимым пружинным блоком','price':'124500','oldprice':'149500','kind':'Фабрика производителя','dims':'2600×900×1500 мм','sleep':'2100×1600 мм','mat':'Велюр антикоготь премиальный','mech':'Тик-так, еврокнижка','color':'Сине-серый графит','features':'Ящик для белья\nНезависимый пружинный блок\nСъёмные чехлы подушек\nТкань повышенной износостойкости','incl':'Декоративные подушки и комплект ножек','qr':'https://example.com'}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-software-rasterizer'])
 pg=browser.new_page(viewport={'width':1000,'height':1200},device_scale_factor=1)
 pg.route('**/*',lambda route:route.abort())
 form_html=html[html.index('<div class="page" id="page-pricelabels">'):html.index('  <!-- v7.92: ценники на матрасы',html.index('<div class="page" id="page-pricelabels">'))].replace('class="page"','class="page active"',1)+'</div>'
 app_css=''.join(re.findall(r'<style(?: [^>]*)?>[\s\S]*?</style>',html[:html.index('<div class="page" id="page-pricelabels">')]))
 for fixture,d in [('sample',sample),('dense',dense)]:
  for form in ['half','small','4']:
   pg.set_content(app_css+form_html+'<select id="pl-persheet"><option value="4">4</option></select>')

   pg.evaluate(qr_lib+'\n'+qr_fn+'\n'+logo+'\n'+extra+'\n'+lib+'\n'+'_pushRecent=()=>{};renderLabelChips=()=>{};_openPrintWindow=(h)=>{window.result=h};')
   pg.evaluate('d=>{for(const [k,v] of Object.entries(d)){const el=document.getElementById("pl-"+k); if(el)el.value=v;} document.getElementById("pl-template").value="topPrice";document.getElementById("pl-copies").value="1";document.getElementById("pl-dims-whd").checked=true;}',d)
   pg.evaluate('f=>document.getElementById("pl-format").value=f',form if form!='4' else 'half')
   pg.evaluate('renderPriceLabel()')
   pg.evaluate('async()=>{await Promise.all([...document.images].map(x=>x.decode().catch(()=>{})));_fitLabels(document.getElementById("pl-preview"))}')
   if form=='half' and fixture=='sample':
    assert pg.locator('#pl-preview .fl>div').count()==3
    assert float(pg.locator('#pl-preview .nm').evaluate('(e)=>parseFloat(getComputedStyle(e).fontSize)'))>=37.3
    assert float(pg.locator('#pl-preview .fl').evaluate('(e)=>parseFloat(getComputedStyle(e).fontSize)'))>=24
    pg.locator('#pl-preview .lbl').screenshot(path=str(out/'preview-sample-half.png'))
   if form=='4':
    pg.evaluate('()=>{_labelQ=[_labelData()];document.getElementById("pl-persheet").value="4";printLabelSheet()}'); h=pg.evaluate('window.result')
   else:
    pg.evaluate('printPriceLabel()'); h=pg.evaluate('window.result')
   pg.set_content(h)
   pg.evaluate(lib)
   pg.evaluate('async()=>{await Promise.all([...document.images].map(x=>x.decode().catch(()=>{})));}')
   before=pg.evaluate('()=>{const l=document.querySelector(".lbl"); return [l,...l.querySelectorAll(".hd-t,.bd,.sp .cell,.fl>div")].map(e=>[e.className,e.scrollHeight,e.clientHeight,e.scrollWidth,e.clientWidth])}')
   pg.evaluate('_fitLabels(document)')
   res=pg.evaluate('()=>{const l=document.querySelector(".lbl");const r={k:l.style.getPropertyValue("--k"),g:l.style.getPropertyValue("--g"),ex:_lblExcess(l)};for(const cls of [".nm",".np",".sp .v",".sp .c",".fl",".inc"]){const x=l.querySelector(cls);if(x)r[cls]=[getComputedStyle(x).fontSize,x.scrollHeight,x.clientHeight,x.scrollWidth,x.clientWidth]};const bd=l.querySelector(".bd");const b=bd.getBoundingClientRect();const rects=[...bd.children].map(c=>c.getBoundingClientRect());r.fitOverflow=l.hasAttribute("data-fit-overflow");r.fitSmall=l.hasAttribute("data-fit-small");r.body=[b.height,b.top,b.bottom,rects.map(c=>[c.top,c.bottom])];return r}')
   print(fixture,form,'before',before,'after',res,flush=True)
   if fixture=='sample':
    assert pg.locator('.fl>div').count()==3, 'all 3 feature bullets'
    assert not res['fitOverflow'] and res['k']=='1',res
    if form=='half':
     assert float(res['.nm'][0][:-2])>=37.3 and float(res['.sp .v'][0][:-2])>=29.3 and float(res['.fl'][0][:-2])>=24,res
     # The old false-overflow trigger must not reduce new label fonts.
     pg.locator('.lbl').evaluate('(e)=>Object.defineProperty(e,"scrollHeight",{value:e.clientHeight+30})')
     pg.evaluate('_fitLabels(document)')
     assert pg.locator('.lbl').evaluate('(e)=>e.style.getPropertyValue("--k")')=='1'
     assert pg.locator('.lbl').evaluate('(e)=>e.style.getPropertyValue("--g")')==res['g']
   else:
    assert pg.locator('.qrimg').evaluate('(e)=>e.src.startsWith("data:image/gif;base64,") && e.naturalWidth>0')
    if form=='small': assert res['fitOverflow'], 'unreadable dense small must be blocked'
    else:
     assert not res['fitOverflow'],res
     if form=='half': assert float(res['.sp .v'][0][:-2])>=18 and float(res['.fl'][0][:-2])>=16,res
   if not res['fitOverflow']:
    top,bottom,rects=res['body'][1:]
    assert all(a>=top-2 and b<=bottom+2 for a,b in rects),res
   pg.locator('.lbl').screenshot(path=str(out/f'{fixture}-{form}.png'))
   pg.pdf(path=str(out/f'{fixture}-{form}.pdf'),prefer_css_page_size=True,print_background=True)
 browser.close()
print("Browser checks passed: preview, sparse/dense print, 4-up queue, real QR, false-overflow and readability guard.")
