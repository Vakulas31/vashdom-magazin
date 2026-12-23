/* Защищённая, добровольно включаемая копия только активных заказов.
   На диске только шифротекст + открытый ключ; пароль и закрытый ключ не сохраняются открыто.
   Открытый ключ позволяет обновлять копию при обычном входе без повторного ввода пароля.
   Не является авторизацией на сервере и не предоставляет операций записи. */
(function(root,factory){
  var api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(typeof window!=='undefined')window.VdOffline=api;
})(typeof window!=='undefined'?window:globalThis,function(root){
  'use strict';
  var KEY='vd_offline_orders_v1', MAX_AGE=7*24*60*60*1000, ITER=600000;
  var OWNER_DIGEST='27b6e67bd82c8ed4fae1c2e286b25ff4234cec63fd6d155b54deabb380fbc3b9';
  var enc=new TextEncoder(), dec=new TextDecoder(), crypto=root.crypto;
  function bytes(n){return crypto.getRandomValues(new Uint8Array(n));}
  async function namedOwner(id){if(!id||!crypto||!crypto.subtle)return false;var b=await crypto.subtle.digest('SHA-256',enc.encode(id));return Array.from(new Uint8Array(b),function(v){return v.toString(16).padStart(2,'0');}).join('')===OWNER_DIGEST;}
  function b64(b){return root.btoa(Array.from(new Uint8Array(b),function(v){return String.fromCharCode(v);}).join(''));}
  function un64(s){return Uint8Array.from(root.atob(s),function(v){return v.charCodeAt(0);});}
  function aad(kind,id,owner,stamp){return enc.encode(JSON.stringify([1,kind,id,owner,stamp||0]));}
  async function derive(pass,salt){
    var m=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt:un64(salt),iterations:ITER,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  function validPass(p){return typeof p==='string'&&p.length>=10&&p.length<=128&&!/^(.)\1+$/.test(p)&&!/^(?:1234567890|0123456789|password123)$/i.test(p);}
  async function enroll(owner,pass){
    if(!owner||!validPass(pass))throw Error('Выберите отдельный пароль от 10 символов, не простой код.');
    var id=b64(bytes(18)), salt=b64(bytes(16)), iv=bytes(12);
    var kp=await crypto.subtle.generateKey({name:'RSA-OAEP',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['wrapKey','unwrapKey']);
    var pub=await crypto.subtle.exportKey('jwk',kp.publicKey);
    var priv=await crypto.subtle.exportKey('pkcs8',kp.privateKey), key=await derive(pass,salt);
    var locked=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv,additionalData:aad('private',id,owner)},key,priv);
    return {v:1,id:id,owner:owner,pub:pub,salt:salt,priv:{iv:b64(iv),ct:b64(locked)},snapshot:null};
  }
  async function seal(record,rows,stamp){
    var key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
    var pub=await crypto.subtle.importKey('jwk',record.pub,{name:'RSA-OAEP',hash:'SHA-256'},false,['wrapKey']);
    var iv=bytes(12);
    var ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv:iv,additionalData:aad('orders',record.id,record.owner,stamp)},key,enc.encode(JSON.stringify({orders:rows,stamp:stamp,owner:record.owner})));
    var wrapped=await crypto.subtle.wrapKey('raw',key,pub,{name:'RSA-OAEP'});
    return {stamp:stamp,iv:b64(iv),ct:b64(ciphertext),key:b64(wrapped)};
  }
  async function openRecord(record,pass,expected,now){
    if(!record||record.v!==1||record.owner!==expected||!record.snapshot)throw Error('Копия недоступна для этой учётной записи.');
    var s=record.snapshot;
    if(!Number.isFinite(s.stamp)||now-s.stamp>MAX_AGE||s.stamp>now+5*60*1000)throw Error('Копия устарела. Сначала подключитесь к интернету.');
    var k=await derive(pass,record.salt);
    var priv=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(record.priv.iv),additionalData:aad('private',record.id,record.owner)},k,un64(record.priv.ct));
    var privateKey=await crypto.subtle.importKey('pkcs8',priv,{name:'RSA-OAEP',hash:'SHA-256'},false,['unwrapKey']);
    var key=await crypto.subtle.unwrapKey('raw',un64(s.key),privateKey,{name:'RSA-OAEP'},{name:'AES-GCM',length:256},false,['decrypt']);
    var plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(s.iv),additionalData:aad('orders',record.id,record.owner,s.stamp)},key,un64(s.ct));
    var p=JSON.parse(dec.decode(plain));
    if(p.owner!==expected||p.stamp!==s.stamp||!Array.isArray(p.orders))throw Error('Повреждённая копия');
    return p;
  }
  // Никаких оптовых цен, примечаний, всей базы клиентов, истории кассы, токенов или реквизитов.
  function project(rows,calc){
    var text=function(v){return v==null?'':String(v).slice(0,2000);};
    return rows.filter(function(o){return !calc.closed(o);}).map(function(o){
      var debt=calc.debt(o),paid=calc.paid(o);
      if(!Number.isFinite(debt)||!Number.isFinite(paid))throw Error('Не удалось сверить сумму заказа');
      return {number:text(o.order_number),name:text(o.client_name),phone:text(o.client_phone),phone2:text(o.client_phone2),
        address:text(o.client_address),date:text(o.order_date),delivery:text(o.delivery_date),status:text(o.status),
        debt:debt,paid:paid,items:(o.order_items||[]).map(function(it){return {name:text(it.product_name),color:text(it.color),dims:text(it.dims),qty:calc.qty(it)};})};
    });
  }
  var dialog=null,button=null,rows=null,mode='',auto=false,connected=false,readOnly=false,epoch=0,syncing=null,armTimer=null,lockTimer=null,failures=0,nextTry=0;
  var identityUid=null,identityAllowed=false,roleAllowed=false,roleDenied=false;
  function uid(){try{return typeof root._authUserId==='function'?root._authUserId():null;}catch(e){return null;}}
  function get(){try{var r=JSON.parse(root.localStorage.getItem(KEY)||'null');return r&&r.v===1?r:null;}catch(e){return null;}}
  function current(){var r=get();return identityAllowed&&!roleDenied&&identityUid===uid()&&r&&r.owner===identityUid?r:null;}
  function available(){var r=current(),t=Date.now();return !!(r&&r.snapshot&&r.snapshot.stamp<=t+300000&&t-r.snapshot.stamp<=MAX_AGE);}
  function transient(e){return !!(root.navigator&&root.navigator.onLine===false)||!!(e&&(e.name==='TypeError'||e.name==='AbortError'||e.status>=500||e.status===429||e.network===true));}
  function setStatus(s){var el=root.document.getElementById('vd-offline-status');if(el)el.textContent=s;}
  function fmtTime(s){return new Date(s).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});}
  function make(tag,text,cls){var el=root.document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;}
  function B(text,fn,cls){var b=make('button',text,cls||'vd-of-btn');b.type='button';b.addEventListener('click',fn);return b;}
  function clear(){if(dialog)while(dialog.firstChild)dialog.removeChild(dialog.firstChild);rows=null;clearTimeout(lockTimer);}
  function header(title){dialog.append(make('h2',title,'vd-of-title'));}
  function line(text,cls){var el=make('p',text,cls||'vd-of-note');dialog.append(el);return el;}
  function footer(){var el=make('div',null,'vd-of-actions');dialog.append(el);return el;}
  function show(){if(!dialog.open){dialog.showModal();}readOnly=true;}
  function close(){clear();mode='';auto=false;readOnly=false;if(dialog&&dialog.open)dialog.close();}
  function lock(){
    if(!dialog||!dialog.open||mode!=='viewer')return;
    if(available())unlock(auto);else unavailable();
  }
  function forget(){
    epoch++;clearTimeout(armTimer);armTimer=null;connected=false;syncing=null;
    try{root.localStorage.removeItem(KEY);}catch(e){}
    close();if(button)button.textContent='Офлайн';
  }
  async function accountChanged(){
    var id=uid();
    if(identityUid!==id){identityUid=id;identityAllowed=false;roleAllowed=false;roleDenied=false;if(button)button.hidden=true;close();}
    var r=get();if(r&&r.owner!==id)forget();
    var allowed=await namedOwner(id).catch(function(){return false;});
    if(id!==uid()||identityUid!==id)return false;
    identityAllowed=allowed;
    if(!allowed){if(get())forget();if(button)button.hidden=true;return false;}
    if(button)button.hidden=!roleAllowed;
    return true;
  }
  async function roleResult(id,role){
    if(id!==uid())return false;
    var same=await accountChanged();
    if(id!==uid()||!same)return false;
    roleAllowed=role==='owner';roleDenied=!roleAllowed;
    if(roleDenied)forget();
    if(button)button.hidden=!roleAllowed;
    if(roleAllowed&&button)button.textContent=available()?'Офлайн ✓':'Офлайн';
    return roleAllowed;
  }
  function roleFailed(id){
    if(id!==uid())return;
    roleAllowed=false;if(button)button.hidden=true;
    // Отказ сети не является отзывом права: уже зашифрованная личная копия остаётся доступной до срока.
  }
  async function verifyRole(){
    var id=uid();if(!id||!await accountChanged())return false;
    var data=await root.sbGet('app_roles','select=role&user_id=eq.'+encodeURIComponent(id));
    if(!Array.isArray(data))throw Error('Не удалось проверить профиль');
    return roleResult(id,data[0]&&data[0].role);
  }
  function blocked(){return readOnly;}
  function unavailable(){clear();mode='unavailable';show();header('Нет сохранённой копии');line('Подключитесь к интернету и обновите заказы. Офлайн-доступ хранит копию не дольше 7 дней.');footer().append(B('Проверить связь',retry),B('Закрыть',close));}
  async function capture(raw,stamp){
    var record=current(), generation=epoch, start=stamp||Date.now();if(!record||!roleAllowed)return false;
    try{
      var projected=project(raw,{closed:root.isClosed,debt:root.orderDebt,paid:root.orderPaidTotal,qty:root.itemQty});
      var sealed=await seal(record,projected,start);
      var live=current();
      if(generation!==epoch||!roleAllowed||!live||live.id!==record.id||live.owner!==record.owner||(live.snapshot&&live.snapshot.stamp>start))return false;
      live.snapshot=sealed;root.localStorage.setItem(KEY,JSON.stringify(live));if(button)button.textContent='Офлайн ✓';
      return true;
    }catch(e){if(button)button.textContent='Офлайн !';return false;}
  }
  async function readFresh(){
    if(root.navigator.onLine===false)throw Object.assign(Error('Нет сети'),{network:true});
    var uidBefore=uid();if(!uidBefore||!await verifyRole())throw Error('Офлайн-доступ только для личного профиля владельца');
    // Тот же проверенный полный путь чтения, что и журнал. Без записи в БД.
    var raw=await root._vdFetchOrdersForOffline();
    if(uidBefore!==uid()||!roleAllowed)throw Error('Учётная запись изменилась');
    return raw;
  }
  function refresh(){
    if(!current())return Promise.resolve(false);
    if(syncing)return syncing;
    var generation=epoch,now=Date.now();
    syncing=(async function(){try{
      var data=await readFresh();
      if(generation!==epoch)return false;
      var ok=await capture(data,now);
      if(!ok)return false;
      connected=true;if(dialog&&dialog.open&&auto&&mode==='viewer')setStatus('Связь восстановлена. Копия обновлена; откройте обычный журнал.');
      if(dialog&&dialog.open&&auto&&mode==='unlock'){close();root.location.reload();}
      return true;
    }catch(e){connected=false;return false;}
    finally{if(generation===epoch)syncing=null;}})();return syncing;
  }
  function retry(){
    setStatus('Проверяем связь…');
    refresh().then(function(ok){if(ok){close();root.location.reload();}else setStatus('Связь пока недоступна. Последняя сохранённая копия не изменена.');});
  }
  function setup(){
    if(!roleAllowed||!identityAllowed||roleDenied)return;
    clear();mode='setup';auto=false;show();header('Автономные заказы');
    line('Включайте только на личном или доверенном устройстве. Сохраняются активные заказы с контактами и остатком к оплате, в зашифрованном виде. Срок копии — до 7 дней.');
    line('Создайте отдельный пароль от 10 символов. Он нужен только для просмотра без сети; забытый пароль нельзя восстановить.');
    var p=make('input'),p2=make('input');p.type=p2.type='password';p.autocomplete=p2.autocomplete='new-password';p.placeholder='Пароль офлайн-доступа';p2.placeholder='Повторите пароль';p.setAttribute('aria-label',p.placeholder);p2.setAttribute('aria-label',p2.placeholder);dialog.append(p,p2);
    var s=line('');s.id='vd-offline-status';s.setAttribute('role','status');
    var foot=footer(),go=B('Включить и сохранить',async function(){
      if(!validPass(p.value)||p.value!==p2.value){setStatus('Введите совпадающие пароли от 10 символов, не простой код.');return;}
      var pass=p.value;p.value=p2.value='';go.disabled=true;setStatus('Получаем актуальные заказы…');
      var owner=uid(),gen=epoch;
      try{
        var stamp=Date.now(),data=await readFresh(), record=await enroll(owner,pass);
        if(owner!==uid()||gen!==epoch||!roleAllowed||!identityAllowed||mode!=='setup')throw Error('Сеанс изменился');
        var list=project(data,{closed:root.isClosed,debt:root.orderDebt,paid:root.orderPaidTotal,qty:root.itemQty});
        record.snapshot=await seal(record,list,stamp);
        if(owner!==uid()||gen!==epoch||!roleAllowed||!identityAllowed||mode!=='setup')throw Error('Сеанс изменился');
        // Запись атомарная: прежняя копия сохраняется при неудачном сохранении.
        root.localStorage.setItem(KEY,JSON.stringify(record));connected=true;
        if(root.navigator.storage&&root.navigator.storage.persist)root.navigator.storage.persist().catch(function(){});
        if(button)button.textContent='Офлайн ✓';menu('Копия успешно сохранена. Проверьте её перед выездом.');
      }catch(e){setStatus('Не удалось сохранить копию. Проверьте сеть и свободное место, затем повторите.');go.disabled=false;}
      finally{pass='';}
    });
    foot.append(go,B('Отмена',close));
  }
  function menu(note){
    clear();mode='menu';auto=false;show();header('Автономные заказы');
    var r=current();line(note||'Просмотр активных заказов без интернета. Изменения в офлайн-режиме недоступны.');
    if(r&&r.snapshot)line('Последняя сохранённая копия: '+fmtTime(r.snapshot.stamp),'vd-of-stamp');
    var f=footer();if(available())f.append(B('Открыть сохранённые заказы',function(){unlock(false);}));
    f.append(B('Обновить копию',function(){var s=line('Обновляем…');refresh().then(function(ok){menu(ok?'Копия обновлена.':'Связь недоступна; прежняя копия сохранена.');});}));
    f.append(B('Отключить и удалить копию',function(){if(root.confirm('Удалить сохранённые заказы с этого устройства?')){forget();}}),B('Закрыть',close));
  }
  function unlock(isAuto){
    if(!available()){unavailable();return;}
    clear();auto=!!isAuto;mode='unlock';show();header('Заказы без интернета');
    line('Только просмотр. Данные могут измениться после последней синхронизации.');
    line('Последняя копия: '+fmtTime(current().snapshot.stamp),'vd-of-stamp');
    var p=make('input');p.type='password';p.autocomplete='off';p.placeholder='Пароль офлайн-доступа';p.setAttribute('aria-label',p.placeholder);dialog.append(p);
    var s=line('');s.id='vd-offline-status';s.setAttribute('role','status');
    var go=B('Открыть заказы',async function(){
      if(Date.now()<nextTry){setStatus('Подождите немного перед повторной попыткой.');return;}
      if(!p.value){setStatus('Введите пароль.');return;}
      var pass=p.value;p.value='';go.disabled=true;setStatus('Открываем копию…');var gen=epoch,r=current(),id=r&&r.id;
      try{
        var data=await openRecord(r,pass,uid(),Date.now());
        if(gen!==epoch||!current()||current().id!==id||mode!=='unlock')return;
        failures=0;nextTry=0;viewer(data,isAuto);
      }catch(e){failures++;nextTry=Date.now()+Math.min(30000,1000*Math.pow(2,failures-1));setStatus('Не удалось открыть: проверьте пароль и срок копии.');go.disabled=false;}
      finally{pass='';}
    });
    p.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();go.click();}});
    var f=footer();f.append(go,B('Проверить связь',retry));
    if(!auto)f.append(B('Закрыть',close));
    p.focus();
  }
  function viewer(data,isAuto){
    clear();auto=!!isAuto;mode='viewer';rows=data.orders;show();header('Активные заказы · офлайн');
    line('Последняя синхронизация: '+fmtTime(data.stamp),'vd-of-stamp');
    line('Только просмотр. Остатки к оплате справочные, перед расчётом проверьте их при наличии интернета.');
    var s=line(connected?'Связь восстановлена. Можно вернуться в журнал.':'');s.id='vd-offline-status';s.setAttribute('role','status');
    var input=make('input');input.type='search';input.placeholder='Имя, номер заказа, телефон или адрес';input.setAttribute('aria-label',input.placeholder);dialog.append(input);
    var result=make('div',null,'vd-of-list');dialog.append(result);
    function draw(){
      var q=input.value.trim().toLowerCase().replace(/ё/g,'е'),digits=q.replace(/\D/g,'');result.replaceChildren();
      var selected=rows.filter(function(o){var st=[o.number,o.name,o.phone,o.phone2,o.address,o.status].join(' ').toLowerCase().replace(/ё/g,'е');return !q||st.includes(q)||(digits.length>=3&&[o.phone,o.phone2].some(function(a){return a.replace(/\D/g,'').includes(digits);}));});
      result.append(make('p','Найдено: '+selected.length+' из '+rows.length,'vd-of-note'));
      selected.forEach(function(o){
        var card=make('article',null,'vd-of-card');
        card.append(make('h3',(o.name||'Без имени')+' · №'+o.number),make('div',[o.status,o.date,o.delivery?'Доставка '+o.delivery:''].filter(Boolean).join(' · '),'vd-of-note'));
        if(o.address)card.append(make('div','Адрес: '+o.address));
        [o.phone,o.phone2].filter(Boolean).forEach(function(n){var a=make('a',n);var sanitized=n.replace(/[^\d+]/g,'');if(/^\+?\d{3,15}$/.test(sanitized))a.href='tel:'+sanitized;card.append(a);});
        card.append(make('strong','Остаток к оплате: '+o.debt.toLocaleString('ru-RU')+' ₽','vd-of-debt'),make('div','Оплачено: '+o.paid.toLocaleString('ru-RU')+' ₽','vd-of-note'));
        if(o.items.length){var ul=make('ul');o.items.forEach(function(it){ul.append(make('li',[it.name,it.color,it.dims,it.qty+' шт.'].filter(Boolean).join(' · ')));});card.append(ul);}
        result.append(card);
      });
    }
    input.addEventListener('input',draw);draw();
    var f=footer();f.append(B('Заблокировать',lock),B('Вернуться в онлайн-журнал',retry));if(!auto)f.append(B('Закрыть',close));
    lockTimer=setTimeout(lock,5*60*1000);
  }
  async function mount(){
    if(dialog||!root.document||!crypto||!crypto.subtle)return;
    dialog=make('dialog');dialog.id='vd-offline-dialog';dialog.addEventListener('cancel',function(e){e.preventDefault();if(!auto)close();});root.document.body.append(dialog);
    button=B('Офлайн',function(){if(!roleAllowed||!identityAllowed||roleDenied)return;if(current())menu();else setup();},'vd-of-top');
    button.hidden=true;
    button.id='vd-offline-button';
    var top=root.document.querySelector('.topbar'),conn=root.document.getElementById('conn-status');if(conn)conn.insertAdjacentElement('afterend',button);else if(top)top.prepend(button);
    await accountChanged();
    root.addEventListener('offline',function(){connected=false;if(mode==='viewer')setStatus('Интернет недоступен.');if(available()&&!(dialog&&dialog.open))unlock(true);});
    root.addEventListener('online',function(){if(current())refresh();});
    root.addEventListener('storage',function(e){if(e.key===KEY||e.key==='vd_auth'){if(!current()){epoch++;close();if(button){button.textContent='Офлайн';button.hidden=!roleAllowed||!identityAllowed;}}else if(mode==='viewer')lock();}});
    root.document.addEventListener('visibilitychange',function(){
      if(root.document.visibilityState==='hidden'){if(mode==='viewer')lock();return;}
      if(root.navigator.onLine===false){if(available()&&!dialog.open)unlock(true);}
      else{var r=current();if(r&&(!r.snapshot||Date.now()-r.snapshot.stamp>60000))refresh();}
    });
    setInterval(function(){if(root.document.visibilityState==='visible'&&root.navigator.onLine!==false&&current())refresh();},5*60*1000);
  }
  function startup(){
    if(!available()||!dialog)return false;
    if(root.navigator.onLine===false){unlock(true);return true;}
    // Слабая сеть иногда не даёт браузеру получить сетевой ответ, хотя onLine=true.
    clearTimeout(armTimer);armTimer=setTimeout(function(){if(available()&&!connected&&!dialog.open)unlock(true);},4500);return false;
  }
  function ready(){connected=true;if(roleAllowed&&identityAllowed&&Array.isArray(root.allOrders))capture(root.allOrders,Date.now());clearTimeout(armTimer);armTimer=null;if(dialog&&dialog.open&&auto&&mode==='unlock')close();else if(dialog&&dialog.open&&auto&&mode==='viewer')setStatus('Интернет восстановлен; можно вернуться в обычный журнал.');}
  function fail(e){if(transient(e)&&available()&&dialog&&!dialog.open){unlock(true);return true;}return false;}
  return {KEY:KEY,MAX_AGE:MAX_AGE,validPass:validPass,enroll:enroll,seal:seal,openRecord:openRecord,project:project,
    mount:mount,startup:startup,ready:ready,fail:fail,forget:forget,accountChanged:accountChanged,roleResult:roleResult,roleFailed:roleFailed,namedOwner:namedOwner,transient:transient,capture:capture,refresh:refresh,blocked:blocked,available:available};
});
