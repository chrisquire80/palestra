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

function fetchRpcText(url, options) {
  var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  if (controller) options.signal = controller.signal;
  var timer = controller ? setTimeout(function () { controller.abort(); }, 25000) : 0;
  return fetch(url, options).then(function (res) {
    return res.text().then(function (text) { return parseRpcResponse_(res, text); });
  }).catch(function (err) {
    if (err && err.name === "AbortError") throw new Error("Tempo di risposta scaduto. Riprova quando la connessione è stabile.");
    throw err;
  }).finally(function () { if (timer) clearTimeout(timer); });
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
  var post = fetchRpcText(apiUrl(), {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify(body),
    redirect: "follow",
    mode: "cors",
    credentials: "omit"
  });
  return post.catch(function (err) {
    var getUrl = rpcGetFallback_(name, body);
    if (!getUrl) throw new Error(describeMiniAppError_((err && err.message) || err));
    return fetchRpcText(getUrl, {
      method: "GET",
      redirect: "follow",
      mode: "cors",
      credentials: "omit"
    }).catch(function (err2) {
      throw new Error(describeMiniAppError_((err2 && err2.message) || (err && err.message) || err2));
    });
  });
}

var queueMem = [];
var queueHydrated = false;
var queuePersist = Promise.resolve();
var queueInitPromise = null;
var queueLocalWrites = Object.create(null);
var QUEUE_FLUSH_LOCK = "palestra-queue-flush-v1";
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

function writeQueueChanges(puts, removes) {
  return openQueueDb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(QUEUE_STORE, "readwrite");
      var store = tx.objectStore(QUEUE_STORE);
      (puts || []).forEach(function (item) {
        var row = Object.assign({}, item, { qid: queueItemKey(item) });
        store.put(row);
      });
      (removes || []).forEach(function (item) {
        var key = queueItemKey(item);
        var req = store.get(key);
        req.onsuccess = function () {
          var current = req.result;
          if (current && sameQueueRevision(current, item)) store.delete(key);
        };
      });
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onabort = tx.onerror = function () { db.close(); reject(tx.error || new Error("Coda non salvata")); };
    });
  });
}

function sameQueueRevision(a, b) {
  return queueItemKey(a) === queueItemKey(b) &&
    (a.revision || "") === (b.revision || "") &&
    Number(a.queuedAt || 0) === Number(b.queuedAt || 0);
}

function readLegacyQueue() {
  try { var q = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]"); return Array.isArray(q) ? q : []; } catch (err) { return []; }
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

function queueFailureKind(raw,fallback) {
  var text = String(raw || "");
  if (/non autorizzat|unauthor|401|403|riconoscerti|firma non valida|configurazione|token/i.test(text)) return "auth";
  if (/offline|timeout|tempo di risposta|failed to fetch|network|connessione|abort|503|429/i.test(text)) return "network";
  if (/unknown action|azione non (supportata|riconosciuta)|not implemented|unsupported/i.test(text)) return "unsupported";
  return fallback || "unknown";
}
function queueFailureLabel(kind) {
  return ({network:"Connessione o risposta interrotta",auth:"Accesso non riconosciuto: aggiorna la configurazione",unsupported:"Funzione non disponibile sul server",rejected:"Richiesta rifiutata dal server",conflict:"Il server non conferma ancora i dati",storage:"Impossibile salvare la conferma sul dispositivo",invalid:"Dati della richiesta da verificare",unknown:"Risposta del server non verificabile"})[kind] || "Risposta del server non verificabile";
}
function queueItemLabel(action) {
  return ({saveMealCheck:"Pasto",saveSession:"Allenamento",saveWeight:"Peso",saveIntakeAdjust:"Bilancio alimentare",saveExerciseNote:"Nota esercizio",saveExerciseMedia:"Media esercizio"})[action] || "Salvataggio";
}
function updateQueueUi(items) {
  pendingCount = (items || []).length;
  var banner = document.getElementById("pendingBanner");
  if (banner) {
    var msg = typeof queueSyncMessage === "string" ? queueSyncMessage : "";
    var manual = typeof manualSyncBusy !== "undefined" && manualSyncBusy;
    var active = typeof flushing !== "undefined" && flushing;
    banner.hidden = !pendingCount && !msg;
    var label = document.getElementById("pendingLabel");
    var pendingStatus = document.getElementById("pendingStatus");
    var button = document.getElementById("pendingSend");
    if (label) {
      var needs = (items || []).filter(function (x) { return x.needsUserConfirm; }).length;
      var failed = (items || []).filter(function (x) { return x.lastError && !x.needsUserConfirm; }).length;
      label.textContent = pendingCount === 1
        ? "1 in attesa di sincronizzazione"
        : pendingCount ? pendingCount + " in attesa di sincronizzazione" : "Nessun invio in attesa";
      if (needs) label.textContent += " · " + needs + " da confermare";
      if (failed) label.textContent += " · " + failed + " da riprovare";
    }
    if (pendingStatus) {
      var reasons = [];
      (items || []).forEach(function (item) {
        var reason = item.needsUserConfirm ? "Conferma richiesta" : item.lastError ? queueFailureLabel(item.lastErrorKind || queueFailureKind(item.lastError,"unknown")) : "";
        var line = reason ? queueItemLabel(item.action) + ": " + reason : "";
        if (line && reasons.indexOf(line) < 0) reasons.push(line);
      });
      pendingStatus.textContent = [msg || (active ? "Sincronizzazione in corso…" : ""),reasons.slice(0,3).join(" · ")].filter(Boolean).join(" · ");
    }
    if (button) { button.hidden = !pendingCount; button.disabled = manual; button.textContent = manual ? "Invio…" : "Invia"; }
  }
  updateConnectionUi();
}

function updateConnectionUi() {
  var badge = document.getElementById("offlineBadge");
  if (badge) badge.hidden = !!navigator.onLine;
}

function loadQueue() {
  return queueHydrated ? queueMem.slice() : mergeQueueItems(readLegacyQueue(), queueMem);
}

// Retain entries enqueued during a flush, including newer revisions of an existing request.
function settleQueueItems(current, processed, remaining) {
  return (current || []).filter(function (item) {
    return !(processed || []).some(function (old) { return sameQueueRevision(item, old); });
  }).concat((remaining || []).filter(function (item) {
    return !(current || []).some(function (now) {
      return queueItemKey(now) === queueItemKey(item) && !sameQueueRevision(now, item);
    });
  })).sort(function (a,b) { return (a.queuedAt || 0) - (b.queuedAt || 0); });
}

// LocalStorage serves as a synchronous emergency journal; no render may overwrite the queue.
function journalQueue(items) {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(items)); return true; }
  catch (err) { return false; }
}

function persistQueueChanges(puts, removes) {
  var journalSnapshot = JSON.stringify(queueMem);
  var journalOk = journalQueue(queueMem);
  queuePersist = queuePersist.catch(function () {}).then(function () {
    return writeQueueChanges(puts, removes).then(function () {
      // A successful delta write may not include an older journal-only item.
      // Verify every exact revision before dropping the emergency journal.
      return readQueueIdb().then(function (disk) {
        try {
          if (localStorage.getItem(QUEUE_KEY) !== journalSnapshot) return true;
          var snapshot = JSON.parse(journalSnapshot);
          if (snapshot.every(function (entry) {
            return disk.some(function (stored) { return sameQueueRevision(entry, stored); });
          })) localStorage.removeItem(QUEUE_KEY);
        } catch (err) {}
        return true;
      }, function () { return true; }); // The write succeeded; leave the journal if readback is unavailable.
    });
  }).catch(function () {
    if (journalOk || journalQueue(queueMem)) return true;
    showErrorToast("Coda non salvata sul dispositivo. Non chiudere l’app e riprova.");
    return false;
  });
  return queuePersist;
}

// Explicit replace is retained for test tooling only; production uses per-entry writes.
function persistQueue(items) {
  return initQueue().then(function () {
    var previous = queueMem.slice();
    queueMem = (items || []).slice();
    updateQueueUi(queueMem);
    return persistQueueChanges(queueMem, previous.filter(function (old) {
      return !queueMem.some(function (item) { return queueItemKey(item) === queueItemKey(old); });
    }));
  });
}

function initQueue() {
  if (queueInitPromise) return queueInitPromise;
  if (queueHydrated) return Promise.resolve();
  queueInitPromise = (async function () {
    var disk = [];
    try { disk = await readQueueIdb(); } catch (err) {}
    var journal = readLegacyQueue();
    queueMem = mergeQueueItems(mergeQueueItems(disk, journal), queueMem);
    queueHydrated = true;
    updateQueueUi(queueMem);
    // Do not write the disk snapshot back: another tab may acknowledge it
    // while this tab is hydrating. Only recover actual journal/local writes.
    var recovery = mergeQueueItems(journal, Object.keys(queueLocalWrites).map(function (k) { return queueLocalWrites[k]; }));
    if (recovery.length) await persistQueueChanges(recovery, []);
  })().finally(function () { queueInitPromise = null; });
  return queueInitPromise;
}

function enqueue(item) {
  item = Object.assign({}, item, { revision: newRequestId() });
  queueLocalWrites[queueItemKey(item)] = item;
  queueMem = mergeQueueItems(loadQueue(), [item]);
  updateQueueUi(queueMem);
  var journalOk = journalQueue(queueMem);
  var ready = initQueue();
  return ready.then(function () { return persistQueueChanges([item], []); })
    .then(function (durable) {
      // Keep the RAM/local-write entry pending if BOTH stores failed.
      if (durable || journalOk) {
        if (sameQueueRevision(queueLocalWrites[queueItemKey(item)] || {}, item)) delete queueLocalWrites[queueItemKey(item)];
        requestBackgroundSync();
        return item;
      }
      return null;
    }).catch(function () {
      if (journalOk) return item;
      showErrorToast("Coda non salvata sul dispositivo. Non chiudere l’app e riprova.");
      return null;
    });
}

// A Web Lock coordinates same-origin tabs/WebViews that share the same
// browser storage. The server request IDs remain the safety net for other
// devices or browsers without Web Locks.
function withQueueFlushLock(callback) {
  if (!navigator.locks || typeof navigator.locks.request !== "function") return callback(false);
  var started = false;
  return Promise.resolve().then(function () {
    return navigator.locks.request(QUEUE_FLUSH_LOCK, { mode: "exclusive" }, function () {
      started = true;
      return callback(true);
    });
  }).catch(function (err) {
    // Unsupported/denied lock: preserve the old single-window behavior.
    // Never replay a callback that already started and then failed.
    if (!started) return callback(false);
    throw err;
  });
}

async function refreshSharedQueue() {
  // Do not merge the entire stale RAM snapshot: rows acknowledged by another
  // tab must disappear. Preserve operations still being written locally.
  try {
    var disk = await readQueueIdb();
    var pending = Object.keys(queueLocalWrites).map(function (key) { return queueLocalWrites[key]; });
    queueMem = mergeQueueItems(mergeQueueItems(disk, readLegacyQueue()), pending);
    updateQueueUi(queueMem);
  } catch (err) {
    // When IndexedDB is unavailable, retain the in-memory/fallback queue.
  }
}

function settleQueue(processed, remaining) {
  queueMem = settleQueueItems(queueMem, processed, remaining);
  updateQueueUi(queueMem);
  var removed = processed.filter(function (old) {
    return !remaining.some(function (item) { return sameQueueRevision(item, old); });
  });
  var keep = remaining.filter(function (item) {
    return queueMem.some(function (now) { return sameQueueRevision(now, item); });
  });
  return persistQueueChanges(keep, removed);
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
  if (!state) return false;
  try { localStorage.setItem(STATE_KEY, JSON.stringify({ savedAt: Date.now(), state: state })); return true; } catch (err) { return false; }
}

function readCachedState() {
  try {
    var pack = JSON.parse(localStorage.getItem(STATE_KEY) || "null");
    return pack && pack.state ? pack.state : null;
  } catch (err) { return null; }
}

// Recover queued draft markers by stable clientId, never by date/name/reps similarity.
// A crash between journaling a save and persisting draft flags must not send those sets again.
function restoreQueuedDraftMarks(items, date, allDrafts) {
  var changed = false;
  (items || []).forEach(function (item) {
    var p = item && item.payload;
    if (!p || item.action !== "saveSession" || p.date !== date) return;
    var list = allDrafts && allDrafts[p.workout];
    if (!Array.isArray(list)) return;
    var ids = Object.create(null);
    (p.exercises || []).forEach(function (ex) {
      (ex.sets || []).forEach(function (st) { if (st.clientId) ids[String(st.clientId)] = true; });
    });
    list.forEach(function (ex) {
      (ex.sets || []).forEach(function (st) {
        if (!st.saved && st.clientId && ids[String(st.clientId)] && (!st.queued || st.queuedRequestId !== item.requestId)) {
          st.queued = true; st.done = true; st.queuedRequestId = item.requestId; changed = true;
        }
      });
    });
  });
  return changed;
}

// Distinguish an explicit business rejection from an ambiguous delivery.
// Older Worker releases return "Errore interno:" when response hydration fails
// after the mutation has committed, so an absent retryable marker is not conclusive.
function sessionResponseAmbiguous(res) {
  return !res || (res.ok !== true && (res.ok !== false || res.retryable === true ||
    /^Errore interno\s*:/i.test(String(res.error || ""))));
}
