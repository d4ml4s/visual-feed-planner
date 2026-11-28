/* Visual Feed Planner: renders the plan as the Doc 2 grid; F1 adds tiles and fills them from Drive.
 * Tile model: { id, kind: 'carousel'|'post'|'reel'|'empty', date: 'YYYY-MM-DD'|'', title,
 *               images: [{src, name} | {driveId, name, mime}], video?, style?, label?, note }
 * Older plans may also carry match: 'same'|'similar'; it is no longer shown (Feature 3.1).
 * Local skeleton images use src; images placed from Drive store only the Drive file id.
 * archived: ISO time when the tile went to the archive (hidden from the grid, kept in the plan).
 */
(function () {
  'use strict';

  // Feature 6: texts and month/day names come from js/i18n.js ("tr", because "t" is a tile in this file).
  var tr = I18N.t;
  var AYK, AY, GUNK, GUNL;                       // short/long month names, short/long day names (by Date.getDay())
  function names() { AYK = I18N.names('AYK'); AY = I18N.names('AY'); GUNK = I18N.names('GUNK'); GUNL = I18N.names('GUNL'); }
  names();
  var DAY = 864e5;

  var plan = Store.load();
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // ---------- dates ----------
  function parse(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
    var p = iso.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function monday(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function chip(d) { return d.getDate() + ' ' + AYK[d.getMonth() + 1] + ' · ' + GUNK[d.getDay()]; }
  function shortRange(a, b) {
    if (+a === +b) return a.getDate() + ' ' + AYK[a.getMonth() + 1];
    return a.getMonth() === b.getMonth()
      ? a.getDate() + '–' + b.getDate() + ' ' + AYK[b.getMonth() + 1]
      : a.getDate() + ' ' + AYK[a.getMonth() + 1] + '–' + b.getDate() + ' ' + AYK[b.getMonth() + 1];
  }
  function longRange(a, b) {
    if (+a === +b) return a.getDate() + ' ' + AY[a.getMonth() + 1];
    return a.getMonth() === b.getMonth()
      ? a.getDate() + '–' + b.getDate() + ' ' + AY[a.getMonth() + 1]
      : a.getDate() + ' ' + AY[a.getMonth() + 1] + ' – ' + b.getDate() + ' ' + AY[b.getMonth() + 1];
  }

  // ---------- weeks ----------
  /** Groups tiles into weeks. Undated tiles belong to the week of the tile before them.
   *  from/to = the first and last tile date in the week (shown on tabs, band and pinned bar, Feature 3.2);
   *  first/sun = the calendar week, used for the theme chips. */
  function shown() { return plan.tiles.filter(function (t) { return !t.archived; }); }

  function weeks() {
    var tiles = shown();
    var dated = tiles.map(function (t) { return parse(t.date); }).filter(Boolean);
    if (!dated.length) return { byTile: {}, list: [] };
    var start = new Date(Math.min.apply(null, dated));
    var zero = parse(plan.weekZero) || monday(start);
    var byTile = {}, list = [], seen = {}, cur = null;
    tiles.forEach(function (t) {
      var d = parse(t.date);
      if (d) {
        var mon = monday(d);
        var n = Math.round((mon - zero) / DAY / 7) + 1;
        var id = 'hafta-' + n;
        if (!seen[id]) {
          var first = mon < start ? start : mon, sun = addDays(mon, 6);
          seen[id] = { id: id, n: n, first: first, sun: sun, from: d, to: d, firstTileId: t.id };
          list.push(seen[id]);
        }
        cur = seen[id];
        if (d < cur.from) cur.from = d;
        if (d > cur.to) cur.to = d;
      }
      if (cur) byTile[t.id] = cur;
    });
    return { byTile: byTile, list: list };
  }

  function themeChips(w) {
    var frag = document.createDocumentFragment();
    (plan.themes || []).forEach(function (th) {
      var a = parse(th.from), b = parse(th.to);
      if (!a || !b || a > w.sun || b < w.first) return;
      var from = a < w.first ? w.first : a, to = b > w.sun ? w.sun : b;
      var whole = +from === +w.first && +to === +w.sun;
      var label = th.name + (whole ? '' : ' · ' + (+from === +to ? from.getDate() + ' ' + AYK[from.getMonth() + 1] : shortRange(from, to)));
      var s = el('span', 'th');
      s.style.setProperty('--tc', th.color || '#999');
      s.appendChild(el('i'));
      s.appendChild(document.createTextNode(label));
      frag.appendChild(s);
    });
    return frag;
  }

  // ---------- grid ----------
  function missText(t, im) {
    if (im.driveId && !(window.Drive && Drive.isSignedIn())) return (t.title ? t.title + ' · ' : '') + tr("Görmek için Drive'a bağlan");
    return t.title;
  }
  function isVideo(im) { return /^video\//.test(im.mime || ''); }

  // One picture: Drive files load through Drive.paint (preview, or the image itself if the preview is blocked).
  function pic(im, size, title) {
    if (!im.driveId) return img(im.src, im.name, title);
    if (!window.Drive) return el('span', 'miss', title || tr('Görsel yok'));
    // Remembered pictures show at once; others load from Drive when signed in.
    var i = el('img');
    i.alt = '';
    i.decoding = 'async';
    Drive.paint(i, im.driveId, im.mime, size, function () { if (i.parentNode) i.replaceWith(el('span', 'miss', title || tr('Görsel yok'))); }, im.cover);
    return i;
  }

  // A missing file (no local copy, or Drive not connected yet) becomes a soft grey box with the post's title.
  function img(src, alt, title) {
    if (!src) return el('span', 'miss', title || tr('Görsel yok'));
    var i = el('img');
    i.loading = 'lazy';
    i.alt = alt || '';
    i.onerror = function () { i.replaceWith(el('span', 'miss', title || tr('Görsel yok'))); };
    i.src = src;
    return i;
  }

  function renderTile(t, w) {
    var d = parse(t.date);
    var tile = el('div', 'tile');
    tile.dataset.id = t.id;
    if (w) tile.dataset.wk = w.id;
    var images = t.images || [];

    if (t.kind === 'empty' || !images.length) {
      tile.classList.add('empty');
      if (t.style && t.style !== 'ugc') tile.classList.add(t.style);
      tile.appendChild(el('span', 'plus', t.style === 'novid' ? '!' : '+'));
      tile.appendChild(el('span', 'elbl', t.label || tr('Boş kutu')));
    } else if (t.kind === 'carousel') {
      tile.classList.add('car');
      var strip = el('div', 'strip');
      // A carousel can mix pictures and videos; a video slide shows its first frame with a ▶ mark.
      images.forEach(function (im) {
        if (!isVideo(im)) { strip.appendChild(pic(im, 600, missText(t, im))); return; }
        var s = el('span', 'slide');
        s.appendChild(pic(im, 600, missText(t, im)));
        s.appendChild(el('span', 'vmark'));
        strip.appendChild(s);
      });
      tile.appendChild(strip);
      tile.appendChild(el('span', 'ico'));
      var dots = el('span', 'dots');
      images.forEach(function () { dots.appendChild(el('i')); });
      tile.appendChild(dots);
      var mark = function () {
        var i = Math.round(strip.scrollLeft / (strip.clientWidth || 1));
        Array.prototype.forEach.call(dots.children, function (dot, k) { dot.classList.toggle('on', k === i); });
      };
      strip.addEventListener('scroll', mark, { passive: true });
      mark();
    } else {
      tile.classList.add(t.kind === 'reel' ? 'reel' : 'post');
      tile.appendChild(pic(images[0], 600, missText(t, images[0])));
      if (t.kind === 'reel') tile.appendChild(el('span', 'play'));
    }

    if (d) tile.appendChild(el('span', 'date', chip(d)));
    if (w && w.firstTileId === t.id) {
      tile.classList.add('wstart');
      var band = el('span', 'wband', tr('Hafta {n}', { n: w.n }) + ' · ' + shortRange(w.from, w.to));
      band.id = w.id;
      tile.appendChild(band);
    }
    tile.draggable = !touch;           // 4.3: on the computer every tile can be dragged to a new place
    tile.setAttribute('role', 'button');
    tile.tabIndex = 0;
    tile.appendChild(delBtn(tile.classList.contains('empty')));
    if (!tile.classList.contains('empty')) tile.appendChild(moreBtn());      // 8.2
    tile.appendChild(addBtn('l', tr('Soluna boş kutu ekle')));
    tile.appendChild(addBtn('r', tr('Sağına boş kutu ekle')));
    if (tile.classList.contains('empty')) {
      tile.setAttribute('aria-label', tr('{d}: doldur', { d: tr('Boş kutu') + (d ? ' ' + chip(d) : '') }));
    } else {
      tile.setAttribute('aria-label', kindName(t) + (d ? ' ' + chip(d) : '') + (t.title ? ': ' + t.title : ''));
    }
    return tile;
  }

  function render() {
    var wk = weeks();
    var feed = $('feed');
    feed.textContent = '';
    var tiles = shown();
    tiles.forEach(function (t) { feed.appendChild(renderTile(t, wk.byTile[t.id])); });
    // After the last tile: "+ Yeni kutu" adds at the end of the plan (any date, e.g. a new month).
    var end = el('button', 'tile addend');
    end.type = 'button';
    end.appendChild(el('span', 'plus', '+'));
    end.appendChild(el('span', 'elbl', tr('Yeni kutu')));
    end.setAttribute('aria-label', tr('Sona yeni kutu ekle'));
    feed.appendChild(end);
    $('empty-plan').hidden = tiles.length > 0;

    var tabs = $('tabs');
    tabs.textContent = '';
    wk.list.forEach(function (w) {
      var a = el('a', 'tab');
      a.href = '#' + w.id;
      a.appendChild(el('b', null, (I18N.lang() === 'en' ? 'W' : 'H') + w.n));
      a.appendChild(document.createTextNode(shortRange(w.from, w.to)));
      tabs.appendChild(a);
    });
    tabs.hidden = !wk.list.length;
    $('wbar').hidden = !wk.list.length;
    followWeeks(wk.list);
    markToday();
    if (pick) showPick();
  }

  // ---------- pinned week bar follows the scroll ----------
  var observer = null, follow = null;
  function followWeeks(list) {
    if (observer) observer.disconnect();
    follow = null;
    if (!list.length) return;
    var byId = {};
    list.forEach(function (w) { byId[w.id] = w; });
    var current = null;
    function setWeek(id) {
      if (id === current || !byId[id]) return;
      current = id;
      var w = byId[id];
      $('wt').textContent = tr('Hafta {n}', { n: w.n });
      $('wr').textContent = longRange(w.from, w.to);
      var wc = $('wc');
      wc.textContent = '';
      wc.appendChild(themeChips(w));
      Array.prototype.forEach.call($('tabs').children, function (a) { a.classList.toggle('on', a.getAttribute('href') === '#' + id); });
      // keep the highlighted tab in view in the tab row (phone: the row scrolls sideways)
      var row = $('tabs'), on = row.querySelector('.tab.on');
      if (on) {
        var a = on.getBoundingClientRect(), r = row.getBoundingClientRect();
        if (a.left < r.left || a.right > r.right) row.scrollLeft += a.left - r.left - 8;
      }
    }
    var last = list[list.length - 1].id;
    observer = new IntersectionObserver(function (entries) {
      if (atBottom()) { setWeek(last); return; }
      if (atTop()) { setWeek(list[0].id); return; }
      entries.forEach(function (en) { if (en.isIntersecting) setWeek(en.target.dataset.wk); });
    }, { rootMargin: '-130px 0px -70% 0px' });
    follow = { set: setWeek, first: list[0].id, last: last };
    document.querySelectorAll('.tile[data-wk]').forEach(function (t) { observer.observe(t); });
    setWeek(list[0].id);
  }

  // The last week can sit too low on the page to ever reach the top: at the bottom of the page it becomes current.
  function atBottom() {
    var root = document.documentElement;
    return root.scrollHeight > window.innerHeight + 4 && window.innerHeight + window.scrollY >= root.scrollHeight - 4;
  }
  // Before the first week reaches the bar's line (top of the page), the first week is current.
  function atTop() {
    var f = document.querySelector('.tile[data-wk]');
    return !!f && f.getBoundingClientRect().top > 130;
  }
  window.addEventListener('scroll', function () {
    if (!follow) return;
    if (atBottom()) follow.set(follow.last);
    else if (atTop()) follow.set(follow.first);
  }, { passive: true });
  // A tapped tab is the current week straight away.
  $('tabs').addEventListener('click', function (e) {
    var a = e.target.closest('.tab');
    if (a && follow) follow.set(a.getAttribute('href').slice(1));
  });

  // ---------- today: highlight it and open the page there ----------
  function markToday() {
    var today = iso(new Date());
    var target = shown().filter(function (t) { return t.date && t.date >= today; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0];
    document.querySelectorAll('.tile').forEach(function (n) {
      var t = findTile(n.dataset.id);
      n.classList.toggle('today', !!t && t.date === today);
    });
    if (target && !location.hash && !markToday.done) {
      markToday.done = true;   // only on the first render; edits must not jump the page
      var node = document.querySelector('.tile[data-id="' + target.id + '"]');
      if (node) node.scrollIntoView({ block: 'start' });
    }
  }

  function findTile(id) {
    for (var i = 0; i < plan.tiles.length; i++) if (plan.tiles[i].id === id) return plan.tiles[i];
    return null;
  }

  // ---------- large viewer ----------
  var viewer = $('viewer'), vbody = $('vbody'), vtitle = $('vtitle');

  var vid = null, vsorting = false, vstrip = null, vpicking = false;   // vpicking: Feature 9 "Kapak seç" panel   // Feature 7: the tile shown, the "Sırala" panel, its strip

  function open(node) {
    var small = node.querySelector('.strip');
    var start = small ? Math.round(small.scrollLeft / (small.clientWidth || 1)) : 0;
    vsorting = false; vpicking = false;
    if (show(node.dataset.id, start)) $('vclose').focus();
  }

  // Which slide the large view shows now.
  function vindex() { return vstrip ? Math.round(vstrip.scrollLeft / (vstrip.clientWidth || 1)) : 0; }

  // Draws one tile in the large view, at slide `start`. Also used to redraw after a change (Feature 7).
  function show(id, start) {
    var t = findTile(id);
    if (!t || !(t.images || []).length) { if (!viewer.hidden) close(); return false; }
    stopVideos();
    vid = id;
    vstrip = null;
    var d = parse(t.date);
    vbody.textContent = '';
    vtitle.textContent = d ? GUNL[d.getDay()] + ' ' + d.getDate() + ' ' + AY[d.getMonth() + 1] : '';
    if (t.title) vtitle.appendChild(el('small', null, t.title));

    var driveVideo = t.kind === 'reel' && t.images[0].driveId && isVideo(t.images[0]);
    if (t.kind === 'reel' && (t.video || driveVideo)) {
      var wrap = el('div', 'vvideo');
      var v = el('video');
      v.controls = true; v.muted = true; v.playsInline = true; v.autoplay = true; v.loop = true;
      if (driveVideo) {
        Drive.picture(t.images[0].driveId, t.images[0].mime, 1600, t.images[0].cover).then(function (u) { v.poster = u; }, function () {});
        loadReel(v, t.images[0]);
      } else v.src = t.video;
      wrap.appendChild(v);
      var cap = el('div', 'vcount', reelCaption(t));
      vbody.appendChild(wrap);
      vbody.appendChild(cap);
      if (driveVideo && vpicking) { v.autoplay = false; v.controls = false; v.loop = false; vbody.appendChild(coverPanel(t, v)); }
    } else {
      var strip = el('div', 'vstrip');
      t.images.forEach(function (im) {
        var f = el('figure');
        if (im.driveId && isVideo(im)) {
          // A video slide: cover first; the video itself loads when the slide is shown.
          var sv = el('video');
          sv.controls = true; sv.muted = true; sv.playsInline = true; sv.loop = true;
          sv.dataset.id = im.driveId;
          Drive.picture(im.driveId, im.mime, 1600).then(function (u) { sv.poster = u; }, function () {});
          f.appendChild(sv);
        } else f.appendChild(pic(im, 1600, t.title));
        f.appendChild(el('figcaption', null, im.name || ''));
        strip.appendChild(f);
      });
      var cnt = el('div', 'vcount');
      vbody.appendChild(strip);
      vbody.appendChild(cnt);
      vstrip = strip;
      start = Math.max(0, Math.min(start || 0, t.images.length - 1));
      var upd = function () {
        var i = Math.round(strip.scrollLeft / (strip.clientWidth || 1));
        cnt.textContent = (i + 1) + ' / ' + t.images.length;
        markThumbs(i, t.images.length);
        strip.querySelectorAll('video').forEach(function (sv, k) { if (sv.closest('figure') !== strip.children[i]) sv.pause(); });
        var cur = strip.children[i] && strip.children[i].querySelector('video');
        if (cur && !cur.dataset.blob && !cur.dataset.loading && Drive.isSignedIn()) {
          cur.dataset.loading = '1';
          Drive.fileUrl(cur.dataset.id).then(function (u) {
            if (viewer.hidden) { URL.revokeObjectURL(u); return; }
            cur.src = u; cur.dataset.blob = u; cur.play().catch(function () {});
          }, function () { delete cur.dataset.loading; });
        } else if (cur && cur.dataset.blob) cur.play().catch(function () {});
      };
      strip.addEventListener('scroll', upd, { passive: true });
      if (t.kind === 'carousel' && vsorting) vbody.appendChild(sortPanel(t));
      viewer.hidden = false;
      strip.scrollLeft = start * strip.clientWidth;
      upd();
    }
    if (t.kind !== 'carousel') vsorting = false;
    var reelVideo = t.kind === 'reel' && t.images[0].driveId && isVideo(t.images[0]);
    if (!reelVideo) vpicking = false;
    vpick.hidden = !reelVideo;                                   // Feature 9
    I18N.text(vpick, vpicking ? 'Bitti' : 'Kapak seç');
    vpick.setAttribute('aria-pressed', vpicking ? 'true' : 'false');
    viewer.classList.toggle('picking', vpicking);
    vsort.hidden = t.kind !== 'carousel';
    I18N.text(vsort, vsorting ? 'Bitti' : 'Sırala');
    vsort.setAttribute('aria-pressed', vsorting ? 'true' : 'false');
    viewer.classList.toggle('sorting', vsorting);
    viewer.hidden = false;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('viewing');
    return true;
  }

  function stopVideos() {
    vbody.querySelectorAll('video[data-blob]').forEach(function (v) { v.pause(); URL.revokeObjectURL(v.dataset.blob); });
  }

  function close() {
    viewer.hidden = true;
    stopVideos();
    vbody.textContent = '';
    vid = null; vstrip = null; vsorting = false; vpicking = false;
    viewer.classList.remove('sorting', 'picking');
    document.body.style.overflow = '';
    document.body.classList.remove('viewing');
  }

  // =====================================================================
  // Feature 7: carousel order in the large view — "Sırala" shows numbered thumbnails;
  // ‹ › move the shown image, "Kapak yap" makes it image 1, "Çıkar" takes it out of the carousel.
  // On the computer thumbnails can also be dragged. Every change saves at once, with "Geri al".
  // =====================================================================
  var vsort = $('vsort');
  var ST = 'application/x-vfp-slide';            // drag type for a thumbnail (never a tile, never a file)

  vsort.addEventListener('click', function () {
    if (!vid) return;
    vsorting = !vsorting;
    show(vid, vindex());
    var first = vbody.querySelector('.vth.on') || vsort;
    first.focus();
  });

  function sortPanel(t) {
    var box = el('div', 'vsortp');
    var row = el('div', 'vthumbs');
    row.setAttribute('role', 'list');
    t.images.forEach(function (im, k) {
      var b = el('button', 'vth');
      b.type = 'button';
      b.dataset.k = k;
      b.draggable = !touch;
      b.setAttribute('role', 'listitem');
      b.setAttribute('aria-label', tr('Görsel {n}', { n: k + 1 }) + (im.name ? ': ' + im.name : ''));
      b.appendChild(pic(im, 200, ''));
      if (isVideo(im)) b.appendChild(el('span', 'vmark'));
      b.appendChild(el('span', 'vnum', String(k + 1)));
      row.appendChild(b);
    });
    box.appendChild(row);

    var tools = el('div', 'vtools');
    var tool = function (cls, text, label, fn) {
      var b = el('button', 'vtool ' + cls, text);
      b.type = 'button';
      if (label) { b.setAttribute('aria-label', label); b.title = label; }
      b.addEventListener('click', function () { fn(vindex()); });
      tools.appendChild(b);
      return b;
    };
    tool('vleft', '‹', tr('Sola taşı'), function (i) { if (i > 0) moveSlide(i, i - 1); });
    tool('vright', '›', tr('Sağa taşı'), function (i) { var x = findTile(vid); if (x && i < x.images.length - 1) moveSlide(i, i + 1); });
    tool('vcover', tr('Kapak yap'), null, function (i) { if (i > 0) moveSlide(i, 0, true); });
    tool('vremove', tr('Çıkar'), null, removeSlide);
    // 8.2: add more files from the Kütüphane (the large view closes, the Kütüphane opens for this tile)
    tool('vadd', tr('+ Ekle'), tr('Bu kutuya görsel ya da video ekle'), function () {
      var id = vid;
      close();
      if (window.Library) Library.open(id, true);
    });
    box.appendChild(tools);

    // tap / click a thumbnail → show that image
    row.addEventListener('click', function (e) {
      var b = e.target.closest('.vth');
      if (b && vstrip) vstrip.scrollLeft = (+b.dataset.k) * vstrip.clientWidth;
    });

    // computer: drag a thumbnail; a pink line shows where it lands
    var from = -1;
    var clear = function () { row.querySelectorAll('.vline-l, .vline-r').forEach(function (n) { n.classList.remove('vline-l', 'vline-r'); }); };
    var spot = function (e) {
      var b = e.target.closest && e.target.closest('.vth');
      if (!b) return null;
      var r = b.getBoundingClientRect();
      return { b: b, k: +b.dataset.k, side: e.clientX < r.left + r.width / 2 ? 'l' : 'r' };
    };
    row.addEventListener('dragstart', function (e) {
      var b = e.target.closest && e.target.closest('.vth');
      if (!b) return;
      from = +b.dataset.k;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(ST, String(from));
      setTimeout(function () { b.classList.add('lifted'); }, 0);
    });
    row.addEventListener('dragover', function (e) {
      if (from < 0) return;
      e.preventDefault();
      e.stopPropagation();
      var s = spot(e);
      clear();
      if (s) s.b.classList.add(s.side === 'l' ? 'vline-l' : 'vline-r');
    });
    row.addEventListener('dragleave', function (e) { if (!row.contains(e.relatedTarget)) clear(); });
    row.addEventListener('drop', function (e) {
      if (from < 0) return;
      e.preventDefault();
      e.stopPropagation();           // not the page's "add files to Drive first" notice
      var s = spot(e);
      clear();
      var f = from;
      from = -1;
      if (!s) return;
      var to = s.k + (s.side === 'r' ? 1 : 0);
      if (to > f) to--;
      if (to !== f) moveSlide(f, to);
    });
    row.addEventListener('dragend', function () {
      from = -1;
      clear();
      row.querySelectorAll('.lifted').forEach(function (n) { n.classList.remove('lifted'); });
    });
    return box;
  }

  // The shown image's thumbnail is outlined; ‹ › and "Kapak yap" are off where they can't do anything.
  function markThumbs(i, n) {
    if (!vsorting) return;
    vbody.querySelectorAll('.vth').forEach(function (b, k) {
      b.classList.toggle('on', k === i);
      b.setAttribute('aria-current', k === i ? 'true' : 'false');
      if (k === i && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    var q = function (c) { return vbody.querySelector('.' + c); };
    if (q('vleft')) q('vleft').disabled = i <= 0;
    if (q('vright')) q('vright').disabled = i >= n - 1;
    if (q('vcover')) q('vcover').disabled = i <= 0;
  }

  // Changes a tile's images, saves, redraws grid + large view, and offers "Geri al" for 7 seconds.
  function setImages(t, images, reason, msg, at) {
    var before = { images: t.images, kind: t.kind };
    t.images = images;
    t.kind = images.length > 1 ? 'carousel' : isVideo(images[0]) ? 'reel' : 'post';
    if (!persist(reason)) { t.images = before.images; t.kind = before.kind; return; }
    render();
    show(t.id, at);
    toast(msg, tr('Geri al'), function () {
      var x = findTile(t.id);
      if (!x) return;
      var now = vid === x.id ? vindex() : 0;
      x.images = before.images;
      x.kind = before.kind;
      if (!persist('Geri alındı')) return;
      render();
      if (!viewer.hidden && vid === x.id) show(x.id, Math.min(now, x.images.length - 1));
    }, 7000);
  }

  function moveSlide(from, to, cover) {
    var t = findTile(vid);
    if (!t || from === to || !t.images[from]) return;
    var images = t.images.slice();
    var im = images.splice(from, 1)[0];
    images.splice(to, 0, im);
    setImages(t, images, cover ? 'Kapak değişti' : 'Carousel sırası değişti',
      cover ? tr('Kapak yapıldı.') : tr('Sıra değişti: {n}. görsel.', { n: to + 1 }), to);
  }

  function removeSlide(i) {
    var t = findTile(vid);
    if (!t || t.images.length < 2 || !t.images[i]) return;
    var images = t.images.slice();
    images.splice(i, 1);
    setImages(t, images, 'Görsel çıkarıldı',
      images.length === 1 ? tr('Görsel çıkarıldı; artık tek gönderi.') : tr("Görsel carousel'den çıkarıldı."),
      Math.min(i, images.length - 1));
  }

  // =====================================================================
  // Feature 9: a reel's cover = one frame of its video. Only the second is saved (images[0].cover,
  // e.g. 3.2); no picture is uploaded anywhere. The chosen frame is kept in the browser's picture memory;
  // another device makes the same frame itself from the video the first time it needs it.
  // =====================================================================
  var vpick = $('vpick');
  function clock(s) {
    s = Math.max(0, Math.round((s || 0) * 10) / 10);
    var m = Math.floor(s / 60), r = s - m * 60;
    return m + ':' + (r < 10 ? '0' : '') + r.toFixed(1);
  }
  function reelCaption(t) {
    var im = t.images[0];
    return (im.name || '') + (im.cover != null ? ' · ' + tr('kapak {t}', { t: clock(im.cover) }) : '');
  }

  vpick.addEventListener('click', function () {
    if (!vid) return;
    var v = vbody.querySelector('.vvideo video'), t = findTile(vid);
    if (!v || !t) return;
    // Not signed in (or the sign-in ran out): the panel still opens and offers "Drive'a tekrar bağlan".
    vpicking = !vpicking;
    var old = vbody.querySelector('.vcoverp');
    if (old) old.remove();
    if (vpicking) { v.controls = false; v.loop = false; v.pause(); vbody.appendChild(coverPanel(t, v)); }
    else { v.controls = true; v.loop = true; }
    I18N.text(vpick, vpicking ? 'Bitti' : 'Kapak seç');
    vpick.setAttribute('aria-pressed', vpicking ? 'true' : 'false');
    viewer.classList.toggle('picking', vpicking);
    var first = vbody.querySelector('.vslider');
    (vpicking && first ? first : vpick).focus();
  });

  // Downloads a reel's video into the large view. Failures are kept on the element (data-err) and
  // announced with a 'reelfail' event, so the "Kapak seç" panel can say what went wrong.
  function loadReel(v, im) {
    if (v.dataset.blob || v.dataset.loading) return;
    if (!Drive.isSignedIn()) { v.dataset.err = 'signin'; v.dispatchEvent(new Event('reelfail')); return; }
    v.dataset.loading = '1';
    delete v.dataset.err;
    Drive.fileUrl(im.driveId).then(function (u) {
      delete v.dataset.loading;
      if (viewer.hidden || !v.isConnected) { URL.revokeObjectURL(u); return; }
      v.addEventListener('error', function () { v.dataset.err = 'decode'; v.dispatchEvent(new Event('reelfail')); }, { once: true });
      v.src = u; v.dataset.blob = u;
    }, function (e) {
      delete v.dataset.loading;
      v.dataset.err = e && e.status === 401 ? 'signin' : (e && e.message) || '?';
      v.dispatchEvent(new Event('reelfail'));
    });
  }

  function coverPanel(t, v) {
    var id = t.id;
    var box = el('div', 'vsortp vcoverp');
    var label = el('div', 'vcount vctime', v.dataset.blob ? tr('Video açılıyor…') : tr('Video indiriliyor… (bütün dosya, biraz sürebilir)'));
    var slider = el('input', 'vslider');
    slider.type = 'range'; slider.min = '0'; slider.max = '0'; slider.step = '0.1'; slider.value = '0'; slider.disabled = true;
    slider.setAttribute('aria-label', tr('Kapak karesi'));
    box.appendChild(label);
    box.appendChild(slider);
    var tools = el('div', 'vtools');
    var mk = function (cls, text, aria, fn) {
      var b = el('button', 'vtool ' + cls, text);
      b.type = 'button';
      if (aria) { b.setAttribute('aria-label', aria); b.title = aria; }
      b.addEventListener('click', fn);
      tools.appendChild(b);
      return b;
    };
    var step = function (d) {
      if (!v.duration) return;
      v.pause();
      v.currentTime = Math.max(0, Math.min(v.duration - 0.05, Math.round((v.currentTime + d) * 10) / 10));
    };
    var back = mk('vleft', '‹', tr('0,1 sn geri'), function () { step(-0.1); });
    var fwd = mk('vright', '›', tr('0,1 sn ileri'), function () { step(0.1); });
    var use = mk('vuse', tr('Bu kare kapak olsun'), null, function () { chooseCover(id, v, use); });
    [back, fwd, use].forEach(function (b) { b.disabled = true; });
    box.appendChild(tools);
    var cover = function () { var x = findTile(id); return x && x.images[0] ? x.images[0].cover : null; };
    var upd = function () {
      var c = cover();
      label.textContent = tr('Kare {a} / {b}', { a: clock(v.currentTime), b: clock(v.duration || 0) })
        + ' · ' + (c != null ? tr('şimdiki kapak {t}', { t: clock(c) }) : tr('şimdiki kapak: ilk kare'));
      if (document.activeElement !== slider) slider.value = String(v.currentTime);
    };
    var ready = function () {
      if (!v.duration || !isFinite(v.duration)) return;
      slider.max = String(Math.max(0, v.duration - 0.05));
      [slider, back, fwd, use].forEach(function (b) { b.disabled = false; });
      var c = cover(), at = c != null ? c : 0;
      if (Math.abs(v.currentTime - at) > 0.05) v.currentTime = at;     // start at the current cover (first frame if none)
      upd();
    };
    v.addEventListener('loadedmetadata', ready);
    v.addEventListener('timeupdate', upd);
    v.addEventListener('seeked', upd);
    if (v.readyState >= 1) ready();
    slider.addEventListener('input', function () { v.pause(); v.currentTime = +slider.value; });

    // Say why nothing can be chosen, instead of waiting silently.
    var retry = el('button', 'vtool vretry', tr("Drive'a tekrar bağlan"));
    retry.type = 'button';
    retry.hidden = true;
    tools.appendChild(retry);
    var problem = function () {
      var e = v.dataset.err;
      if (!e) return;
      if (e === 'signin') { label.textContent = tr('Video yüklenemedi: Drive oturumu kapandı.'); retry.hidden = false; }
      else if (e === 'decode') label.textContent = tr('Bu video bu tarayıcıda açılamıyor (iPhone .MOV / HEVC olabilir). Safari ya da Edge ile dene.');
      else label.textContent = tr('Video yüklenemedi: {e}', { e: e });
      label.classList.add('bad');
    };
    v.addEventListener('reelfail', problem);
    retry.addEventListener('click', function () {
      retry.disabled = true;
      Drive.signIn().then(function () {
        retry.hidden = true; retry.disabled = false;
        label.classList.remove('bad');
        label.textContent = tr('Video indiriliyor… (bütün dosya, biraz sürebilir)');
        var x = findTile(id);
        if (x) loadReel(v, x.images[0]);
      }, function (e) { retry.disabled = false; label.textContent = e.message; });
    });
    if (v.dataset.err) problem();
    else loadReel(v, t.images[0]);          // e.g. the large view was opened before signing in
    return box;
  }

  // Copies the frame on screen, keeps it as the cover picture in this browser, saves the second.
  function chooseCover(id, v, btn) {
    var x = findTile(id);
    if (!x || !x.images[0]) return;
    var t = Math.round(v.currentTime * 10) / 10;
    var fail = function () { btn.disabled = false; toast(tr('Kare alınamadı. Tekrar dene.')); };
    var grab = function () {
      try {
        var c = document.createElement('canvas');
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext('2d').drawImage(v, 0, 0);
        c.toBlob(function (b) {
          if (!b) return fail();
          Drive.keepCover(x.images[0].driveId, t, b).then(function () { btn.disabled = false; setCover(id, t); }, fail);
        }, 'image/jpeg', 0.9);
      } catch (e) { fail(); }
    };
    if (!v.videoWidth) return fail();
    btn.disabled = true;
    v.pause();
    if (Math.abs(v.currentTime - t) > 0.02) { v.addEventListener('seeked', grab, { once: true }); v.currentTime = t; }
    else grab();
  }

  function setCover(id, t) {
    var x = findTile(id);
    if (!x || !x.images[0]) return;
    var im = x.images[0], old = im.cover;
    if (old === t) { toast(tr('Bu kare zaten kapak.')); return; }
    im.cover = t;
    if (!persist('Reel kapağı seçildi')) { if (old == null) delete im.cover; else im.cover = old; return; }
    render();
    flash(id);
    refreshReel(id);
    toast(tr('Kapak seçildi: {t}.', { t: clock(t) }), tr('Geri al'), function () {
      var y = findTile(id);
      if (!y || !y.images[0]) return;
      if (old == null) delete y.images[0].cover; else y.images[0].cover = old;
      if (persist('Geri alındı')) { render(); refreshReel(id); }
    }, 7000);
  }

  // The open large view: new poster + caption, without loading the video again.
  function refreshReel(id) {
    if (viewer.hidden || vid !== id) return;
    var y = findTile(id), v = vbody.querySelector('.vvideo video'), cap = vbody.querySelector('.vvideo + .vcount');
    if (!y) return;
    if (cap) cap.textContent = reelCaption(y);
    if (v) {
      Drive.picture(y.images[0].driveId, y.images[0].mime, 1600, y.images[0].cover).then(function (u) { v.poster = u; }, function () {});
      v.dispatchEvent(new Event('timeupdate'));
    }
  }

  $('vclose').addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !viewer.hidden) close(); });

  // =====================================================================
  // F1: add empty tiles ("+" left/right) and fill empty tiles from Drive
  // =====================================================================
  var touch = window.matchMedia('(hover: none)').matches;

  function addBtn(side, label) {
    var b = el('button', 'add ' + side, '+');
    b.type = 'button';
    b.dataset.side = side;
    b.setAttribute('aria-label', label);
    return b;
  }

  function indexOf(id) {
    for (var i = 0; i < plan.tiles.length; i++) if (plan.tiles[i].id === id) return i;
    return -1;
  }

  // The tile's own date, or the nearest dated tile before it (undated tiles live in that week).
  function dateNear(i) {
    for (var k = i; k >= 0; k--) { var d = parse(plan.tiles[k].date); if (d) return d; }
    return null;
  }

  // Saves the plan; every save is also kept as a version (Geçmiş) with a short reason.
  function persist(reason) {
    try { Store.save(plan); }
    catch (e) { toast(tr('Kaydedilemedi: tarayıcı hafızası dolu.')); return false; }
    if (window.Backup) { Backup.snapshot(plan, reason); Backup.refresh(); }
    if (window.Sync) Sync.changed();            // Feature 5: also to Drive, a moment later
    return true;
  }

  // Short notice at the bottom; optional button (e.g. "Geri al") with its own action.
  function toast(text, actionLabel, action, ms) {
    var t = $('toast');
    t.textContent = text;
    if (actionLabel) {
      var b = el('button', null, actionLabel);
      b.type = 'button';
      b.addEventListener('click', function () { t.hidden = true; action(); });
      t.appendChild(b);
    }
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, ms || 2600);
  }

  // ---- 1.4 delete a tile, with "Geri al" ----
  // ---- 2.3 "×": an empty tile is deleted, a full tile goes to the archive (both with "Geri al") ----
  function delBtn(empty) {
    var b = el('button', 'del');
    b.type = 'button';
    b.setAttribute('aria-label', empty ? tr('Boş kutuyu sil') : tr('Kutuyu arşive kaldır'));
    return b;
  }

  function flash(id) {
    var n = document.querySelector('.tile[data-id="' + id + '"]');
    if (n) { n.classList.add('fresh'); n.scrollIntoView({ block: 'nearest' }); }
  }

  function isBlank(t) { return t.kind === 'empty' || !(t.images || []).length; }

  function removeTile(id) {
    var i = indexOf(id);
    if (i < 0) return;
    var t = plan.tiles[i];
    if (isBlank(t)) {
      plan.tiles.splice(i, 1);
      if (!persist('Boş kutu silindi')) { plan.tiles.splice(i, 0, t); return; }
      render();
      toast(tr('Boş kutu silindi.'), tr('Geri al'), function () {
        plan.tiles.splice(Math.min(i, plan.tiles.length), 0, t);
        if (persist('Geri alındı')) { render(); flash(t.id); }
      }, 7000);
      return;
    }
    t.archived = new Date().toISOString();
    if (!persist('Kutu arşivlendi')) { delete t.archived; return; }
    render();
    toast(tr('Kutu arşive kaldırıldı.'), tr('Geri al'), function () { unarchive(t.id, 'Geri alındı'); }, 7000);
  }

  function unarchive(id, reason) {
    var t = findTile(id);
    if (!t || !t.archived) return;
    var was = t.archived;
    delete t.archived;
    if (!persist(reason || 'Arşivden geri getirildi')) { t.archived = was; return; }
    render();
    flash(id);
  }

  // Removes an archived tile for good (the versions in Geçmiş still have it).
  function forget(id) {
    var i = indexOf(id);
    if (i < 0 || !plan.tiles[i].archived) return;
    var t = plan.tiles.splice(i, 1)[0];
    if (!persist('Arşivden silindi')) { plan.tiles.splice(i, 0, t); return; }
    toast(tr('Arşivden silindi.'), tr('Geri al'), function () {
      plan.tiles.splice(Math.min(i, plan.tiles.length), 0, t);
      persist('Geri alındı');
    }, 7000);
  }

  // ---- insert: ask the date first ----
  var ask = $('ask'), pending = null;

  // id = null: add at the very end of the plan ("+ Yeni kutu" after the last tile).
  function askDate(id, side) {
    var i = id ? indexOf(id) : plan.tiles.length - 1;
    if (id && i < 0) return;
    var base = i >= 0 ? dateNear(i) : null;
    pending = { id: id, side: side };
    I18N.text($('ask-title'), !id ? 'Sona yeni kutu' : side === 'l' ? 'Soluna yeni kutu' : 'Sağına yeni kutu');
    $('ask-date').value = iso(base ? addDays(base, side === 'l' ? -1 : 1) : new Date());
    var opts = $('ask-opts');
    opts.textContent = '';
    if (base) {
      opts.appendChild(dateBtn(tr('Aynı gün'), base));
      opts.appendChild(dateBtn(side === 'l' ? tr('Bir gün önce') : tr('Bir gün sonra'), addDays(base, side === 'l' ? -1 : 1)));
    } else {
      var b = el('button', 'abtn', tr('Tarihsiz ekle'));
      b.type = 'button'; b.dataset.date = '';
      opts.appendChild(b);
    }
    ask.hidden = false;
    opts.firstChild.focus();
  }

  function dateBtn(label, d) {
    var b = el('button', 'abtn');
    b.type = 'button';
    b.dataset.date = iso(d);
    b.appendChild(el('b', null, label));
    b.appendChild(el('span', null, chip(d)));
    return b;
  }

  function closeAsk() { ask.hidden = true; pending = null; }

  function insert(date) {
    if (!pending) return;
    var at = pending.id ? indexOf(pending.id) + (pending.side === 'l' ? 0 : 1) : plan.tiles.length;
    var tile = { id: 't' + Date.now().toString(36), kind: 'empty', date: date, title: '', images: [] };
    plan.tiles.splice(at, 0, tile);
    closeAsk();
    if (!persist('Kutu eklendi')) { plan.tiles.splice(at, 1); return; }
    render();
    var node = document.querySelector('.tile[data-id="' + tile.id + '"]');
    if (node) { node.classList.add('fresh'); node.scrollIntoView({ block: 'nearest' }); node.focus({ preventScroll: true }); }
  }

  $('ask-opts').addEventListener('click', function (e) {
    var b = e.target.closest('.abtn');
    if (b) insert(b.dataset.date);
  });
  // "Başka gün": any date, e.g. the first day of a new month.
  $('ask-go').addEventListener('click', function () {
    var v = $('ask-date').value;
    if (!parse(v)) { $('ask-date').focus(); return; }
    insert(v);
  });
  $('ask-cancel').addEventListener('click', closeAsk);
  ask.addEventListener('click', function (e) { if (e.target === ask) closeAsk(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !ask.hidden) closeAsk(); });

  // ---- fill an empty tile with Drive files (in the order chosen) ----
  // 1 image → post, 1 video → reel, 2+ files → carousel.
  function fill(id, items) {
    var t = findTile(id);
    if (!t || !items.length) return false;
    if (t.kind !== 'empty' && (t.images || []).length) { toast(tr('Bu kutu dolu.')); return false; }
    var before = JSON.stringify(t);
    t.images = items.map(function (it) { return { driveId: it.id, name: it.name, mime: it.mime }; });
    t.kind = items.length > 1 ? 'carousel' : isVideo(t.images[0]) ? 'reel' : 'post';
    if (!t.title) t.title = t.label || '';
    delete t.style; delete t.label; delete t.video;
    if (!persist('Kutu dolduruldu')) { Object.assign(t, JSON.parse(before)); return false; }
    render();
    var node = document.querySelector('.tile[data-id="' + id + '"]');
    if (node) node.classList.add('fresh');
    toast(t.kind === 'carousel' ? tr('Carousel eklendi ({n}).', { n: items.length }) : t.kind === 'reel' ? tr('Reel eklendi.') : tr('Gönderi eklendi.'));
    return true;
  }

  // ---- Feature 8.2: add more files to a tile that already has content (at the end, in the order chosen) ----
  var MAXSLIDES = 20;                       // Instagram's carousel limit
  function append(id, items) {
    var t = findTile(id);
    if (!t || !items.length) return false;
    if (isBlank(t)) return fill(id, items);
    var have = {};
    t.images.forEach(function (im) { if (im.driveId) have[im.driveId] = true; });
    var add = items.filter(function (it) { return !have[it.id]; });
    if (!add.length) { toast(tr('Bu dosyalar zaten kutuda.')); return false; }
    var room = MAXSLIDES - t.images.length;
    if (room <= 0) { toast(tr('Bir kutuda en fazla {n} dosya olabilir.', { n: MAXSLIDES })); return false; }
    var skipped = items.length - add.length, cut = Math.max(0, add.length - room);
    add = add.slice(0, room);
    var before = { images: t.images, kind: t.kind };
    t.images = t.images.concat(add.map(function (it) { return { driveId: it.id, name: it.name, mime: it.mime }; }));
    t.kind = 'carousel';
    if (!persist('Kutuya eklendi')) { t.images = before.images; t.kind = before.kind; return false; }
    render();
    flash(id);
    var msg = tr('{n} dosya eklendi; artık {m} görselli carousel.', { n: add.length, m: t.images.length });
    if (skipped) msg += ' ' + tr('{n} zaten vardı.', { n: skipped });
    if (cut) msg += ' ' + tr('{n} sığmadı (en fazla {m}).', { n: cut, m: MAXSLIDES });
    toast(msg, tr('Geri al'), function () {
      var x = findTile(id);
      if (!x) return;
      x.images = before.images;
      x.kind = before.kind;
      if (persist('Geri alındı')) { render(); flash(id); }
    }, 7000);
    return true;
  }

  function moreBtn() {
    var b = el('button', 'more', tr('+ Ekle'));
    b.type = 'button';
    b.setAttribute('aria-label', tr('Bu kutuya görsel ya da video ekle'));
    b.title = tr('Bu kutuya görsel ya da video ekle');
    return b;
  }

  function tileLabel(id) {
    var t = findTile(id);
    var d = t && parse(t.date);
    return d ? chip(d) : tr('Tarihsiz kutu');
  }

  // After sign-in: load thumbnails for everything already placed from Drive, then redraw.
  function driveIds() {
    var ids = [];
    plan.tiles.forEach(function (t) { (t.images || []).forEach(function (im) { if (im.driveId) ids.push(im.driveId); }); });
    return ids;
  }
  document.addEventListener('drive:signedin', function () {
    // Redraw so tiles that were waiting for the sign-in load their pictures now.
    linkSkeleton().then(render);
  });

  // ---- Doc 2 skeleton → Drive ----
  // The skeleton points at local copies (media/2026-11-14_04.jpg, media/v-<name>.mp4) that no longer exist.
  // The same files are in the Drive library: carousel cards keep their day code at the start of the name
  // ("2026-11-14_04_…_4-5.jpg"); videos have a product code in front ("BIL-12 Taşlı nazar bileklik - video.MP4").
  // Once matched, the tile stores the Drive id and the local path is dropped.
  function key(s) {
    // NFKD splits "ş" into "s" + accent; dropping everything non-ASCII removes the accents (and "ı").
    return s.normalize('NFKD').replace(/[^\x20-\x7e]/g, '')
      .toLowerCase().replace(/i/g, '').replace(/[^a-z0-9]/g, '');
  }
  function videoKey(name) {           // Drive name → comparable key
    return key(name.replace(/\.[^.]+$/, '').replace(/^[A-Z]{3}-[A-Z]?\d+\s+/, '')
      .replace(/\s*-\s*video\s*$/i, '').replace(/\([^)]*\)/g, ''));
  }
  function docVideoKey(src) {         // "media/v-baget-yan-tasl-emerald-yuzuk-foto-1k9a9033.mp4" → key
    var m = /v-([a-z0-9-]+)\.\w+$/.exec(src || '');
    return m ? key(m[1].replace(/-foto-[a-z0-9]+$/, '')) : '';
  }

  function linkSkeleton() {
    var todo = plan.tiles.filter(function (t) {
      return (t.images || []).some(function (im) { return im.src && !im.driveId; });
    });
    if (!todo.length) return Promise.resolve();
    // tools/link_cards.py found each card's twin in the library by comparing the pictures and wrote its
    // library path into the skeleton ("drive": "Kolye/4-5/<file>"). Saved plans made before that still
    // carry only the old path, so the hint is looked up in the skeleton by that path.
    var hints = {};
    ((window.SEED && SEED.tiles) || []).forEach(function (t) {
      (t.images || []).forEach(function (im) { if (im.src && im.drive) hints[im.src] = key(im.drive); });
    });
    return Drive.media(window.CONFIG.libraryFolderId).then(function (all) {
      var cards = {}, videos = {}, byPath = {};
      all.forEach(function (f) {
        byPath[key((f.path ? f.path + '/' : '') + f.name)] = f;
        var day = /^(\d{4}-\d{2}-\d{2}_\d{2})_/.exec(f.name);
        if (day && /^image\//.test(f.mime) && (!cards[day[1]] || /4-5/.test(f.name + f.path))) cards[day[1]] = f;
        if (/^video\//.test(f.mime)) videos[videoKey(f.name)] = f;
      });
      var linked = 0, missed = 0;
      todo.forEach(function (t) {
        if (t.kind === 'reel') {
          var v = videos[docVideoKey(t.video || (t.images[0] && t.images[0].src))];
          if (v) { t.images = [{ driveId: v.id, name: t.images[0].name || v.name, mime: v.mime }]; delete t.video; linked++; }
          else missed++;
          return;
        }
        t.images = t.images.map(function (im) {
          if (!im.src || im.driveId) return im;
          var m = /(\d{4}-\d{2}-\d{2}_\d{2})\.\w+$/.exec(im.src);
          var f = (hints[im.src] && byPath[hints[im.src]]) || (m && cards[m[1]]);
          if (!f) { missed++; return im; }
          linked++;
          return { driveId: f.id, name: im.name, mime: f.mime };
        });
      });
      if (linked && persist('Doc 2 görselleri Drive\'a bağlandı')) {
        render();
        toast(tr("Doc 2 görselleri Drive'a bağlandı: {n}", { n: linked }) + (missed ? tr(' · bulunamayan: {n}', { n: missed }) : ''), null, null, 5000);
      } else if (missed) {
        toast(tr("Doc 2 görsellerinden {n} tanesi Drive'da bulunamadı.", { n: missed }), null, null, 5000);
      }
    }, function (e) { toast(tr('Doc 2 görselleri bağlanamadı: {e}', { e: e.message }), null, null, 6000); });
  }

  // =====================================================================
  // 4.2 Phone: two modes. Görüntüle (always at start): a tap opens the tile, nothing can change.
  // Düzenle: "+" and "×" always visible, a tap on an empty tile opens the Kütüphane.
  // The computer has no modes: "+" and "×" show on hover, a click opens the tile.
  // =====================================================================
  var mode = 'view';
  function setMode(m, quiet) {
    if (m !== 'edit' && window.endPick) { endPick(); disarm(); }
    mode = m;
    document.body.classList.toggle('mode-edit', touch && m === 'edit');
    document.body.classList.toggle('mode-view', touch && m !== 'edit');
    var b = $('mode');
    b.setAttribute('aria-pressed', m === 'edit' ? 'true' : 'false');
    b.setAttribute('aria-label', m === 'edit' ? tr('Düzenlemeyi bitir') : tr('Düzenle'));
    if (!quiet) toast(m === 'edit' ? tr('Düzenleme açık.') : tr('Görüntüleme: değişiklik yapılamaz.'));
  }
  $('mode').addEventListener('click', function () { setMode(mode === 'edit' ? 'view' : 'edit'); });

  // No accidental taps while scrolling: a touch that moved, or that started while the page was
  // still moving, is not a tap.
  var gest = { x: 0, y: 0, moved: false, busy: false }, lastScroll = 0;
  window.addEventListener('scroll', function () { lastScroll = Date.now(); }, { passive: true });
  $('feed').addEventListener('touchstart', function (e) {
    var p = e.touches[0];
    gest = { x: p.clientX, y: p.clientY, moved: false, busy: Date.now() - lastScroll < 150, held: false };
  }, { passive: true });
  $('feed').addEventListener('touchmove', function (e) {
    var p = e.touches[0];
    if (Math.abs(p.clientX - gest.x) > 10 || Math.abs(p.clientY - gest.y) > 10) gest.moved = true;
  }, { passive: true });
  function notATap() { return touch && (gest.moved || gest.busy || gest.held); }

  function libraryOpen() { return !$('lib').hidden; }

  function activate(node, e) {
    var empty = node.classList.contains('empty');
    if (!touch) {
      // 4.7 computer: a double-click opens the calendar (move to a day). A single click waits a
      // moment so the first click of a double-click doesn't open the large view first.
      clearTimeout(clickTimer);
      if (e && e.detail >= 2) { askMoveDate(node.dataset.id); return; }
      var id0 = node.dataset.id;
      clickTimer = setTimeout(function () {
        var n = document.querySelector('.tile[data-id="' + id0 + '"]');
        if (!n) return;
        empty ? (window.Library && Library.open(id0)) : open(n);
      }, 260);
      return;
    }
    if (mode === 'view') {
      if (!empty) open(node);
      else if (libraryOpen()) Library.open(node.dataset.id);      // the open Kütüphane is waiting for a target
      else toast(tr("Doldurmak için Düzenle'ye geç."));
      return;
    }
    // Düzenle (4.6): the first tap shows this tile's "+" and "×" (like hover on a computer);
    // a second tap on an empty tile opens the Kütüphane; a double tap on a full tile picks it up (4.4).
    var now = Date.now(), id = node.dataset.id;
    if (!empty && lastTap.id === id && now - lastTap.at < 400) { lastTap = { id: null, at: 0 }; disarm(); startPick(id); return; }
    lastTap = { id: id, at: now };
    if (!node.classList.contains('armed')) { disarm(); node.classList.add('armed'); return; }
    if (empty && window.Library) Library.open(id);
  }
  var lastTap = { id: null, at: 0 }, clickTimer = null;
  function disarm() { document.querySelectorAll('.tile.armed').forEach(function (n) { n.classList.remove('armed'); }); }
  // a tap outside the tiles hides the buttons again
  document.addEventListener('click', function (e) { if (!e.target.closest('.tile, .ask, .movebar, .toast')) disarm(); });

  $('feed').addEventListener('click', function (e) {
    if (notATap()) { e.stopPropagation(); return; }
    if (pick) {
      var to = e.target.closest('.tile[data-id], .addend');
      if (to && to.dataset.id !== pick) placeTap(to, e.clientX);
      return;
    }
    if (e.target.closest('.addend')) { askDate(null, 'r'); return; }
    var add = e.target.closest('.add');
    if (add) { e.stopPropagation(); askDate(add.closest('.tile').dataset.id, add.dataset.side); return; }
    var del = e.target.closest('.del');
    if (del) { e.stopPropagation(); removeTile(del.closest('.tile').dataset.id); return; }
    var more = e.target.closest('.more');
    if (more) { e.stopPropagation(); if (window.Library) Library.open(more.closest('.tile').dataset.id, true); return; }
    var node = e.target.closest('.tile');
    if (node) activate(node, e);
  });
  $('feed').addEventListener('keydown', function (e) {
    if (e.target.closest('.add, .del, .more, .addend')) return;
    var node = e.target.closest('.tile');
    if (node && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(node); }
  });

  // ---- drag from the library onto the grid (computer) ----
  var DT = 'application/x-vfp-items';
  function ours(e) { return Array.prototype.indexOf.call(e.dataTransfer.types, DT) >= 0; }
  function clearDrag() { document.querySelectorAll('.tile.over, .tile.refuse').forEach(function (n) { n.classList.remove('over', 'refuse'); }); }

  $('feed').addEventListener('dragover', function (e) {
    if (!ours(e)) return;
    var node = e.target.closest('.tile');
    clearDrag();
    if (!node) return;
    // 8.2: a full tile only takes files when "+ Ekle" made it the Kütüphane's target
    if (node.classList.contains('empty') || addTarget(node)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; node.classList.add('over'); }
    else {
      e.dataTransfer.dropEffect = 'none';
      node.classList.add('refuse');
      if (refusedId !== node.dataset.id) {       // once per tile: how to add to a full tile
        refusedId = node.dataset.id;
        toast(tr('Bu kutu dolu.') + ' ' + tr("Eklemek için kutudaki \"+ Ekle\"ye bas."), null, null, 3500);
      }
    }
  });
  var refusedId = null;
  document.addEventListener('dragend', function () { refusedId = null; });
  function addTarget(node) { return !!(window.Library && Library.addingTo && Library.addingTo() === node.dataset.id); }
  $('feed').addEventListener('dragleave', function (e) {
    var node = e.target.closest('.tile');
    if (node && !node.contains(e.relatedTarget)) node.classList.remove('over', 'refuse');
  });
  $('feed').addEventListener('drop', function (e) {
    if (!ours(e)) return;
    e.preventDefault();
    clearDrag();
    var node = e.target.closest('.tile');
    var adding = node && addTarget(node);
    if (!node || (!node.classList.contains('empty') && !adding)) { toast(tr('Bu kutu dolu.') + ' ' + tr("Eklemek için kutudaki \"+ Ekle\"ye bas.")); return; }
    var items = [];
    try { items = JSON.parse(e.dataTransfer.getData(DT)); } catch (err) { return; }
    if ((adding ? append : fill)(node.dataset.id, items) && window.Library) Library.placed();
  });
  document.addEventListener('dragend', clearDrag);

  // =====================================================================
  // 4.3 / 4.4 Move a tile. It lands left or right of another tile (or at the end) and takes the
  // date of its new place: the tile just before it, or the tile after it when it lands first.
  // =====================================================================
  var MT = 'application/x-vfp-move';
  function moving(e) { return Array.prototype.indexOf.call(e.dataTransfer.types, MT) >= 0; }

  function placeDate(i) {
    for (var k = i - 1; k >= 0; k--) { var t = plan.tiles[k]; if (!t.archived && parse(t.date)) return t.date; }
    for (k = i + 1; k < plan.tiles.length; k++) { t = plan.tiles[k]; if (!t.archived && parse(t.date)) return t.date; }
    return '';
  }

  /** targetId = null → the end of the plan. side: 'l' | 'r'. */
  function moveTile(id, targetId, side) {
    if (id === targetId) return false;
    var from = indexOf(id);
    if (from < 0) return false;
    var t = plan.tiles[from], oldDate = t.date;
    plan.tiles.splice(from, 1);
    var at = targetId ? indexOf(targetId) + (side === 'l' ? 0 : 1) : plan.tiles.length;
    plan.tiles.splice(at, 0, t);
    t.date = placeDate(at) || t.date;
    if (at === from && t.date === oldDate) return false;     // same place, nothing to do
    if (!persist('Kutu taşındı')) { plan.tiles.splice(at, 1); plan.tiles.splice(from, 0, t); t.date = oldDate; return false; }
    render();
    flash(id);
    var d = parse(t.date);
    toast(d && t.date !== oldDate ? tr('Kutu taşındı: {d}.', { d: chip(d) }) : tr('Kutu taşındı.'), tr('Geri al'), function () {
      var i = indexOf(id);
      if (i < 0) return;
      plan.tiles.splice(i, 1);
      plan.tiles.splice(Math.min(from, plan.tiles.length), 0, t);
      t.date = oldDate;
      if (persist('Geri alındı')) { render(); flash(id); }
    }, 7000);
    return true;
  }

  // The line: on the left or right edge of the tile under the pointer, whichever half it is over.
  function clearLine() { document.querySelectorAll('.line-l, .line-r').forEach(function (n) { n.classList.remove('line-l', 'line-r'); }); }
  function lineAt(node, x) {
    clearLine();
    if (!node) return null;
    if (node.classList.contains('addend')) { node.classList.add('line-l'); return { id: null, side: 'r' }; }
    var b = node.getBoundingClientRect(), side = x < b.left + b.width / 2 ? 'l' : 'r';
    node.classList.add('line-' + side);
    return { id: node.dataset.id, side: side };
  }

  // ---- 4.4 phone (Düzenle): double tap a full tile → it lifts; tap where it should go → a line;
  //      "Buraya taşı" moves it, "Vazgeç" leaves everything as it was ----
  var pick = null, spot = null;
  function startPick(id) {
    pick = id; spot = null;
    document.body.classList.add('picking');
    showPick();
    I18N.text($('mv-text'), 'Nereye? Bir kutuya dokun.');
    $('mv-go').hidden = true;
    $('movebar').hidden = false;
  }
  function showPick() {              // also after a redraw
    var n = pick && document.querySelector('.tile[data-id="' + pick + '"]');
    if (n) n.classList.add('picked');
    if (spot) {
      var s = spot.id ? document.querySelector('.tile[data-id="' + spot.id + '"]') : document.querySelector('.addend');
      if (s) s.classList.add(spot.id ? 'line-' + spot.side : 'line-l');
    }
  }
  function endPick() {
    pick = null; spot = null;
    clearLine();
    document.body.classList.remove('picking');
    document.querySelectorAll('.picked').forEach(function (n) { n.classList.remove('picked'); });
    $('movebar').hidden = true;
  }
  window.endPick = endPick;
  function placeTap(node, x) {
    spot = lineAt(node, x);
    if (spot.id) I18N.text($('mv-text'), spot.side === 'l' ? 'Soluna: {d}' : 'Sağına: {d}', { d: tileLabel(spot.id) });
    else I18N.text($('mv-text'), 'En sona');
    $('mv-go').hidden = false;
  }
  $('mv-go').addEventListener('click', function () {
    if (!pick || !spot) return;
    var id = pick, s = spot;
    endPick();
    moveTile(id, s.id, s.side);
  });
  $('mv-cancel').addEventListener('click', endPick);

  // ---- 4.5 phone (Düzenle): hold a tile ~half a second → a calendar; the tile moves to that day
  //      (after that day's other tiles) and takes its date ----
  var hold = null, HOLD_MS = 500;
  function cancelHold() {
    if (!hold) return;
    clearTimeout(hold.timer); clearTimeout(hold.pressTimer);
    hold.node.classList.remove('holding');
    hold = null;
  }
  $('feed').addEventListener('touchstart', function (e) {
    cancelHold();
    if (!touch || mode !== 'edit' || pick || e.touches.length > 1 || gest.busy) return;
    if (e.target.closest('.add, .del, .more')) return;
    var node = e.target.closest('.tile[data-id]');
    if (!node) return;
    hold = { node: node, id: node.dataset.id };
    hold.pressTimer = setTimeout(function () { if (hold) hold.node.classList.add('holding'); }, 150);
    hold.timer = setTimeout(function () {
      if (!hold || gest.moved) { cancelHold(); return; }
      var id = hold.id;
      gest.held = true;                  // the click that follows is not a tap
      cancelHold();
      if (navigator.vibrate) navigator.vibrate(15);
      askMoveDate(id);
    }, HOLD_MS);
  }, { passive: true });
  $('feed').addEventListener('touchmove', function () { if (hold && gest.moved) cancelHold(); }, { passive: true });
  $('feed').addEventListener('touchend', function () {
    if (hold) cancelHold();
    // the finger that held is lifting now: the tap the phone makes from it must not reach the calendar
    if (liftGuard) { liftGuard = false; swallowUntil = Date.now() + 300; }
  }, { passive: true });
  var liftGuard = false, swallowUntil = 0;
  document.addEventListener('click', function (e) {
    if (Date.now() < swallowUntil && e.target.closest && e.target.closest('#movedate')) { swallowUntil = 0; e.stopPropagation(); e.preventDefault(); }
  }, true);
  $('feed').addEventListener('touchcancel', cancelHold, { passive: true });
  $('feed').addEventListener('contextmenu', function (e) { if (touch && e.target.closest('.tile')) e.preventDefault(); });

  var dateFor = null;
  function askMoveDate(id) {
    var t = findTile(id);
    if (!t) return;
    dateFor = id;
    I18N.text($('md-title'), 'Hangi güne taşınsın?');
    $('md-from').textContent = (t.title ? t.title + ' · ' : '') + (parse(t.date) ? tr('şimdi {d}', { d: chip(parse(t.date)) }) : tr('tarihsiz'));
    $('md-date').value = t.date || iso(new Date());
    liftGuard = true;
    $('movedate').hidden = false;
    $('md-date').focus();
  }
  function closeMoveDate() { $('movedate').hidden = true; dateFor = null; }
  $('md-cancel').addEventListener('click', closeMoveDate);
  $('movedate').addEventListener('click', function (e) { if (e.target === $('movedate')) closeMoveDate(); });
  $('md-go').addEventListener('click', function () {
    var v = $('md-date').value, id = dateFor;
    if (!parse(v)) { $('md-date').focus(); return; }
    closeMoveDate();
    moveToDate(id, v);
  });

  function moveToDate(id, date) {
    var from = indexOf(id);
    if (from < 0) return false;
    var t = plan.tiles[from], oldDate = t.date;
    plan.tiles.splice(from, 1);
    // after the last shown tile on or before that day; else before the first shown tile
    var at = -1;
    for (var k = 0; k < plan.tiles.length; k++) {
      var o = plan.tiles[k];
      if (!o.archived && o.date && o.date <= date) at = k + 1;
    }
    if (at < 0) { at = 0; for (k = 0; k < plan.tiles.length; k++) if (!plan.tiles[k].archived) { at = k; break; } }
    plan.tiles.splice(at, 0, t);
    t.date = date;
    if (at === from && date === oldDate) return false;
    if (!persist('Kutu taşındı')) { plan.tiles.splice(at, 1); plan.tiles.splice(from, 0, t); t.date = oldDate; return false; }
    render();
    flash(id);
    toast(tr('Kutu taşındı: {d}.', { d: chip(parse(date)) }), tr('Geri al'), function () {
      var i = indexOf(id);
      if (i < 0) return;
      plan.tiles.splice(i, 1);
      plan.tiles.splice(Math.min(from, plan.tiles.length), 0, t);
      t.date = oldDate;
      if (persist('Geri alındı')) { render(); flash(id); }
    }, 7000);
    return true;
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('movedate').hidden) closeMoveDate(); });

  var dragId = null;
  $('feed').addEventListener('dragstart', function (e) {
    var node = e.target.closest && e.target.closest('.tile[data-id]');
    if (!node || touch) return;
    dragId = node.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(MT, dragId);
    setTimeout(function () { node.classList.add('lifted'); }, 0);
  });
  $('feed').addEventListener('dragover', function (e) {
    if (!moving(e)) return;
    var node = e.target.closest('.tile[data-id], .addend');
    if (!node || node.dataset.id === dragId) { clearLine(); return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    lineAt(node, e.clientX);
  });
  $('feed').addEventListener('drop', function (e) {
    if (!moving(e)) return;
    e.preventDefault();
    e.stopPropagation();
    var node = e.target.closest('.tile[data-id], .addend'), id = e.dataTransfer.getData(MT);
    var spot = node && node.dataset.id !== id ? lineAt(node, e.clientX) : null;
    clearLine();
    if (spot) moveTile(id, spot.id, spot.side);
  });
  document.addEventListener('dragend', function () {
    clearLine();
    document.querySelectorAll('.lifted').forEach(function (n) { n.classList.remove('lifted'); });
    dragId = null;
  });
  // Files dragged in from the computer are not used (media comes from Drive): don't let the browser open them.
  document.addEventListener('dragover', function (e) { if (!ours(e)) e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    if (ours(e)) return;
    e.preventDefault();
    if (moving(e)) return;            // a tile dropped outside the grid: it stays where it was
    toast(tr("Önce dosyayı Drive klasörüne ekle, sonra Kütüphane'den seç."));
  });

  // ---- for the Yedek panel (js/backup.js) ----
  function kindName(t) { return tr(isBlank(t) ? 'Boş' : t.kind === 'carousel' ? 'Carousel' : t.kind === 'reel' ? 'Reel' : 'Gönderi'); }
  function thumb(t) {
    var b = el('span', 'bthumb');
    var im = (t.images || [])[0];
    if (im) b.appendChild(pic(im, 600, ''));
    return b;
  }
  function replace(p, reason) {
    persist('Önceki hali');          // the current plan stays in Geçmiş (skipped when already saved)
    // A restored plan is used exactly as it was: mark it current so the one-time tidy-up (2.4) never runs on it.
    if ((p.version || 1) < Store.VERSION) p.version = Store.VERSION;
    plan = p;
    if (!persist(reason)) return false;
    render();
    return true;
  }

  window.Planner = {
    fill: fill, append: append, tileLabel: tileLabel, DT: DT, toast: toast,
    canAdd: function (id) { var t = findTile(id); return !!t && !t.archived && !isBlank(t); },
    isEmpty: function (id) { var t = findTile(id); return !!t && isBlank(t); },
    plan: function () { return plan; },
    replace: replace,
    archived: function () {
      return plan.tiles.filter(function (t) { return t.archived; })
        .sort(function (a, b) { return (a.date || '9') < (b.date || '9') ? -1 : 1; });
    },
    unarchive: function (id) { unarchive(id); },
    forget: forget,
    thumb: thumb,
    kindName: kindName,
    dayName: function (s) { var d = parse(s); return d ? GUNL[d.getDay()] : ''; },
    weekName: function (id) { var w = weeks().byTile[id]; return w ? 'H' + w.n : ''; },
    shortDate: function (x) { var d = typeof x === 'string' ? parse(x) : x; return d ? d.getDate() + ' ' + AYK[d.getMonth() + 1] : ''; }
  };

  // First open after the update (2.4): keep the old state as a version, then save the tidied plan.
  if (Store.upgradedFrom && window.Backup) {
    try { Backup.snapshot(JSON.parse(Store.upgradedFrom), 'Güncellemeden önce'); } catch (e) { /* ignore */ }
    persist('Başlangıç 12 Kasım; boş son kutu silindi');
  } else if (window.Backup) {
    Backup.snapshot(plan, 'Açılış');
  }

  // Feature 6: another language → new month/day names and labels, redraw the grid
  document.addEventListener('i18n:change', function () {
    names();
    render();
    setMode(mode, true);
    if (!viewer.hidden && vid) { vpicking = false; show(vid, vindex()); }          // Feature 7/9: the open large view too
    if (pick && spot) placeTap(document.querySelector(spot.id ? '.tile[data-id="' + spot.id + '"]' : '.addend'), 0);
  });

  setMode('view', true);
  render();
})();
