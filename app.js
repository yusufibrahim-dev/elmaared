/* app.js — المعرض: مكتبة البلاط، الحاسبة، المعاينة، عرض السعر */
(function () {
  'use strict';

  var LS_KEY = 'elmaared.v1';
  var CURRENCY = 'ج.م';
  var $ = function (id) { return document.getElementById(id); };
  var nf = new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 2 });
  var nf0 = new Intl.NumberFormat('ar-EG-u-nu-latn', { maximumFractionDigits: 0 });

  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : (d === undefined ? 0 : d); }
  function fmt(v) { return nf.format(Math.round(v * 100) / 100); }
  function money(v) { return nf0.format(Math.round(v)) + ' ' + CURRENCY; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  /* ================= الحالة ================= */
  var state = {
    tiles: [],
    settings: { showroom: '', waste: 10, grout: 2, groutColor: '#d8d2c7' },
    quote: { customer: '', lines: [] },
    calc: {
      tileId: null, surface: 'floor', roomW: 400, roomH: 300,
      tileW: 60, tileH: 60, grout: 2, waste: 10, layout: 'straight',
      priceM2: 0, ppb: 0, mpb: 0
    }
  };

  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      var s = JSON.parse(raw);
      if (s.tiles) state.tiles = s.tiles;
      if (s.settings) Object.assign(state.settings, s.settings);
      if (s.quote) { state.quote.customer = s.quote.customer || ''; state.quote.lines = s.quote.lines || []; }
      if (s.calc) Object.assign(state.calc, s.calc);
    } catch (e) { console.warn('load failed', e); }
  }

  var saveTimer = null;
  function save(now) {
    var doSave = function () {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify({
          tiles: state.tiles, settings: state.settings, quote: state.quote, calc: state.calc
        }));
      } catch (e) {
        toast('مساحة التخزين امتلت — امسح بلاطة قديمة وجرب تاني');
        console.warn(e);
      }
    };
    if (now) { clearTimeout(saveTimer); doSave(); return; }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, 250);
  }

  var toastTimer;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ================= التابات ================= */
  var currentView = 'library';
  function showView(name) {
    currentView = name;
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    document.querySelectorAll('.tabbar button').forEach(function (b) { b.classList.toggle('active', b.dataset.view === name); });
    $('fab').style.display = (name === 'library') ? 'grid' : 'none';
    window.scrollTo({ top: 0 });
    if (name === 'preview') drawPreview();
    if (name === 'quote') renderQuote();
  }
  document.querySelectorAll('.tabbar button').forEach(function (b) {
    b.addEventListener('click', function () { showView(b.dataset.view); });
  });

  /* ================= الشيتات ================= */
  function openSheet(id) { $(id).hidden = false; document.body.style.overflow = 'hidden'; }
  function closeSheet(id) { $(id).hidden = true; document.body.style.overflow = ''; }
  document.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () { closeSheet(b.dataset.close); });
  });
  document.querySelectorAll('.sheet').forEach(function (s) {
    s.addEventListener('click', function (e) { if (e.target === s) closeSheet(s.id); });
  });

  /* ================= المكتبة ================= */
  function tileLabel(t) {
    var parts = [];
    if (t.code) parts.push(t.code);
    if (t.brand) parts.push(t.brand);
    return parts.join(' — ') || 'بلاطة بدون اسم';
  }

  function filteredTiles() {
    var q = ($('search').value || '').trim().toLowerCase();
    var list = state.tiles.slice();
    if (q) {
      list = list.filter(function (t) {
        return [t.code, t.brand, t.w + 'x' + t.h, t.w + '×' + t.h].join(' ').toLowerCase().indexOf(q) >= 0;
      });
    }
    var sort = $('sort').value;
    list.sort(function (a, b) {
      if (sort === 'code') return String(a.code || '').localeCompare(String(b.code || ''), 'ar');
      if (sort === 'priceAsc') return num(a.price) - num(b.price);
      if (sort === 'priceDesc') return num(b.price) - num(a.price);
      if (sort === 'size') return (num(b.w) * num(b.h)) - (num(a.w) * num(a.h));
      return (b.created || 0) - (a.created || 0);
    });
    return list;
  }

  function renderLibrary() {
    var list = filteredTiles();
    var grid = $('tileGrid');
    $('libEmpty').hidden = state.tiles.length > 0;
    grid.innerHTML = list.map(function (t) {
      var img = t.thumb || t.img;
      return '<button class="tile" data-id="' + t.id + '">' +
        (img ? '<img class="tileimg" src="' + img + '" alt="">' : '<div class="tileimg ph">بلاطة</div>') +
        '<div class="tilebody">' +
        '<div class="tilecode">' + esc(t.code || 'بدون كود') + '</div>' +
        '<div class="tilebrand">' + esc(t.brand || '—') + '</div>' +
        '<div class="tilemeta"><span class="tilesize">' + fmt(t.w) + '×' + fmt(t.h) + ' سم</span>' +
        '<span class="tileprice">' + (num(t.price) ? fmt(t.price) + ' <small>/م²</small>' : '<small>بدون سعر</small>') + '</span></div>' +
        '</div></button>';
    }).join('');
    grid.querySelectorAll('.tile').forEach(function (el) {
      el.addEventListener('click', function () { openTileSheet(el.dataset.id); });
    });
    $('libMeta').textContent = state.tiles.length
      ? (list.length + ' من ' + state.tiles.length + ' بلاطة')
      : '';
  }

  $('search').addEventListener('input', renderLibrary);
  $('sort').addEventListener('change', renderLibrary);
  $('btnFirstTile').addEventListener('click', function () { openTileSheet(null); });
  $('fab').addEventListener('click', function () { openTileSheet(null); });

  /* ================= شيت البلاطة ================= */
  var editing = null;      // {id?...}
  var pendingImage = null; // dataURL بعد القص
  var pendingThumb = null;

  function openTileSheet(id) {
    var t = id ? state.tiles.filter(function (x) { return x.id === id; })[0] : null;
    editing = t ? JSON.parse(JSON.stringify(t)) : { id: null };
    pendingImage = t ? t.img : null;
    pendingThumb = t ? t.thumb : null;

    $('tileSheetTitle').textContent = t ? 'تعديل البلاطة' : 'بلاطة جديدة';
    $('fBrand').value = t ? (t.brand || '') : '';
    $('fCode').value = t ? (t.code || '') : '';
    $('fW').value = t ? t.w : 60;
    $('fH').value = t ? t.h : 60;
    $('fPrice').value = t ? (t.price || '') : '';
    $('fPpb').value = t ? (t.ppb || '') : '';
    $('fMpb').value = t ? (t.mpb || '') : '';
    $('btnDeleteTile').hidden = !t;
    $('btnUseTile').hidden = !t;
    $('btnRecrop').hidden = !t || !t.img;

    var prev = $('tilePhotoPreview');
    var wrap = $('photoPick');
    if (pendingImage) { prev.src = pendingImage; wrap.classList.add('has'); }
    else { prev.removeAttribute('src'); wrap.classList.remove('has'); }

    syncMpbNote();
    openSheet('tileSheet');
  }

  function tileAreaFrom(w, h) { return (num(w) / 100) * (num(h) / 100); }

  function syncMpbNote() {
    var w = num($('fW').value), h = num($('fH').value), ppb = num($('fPpb').value);
    var manual = num($('fMpb').value);
    if (ppb > 0 && w > 0 && h > 0) {
      var auto = ppb * tileAreaFrom(w, h);
      if (!manual) {
        $('fMpb').value = (Math.round(auto * 100) / 100);
        $('fMpbNote').textContent = 'محسوب من ' + ppb + ' بلاطة × ' + fmt(w) + '×' + fmt(h) + ' سم';
      } else if (Math.abs(manual - auto) / Math.max(auto, 0.0001) > 0.02) {
        $('fMpbNote').textContent = '⚠︎ المكتوب ' + fmt(manual) + ' م² والكرتونة بتحسب ' + fmt(auto) + ' م² — راجع عدد البلاطات.';
      } else {
        $('fMpbNote').textContent = '';
      }
    } else {
      $('fMpbNote').textContent = '';
    }
  }
  ['fW', 'fH', 'fPpb'].forEach(function (id) { $(id).addEventListener('input', syncMpbNote); });
  $('fMpb').addEventListener('input', syncMpbNote);

  $('btnSaveTile').addEventListener('click', function () {
    var w = num($('fW').value), h = num($('fH').value);
    if (!(w > 0) || !(h > 0)) { toast('اكتب مقاس البلاطة'); return; }
    var t = editing && editing.id ? state.tiles.filter(function (x) { return x.id === editing.id; })[0] : null;
    var rec = {
      id: t ? t.id : uid(),
      brand: $('fBrand').value.trim(),
      code: $('fCode').value.trim(),
      w: w, h: h,
      price: num($('fPrice').value),
      ppb: num($('fPpb').value),
      mpb: num($('fMpb').value) || (num($('fPpb').value) ? Math.round(num($('fPpb').value) * tileAreaFrom(w, h) * 100) / 100 : 0),
      img: pendingImage || (t ? t.img : null),
      thumb: pendingThumb || (t ? t.thumb : null),
      created: t ? t.created : Date.now()
    };
    if (!rec.code && !rec.brand) rec.code = 'بلاطة ' + (state.tiles.length + 1);
    if (t) { state.tiles = state.tiles.map(function (x) { return x.id === t.id ? rec : x; }); }
    else { state.tiles.unshift(rec); }
    if (state.calc.tileId === rec.id) applyTileToCalc(rec);
    save(true);
    closeSheet('tileSheet');
    renderLibrary();
    toast(t ? 'تم تعديل البلاطة' : 'تم حفظ البلاطة');
  });

  $('btnUseTile').addEventListener('click', function () {
    if (!editing || !editing.id) return;
    var t = state.tiles.filter(function (x) { return x.id === editing.id; })[0];
    if (!t) return;
    closeSheet('tileSheet');
    applyTileToCalc(t);
    showView('calc');
  });

  $('btnDeleteTile').addEventListener('click', function () {
    if (!editing || !editing.id) return;
    if (!confirm('تحذف البلاطة من المكتبة؟')) return;
    state.tiles = state.tiles.filter(function (x) { return x.id !== editing.id; });
    if (state.calc.tileId === editing.id) state.calc.tileId = null;
    save(true);
    closeSheet('tileSheet');
    renderLibrary();
    toast('تم الحذف');
  });

  /* ================= التصوير والقص ================= */
  var cropState = null;

  $('btnCamera').addEventListener('click', function () { $('camInput').click(); });
  $('btnGallery').addEventListener('click', function () { $('fileInput').click(); });
  $('btnRecrop').addEventListener('click', function () {
    if (pendingImage) startCrop(pendingImage);
  });
  ['fileInput', 'camInput'].forEach(function (id) {
    $(id).addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      Photo.loadImage(f).then(beginCrop).catch(function () { toast('مش قادر أقرا الصورة'); });
    });
  });

  function startCrop(src) {
    Photo.loadImage(src).then(beginCrop).catch(function () { toast('مش قادر أقرا الصورة'); });
  }

  // بيفتح شاشة القص فوراً بمستطيل مبدئي، وبعدين يحاول يلقط الزوايا
  function beginCrop(img) {
    cropState = {
      img: img,
      corners: Photo.insetCorners(img),
      confident: false,
      detecting: true,
      placing: null,
      loupe: null,
      drag: -1
    };
    openCrop();
    setTimeout(function () {
      if (!cropState || cropState.img !== img) return;
      var det = null;
      try { det = Photo.detectQuad(img); } catch (err) { det = null; }
      cropState.detecting = false;
      if (det && det.confident && det.corners && det.corners.length === 4) {
        cropState.corners = det.corners;
        cropState.confident = true;
      }
      updateCropHint();
      drawCrop();
    }, 40);
  }

  function openCrop() {
    openSheet('cropSheet');
    updateCropHint();
    requestAnimationFrame(layoutCrop);
  }

  var CROP_HINT = {
    detecting: 'بيدوّر على البلاطة…',
    found: 'حرّك الزوايا الأربعة على حدود البلاطة',
    manual: 'مش لاقيها — حرّك الزوايا الأربعة على حدود البلاطة',
    place: ['دوس على الزاوية الأولى', 'دوس على الزاوية التانية', 'دوس على الزاوية التالتة', 'دوس على الزاوية الرابعة']
  };

  function updateCropHint() {
    var el = $('cropHint');
    if (!el || !cropState) return;
    var txt;
    if (cropState.placing) txt = CROP_HINT.place[cropState.placing.length] || CROP_HINT.place[3];
    else if (cropState.detecting) txt = CROP_HINT.detecting;
    else if (cropState.confident) txt = CROP_HINT.found;
    else txt = CROP_HINT.manual;
    el.textContent = txt;
    $('btnPlaceCorners').textContent = cropState.placing ? 'إلغاء' : 'حدد الزوايا بإيدك';
    $('btnPlaceCorners').classList.toggle('on', !!cropState.placing);
  }

  var cropView = { scale: 1, ox: 0, oy: 0, w: 0, h: 0 };

  function layoutCrop() {
    if (!cropState) return;
    var img = cropState.img;
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var wrap = document.querySelector('.cropwrap');
    var maxW = wrap.clientWidth - 4;
    var maxH = Math.min(window.innerHeight * 0.52, 500);
    var scale = Math.min(maxW / iw, maxH / ih);
    var cw = Math.round(iw * scale), ch = Math.round(ih * scale);
    var canvas = $('cropCanvas');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    cropView = { scale: scale, dpr: dpr, w: cw, h: ch };
    drawCrop();
  }

  function viewPts() {
    return cropState.corners.map(function (p) {
      return { x: p.x * cropView.scale, y: p.y * cropView.scale };
    });
  }

  function drawCrop() {
    if (!cropState) return;
    var canvas = $('cropCanvas');
    var g = Photo.ctx2d(canvas);
    var dpr = cropView.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cropView.w, cropView.h);
    g.drawImage(cropState.img, 0, 0, cropView.w, cropView.h);

    var pts = viewPts();
    var placing = cropState.placing;

    if (placing) {
      // خطوط الزوايا اللي اتحددت لحد دلوقتي
      if (placing.length) {
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (var a = 1; a < placing.length; a++) g.lineTo(pts[a].x, pts[a].y);
        g.strokeStyle = '#f2c979';
        g.lineWidth = 2;
        g.setLineDash([6, 5]);
        g.stroke();
        g.setLineDash([]);
      }
    } else {
      // تعتيم برّا المضلع
      g.save();
      g.beginPath();
      g.rect(0, 0, cropView.w, cropView.h);
      g.moveTo(pts[0].x, pts[0].y);
      for (var i = 1; i < 4; i++) g.lineTo(pts[i].x, pts[i].y);
      g.closePath();
      g.fillStyle = 'rgba(12,10,8,.55)';
      g.fill('evenodd');
      g.restore();

      // الخط
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (var j = 1; j < 4; j++) g.lineTo(pts[j].x, pts[j].y);
      g.closePath();
      g.strokeStyle = '#f2c979';
      g.lineWidth = 2;
      g.stroke();
    }

    // المقابض
    pts.forEach(function (p, k) {
      var done = placing ? k < placing.length : true;
      g.beginPath();
      g.arc(p.x, p.y, done ? 14 : 11, 0, Math.PI * 2);
      g.fillStyle = done ? 'rgba(242,201,121,.22)' : 'rgba(255,255,255,.10)';
      g.fill();
      g.beginPath();
      g.arc(p.x, p.y, done ? 9 : 7, 0, Math.PI * 2);
      g.fillStyle = done ? '#f7e6c0' : 'rgba(247,230,192,.45)';
      g.fill();
      g.strokeStyle = '#8f6420';
      g.lineWidth = 2;
      g.stroke();
      if (done) {
        g.fillStyle = '#3b2f18';
        g.font = 'bold 11px system-ui';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(k + 1), p.x, p.y);
      }
    });

    if (cropState.loupe) drawLoupe(g, cropState.loupe);
  }

  // عدسة مكبّرة تحت الصباع عشان يظبط الزاوية على حدّ باهت
  function drawLoupe(g, at) {
    var R = 44, zoom = 3.2;
    var cx = Math.max(R + 6, Math.min(cropView.w - R - 6, at.x));
    var cy = at.y > cropView.h * 0.45 ? R + 10 : cropView.h - R - 10;
    var ix = at.x / cropView.scale, iy = at.y / cropView.scale;
    var half = R / cropView.scale / zoom;
    g.save();
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.closePath();
    g.clip();
    g.fillStyle = '#241f19';
    g.fillRect(cx - R, cy - R, R * 2, R * 2);
    g.drawImage(cropState.img, ix - half, iy - half, half * 2, half * 2, cx - R, cy - R, R * 2, R * 2);
    g.restore();
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.strokeStyle = '#f7e6c0';
    g.lineWidth = 2;
    g.stroke();
    g.beginPath();
    g.moveTo(cx - 9, cy); g.lineTo(cx + 9, cy);
    g.moveTo(cx, cy - 9); g.lineTo(cx, cy + 9);
    g.strokeStyle = 'rgba(247,230,192,.9)';
    g.lineWidth = 1.5;
    g.stroke();
  }

  function nearestHandle(x, y) {
    var pts = viewPts();
    var best = -1, bd = 1e9;
    pts.forEach(function (p, i) {
      var d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = i; }
    });
    return bd < 52 ? best : -1;
  }

  function canvasPoint(e) {
    var r = $('cropCanvas').getBoundingClientRect();
    var t = e.touches ? e.touches[0] : (e.changedTouches ? e.changedTouches[0] : e);
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  }

  function clampToImage(p) {
    var iw = cropState.img.naturalWidth || cropState.img.width;
    var ih = cropState.img.naturalHeight || cropState.img.height;
    return {
      x: Math.max(0, Math.min(iw, p.x / cropView.scale)),
      y: Math.max(0, Math.min(ih, p.y / cropView.scale))
    };
  }

  function onDown(e) {
    if (!cropState) return;
    var p = canvasPoint(e);

    if (cropState.placing) {
      e.preventDefault();
      cropState.corners[cropState.placing.length] = clampToImage(p);
      cropState.placing.push({ x: p.x, y: p.y });
      cropState.loupe = p;
      if (cropState.placing.length === 4) {
        cropState.placing = null;
        cropState.confident = false;
        cropState.loupe = null;
        toast('ظبطت الزوايا — دوس قصّ وظبّط');
      }
      updateCropHint();
      drawCrop();
      return;
    }

    cropState.drag = nearestHandle(p.x, p.y);
    if (cropState.drag >= 0) {
      e.preventDefault();
      cropState.loupe = p;
      drawCrop();
    }
  }

  function onMove(e) {
    if (!cropState || cropState.placing || cropState.drag < 0) return;
    e.preventDefault();
    var p = canvasPoint(e);
    cropState.corners[cropState.drag] = clampToImage(p);
    cropState.loupe = p;
    drawCrop();
  }

  function onUp() {
    if (!cropState) return;
    if (cropState.drag >= 0) {
      cropState.drag = -1;
      cropState.loupe = null;
      cropState.confident = false;
      updateCropHint();
      drawCrop();
    }
  }

  var cc = $('cropCanvas');
  cc.addEventListener('mousedown', onDown);
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  cc.addEventListener('touchstart', onDown, { passive: false });
  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('touchend', onUp);

  $('btnAutoDetect').addEventListener('click', function () {
    if (!cropState) return;
    cropState.placing = null;
    cropState.detecting = true;
    updateCropHint();
    var img = cropState.img;
    setTimeout(function () {
      if (!cropState || cropState.img !== img) return;
      var det = null;
      try { det = Photo.detectQuad(img); } catch (err) { det = null; }
      cropState.detecting = false;
      if (det && det.confident) {
        cropState.corners = det.corners;
        cropState.confident = true;
        toast('لقيت الزوايا');
      } else {
        toast('مش لاقيها — حرّك الزوايا بإيدك');
      }
      updateCropHint();
      drawCrop();
    }, 30);
  });

  // تحديد الزوايا بإيده بالترتيب
  $('btnPlaceCorners').addEventListener('click', function () {
    if (!cropState) return;
    if (cropState.placing) {
      cropState.placing = null;
      cropState.loupe = null;
      updateCropHint();
      drawCrop();
      return;
    }
    cropState.placing = [];
    cropState.confident = false;
    cropState.detecting = false;
    updateCropHint();
    drawCrop();
  });

  $('btnApplyCrop').addEventListener('click', function () {
    if (!cropState) return;
    if (cropState.placing && cropState.placing.length) {
      toast('كمّل الأربع زوايا الأول');
      return;
    }
    var btn = this;
    btn.disabled = true;
    btn.textContent = 'بيظبّط…';
    setTimeout(function () {
      try {
        var flat = Photo.rectify(cropState.img, cropState.corners, 900);
        Photo.normalize(flat);
        pendingImage = Photo.toDataURL(flat, 0.86);
        pendingThumb = Photo.thumb(flat, 240);
        $('tilePhotoPreview').src = pendingImage;
        $('photoPick').classList.add('has');
        $('btnRecrop').hidden = false;
        closeSheet('cropSheet');
        toast('تم قص البلاطة وتظبيط الصورة');
      } catch (err) {
        console.error(err);
        toast('حصلت مشكلة في القص، جرب تاني');
      }
      btn.disabled = false;
      btn.textContent = 'قصّ وظبّط';
    }, 30);
  });

  /* ================= الحاسبة ================= */
  var CALC_FIELDS = { roomW: 'roomW', roomH: 'roomH', tileW: 'tileW', tileH: 'tileH', grout: 'grout', waste: 'waste', priceM2: 'priceM2', ppb: 'ppb', mpb: 'mpb' };

  function fillCalcForm() {
    var c = state.calc;
    $('roomW').value = c.roomW; $('roomH').value = c.roomH;
    $('tileW').value = c.tileW; $('tileH').value = c.tileH;
    $('grout').value = c.grout; $('waste').value = c.waste;
    $('priceM2').value = c.priceM2 || ''; $('ppb').value = c.ppb || ''; $('mpb').value = c.mpb || '';
    $('layout').value = c.layout;
    document.querySelectorAll('#surfaceSeg button').forEach(function (b) {
      b.classList.toggle('active', b.dataset.surface === c.surface);
    });
    renderCalcPick();
  }

  function renderCalcPick() {
    var t = state.tiles.filter(function (x) { return x.id === state.calc.tileId; })[0];
    var thumb = $('calcThumb');
    if (t) {
      thumb.innerHTML = (t.thumb || t.img) ? '<img src="' + (t.thumb || t.img) + '" alt="">' : '';
      $('calcName').textContent = tileLabel(t);
      $('calcSub').textContent = fmt(t.w) + '×' + fmt(t.h) + ' سم · ' + (num(t.price) ? fmt(t.price) + ' ' + CURRENCY + '/م²' : 'بدون سعر');
    } else {
      thumb.innerHTML = '';
      $('calcName').textContent = 'بلاطة يدوية';
      $('calcSub').textContent = 'اكتب المقاس والسعر بإيدك';
    }
  }

  function applyTileToCalc(t) {
    getTileImage(t);
    state.calc.tileId = t.id;
    state.calc.tileW = t.w; state.calc.tileH = t.h;
    state.calc.priceM2 = t.price || 0;
    state.calc.ppb = t.ppb || 0;
    state.calc.mpb = t.mpb || (t.ppb ? Math.round(t.ppb * tileAreaFrom(t.w, t.h) * 100) / 100 : 0);
    fillCalcForm();
    compute();
  }

  function readCalcForm() {
    var c = state.calc;
    Object.keys(CALC_FIELDS).forEach(function (id) { c[id] = num($(id).value); });
    c.layout = $('layout').value;
    return c;
  }

  // الحساب الأساسي
  function computeFor(o) {
    var area = (o.roomW / 100) * (o.roomH / 100);
    var tileArea = (o.tileW / 100) * (o.tileH / 100);
    var out = { area: area, tileArea: tileArea, pieces: 0, boxes: 0, m2: 0, cost: 0, conflict: false, wasteArea: 0 };
    if (!(area > 0) || !(tileArea > 0)) return out;
    out.wasteArea = area * (1 + num(o.waste) / 100);
    out.pieces = Math.ceil(out.wasteArea / tileArea - 1e-9);

    var mpb = num(o.mpb);
    var autoMpb = o.ppb > 0 ? o.ppb * tileArea : 0;
    if (mpb > 0 && autoMpb > 0 && Math.abs(mpb - autoMpb) / autoMpb > 0.02) out.conflict = true;

    if (o.ppb > 0) {
      out.boxes = Math.ceil(out.pieces / o.ppb - 1e-9);
      var useMpb = out.conflict ? 0 : (mpb > 0 ? mpb : autoMpb);
      out.m2 = useMpb > 0 ? Math.round(out.boxes * useMpb * 100) / 100 : 0;
    } else if (mpb > 0) {
      out.boxes = Math.ceil(out.wasteArea / mpb - 1e-9);
      out.m2 = Math.round(out.boxes * mpb * 100) / 100;
    } else {
      out.m2 = Math.round(out.wasteArea * 100) / 100;
    }
    out.cost = out.conflict ? 0 : out.m2 * num(o.priceM2);
    return out;
  }

  var lastCalc = null;

  function compute() {
    var c = readCalcForm();
    var r = computeFor(c);
    lastCalc = r;

    $('rPieces').textContent = r.pieces ? nf0.format(r.pieces) : '—';
    $('rBoxes').textContent = r.boxes ? nf0.format(r.boxes) : '—';
    $('rM2').textContent = r.m2 ? fmt(r.m2) : '—';
    $('rCost').textContent = (r.cost && !r.conflict) ? money(r.cost) : (r.conflict ? '—' : '—');

    var warn = $('priceWarn');
    if (r.conflict) {
      warn.hidden = false;
      warn.textContent = 'بيانات الكرتونة متضاربة: عدد البلاطات × مساحة البلاطة ≠ متر الكرتونة. صحّح الرقمين قبل حساب السعر.';
    } else if (c.priceM2 <= 0) {
      warn.hidden = false;
      warn.textContent = 'اكتب سعر المتر عشان يطلع الإجمالي.';
    } else {
      warn.hidden = true;
    }

    // ملاحظة الرسمة
    var note = $('layoutNote');
    if (c.layout === 'herringbone') {
      var ratio = c.tileW / c.tileH;
      if (Math.abs(ratio - 2) > 0.25) {
        note.hidden = false;
        note.textContent = 'الهيرنجبون محتاج بلاطة بنسبة 2:1 (زي 60×30). بالمعاينة هنرسمها متعاشر.';
      } else { note.hidden = true; }
    } else if (c.layout === 'diagonal') {
      note.hidden = false;
      note.textContent = 'القطري بياخد هالك أكتر — 15% أنسب.';
    } else { note.hidden = true; }

    $('btnPreview').disabled = !(r.pieces > 0);
    $('btnAddQuote').disabled = !(r.pieces > 0);
    save();
    if (currentView === 'preview') drawPreview();
  }

  Object.keys(CALC_FIELDS).forEach(function (id) {
    $(id).addEventListener('input', function () {
      if (id === 'tileW' || id === 'tileH' || id === 'ppb') {
        var c = readCalcForm();
        if (c.ppb > 0) {
          var auto = c.ppb * tileAreaFrom(c.tileW, c.tileH);
          $('mpb').value = Math.round(auto * 100) / 100;
        }
      }
      compute();
    });
  });
  $('layout').addEventListener('change', compute);
  document.querySelectorAll('#surfaceSeg button').forEach(function (b) {
    b.addEventListener('click', function () {
      state.calc.surface = b.dataset.surface;
      document.querySelectorAll('#surfaceSeg button').forEach(function (x) { x.classList.toggle('active', x === b); });
      compute();
    });
  });

  $('btnPickTile').addEventListener('click', function () {
    var list = $('pickList');
    if (!state.tiles.length) {
      $('pickEmpty').hidden = false;
      list.innerHTML = '';
    } else {
      $('pickEmpty').hidden = true;
      list.innerHTML = state.tiles.map(function (t) {
        return '<button class="pickrow' + (t.id === state.calc.tileId ? ' sel' : '') + '" data-id="' + t.id + '">' +
          '<div class="qthumb">' + ((t.thumb || t.img) ? '<img src="' + (t.thumb || t.img) + '" alt="">' : '') + '</div>' +
          '<div class="qmain"><div class="qtitle">' + esc(tileLabel(t)) + '</div>' +
          '<div class="qsub">' + fmt(t.w) + '×' + fmt(t.h) + ' سم · ' + (num(t.price) ? fmt(t.price) + ' ' + CURRENCY + '/م²' : 'بدون سعر') + '</div></div></button>';
      }).join('');
      list.querySelectorAll('.pickrow').forEach(function (el) {
        el.addEventListener('click', function () {
          var t = state.tiles.filter(function (x) { return x.id === el.dataset.id; })[0];
          if (t) { applyTileToCalc(t); closeSheet('pickSheet'); }
        });
      });
    }
    openSheet('pickSheet');
  });

  /* ================= المعاينة ================= */
  function effectiveLayout(layout, tw, th) {
    if (layout === 'herringbone') {
      var ratio = tw / th;
      if (!(th > 0) || Math.abs(ratio - 2) > 0.25) return 'running';
    }
    return layout;
  }

  function layoutRects(layout, roomW, roomH, tw, th, g) {
    var out = [], i, j;
    if (layout === 'herringbone') {
      var ratio = tw / th;
      if (Math.abs(ratio - 2) > 0.25) layout = 'running';
      else {
        var a = tw, b = th, ap = a + g, bp = b + g;
        var rows = Math.ceil(roomH / (2 * bp)) + 2;
        var cols = Math.ceil(roomW / (3 * bp)) + 2;
        for (j = -2; j <= rows; j++) {
          for (i = -2; i <= cols; i++) {
            // كل صف بينزل نص بلاطة لليمين = السلّم المميز للهيرنجبون
            var x0 = i * 3 * bp + j * bp, y0 = j * 2 * bp;
            out.push({ x: x0, y: y0, w: a, h: b });
            out.push({ x: x0, y: y0 + bp, w: a, h: b });
            out.push({ x: x0 + 2 * bp, y: y0, w: b, h: a });
          }
        }
        return out;
      }
    }
    if (layout === 'diagonal') {
      var D = Math.sqrt(roomW * roomW + roomH * roomH) / 2;
      var px = tw + g, py = th + g;
      var n = Math.ceil(D / px) + 2, m = Math.ceil(D / py) + 2;
      for (j = -m; j <= m; j++) for (i = -n; i <= n; i++) out.push({ x: i * px, y: j * py, w: tw, h: th });
      return out;
    }
    var pitchX = tw + g, pitchY = th + g;
    var cols2 = Math.ceil(roomW / pitchX) + 1, rows2 = Math.ceil(roomH / pitchY) + 1;
    for (j = -1; j <= rows2; j++) {
      for (i = -1; i <= cols2; i++) {
        var off = (layout === 'running' && Math.abs(j % 2) === 1) ? tw / 2 : 0;
        out.push({ x: i * pitchX + off, y: j * pitchY, w: tw, h: th });
      }
    }
    return out;
  }

  var pvImageCache = {};

  function getTileImage(tile) {
    if (!tile || !tile.img) return Promise.resolve(null);
    if (pvImageCache[tile.id]) return Promise.resolve(pvImageCache[tile.id]);
    return Photo.loadImage(tile.img).then(function (img) { pvImageCache[tile.id] = img; return img; });
  }

  function drawPreview() {
    var c = state.calc;
    var canvas = $('pvCanvas');
    var empty = $('pvEmpty');
    var t = state.tiles.filter(function (x) { return x.id === c.tileId; })[0];
    var roomW = num(c.roomW), roomH = num(c.roomH);

    if (!(roomW > 0) || !(roomH > 0)) { empty.hidden = false; return; }

    var cssW = canvas.parentElement.clientWidth || 340;
    var ratio = roomH / roomW;
    var cssH = Math.round(cssW * Math.min(1.9, Math.max(0.5, ratio)));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    var g = Photo.ctx2d(canvas);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cssW, cssH);

    var s = Math.min(cssW / roomW, cssH / roomH);
    var ox = (cssW - roomW * s) / 2, oy = (cssH - roomH * s) / 2;

    g.fillStyle = state.settings.groutColor || '#d8d2c7';
    g.fillRect(ox, oy, roomW * s, roomH * s);

    var gcm = num(c.grout) / 10; // مم -> سم
    var layout = effectiveLayout(c.layout, num(c.tileW), num(c.tileH));
    var rects = layoutRects(layout, roomW, roomH, num(c.tileW), num(c.tileH), gcm);

    var draw = function (img) {
      g.save();
      g.beginPath();
      g.rect(ox, oy, roomW * s, roomH * s);
      g.clip();

      var rotated = layout === 'diagonal';
      if (rotated) {
        g.translate(ox + roomW * s / 2, oy + roomH * s / 2);
        g.rotate(Math.PI / 4);
      }
      var baseX = rotated ? 0 : ox, baseY = rotated ? 0 : oy;

      var tw = num(c.tileW), th = num(c.tileH);
      var gapPx = Math.max(1, gcm * s); // الفاصل يبان دايمًا على الشاشة
      for (var i = 0; i < rects.length; i++) {
        var r = rects[i];
        var x = baseX + r.x * s + gapPx / 2, y = baseY + r.y * s + gapPx / 2;
        var w = r.w * s - gapPx, h = r.h * s - gapPx;
        if (w <= 0 || h <= 0) continue;
        if (!rotated && (x > cssW + 20 || y > cssH + 20 || x + w < -20 || y + h < -20)) continue;
        if (img) {
          // cover crop من صورة البلاطة على مستطيل البلاطة
          var ia = img.naturalWidth / img.naturalHeight;
          var ra = r.w / r.h;
          var sx, sy, sw2, sh2;
          if (ia > ra) { sh2 = img.naturalHeight; sw2 = sh2 * ra; sx = (img.naturalWidth - sw2) / 2; sy = 0; }
          else { sw2 = img.naturalWidth; sh2 = sw2 / ra; sx = 0; sy = (img.naturalHeight - sh2) / 2; }
          g.drawImage(img, sx, sy, sw2, sh2, x, y, w, h);
        } else {
          g.fillStyle = '#cfc4b2';
          g.fillRect(x, y, w, h);
        }
        // اختلاف خفيف بين البلاطات (واقعية)
        var seed = (Math.abs((r.x * 13.37 + r.y * 7.91)) % 1);
        var shade = (seed - 0.5) * 0.09;
        if (shade > 0) { g.fillStyle = 'rgba(255,255,255,' + shade.toFixed(3) + ')'; g.fillRect(x, y, w, h); }
        else { g.fillStyle = 'rgba(60,48,30,' + Math.abs(shade).toFixed(3) + ')'; g.fillRect(x, y, w, h); }
        // حواف مشطوفة: لمعة من فوق وظل من تحت
        if (w > 3 && h > 3) {
          g.fillStyle = 'rgba(255,255,255,.17)';
          g.fillRect(x, y, w, 1); g.fillRect(x, y, 1, h);
          g.fillStyle = 'rgba(0,0,0,.13)';
          g.fillRect(x, y + h - 1, w, 1); g.fillRect(x + w - 1, y, 1, h);
        }
      }
      g.restore();

      // إضاءة المكان: ضوء من أعلى + ظل خفيف
      g.save();
      g.beginPath(); g.rect(ox, oy, roomW * s, roomH * s); g.clip();
      var lg = g.createLinearGradient(ox, oy, ox + roomW * s * 0.6, oy + roomH * s);
      lg.addColorStop(0, 'rgba(255,250,235,.12)');
      lg.addColorStop(0.45, 'rgba(255,255,255,0)');
      lg.addColorStop(1, 'rgba(30,24,14,.13)');
      g.fillStyle = lg;
      g.fillRect(ox, oy, roomW * s, roomH * s);
      g.restore();

      // حد المكان
      g.strokeStyle = 'rgba(30,24,14,.35)';
      g.lineWidth = 1;
      g.strokeRect(ox + .5, oy + .5, roomW * s - 1, roomH * s - 1);
      empty.hidden = true;
    };

    draw(null);
    if (t) {
      getTileImage(t).then(function (img) { if (img) draw(img); }).catch(function () {});
    }

    // الأرقام تحت
    var r = computeFor(c);
    $('pvTitle').textContent = t ? tileLabel(t) : 'بدون بلاطة مختارة';
    $('pvSub').textContent = (c.surface === 'wall' ? 'حيطة ' : 'أرضية ') + fmt(roomW) + '×' + fmt(roomH) + ' سم · ' +
      fmt(num(c.tileW)) + '×' + fmt(num(c.tileH)) + ' سم · ' + layoutName(layout) +
      (layout !== c.layout ? ' (البلاطة دي مش 2:1)' : '');
    $('pvArea').textContent = fmt(r.area) + ' م²';
    $('pvPieces').textContent = r.pieces ? nf0.format(r.pieces) : '—';
    $('pvSize').textContent = fmt(num(c.tileW)) + '×' + fmt(num(c.tileH));
    $('pvLayout').value = c.layout;
  }

  function layoutName(l) {
    return ({ straight: 'مستقيم', running: 'متعاشر', herringbone: 'هيرنجبون', diagonal: 'قطري' })[l] || l;
  }

  $('pvLayout').addEventListener('change', function () {
    state.calc.layout = $('pvLayout').value;
    $('layout').value = state.calc.layout;
    save();
    drawPreview();
    compute();
  });

  $('btnPreview').addEventListener('click', function () { showView('preview'); });

  var resizeTimer;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (currentView === 'preview') drawPreview();
      if (!$('cropSheet').hidden) layoutCrop();
    }, 200);
  });

  /* ================= عرض السعر ================= */
  function quoteTotals() {
    var m2 = 0, total = 0;
    state.quote.lines.forEach(function (l) { m2 += num(l.m2); total += num(l.cost); });
    return { m2: m2, total: total };
  }

  function renderQuote() {
    $('qCustomer').value = state.quote.customer || '';
    $('qShowroom').value = state.settings.showroom || '';
    var lines = state.quote.lines;
    $('quoteEmpty').hidden = lines.length > 0;
    $('quoteTotalCard').hidden = lines.length === 0;

    $('quoteLines').innerHTML = lines.map(function (l) {
      var t = state.tiles.filter(function (x) { return x.id === l.tileId; })[0];
      var thumb = t ? (t.thumb || t.img) : null;
      return '<div class="qitem">' +
        '<div class="qthumb">' + (thumb ? '<img src="' + thumb + '" alt="">' : '') + '</div>' +
        '<div class="qmain"><div class="qtitle">' + esc(l.name) + '</div>' +
        '<div class="qsub">' + esc(l.spec) + '</div></div>' +
        '<div class="qright"><b>' + money(l.cost) + '</b>' +
        '<span class="qsub">' + nf0.format(l.boxes) + ' كرتونة · ' + fmt(l.m2) + ' م²</span></div>' +
        '<button class="qdel" data-del="' + l.id + '" aria-label="حذف">✕</button>' +
        '</div>';
    }).join('');

    $('quoteLines').querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.quote.lines = state.quote.lines.filter(function (l) { return l.id !== b.dataset.del; });
        save(true); renderQuote();
      });
    });

    var tot = quoteTotals();
    $('qM2').textContent = fmt(tot.m2) + ' م²';
    $('qTotal').textContent = money(tot.total);
  }

  $('qCustomer').addEventListener('input', function () { state.quote.customer = this.value; save(); });
  $('qShowroom').addEventListener('input', function () {
    state.settings.showroom = this.value;
    save();
  });

  $('btnAddQuote').addEventListener('click', function () {
    var c = readCalcForm();
    var r = computeFor(c);
    if (!(r.pieces > 0)) { toast('احسب الأول'); return; }
    if (r.conflict) { toast('صحّح بيانات الكرتونة الأول'); return; }
    var t = state.tiles.filter(function (x) { return x.id === c.tileId; })[0];
    var name = t ? tileLabel(t) : ('بلاطة ' + fmt(c.tileW) + '×' + fmt(c.tileH));
    var spec = fmt(c.roomW) + '×' + fmt(c.roomH) + ' سم ' + (c.surface === 'wall' ? 'حيطة' : 'أرضية') +
      ' · ' + layoutName(c.layout) + ' · هالك ' + fmt(c.waste) + '%' +
      ' · ' + fmt(c.tileW) + '×' + fmt(c.tileH) + ' سم' +
      (c.priceM2 ? ' · ' + fmt(c.priceM2) + ' ' + CURRENCY + '/م²' : '');
    state.quote.lines.push({
      id: uid(), tileId: t ? t.id : null, name: name, spec: spec,
      pieces: r.pieces, boxes: r.boxes, m2: r.m2, price: c.priceM2, cost: r.cost
    });
    save(true);
    renderQuote();
    showView('quote');
    toast('اتضاف لعرض السعر');
  });

  function quoteText() {
    var tot = quoteTotals();
    var lines = [];
    var showroom = state.settings.showroom || '';
    var d = new Date();
    var dateStr = d.toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' });
    if (showroom) lines.push(showroom);
    lines.push('عرض سعر — ' + dateStr);
    if (state.quote.customer) lines.push('الزبون: ' + state.quote.customer);
    lines.push('');
    state.quote.lines.forEach(function (l, i) {
      lines.push((i + 1) + ') ' + l.name);
      lines.push('   ' + l.spec);
      lines.push('   ' + nf0.format(l.boxes) + ' كرتونة (' + fmt(l.m2) + ' م²) = ' + money(l.cost));
    });
    lines.push('');
    lines.push('إجمالي الأمتار: ' + fmt(tot.m2) + ' م²');
    lines.push('الإجمالي: ' + money(tot.total));
    lines.push('');
    lines.push('الأسعار سارية حسب المتوفر وقت الطلب.');
    return lines.join('\n');
  }

  $('btnShare').addEventListener('click', function () {
    if (!state.quote.lines.length) { toast('مفيش بنود'); return; }
    var text = quoteText();
    if (navigator.share) {
      navigator.share({ title: 'عرض سعر', text: text }).catch(function () {});
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(function () { toast('اتنسخ العرض — الصقه في واتساب'); })
        .catch(function () { fallbackCopy(text); });
    } else { fallbackCopy(text); }
  });

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('اتنسخ العرض'); } catch (e) { toast('مش قادر أنسخ'); }
    document.body.removeChild(ta);
  }

  $('btnPrint').addEventListener('click', function () {
    if (!state.quote.lines.length) { toast('مفيش بنود'); return; }
    window.print();
  });

  /* ================= الإعدادات ================= */
  $('btnSettings').addEventListener('click', function () {
    $('sShowroom').value = state.settings.showroom || '';
    $('sWaste').value = state.settings.waste;
    $('sGrout').value = state.settings.grout;
    $('sGroutColor').value = state.settings.groutColor;
    openSheet('settingsSheet');
  });

  $('btnSaveSettings').addEventListener('click', function () {
    state.settings.showroom = $('sShowroom').value.trim();
    state.settings.waste = num($('sWaste').value, 10);
    state.settings.grout = num($('sGrout').value, 2);
    state.settings.groutColor = $('sGroutColor').value;
    if (!num($('waste').value)) $('waste').value = state.settings.waste;
    save(true);
    closeSheet('settingsSheet');
    renderQuote();
    if (currentView === 'preview') drawPreview();
    toast('اتحفظت الإعدادات');
  });

  $('btnBackup').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify({ tiles: state.tiles, settings: state.settings, quote: state.quote }, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'elmaared-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  });

  $('btnRestore').addEventListener('click', function () { $('restoreInput').click(); });
  $('restoreInput').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var d = JSON.parse(fr.result);
        if (d.tiles) state.tiles = d.tiles;
        if (d.settings) Object.assign(state.settings, d.settings);
        if (d.quote) state.quote = d.quote;
        save(true);
        renderLibrary(); renderQuote(); fillCalcForm(); compute();
        toast('تم الاسترجاع');
        closeSheet('settingsSheet');
      } catch (err) { toast('الملف مش سليم'); }
    };
    fr.readAsText(f);
  });

  /* ================= الإقلاع ================= */
  load();
  renderLibrary();
  fillCalcForm();
  compute();
  renderQuote();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function (e) { console.warn('SW', e); });
    });
  }

  // للاختبار الآلي
  window.__elmaared = {
    state: state, computeFor: computeFor, layoutRects: layoutRects, effectiveLayout: effectiveLayout,
    drawPreview: drawPreview, save: function () { save(true); }, renderLibrary: renderLibrary
  };
})();
