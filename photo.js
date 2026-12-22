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

  /* ==================== كشف الزوايا (نسخة 9) ====================
     الفكرة: الصورة الحقيقية من الموبايل فيها إضاءة غير متساوية، وأرضية
     قريبة في اللون من البلاطة، وإيد أو ظل داخل الكادر. عشان كده بنشتغل
     على صورة صغيرة رمادية بعد ما نشيل أثر الإضاءة، وندوّر على خطوط
     (Hough) بدل ما نقارن الألوان بالحيط. بنجرّب أكتر من طريقة، وبنقيّم
     كل مستطيل بنسبة تطابق حدوده مع حواف حقيقية في الصورة، ولو مفيش
     نتيجة واثقة بنرجّع مستطيل داخلي والواجهة بتكمّل يدوي. */

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function percentile(arr, q) {
    var n = arr.length, i, min = Infinity, max = -Infinity;
    for (i = 0; i < n; i++) { var v = arr[i]; if (v < min) min = v; if (v > max) max = v; }
    if (!(max > min)) return min;
    var hist = new Uint32Array(512), k = 511 / (max - min);
    for (i = 0; i < n; i++) hist[Math.min(511, Math.max(0, Math.round((arr[i] - min) * k)))]++;
    var target = q * n, acc = 0;
    for (i = 0; i < 512; i++) { acc += hist[i]; if (acc >= target) return min + i / k; }
    return max;
  }

  // تصغير بمتوسط المساحة بالظبط (integral image) — التصغير الغلط بيخلق
  // حواف وهمية رأسيّة بتغرق الحواف الحقيقية
  function shrinkPixels(data, w, h, nw, nh) {
    var out = new Float32Array(nw * nh * 3);
    var iw = w + 1, ih = h + 1;
    var sumR = new Float64Array(iw * ih), sumG = new Float64Array(iw * ih), sumB = new Float64Array(iw * ih);
    for (var y = 0; y < h; y++) {
      var rR = 0, rG = 0, rB = 0;
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        rR += data[i]; rG += data[i + 1]; rB += data[i + 2];
        var o = (y + 1) * iw + (x + 1);
        sumR[o] = sumR[o - iw] + rR;
        sumG[o] = sumG[o - iw] + rG;
        sumB[o] = sumB[o - iw] + rB;
      }
    }
    function area(sum, x0, y0, x1, y1) {
      return sum[y1 * iw + x1] - sum[y0 * iw + x1] - sum[y1 * iw + x0] + sum[y0 * iw + x0];
    }
    var fx = w / nw, fy = h / nh;
    for (var oy = 0; oy < nh; oy++) {
      var sy0 = oy * fy, sy1 = (oy + 1) * fy;
      var iy0 = Math.floor(sy0), iy1 = Math.ceil(sy1);
      for (var ox = 0; ox < nw; ox++) {
        var sx0 = ox * fx, sx1 = (ox + 1) * fx;
        var ix0 = Math.floor(sx0), ix1 = Math.ceil(sx1);
        var ar = 0, ag = 0, ab = 0, wsum = 0;
        for (var yy = iy0; yy < iy1; yy++) {
          var wy = Math.min(sy1, yy + 1) - Math.max(sy0, yy);
          if (wy <= 0) continue;
          for (var xx = ix0; xx < ix1; xx++) {
            var wx = Math.min(sx1, xx + 1) - Math.max(sx0, xx);
            if (wx <= 0) continue;
            var ww = wx * wy;
            ar += area(sumR, xx, yy, xx + 1, yy + 1) * ww;
            ag += area(sumG, xx, yy, xx + 1, yy + 1) * ww;
            ab += area(sumB, xx, yy, xx + 1, yy + 1) * ww;
            wsum += ww;
          }
        }
        var oo = (oy * nw + ox) * 3;
        wsum = wsum || 1;
        out[oo] = ar / wsum; out[oo + 1] = ag / wsum; out[oo + 2] = ab / wsum;
      }
    }
    return out;
  }

  function boxBlur(src, w, h, r) {
    var ii = new Float64Array((w + 1) * (h + 1));
    for (var y = 0; y < h; y++) {
      var rowSum = 0;
      for (var x = 0; x < w; x++) {
        rowSum += src[y * w + x];
        ii[(y + 1) * (w + 1) + (x + 1)] = ii[y * (w + 1) + (x + 1)] + rowSum;
      }
    }
    var out = new Float32Array(w * h);
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
      for (x = 0; x < w; x++) {
        var x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
        var s = ii[(y1 + 1) * (w + 1) + (x1 + 1)] - ii[y0 * (w + 1) + (x1 + 1)] -
                ii[(y1 + 1) * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
        out[y * w + x] = s / ((x1 - x0 + 1) * (y1 - y0 + 1));
      }
    }
    return out;
  }

  // نشيل الإضاءة غير المتساوية: نقسم على متوسط محلي ونمدّ النطاق
  function flattenLight(lum, w, h) {
    var bg = boxBlur(lum, w, h, Math.max(3, Math.round(Math.min(w, h) * 0.06)));
    var out = new Float32Array(w * h);
    for (var p = 0; p < w * h; p++) out[p] = lum[p] / (bg[p] + 6);
    var lo = percentile(out, 0.03), hi = percentile(out, 0.97);
    var k = hi > lo ? 255 / (hi - lo) : 1;
    for (p = 0; p < w * h; p++) out[p] = clamp01((out[p] - lo) * k / 255) * 255;
    return out;
  }

  function gradientsMulti(planes, w, h) {
    var np = planes.length;
    var mags = [], gxs = [], gys = [];
    for (var k = 0; k < np; k++) {
      var r = gradients(planes[k], w, h);
      mags.push(r.mag); gxs.push(r.gx); gys.push(r.gy);
    }
    // نطبّع كل طبقة لوحدها عشان أي حدّ واضح في أي قناة يبان
    var scale = [];
    for (k = 0; k < np; k++) scale.push(percentile(mags[k], 0.97) || 1);
    var mag = new Float32Array(w * h), gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (var p = 0; p < w * h; p++) {
      var bestK = 0, bestV = -1;
      for (k = 0; k < np; k++) {
        var v = mags[k][p] / scale[k];
        if (v > bestV) { bestV = v; bestK = k; }
      }
      mag[p] = bestV;
      gx[p] = gxs[bestK][p];
      gy[p] = gys[bestK][p];
    }
    return { mag: mag, gx: gx, gy: gy };
  }

  function gradients(plane, w, h) {
    var mag = new Float32Array(w * h), gx = new Float32Array(w * h), gy = new Float32Array(w * h);
    for (var y = 1; y < h - 1; y++) {
      for (var x = 1; x < w - 1; x++) {
        var p = y * w + x;
        var tl = plane[p - w - 1], tc = plane[p - w], tr = plane[p - w + 1];
        var ml = plane[p - 1], mr = plane[p + 1];
        var bl = plane[p + w - 1], bc = plane[p + w], br = plane[p + w + 1];
        var dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
        var dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
        gx[p] = dx; gy[p] = dy;
        mag[p] = Math.sqrt(dx * dx + dy * dy);
      }
    }
    return { mag: mag, gx: gx, gy: gy };
  }

  // تجميع خطوط بـ Hough على اتجاه التدرّج
  function findLines(g, w, h, opts) {
    opts = opts || {};
    var mag = g.mag, gx = g.gx, gy = g.gy;
    var n = w * h, p, i;
    var thr = Math.max(opts.minMag || 0, percentile(mag, opts.pct == null ? 0.90 : opts.pct));
    if (thr <= 0) return [];
    var TB = 180, diag = Math.ceil(Math.hypot(w, h)) + 2;
    var acc = new Float32Array(TB * diag);
    var cosT = new Float32Array(TB), sinT = new Float32Array(TB);
    for (i = 0; i < TB; i++) { var a = i * Math.PI / TB; cosT[i] = Math.cos(a); sinT[i] = Math.sin(a); }
    for (var y = 1; y < h - 1; y++) {
      for (var x = 1; x < w - 1; x++) {
        p = y * w + x;
        var m = mag[p];
        if (m < thr) continue;
        var ang = Math.atan2(gy[p], gx[p]);
        if (ang < 0) ang += Math.PI;
        if (ang >= Math.PI) ang -= Math.PI;
        var ti = Math.round(ang / Math.PI * TB) % TB;
        var ri = Math.round(x * cosT[ti] + y * sinT[ti]);
        if (ri < 0 || ri >= diag) continue;
        acc[ti * diag + ri] += m;
      }
    }
    // قمم
    var peaks = [];
    for (i = 0; i < TB; i++) {
      var base = i * diag;
      for (var r = 2; r < diag - 2; r++) {
        var v = acc[base + r];
        if (v <= 0) continue;
        if (v < acc[base + r - 1] || v < acc[base + r + 1]) continue;
        peaks.push({ theta: i * Math.PI / TB, rho: r, score: v });
      }
    }
    peaks.sort(function (a, b) { return b.score - a.score; });
    var maxScore = peaks.length ? peaks[0].score : 0;
    var out = [];
    for (i = 0; i < peaks.length && out.length < (opts.maxLines || 12); i++) {
      var pk = peaks[i];
      if (pk.score < maxScore * (opts.peakRatio || 0.12)) break;
      var dup = false;
      for (var j = 0; j < out.length; j++) {
        var dt = Math.abs(out[j].theta - pk.theta);
        dt = Math.min(dt, Math.PI - dt);
        if (dt < 0.06 && Math.abs(out[j].rho - pk.rho) < 11) { dup = true; break; }
      }
      if (dup) continue;
      out.push({ theta: pk.theta, cos: Math.cos(pk.theta), sin: Math.sin(pk.theta), rho: pk.rho, score: pk.score });
    }
    return out;
  }

  function lineIntersect(l1, l2) {
    var det = l1.cos * l2.sin - l2.cos * l1.sin;
    if (Math.abs(det) < 1e-6) return null;
    return {
      x: (l1.rho * l2.sin - l2.rho * l1.sin) / det,
      y: (l1.cos * l2.rho - l2.cos * l1.rho) / det
    };
  }

  function orderQuad(pts) {
    var cx = 0, cy = 0, i;
    for (i = 0; i < 4; i++) { cx += pts[i].x; cy += pts[i].y; }
    cx /= 4; cy /= 4;
    var arr = pts.slice().sort(function (a, b) {
      return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
    });
    // نبدأ من أقرب نقطة للشمال الغربي
    var best = 0, bv = Infinity;
    for (i = 0; i < 4; i++) { var s = arr[i].x + arr[i].y; if (s < bv) { bv = s; best = i; } }
    var out = [];
    for (i = 0; i < 4; i++) out.push(arr[(best + i) % 4]);
    return out;
  }

  function polyArea(pts) {
    var a = 0;
    for (var i = 0; i < pts.length; i++) {
      var j = (i + 1) % pts.length;
      a += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
    }
    return a / 2;
  }

  function isConvex(q) {
    var sign = 0;
    for (var i = 0; i < 4; i++) {
      var a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      var cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cross) < 1e-6) return false;
      var s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s; else if (s !== sign) return false;
    }
    return true;
  }

  function angleAt(a, b, c) {
    var v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    var d = Math.sqrt((v1x * v1x + v1y * v1y) * (v2x * v2x + v2y * v2y)) || 1e-9;
    return Math.acos(clamp01((v1x * v2x + v1y * v2y) / d)) * 180 / Math.PI;
  }

  function sampleMag(mag, w, h, x, y, rad) {
    rad = rad || 1;
    var best = 0;
    for (var dy = -rad; dy <= rad; dy++) {
      for (var dx = -rad; dx <= rad; dx++) {
        var xx = Math.round(x + dx), yy = Math.round(y + dy);
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        var v = mag[yy * w + xx];
        if (v > best) best = v;
      }
    }
    return best;
  }

  // دعم ضلع واحد (0..1) — بنستخدمه في تظبيط كل ضلع لوحده
  function sideSupport(q, s, g, w, h, ref) {
    var a = q[s], b = q[(s + 1) % 4];
    var len = Math.hypot(b.x - a.x, b.y - a.y);
    var steps = Math.max(10, Math.round(len / 2));
    var sum = 0, cnt = 0;
    for (var k = 3; k <= steps - 3; k++) {
      var t = k / steps;
      var x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      sum += clamp01(sampleMag(g.mag, w, h, x, y, 1) / ref / 0.5);
      cnt++;
    }
    return cnt ? sum / cnt : 0;
  }

  // كل ضلع بيتحرك بحد أقصى ~7% من طوله لحد ما يقع على أقوى حدّ
  function refineQuad(q0, g, w, h) {
    var ref = percentile(g.mag, 0.96) || 1;
    var q = q0.map(function (p) { return { x: p.x, y: p.y }; });
    for (var iter = 0; iter < 3; iter++) {
      var moved = false;
      for (var s = 0; s < 4; s++) {
        var a = q[s], b = q[(s + 1) % 4];
        var dx = b.x - a.x, dy = b.y - a.y;
        var len = Math.hypot(dx, dy);
        if (len < 1) continue;
        var nx = -dy / len, ny = dx / len;
        var bestOff = 0, bestVal = sideSupport(q, s, g, w, h, ref);
        var span = Math.max(1.5, len * 0.07);
        for (var step = -5; step <= 5; step++) {
          if (!step) continue;
          var off = step * span / 5;
          var cand = q.slice();
          cand[s] = { x: a.x + nx * off, y: a.y + ny * off };
          cand[(s + 1) % 4] = { x: b.x + nx * off, y: b.y + ny * off };
          var v = sideSupport(cand, s, g, w, h, ref) - Math.abs(step) * 0.012;
          if (v > bestVal + 0.05) { bestVal = v; bestOff = off; }
        }
        if (bestOff) {
          q[s] = { x: a.x + nx * bestOff, y: a.y + ny * bestOff };
          q[(s + 1) % 4] = { x: b.x + nx * bestOff, y: b.y + ny * bestOff };
          moved = true;
        }
      }
      if (!moved) break;
    }
    return q;
  }

  // قد إيه حدود المستطيل واقعة فعلاً على حواف في الصورة
  function edgeSupport(q, g, w, h, ref) {
    ref = ref || percentile(g.mag, 0.96) || 1;
    var strong = 0, cover = 0, cnt = 0, perSide = [];
    for (var s = 0; s < 4; s++) {
      var sideSum = 0, sideCnt = 0;
      var a = q[s], b = q[(s + 1) % 4];
      var len = Math.hypot(b.x - a.x, b.y - a.y);
      var steps = Math.max(10, Math.round(len / 2));
      for (var k = 3; k <= steps - 3; k++) {
        var t = k / steps;
        var x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        var m = sampleMag(g.mag, w, h, x, y, 1);
        var rel = m / ref;
        strong += clamp01(rel / 0.5);
        if (rel > 0.22) cover += 1;
        sideSum += clamp01(rel / 0.5);
        sideCnt++; cnt++;
      }
      perSide.push(sideCnt ? sideSum / sideCnt : 0);
    }
    var minSide = Math.min.apply(null, perSide);
    return { strength: cnt ? strong / cnt : 0, cover: cnt ? cover / cnt : 0, minSide: minSide, perSide: perSide };
  }

  // حواف جوه المستطيل (لو داخل بلاطة واحدة المفروض تكون قليلة)
  function interiorEdge(q, g, w, h, ref) {
    ref = ref || percentile(g.mag, 0.96) || 1;
    var minx = Math.min(q[0].x, q[1].x, q[2].x, q[3].x), maxx = Math.max(q[0].x, q[1].x, q[2].x, q[3].x);
    var miny = Math.min(q[0].y, q[1].y, q[2].y, q[3].y), maxy = Math.max(q[0].y, q[1].y, q[2].y, q[3].y);
    var inside = 0, hot = 0;
    var step = Math.max(1, Math.round(Math.min(w, h) / 160));
    for (var y = Math.max(0, miny); y <= Math.min(h - 1, maxy); y += step) {
      for (var x = Math.max(0, minx); x <= Math.min(w - 1, maxx); x += step) {
        if (!pointInQuad(q, x, y)) continue;
        // نستبعد شريط قريب من الحدود
        if (nearEdge(q, x, y, Math.min(w, h) * 0.05)) continue;
        inside++;
        if (g.mag[Math.round(y) * w + Math.round(x)] > ref * 0.30) hot++;
      }
    }
    return inside > 20 ? hot / inside : 0;
  }

  function pointInQuad(q, x, y) {
    var sign = 0;
    for (var i = 0; i < 4; i++) {
      var a = q[i], b = q[(i + 1) % 4];
      var cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
      var s = cross >= 0 ? 1 : -1;
      if (sign === 0) sign = s; else if (s !== sign) return false;
    }
    return true;
  }

  function nearEdge(q, x, y, d) {
    for (var i = 0; i < 4; i++) {
      var a = q[i], b = q[(i + 1) % 4];
      var vx = b.x - a.x, vy = b.y - a.y;
      var t = clamp01(((x - a.x) * vx + (y - a.y) * vy) / (vx * vx + vy * vy || 1));
      var px = a.x + vx * t, py = a.y + vy * t;
      if (Math.hypot(x - px, y - py) < d) return true;
    }
    return false;
  }

  // تقييم المستطيل: بوابات شكل صارمة + نسبة تطابق الحواف
  function scoreQuad(raw, g, w, h, ref, feat) {
    var q = orderQuad(raw);
    var i, a, b;
    if (!isConvex(q)) return null;
    var areaFrac = Math.abs(polyArea(q)) / (w * h);
    if (areaFrac < 0.10 || areaFrac > 0.95) return null;
    var sides = [], angles = [];
    for (i = 0; i < 4; i++) sides.push(Math.hypot(q[(i + 1) % 4].x - q[i].x, q[(i + 1) % 4].y - q[i].y));
    for (i = 0; i < 4; i++) angles.push(angleAt(q[(i + 3) % 4], q[i], q[(i + 1) % 4]));
    var minS = Math.min.apply(null, sides), maxS = Math.max.apply(null, sides);
    if (minS < Math.min(w, h) * 0.13) return null;
    if (maxS / minS > 4.2) return null;
    var r1 = sides[0] / sides[2], r2 = sides[1] / sides[3];
    if (r1 > 2.6 || r1 < 0.38 || r2 > 2.6 || r2 < 0.38) return null;
    for (i = 0; i < 4; i++) if (angles[i] < 55 || angles[i] > 125) return null;
    var pad = Math.max(w, h) * 0.04;
    for (i = 0; i < 4; i++) {
      if (q[i].x < -pad || q[i].y < -pad || q[i].x > w + pad || q[i].y > h + pad) return null;
    }
    var sup = edgeSupport(q, g, w, h, ref);
    var inner = interiorEdge(q, g, w, h, ref);
    var homo = feat ? homogeneity(q, feat, w, h) : 1;
    var coverage = clamp01(areaFrac / 0.28);
    var bigPenalty = 0.16 * clamp01((areaFrac - 0.30) / 0.45);
    var ccx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, ccy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
    var offCentre = Math.hypot(ccx - w / 2, ccy - h / 2) / Math.hypot(w / 2, h / 2);
    var score = 0.34 * sup.strength + 0.18 * sup.cover + 0.14 * sup.minSide + 0.06 * coverage
              + 0.34 * clamp01((homo - 0.30) / 0.45)
              + 0.04 * (1 - clamp01(offCentre))
              - 0.30 * clamp01(inner / 0.10)
              - bigPenalty;
    return { corners: q, score: score, support: sup, area: areaFrac, inner: inner, homo: homo };
  }

  // من مجموعة خطوط: نجمع المتوازيات ونجرّب كل الأزواج
  function quadsFromLines(lines, g, w, h, out, feat) {
    if (lines.length < 4) return;
    var clusters = [], i, j;
    for (i = 0; i < lines.length; i++) {
      var L = lines[i], put = false;
      for (j = 0; j < clusters.length; j++) {
        var dt = Math.abs(clusters[j].theta - L.theta);
        dt = Math.min(dt, Math.PI - dt);
        if (dt < 0.25) {
          clusters[j].lines.push(L);
          clusters[j].theta = (clusters[j].theta * (clusters[j].lines.length - 1) + L.theta) / clusters[j].lines.length;
          put = true; break;
        }
      }
      if (!put) clusters.push({ theta: L.theta, lines: [L] });
    }
    clusters = clusters.filter(function (c) { return c.lines.length >= 2; });
    if (clusters.length < 2) return;
    clusters.sort(function (a, b) { return b.lines[0].score - a.lines[0].score; });
    var pairs = [[0, 1], [0, 2], [1, 2], [0, 3]];
    for (var pi = 0; pi < pairs.length; pi++) {
      if (pairs[pi][1] >= clusters.length) continue;
      var A = clusters[pairs[pi][0]].lines.slice(0, 4);
      var B = clusters[pairs[pi][1]].lines.slice(0, 4);
      for (var a1 = 0; a1 < A.length; a1++) {
        for (var a2 = a1 + 1; a2 < A.length; a2++) {
          for (var b1 = 0; b1 < B.length; b1++) {
            for (var b2 = b1 + 1; b2 < B.length; b2++) {
              var p1 = lineIntersect(A[a1], B[b1]), p2 = lineIntersect(A[a1], B[b2]);
              var p3 = lineIntersect(A[a2], B[b2]), p4 = lineIntersect(A[a2], B[b1]);
              if (!p1 || !p2 || !p3 || !p4) continue;
              var sc = scoreQuad([p1, p2, p3, p4], g, w, h, null, feat);
              if (sc) out.push(sc);
            }
          }
        }
      }
    }
  }

  // خصائص كل بكسل: إضاءة موحّدة + لون صافي (r-g, b-g)
  function buildFeature(rgb, flat, n) {
    var feat = new Float32Array(n * 3);
    for (var p = 0; p < n; p++) {
      var o = p * 3;
      feat[o] = flat[p] / 255;
      feat[o + 1] = (rgb[o] - rgb[o + 1]) / 255;
      feat[o + 2] = (rgb[o + 2] - rgb[o + 1]) / 255;
    }
    return feat;
  }

  function featDist(feat, a, b) {
    var d0 = feat[a * 3] - feat[b * 3];
    var d1 = feat[a * 3 + 1] - feat[b * 3 + 1];
    var d2 = feat[a * 3 + 2] - feat[b * 3 + 2];
    return Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2);
  }

  // ضوضاء المنطقة حوالين نقطة (لتحديد سماحية النمو)
  function patchNoise(feat, w, h, cx, cy, r) {
    var n = 0, s0 = 0, s1 = 0, s2 = 0, q0 = 0, q1 = 0, q2 = 0;
    for (var y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++) {
      for (var x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) {
        var p = y * w + x;
        var a = feat[p * 3], b = feat[p * 3 + 1], c = feat[p * 3 + 2];
        s0 += a; s1 += b; s2 += c; q0 += a * a; q1 += b * b; q2 += c * c; n++;
      }
    }
    if (!n) return 0;
    var v0 = q0 / n - (s0 / n) * (s0 / n), v1 = q1 / n - (s1 / n) * (s1 / n), v2 = q2 / n - (s2 / n) * (s2 / n);
    return Math.sqrt(Math.max(0, v0) + Math.max(0, v1) + Math.max(0, v2));
  }

  // نسبة المنطقة المتجانسة حوالين نص المستطيل من مساحته — بلاطة واحدة
  // المفروض تكون منطقة واحدة متجانسة؛ مستطيل بيغطي أكتر من بلاطة بيتقطع
  function fillCount(feat, w, h, seedP, tol, limit) {
    var n = w * h;
    var seen = new Uint8Array(n), stack = new Int32Array(n);
    var sp = 0, size = 0;
    stack[sp++] = seedP; seen[seedP] = 1;
    while (sp) {
      var q = stack[--sp];
      size++;
      if (size > limit) return size;
      var qx = q % w, qy = (q - qx) / w;
      for (var d = 0; d < 4; d++) {
        var nx = qx + (d === 0 ? -1 : d === 1 ? 1 : 0);
        var ny = qy + (d === 2 ? -1 : d === 3 ? 1 : 0);
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        var np = ny * w + nx;
        if (seen[np]) continue;
        seen[np] = 1;
        if (featDist(feat, np, seedP) > tol) continue;
        stack[sp++] = np;
      }
    }
    return size;
  }

  function homogeneity(q, feat, w, h) {
    var cx = Math.round((q[0].x + q[1].x + q[2].x + q[3].x) / 4);
    var cy = Math.round((q[0].y + q[1].y + q[2].y + q[3].y) / 4);
    cx = clamp(cx, 1, w - 2); cy = clamp(cy, 1, h - 2);
    var area = Math.abs(polyArea(q)) || 1;
    var limit = Math.round(Math.min(w * h * 0.96, area * 3));
    var seedP = cy * w + cx;
    var noise = patchNoise(feat, w, h, cx, cy, Math.max(3, Math.round(Math.min(w, h) * 0.03)));
    var base = Math.max(0.035, noise * 2.2);
    var tols = [base, base * 1.5, base * 2.2, base * 3.2];
    for (var i = 0; i < tols.length; i++) {
      var c = fillCount(feat, w, h, seedP, tols[i], limit);
      if (c >= area * 0.6) return Math.min(1, c / area);
    }
    return Math.min(1, fillCount(feat, w, h, seedP, base * 4.5, limit) / area);
  }

  // نمو منطقة من النص: بيلاقي البلاطة لو لونها مختلف شوية عن اللي حواليها
  function growMask(feat, w, h) {
    var n = w * h;
    var cx = Math.round(w * 0.5), cy = Math.round(h * 0.5);
    var seedP = cy * w + cx;
    var noise = patchNoise(feat, w, h, cx, cy, Math.max(3, Math.round(Math.min(w, h) * 0.03)));
    var b0 = Math.max(0.035, noise * 2.0);
    var tolerances = [b0, b0 * 1.6, b0 * 2.4, b0 * 3.4];
    var best = null;
    for (var t = 0; t < tolerances.length; t++) {
      var tol = tolerances[t];
      var mask = new Uint8Array(n), seen = new Uint8Array(n);
      var stack = new Int32Array(n), sp = 0, size = 0;
      stack[sp++] = seedP; seen[seedP] = 1;
      var limit = n * 0.80;
      while (sp) {
        var q = stack[--sp];
        mask[q] = 1; size++;
        if (size > limit) break;
        var qx = q % w, qy = (q - qx) / w;
        for (var d = 0; d < 4; d++) {
          var nx = qx + (d === 0 ? -1 : d === 1 ? 1 : 0);
          var ny = qy + (d === 2 ? -1 : d === 3 ? 1 : 0);
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          var np = ny * w + nx;
          if (seen[np]) continue;
          seen[np] = 1;
          if (featDist(feat, np, seedP) > tol) continue;
          stack[sp++] = np;
        }
      }
      if (size > n * 0.80) continue; // غرقت في الصورة كلها
      if (size < n * 0.06) continue;
      best = { mask: mask, size: size };
      break;
    }
    return best;
  }

  function maskPlane(mask, w, h) {
    var plane = new Float32Array(w * h);
    for (var p = 0; p < w * h; p++) plane[p] = mask[p] ? 255 : 0;
    return boxBlur(plane, w, h, 1);
  }

  // الطريقة القديمة: مسافة اللون عن لون الإطار الخارجي (بتنجح مع خلفية مختلفة)
  function colorQuad(rgb, w, h) {
    var ring = [], bw = Math.max(2, Math.round(Math.min(w, h) * 0.07));
    for (var y = 0; y < h; y += 2) {
      for (var x = 0; x < w; x += 2) {
        if (x < bw || y < bw || x >= w - bw || y >= h - bw) {
          var i = (y * w + x) * 3;
          ring.push([rgb[i], rgb[i + 1], rgb[i + 2]]);
        }
      }
    }
    if (ring.length < 20) return null;
    var med = [0, 1, 2].map(function (k) {
      var a = ring.map(function (p) { return p[k]; }).sort(function (p, q) { return p - q; });
      return a[Math.floor(a.length / 2)] || 0;
    });
    var dist = new Float32Array(w * h);
    for (var p = 0; p < w * h; p++) {
      var o = p * 3;
      var dr = rgb[o] - med[0], dg = rgb[o + 1] - med[1], db = rgb[o + 2] - med[2];
      dist[p] = Math.sqrt(dr * dr + dg * dg + db * db);
    }
    var thr = otsuArr(dist);
    var mask = new Uint8Array(w * h);
    for (p = 0; p < w * h; p++) mask[p] = dist[p] > thr ? 1 : 0;
    var comp = largestComponent(mask, w, h);
    if (comp.size < w * h * 0.10) return null;
    var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    var tl = null, tr = null, br = null, bl = null, vTL = 1e9, vTR = -1e9, vBR = -1e9, vBL = 1e9;
    for (var k = 0; k < comp.pts.length; k++) {
      var pp = comp.pts[k], px = pp % w, py = (pp - px) / w;
      if (px < minx) minx = px; if (px > maxx) maxx = px;
      if (py < miny) miny = py; if (py > maxy) maxy = py;
      var s1 = px + py, s2 = px - py;
      if (s1 < vTL) { vTL = s1; tl = { x: px, y: py }; }
      if (s1 > vBR) { vBR = s1; br = { x: px, y: py }; }
      if (s2 > vTR) { vTR = s2; tr = { x: px, y: py }; }
      if (s2 < vBL) { vBL = s2; bl = { x: px, y: py }; }
    }
    if (!tl || !tr || !br || !bl) return null;
    return [tl, tr, br, bl];
  }

  function otsuArr(values) {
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

  function largestComponent(mask, w, h) {
    var seen = new Uint8Array(w * h), best = null, bestSize = 0;
    var stack = new Int32Array(w * h);
    for (var start = 0; start < w * h; start++) {
      if (!mask[start] || seen[start]) continue;
      var sp = 0, size = 0, pts = [];
      stack[sp++] = start; seen[start] = 1;
      while (sp) {
        var p = stack[--sp]; size++; pts.push(p);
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

  function insetQuad(w, h, inset) {
    var mx = w * (inset == null ? 0.09 : inset), my = h * (inset == null ? 0.09 : inset);
    return [{ x: mx, y: my }, { x: w - mx, y: my }, { x: w - mx, y: h - my }, { x: mx, y: h - my }];
  }

  /* الكشف الأساسي على بكسلات خام.
     بيرجّع {corners, confident, method, score, area} بإحداثيات الصورة الأصلية */
  function detectQuadPixels(data, w, h, opts) {
    opts = opts || {};
    var result_debug_cands = null, result_debug_lines = null;
    var maxSide = opts.maxSide || 340;
    var s = Math.min(1, maxSide / Math.max(w, h));
    var sw = Math.max(24, Math.round(w * s)), sh = Math.max(24, Math.round(h * s));
    var rgb = shrinkPixels(data, w, h, sw, sh);
    var n = sw * sh, p;
    var lum = new Float32Array(n);
    for (p = 0; p < n; p++) {
      var o = p * 3;
      lum[p] = 0.299 * rgb[o] + 0.587 * rgb[o + 1] + 0.114 * rgb[o + 2];
    }
    var flat = flattenLight(lum, sw, sh);
    var c1 = new Float32Array(n), c2 = new Float32Array(n);
    for (p = 0; p < n; p++) {
      var oo = p * 3;
      c1[p] = (rgb[oo] - rgb[oo + 1]) * 0.6;
      c2[p] = (rgb[oo + 2] - (rgb[oo] + rgb[oo + 1]) * 0.5) * 0.6;
    }
    var g = gradientsMulti([flat, c1, c2], sw, sh);
    var feat = buildFeature(rgb, flat, n);

    var cands = [];
    var linesMain = findLines(g, sw, sh, { pct: 0.90, maxLines: 16 });
    if (opts.debug) result_debug_lines = linesMain;
    quadsFromLines(linesMain, g, sw, sh, cands, feat);

    var grown = growMask(feat, sw, sh);
    if (grown) {
      var gp = gradientsMulti([maskPlane(grown.mask, sw, sh)], sw, sh);
      quadsFromLines(findLines(gp, sw, sh, { pct: 0.80, maxLines: 10, peakRatio: 0.25 }), g, sw, sh, cands, feat);
    }

    var cq = colorQuad(rgb, sw, sh);
    if (cq) {
      var cs = scoreQuad(cq, g, sw, sh, null, feat);
      if (cs) cands.push(cs);
    }

    if (opts.debug) result_debug_cands = cands;
    var best = null;
    for (var i = 0; i < cands.length; i++) {
      if (!best || cands[i].score > best.score) best = cands[i];
    }

    var result;
    if (best) {
      var refined = scoreQuad(refineQuad(best.corners, g, sw, sh), g, sw, sh, null, feat);
      if (refined && refined.score >= best.score) best = refined;
    }
    if (best && best.score >= (opts.minScore || 0.52) &&
        best.support.cover >= 0.62 && best.support.strength >= 0.34 &&
        best.support.minSide >= 0.40 && best.homo >= 0.55) {
      result = { corners: best.corners, confident: true, method: best.inner > 0.10 ? 'edges-inner' : 'edges',
                 score: best.score, area: best.area };
    } else {
      result = { corners: insetQuad(sw, sh, 0.08), confident: false,
                 method: best ? 'weak' : 'none', score: best ? best.score : 0, area: best ? best.area : 0 };
    }
    // نرجّع بإحداثيات الصورة الأصلية
    var kx = w / sw, ky = h / sh;
    result.corners = result.corners.map(function (q) { return { x: q.x * kx, y: q.y * ky }; });
    result.small = { w: sw, h: sh };
    result.candidateCount = cands.length;
    if (result_debug_cands) result.debugCandidates = result_debug_cands;
    if (result_debug_lines) result.debugLines = result_debug_lines;
    return result;
  }

  // يلقط أربع زوايا البلاطة — بيرجّع {corners, confident, method, score}
  function detectQuad(img, opts) {
    var c = fitCanvas(img, 1600);
    var data = ctx2d(c).getImageData(0, 0, c.width, c.height).data;
    var res = detectQuadPixels(data, c.width, c.height, opts);
    var sx = (img.naturalWidth || img.width) / c.width;
    var sy = (img.naturalHeight || img.height) / c.height;
    res.corners = res.corners.map(function (p) { return { x: p.x * sx, y: p.y * sy }; });
    return res;
  }

  // توافق للكود القديم
  function detectCorners(img) { return detectQuad(img).corners; }

  // مستطيل داخلي مبدئي على الصورة (نقطة بداية للمقابض)
  function insetCorners(img, inset) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    var mx = w * (inset == null ? 0.08 : inset), my = h * (inset == null ? 0.08 : inset);
    return [{ x: mx, y: my }, { x: w - mx, y: my }, { x: w - mx, y: h - my }, { x: mx, y: h - my }];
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
    detectQuad: detectQuad,
    detectCorners: detectCorners,
    insetCorners: insetCorners,
    _detectQuadPixels: detectQuadPixels,
    _internal: { shrinkPixels: shrinkPixels, flattenLight: flattenLight, gradientsMulti: gradientsMulti,
                 findLines: findLines, growMask: growMask, colorQuad: colorQuad, scoreQuad: scoreQuad },
    rectify: rectify,
    normalize: normalize,
    toDataURL: toDataURL,
    thumb: thumb,
    makeCanvas: makeCanvas,
    ctx2d: ctx2d
  };
})(window);
