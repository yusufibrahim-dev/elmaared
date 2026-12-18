/* photo.js — قص البلاطة وتظبيط الصورة (بدون أي مكتبات) */
(function (global) {
  'use strict';

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }

  function ctx2d(canvas) {
    return canvas.getContext('2d', { willReadFrequently: true });
  }

  // يحمّل الصورة مع احترام اتجاه EXIF
  function loadImage(fileOrUrl) {
    return new Promise(function (resolve, reject) {
      if (typeof fileOrUrl === 'string') {
        var im = new Image();
        im.onload = function () { resolve(im); };
        im.onerror = reject;
        im.src = fileOrUrl;
        return;
      }
      var url = URL.createObjectURL(fileOrUrl);
      var img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight;
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function (e) { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }

  // يصغّر الصورة لكانفس بحد أقصى للضلع
  function fitCanvas(img, maxSide) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var s = Math.min(1, maxSide / Math.max(w, h));
    var c = makeCanvas(w * s, h * s);
    var g = ctx2d(c);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  function otsu(values) {
    var n = values.length, hist = new Array(256).fill(0), max = 0, i;
    for (i = 0; i < n; i++) if (values[i] > max) max = values[i];
    if (max <= 0) return 0;
    for (i = 0; i < n; i++) hist[Math.min(255, Math.round(values[i] / max * 255))]++;
    var total = n, sum = 0;
    for (i = 0; i < 256; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, best = 0, bestVar = -1;
    for (i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      var wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      var mB = sumB / wB, mF = (sum - sumB) / wF;
      var between = wB * wF * (mB - mF) * (mB - mF);
      if (between > bestVar) { bestVar = between; best = i; }
    }
    return best / 255 * max;
  }

  // أكبر مكوّن متصل في الماسك
  function largestComponent(mask, w, h) {
    var seen = new Uint8Array(w * h), best = null, bestSize = 0;
    var stack = new Int32Array(w * h);
    for (var start = 0; start < w * h; start++) {
      if (!mask[start] || seen[start]) continue;
      var sp = 0, size = 0;
      stack[sp++] = start; seen[start] = 1;
      var pts = [];
      while (sp) {
        var p = stack[--sp]; size++;
        pts.push(p);
        var x = p % w, y = (p - x) / w;
        if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[sp++] = p - 1; }
        if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[sp++] = p + 1; }
        if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[sp++] = p - w; }
        if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[sp++] = p + w; }
      }
      if (size > bestSize) { bestSize = size; best = pts; }
    }
    return { pts: best || [], size: bestSize };
  }

  // يلقط أربع زوايا البلاطة تقريبياً
  function detectCorners(img) {
    var small = fitCanvas(img, 280);
    var w = small.width, h = small.height;
    var data = ctx2d(small).getImageData(0, 0, w, h).data;
    var i, x, y;

    // لون الخلفية من الإطار الخارجي
    var ring = [], bw = Math.max(2, Math.round(Math.min(w, h) * 0.07));
    for (y = 0; y < h; y += 1) {
      for (x = 0; x < w; x += 1) {
        if (x < bw || y < bw || x >= w - bw || y >= h - bw) {
          i = (y * w + x) * 4;
          ring.push([data[i], data[i + 1], data[i + 2]]);
        }
      }
    }
    var med = [0, 1, 2].map(function (k) {
      var a = ring.map(function (p) { return p[k]; }).sort(function (p, q) { return p - q; });
      return a[Math.floor(a.length / 2)] || 0;
    });

    var dist = new Float32Array(w * h);
    for (var p = 0; p < w * h; p++) {
      i = p * 4;
      var dr = data[i] - med[0], dg = data[i + 1] - med[1], db = data[i + 2] - med[2];
      dist[p] = Math.sqrt(dr * dr + dg * dg + db * db);
    }
    var thr = otsu(dist);
    var mask = new Uint8Array(w * h);
    for (p = 0; p < w * h; p++) mask[p] = dist[p] > thr ? 1 : 0;

    var comp = largestComponent(mask, w, h);
    var inset = function () {
      var mx = w * 0.1, my = h * 0.1;
      return [{ x: mx, y: my }, { x: w - mx, y: my }, { x: w - mx, y: h - my }, { x: mx, y: h - my }];
    };
    if (comp.size < w * h * 0.12 || comp.size > w * h * 0.995) return scalePts(inset(), w, h, img);

    // المركز
    var cx = 0, cy = 0;
    for (var q = 0; q < comp.pts.length; q++) { cx += comp.pts[q] % w; cy += (comp.pts[q] - comp.pts[q] % w) / w; }
    cx /= comp.pts.length; cy /= comp.pts.length;

    // أبعد نقطة في كل ربع اتجاه
    var sectors = [[-Math.PI * 0.75, -Math.PI * 0.25], [-Math.PI * 0.25, Math.PI * 0.25],
                   [Math.PI * 0.25, Math.PI * 0.75], [Math.PI * 0.75, Math.PI * 1.25]];
    var corners = sectors.map(function (s) {
      var bestP = null, bestD = -1;
      for (var k = 0; k < comp.pts.length; k++) {
        var pp = comp.pts[k], px = pp % w, py = (pp - px) / w;
        var ang = Math.atan2(py - cy, px - cx);
        if (ang < s[0] || ang >= s[1]) continue;
        var dd = (px - cx) * (px - cx) + (py - cy) * (py - cy);
        if (dd > bestD) { bestD = dd; bestP = { x: px, y: py }; }
      }
      return bestP;
    });
    if (corners.some(function (c) { return !c; })) return scalePts(inset(), w, h, img);

    // ترتيب: نبدأ من أقرب نقطة لأعلى-يمين (RTL: أعلى يمين = الزاوية الأولى)
    var arr = corners.slice().sort(function (a, b) {
      return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
    });
    // النقطة الأقرب لأعلى اليمين
    var startIdx = 0, bestScore = 1e9;
    arr.forEach(function (pt, idx) {
      var sc = (w - pt.x) + pt.y;
      if (sc < bestScore) { bestScore = sc; startIdx = idx; }
    });
    var ordered = arr.slice(startIdx).concat(arr.slice(0, startIdx));

    // تحقق: مساحة معقولة وكل ضلع طويل بما يكفي
    var area = Math.abs(polyArea(ordered));
    if (area < w * h * 0.2) return scalePts(inset(), w, h, img);
    for (var s2 = 0; s2 < 4; s2++) {
      var a1 = ordered[s2], b1 = ordered[(s2 + 1) % 4];
      if (Math.hypot(a1.x - b1.x, a1.y - b1.y) < Math.min(w, h) * 0.15) return scalePts(inset(), w, h, img);
    }
    return scalePts(ordered, w, h, img);
  }

  function polyArea(pts) {
    var a = 0;
    for (var i = 0; i < pts.length; i++) {
      var j = (i + 1) % pts.length;
      a += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
    }
    return a / 2;
  }

  function scalePts(pts, w, h, img) {
    var sx = (img.naturalWidth || img.width) / w;
    var sy = (img.naturalHeight || img.height) / h;
    return pts.map(function (p) { return { x: p.x * sx, y: p.y * sy }; });
  }

  // حل نظام خطي 8x8
  function solve(A, b) {
    var n = b.length;
    for (var col = 0; col < n; col++) {
      var piv = col;
      for (var r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
      var tmp = A[col]; A[col] = A[piv]; A[piv] = tmp;
      var tb = b[col]; b[col] = b[piv]; b[piv] = tb;
      var pv = A[col][col] || 1e-9;
      for (r = col + 1; r < n; r++) {
        var f = A[r][col] / pv;
        if (!f) continue;
        for (var c = col; c < n; c++) A[r][c] -= f * A[col][c];
        b[r] -= f * b[col];
      }
    }
    var x = new Array(n).fill(0);
    for (var i = n - 1; i >= 0; i--) {
      var s = b[i];
      for (var j = i + 1; j < n; j++) s -= A[i][j] * x[j];
      x[i] = s / (A[i][i] || 1e-9);
    }
    return x;
  }

  // homography من مربع الوحدة إلى النقاط الأربع (dest -> src)
  function homography(dst, src) {
    var A = [], b = [];
    for (var i = 0; i < 4; i++) {
      var x = dst[i].x, y = dst[i].y, u = src[i].x, v = src[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    var h = solve(A, b);
    return h;
  }

  // يقص على أربع زوايا ويعدّل الميل
  function rectify(img, corners, maxOut) {
    maxOut = maxOut || 900;
    var d01 = Math.hypot(corners[0].x - corners[1].x, corners[0].y - corners[1].y);
    var d32 = Math.hypot(corners[3].x - corners[2].x, corners[3].y - corners[2].y);
    var d03 = Math.hypot(corners[0].x - corners[3].x, corners[0].y - corners[3].y);
    var d12 = Math.hypot(corners[1].x - corners[2].x, corners[1].y - corners[2].y);
    var outW = Math.max(d01, d32), outH = Math.max(d03, d12);
    var s = Math.min(1, maxOut / Math.max(outW, outH));
    outW = Math.max(2, Math.round(outW * s));
    outH = Math.max(2, Math.round(outH * s));

    var src = fitCanvas(img, 1600);
    var srcData = ctx2d(src).getImageData(0, 0, src.width, src.height);
    var sw = srcData.width, sh = srcData.height;
    var sd = srcData.data;

    var kx = sw / (img.naturalWidth || img.width);
    var ky = sh / (img.naturalHeight || img.height);
    var pts = corners.map(function (p) { return { x: p.x * kx, y: p.y * ky }; });

    var dst = [{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }];
    var H = homography(dst, pts);

    var out = makeCanvas(outW, outH);
    var octx = ctx2d(out);
    var outImg = octx.createImageData(outW, outH);
    var od = outImg.data;

    for (var y = 0; y < outH; y++) {
      for (var x = 0; x < outW; x++) {
        var den = H[6] * x + H[7] * y + 1;
        if (!den) den = 1e-9;
        var sx = (H[0] * x + H[1] * y + H[2]) / den;
        var sy = (H[3] * x + H[4] * y + H[5]) / den;
        var o = (y * outW + x) * 4;
        if (sx < 0 || sy < 0 || sx > sw - 1 || sy > sh - 1) { od[o] = 245; od[o + 1] = 242; od[o + 2] = 236; od[o + 3] = 255; continue; }
        var x0 = Math.floor(sx), y0 = Math.floor(sy);
        var x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
        var fx = sx - x0, fy = sy - y0;
        var i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
        for (var c = 0; c < 3; c++) {
          var top = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * fx;
          var bot = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * fx;
          od[o + c] = top + (bot - top) * fy;
        }
        od[o + 3] = 255;
      }
    }
    octx.putImageData(outImg, 0, 0);
    return out;
  }

  // توازن أبيض + إضاءة + وضوح
  function normalize(canvas) {
    var g = ctx2d(canvas);
    var W = canvas.width, H = canvas.height;
    var im = g.getImageData(0, 0, W, H);
    var d = im.data;
    var n = W * H;
    var lum = new Float32Array(n);
    var hist = new Uint32Array(256);
    for (var p = 0; p < n; p++) {
      var i = p * 4;
      var l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      lum[p] = l;
      hist[Math.min(255, Math.round(l))]++;
    }
    // عتبة: الوسيط
    var acc = 0, median = 128;
    for (var v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n / 2) { median = v; break; } }
    var cut = Math.max(30, median * 0.75);

    var sr = 0, sg = 0, sb = 0, cnt = 0;
    for (p = 0; p < n; p++) {
      if (lum[p] < cut) continue;
      i = p * 4;
      sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; cnt++;
    }
    if (!cnt) { cnt = 1; sr = sg = sb = 128; }
    sr /= cnt; sg /= cnt; sb /= cnt;
    var gray = (sr + sg + sb) / 3 || 1;
    var gr = clamp(gray / (sr || 1), 0.8, 1.25);
    var gg = clamp(gray / (sg || 1), 0.8, 1.25);
    var gb = clamp(gray / (sb || 1), 0.8, 1.25);

    // رفع الإضاءة لو الصورة غامقة
    var lift = clamp(150 / Math.max(gray, 1), 1, 1.45);
    var gamma = 1 / (1.02 * Math.min(lift, 1.25));
    var contrast = 1.06;

    var lut = [gr, gg, gb].map(function (gain) {
      var arr = new Uint8ClampedArray(256);
      for (var v2 = 0; v2 < 256; v2++) {
        var x = v2 * gain * lift;
        x = 255 * Math.pow(Math.min(1, x / 255), gamma);
        x = (x - 128) * contrast + 128;
        arr[v2] = clamp(x, 0, 255);
      }
      return arr;
    });

    var out = new Uint8ClampedArray(d.length);
    for (p = 0; p < n; p++) {
      i = p * 4;
      out[i] = lut[0][d[i]];
      out[i + 1] = lut[1][d[i + 1]];
      out[i + 2] = lut[2][d[i + 2]];
      out[i + 3] = 255;
    }
    // unsharp خفيف
    var sharp = 0.35;
    var res = new Uint8ClampedArray(out.length);
    for (var y = 0; y < H; y++) {
      for (var x2 = 0; x2 < W; x2++) {
        var o = (y * W + x2) * 4;
        if (x2 === 0 || y === 0 || x2 === W - 1 || y === H - 1) {
          res[o] = out[o]; res[o + 1] = out[o + 1]; res[o + 2] = out[o + 2]; res[o + 3] = 255; continue;
        }
        for (var c = 0; c < 3; c++) {
          var centre = out[o + c];
          var avg = (out[o - 4 + c] + out[o + 4 + c] + out[o - W * 4 + c] + out[o + W * 4 + c]) / 4;
          res[o + c] = clamp(centre + (centre - avg) * sharp, 0, 255);
        }
        res[o + 3] = 255;
      }
    }
    var resImg = g.createImageData(W, H);
    resImg.data.set(res);
    g.putImageData(resImg, 0, 0);
    return canvas;
  }

  function toDataURL(canvas, quality) {
    return canvas.toDataURL('image/jpeg', quality || 0.86);
  }

  function thumb(canvas, side) {
    side = side || 220;
    var s = Math.min(1, side / Math.max(canvas.width, canvas.height));
    var c = makeCanvas(canvas.width * s, canvas.height * s);
    var g = ctx2d(c);
    g.imageSmoothingQuality = 'high';
    g.drawImage(canvas, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  }

  global.Photo = {
    loadImage: loadImage,
    fitCanvas: fitCanvas,
    detectCorners: detectCorners,
    rectify: rectify,
    normalize: normalize,
    toDataURL: toDataURL,
    thumb: thumb,
    makeCanvas: makeCanvas,
    ctx2d: ctx2d
  };
})(window);
