/* Palestra data layer: RPC verso il backend Google Apps Script, coda offline
   (IndexedDB + fallback localStorage) e cache locale dello stato.
   Estratto da index.html nello split passo 4 (v3.38.0), comportamento invariato.
   Le funzioni sono globali come prima e leggono lo stato globale dell'app
   (apiUrl, token, pendingCount) al momento della chiamata.
   Restano in index.html applyState e flushQueue/flushQueueNow: orchestrano
   UI, bozze e conferme modali, quindi non sono data layer puro. */

function describeMiniAppError_(message) {
  var msg = String(message || "");
  if (!isTelegramMiniAppHint()) return msg;
  if (/Non autorizzato|riconoscerti|initData|firma non valida|auth_date/i.test(msg)) {
    return "Telegram non è riuscito a riconoscerti. Chiudi la Mini App e aprila di nuovo dal bot Coach Palestra.";
  }
  if (/Failed to fetch|NetworkError|Load failed|network request failed|Failed to load/i.test(msg)) {
    return "Non riesco a raggiungere il foglio da Telegram. Chiudi la Mini App e riaprila; se vedi l’avviso di nuova versione, tocca Aggiorna.";
  }
  return msg;
}

function parseRpcResponse_(res, text) {
  var parsed;
  try { parsed = JSON.parse(text); } catch (err) {
    throw new Error(describeMiniAppError_(res && res.ok ? "Risposta non valida dal foglio." : "Il server ha risposto " + ((res && res.status) || "") + "."));
  }
  if (parsed && parsed.error) parsed.error = describeMiniAppError_(parsed.error);
  if (res && !res.ok && (!parsed || parsed.ok !== false)) {
    throw new Error((parsed && parsed.error) || describeMiniAppError_("Il server ha risposto " + res.status + "."));
  }
  return parsed;
}

var GET_SAFE_ACTIONS = {
  getState: true,
  getHistory: true,
  getRecords: true,
  getWeights: true,
  getMealPlan: true,
  getCalendarStatus: true,
  getTelegramStatus: true
};
function rpcGetFallback_(name, body) {
  if (!body || !body.initData || body.token) return null;
  if (!GET_SAFE_ACTIONS[name]) return null;
  var parts = ["action=" + encodeURIComponent(name), "initData=" + encodeURIComponent(body.initData)];
  if (body.payload !== undefined) parts.push("payload=" + encodeURIComponent(JSON.stringify(body.payload)));
  var url = apiUrl() + "?" + parts.join("&");
  if (url.length > 1800) return null;
  return url;
}

function rpc(name, arg) {
  var token = getToken();
  var initData = getTelegramInitData();
  if (!token && !initData) {
    return Promise.reject(new Error(isTelegramMiniAppHint()
      ? "Apri Palestra dal pulsante nel bot Coach Palestra su Telegram."
      : "Manca la configurazione: apri Palestra e usa «Incolla dagli appunti»."));
  }
  var body = { action: name };
  if (token) body.token = token;
  if (initData) body.initData = initData;
  if (arg !== undefined) body.payload = arg;
  var post = fetch(apiUrl(), {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify(body),
    redirect: "follow",
    mode: "cors",
    credentials: "omit"
  }).then(function (res) {
    return res.text().then(function (text) { return parseRpcResponse_(res, text); });
  });
  return post.catch(function (err) {
    var getUrl = rpcGetFallback_(name, body);
    if (!getUrl) throw new Error(describeMiniAppError_((err && err.message) || err));
    return fetch(getUrl, {
      method: "GET",
      redirect: "follow",
      mode: "cors",
      credentials: "omit"
    }).then(function (res) {
      return res.text().then(function (text) { return parseRpcResponse_(res, text); });
    }).catch(function (err2) {
      throw new Error(describeMiniAppError_((err2 && err2.message) || (err && err.message) || err2));
    });
  });
}

var queueMem = [];
var queueHydrated = false;
var queuePersist = Promise.resolve();
var flushTimer = 0;
var QUEUE_DB = "palestra-sync";
var QUEUE_STORE = "queue";

function queueItemKey(item) {
  return String(item && item.action ? item.action : "") + "::" + String(item && item.requestId ? item.requestId : "");
}

function openQueueDb() {
  return new Promise(function (resolve, reject) {
    if (!window.indexedDB) {
      reject(new Error("no-idb"));
      return;
    }
    var req = indexedDB.open(QUEUE_DB, 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: "qid" });
      }
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error || new Error("Archivio coda non disponibile.")); };
  });
}

function readQueueIdb() {
  return openQueueDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(QUEUE_STORE, "readonly");
      var store = tx.objectStore(QUEUE_STORE);
      function finish(rows) {
        resolve((rows || []).map(function (row) {
          var copy = {};
          var key;
          for (key in row) {
            if (key !== "qid") copy[key] = row[key];
          }
          return copy;
        }));
      }
      if (store.getAll) {
        var req = store.getAll();
        req.onsuccess = function () { finish(req.result || []); };
        req.onerror = function () { reject(req.error); };
      } else {
        var rows = [];
        var cursor = store.openCursor();
        cursor.onsuccess = function () {
          var cur = cursor.result;
          if (cur) { rows.push(cur.value); cur.continue(); }
          else finish(rows);
        };
        cursor.onerror = function () { reject(cursor.error); };
      }
      tx.oncomplete = function () { db.close(); };
    });
  });
}

function writeQueueIdb(items) {
  return openQueueDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(QUEUE_STORE, "readwrite");
      var store = tx.objectStore(QUEUE_STORE);
      var clear = store.clear();
      clear.onerror = function () { reject(clear.error); };
      clear.onsuccess = function () {
        var i;
        for (i = 0; i < items.length; i++) {
          var item = items[i] || {};
          var row = {
            qid: queueItemKey(item) || ("tmp-" + item.queuedAt + "-" + i),
            action: item.action,
            requestId: item.requestId,
            payload: item.payload,
            queuedAt: item.queuedAt || Date.now()
          };
          store.put(row);
        }
      };
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = function () { reject(tx.error); };
    });
  });
}

function readLegacyQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]"); } catch (err) { return []; }
}

function mergeQueueItems(a, b) {
  var map = {};
  function add(item) {
    if (!item || !item.action) return;
    var key = queueItemKey(item);
    if (!map[key] || (item.queuedAt || 0) >= (map[key].queuedAt || 0)) map[key] = item;
  }
  (a || []).forEach(add);
  (b || []).forEach(add);
  var out = [];
  var key;
  for (key in map) out.push(map[key]);
  out.sort(function (x, y) { return (x.queuedAt || 0) - (y.queuedAt || 0); });
  return out;
}

function updateQueueUi(items) {
  pendingCount = (items || []).length;
  var banner = document.getElementById("pendingBanner");
  if (banner) {
    banner.hidden = !pendingCount;
    var label = document.getElementById("pendingLabel");
    if (label) {
      label.textContent = pendingCount === 1
        ? "1 in attesa di sincronizzazione"
        : pendingCount + " in attesa di sincronizzazione";
    }
  }
  updateConnectionUi();
}

function updateConnectionUi() {
  var badge = document.getElementById("offlineBadge");
  if (badge) badge.hidden = !!navigator.onLine;
}

function loadQueue() {
  if (queueHydrated) return queueMem.slice();
  return mergeQueueItems(readLegacyQueue(), []);
}

function persistQueue(items) {
  queueMem = (items || []).slice();
  queueHydrated = true;
  updateQueueUi(queueMem);
  var snapshot = queueMem.slice();
  queuePersist = queuePersist.then(function () {
    return writeQueueIdb(snapshot).then(function () {
      try { localStorage.removeItem(QUEUE_KEY); } catch (err) {}
    });
  }).catch(function () {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(snapshot)); } catch (err) {}
  });
  return queuePersist;
}

function storeQueue(items) {
  persistQueue(items);
}

async function initQueue() {
  var fromLs = readLegacyQueue();
  var fromIdb = [];
  try { fromIdb = await readQueueIdb(); } catch (err) { fromIdb = []; }
  queueMem = mergeQueueItems(fromIdb, fromLs);
  queueHydrated = true;
  updateQueueUi(queueMem);
  try {
    await writeQueueIdb(queueMem);
    if (fromLs.length) {
      try { localStorage.removeItem(QUEUE_KEY); } catch (err) {}
    }
  } catch (err) {
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queueMem)); } catch (err2) {}
  }
}

function enqueue(item) {
  var items = loadQueue();
  var i;
  var found = false;
  for (i = 0; i < items.length; i++) {
    if (items[i].requestId && items[i].requestId === item.requestId && items[i].action === item.action) {
      items[i] = item;
      found = true;
      break;
    }
  }
  if (!found) items.push(item);
  storeQueue(items);
  requestBackgroundSync();
}

function requestBackgroundSync() {
  if (!pendingCount) return;
  if (!("serviceWorker" in navigator) || !("SyncManager" in window)) return;
  navigator.serviceWorker.ready.then(function (reg) {
    if (reg && reg.sync) return reg.sync.register("palestra-flush");
  }).catch(function () {});
}

function ensureFlushTimer() {
  if (flushTimer) return;
  flushTimer = setInterval(function () {
    if (pendingCount && navigator.onLine) flushQueue();
  }, 30000);
}

function cacheState(state) {
  if (!state) return;
  try { localStorage.setItem(STATE_KEY, JSON.stringify({ savedAt: Date.now(), state: state })); } catch (err) {}
}

function readCachedState() {
  try {
    var pack = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    return pack && pack.state ? pack.state : null;
  } catch (err) { return null; }
}
