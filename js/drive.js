/* Google Drive connection. Browser → Google directly; no server, no API key.
   Two permissions: read the library (drive.readonly) and create/update ONLY the app's own files
   (drive.file: the "Visual Feed Planner" folder and its plan.json, Feature 5). The library stays read-only.
   The access token is kept for this browser tab only (sessionStorage), so a refresh doesn't sign you out.
   It expires after about an hour; then one click on "Drive'a bağlan" renews it.
   The chosen Google account is remembered in this browser only (localStorage), never in the code. */
(function () {
  'use strict';
  var C = window.CONFIG || {};
  var tr = function (s, v) { return window.I18N ? I18N.t(s, v) : s; };      // Feature 6
  var READ = 'https://www.googleapis.com/auth/drive.readonly';
  var OWN = 'https://www.googleapis.com/auth/drive.file';
  var SCOPE = READ + ' ' + OWN;
  var UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  var ACCOUNT = 'vfp.drive.account';
  var canWrite = false;
  var FOLDER = 'application/vnd.google-apps.folder';
  var API = 'https://www.googleapis.com/drive/v3/files';
  var token = null, client = null, gisReady = null;
  var TOK = 'vfp.drive.token';

  // Restore the sign-in after a refresh (same tab only, until it expires).
  try {
    var saved = JSON.parse(sessionStorage.getItem(TOK) || 'null');
    // tokens from before Feature 5 lack the write permission: sign in once more to get it
    if (saved && saved.exp > Date.now() + 60000 && saved.s && saved.s.indexOf(READ) >= 0) { token = saved.t; canWrite = saved.s.indexOf(OWN) >= 0; }
    else sessionStorage.removeItem(TOK);
  } catch (e) {}
  if (token) {
    document.addEventListener('DOMContentLoaded', function () { document.dispatchEvent(new CustomEvent('drive:signedin')); });
  }
  function forget() { token = null; try { sessionStorage.removeItem(TOK); } catch (e) {} }
  var thumbs = {};          // Drive file id → thumbnailLink (short-lived, kept in memory only)
  var folderCache = {};     // folder id → media list

  // Load Google's sign-in script early, so a click can open the popup right away.
  function loadGis() {
    if (gisReady) return gisReady;
    gisReady = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = function () { res(); };
      s.onerror = function () { gisReady = null; rej(new Error(tr('Google yüklenemedi. İnternet bağlantını kontrol et.'))); };
      document.head.appendChild(s);
    });
    return gisReady;
  }

  // Must run inside a click, or the browser blocks the popup.
  function signIn() {
    return new Promise(function (res, rej) {
      if (!(window.google && google.accounts && google.accounts.oauth2)) {
        return rej(new Error(tr('Google henüz yüklenmedi. Birkaç saniye sonra tekrar dene.')));
      }
      if (!client) {
        client = google.accounts.oauth2.initTokenClient({ client_id: C.googleClientId, scope: SCOPE, callback: function () {} });
      }
      client.callback = function (r) {
        if (r && r.access_token) {
          token = r.access_token;
          var granted = r.scope || SCOPE;    // a user may untick a permission in Google's window
          canWrite = granted.indexOf(OWN) >= 0;
          try { sessionStorage.setItem(TOK, JSON.stringify({ t: token, s: granted, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 })); } catch (e) {}
          rememberAccount();
          document.dispatchEvent(new CustomEvent('drive:signedin'));
          res();
        } else rej(new Error(tr('Giriş yapılamadı.')));
      };
      client.error_callback = function (e) {
        rej(new Error(e && e.type === 'popup_closed' ? tr('Giriş penceresi kapandı.') : tr('Giriş yapılamadı.')));
      };
      // First time in this browser: Google's account chooser. Afterwards: the remembered account.
      var known = null;
      try { known = localStorage.getItem(ACCOUNT); } catch (e) {}
      client.requestAccessToken(known ? { hint: known } : { prompt: 'select_account' });
    });
  }

  // The signed-in account (shown in the Yedek panel; used as the hint next time).
  var who = null;
  function rememberAccount() {
    return api('', {}, 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)').then(function (d) {
      who = d.user || null;
      try { if (who && who.emailAddress) localStorage.setItem(ACCOUNT, who.emailAddress); } catch (e) {}
      return who;
    }, function () { return null; });
  }
  function account() { return who ? Promise.resolve(who) : (token ? rememberAccount() : Promise.resolve(null)); }

  function fail(r) {
    var e;
    if (r.status === 401) { forget(); e = new Error(tr('Oturum süresi doldu. Tekrar bağlan.')); }
    else if (r.status === 403 || r.status === 404) e = new Error(tr('Bu dosyaya erişim yok. Kütüphanenin sahibi olan hesapla mı giriş yaptın?'));
    else e = new Error(tr('Drive hatası ({n}).', { n: r.status }));
    e.status = r.status;
    return e;
  }

  function api(path, params, base) {
    var q = new URLSearchParams(Object.assign(base ? {} : { supportsAllDrives: 'true' }, params || {}));
    return fetch((base || API + path) + '?' + q, { headers: { Authorization: 'Bearer ' + token } }).then(function (r) {
      if (!r.ok) throw fail(r);
      return r.json();
    });
  }

  // ---------------- Feature 5: the plan file (only files this app created are visible to it) ----------------
  var PLAN_FOLDER = 'Visual Feed Planner', PLAN_FILE = 'plan.json';
  // md5Checksum changes only when the content changes (version also moves on invisible server-side changes)
  var META = 'id, modifiedTime, version, md5Checksum, headRevisionId, appProperties';

  function send(method, url, body, type) {
    return fetch(url, { method: method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': type || 'application/json' }, body: body })
      .then(function (r) { if (!r.ok) throw fail(r); return r.json(); });
  }
  function multipart(meta, json) {
    var b = 'vfp' + Math.random().toString(36).slice(2);
    return {
      type: 'multipart/related; boundary=' + b,
      body: '--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
            '\r\n--' + b + '\r\nContent-Type: application/json\r\n\r\n' + json + '\r\n--' + b + '--'
    };
  }
  /** The plan file's metadata, or null when this account has none yet. Also returns the folder id. */
  function findPlan() {
    var qf = "name = '" + PLAN_FOLDER + "' and mimeType = '" + FOLDER + "' and 'root' in parents and trashed = false";
    return api('', { q: qf, fields: 'files(id)', spaces: 'drive' }).then(function (d) {
      var folder = d.files && d.files[0];
      if (!folder) return { folderId: null, file: null };
      var q = "name = '" + PLAN_FILE + "' and '" + folder.id + "' in parents and trashed = false";
      return api('', { q: q, fields: 'files(' + META + ')', spaces: 'drive' }).then(function (d2) {
        return { folderId: folder.id, file: (d2.files && d2.files[0]) || null };
      });
    });
  }
  function planMeta(id) { return api('/' + id, { fields: META }); }
  function readPlan(id) {
    return fetch(API + '/' + id + '?alt=media', { headers: { Authorization: 'Bearer ' + token } })
      .then(function (r) { if (!r.ok) throw fail(r); return r.text(); });
  }
  function createPlan(json, props) {
    return findPlan().then(function (found) {
      if (found.file) return found.file;                       // made meanwhile (e.g. another tab)
      var folder = found.folderId ? Promise.resolve({ id: found.folderId })
        : send('POST', API + '?fields=id', JSON.stringify({ name: PLAN_FOLDER, mimeType: FOLDER, parents: ['root'] }));
      return folder.then(function (f) {
        var m = multipart({ name: PLAN_FILE, mimeType: 'application/json', parents: [f.id], appProperties: props || {} }, json);
        return send('POST', UPLOAD + '?uploadType=multipart&fields=' + encodeURIComponent(META), m.body, m.type);
      });
    });
  }
  function updatePlan(id, json, props) {
    var m = multipart({ appProperties: props || {} }, json);
    return send('PATCH', UPLOAD + '/' + id + '?uploadType=multipart&fields=' + encodeURIComponent(META), m.body, m.type);
  }

  // All items directly inside one folder (follows pages).
  function children(folderId) {
    var all = [];
    function page(tok) {
      var p = {
        q: "'" + folderId + "' in parents and trashed = false",
        fields: 'nextPageToken, files(id, name, mimeType, thumbnailLink)',
        pageSize: '1000', orderBy: 'name', includeItemsFromAllDrives: 'true'
      };
      if (tok) p.pageToken = tok;
      return api('', p).then(function (d) {
        all = all.concat(d.files || []);
        return d.nextPageToken ? page(d.nextPageToken) : all;
      });
    }
    return page();
  }

  function isMedia(f) { return /^(image|video)\//.test(f.mimeType); }

  // The product folders at the top of the library.
  function folders() {
    return children(C.libraryFolderId).then(function (items) {
      return items.filter(function (f) { return f.mimeType === FOLDER; }).map(function (f) { return { id: f.id, name: f.name }; });
    });
  }

  // Every image and video in a folder and its subfolders. path = subfolder names, e.g. "Brass/4-5".
  function media(folderId) {
    if (folderCache[folderId]) return Promise.resolve(folderCache[folderId]);
    function walk(id, path) {
      return children(id).then(function (items) {
        var out = [], subs = [];
        items.forEach(function (f) {
          if (f.mimeType === FOLDER) subs.push(walk(f.id, path ? path + '/' + f.name : f.name));
          else if (isMedia(f)) {
            if (f.thumbnailLink) thumbs[f.id] = f.thumbnailLink;
            out.push({ id: f.id, name: f.name, mime: f.mimeType, path: path });
          }
        });
        return Promise.all(subs).then(function (rs) { return out.concat.apply(out, rs); });
      });
    }
    return walk(folderId, '').then(function (list) { folderCache[folderId] = list; return list; });
  }

  // Make sure we have thumbnail links for these file ids (e.g. the ones placed in the plan).
  function ensureThumbs(ids) {
    var todo = ids.filter(function (id) { return id && !thumbs[id]; });
    var i = 0;
    function worker() {
      if (i >= todo.length) return Promise.resolve();
      var id = todo[i++];
      return api('/' + id, { fields: 'id, thumbnailLink' })
        .then(function (f) { if (f.thumbnailLink) thumbs[id] = f.thumbnailLink; }, function () {})
        .then(worker);
    }
    var pool = [];
    for (var k = 0; k < Math.min(6, todo.length); k++) pool.push(worker());
    return Promise.all(pool);
  }

  // Thumbnail URL at a given size (Drive links end in "=s220"), or '' if unknown.
  function thumbUrl(id, size) {
    var t = thumbs[id];
    return t ? t.replace(/=s\d+(-c)?$/, '') + '=s' + (size || 800) : '';
  }

  // Full file as a local object URL (used to play videos in the large viewer).
  function fileUrl(id) {
    return fetch(API + '/' + id + '?alt=media&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + token } })
      .then(function (r) { if (!r.ok) throw fail(r); return r.blob(); })
      .then(function (b) { return URL.createObjectURL(b); });
  }

  // ---------- pictures ----------
  // Every picture is shrunk to a small copy and kept in the browser (IndexedDB), so next time the grid
  // shows it at once, even before sign-in. Two sizes: 600 px (grid + library) and 1600 px (large view).
  // Loading a new picture: Google's small preview (with the sign-in) first; if the browser refuses it,
  // the image file itself. Only pictures that are on screen are loaded, 6 at a time.
  var urls = {};                 // cache key → object URL (this visit)
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res) {
      try {
        var r = indexedDB.open('vfp-pictures', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('p'); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { res(null); };
      } catch (e) { res(null); }
    });
    return dbp;
  }
  function idbGet(k) {
    return db().then(function (d) {
      if (!d) return null;
      return new Promise(function (res) {
        try {
          var q = d.transaction('p').objectStore('p').get(k);
          q.onsuccess = function () { res(q.result || null); };
          q.onerror = function () { res(null); };
        } catch (e) { res(null); }
      });
    });
  }
  function idbPut(k, v) {
    db().then(function (d) { try { if (d) d.transaction('p', 'readwrite').objectStore('p').put(v, k); } catch (e) {} });
  }

  function bucket(size) { return size > 600 ? 1600 : 600; }

  function shrink(blob, size) {
    if (!window.createImageBitmap) return Promise.resolve(blob);
    return createImageBitmap(blob).then(function (bm) {
      var k = Math.min(1, size / Math.max(bm.width, bm.height));
      if (k === 1 && blob.size < 300000) return blob;
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bm.width * k));
      c.height = Math.max(1, Math.round(bm.height * k));
      c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
      return new Promise(function (res) { c.toBlob(function (b) { res(b || blob); }, 'image/jpeg', 0.85); });
    }).catch(function () { return blob; });
  }

  function getBlob(url) {
    return fetch(url, { headers: { Authorization: 'Bearer ' + token } }).then(function (r) {
      if (!r.ok) throw fail(r);
      return r.blob();
    });
  }

  function thumbLink(id) {
    if (thumbs[id]) return Promise.resolve(thumbs[id]);
    return api('/' + id, { fields: 'id, thumbnailLink' }).then(function (f) {
      if (f.thumbnailLink) thumbs[id] = f.thumbnailLink;
      return f.thumbnailLink || '';
    });
  }

  function download(id, mime, size, t) {
    var isImage = /^image\//.test(mime || 'image/');
    if (t != null && !isImage) {                     // Feature 9: a reel cover at second t
      return getBlob(API + '/' + id + '?alt=media&supportsAllDrives=true')
        .then(function (b) { return frameOf(b, t); })
        .then(function (b) { return shrink(b, size); });
    }
    var viaPreview = thumbLink(id).then(function (link) {
      if (!link) throw new Error('no preview');
      return getBlob(link.replace(/=s\d+(-c)?$/, '') + '=s' + size);
    });
    return viaPreview.catch(function () {
      if (isImage) return getBlob(API + '/' + id + '?alt=media&supportsAllDrives=true');
      return videoFrame(id);                       // a video: take its first frame ourselves
    }).then(function (b) { return shrink(b, size); });
  }

  // ---------- video cover without downloading the whole video ----------
  // An MP4/MOV file is a row of boxes: ftyp, mdat (the picture data, almost the whole file), moov (the index).
  // Phone and camera files keep the index at the END, so the first frame needs the start of the file AND
  // the index. We fetch only those two parts (about 2 MB instead of ~25 MB), put them at their real
  // positions in a blank file of the same size, and let the browser decode the first frame.
  function range(id, from, to) {
    return fetch(API + '/' + id + '?alt=media&supportsAllDrives=true', {
      headers: { Authorization: 'Bearer ' + token, Range: 'bytes=' + from + '-' + to }
    }).then(function (r) {
      if (!r.ok) throw fail(r);
      return r.arrayBuffer();
    });
  }
  function boxes(buf, size) {          // top-level boxes: [{type, start, end}], as far as the bytes we have tell
    var v = new DataView(buf), out = [], pos = 0;
    while (pos + 8 <= buf.byteLength && pos < size) {
      var n = v.getUint32(pos), type = String.fromCharCode(v.getUint8(pos + 4), v.getUint8(pos + 5), v.getUint8(pos + 6), v.getUint8(pos + 7));
      if (n === 1) { if (pos + 16 > buf.byteLength) break; n = v.getUint32(pos + 8) * 4294967296 + v.getUint32(pos + 12); }
      else if (n === 0) n = size - pos;
      if (n < 8) break;
      out.push({ type: type, start: pos, end: pos + n });
      pos += n;
    }
    return { list: out, next: pos };
  }
  function frameOf(blob, at) {
    return new Promise(function (res, rej) {
      var v = document.createElement('video'), u = URL.createObjectURL(blob), done = false;
      function end(err, b) { if (done) return; done = true; clearTimeout(timer); URL.revokeObjectURL(u); v.removeAttribute('src'); v.load(); err ? rej(err) : res(b); }
      var timer = setTimeout(function () { end(new Error('video timeout')); }, 15000);
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.onerror = function () { end(new Error('video decode')); };
      v.onloadeddata = function () {
        var d = v.duration || 1;
        v.currentTime = at != null ? Math.max(0, Math.min(at, d - 0.05)) : Math.min(0.1, d / 2);
      };
      v.onseeked = function () {
        try {
          var c = document.createElement('canvas');
          c.width = v.videoWidth; c.height = v.videoHeight;
          c.getContext('2d').drawImage(v, 0, 0);
          c.toBlob(function (b) { b ? end(null, b) : end(new Error('no frame')); }, 'image/jpeg', 0.9);
        } catch (e) { end(e); }
      };
      v.src = u;
    });
  }
  function videoFrame(id, headSize) {
    var HEAD = headSize || 2 * 1048576;
    return api('/' + id, { fields: 'size' }).then(function (meta) {
      var size = Number(meta.size);
      if (!size) throw new Error('no size');
      return range(id, 0, Math.min(size, HEAD) - 1).then(function (head) {
        var b = boxes(head, size);
        var moov = b.list.filter(function (x) { return x.type === 'moov'; })[0];
        if (moov && moov.end <= head.byteLength) return new Blob([head]);         // index at the start
        if (moov) return range(id, head.byteLength, moov.end - 1).then(function (rest) { return new Blob([head, rest]); });
        // Index after the picture data: find where it starts, fetch it, place it at its real position.
        var at = b.next;
        if (at >= size) throw new Error('no index');
        return range(id, at, size - 1).then(function (tail) {
          return new Blob([head, new ArrayBuffer(at - head.byteLength), tail]);
        });
      }).then(frameOf).catch(function (e) {
        if (!headSize && size > HEAD) return videoFrame(id, 6 * 1048576);         // first frame needed more data
        throw e;
      });
    });
  }

  var queue = [], running = 0, pending = {};
  function pump() {
    while (running < 6 && queue.length) {
      var job = queue.shift();
      running++;
      download(job.id, job.mime, job.size, job.t).then(function (b) {
        idbPut(this.key, b);
        urls[this.key] = URL.createObjectURL(b);
        this.ok(urls[this.key]);
      }.bind(job), job.no).then(function () { running--; pump(); });
    }
  }

  // Object URL of a picture: from this visit, from the browser's memory, or loaded from Drive.
  // t (Feature 9): a reel's cover second; that frame is a picture of its own in the browser's memory.
  function keyOf(id, size, t) { return id + (t != null ? '@t' + t : '') + '@' + bucket(size); }
  function picture(id, mime, size, t) {
    var key = keyOf(id, size, t);
    if (urls[key]) return Promise.resolve(urls[key]);
    if (pending[key]) return pending[key];
    pending[key] = idbGet(key).then(function (b) {
      if (b) { urls[key] = URL.createObjectURL(b); return urls[key]; }
      if (!token) throw new Error('signin');
      return new Promise(function (ok, no) { queue.push({ id: id, mime: mime, size: bucket(size), t: t, key: key, ok: ok, no: no }); pump(); });
    });
    pending[key].catch(function () {}).then(function () { delete pending[key]; });
    return pending[key];
  }

  // Fill an <img> when it comes near the screen. onFail(err) runs if there is no way to show it.
  var watch = null, jobs = new WeakMap();
  function start(img) {
    var j = jobs.get(img);
    if (!j) return;
    jobs.delete(img);
    picture(j.id, j.mime, j.size, j.t).then(function (u) { img.src = u; }, j.onFail);
  }
  function paint(img, id, mime, size, onFail, t) {
    var key = keyOf(id, size, t);
    if (urls[key]) { img.src = urls[key]; return; }
    jobs.set(img, { id: id, mime: mime, size: size, t: t, onFail: onFail || function () {} });
    if (!('IntersectionObserver' in window)) { start(img); return; }
    if (!watch) {
      watch = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { watch.unobserve(en.target); start(en.target); } });
      }, { rootMargin: '400px' });
    }
    watch.observe(img);
  }

  // Feature 9: the frame just chosen in the large view goes straight into the browser's picture memory
  // (both sizes), so the grid shows it at once. Nothing is uploaded to Drive.
  function keepCover(id, t, blob) {
    return Promise.all([600, 1600].map(function (size) {
      return shrink(blob, size).then(function (b) {
        var k = keyOf(id, size, t);
        idbPut(k, b);
        if (urls[k]) URL.revokeObjectURL(urls[k]);
        urls[k] = URL.createObjectURL(b);
        return urls[k];
      });
    }));
  }

  window.Drive = {
    keepCover: keepCover,
    loadGis: loadGis,
    signIn: signIn,
    isSignedIn: function () { return !!token; },
    canWrite: function () { return !!token && canWrite; },
    account: account,
    findPlan: findPlan,
    planMeta: planMeta,
    readPlan: readPlan,
    createPlan: createPlan,
    updatePlan: updatePlan,
    folders: folders,
    media: media,
    ensureThumbs: ensureThumbs,
    thumbUrl: thumbUrl,
    fileUrl: fileUrl,
    picture: picture,
    paint: paint
  };
})();
