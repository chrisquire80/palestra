/* Palestra service worker v3.53.22 */
const APP_VERSION = 'v3.53.22';
const CACHE = 'palestra-shell-v3.53.22';
// Independent cache revision for an asset-only hotfix; HTML shell stays unchanged.
const SHELL_CACHE = CACHE + '-r1';
const SHELL = [
  './',
  './index.html',
  './assets/app.css',
  './assets/enhancements.css',
  './assets/exercise-guide.css',
  './assets/exercise-guide.js',
  './assets/coach.js',
  './assets/training-profile.js',
  './assets/enhancements.js',
  './assets/calc.js',
  './assets/data.js',
  './assets/dashboard.js',
  './assets/progress.js',
  './assets/trainer-report.js',
  './assets/calorie-balance.js',
  './manifest.webmanifest',
  './manifest-light.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-16.png',
  './icons/favicon-32.png',
  './favicon.ico',
  './vendor/fonts/outfit-latin-wght.woff2'
];

self.addEventListener('install', function (event) {
  // Activate this version for clients still on v2.4 whose Aggiorna button
  // only reloads and does not send SKIP_WAITING.
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) { return cache.addAll(SHELL.map(function (path) { return new Request(new URL(path, self.registration.scope), { cache: "reload" }); })); }).then(function () {
      return self.skipWaiting();
    })
  );
});

// Rete di sicurezza del timer recupero (v3.12.0): se la pagina viene chiusa dal sistema prima della fine,
// il service worker (finche' resta vivo) manda la notifica "Recupero finito". Parte 2,5 s dopo la fine
// cosi' la pagina, se e' viva, notifica per prima; non fa nulla se la pagina e' visibile o ha gia' notificato.
var restJob = null;

function restJobClear() {
  if (!restJob) return;
  clearTimeout(restJob.timer);
  try { restJob.resolve(); } catch (err) {}
  restJob = null;
}

function restJobFire(job) {
  if (restJob !== job) return Promise.resolve();
  restJob = null;
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i].visibilityState === 'visible') return null;
    }
    return self.registration.getNotifications({ tag: 'palestra-rest' }).then(function (ns) {
      var j;
      for (j = 0; j < ns.length; j++) {
        if (ns[j].data && ns[j].data.done) return null;
      }
      return self.registration.showNotification('Palestra · Fine recupero \u2014 vai!', {
        body: 'Tocca per tornare alla scheda.',
        tag: 'palestra-rest', icon: './icons/icon-192.png', badge: './icons/icon-192.png', lang: 'it',
        vibrate: [40, 24, 40, 24, 40, 24, 40, 24, 40, 24, 40, 24, 40, 24, 40, 24, 40, 60, 420],
        renotify: true, requireInteraction: true, silent: false,
        timestamp: Date.now(), data: { rest: true, done: true }
      });
    });
  }).catch(function () {});
}

self.addEventListener('message', function (event) {
  var data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'REST_CANCEL') {
    restJobClear();
    return;
  }
  if (data.type === 'REST_SCHEDULE') {
    var delay = Number(data.endAt) - Date.now() + 2500;
    restJobClear();
    if (!isFinite(delay) || delay > 285000 || delay < -60000) return;
    var job = { timer: 0, resolve: function () {} };
    restJob = job;
    event.waitUntil(new Promise(function (resolve) {
      job.resolve = resolve;
      job.timer = setTimeout(function () { restJobFire(job).then(resolve, resolve); }, Math.max(0, delay));
    }));
  }
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) { return key !== SHELL_CACHE && key.indexOf("palestra-") === 0; }).map(function (key) {
        return caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (/\/sw\.js$/.test(url.pathname)) return;
  // Keep the installed version coherent: query-versioned asset URLs in
  // index.html must resolve to the same precached shell when offline.
  var navigation = request.mode === 'navigate';
  var canonical = navigation ? new URL('./index.html', self.registration.scope) : new URL(url.href);
  if (!navigation && canonical.searchParams.get('v') === APP_VERSION.slice(1) &&
      Array.from(canonical.searchParams.keys()).length === 1) canonical.search = '';
  var shellUrls = SHELL.map(function (path) { return new URL(path, self.registration.scope).href; });
  if (!navigation && shellUrls.indexOf(canonical.href) === -1) return;
  event.respondWith(caches.open(SHELL_CACHE).then(function (cache) {
    return cache.match(canonical.href).then(function (cached) {
      // The service worker update installs a new coherent shell. Never cache
      // navigation URLs carrying query parameters or return HTML for a script.
      return cached || fetch(request);
    });
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      var i;
      for (i = 0; i < clientList.length; i++) {
        if (clientList[i].url && 'focus' in clientList[i]) return clientList[i].focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./');
    })
  );
});

self.addEventListener('sync', function (event) {
  if (event.tag !== 'palestra-flush') return;
  event.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).then(function (clients) {
      clients.forEach(function (client) {
        client.postMessage({ type: 'FLUSH_QUEUE' });
      });
    })
  );
});
