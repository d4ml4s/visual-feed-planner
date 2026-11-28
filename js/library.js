/* Kütüphane: a live view of the Drive library folder.
   Pick files in order, then drag them onto an empty tile (computer) or press "Yerleştir" (phone). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var btn = $('dconnect'), status = $('dstatus');
  var panel = $('lib'), grid = $('lgrid'), chips = $('lfolders'), sizes = $('lsize');
  var place = $('lplace'), count = $('lcount'), target = $('ltarget');
  if (!btn || !window.Drive || !panel) return;
  var tr = I18N.t;                       // Feature 6

  // append (8.2): the target is a full tile and "Yerleştir" adds to its end. query (8.1): search text.
  var state = { folders: null, folder: null, size: 'all', items: [], picked: [], target: null, append: false, query: '', folderItems: [] };

  Drive.loadGis().catch(function (e) { say(e.message, true); });
  // Signed in (also restored after a refresh): the header button becomes "Kütüphane".
  document.addEventListener('drive:signedin', function () { I18N.text(btn, 'Kütüphane'); say(''); });

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function say(text, bad) {
    status.textContent = text;
    status.classList.toggle('bad', !!bad);
  }

  // ---- open / close ----
  // Called from a click, so a sign-in popup is allowed here.
  // open(id) = fill an empty tile; open(id, true) = add more to a full tile (8.2).
  function open(targetId, append) {
    if (targetId && window.Planner) {
      if (append && Planner.canAdd(targetId)) { state.target = targetId; state.append = true; }
      else if (Planner.isEmpty(targetId)) { state.target = targetId; state.append = false; }
    }
    markTarget();
    if (Drive.isSignedIn()) return show();
    btn.disabled = true;
    Drive.signIn().then(show, function (e) { say(e.message, true); }).then(function () { btn.disabled = false; });
  }

  function show() {
    panel.hidden = false;
    document.body.classList.add('lib-open');
    I18N.text(btn, 'Kütüphane');
    updateFoot();
    if (!state.folders) loadFolders();
  }

  function close() {
    panel.hidden = true;
    document.body.classList.remove('lib-open');
    state.target = null;
    state.append = false;
    markTarget();
  }

  function markTarget() {
    document.querySelectorAll('.tile.target').forEach(function (n) { n.classList.remove('target'); });
    if (state.target) {
      var n = document.querySelector('.tile[data-id="' + state.target + '"]');
      if (n) n.classList.add('target');
      target.textContent = state.append ? tr('Eklenecek kutu: {d}', { d: Planner.tileLabel(state.target) })
        : tr('Hedef: {d}', { d: Planner.tileLabel(state.target) });
    } else {
      target.textContent = matchMedia('(hover: none)').matches ? tr('Boş bir kutuya dokun') : tr('Boş bir kutuya sürükle');
    }
    updateFoot();
  }

  // ---- folders + files ----
  function loadFolders() {
    grid.textContent = '';
    grid.appendChild(el('p', 'lnote', tr('Klasörler yükleniyor…')));
    Drive.folders().then(function (list) {
      state.folders = list;
      chips.textContent = '';
      list.forEach(function (f) {
        var c = el('button', 'lchip', f.name);
        c.type = 'button';
        c.dataset.id = f.id;
        chips.appendChild(c);
      });
      if (list.length) pickFolder(list[0].id);
      else { grid.textContent = ''; grid.appendChild(el('p', 'lnote', tr('Kütüphanede klasör yok.'))); }
    }, fail);
  }

  function pickFolder(id) {
    state.folder = id;
    shown = {};
    Array.prototype.forEach.call(chips.children, function (c) { c.classList.toggle('on', c.dataset.id === id); });
    grid.textContent = '';
    grid.appendChild(el('p', 'lnote', tr('Dosyalar yükleniyor…')));
    Drive.media(id).then(function (items) {
      if (state.folder !== id) return;
      state.folderItems = items;
      if (state.query) return;              // a search is showing; the folder waits until it's cleared
      state.items = items;
      drawGrid();
    }, fail);
  }

  function fail(e) {
    grid.textContent = '';
    grid.appendChild(el('p', 'lnote bad', e.message));
  }

  function inSize(it) {
    if (state.size === 'all') return true;
    return it.path.split('/').indexOf(state.size) >= 0;
  }

  // Files are grouped by subfolder ("4-5", "9-16", "Brass/4-5"…), each group in its own box shape,
  // and only PAGE files per group are shown at first, so the panel doesn't load hundreds of previews at once.
  var PAGE = 24;
  var shown = {};   // group → how many are shown

  function drawGrid(emptyText) {
    grid.textContent = '';
    var list = state.items.filter(inSize);
    if (!list.length) { grid.appendChild(el('p', 'lnote', emptyText || tr('Bu seçimde dosya yok.'))); return; }
    var groups = {}, order = [];
    list.forEach(function (it) {
      var g = it.path || '';
      if (!groups[g]) { groups[g] = []; order.push(g); }
      groups[g].push(it);
    });
    // Subfolders first (small ready-made sizes), the folder's own files (often large originals) last.
    order.sort(function (a, b) { return (a === '') - (b === '') || a.localeCompare(b, 'tr'); });
    order.forEach(function (g) {
      var items = groups[g];
      var head = el('div', 'lsec');
      head.appendChild(el('span', null, g ? g.replace(/\//g, ' / ') : tr('Klasörün kendisi')));
      head.appendChild(el('span', null, String(items.length)));
      grid.appendChild(head);
      var n = Math.min(items.length, shown[g] || PAGE);
      items.slice(0, n).forEach(function (it) { grid.appendChild(thumb(it)); });
      if (n < items.length) {
        var more = el('button', 'lmore', tr('Daha fazla göster ({n})', { n: items.length - n }));
        more.type = 'button';
        more.addEventListener('click', function () { shown[g] = n + PAGE * 2; drawGrid(); });
        grid.appendChild(more);
      }
    });
    paintPicked();
  }

  function thumb(it) {
    var b = el('button', 'lthumb');
    b.type = 'button';
    b.dataset.id = it.id;
    b.draggable = true;
    b.title = (it.path ? it.path + '/' : '') + it.name;
    if (/(^|\/)9-16(\/|$)/.test(it.path) || /9[x:-]16/i.test(it.name)) b.classList.add('tall');
    var im = el('img');
    im.alt = it.name; im.loading = 'lazy'; im.decoding = 'async'; im.draggable = false;
    b.appendChild(im);
    Drive.paint(im, it.id, it.mime, 400, function () { if (im.parentNode) im.replaceWith(el('span', 'lname', it.name)); });
    if (/^video\//.test(it.mime)) b.appendChild(el('span', 'lvid'));
    b.appendChild(el('span', 'lnum'));
    return b;
  }

  // ---- picking (order matters: it becomes the carousel order) ----
  function toggle(id) {
    var i = indexPicked(id);
    if (i >= 0) state.picked.splice(i, 1);
    else {
      var it = state.items.filter(function (x) { return x.id === id; })[0];
      if (it) state.picked.push(it);
    }
    paintPicked();
  }

  function indexPicked(id) {
    for (var i = 0; i < state.picked.length; i++) if (state.picked[i].id === id) return i;
    return -1;
  }

  function paintPicked() {
    Array.prototype.forEach.call(grid.querySelectorAll('.lthumb'), function (b) {
      var i = indexPicked(b.dataset.id);
      b.classList.toggle('on', i >= 0);
      b.querySelector('.lnum').textContent = i >= 0 ? i + 1 : '';
      b.setAttribute('aria-pressed', i >= 0 ? 'true' : 'false');
    });
    updateFoot();
  }

  function updateFoot() {
    var n = state.picked.length;
    if (n) {
      I18N.text(count, '{n} seçili', { n: n });
      if (n > 1) count.textContent += ' · carousel';
    } else I18N.text(count, 'Dosya seç');
    $('lclear').hidden = !n;
    place.disabled = !(n && state.target);
    I18N.text(place, state.append ? 'Ekle' : 'Yerleştir');
  }

  function clearSelection() { state.picked = []; paintPicked(); }

  // ---- events ----
  btn.addEventListener('click', function () { panel.hidden ? open(null) : close(); });
  $('lclose').addEventListener('click', close);
  $('lclear').addEventListener('click', clearSelection);

  chips.addEventListener('click', function (e) {
    var c = e.target.closest('.lchip');
    if (!c) return;
    if (state.query) { search.value = ''; state.query = ''; searchX.hidden = true; panel.classList.remove('searching'); }   // a folder chip ends the search
    pickFolder(c.dataset.id);
  });
  sizes.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    state.size = b.dataset.size;
    Array.prototype.forEach.call(sizes.children, function (x) { x.classList.toggle('on', x === b); });
    drawGrid(state.query ? tr('"{q}" için sonuç yok.', { q: state.query }) : null);
  });
  grid.addEventListener('click', function (e) {
    var b = e.target.closest('.lthumb');
    if (b) toggle(b.dataset.id);
  });

  // Drag: a picked file carries the whole selection; an unpicked one goes alone.
  grid.addEventListener('dragstart', function (e) {
    var b = e.target.closest('.lthumb');
    if (!b) return;
    var items = indexPicked(b.dataset.id) >= 0 ? state.picked
      : state.items.filter(function (x) { return x.id === b.dataset.id; });
    e.dataTransfer.setData(Planner.DT, JSON.stringify(items));
    e.dataTransfer.effectAllowed = 'copy';
  });

  place.addEventListener('click', function () {
    if (!state.target || !state.picked.length) return;
    if ((state.append ? Planner.append : Planner.fill)(state.target, state.picked)) {
      placed();
      if (matchMedia('(max-width: 760px)').matches) close();
    }
  });

  // After files went into a tile (button or drop): clear the picks and the target.
  function placed() {
    clearSelection();
    state.target = null;
    state.append = false;
    markTarget();
  }

  // ---- 8.1 search: file names in ALL folders; not case- or Turkish-letter-sensitive; every word must match ----
  var search = $('lsearch'), searchX = $('lsearch-x'), searchTimer = null, allItems = null;
  function fold(s) {
    return String(s || '').toLocaleLowerCase('tr')
      .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/i̇/g, 'i')
      .replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u')
      .normalize('NFD').replace(/[̀-ͯ]/g, '');
  }
  function matches(it, words) {
    var hay = fold((it.path ? it.path + '/' : '') + it.name);
    return words.every(function (w) { return hay.indexOf(w) >= 0; });
  }
  // Every file of every folder, with the folder name in front of its path ("Reels", "Bileklik/9-16").
  function loadAll() {
    if (allItems) return Promise.resolve(allItems);
    return Promise.all(state.folders.map(function (f) {
      return Drive.media(f.id).then(function (items) {
        return items.map(function (it) { return { id: it.id, name: it.name, mime: it.mime, path: f.name + (it.path ? '/' + it.path : '') }; });
      });
    })).then(function (lists) { allItems = [].concat.apply([], lists); return allItems; });
  }
  function runSearch() {
    var words = fold(state.query).split(/\s+/).filter(Boolean);
    searchX.hidden = !state.query;
    panel.classList.toggle('searching', !!words.length);
    if (!words.length) {                       // back to the chosen folder
      state.items = state.folderItems;
      if (state.folder) drawGrid();
      return;
    }
    if (!state.folders) return;
    if (!allItems) { grid.textContent = ''; grid.appendChild(el('p', 'lnote', tr('Tüm klasörlerde aranıyor…'))); }
    var q = state.query;
    loadAll().then(function (all) {
      if (q !== state.query) return;            // the text changed meanwhile
      state.items = all.filter(function (it) { return matches(it, words); });
      shown = {};
      drawGrid(tr('"{q}" için sonuç yok.', { q: state.query }));
    }, fail);
  }
  search.addEventListener('input', function () {
    state.query = search.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 200);
  });
  searchX.addEventListener('click', function () { search.value = ''; state.query = ''; runSearch(); search.focus(); });
  search.addEventListener('keydown', function (e) { if (e.key === 'Escape' && search.value) { e.stopPropagation(); searchX.click(); } });

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden && $('ask').hidden) close(); });

  window.Library = {
    open: open, clearSelection: clearSelection, placed: placed,
    addingTo: function () { return !panel.hidden && state.append ? state.target : null; }      // 8.2
  };
  // Feature 6: another language → redraw the open panel's own texts
  document.addEventListener('i18n:change', function () {
    markTarget();
    updateFoot();
    if (!panel.hidden && state.items && state.items.length) drawGrid(state.query ? tr('"{q}" için sonuç yok.', { q: state.query }) : null);
  });
})();
