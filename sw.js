// Service worker приложения «ВашДом — Журнал заказов».
var CACHE = 'vashdom-8.38';
var SHELL = ['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png',
  './app/src/shifts.js','./app/src/local-fixture.js','./app/src/variant-match.js',
  './app/src/price-matrix.js','./app/src/askona-svod.js','./app/src/price-search.js','./app/src/offline-orders.js'];
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){return c.addAll(SHELL);}).then(function(){return self.skipWaiting();}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(keys){return Promise.all(keys.filter(function(k){return k.indexOf('vashdom-')===0&&k!==CACHE;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));
});
self.addEventListener('fetch',function(e){
  var req=e.request;if(req.method!=='GET')return;
  var url=new URL(req.url);
  // Данные Supabase не попадают в обычный браузерный кэш приложения.
  if (url.hostname.indexOf('supabase') >= 0) return;
  if(url.hostname.indexOf('cdnjs.cloudflare.com')>=0){
    e.respondWith(caches.open(CACHE).then(function(cache){return cache.match(req).then(function(hit){
      if(hit)return hit;return fetch(req).then(function(res){if(res.ok)cache.put(req,res.clone()).catch(function(){});return res;});
    });}));return;
  }
  if (url.origin === location.origin && url.href.indexOf(self.registration.scope)===0) {
    e.respondWith(caches.open(CACHE).then(async function(cache){
      var exact=await cache.match(req), nav=req.mode==='navigate';
      var fallback=exact||(nav?await cache.match('./index.html'):null);
      var controller=new AbortController(),timer=fallback?setTimeout(function(){controller.abort();},2500):null;
      try{
        var res=await fetch(req,{signal:controller.signal});
        if(res.ok)await cache.put(req,res.clone()).catch(function(){});
        if(!res.ok&&res.status>=500&&fallback)return fallback;
        return res;
      }catch(err){if(fallback)return fallback;throw err;}
      finally{if(timer)clearTimeout(timer);}
    }));
  }
});
