/* Nolasīt kases pārskatus no foto. Viss notiek šajā pārlūkā: Tesseract un
   latviešu valodas dati ir iebūvēti failā, nekas netiek sūtīts internetā. */
(function () {
  "use strict";
  var K = window.__kases;
  // "ai": the page is served by Shadowy and reads photos through its Azure
  // (EU) endpoint. "offline": Tesseract inside this file, nothing leaves the PC.
  var AI = window.KASES_MODE === "ai";
  function $(id) { return document.getElementById(id); }

  // ---------- Tesseract from the embedded files ----------
  var workerP = null;
  function b64bytes(id) {
    var s = $(id).textContent.trim(), bin = atob(s), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function blobUrl(id, type) { return URL.createObjectURL(new Blob([b64bytes(id)], { type: type })); }
  function getWorker(onStatus) {
    if (!workerP) {
      workerP = (async function () {
        onStatus("Sagatavo nolasīšanu (pirmo reizi dažas sekundes)...");
        // A page opened from disk can't let its worker load further files, so
        // the OCR core and the worker script go into one worker file. The
        // worker then finds the core already defined and loads nothing else.
        var workerUrl = URL.createObjectURL(new Blob([b64bytes("b64core"), "\n;\n", b64bytes("b64worker")], { type: "text/javascript" }));
        var w = await Tesseract.createWorker([{ code: "lav", data: b64bytes("b64lav") }], 1, {
          workerPath: workerUrl,
          workerBlobURL: false,
          cacheMethod: "none",
          gzip: false
        });
        await w.setParameters({ preserve_interword_spaces: "1" });
        return w;
      })();
      workerP.catch(function () { workerP = null; });
    }
    return workerP;
  }

  // ---------- photo, frame and pre-processing ----------
  // sel is kept in CSS pixels of the shown photo; scale = CSS px per photo px.
  var img = null, shown = null, files = [], fileIdx = 0, sel = null, scale = 1, dpr = 1;
  // AI mode: one frame per tape, several per photo; each is read on its own.
  var frames = [];
  var cv = $("ocrCanvas"), ctx = cv.getContext("2d");

  function showFile() {
    var f = files[fileIdx];
    if (!f) return;
    var url = URL.createObjectURL(f);
    var im = new Image();
    im.onload = function () {
      img = im; sel = null; frames = [];
      // The whole photo fits on screen, so a frame can cover a full-length tape.
      $("ocrStage").hidden = false;
      var maxW = Math.min(900, $("ocrStage").clientWidth || 900), maxH = Math.max(320, window.innerHeight * 0.72);
      scale = Math.min(1, maxW / im.naturalWidth, maxH / im.naturalHeight);
      // Size on screen in CSS pixels; the drawing surface is that times the
      // screen's pixel ratio, so the photo stays sharp at 125-150% scaling.
      var cssW = Math.round(im.naturalWidth * scale), cssH = Math.round(im.naturalHeight * scale);
      dpr = window.devicePixelRatio || 1;
      cv.style.width = cssW + "px"; cv.style.height = cssH + "px";
      cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
      // Big photos shrink in steps; one big downscale on a canvas looks jagged.
      shown = im;
      var w = im.naturalWidth, h = im.naturalHeight;
      while (w / 2 > cv.width) {
        w = Math.round(w / 2); h = Math.round(h / 2);
        var step = document.createElement("canvas"); step.width = w; step.height = h;
        var sx = step.getContext("2d"); sx.imageSmoothingQuality = "high"; sx.drawImage(shown, 0, 0, w, h);
        shown = step;
      }
      draw();
      $("ocrStage").hidden = false;
      $("ocrFileInfo").textContent = "Foto " + (fileIdx + 1) + " no " + files.length + ": " + f.name;
      $("ocrNext").hidden = fileIdx >= files.length - 1;
    };
    im.src = url;
  }
  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(shown || img, 0, 0, cv.width, cv.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // draw the frame in CSS pixels
    var W = cv.width / dpr, H = cv.height / dpr;
    if (AI) {
      frames.concat(sel ? [sel] : []).forEach(function (f, i) {
        ctx.strokeStyle = "#e8590c"; ctx.lineWidth = 2; ctx.strokeRect(f.x, f.y, f.w, f.h);
        if (f === sel) return;
        ctx.fillStyle = "#e8590c"; ctx.fillRect(f.x, f.y, 22, 20);
        ctx.fillStyle = "#fff"; ctx.font = "600 12px Poppins, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), f.x + 11, f.y + 10);
      });
      return;
    }
    if (sel) {
      ctx.fillStyle = "rgba(17,18,20,.35)";
      ctx.fillRect(0, 0, W, sel.y); ctx.fillRect(0, sel.y + sel.h, W, H - sel.y - sel.h);
      ctx.fillRect(0, sel.y, sel.x, sel.h); ctx.fillRect(sel.x + sel.w, sel.y, W - sel.x - sel.w, sel.h);
      ctx.strokeStyle = "#e8590c"; ctx.lineWidth = 2; ctx.strokeRect(sel.x, sel.y, sel.w, sel.h);
    }
  }
  function pos(ev) { var b = cv.getBoundingClientRect(); return { x: (ev.clientX - b.left) * (cv.width / dpr) / b.width, y: (ev.clientY - b.top) * (cv.height / dpr) / b.height }; }
  var start = null;
  cv.addEventListener("pointerdown", function (ev) { if (!img) return; start = pos(ev); cv.setPointerCapture(ev.pointerId); });
  cv.addEventListener("pointermove", function (ev) {
    if (!start) return; var p = pos(ev);
    sel = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
    draw();
  });
  cv.addEventListener("pointerup", function () {
    start = null;
    if (sel && (sel.w < 15 || sel.h < 15)) { sel = null; draw(); return; }
    if (AI && sel) {
      frames.push(sel); sel = null; draw();
      status(frames.length + (frames.length === 1 ? " lente atzīmēta." : " lentes atzīmētas.") + " Atzīmē nākamo vai spied «Nolasīt ar AI».");
    }
  });

  // Crop the frame from the full-size photo, enlarge it and turn it into clean
  // black-on-white text: grey, contrast stretched, threshold.
  function prepared(mode) {
    var r = sel ? { x: sel.x / scale, y: sel.y / scale, w: sel.w / scale, h: sel.h / scale } : { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
    var k = Math.min(2, 4000 / Math.max(r.w, r.h));
    var c = document.createElement("canvas");
    c.width = Math.round(r.w * k); c.height = Math.round(r.h * k);
    var x = c.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    var d = x.getImageData(0, 0, c.width, c.height), p = d.data, n = p.length / 4, hist = new Uint32Array(256), g = new Uint8Array(n);
    for (var i = 0; i < n; i++) { var v = (p[i * 4] * 299 + p[i * 4 + 1] * 587 + p[i * 4 + 2] * 114) / 1000 | 0; g[i] = v; hist[v]++; }
    var lo = 0, hi = 255, acc = 0;
    for (lo = 0; lo < 255 && (acc += hist[lo]) < n * 0.02; lo++);
    for (acc = 0, hi = 255; hi > 0 && (acc += hist[hi]) < n * 0.02; hi--);
    var span = Math.max(1, hi - lo), W = c.width, st2 = new Uint8ClampedArray(n);
    for (i = 0; i < n; i++) st2[i] = (g[i] - lo) * 255 / span;
    for (i = 0; i < n; i++) {
      var o;
      if (mode === "sharp") {
        // Grey with a light sharpen: keeps thin digits that a hard threshold loses.
        var up = i - W >= 0 ? st2[i - W] : st2[i], dn = i + W < n ? st2[i + W] : st2[i];
        var lf = i % W ? st2[i - 1] : st2[i], rt = (i + 1) % W ? st2[i + 1] : st2[i];
        o = Math.max(0, Math.min(255, 5 * st2[i] - up - dn - lf - rt));
      } else {
        o = st2[i] > 150 ? 255 : 0;
      }
      p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = o;
    }
    x.putImageData(d, 0, 0);
    return c;
  }

  // ---------- reading the numbers ----------
  function norm(s) {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
      .replace(/P[UW]N/g, "PVN").replace(/\bKOPA\b/g, "KOPA");
  }
  var MONEY = /-?\d+[.,]\s?\d{2}(?!\d)/g;
  function monies(line) { return (line.match(MONEY) || []).map(function (m) { return parseFloat(m.replace(/\s/g, "").replace(",", ".")); }); }
  function last(line) { var m = monies(line); return m.length ? m[m.length - 1] : NaN; }
  function r2(n) { return Math.round(n * 100) / 100; }

  function parse(text) {
    var raw = text.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var L = raw.map(norm);
    var find = function (re, from, to) { var end = Math.min(L.length, to == null || to < 0 ? L.length : to); for (var i = Math.max(0, from || 0); i < end; i++) if (re.test(L[i])) return i; return -1; };
    var after = function (i, ahead) { if (i < 0) return NaN; for (var k = 0; k <= (ahead == null ? 2 : ahead) && i + k < L.length; k++) { var v = last(L[i + k]); if (!isNaN(v)) return v; } return NaN; };
    var all = L.join("\n");
    var west = /REGISTR|KOPSUMMA|NODALAM|BANKAS KARTES|IESLEGSANA|VEIDIEM|NAUDA KAST/.test(all);
    var out = { layout: west ? "fam" : "classic", date: "", no: "", gross: NaN, net: NaN, vat: NaN, dep: NaN, neg: NaN, cash: NaN, card: NaN, gt: NaN,
      total: NaN, drawer: NaN, float: NaN, rateLine: [] };
    // A line with three amounts where net + VAT = gross and VAT is about 21%:
    // the VAT line, whatever its label was read as.
    var triple = null;
    L.forEach(function (l) {
      var m = monies(l);
      for (var a = 0; a + 2 < m.length && !triple; a++) {
        var n = m[a], v = m[a + 1], g = m[a + 2];
        if (g > 0 && Math.abs(n + v - g) < 0.02 && Math.abs(v - (g - g / 1.21)) <= 0.15 + g * 0.0002) triple = [n, v, g];
      }
    });

    if (!west) {
      out.gross = after(find(/^AR PVN KOPA/), 0);
      out.net = after(find(/^BEZ PVN KOPA/), 0);
      out.vat = after(find(/^PVN KOPA/), 0);
      var ng = after(find(/NEGATIV/), 2); if (!isNaN(ng)) out.neg = Math.abs(ng);
      var mv = find(/MAKSAJUMU/), end = find(/IELIKT|NAUDA KAS/, mv < 0 ? 0 : mv + 1);
      if (mv >= 0) {
        out.cash = after(find(/SK\.?\s*NAUDA/, mv, end < 0 ? undefined : end), 2);
        out.card = after(find(/KARTE/, mv, end < 0 ? undefined : end), 2);
      }
      out.gt = after(find(/REALIZACIJAS GT|IJAS GT|GT RADIT/), 3);
      if (!(out.gt > 1000)) { var bg = all.match(/\b\d{6,7}[.,]\s?\d{2}\b/g); if (bg) out.gt = parseFloat(bg[0].replace(/\s/g, "").replace(",", ".")); }
      var z = /[Z2]1\s*[:;.]\s*(\d{3,5})/.exec(all); if (z) out.no = z[1];
      var pd = /(\d{2})\.\s?(\d{2})\.\s?(20\d{2})\s+\d{1,2}:\d{2}/.exec(all);
      if (pd) out.date = pd[3] + "-" + pd[2] + "-" + pd[1];
      else {
        var ids = all.match(/\d{0,4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/g);
        if (ids) { var q = /(\d{0,4})-(\d{2})-(\d{2})/.exec(ids[ids.length - 1]); out.date = (q[1].length === 4 ? q[1] : String(new Date().getFullYear())) + "-" + q[2] + "-" + q[3]; }
      }
    } else {
      var tk = find(/PERIODA.*KOPSUMMA/); if (tk < 0) tk = find(/KOPSUMMA|REGISTR/);
      out.total = after(tk, 1);
      // On the total line a lost comma reads as "81 50".
      if (isNaN(out.total) && tk >= 0) { var sp = /(\d{1,5})\s(\d{2})\s*\W*$/.exec(L[tk]); if (sp) out.total = parseFloat(sp[1] + "." + sp[2]); }
      var ai = find(/^A\s*\(?\s*21/);
      if (ai >= 0) {
        var m = monies(L[ai]);
        out.rateLine = m;
        if (m.length >= 3) { out.net = m[m.length - 3]; out.vat = m[m.length - 2]; out.gross = m[m.length - 1]; }
        else if (m.length === 2) { out.net = m[0]; out.vat = m[1]; }
      }
      // Money in the drawer minus the change float = cash taken (a second
      // source for cash when its own line is misread).
      out.drawer = after(find(/NAUDA KAST/), 0);
      var fl = -1; for (var j = 0; j < L.length; j++) if (/AS\s+NAUDA/.test(L[j]) && !/KAST|SK/.test(L[j])) { fl = j; break; }
      out.float = after(fl, 0);
      var dp = after(find(/DEP[OU]Z|IEPAKOJ/), 0); if (isNaN(dp)) dp = after(find(/NEAPL/), 0);
      if (!isNaN(dp)) out.dep = dp;
      // Payments: the first amount after "pēc norēķinu veidiem" is cash, the
      // first one after "Bankas kartes" is card, both before the departments.
      var pv = find(/VEIDIEM|NORE.?KINU/), bk = find(/BANKAS|KARTES/, pv < 0 ? 0 : pv), dept = find(/NODAL/, pv < 0 ? 0 : pv);
      var firstMoney = function (from, to) { var end = Math.min(L.length, to < 0 ? L.length : to); for (var i = Math.max(0, from); i < end; i++) { var v = last(L[i]); if (!isNaN(v)) return v; } return NaN; };
      if (pv >= 0) out.cash = firstMoney(pv + 1, bk >= 0 ? bk : dept);
      if (bk >= 0) out.card = firstMoney(bk, dept >= 0 ? dept : bk + 4);
      // An amount printed on the same line as its label is the surest reading.
      for (var q = 0; q < L.length; q++) {
        var lv = last(L[q]);
        if (isNaN(lv)) continue;
        if (/NAUDA\s*EUR|SK\W*NAUDA/.test(L[q])) { out.cash = lv; out.cashSure = true; }
        if (/KARTE/.test(L[q]) && q > pv) { out.card = lv; out.cardSure = true; }
      }
      var at = after(find(/ATMAKSAT/), 0); if (at > 0) out.neg = at;
      var gi = find(/^[GO0]T\b/); out.gt = gi >= 0 ? last(L[gi]) : NaN;
      if (!(out.gt > 1000)) { var big = all.match(/\b\d{6,8}[.,]\s?\d{2}\b/g); if (big) out.gt = parseFloat(big[big.length - 1].replace(/\s/g, "").replace(",", ".")); }
      var xn = /X\s*-\s*0*(\d{2,5})/.exec(all) || /PARSKAT\S*\s+NR\.?\s*X?\s*-?\s*0*(\d{3,6})/.exec(all); if (xn) out.no = xn[1];
      // The report's print time is the last date on the tape; the year is often
      // misread ("026", "6026"), so a year that isn't 20xx becomes this year.
      var ds = all.match(/\d{0,4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/g);
      if (ds) {
        var dm = /(\d{0,4})-(\d{2})-(\d{2})/.exec(ds[ds.length - 1]);
        var yr = /^20\d{2}$/.test(dm[1]) ? dm[1] : String(new Date().getFullYear());
        if (+dm[2] >= 1 && +dm[2] <= 12 && +dm[3] >= 1 && +dm[3] <= 31) out.date = yr + "-" + dm[2] + "-" + dm[3];
      }
    }
    if (triple && (isNaN(out.gross) || isNaN(out.net) || isNaN(out.vat))) { out.net = triple[0]; out.vat = triple[1]; out.gross = triple[2]; }
    // Without a readable total, cash + card is the total.
    if (isNaN(out.total) && isNaN(out.gross) && !isNaN(out.cash) && !isNaN(out.card)) out.total = r2(out.cash + out.card);
    return out;
  }

  // Two Tesseract passes of the same tape: take each field from whichever pass
  // has it, a labelled cash / card reading over a guessed one, and for the cash
  // / card pair prefer the one that adds up. settle() then checks the result.
  function merge(a, b) {
    var o = { unreadAmounts: [] }, k;
    for (k in a) o[k] = (typeof a[k] === "number" ? !isNaN(a[k]) : !!a[k]) ? a[k] : b[k];
    o.unreadAmounts = [];
    if (b.cashSure && !a.cashSure) { o.cash = b.cash; o.cashSure = true; }
    if (b.cardSure && !a.cardSure) { o.card = b.card; o.cardSure = true; }
    if (!(o.gt > 1000)) o.gt = b.gt > 1000 ? b.gt : o.gt;
    o.rateLine = (a.rateLine || []).concat(b.rateLine || []);
    var dep = isNaN(o.dep) ? 0 : o.dep, neg = isNaN(o.neg) ? 0 : o.neg;
    var gross = !isNaN(o.gross) ? o.gross : !isNaN(o.total) ? o.total - dep + neg : NaN;
    if (!isNaN(gross)) {
      var sum = r2(gross + dep - neg), best = null;
      [a.cash, b.cash].forEach(function (c) { [a.card, b.card].forEach(function (d) {
        if (!isNaN(c) && !isNaN(d) && Math.abs(r2(c + d) - sum) < 0.011) best = [c, d];
      }); });
      if (best) { o.cash = best[0]; o.card = best[1]; }
    }
    return o;
  }
  function settle(o) {
    // Values a daily report can't have are misreads (e.g. a neighbouring tape
    // or the GT landing in the wrong field): drop them before any arithmetic.
    var bad = function (v, lo, hi) { return !isNaN(v) && (v < lo || v > hi); };
    ["gross", "net", "vat", "cash", "card", "total", "drawer", "float"].forEach(function (f) { if (bad(o[f], 0, 50000)) o[f] = NaN; });
    if (bad(o.dep, 0, 200)) o.dep = NaN;
    if (bad(o.neg, 0, 5000)) o.neg = NaN;
    if (!isNaN(o.gt) && o.gt < 1000) o.gt = NaN;
    if (!isNaN(o.dep) && !isNaN(o.total) && o.dep > o.total) o.dep = NaN;
    var notes = [], dep = isNaN(o.dep) ? 0 : o.dep, neg = isNaN(o.neg) ? 0 : o.neg;
    if (isNaN(o.gross) && !isNaN(o.total)) { o.gross = r2(o.total - dep + neg); notes.push("ar PVN no kopsummas"); }
    if (!isNaN(o.gross) && o.gross <= 0) o.gross = NaN;
    if (!isNaN(o.gross)) {
      var tol = Math.max(0.05, o.gross * 0.003), expVat = r2(o.gross - o.gross / 1.21);
      var okVat = !isNaN(o.vat) && Math.abs(o.vat - expVat) <= tol, okNet = !isNaN(o.net) && Math.abs(o.net - (o.gross - expVat)) <= tol;
      if (!okVat && !okNet) {
        // A value on the VAT-rate line that looks like the VAT or the net amount.
        (o.rateLine || []).forEach(function (v) {
          if (!okVat && Math.abs(v - expVat) <= tol) { o.vat = v; okVat = true; }
          else if (!okNet && Math.abs(v - (o.gross - expVat)) <= tol) { o.net = v; okNet = true; }
        });
      }
      if (!(okVat && okNet && Math.abs(r2(o.net + o.vat) - o.gross) < 0.011)) {
        if (okVat) { o.net = r2(o.gross - o.vat); notes.push("bez PVN = ar PVN − PVN"); }
        else if (okNet) { o.vat = r2(o.gross - o.net); notes.push("PVN = ar PVN − bez PVN"); }
        else { o.net = NaN; o.vat = NaN; notes.push("bez PVN un PVN aprēķināti no 21%"); }
      }
    }
    var sum = isNaN(o.gross) ? NaN : r2(o.gross + dep - neg);
    if (!isNaN(sum) && !isNaN(o.drawer) && !isNaN(o.float) && o.drawer >= o.float) {
      var alt = r2(o.drawer - o.float);
      var cashFits = !isNaN(o.cash) && !isNaN(o.card) && Math.abs(r2(o.cash + o.card) - sum) < 0.011;
      if (!cashFits && alt <= sum && (isNaN(o.card) || Math.abs(r2(alt + o.card) - sum) < 0.011)) {
        o.cash = alt; notes.push("sk. nauda = nauda kastē − maiņas nauda");
        if (isNaN(o.card) || Math.abs(r2(o.cash + o.card) - sum) >= 0.011) { o.card = r2(sum - alt); notes.push("kartes = summa − sk. nauda"); }
      }
    }
    if (!isNaN(sum)) {
      if (isNaN(o.cash) && !isNaN(o.card)) { o.cash = r2(sum - o.card); notes.push("sk. nauda = summa − kartes"); }
      else if (isNaN(o.card) && !isNaN(o.cash)) { o.card = r2(sum - o.cash); notes.push("kartes = summa − sk. nauda"); }
    }
    ["date", "no", "gt"].forEach(function (f) { if (!o[f] || (typeof o[f] === "number" && isNaN(o[f]))) notes.push("nav nolasīts: " + { date: "datums", no: "nr.", gt: "GT" }[f]); });
    return notes;
  }

  function toRow(o, notes, source) {
    var regs = K.st().regs, key = function (s) { return String(s || "").toLowerCase().replace(/[^a-zāčēģīķļņšūž0-9]/g, ""); };
    var reg = o.regName ? regs.findIndex(function (g) { var a = key(g.name), b = key(o.regName); return a && b && (a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0); }) : -1;
    // Offline: the register whose tape layout matches ("fam": "Reģistrēto
    // darījumu kopsumma" tapes, "classic": "X PĀRSKATS / NODAĻU" tapes).
    if (reg < 0 && o.layout) reg = regs.findIndex(function (g) { return g.layout === o.layout; });
    if (reg < 0) reg = 0;
    var s = function (v) { return v == null || (typeof v === "number" && isNaN(v)) ? "" : typeof v === "number" ? v.toFixed(2) : String(v); };
    return { reg: reg, date: o.date || "", no: o.no || "", gross: s(o.gross), net: s(o.net), vat: s(o.vat), dep: s(o.dep), neg: s(o.neg), cash: s(o.cash), card: s(o.card), gt: s(o.gt),
      ocr: (source || "No foto") + (notes.length ? ": " + notes.join("; ") : "") };
  }

  // ---------- buttons ----------
  // The message shows at the top and right next to the «Nolasīt» button.
  function status(t, cls) {
    var h = '<span class="' + (cls || "muted") + '">' + t + "</span>";
    $("ocrMsg").innerHTML = h; $("ocrMsg2").innerHTML = h;
  }
  $("ocrPick").onclick = function () { $("ocrFile").click(); };
  // Scanned PDFs: every page becomes an image here in the browser (pdf.js),
  // then it is framed and read like a photo.
  function isPdf(f) { return /pdf$/i.test(f.type || "") || /\.pdf$/i.test(f.name || ""); }
  async function pdfPages(f) {
    var lib = window.pdfjsLib;
    if (!lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = blobUrl("b64pdfworker", "text/javascript");
    var doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise, out = [];
    for (var i = 1; i <= doc.numPages; i++) {
      var page = await doc.getPage(i), v = page.getViewport({ scale: 1 });
      var vp = page.getViewport({ scale: Math.min(5, 3200 / Math.max(v.width, v.height)) });
      var c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      var blob = await new Promise(function (r) { c.toBlob(r, "image/jpeg", 0.92); });
      out.push(new File([blob], f.name.replace(/\.pdf$/i, "") + " - " + i + ". lpp.jpg", { type: "image/jpeg" }));
    }
    return out;
  }
  $("ocrFile").onchange = async function () {
    var picked = Array.prototype.slice.call(this.files); this.value = "";
    if (!picked.some(isPdf)) { files = picked; fileIdx = 0; if (files.length) showFile(); return; }
    status("Atver PDF...");
    try {
      var all = [];
      for (var i = 0; i < picked.length; i++) all = all.concat(isPdf(picked[i]) ? await pdfPages(picked[i]) : [picked[i]]);
      files = all; fileIdx = 0; status(""); if (files.length) showFile();
    } catch (e) { status("Neizdevās atvērt PDF: " + (e && e.message ? e.message : e), "st-bad"); }
  };
  $("ocrNext").onclick = function () { fileIdx++; showFile(); };
  // ---------- reading with AI through Shadowy ----------
  // The photo (or the framed part) goes to Shadowy as a JPEG, at most 2400 px
  // on the long side; Shadowy sends it to Azure OpenAI in the EU and returns
  // only the numbers. Several tapes on one photo come back as several rows.
  function photoForAi(f) {
    var r = f ? { x: f.x / scale, y: f.y / scale, w: f.w / scale, h: f.h / scale } : { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
    var k = Math.min(1, 2400 / Math.max(r.w, r.h));
    var c = document.createElement("canvas");
    c.width = Math.round(r.w * k); c.height = Math.round(r.h * k);
    var x = c.getContext("2d"); x.imageSmoothingQuality = "high";
    x.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.88);
  }
  var LV_FIELD = { register: "kase", date: "datums", number: "nr.", gross: "ar PVN", net: "bez PVN", vat: "PVN", deposit: "depozīts", refunds: "negatīvie", cash: "sk. nauda", card: "kartes", gt: "GT" };
  // One request per framed tape (the service shrinks a whole photo so far that
  // narrow tapes become unreadable), three at a time.
  async function readOne(f) {
    var res = await fetch("/api/tools/kases/recognize", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: photoForAi(f), registers: K.st().regs.map(function (g) { return g.hint ? g.name + " (" + g.hint + ")" : g.name; }) })
    });
    var data = {};
    try { data = await res.json(); } catch (e) {}
    if (res.status === 401) throw new Error("Sesija beigusies. Pieslēdzies Shadowy no jauna un atver rīku vēlreiz.");
    if (!res.ok) throw new Error(data.error || "Neizdevās nolasīt foto.");
    return data.reports || [];
  }
  var AI_AMOUNTS = { gross: "ar PVN", net: "bez PVN", vat: "PVN", dep: "depozīts",
    neg: "negatīvie", cash: "sk. nauda", card: "kartes", gt: "GT" };

  // Makes one AI reading add up. A report must satisfy:
  //   cash = drawer cash - change put in + cash taken out   (when read)
  //   cash + card = ar PVN + deposit - refunds
  //   VAT is about 21% of ar PVN (within item rounding), bez PVN = ar PVN - VAT
  // The model sometimes gives the report total (with deposit) as ar PVN, reads
  // "anulēts" as a refund or swaps cash and card. The combination that meets
  // the rules is kept and every change is noted on the row. derived = values
  // were worked out rather than confirmed by the receipt's own sums.
  function vatOk(g, v) { return !isNaN(g) && !isNaN(v) && Math.abs(v - (g - g / 1.21)) <= 0.15 + g * 0.0002; }
  function resolveAi(o, p) {
    var notes = [], derived = false, n = function (v) { return typeof v === "number" ? v : NaN; };
    var eq = function (a, b) { return !isNaN(a) && !isNaN(b) && Math.abs(r2(a) - r2(b)) < 0.011; };
    var f2 = function (v) { return isNaN(v) ? "-" : v.toFixed(2); };
    var D = isNaN(o.dep) ? 0 : o.dep, R = isNaN(o.neg) ? 0 : o.neg, origCash = o.cash, origCard = o.card, origGross = o.gross;
    // A "refund" equal to the voided amount ("anulēts") is that same line read twice.
    if (R && eq(R, n(p.voided))) { notes.push("negatīvie notīrīti: tā ir anulētā summa (" + f2(R) + ")"); o.neg = NaN; R = 0; }

    var nv = !isNaN(o.net) && !isNaN(o.vat) ? r2(o.net + o.vat) : NaN;
    var grossC = [o.gross, r2(o.gross - D), nv, r2(nv - D)].filter(function (v, i, a) { return !isNaN(v) && v > 0 && a.indexOf(v) === i; });
    var sumMax = Math.max.apply(null, grossC.concat([0])) + D;
    var drawer = n(p.drawer), cin = n(p.cash_in), cout = n(p.cash_out);
    var cashX = !isNaN(drawer) && !isNaN(cin) ? r2(drawer - cin + (isNaN(cout) ? 0 : cout)) : NaN;
    if (isNaN(cashX) || cashX < 0 || cashX > sumMax + 0.01) cashX = NaN;

    var uniq = function (a) { return a.filter(function (v, i) { return !isNaN(v) && a.indexOf(v) === i; }); };
    var cashC = uniq([cashX, origCash, origCard]), cardC = uniq([origCard, origCash]), refC = R ? [R, 0] : [0];
    var found = null;
    search: for (var a = 0; a < cashC.length; a++) for (var c = 0; c < cardC.length; c++) for (var g = 0; g < grossC.length; g++) for (var r = 0; r < refC.length; r++) {
      if (eq(r2(cashC[a] + cardC[c]), r2(grossC[g] + D - refC[r]))) { found = { cash: cashC[a], card: cardC[c], gross: grossC[g], neg: refC[r] }; break search; }
    }
    if (found) {
      o.cash = found.cash; o.card = found.card; o.gross = found.gross;
      if (found.neg !== R) { notes.push("negatīvie notīrīti (AI nolasīja " + f2(R) + ")"); o.neg = NaN; R = 0; }
    } else if (grossC.length) {
      // Nothing adds up as read: keep the gross that fits the VAT and work out
      // one payment from the other. These values still need a look.
      var gB = !isNaN(nv) && vatOk(nv, o.vat) ? nv : vatOk(o.gross, o.vat) ? o.gross : grossC[0];
      o.gross = gB;
      if (!isNaN(cashX) && (isNaN(origCard) || eq(origCard, cashX))) { o.cash = cashX; o.card = r2(gB + D - R - cashX); }
      else if (!isNaN(origCard) && gB + D - R - origCard >= 0) { o.card = origCard; o.cash = r2(gB + D - R - origCard); }
      derived = true;
      notes.push("maksājumi aprēķināti, jo nolasītie nesakrīt ar summu");
    }
    if (!eq(o.gross, origGross) && !isNaN(origGross)) notes.push("ar PVN koriģēts (AI nolasīja " + f2(origGross) + ")");
    if (!eq(o.cash, origCash) && !isNaN(o.cash)) notes.push(eq(o.cash, origCard) && eq(o.card, origCash) ? "sk. nauda un kartes samainītas vietām" : "sk. nauda koriģēta (AI nolasīja " + f2(origCash) + ")");
    else if (!eq(o.card, origCard) && !isNaN(o.card)) notes.push("kartes koriģētas (AI nolasīja " + f2(origCard) + ")");
    if (!isNaN(o.gross) && !isNaN(o.vat) && !eq(r2((isNaN(o.net) ? 0 : o.net) + o.vat), o.gross) && vatOk(o.gross, o.vat)) {
      notes.push("bez PVN = ar PVN − PVN"); o.net = r2(o.gross - o.vat);
    }
    return { notes: notes.concat(settle(o)), derived: derived };
  }

  function buildRow(p) {
    var unclear = new Set(p.unclear || []);
    var n = function (f) { return !unclear.has(f) && typeof p[f] === "number" ? p[f] : NaN; };
    var iso = function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d || "") ? d : ""; };
    var printed = iso(p.date), opened = iso(p.opened);
    var o = { regName: p.register,
      date: printed || opened, no: p.number || "", gross: n("gross"), net: n("net"), vat: n("vat"),
      dep: n("deposit"), neg: n("refunds"), cash: n("cash"), card: n("card"), gt: n("gt"),
      total: NaN, drawer: NaN, float: NaN, rateLine: [] };
    var res = resolveAi(o, p);
    var eq = function (a, b) { return !isNaN(a) && !isNaN(b) && Math.abs(r2(a) - r2(b)) < 0.011; };
    var D = isNaN(o.dep) ? 0 : o.dep, R = isNaN(o.neg) ? 0 : o.neg;
    var row = toRow(o, res.notes, "No foto (AI)");
    row.unreadAmounts = [["deposit", "dep"], ["refunds", "neg"]].filter(function (pair) {
      return unclear.has(pair[0]) && row[pair[1]] === "";
    }).map(function (pair) { return pair[1]; });
    if (printed && opened && printed !== opened) row.altDate = opened;
    // Confirmed by the receipt itself: VAT fits, the parts add up and the payments match.
    row._fits = !res.derived && vatOk(o.gross, o.vat) && eq(r2(o.net + o.vat), o.gross) && eq(r2(o.cash + o.card), r2(o.gross + D - R));
    row._fixes = res.notes.length;
    return row;
  }

  // Each tape is read twice. When the readings agree the row is kept as it
  // is. When they differ, a reading that is confirmed by the receipt's own sums
  // wins (the difference is noted); if neither is, the disputed amounts are
  // left empty to be typed in from the photo.
  function pickPair(a, b) {
    var clean = function (r) { delete r._fits; delete r._fixes; return r; };
    var note = function (r, t) { r.ocr += (r.ocr.indexOf(":") >= 0 ? "; " : ": ") + t; };
    if (!b) return clean(a);
    var diff = Object.keys(AI_AMOUNTS).filter(function (f) {
      // An omitted optional field and a printed zero have the same meaning.
      if ((f === "dep" || f === "neg") && !Number(a[f]) && !Number(b[f])) return false;
      return a[f] !== b[f];
    });
    if (!diff.length) return clean(a);
    var names = diff.map(function (f) { return AI_AMOUNTS[f]; }).join(", ");
    if (a._fits || b._fits) {
      var best = a._fits && b._fits ? (a._fixes <= b._fixes ? a : b) : a._fits ? a : b;
      note(best, "divi nolasījumi atšķīrās (" + names + "), paturēts tas, kas sakrīt ar summām");
      return clean(best);
    }
    a.unreadAmounts = Array.from(new Set(a.unreadAmounts.concat(b.unreadAmounts, diff.filter(function (f) { return f === "dep" || f === "neg"; }))));
    diff.concat(a.unreadAmounts).forEach(function (f) { a[f] = ""; });
    note(a, "divi nolasījumi atšķīrās: " + names + " - ievadi pēc foto");
    return clean(a);
  }

  async function aiRead() {
    var list = frames.length ? frames.slice() : [null], done = 0, rows = [], failed = [];
    status(list.length > 1 ? "Nolasa " + list.length + " lentes ar AI (Azure ES)..." : "Nolasa ar AI (Azure ES)... līdz 30 sekundēm.");
    var queue = list.map(function (f, i) { return { f: f, i: i }; });
    async function worker() {
      while (queue.length) {
        var job = queue.shift();
        try {
          var both = await Promise.all([readOne(job.f), readOne(job.f).catch(function () { return null; })]);
          var A = both[0].map(buildRow), B = (both[1] || []).map(buildRow);
          A.forEach(function (a, k) {
            var b = B.find(function (x) { return a.no && x.no === a.no && x.reg === a.reg; });
            if (!b && A.length === 1 && B.length === 1) b = B[0];
            var r = pickPair(a, b); r._order = job.i * 100 + k; rows.push(r);
          });
        } catch (e) { failed.push(job.i + 1); if (/Sesija/.test(e.message)) { queue.length = 0; throw e; } }
        done++;
        if (list.length > 1) status("Nolasītas " + done + " no " + list.length + " lentēm...");
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    rows.sort(function (a, b) { return a._order - b._order; });
    rows.forEach(function (r) { delete r._order; });
    if (!rows.length) {
      status(failed.length ? "Neizdevās nolasīt. Pamēģini vēlreiz pēc brīža." : "Foto netika atrasts neviens kases pārskats. Pārbaudi, vai foto ir skaidrs.", failed.length ? "st-bad" : "st-warn");
      return;
    }
    var st = K.st(); K.set(st.rows.concat(rows));
    status("Pievienoti " + rows.length + " pārskati." + (failed.length ? " Neizdevās lente(s): " + failed.join(", ") + "." : "") +
      (list[0] === null ? " Precīzāk: apvelc katru lenti ar savu rāmi." : "") + " Salīdzini katru rindu ar foto un spied «Pareizi».", failed.length ? "st-warn" : "st-ok");
    sel = null; frames = []; draw();
  }
  if ($("ocrClear")) $("ocrClear").onclick = function () { frames = []; sel = null; if (img) draw(); status(""); };

  $("ocrRead").onclick = async function () {
    if (!img) return;
    if (AI) {
      var bt = this; bt.disabled = true;
      try { await aiRead(); } catch (e) { status("Neizdevās nolasīt: " + (e && e.message ? e.message : e), "st-bad"); }
      finally { bt.disabled = false; }
      return;
    }
    // A tape is long and narrow. A wide photo without a frame almost always
    // holds several tapes, so ask for a frame before reading anything.
    if (!sel && img.naturalWidth / img.naturalHeight > 0.7) {
      status("Apvelc ar peli rāmi ap vienu lenti, tad spied «Nolasīt».", "st-warn");
      return;
    }
    var b = this; b.disabled = true;
    try {
      var w = await getWorker(status);
      status("Nolasa...");
      var t1 = (await w.recognize(prepared("sharp"))).data.text;
      var t2 = (await w.recognize(prepared("thr"))).data.text;
      $("ocrText").textContent = t1 + "\n----\n" + t2;
      // Several tapes in one frame give mixed numbers: each tape starts with
      // the company header, so two headers mean "frame one tape".
      // The header word is the firm's name from the settings (first 5 letters).
      var firm = norm(String((window.__kases && window.__kases.st().s.partner) || "")).replace(/[^A-Z]/g, "").slice(0, 5);
      var count = function (t) { return firm.length >= 3 ? norm(t).split(firm).length - 1 : 0; };
      var heads = Math.max(count(t1), count(t2));
      if (heads >= 2) {
        status("Rāmī ir vairākas lentes. Apvelc rāmi ap vienu lenti un spied «Nolasīt» vēlreiz.", "st-bad");
        return;
      }
      var o = merge(parse(t1), parse(t2)), notes = settle(o);
      // Add whatever was read; empty fields are filled in by hand from the
      // photo, which stays on screen.
      if (isNaN(o.gross)) notes.unshift("nav nolasīts: ar PVN");
      var row = toRow(o, notes);
      row.unreadAmounts = o.unreadAmounts;
      var st = K.st(); K.set(st.rows.concat([row]));
      var missing = ["gross", "cash", "card", "gt", "date"].filter(function (f) { return !row[f]; }).length;
      status("Pievienots: " + st.regs[row.reg].name + (row.date ? " " + row.date.split("-").reverse().join(".") : "") + ", ar PVN " + (row.gross || "?") + ". " +
        (missing ? "Daļa skaitļu nav nolasīta: ieraksti tos tabulā pēc foto, tad spied «Pareizi»." : "Pārbaudi rindu tabulā un spied «Pareizi»."), missing ? "st-warn" : "st-ok");
      sel = null; draw();
    } catch (e) {
      status("Neizdevās nolasīt: " + (e && e.message ? e.message : e), "st-bad");
    } finally { b.disabled = false; }
  };

  if (AI) { $("ocrRead").textContent = "Nolasīt ar AI"; $("ocrClear").hidden = false; }

  window.__kasesOcr = { parse: parse, settle: settle, merge: merge,
    // Frame in photo pixels (used by tests).
    select: function (x, y, w, h) { var f = { x: x * scale, y: y * scale, w: w * scale, h: h * scale }; if (AI) frames.push(f); else sel = f; draw(); } };
})();
