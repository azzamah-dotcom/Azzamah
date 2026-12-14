(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var chipsEl = $("chips"), listEl = $("list");

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  // ---------- data: cached copy first, then the shared list from the server ----------
  var saved = null;         // last known shared list
  var data = null;          // working copy (differs from saved only while editing)
  var editing = false, removed = {};
  try { saved = JSON.parse(lsGet("azkar-data") || "null"); } catch (e) {}

  function setSaved(d) {
    saved = d;
    lsSet("azkar-data", JSON.stringify(d));
    if (!editing) data = clone(d);
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function fetchShared(manual) {
    return fetch("azkar.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) {
        // The server's list always wins, except for a few minutes right after this phone saved
        // its own edit (the site takes a minute or two to publish it).
        var justSaved = Date.now() - (parseInt(lsGet("azkar-saved-at") || "0", 10) || 0) < 10 * 60000;
        if (!saved || !justSaved || (d.version || 0) >= (saved.version || 0)) {
          var changed = !saved || JSON.stringify(d) !== JSON.stringify(saved);
          setSaved(d);
          if (changed && !editing) render();
          if (manual) toast(changed ? "تم تحديث القائمة" : "القائمة محدّثة");
        } else if (manual) toast("القائمة محدّثة");
      })
      .catch(function () {
        if (!saved) $("catTitle").textContent = "تعذّر تحميل الأذكار. تأكد من الاتصال بالإنترنت ثم أعد فتح التطبيق.";
        else if (manual) toast("لا يوجد اتصال، تُعرض آخر نسخة محفوظة");
      });
  }

  // ---------- per-viewer counters, reset daily ----------
  function todayStr() { var d = new Date(); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
  var prog = { date: todayStr(), left: {} };
  try {
    var p = JSON.parse(lsGet("azkar-progress") || "null");
    if (p && p.date === prog.date) prog = p;
  } catch (e) {}
  function saveProg() { lsSet("azkar-progress", JSON.stringify(prog)); }
  function checkDay() { if (prog.date !== todayStr()) { prog = { date: todayStr(), left: {} }; saveProg(); render(); } checkSlot(); }
  // The prayer whose time we are in now (before Fajr it is still last night's Isha).
  function prayerSlot() {
    if (!ptTimes) return null;
    var now = Date.now(), cur = "isha";
    ["fajr", "dhuhr", "asr", "maghrib", "isha"].forEach(function (k) { if (ptTimes.today[k].getTime() <= now) cur = k; });
    return cur;
  }
  // How many times for this dhikr now (some are read more after certain prayers).
  function countOf(it) {
    var sl = it.nx ? prayerSlot() : null;
    return sl && it.nx[sl] ? it.nx[sl] : it.n;
  }
  function left(it) { var n = countOf(it), l = prog.left[it.id]; return l == null ? n : Math.min(l, n); }
  // "After prayer" counters start fresh each time a new prayer comes in.
  function checkSlot() {
    var sl = prayerSlot();
    if (!sl) return;
    var key = sl === "isha" && Date.now() < ptTimes.today.fajr.getTime() ? "prev-isha" : todayStr() + sl;
    if (prog.slot === key) return;
    var had = prog.slot != null;
    prog.slot = key;
    if (had && data) data.items.forEach(function (it) { if (it.c === "prayer") delete prog.left[it.id]; });
    saveProg();
    if (had && data && !editing && currentCat && location.hash === "#prayer") render();
  }

  // ---------- personal duas (kept on this phone only) ----------
  function myDuas() {
    try { var a = JSON.parse(lsGet("azkar-mine") || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  function saveMyDuas(a) { lsSet("azkar-mine", JSON.stringify(a)); }

  function currentCat() {
    var h = decodeURIComponent(location.hash.slice(1));
    if (h === "mine") return "mine";
    if (h === "friday" && new Date().getDay() !== 5) return data.cats[0].id;
    return data.cats.some(function (c) { return c.id === h; }) ? h : data.cats[0].id;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  // Short chip names so every section fits in two rows without scrolling.
  function chipLabel(c) {
    if (c.short) return c.short;
    if (c.id === "quran") return "أدعية قرآنية";
    return c.name.replace(/^أذكار\s+/, "").replace(/^يوم\s+/, "");
  }
  // A soft fade on the far edge tells there are more sections to swipe to.
  function updateChipFade() {
    var rest = chipsEl.scrollWidth - chipsEl.clientWidth - Math.abs(chipsEl.scrollLeft);
    chipsEl.classList.toggle("more", rest > 4);
  }
  chipsEl.addEventListener("scroll", updateChipFade, { passive: true });
  window.addEventListener("resize", updateChipFade);
  function renderChips(cat) {
    chipsEl.textContent = "";
    // The Ramadan section shows from the start of Sha'ban, and comes first during Ramadan.
    var ri = ramadanInfo(), cats = data.cats.slice();
    if (ri.on) cats.sort(function (a, b) { return (b.id === "ramadan") - (a.id === "ramadan"); });
    cats.forEach(function (c) {
      if (c.id === "ramadan" && !(ri.on || ri.soon || cat === "ramadan")) return;
      // The Friday section shows only on Friday, once opened from the Friday note or notification.
      if (c.id === "friday" && !(cat === "friday" && new Date().getDay() === 5)) return;
      var a = el("a", "chip", chipLabel(c));
      a.title = c.name;
      a.href = "#" + c.id;
      a.setAttribute("aria-current", c.id === cat ? "true" : "false");
      chipsEl.appendChild(a);
    });
    var my = el("a", "chip", "أدعيتي");
    my.href = "#mine";
    my.title = "أدعيتي الخاصة";
    my.setAttribute("aria-current", cat === "mine" ? "true" : "false");
    chipsEl.appendChild(my);
    var tbc = el("a", "chip", "المسبحة");
    tbc.href = "#tasbih";
    tbc.setAttribute("aria-current", cat === "tasbih" ? "true" : "false");
    chipsEl.appendChild(tbc);
    var pr = el("a", "chip", "المواقيت");
    pr.title = "أوقات الصلاة";
    pr.href = "#times";
    pr.setAttribute("aria-current", cat === "times" ? "true" : "false");
    chipsEl.appendChild(pr);
    var q = el("a", "chip", "القبلة");
    q.href = "#qibla";
    q.setAttribute("aria-current", cat === "qibla" ? "true" : "false");
    chipsEl.appendChild(q);
    var cur = chipsEl.querySelector('[aria-current="true"]');
    // Fill the first row, then the second, so the order reads across; extra columns are reached by swiping.
    var all = [].slice.call(chipsEl.children), half = Math.ceil(all.length / 2);
    all.forEach(function (c, i) { c.style.gridRow = i < half ? "1" : "2"; c.style.gridColumn = String((i < half ? i : i - half) + 1); });
    var on = chipsEl.querySelector('[aria-current="true"]');
    if (on) {
      var r = on.getBoundingClientRect(), box = chipsEl.getBoundingClientRect();
      if (r.left < box.left || r.right > box.right) chipsEl.scrollLeft += r.left < box.left ? r.left - box.left - 8 : r.right - box.right + 8;
    }
    updateChipFade();
    var dl = $("catList"); dl.textContent = "";
    data.cats.forEach(function (c) { var o = el("option"); o.value = c.name; dl.appendChild(o); });
  }

  function updateProgress(items) {
    var total = 0, doneN = 0;
    items.forEach(function (it) { if (removed[it.id]) return; total++; if (left(it) === 0) doneN++; });
    $("barFill").style.width = total ? (doneN / total * 100) + "%" : "0";
    $("progTxt").textContent = doneN + " / " + total;
  }

  function cardState(card, it) {
    var l = left(it);
    card.classList.toggle("done", l === 0);
    var n = countOf(it);
    card.querySelector(".ring").style.setProperty("--p", ((n - l) / n * 100).toFixed(1));
    card.querySelector(".ring span").textContent = l === 0 ? "✓" : (it.k === "task" ? "" : l);
    card.setAttribute("aria-label", "الباقي " + l + " من " + n);
  }

  function render() {
    if (!data) return;
    renderBannerData();
    $("fridayNote").hidden = !(new Date().getDay() === 5 && data.cats.some(function (c) { return c.id === "friday"; }) && location.hash !== "#friday");
    var view = location.hash === "#qibla" ? "qibla" : location.hash === "#times" ? "times" : location.hash === "#tasbih" ? "tasbih" : "adhkar";
    $("adhkarView").hidden = view !== "adhkar";
    $("tasbihView").hidden = view !== "tasbih";
    $("qiblaView").hidden = view !== "qibla";
    $("prayerView").hidden = view !== "times";
    $("nextPrayer").hidden = view === "times" || !ptTimes;
    if (view !== "adhkar") {
      renderChips(view);
      if (view === "qibla") openQibla(); else if (view === "tasbih") renderTasbih(); else { locate(); renderPrayer(); }
      $("addForm").hidden = true; $("editBar").hidden = !editing;
      return;
    }
    var cat = currentCat(), MINE = cat === "mine";
    $("rmPanel").hidden = cat !== "ramadan";
    if (cat === "ramadan") renderRamadan();
    var catObj = MINE ? { id: "mine", name: "أدعيتي" } : data.cats.filter(function (c) { return c.id === cat; })[0];
    renderChips(cat);
    var sl = cat === "prayer" ? prayerSlot() : null;
    $("catTitle").textContent = sl ? "أذكار بعد صلاة " + (sl === "dhuhr" && new Date().getDay() === 5 ? "الجمعة" : PNAMES[sl]) : catObj.name;
    // Some adhkar belong only to certain prayers (e.g. after Fajr and Maghrib); hide them after the others.
    var slotNow = cat === "prayer" ? prayerSlot() : null;
    var items = MINE ? myDuas() : data.items.filter(function (it) { return it.c === cat && (editing || !it.only || !slotNow || it.only.indexOf(slotNow) >= 0); });
    listEl.textContent = "";
    if (!items.length) {
      listEl.appendChild(el("div", "empty", MINE ? "هنا أدعيتك الخاصة، محفوظة على جوالك فقط. اضغط «تعديل» في الأعلى ثم + لإضافة أول دعاء." :
        editing ? "لا يوجد شيء في هذا القسم بعد. أضف أول ذكر من النموذج أدناه." : "لا يوجد شيء في هذا القسم بعد."));
    }
    // Long sections are split into groups, with quick-jump buttons at the top.
    var groups = [];
    items.forEach(function (it) { if (it.grp && groups.indexOf(it.grp) < 0) groups.push(it.grp); });
    if (groups.length > 1) {
      var nav = el("nav", "grp-nav"); nav.setAttribute("aria-label", "مجموعات القسم");
      groups.forEach(function (g, gi) {
        var b = el("button", "grp-btn", g); b.type = "button";
        b.addEventListener("click", function () {
          var h = $("grp-" + gi), rail = document.querySelector("nav.rail");
          if (h) window.scrollTo(0, Math.max(0, h.getBoundingClientRect().top + window.pageYOffset - (rail ? rail.getBoundingClientRect().height : 0) - 10));
        });
        nav.appendChild(b);
      });
      listEl.appendChild(nav);
    }
    var lastGrp = null;
    items.forEach(function (it) {
      if (it.grp && it.grp !== lastGrp) {
        lastGrp = it.grp;
        var gh = el("h3", "grp-head", it.grp); gh.id = "grp-" + groups.indexOf(it.grp);
        listEl.appendChild(gh);
      }
      var card = el("article", "card");
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      if (it.w) card.appendChild(el("span", "when", it.w));
      card.appendChild(el("p", "txt", it.t));
      if (it.f) card.appendChild(el("p", "note", it.f));
      var foot = el("footer");
      var src = el("div", "src");
      src.appendChild(el("b", null, it.g || ""));
      src.appendChild(document.createTextNode(it.s ? " · " + it.s : ""));
      var cnt = el("div", "count");
      cnt.appendChild(el("span", it.k === "task" ? "lbl task" : "lbl", it.k === "task" ? (left(it) === 0 ? "تمّت" : "سُنّة") : (countOf(it) > 1 ? "× " + countOf(it) : "مرة")));
      var ring = el("div", "ring"); ring.appendChild(el("span")); cnt.appendChild(ring);
      foot.appendChild(src); foot.appendChild(cnt);
      card.appendChild(foot);
      if (MINE && !myEditing) {
        card.classList.add("mine");
        var sb = el("button", "share-btn"); sb.type = "button"; sb.setAttribute("aria-label", "مشاركة الدعاء");
        sb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/></svg>';
        sb.addEventListener("click", function (ev) { ev.stopPropagation(); openShare(it); });
        card.appendChild(sb);
      }
      if (MINE && myEditing) {
        var dm = el("button", "del", "حذف"); dm.type = "button";
        dm.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (!dm.dataset.sure) { dm.dataset.sure = "1"; dm.textContent = "تأكيد الحذف"; setTimeout(function () { delete dm.dataset.sure; dm.textContent = "حذف"; }, 3500); return; }
          saveMyDuas(myDuas().filter(function (x) { return x.id !== it.id; }));
          delete prog.left[it.id]; saveProg(); render(); toast("حُذف الدعاء");
        });
        card.appendChild(dm);
      } else if (editing && !MINE) {
        var del = el("button", "del", removed[it.id] ? "تراجع" : "حذف");
        del.type = "button";
        del.addEventListener("click", function (ev) {
          ev.stopPropagation();
          if (removed[it.id]) delete removed[it.id]; else removed[it.id] = true;
          render();
        });
        card.appendChild(del);
        card.classList.toggle("removed", !!removed[it.id]);
      }
      cardState(card, it);
      // Long press: undo one count (for a mistaken tap).
      var lpTimer = null, lpFired = false, lpX = 0, lpY = 0;
      card.addEventListener("pointerdown", function (ev) {
        lpFired = false;
        if ((editing && !MINE) || (MINE && myEditing) || ev.target.closest("button")) return;
        lpX = ev.clientX; lpY = ev.clientY;
        lpTimer = setTimeout(function () { lpFired = true; undoOne(); }, 550);
      });
      card.addEventListener("pointermove", function (ev) { if (lpTimer && (Math.abs(ev.clientX - lpX) > 10 || Math.abs(ev.clientY - lpY) > 10)) { clearTimeout(lpTimer); lpTimer = null; } });
      ["pointerup", "pointerleave", "pointercancel"].forEach(function (n) { card.addEventListener(n, function () { clearTimeout(lpTimer); lpTimer = null; }); });
      card.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
      function undoOne() {
        var n = countOf(it), l = left(it);
        if (l >= n) { toast("لا يوجد عدّ للتراجع عنه"); return; }
        prog.left[it.id] = l + 1; saveProg();
        cardState(card, it); updateProgress(items);
        if (it.k === "task") { var lb0 = card.querySelector(".lbl"); if (lb0) lb0.textContent = "سُنّة"; }
        haptic(15, 1);
        toast("تراجعت عدّة واحدة");
      }
      function tap() {
        if (lpFired) { lpFired = false; return; }
        if ((editing && !MINE) || (MINE && myEditing)) return;
        checkDay();
        var l = left(it);
        if (l === 0) return;
        prog.left[it.id] = l - 1; saveProg();
        cardState(card, it); updateProgress(items);
        if (it.k === "task") { var lb = card.querySelector(".lbl"); if (lb) lb.textContent = "تمّت"; }
        var finished = l - 1 === 0;
        var allDone = finished && items.every(function (x) { return left(x) === 0; });
        // Light tap for each count, a double pulse when a dhikr is finished, a longer one when the section is done.
        if (allDone) haptic([120, 70, 120, 70, 260], 3);
        else if (finished) haptic([70, 50, 70], 2);
        else haptic(25, 1);
        if (allDone) { markAdhkarDone(cat); setTimeout(function () { celebrate(catObj); }, 350); }
        if (finished && !allDone) {
          var next = card.nextElementSibling;
          while (next && (!next.classList.contains("card") || next.classList.contains("done"))) next = next.nextElementSibling;
          if (next && next.classList.contains("card")) {
            var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            setTimeout(function () { next.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" }); }, 250);
          }
        }
      }
      card.addEventListener("click", tap);
      card.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); tap(); } });
      listEl.appendChild(card);
    });
    updateProgress(items);
    lastItems = items; lastCatObj = catObj; lastCat = cat;
    $("focusBtn").hidden = !items.length || editing || (MINE && myEditing);
    $("addForm").hidden = !editing || MINE;
    $("myAdd").hidden = !(MINE && myEditing);
    $("myEdit").hidden = !MINE;
    if (!MINE && myEditing) setMyEditing(false);
    if (!MINE) showMyForm(false);
    $("editBar").hidden = !editing;
    if (editing && !MINE && !$("fCat").value) $("fCat").value = catObj.name;
    updatePending();
  }

  function pendingCount() {
    var savedIds = {};
    saved.items.forEach(function (it) { savedIds[it.id] = 1; });
    var added = data.items.filter(function (it) { return !savedIds[it.id] && !removed[it.id]; }).length;
    var del = Object.keys(removed).filter(function (id) { return savedIds[id]; }).length;
    return added + del;
  }
  function updatePending() {
    if (!editing) return;
    var n = pendingCount();
    $("pendTxt").textContent = n ? ("تغييرات غير محفوظة: " + n) : "اضغط «حذف» على أي ذكر أو أضف ذكرًا جديدًا";
    $("saveBtn").disabled = !n;
  }

  var toastTimer;
  function toast(msg, actionLabel, action) {
    var t = $("toast"); t.textContent = msg; t.hidden = false;
    if (actionLabel) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "toast-act"; b.textContent = actionLabel;
      b.addEventListener("click", function () { t.hidden = true; action(); });
      t.appendChild(b);
    }
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, actionLabel ? 5000 : 2600);
  }

  // ---------- admin: GitHub-backed editing ----------
  function defaultRepo() {
    var m = location.hostname.match(/^([^.]+)\.github\.io$/);
    var seg = location.pathname.split("/").filter(Boolean)[0];
    return m ? m[1] + "/" + (seg && !/\.html?$/.test(seg) ? seg : m[1] + ".github.io") : "";
  }
  function admin() {
    var token = lsGet("azkar-gh-token"), repo = lsGet("azkar-gh-repo") || defaultRepo();
    return token && repo ? { token: token, repo: repo } : null;
  }
  function syncAdminUi() { $("editBtn").hidden = !admin(); }

  function gh(path, opts) {
    var a = admin();
    opts = opts || {};
    opts.headers = { "Authorization": "Bearer " + a.token, "Accept": "application/vnd.github+json" };
    return fetch("https://api.github.com/repos/" + a.repo + path, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.message || r.status); e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function b64(str) {
    var bytes = new TextEncoder().encode(str), bin = "";
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function ghError(e) {
    if (e.status === 401) return "المفتاح غير صالح أو منتهي.";
    if (e.status === 403) return "المفتاح لا يملك صلاحية الكتابة على هذا المستودع.";
    if (e.status === 404) return "لم يُعثر على المستودع أو الملف. تأكد من اسم المستودع.";
    if (e.status === 409) return "تغيّرت القائمة من مكان آخر. اضغط «تحديث القائمة الآن» ثم أعد التعديل.";
    return "تعذّر الاتصال بـ GitHub. تأكد من الإنترنت وحاول مرة أخرى.";
  }

  // List-admin fields (GitHub) stay hidden from the family: they show on the admin's phone
  // (where the key is saved) or after tapping the "الإعدادات" title 7 times.
  var adminTaps = 0, adminTapTimer = null;
  function syncAdminBox() { $("adminBox").hidden = !(lsGet("azkar-gh-token") || adminTaps >= 7); }
  $("setTitle").addEventListener("click", function () {
    adminTaps++;
    clearTimeout(adminTapTimer); adminTapTimer = setTimeout(function () { if (adminTaps < 7) adminTaps = 0; }, 3000);
    if (adminTaps === 7) { syncAdminBox(); toast("ظهرت إعدادات مشرف القائمة"); }
  });
  $("settingsBtn").addEventListener("click", function () {
    var s = $("settings"); s.hidden = !s.hidden;
    if (!s.hidden) {
      $("sRepo").value = lsGet("azkar-gh-repo") || defaultRepo();
      $("sToken").value = lsGet("azkar-gh-token") ? "••••••••" : "";
      $("sMsg").textContent = ""; $("sMsg").className = "msg";
      if (!lsGet("azkar-gh-token")) adminTaps = 0;
      syncAdminBox();
    }
  });
  $("sSave").addEventListener("click", function () {
    var repo = $("sRepo").value.trim(), token = $("sToken").value.trim();
    var msg = $("sMsg");
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { msg.className = "msg err"; msg.textContent = "اكتب اسم المستودع بالشكل owner/repo."; return; }
    lsSet("azkar-gh-repo", repo);
    if (token && token !== "••••••••") lsSet("azkar-gh-token", token);
    if (!lsGet("azkar-gh-token")) { msg.className = "msg err"; msg.textContent = "أدخل المفتاح."; return; }
    msg.className = "msg"; msg.textContent = "جارٍ التحقق…";
    gh("").then(function (j) {
      if (j.permissions && !j.permissions.push) throw Object.assign(new Error("no push"), { status: 403 });
      msg.textContent = "تم. يظهر الآن زر «تعديل» في الأعلى."; syncAdminUi();
    }).catch(function (e) { msg.className = "msg err"; msg.textContent = ghError(e); syncAdminUi(); });
  });
  $("sClear").addEventListener("click", function () {
    lsDel("azkar-gh-token"); $("sToken").value = ""; editing = false; syncAdminUi(); render();
    $("sMsg").className = "msg"; $("sMsg").textContent = "أُزيل المفتاح من هذا الجهاز.";
  });
  $("sRefresh").addEventListener("click", function () { fetchShared(true); });

  $("resetBtn").addEventListener("click", function () {
    var cat = currentCat(), before = {}, any = false;
    data.items.forEach(function (it) {
      if (it.c === cat && prog.left[it.id] != null) { before[it.id] = prog.left[it.id]; delete prog.left[it.id]; any = true; }
    });
    saveProg(); render();
    var btn = $("resetBtn"); btn.classList.remove("spin"); void btn.offsetWidth; btn.classList.add("spin");
    if (any) toast("أُعيد عداد هذا القسم", "تراجع", function () {
      if (prog.date !== todayStr()) return;
      Object.keys(before).forEach(function (id) { prog.left[id] = before[id]; });
      saveProg(); render();
    });
    else toast("العداد في بدايته");
  });
  // Counters start fresh at 12 midnight (phone's local time), even if the app stays open.
  setInterval(checkDay, 30000);

  $("addForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var t = $("fText").value.trim(), n = parseInt($("fCount").value, 10), cname = $("fCat").value.trim();
    if (!t) { $("addMsg").textContent = "اكتب نص الذكر أولًا."; return; }
    if (!(n >= 1)) { $("addMsg").textContent = "عدد المرات يجب أن يكون 1 أو أكثر."; return; }
    if (!cname) { $("addMsg").textContent = "اختر قسمًا أو اكتب اسم قسم جديد."; return; }
    var cat = data.cats.filter(function (c) { return c.name === cname; })[0];
    if (!cat) { cat = { id: "c" + Date.now().toString(36), name: cname }; data.cats.push(cat); }
    var item = { id: "u" + Date.now().toString(36), c: cat.id, t: t, n: n, s: $("fSrc").value.trim(), g: $("fGrade").value };
    var f = $("fNote").value.trim(); if (f) item.f = f;
    data.items.push(item);
    $("fText").value = ""; $("fSrc").value = ""; $("fNote").value = ""; $("fCount").value = 1; $("addMsg").textContent = "";
    if (currentCat() !== cat.id) location.hash = cat.id; else render();
    toast("أُضيف. اضغط «حفظ للجميع» لنشره");
  });

  $("editBtn").addEventListener("click", function () {
    editing = !editing;
    if (editing) { data = clone(saved); removed = {}; }
    $("editBtn").textContent = editing ? "إنهاء التعديل" : "تعديل";
    if (!editing) { data = clone(saved); removed = {}; }
    render();
  });
  $("cancelBtn").addEventListener("click", function () {
    data = clone(saved); removed = {}; editing = false;
    $("editBtn").textContent = "تعديل"; render();
  });

  $("saveBtn").addEventListener("click", function () {
    var next = { version: (saved.version || 0) + 1, cats: [], items: data.items.filter(function (it) { return !removed[it.id]; }) };
    data.cats.forEach(function (c) {
      if (saved.cats.some(function (s) { return s.id === c.id; }) || next.items.some(function (it) { return it.c === c.id; })) next.cats.push(c);
    });
    var body = JSON.stringify(next, null, 1) + "\n";
    $("saveBtn").disabled = true; $("pendTxt").textContent = "جارٍ الحفظ…";
    gh("/contents/azkar.json").then(function (file) {
      return gh("/contents/azkar.json", {
        method: "PUT",
        body: JSON.stringify({ message: "تحديث الأذكار (نسخة " + next.version + ")", content: b64(body), sha: file.sha })
      });
    }).then(function () {
      editing = false; removed = {};
      lsSet("azkar-saved-at", String(Date.now()));
      setSaved(next);
      $("editBtn").textContent = "تعديل";
      render();
      toast("تم الحفظ. يصل التحديث للعائلة خلال دقيقة أو دقيقتين");
    }).catch(function (e) {
      $("pendTxt").textContent = ghError(e);
      $("saveBtn").disabled = false;
    });
  });

  // ---------- Quran banner: a new ayah on every open and every 5 minutes ----------
  var AYAH_MS = 5 * 60 * 1000, ayahIdx = -1, ayahStart = 0, ayahList = null, curAyah = null;
  function renderBannerData() {
    var list = data && data.ayat;
    if (!list || !list.length) { $("hero").hidden = true; return; }
    if (ayahList === list.length) return;
    ayahList = list.length;
    $("hero").hidden = false;
    nextAyah(false);
  }
  // The ayahs seen this session, so swiping back returns to the previous one.
  var ayahHist = [], ayahPos = -1;
  function nextAyah(animate, dir) {
    var list = data.ayat, i;
    if (dir === "prev") {
      if (ayahPos <= 0) return;
      ayahPos--; i = ayahHist[ayahPos];
    } else if (ayahPos < ayahHist.length - 1) {
      ayahPos++; i = ayahHist[ayahPos];
    } else {
      var last = parseInt(lsGet("azkar-last-ayah") || "-1", 10);
      do { i = Math.floor(Math.random() * list.length); } while (list.length > 1 && (i === ayahIdx || i === last));
      ayahHist.push(i); ayahPos = ayahHist.length - 1;
    }
    ayahIdx = i; lsSet("azkar-last-ayah", String(i)); ayahStart = Date.now();
    var a = list[i], hero = $("hero");
    function show() {
      $("ayahText").textContent = a.t;
      $("ayahRef").textContent = "سورة " + a.r + " · الآية " + a.a;
      curAyah = a;
      hero.classList.remove("fade", "slide-next", "slide-prev");
    }
    if (animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      hero.classList.add(dir === "prev" ? "slide-prev" : dir === "next" ? "slide-next" : "fade");
      setTimeout(show, dir ? 220 : 400);
    } else show();
  }
  // Swipe the banner: to the right for a new ayah, to the left for the previous one.
  var swipe = null, swiped = 0;
  $("hero").addEventListener("touchstart", function (e) { var t = e.touches[0]; swipe = { x: t.clientX, y: t.clientY }; }, { passive: true });
  $("hero").addEventListener("touchend", function (e) {
    if (!swipe) return;
    var t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      swiped = Date.now();
      if (dx > 0 || ayahPos <= 0) nextAyah(true, "next"); else nextAyah(true, "prev");
      haptic(15, 1);
    }
  }, { passive: true });

  // Ayah details sheet: tafsir, when it was revealed, and the occasion of revelation if any.
  var lastFocus = null;
  function openSheet() {
    var a = curAyah; if (!a) return;
    $("shRef").textContent = "سورة " + a.r + " · الآية " + a.a;
    $("shAyah").textContent = "﴿ " + a.t + " ﴾";
    $("shTf").textContent = a.tf || "لم يُضف تفسير لهذه الآية بعد.";
    $("shNz").textContent = a.nz || "—";
    $("shSb").textContent = a.sb || "لم يثبت لهذه الآية سبب نزول خاص بحسب ما وقفنا عليه.";
    $("shLink").href = "https://quran.com/" + a.s + "/" + a.a;
    lastFocus = document.activeElement;
    $("sheet").hidden = false; $("sheetBack").hidden = false;
    $("sheet").scrollTop = 0;
    document.body.style.overflow = "hidden";
    $("shClose").focus();
  }
  function closeSheet() {
    if ($("sheet").hidden) return;
    $("sheet").hidden = true; $("sheetBack").hidden = true;
    document.body.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  $("hero").addEventListener("click", function () { if (Date.now() - swiped > 350) openSheet(); });
  $("hero").addEventListener("keydown", function (ev) { if (ev.target === $("hero") && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); openSheet(); } });
  $("shClose").addEventListener("click", closeSheet);
  $("sheetBack").addEventListener("click", closeSheet);
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") closeSheet(); });
  setInterval(function () {
    if ($("hero").hidden || ayahIdx < 0) return;
    var t = Date.now() - ayahStart;
    if (t >= AYAH_MS) { nextAyah(true); t = 0; }
    $("ayahTimer").style.width = (t / AYAH_MS * 100).toFixed(2) + "%";
  }, 1000);

  // ---------- Qibla ----------
  var KAABA = { lat: 21.422487, lon: 39.826206 };
  var qibla = null, heading = null, wasAligned = false, compassOn = false;
  function rad(d) { return d * Math.PI / 180; }
  function deg(r) { return r * 180 / Math.PI; }
  function computeQibla(lat, lon) {
    var p1 = rad(lat), p2 = rad(KAABA.lat), dl = rad(KAABA.lon - lon);
    var b = deg(Math.atan2(Math.sin(dl), Math.cos(p1) * Math.tan(p2) - Math.sin(p1) * Math.cos(dl)));
    var a = Math.sin((p2 - p1) / 2) * Math.sin((p2 - p1) / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return { bearing: (b + 360) % 360, km: 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) };
  }
  function drawQibla() {
    if (!qibla) return;
    var h = heading == null ? 0 : heading;
    $("dial").style.transform = "rotate(" + (-h) + "deg)";
    $("kaabaArm").style.transform = "rotate(" + (qibla.bearing + 180) + "deg)";
    $("kaabaIcon").style.transform = "rotate(" + (h - qibla.bearing - 180) + "deg)";
    var box = document.querySelector(".qibla");
    if (heading == null) {
      box.classList.remove("aligned");
      $("qStatus").textContent = needsCompassPermission && compassPerm !== "granted"
        ? "المس الشاشة مرة واحدة لتشغيل البوصلة"
        : "البوصلة غير متاحة: وجّه أعلى الجوال نحو الشمال، ثم استدر " + Math.round(qibla.bearing) + "° باتجاه عقارب الساعة.";
      return;
    }
    var diff = ((qibla.bearing - heading + 540) % 360) - 180;
    var aligned = Math.abs(diff) <= 5;
    box.classList.toggle("aligned", aligned);
    $("qStatus").textContent = aligned ? "أنت الآن باتجاه القبلة" : (diff > 0 ? "استدر يمينًا " : "استدر يسارًا ") + Math.round(Math.abs(diff)) + "°";
    if (aligned && !wasAligned) buzz();
    wasAligned = aligned;
  }
  function setPosition(lat, lon) {
    qibla = computeQibla(lat, lon);
    $("qBearing").textContent = Math.round(qibla.bearing) + "°";
    $("qDist").textContent = Math.round(qibla.km).toLocaleString("ar") + " كم";
    drawQibla();
  }
  function onOrient(e) {
    var h = null;
    if (typeof e.webkitCompassHeading === "number") h = e.webkitCompassHeading;
    else if (e.absolute && typeof e.alpha === "number") h = 360 - e.alpha;
    if (h == null) return;
    var so = (screen.orientation && screen.orientation.angle) || 0;
    heading = (h + so + 360) % 360;
    drawQibla();
  }
  function startCompass() {
    if (compassOn) return;
    compassOn = true;
    if ("ondeviceorientationabsolute" in window) window.addEventListener("deviceorientationabsolute", onOrient);
    else window.addEventListener("deviceorientation", onOrient);
    setTimeout(function () { if (heading == null) drawQibla(); }, 2500);
  }
  try { var lastPos = JSON.parse(lsGet("azkar-pos") || "null"); if (lastPos) setPosition(lastPos.lat, lastPos.lon); } catch (e) {}

  var DOE = window.DeviceOrientationEvent;
  var needsCompassPermission = !!(DOE && typeof DOE.requestPermission === "function");
  var compassPerm = needsCompassPermission ? null : "granted", locating = false;

  // Vibration when facing the Qibla. Android supports navigator.vibrate; iPhone (iOS 18+) gives a
  // haptic tap when a switch control is toggled, so a hidden switch is used there.
  // ---------- celebration when a whole section is finished ----------
  var CHEERS = ["تقبّل الله منك", "جعلها الله في ميزان حسناتك", "ذكرت الله فذكرك", "حصّنت يومك بذكر الله"];
  function celebrate(cat) {
    $("celebTitle").textContent = "ما شاء الله! أتممت " + cat.name;
    $("celebBody").textContent = CHEERS[Math.floor(Math.random() * CHEERS.length)] + " 🤍";
    $("celebrate").hidden = false;
    $("celebOk").focus();
    chime(2);
    var c = $("confetti");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !c.getContext) return;
    var ctx = c.getContext("2d"), W = c.width = innerWidth, H = c.height = innerHeight, parts = [];
    var cols = ["#d6b468", "#0f5c4a", "#5fc3a3", "#f4efe0", "#9a7a2c"];
    for (var i = 0; i < 150; i++) parts.push({ x: Math.random() * W, y: -20 - Math.random() * H * 0.6, r: 3 + Math.random() * 5, vy: 2 + Math.random() * 3.2, vx: -1.5 + Math.random() * 3, a: Math.random() * 6, star: i % 4 === 0, col: cols[i % cols.length] });
    c.hidden = false;
    var start = performance.now();
    (function frame(t) {
      ctx.clearRect(0, 0, W, H);
      parts.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.a += 0.08;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.col;
        if (p.star) { ctx.beginPath(); for (var k = 0; k < 8; k++) { var rr = k % 2 ? p.r * 0.45 : p.r * 1.3, an = k * Math.PI / 4; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.closePath(); ctx.fill(); }
        else ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
        ctx.restore();
      });
      if (t - start < 3800) requestAnimationFrame(frame); else { ctx.clearRect(0, 0, W, H); c.hidden = true; }
    })(start);
  }
  $("celebOk").addEventListener("click", function () { $("celebrate").hidden = true; });
  $("celebrate").addEventListener("click", function (e) { if (e.target === $("celebrate")) $("celebrate").hidden = true; });

  function buzz() { haptic([90, 60, 90], 2); }
  // iPhone (iOS 18+): Safari gives a haptic tap when a switch control is toggled by a tap.
  // A hidden switch is created and clicked during the user's own tap, then removed.
  function iosTap() {
    try {
      var label = document.createElement("label");
      label.setAttribute("aria-hidden", "true");
      label.style.display = "none";
      var input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      label.appendChild(input);
      document.head.appendChild(label);
      label.click();
      document.head.removeChild(label);
    } catch (e) {}
  }
  // pattern: Android vibration in ms; taps: how many haptic taps on iPhone.
  // The first iPhone tap happens immediately, inside the tap that triggered it.
  function haptic(pattern, taps) {
    try { if (typeof navigator.vibrate === "function" && navigator.vibrate(pattern)) return; } catch (e) {}
    iosTap();
    for (var i = 1; i < taps; i++) setTimeout(iosTap, i * 120);
  }

  function locate() {
    if (locating || !navigator.geolocation) return;
    locating = true;
    if (!qibla) $("qStatus").textContent = "جارٍ تحديد موقعك…";
    navigator.geolocation.getCurrentPosition(function (pos) {
      locating = false;
      var c = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      lsSet("azkar-pos", JSON.stringify(c));
      setPosition(c.lat, c.lon);
      setPrayerPlace(c.lat, c.lon);
    }, function () {
      locating = false;
      if (!qibla) $("qStatus").textContent = "تعذّر تحديد موقعك. اسمح للتطبيق بالوصول إلى الموقع من إعدادات الجوال.";
    }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  }
  // iPhone only allows the compass after a tap, so the tap that opens the Qibla screen asks for it.
  function askCompass() {
    if (!needsCompassPermission || compassPerm === "granted" || compassPerm === "pending") return;
    compassPerm = "pending";
    DOE.requestPermission().then(function (state) {
      compassPerm = state;
      if (state === "granted") startCompass();
      else $("qStatus").textContent = "لم يُسمح باستخدام البوصلة. أغلق التطبيق وافتحه من جديد واختر «سماح».";
    }).catch(function () { compassPerm = null; });
  }
  // Every time the Qibla screen opens: location and compass start by themselves.
  function openQibla() {
    locate();
    startCompass();
    drawQibla();
  }
  chipsEl.addEventListener("click", function (ev) {
    var a = ev.target.closest && ev.target.closest("a");
    if (a && a.getAttribute("href") === "#qibla") askCompass();
  });
  $("qiblaView").addEventListener("click", askCompass);
  $("qiblaView").addEventListener("touchend", askCompass);

  // No zooming: double-tap and pinch are blocked so a quick double tap on a dhikr never zooms the page.
  document.addEventListener("gesturestart", function (e) { e.preventDefault(); });
  document.addEventListener("dblclick", function (e) { e.preventDefault(); }, { passive: false });
  // Double-tap zoom is turned off by "touch-action: manipulation" in the page styles, so every tap
  // (including quick double taps on a dhikr) reaches the page as a normal tap.

  // ---------- Prayer times ----------
  var PC = window.PrayerCalc;
  var PNAMES = { fajr: "الفجر", sunrise: "الشروق", dhuhr: "الظهر", asr: "العصر", maghrib: "المغرب", isha: "العشاء" };
  var place = null, ptTimes = null, ptDay = "", lastLocate = 0;
  try { place = JSON.parse(lsGet("azkar-place") || "null"); } catch (e) {}

  function ptMethod() {
    var m = lsGet("azkar-pt-method") || "auto";
    if (m !== "auto" && PC.METHODS[m]) return m;
    return (place && place.cc && PC.COUNTRY[place.cc]) || "mwl";
  }
  function ptHanafi() {
    var a = lsGet("azkar-pt-asr") || "auto";
    if (a === "auto") return !!(place && place.cc && PC.HANAFI[place.cc]);
    return a === "hanafi";
  }
  function fmtTime(d) {
    var h = d.getHours(), m = d.getMinutes();
    return (h % 12 || 12) + ":" + (m < 10 ? "0" : "") + m + " " + (h < 12 ? "ص" : "م");
  }
  function fmtLeft(ms) {
    var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); s = s % 60;
    return h + ":" + (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  function computeTimes() {
    if (!place || !PC) { ptTimes = null; return; }
    var now = new Date();
    ptDay = todayStr();
    var today = PC.compute(now, place.lat, place.lon, ptMethod(), ptHanafi());
    var tom = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    ptTimes = { today: today, tomorrowFajr: PC.compute(tom, place.lat, place.lon, ptMethod(), ptHanafi()).fajr };
  }
  function nextPrayer() {
    var now = Date.now(), order = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
    for (var i = 0; i < order.length; i++) if (ptTimes.today[order[i]].getTime() > now) return { key: order[i], at: ptTimes.today[order[i]] };
    return { key: "fajr", at: ptTimes.tomorrowFajr, tomorrow: true };
  }
  function renderPrayer() {
    if (ptDay !== todayStr()) computeTimes();
    if (!ptTimes) {
      $("ptCity").textContent = "جارٍ تحديد موقعك…";
      $("ptList").textContent = "";
      $("ptMethod").textContent = "تُحسب الأوقات حسب موقعك. اسمح للتطبيق بالوصول إلى الموقع.";
      $("nextPrayer").hidden = true;
      return;
    }
    var nx = nextPrayer(), now = Date.now();
    $("ptCity").textContent = place.city || "موقعك الحالي";
    var dateTxt = "";
    try {
      dateTxt = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "long", year: "numeric" }).format(new Date(Date.now() + hijriOff() * 86400000)) +
        " · " + new Intl.DateTimeFormat("ar-u-nu-latn", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
    } catch (e) {}
    $("ptDate").textContent = dateTxt;
    var list = $("ptList"); list.textContent = "";
    ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"].forEach(function (k) {
      var li = el("li"), at = ptTimes.today[k];
      if (k === "sunrise") li.classList.add("sun");
      if (!nx.tomorrow && k === nx.key) li.classList.add("next");
      else if (at.getTime() <= now) li.classList.add("past");
      if (nx.tomorrow && k === "fajr") li.classList.add("next");
      var name = k === "dhuhr" && new Date().getDay() === 5 ? "الجمعة" : PNAMES[k];
      li.appendChild(el("span", "n", name));
      li.appendChild(el("span", "t", fmtTime(k === "fajr" && nx.tomorrow ? ptTimes.tomorrowFajr : at)));
      list.appendChild(li);
    });
    var m = PC.METHODS[ptMethod()];
    $("ptMethod").textContent = "طريقة الحساب: " + m.name + " · العصر: " + (ptHanafi() ? "الحنفي" : "الجمهور") +
      ". قد تختلف الأوقات دقيقة أو دقيقتين عن تقويم مسجدك، ويمكن تغيير الطريقة من الإعدادات ⚙️.";
    tickPrayer();
    tickRamadan();
  }
  function tickPrayer() {
    if (!ptTimes) return;
    if (ptDay !== todayStr()) { renderPrayer(); return; }
    var nx = nextPrayer(), left = nx.at.getTime() - Date.now();
    if (left <= 0) { renderPrayer(); return; }
    var name = nx.key === "dhuhr" && new Date().getDay() === 5 ? "الجمعة" : PNAMES[nx.key];
    $("npName").textContent = name;
    $("npTime").textContent = fmtTime(nx.at);
    $("npLeft").textContent = fmtLeft(left);
    $("ptNextName").textContent = name + " بعد";
    $("ptCountdown").textContent = fmtLeft(left);
    $("nextPrayer").hidden = location.hash === "#times";
  }
  function setPrayerPlace(lat, lon) {
    var moved = !place || Math.abs(place.lat - lat) > 0.05 || Math.abs(place.lon - lon) > 0.05;
    place = { lat: lat, lon: lon, cc: place && !moved ? place.cc : "", city: place && !moved ? place.city : "" };
    lsSet("azkar-place", JSON.stringify(place));
    computeTimes(); renderPrayer(); syncPush();
    if (moved || !place.cc) {
      // City name and country (to pick the right calculation method); the times work without it.
      fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + lat + "&longitude=" + lon + "&localityLanguage=ar")
        .then(function (r) { return r.json(); })
        .then(function (g) {
          place.cc = (g.countryCode || "").toUpperCase();
          place.city = [g.city || g.locality, g.countryName].filter(Boolean).join("، ");
          lsSet("azkar-place", JSON.stringify(place));
          computeTimes(); renderPrayer(); syncPush();
        }).catch(function () {});
    }
  }
  // Settings: calculation method and Asr
  (function () {
    var sel = $("sMethod");
    Object.keys(PC.METHODS).forEach(function (k) { var o = el("option", null, PC.METHODS[k].name); o.value = k; sel.appendChild(o); });
    sel.value = lsGet("azkar-pt-method") || "auto";
    $("sAsr").value = lsGet("azkar-pt-asr") || "auto";
    sel.addEventListener("change", function () { lsSet("azkar-pt-method", sel.value); computeTimes(); renderPrayer(); syncPush(); toast("تم تحديث أوقات الصلاة"); });
    $("sAsr").addEventListener("change", function () { lsSet("azkar-pt-asr", $("sAsr").value); computeTimes(); renderPrayer(); syncPush(); toast("تم تحديث أوقات الصلاة"); });
  })();
  computeTimes();
  setInterval(tickPrayer, 1000);
  setInterval(tickRamadan, 1000);

  // ---------- Alerts: adhan, iqama, "did you pray?", and adhkar reminders ----------
  var NDEF = { adhan: true, iqama: true, after: true, adhkar: true, follow: true, ramadan: true, sound: true, iq: { fajr: 20, dhuhr: 15, asr: 15, maghrib: 10, isha: 15 } };
  var nset = clone(NDEF);
  try { var ns = JSON.parse(lsGet("azkar-notif") || "null"); if (ns) { for (var nk in ns) nset[nk] = ns[nk]; nset.iq = Object.assign({}, NDEF.iq, ns.iq || {}); } } catch (e) {}
  function saveN() { lsSet("azkar-notif", JSON.stringify(nset)); if (typeof syncPush === "function") syncPush(); }

  function buildEvents() {
    if (!ptTimes) return [];
    var ev = [], t = ptTimes.today, fri = new Date().getDay() === 5, day = todayStr();
    var where = place && place.city ? " حسب توقيت " + place.city.split("،")[0] : "";
    ["fajr", "dhuhr", "asr", "maghrib", "isha"].forEach(function (k) {
      var name = k === "dhuhr" && fri ? "الجمعة" : PNAMES[k], at = t[k].getTime();
      if (nset.adhan) ev.push({ id: day + k + "a", at: at, kind: "adhan", title: "أذان " + name, body: "حان الآن موعد صلاة " + name + where + ".", url: "#times" });
      if (nset.iqama && !(k === "dhuhr" && fri)) ev.push({ id: day + k + "i", at: at + (nset.iq[k] || 0) * 60000, kind: "chime", title: "إقامة صلاة " + name, body: "حان موعد الإقامة تقريبًا، أدرك صلاة الجماعة.", url: "#times" });
      if (nset.after) ev.push({ id: day + k + "h", at: at + 3600000, kind: "chime", title: "هل صليت " + name + "؟", body: "مضت ساعة على أذان " + name + ". سُئل النبي ﷺ: أي العمل أحب إلى الله؟ قال: «الصلاة على وقتها» (البخاري 527).", url: "#times" });
    });
    var done = adoneGet();
    if (nset.adhkar) {
      if (done.indexOf("am") < 0) {
        ev.push({ id: day + "am", at: t.fajr.getTime() + 40 * 60000, kind: "chime", title: "أذكار الصباح", body: "حان وقت أذكار الصباح، اغتنمها قبل أن يشغلك يومك.", url: "#morning", go: "افتح أذكار الصباح" });
        if (nset.follow) ev.push({ id: day + "am2", at: t.sunrise.getTime() + 120 * 60000, kind: "chime", title: "لم تكمل أذكار الصباح بعد", body: "ما زال في الوقت متّسع، دقائق قليلة تحصّن بها يومك.", url: "#morning", go: "أكمل أذكار الصباح" });
      }
      if (done.indexOf("pm") < 0) {
        ev.push({ id: day + "pm", at: t.asr.getTime() + 30 * 60000, kind: "chime", title: "أذكار المساء", body: "حان وقت أذكار المساء قبل غروب الشمس.", url: "#evening", go: "افتح أذكار المساء" });
        if (nset.follow) ev.push({ id: day + "pm2", at: t.maghrib.getTime() - 20 * 60000, kind: "chime", title: "لم تكمل أذكار المساء بعد", body: "بقي قليل على غروب الشمس، أدرك أذكار المساء.", url: "#evening", go: "أكمل أذكار المساء" });
      }
      if (done.indexOf("sl") < 0) ev.push({ id: day + "sl", at: t.isha.getTime() + 150 * 60000, kind: "chime", title: "أذكار النوم", body: "لا تنسَ أذكار النوم قبل أن تنام.", url: "#sleep", go: "افتح أذكار النوم" });
      if (new Date().getDay() === 5) ev.push({ id: day + "fr", at: t.sunrise.getTime() + 90 * 60000, kind: "chime", title: "🕌 اليوم الجمعة", body: "سورة الكهف، والإكثار من الصلاة على النبي ﷺ، والتبكير إلى الصلاة، وساعة الإجابة آخر ساعة بعد العصر.", url: "#friday", go: "افتح سنن الجمعة" });
    }
    var ri = ramadanInfo();
    if (nset.ramadan && ri.on) {
      ev.push({ id: day + "suh", at: t.fajr.getTime() - 45 * 60000, kind: "chime", title: "السحور", body: "«تسحّروا فإن في السحور بركة». بقي ٤٥ دقيقة على أذان الفجر.", url: "#ramadan", go: "افتح رمضان" });
      var mg = ev.filter(function (e) { return e.id === day + "maghriba"; })[0];
      var ift = { title: "أذان المغرب · حان الإفطار 🌙", body: "ذهب الظمأ، وابتلّت العروق، وثبت الأجر إن شاء الله. تقبّل الله صيامك.", url: "#ramadan", go: "افتح رمضان" };
      if (mg) { for (var fk in ift) mg[fk] = ift[fk]; }
      else ev.push(Object.assign({ id: day + "ift", at: t.maghrib.getTime(), kind: "chime" }, ift));
      if (ri.day >= 20) ev.push({ id: day + "qdr", at: t.isha.getTime() + 90 * 60000, kind: "chime", title: "العشر الأواخر ✨", body: "تحرّوا ليلة القدر: «اللهم إنك عفو تحب العفو فاعف عني».", url: "#ramadan", go: "افتح رمضان" });
    }
    return ev;
  }

  var fired = { day: todayStr(), ids: [] };
  try { var fr = JSON.parse(lsGet("azkar-fired") || "null"); if (fr && fr.day === fired.day) fired = fr; } catch (e) {}
  function checkAlerts() {
    if (fired.day !== todayStr()) fired = { day: todayStr(), ids: [] };
    var now = Date.now();
    buildEvents().forEach(function (e) {
      // Only alerts that are due now (not older than 3 minutes, so reopening the app doesn't replay the day).
      if (e.at <= now && now - e.at < 180000 && fired.ids.indexOf(e.id) < 0) {
        fired.ids.push(e.id); lsSet("azkar-fired", JSON.stringify(fired));
        fireAlert(e);
      }
    });
  }

  // Sound: the adhan (adhan.mp3) or a soft synthesized chime, both through Web Audio.
  // Web Audio is not "media" on iPhone: nothing appears on the lock screen or in Control Center,
  // so headphones, the car or iOS can never resume the adhan on their own. Sound plays only
  // when an adhan alert fires (or on «تجربة التنبيه»).
  var actx = null, adhanFile = null, adhanSrc = null, adhanLoading = null;
  fetch("adhan.mp3", { method: "HEAD", cache: "no-store" }).then(function (r) { adhanFile = r.ok && /audio|mpeg|octet/.test(r.headers.get("content-type") || ""); }).catch(function () { adhanFile = false; });
  function unlockAudio() {
    // iPhone allows sound only after a tap: this just wakes the audio engine, nothing is played.
    try {
      if (!actx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); }
      if (actx && actx.state === "suspended") actx.resume();
    } catch (e) {}
  }
  document.addEventListener("pointerdown", unlockAudio, { passive: true });
  function loadAdhan() {
    if (!adhanLoading) {
      adhanLoading = fetch("adhan.mp3").then(function (r) { if (!r.ok) throw new Error("no adhan"); return r.arrayBuffer(); })
        .then(function (ab) { return new Promise(function (res, rej) { actx.decodeAudioData(ab, res, rej); }); })
        .catch(function () { adhanLoading = null; return null; });
    }
    return adhanLoading;
  }
  function chime(times) {
    if (!actx) return;
    try {
      if (actx.state === "suspended") actx.resume();
      var t0 = actx.currentTime + 0.05;
      for (var r = 0; r < times; r++) {
        [659.25, 783.99, 987.77].forEach(function (f, i) {
          var o = actx.createOscillator(), g = actx.createGain(), st = t0 + r * 1.9 + i * 0.42;
          o.type = "sine"; o.frequency.value = f;
          g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(0.35, st + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, st + 1.6);
          o.connect(g); g.connect(actx.destination); o.start(st); o.stop(st + 1.7);
        });
      }
    } catch (e) {}
  }
  function playSound(kind) {
    if (!nset.sound) return;
    if (kind === "adhan" && adhanFile !== false && actx) {
      if (actx.state === "suspended") actx.resume();
      var asked = Date.now();
      loadAdhan().then(function (buf) {
        if (!buf) { chime(3); return; }
        if ($("alertCard").hidden || Date.now() - asked > 15000) return; // closed before it was ready
        stopSound();
        var src = actx.createBufferSource();
        src.buffer = buf;
        src.connect(actx.destination);
        src.onended = function () { if (adhanSrc === src) adhanSrc = null; };
        src.start();
        adhanSrc = src;
      });
      return;
    }
    chime(kind === "adhan" ? 3 : 1);
  }
  function stopSound() {
    if (adhanSrc) { try { adhanSrc.stop(); } catch (e) {} adhanSrc = null; }
  }

  function systemNotify(e) {
    if (!("Notification" in window) || Notification.permission !== "granted" || !navigator.serviceWorker) return false;
    navigator.serviceWorker.ready.then(function (reg) {
      reg.showNotification(e.title, { body: e.body, icon: "icon-192.png", badge: "icon-192.png", tag: e.id, lang: "ar", dir: "rtl", data: { url: "./" + e.url } });
    }).catch(function () {});
    return true;
  }
  function fireAlert(e) {
    if (document.visibilityState !== "visible") { systemNotify(e); return; }
    $("alTitle").textContent = e.title;
    $("alBody").textContent = e.body;
    var go = $("alGo");
    if (e.go) { go.hidden = false; go.textContent = e.go; go.href = e.url; } else go.hidden = true;
    var card = $("alertCard");
    card.classList.toggle("ringing", e.kind === "adhan");
    card.hidden = false;
    playSound(e.kind);
    try { if (navigator.vibrate) navigator.vibrate(e.kind === "adhan" ? [300, 150, 300, 150, 300] : [120, 80, 120]); else buzz(); } catch (err) {}
  }
  function closeAlert() { $("alertCard").hidden = true; stopSound(); }
  $("alClose").addEventListener("click", closeAlert);
  $("alGo").addEventListener("click", function () { closeAlert(); });
  setInterval(checkAlerts, 10000);

  // Ask once for notification permission (a tap is required on iPhone).
  function syncNotifAsk() {
    var can = "Notification" in window;
    $("notifAsk").hidden = !(can && Notification.permission === "default" && !lsGet("azkar-notif-asked"));
    $("nPerm").hidden = !(can && Notification.permission !== "granted");
  }
  function askNotif() {
    unlockAudio();
    lsSet("azkar-notif-asked", "1");
    if (!("Notification" in window)) { syncNotifAsk(); return; }
    Notification.requestPermission().then(function (p) {
      syncNotifAsk();
      if (p === "granted") syncPush();
      toast(p === "granted" ? "تم تفعيل التنبيهات" : "لم يُسمح بالإشعارات؛ ستظهر التنبيهات داخل التطبيق فقط");
    }).catch(function () { syncNotifAsk(); });
  }
  $("notifYes").addEventListener("click", askNotif);
  $("nPerm").addEventListener("click", askNotif);
  $("vTest").addEventListener("click", function () {
    haptic([70, 50, 70], 2);
    toast(typeof navigator.vibrate === "function" ? "يجب أن يهتز الجوال الآن" : "يجب أن تشعر بنقرتين خفيفتين (iOS 18 أو أحدث)");
  });
  $("nTest").addEventListener("click", function () {
    unlockAudio();
    // Played right inside the tap, as iPhone requires for sound.
    fireAlert({ id: "test", kind: "adhan", title: "تجربة التنبيه", body: "هكذا سيظهر تنبيه الأذان عند دخول وقت الصلاة.", url: "#times" });
    // Also ask the server to send a real notification, to confirm alerts arrive while the app is closed.
    var ep = lsGet("azkar-push-ep");
    if (pushUrl() && ep) fetch(pushUrl() + "/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: ep }) }).catch(function () {});
  });
  // Settings controls
  ["adhan", "iqama", "after", "adhkar", "follow", "ramadan", "sound"].forEach(function (k) {
    var box = $("n" + k.charAt(0).toUpperCase() + k.slice(1));
    box.checked = !!nset[k];
    box.addEventListener("change", function () { nset[k] = box.checked; saveN(); });
  });
  ["fajr", "dhuhr", "asr", "maghrib", "isha"].forEach(function (k) {
    var inp = $("iq-" + k);
    inp.value = nset.iq[k];
    inp.addEventListener("change", function () { var v = parseInt(inp.value, 10); nset.iq[k] = v >= 0 && v <= 90 ? v : NDEF.iq[k]; inp.value = nset.iq[k]; saveN(); });
  });
  syncNotifAsk();

  // ---------- Background notifications (Web Push through the notification server) ----------
  // The server address lives in azkar.json ("push"), so it can be set without changing the app.
  var pushTimer = null, pushOk = false;
  function pushUrl() { return data && data.push ? String(data.push).replace(/\/+$/, "") : ""; }
  function u8(b64) {
    var s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4)), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function syncPush() { clearTimeout(pushTimer); pushTimer = setTimeout(doSyncPush, 1500); }
  function doSyncPush() {
    var base = pushUrl();
    if (!base || !place || !("PushManager" in window) || !("Notification" in window) || Notification.permission !== "granted" || !navigator.serviceWorker) return;
    var reg;
    navigator.serviceWorker.ready.then(function (r) {
      reg = r;
      return fetch(base + "/vapid").then(function (x) { return x.json(); });
    }).then(function (v) {
      var key = u8(v.key);
      return reg.pushManager.getSubscription().then(function (sub) {
        if (sub && lsGet("azkar-push-key") === v.key) return sub;
        var drop = sub ? sub.unsubscribe() : Promise.resolve();
        return drop.then(function () { return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); })
          .then(function (ns) { lsSet("azkar-push-key", v.key); return ns; });
      });
    }).then(function (sub) {
      var tz = "UTC";
      try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch (e) {}
      return fetch(base + "/subscribe", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sub: sub.toJSON(), lat: place.lat, lon: place.lon, tz: tz, method: ptMethod(), hanafi: ptHanafi(), city: place.city || "",
          n: { adhan: nset.adhan, iqama: nset.iqama, after: nset.after, adhkar: nset.adhkar, follow: nset.follow, ramadan: nset.ramadan, iq: nset.iq } })
      }).then(function (r) { pushOk = r.ok; lsSet("azkar-push-ep", sub.endpoint); });
    }).catch(function () { pushOk = false; });
  }

  // ---------- font size (for easier reading) ----------
  var FS = [{ v: 0.9, n: "صغير" }, { v: 1, n: "عادي" }, { v: 1.15, n: "كبير" }, { v: 1.3, n: "كبير جدًا" }, { v: 1.5, n: "ضخم" }];
  function curFs() { var v = parseFloat(lsGet("azkar-fs")); return v > 0.8 && v < 1.8 ? v : 1; }
  function applyFs(v) {
    var root = document.documentElement;
    root.style.fontSize = (16 * v) + "px";
    root.classList.toggle("fs-l", v > 1.05 && v < 1.3);
    root.classList.toggle("fs-xl", v >= 1.3);
    var f = FS.filter(function (x) { return x.v === v; })[0];
    $("fsName").textContent = f ? f.n : "";
    [].forEach.call($("fsSteps").children, function (b) { b.setAttribute("aria-checked", parseFloat(b.dataset.v) === v ? "true" : "false"); });
  }
  FS.forEach(function (f) {
    var b = el("button", "fs-step", "أ");
    b.type = "button"; b.dataset.v = f.v; b.setAttribute("role", "radio"); b.setAttribute("aria-label", f.n);
    b.style.fontSize = (14 + (f.v - 0.9) * 30) + "px";
    b.addEventListener("click", function () { lsSet("azkar-fs", String(f.v)); applyFs(f.v); });
    $("fsSteps").appendChild(b);
  });
  applyFs(curFs());
  // Font type for the adhkar text (each person picks their own; saved on this phone only).
  var FF = [
    { k: "", n: "النسخ", f: '"Scheherazade New"', z: 1 },
    { k: "amiriq", n: "المصحف", f: '"Amiri Quran"', z: .95 },
    { k: "amiri", n: "الأميري", f: '"Amiri"', z: .95 },
    { k: "noto", n: "نسخ حديث", f: '"Noto Naskh Arabic"', z: .85 },
    { k: "ruqaa", n: "الرقعة", f: '"Aref Ruqaa"', z: .92 },
    { k: "zain", n: "زين", f: '"Zain"', z: .94 }
  ];
  function applyFf(k) {
    var f = FF.filter(function (x) { return x.k === k; })[0] || FF[0], root = document.documentElement;
    if (f.k) { root.style.setProperty("--f-dhikr", f.f + ',"Amiri","Geeza Pro",serif'); root.style.setProperty("--dk", f.z); }
    else { root.style.removeProperty("--f-dhikr"); root.style.removeProperty("--dk"); }
    $("ffName").textContent = f.n;
    [].forEach.call($("ffGrid").children, function (b) { b.setAttribute("aria-checked", b.dataset.k === f.k ? "true" : "false"); });
  }
  FF.forEach(function (f) {
    var b = el("button", "ff");
    b.type = "button"; b.dataset.k = f.k; b.setAttribute("role", "radio"); b.setAttribute("aria-label", f.n);
    var t = el("b", "", "بِسْمِ اللَّهِ"); t.style.fontFamily = f.f; t.style.fontSize = (1.25 * f.z) + "rem";
    b.appendChild(t); b.appendChild(el("small", "", f.n));
    b.addEventListener("click", function () { if (f.k) lsSet("azkar-font", f.k); else lsSet("azkar-font", ""); applyFf(f.k); });
    $("ffGrid").appendChild(b);
  });
  applyFf(lsGet("azkar-font") || "");
  $("fsBtn").addEventListener("click", function () {
    var open = $("fsPanel").hidden;
    $("fsPanel").hidden = !open;
    $("fsBtn").setAttribute("aria-expanded", open ? "true" : "false");
    if (open) $("settings").hidden = true;
  });

  // Switching sections: land on the first dhikr not finished yet, or at the top of the section.
  var lastView = location.hash;
  function onHash() {
    render();
    if (location.hash === lastView) return;
    lastView = location.hash;
    var view = $("adhkarView").hidden ? ($("qiblaView").hidden ? $("prayerView") : $("qiblaView")) : $("adhkarView");
    var rail = document.querySelector("nav.rail"), railH = rail ? rail.getBoundingClientRect().height : 0;
    var target = view, cards = view === $("adhkarView") ? [].slice.call(listEl.querySelectorAll(".card")) : [];
    var firstOpen = cards.filter(function (c) { return !c.classList.contains("done"); })[0];
    if (firstOpen && cards.indexOf(firstOpen) > 0) target = firstOpen;
    if (target === view) { window.scrollTo(0, 0); return; }
    window.scrollTo(0, Math.max(0, target.getBoundingClientRect().top + window.pageYOffset - railH - 16));
  }
  // The add form opens only from the small + button next to the title.
  // "أدعيتي" edit mode: adding (+) and deleting appear only after tapping «تعديل».
  // ---------- sharing a personal dua: copy, send to a friend, or an Instagram story picture ----------
  var APP_URL = location.origin + location.pathname.replace(/index\.html$/, "");
  var TPL = [
    { k: "green", n: "أخضر" }, { k: "sand", n: "رملي" }, { k: "night", n: "ليلي" }, { k: "rose", n: "وردي" }
  ];
  var spItem = null, spTpl = lsGet("azkar-story-tpl") || "green";
  function shareText(it) { return it.t + "\n\n🤲 من تطبيق حصن الأذكار\n" + APP_URL; }
  function dhikrFont() {
    var f = getComputedStyle(document.documentElement).getPropertyValue("--f-dhikr").trim() || '"Scheherazade New",serif';
    var z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dk")) || 1;
    return { f: f, z: z };
  }
  // Repeating eight-point stars, the classic Islamic pattern.
  function stars(ctx, W, H, step, color, alpha) {
    ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = 2;
    for (var y = 0; y < H + step; y += step) for (var x = (y / step) % 2 ? step / 2 : 0; x < W + step; x += step) {
      var r = step * 0.28;
      ctx.beginPath(); ctx.rect(x - r, y - r, 2 * r, 2 * r); ctx.stroke();
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI / 4); ctx.beginPath(); ctx.rect(-r, -r, 2 * r, 2 * r); ctx.stroke(); ctx.restore();
    }
    ctx.restore();
  }
  function frame(ctx, W, H, m, color, lw) {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = lw;
    var r = 46;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(m, m, W - 2 * m, H - 2 * m, r); else ctx.rect(m, m, W - 2 * m, H - 2 * m);
    ctx.stroke();
    ctx.lineWidth = lw / 2; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(m + 18, m + 18, W - 2 * m - 36, H - 2 * m - 36, r - 14); else ctx.rect(m + 18, m + 18, W - 2 * m - 36, H - 2 * m - 36);
    ctx.stroke(); ctx.restore();
  }
  function ornament(ctx, cx, cy, color, s) {
    ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = color; ctx.strokeStyle = color; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-200 * s, 0); ctx.lineTo(-40 * s, 0); ctx.moveTo(40 * s, 0); ctx.lineTo(200 * s, 0); ctx.stroke();
    ctx.rotate(Math.PI / 4); ctx.fillRect(-14 * s, -14 * s, 28 * s, 28 * s); ctx.rotate(-Math.PI / 4);
    [-1, 1].forEach(function (d) { ctx.beginPath(); ctx.arc(d * 30 * s, 0, 6 * s, 0, 7); ctx.fill(); });
    ctx.restore();
  }
  function crescent(ctx, x, y, r, color) {
    ctx.save(); ctx.beginPath(); ctx.rect(x - 2 * r, y - 2 * r, 4 * r, 4 * r); ctx.moveTo(x + r * 1.28, y - r * 0.18); ctx.arc(x + r * 0.42, y - r * 0.18, r * 0.86, 0, 7, true); ctx.clip("evenodd");
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore();
  }
  function wrapLines(ctx, text, maxW) {
    var out = [];
    text.split(/\n+/).forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), line = "";
      words.forEach(function (w) {
        var t = line ? line + " " + w : w;
        if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
      });
      if (line) out.push(line);
    });
    return out;
  }
  function drawStory(cv, it, k, small) {
    var ctx = cv.getContext("2d"), W = 1080, H = 1920;
    if (small) { ctx.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0); } else ctx.setTransform(1, 0, 0, 1, 0, 0);
    var th = {
      green: { bg: ["#0b3d31", "#0f5c4a", "#06261f"], ink: "#fbf6e9", acc: "#d9b65f", pat: "#d9b65f" },
      sand: { bg: ["#f7efdc", "#efe2c3", "#e6d4ad"], ink: "#1f3b31", acc: "#9a7a2c", pat: "#9a7a2c" },
      night: { bg: ["#0c1530", "#1b2a55", "#070c1c"], ink: "#f3f1ea", acc: "#e8c872", pat: "#8fa3d9" },
      rose: { bg: ["#fbeeee", "#f4dbdc", "#ecc8cb"], ink: "#4a2430", acc: "#b0546b", pat: "#b0546b" }
    }[k];
    var g = ctx.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, th.bg[0]); g.addColorStop(0.55, th.bg[1]); g.addColorStop(1, th.bg[2]);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    stars(ctx, W, H, 150, th.pat, k === "night" ? 0.08 : 0.1);
    if (k === "night") {
      crescent(ctx, 820, 300, 70, th.acc);
      ctx.fillStyle = th.acc; [[220, 260, 5], [330, 420, 3], [640, 200, 4], [900, 520, 3], [160, 1650, 4], [920, 1580, 5]].forEach(function (p) { ctx.beginPath(); ctx.arc(p[0], p[1], p[2], 0, 7); ctx.fill(); });
    }
    frame(ctx, W, H, 60, th.acc, 5);
    ctx.direction = "rtl"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    var fz = dhikrFont();
    ctx.fillStyle = th.acc; ctx.font = "600 52px " + fz.f;
    ctx.fillText("دُعَاء", W / 2, 330);
    ornament(ctx, W / 2, 410, th.acc, 1);
    // Fit the dua in the middle box, shrinking the text for long duas.
    var boxW = W - 260, boxTop = 480, boxBot = 1500, size = 84 * fz.z, lines, lh;
    for (; size > 30; size -= 3) {
      ctx.font = size + "px " + fz.f; lh = size * 1.95;
      lines = wrapLines(ctx, it.t, boxW);
      if (lines.length * lh <= boxBot - boxTop) break;
    }
    ctx.fillStyle = th.ink;
    var y0 = (boxTop + boxBot) / 2 - (lines.length - 1) * lh / 2;
    lines.forEach(function (l, i) { ctx.fillText(l, W / 2, y0 + i * lh); });
    ornament(ctx, W / 2, 1570, th.acc, 0.8);
    ctx.fillStyle = th.acc; ctx.font = "600 40px 'IBM Plex Sans Arabic',sans-serif";
    ctx.fillText("حصن الأذكار", W / 2, 1680);
    ctx.globalAlpha = 0.75; ctx.fillStyle = th.ink; ctx.font = "30px 'IBM Plex Sans Arabic',sans-serif";
    ctx.fillText("لا تنسونا من صالح دعائكم", W / 2, 1745); ctx.globalAlpha = 1;
  }
  function renderStory() {
    if (!spItem) return;
    drawStory($("spPrev"), spItem, spTpl);
    [].forEach.call($("spTpls").children, function (b) { b.setAttribute("aria-checked", b.dataset.k === spTpl ? "true" : "false"); });
  }
  TPL.forEach(function (t) {
    var b = el("button", "sp-tpl"); b.type = "button"; b.dataset.k = t.k; b.setAttribute("role", "radio"); b.setAttribute("aria-label", t.n);
    var c = document.createElement("canvas"); c.width = 180; c.height = 320; b.appendChild(c);
    b.addEventListener("click", function () { spTpl = t.k; lsSet("azkar-story-tpl", t.k); renderStory(); });
    $("spTpls").appendChild(b);
  });
  function openShare(it) {
    spItem = it;
    $("spText").textContent = it.t;
    $("spSheet").hidden = false; $("spBack").hidden = false;
    var fz = dhikrFont();
    var ready = document.fonts && document.fonts.load ? Promise.all([document.fonts.load("84px " + fz.f, it.t), document.fonts.load("600 40px 'IBM Plex Sans Arabic'", "حصن")]) : Promise.resolve();
    ready.catch(function () {}).then(function () {
      [].forEach.call($("spTpls").children, function (b) { drawStory(b.firstChild, { t: "سُبْحَانَ اللَّهِ" }, b.dataset.k, true); });
      renderStory();
    });
  }
  function closeShare() { $("spSheet").hidden = true; $("spBack").hidden = true; }
  $("spClose").addEventListener("click", closeShare);
  $("spBack").addEventListener("click", closeShare);
  $("spCopy").addEventListener("click", function () {
    var t = spItem ? shareText(spItem) : "";
    function fallback() {
      var ta = document.createElement("textarea"); ta.value = t; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); toast("نُسخ الدعاء"); } catch (e) { toast("تعذّر النسخ"); } ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { toast("نُسخ الدعاء"); }, fallback); else fallback();
  });
  $("spSend").addEventListener("click", function () {
    var t = spItem ? shareText(spItem) : "";
    if (navigator.share) navigator.share({ text: t }).catch(function () {});
    else location.href = "https://wa.me/?text=" + encodeURIComponent(t);
  });
  $("spStory").addEventListener("click", function () {
    var cv = $("spPrev");
    cv.toBlob(function (blob) {
      if (!blob) return toast("تعذّر تجهيز الصورة");
      var file = new File([blob], "dua-story.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file] }).catch(function () {});
      } else {
        var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "dua-story.png";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        toast("حُفظت الصورة، انشرها من إنستغرام كستوري");
      }
    }, "image/png");
  });
  var myEditing = false;
  function setMyEditing(on) {
    myEditing = on;
    $("myEdit").textContent = on ? "تم" : "تعديل";
    $("myEdit").setAttribute("aria-pressed", on ? "true" : "false");
    if (!on) showMyForm(false);
  }
  $("myEdit").addEventListener("click", function () { setMyEditing(!myEditing); render(); });
  function showMyForm(open) {
    $("myForm").hidden = !open;
    $("myAdd").setAttribute("aria-expanded", open ? "true" : "false");
    $("myAdd").setAttribute("aria-label", open ? "إغلاق" : "إضافة دعاء");
    if (open) { $("myMsg").textContent = ""; $("myForm").scrollIntoView({ block: "center" }); setTimeout(function () { $("myText").focus(); }, 50); }
  }
  $("myAdd").addEventListener("click", function () { showMyForm($("myForm").hidden); });
  $("myCancel").addEventListener("click", function () { showMyForm(false); });
  $("myForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var t = $("myText").value.trim(), n = parseInt($("myCount").value, 10);
    if (!t) { $("myMsg").textContent = "اكتب الدعاء أولًا."; $("myText").focus(); return; }
    if (!(n >= 1 && n <= 1000)) { $("myMsg").textContent = "عدد المرات من 1 إلى 1000."; return; }
    var a = myDuas();
    a.push({ id: "my" + Date.now().toString(36), c: "mine", t: t.slice(0, 1500), n: n, s: "", g: "دعائي" });
    saveMyDuas(a);
    $("myText").value = ""; $("myCount").value = 1; $("myMsg").textContent = "";
    showMyForm(false);
    render(); toast("أُضيف دعاؤك");
  });
  window.addEventListener("hashchange", onHash);

  // ---------- smart reminders: a finished section stops today's reminder for it ----------
  var lastItems = [], lastCatObj = null, lastCat = "";
  function adoneGet() {
    try { var a = JSON.parse(lsGet("azkar-adone") || "null"); if (a && a.day === todayStr() && Array.isArray(a.ks)) return a.ks; } catch (e) {}
    return [];
  }
  function markAdhkarDone(cat) {
    var k = { morning: "am", evening: "pm", sleep: "sl" }[cat];
    if (!k) return;
    var ks = adoneGet();
    if (ks.indexOf(k) < 0) ks.push(k);
    lsSet("azkar-adone", JSON.stringify({ day: todayStr(), ks: ks }));
    var ep = lsGet("azkar-push-ep");
    if (pushUrl() && ep) fetch(pushUrl() + "/adhkar/done", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: ep, day: todayStr(), k: k }) }).catch(function () {});
  }

  // ---------- appearance: follow the phone, or always light / dark ----------
  function applyTheme(t) {
    if (t) document.documentElement.setAttribute("data-theme", t); else document.documentElement.removeAttribute("data-theme");
    [].forEach.call($("thGrid").children, function (b) { b.setAttribute("aria-checked", b.dataset.t === t ? "true" : "false"); });
  }
  [].forEach.call($("thGrid").children, function (b) {
    b.addEventListener("click", function () { lsSet("azkar-theme", b.dataset.t); applyTheme(b.dataset.t); });
  });
  applyTheme(lsGet("azkar-theme") || "");

  // ---------- Ramadan ----------
  function hijriOff() { var v = parseInt(lsGet("azkar-hijri-off") || "0", 10); return v === 1 || v === -1 ? v : 0; }
  function hijriParts(d) {
    try {
      var o = {};
      new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "numeric", year: "numeric" })
        .formatToParts(new Date(d.getTime() + hijriOff() * 86400000))
        .forEach(function (x) { if (x.type === "day" || x.type === "month" || x.type === "year") o[x.type] = parseInt(x.value, 10); });
      return o.month ? { y: o.year, m: o.month, d: o.day } : null;
    } catch (e) { return null; }
  }
  var riCache = { key: "", v: null };
  function ramadanInfo() {
    var key = todayStr() + "|" + hijriOff();
    if (riCache.key === key) return riCache.v;
    var now = new Date(), h = hijriParts(now), v = { on: false, y: 0 };
    if (h) {
      if (h.m === 9) v = { on: true, y: h.y, day: h.d };
      else {
        v = { on: false, y: h.m > 9 ? h.y + 1 : h.y };
        if (h.m === 8) for (var i = 1; i <= 31; i++) {
          var x = hijriParts(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i));
          if (x && x.m === 9) { v = { on: false, soon: true, left: i, y: x.y }; break; }
        }
      }
    }
    riCache = { key: key, v: v };
    return v;
  }
  function daysAr(n) { return n === 1 ? "يوم واحد" : n === 2 ? "يومان" : n <= 10 ? n + " أيام" : n + " يومًا"; }
  function rmLoad(y) {
    var st = null;
    try { st = JSON.parse(lsGet("azkar-ramadan") || "null"); } catch (e) {}
    if (!st || st.y !== y) st = { y: y, days: {}, juz: 0, khatm: 0 };
    return st;
  }
  function rmSave(st) { lsSet("azkar-ramadan", JSON.stringify(st)); }
  var RM_CHECK = [{ k: "f", n: "صمت اليوم", i: "🌙" }, { k: "t", n: "صلّيت التراويح", i: "🕌" }, { k: "q", n: "قرأت وردي", i: "📖" }, { k: "s", n: "تصدّقت", i: "🤲" }];
  var rmSel = 0;
  function renderRamadan() {
    var box = $("rmPanel"), ri = ramadanInfo(), st = rmLoad(ri.y);
    box.textContent = "";
    var hero = el("div", "rm-hero");
    hero.appendChild(el("i", "rm-moon"));
    hero.appendChild(el("span", "rm-eyebrow", "رمضان " + ri.y + " هـ"));
    hero.appendChild(el("b", "rm-title", ri.on ? "اليوم " + ri.day + " من رمضان" : ri.soon ? "باقي " + daysAr(ri.left) + " على رمضان" : "رمضان قادم بإذن الله"));
    if (ptTimes) {
      var cd = el("div", "rm-count"); cd.appendChild(el("span", null, "")); cd.appendChild(el("b", null, "--:--:--"));
      cd.firstChild.id = "rmCdLbl"; cd.lastChild.id = "rmCd";
      hero.appendChild(cd);
      var tm = el("div", "rm-times"), t = ptTimes.today;
      [["الإمساك", new Date(t.fajr.getTime() - 10 * 60000)], ["الفجر", t.fajr], ["المغرب · الإفطار", t.maghrib]].forEach(function (r) {
        var d = el("div"); d.appendChild(el("span", null, r[0])); d.appendChild(el("b", null, fmtTime(r[1]))); tm.appendChild(d);
      });
      hero.appendChild(tm);
    } else hero.appendChild(el("p", "rm-note", "اسمح بالوصول إلى الموقع لتظهر أوقات السحور والإفطار."));
    box.appendChild(hero);

    if (ri.on) {
      if (!rmSel || rmSel > ri.day) rmSel = ri.day;
      var c1 = el("div", "rm-card"), h3 = el("h3", null, rmSel === ri.day ? "يومي في رمضان" : "اليوم " + rmSel + " من رمضان");
      h3.appendChild(el("small", null, "اضغط على أي يوم لتعديله"));
      c1.appendChild(h3);
      var rec = st.days[rmSel] || {}, chks = el("div", "rm-checks");
      RM_CHECK.forEach(function (c) {
        var b = el("button", "rm-chk", c.i + " " + c.n); b.type = "button";
        b.setAttribute("aria-pressed", rec[c.k] ? "true" : "false");
        b.addEventListener("click", function () {
          var r = st.days[rmSel] || {};
          if (r[c.k]) delete r[c.k]; else r[c.k] = 1;
          st.days[rmSel] = r; rmSave(st); haptic(20, 1); renderRamadan();
        });
        chks.appendChild(b);
      });
      c1.appendChild(chks);
      var grid = el("div", "rm-grid");
      for (var dd = 1; dd <= 30; dd++) (function (dn) {
        var r = st.days[dn] || {}, n = Object.keys(r).length, b = el("button", "rm-day" + (n ? " l" + n : "") + (dn === ri.day ? " today" : "") + (dn === rmSel ? " sel" : ""), String(dn));
        b.type = "button"; b.disabled = dn > ri.day;
        b.setAttribute("aria-label", "اليوم " + dn + (n ? "، " + n + " من 4" : ""));
        b.addEventListener("click", function () { rmSel = dn; renderRamadan(); });
        grid.appendChild(b);
      })(dd);
      c1.appendChild(grid);
      var fasted = Object.keys(st.days).filter(function (k) { return st.days[k].f; }).length;
      var tar = Object.keys(st.days).filter(function (k) { return st.days[k].t; }).length;
      c1.appendChild(el("p", "rm-legend", "صمت " + fasted + " · تراويح " + tar + " · كلما امتلأ لون اليوم أنجزت أكثر"));
      box.appendChild(c1);
    } else {
      var c0 = el("div", "rm-card");
      c0.appendChild(el("h3", null, "يومي في رمضان"));
      c0.appendChild(el("p", "rm-note", "مع أول أيام رمضان يظهر هنا جدول الشهر: الصيام والتراويح والورد والصدقة لكل يوم، وتصلك تنبيهات السحور والإفطار."));
      box.appendChild(c0);
    }

    var c2 = el("div", "rm-card"), h = el("h3", null, "الختمة");
    h.appendChild(el("small", null, st.khatm ? "أتممت " + st.khatm + (st.khatm === 1 ? " ختمة" : " ختمات") : "جزء كل يوم = ختمة في الشهر"));
    c2.appendChild(h);
    c2.appendChild(el("p", "rm-note", st.juz ? "قرأت " + st.juz + " من 30 جزءًا · التالي: الجزء " + (st.juz + 1) : "ابدأ بالجزء الأول، واضغط «قرأت جزءًا» بعد كل جزء."));
    var bar = el("div", "rm-bar"), fill = el("i"); fill.style.width = (st.juz / 30 * 100) + "%"; bar.appendChild(fill); c2.appendChild(bar);
    var ks = el("div", "rm-k"), plus = el("button", "btn primary", "قرأت جزءًا +"), minus = el("button", "btn", "تراجع");
    plus.type = minus.type = "button";
    plus.addEventListener("click", function () {
      st.juz++; haptic(25, 1);
      if (st.juz >= 30) { st.juz = 0; st.khatm++; rmSave(st); renderRamadan(); celebrate({ name: "ختمة القرآن" }); return; }
      rmSave(st); renderRamadan();
    });
    minus.addEventListener("click", function () { if (st.juz > 0) { st.juz--; rmSave(st); renderRamadan(); } });
    minus.disabled = !st.juz;
    ks.appendChild(plus); ks.appendChild(minus); c2.appendChild(ks);
    box.appendChild(c2);
    tickRamadan();
  }
  function tickRamadan() {
    if (!ptTimes || $("rmPanel").hidden || !$("rmCd")) return;
    var now = Date.now(), t = ptTimes.today, lbl, at;
    if (now < t.fajr.getTime()) { lbl = "ينتهي السحور بعد"; at = t.fajr; }
    else if (now < t.maghrib.getTime()) { lbl = "الإفطار بعد"; at = t.maghrib; }
    else { lbl = "ينتهي السحور بعد"; at = ptTimes.tomorrowFajr; }
    $("rmCdLbl").textContent = lbl;
    $("rmCd").textContent = fmtLeft(at.getTime() - now);
  }
  $("sHijri").value = String(hijriOff());
  $("sHijri").addEventListener("change", function () { lsSet("azkar-hijri-off", $("sHijri").value); riCache.key = ""; render(); if (ptTimes) renderPrayer(); });

  // ---------- المسبحة (free tasbih counter) ----------
  var TB_PHRASES = ["سُبْحَانَ اللَّهِ", "الْحَمْدُ لِلَّهِ", "اللَّهُ أَكْبَرُ", "لَا إِلَهَ إِلَّا اللَّهُ", "أَسْتَغْفِرُ اللَّهَ", "سُبْحَانَ اللَّهِ وَبِحَمْدِهِ", "اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ", "لَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ"];
  var TB_TARGETS = [33, 100, 1000, 0];
  var tb = { p: TB_PHRASES[0], t: 33, c: 0, r: 0, custom: [], tot: {}, day: "", dn: 0 };
  try { var tbs = JSON.parse(lsGet("azkar-tasbih") || "null"); if (tbs) for (var tk in tbs) tb[tk] = tbs[tk]; } catch (e) {}
  function tbSave() { lsSet("azkar-tasbih", JSON.stringify(tb)); }
  function tbList() { return TB_PHRASES.concat(tb.custom || []); }
  function renderTasbih() {
    if (tbList().indexOf(tb.p) < 0) tb.p = TB_PHRASES[0];
    var ph = $("tbPhrases"); ph.textContent = "";
    tbList().forEach(function (p) {
      var custom = TB_PHRASES.indexOf(p) < 0, b = el("button", "tb-chip", p);
      b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", p === tb.p ? "true" : "false");
      if (custom && p === tb.p) {
        var x = el("span", "x", "✕"); x.setAttribute("aria-label", "حذف هذا الذكر"); b.appendChild(x);
        x.addEventListener("click", function (ev) {
          ev.stopPropagation();
          tb.custom = tb.custom.filter(function (q) { return q !== p; }); tb.p = TB_PHRASES[0]; tb.c = 0; tb.r = 0; tbSave(); renderTasbih();
        });
      }
      b.addEventListener("click", function () { if (tb.p === p) return; tb.p = p; tb.c = 0; tb.r = 0; tbSave(); renderTasbih(); });
      ph.appendChild(b);
    });
    var add = el("button", "tb-chip add", "+ ذكر آخر"); add.type = "button";
    add.addEventListener("click", function () { $("tbAddForm").hidden = !$("tbAddForm").hidden; if (!$("tbAddForm").hidden) $("tbAddIn").focus(); });
    ph.appendChild(add);
    var tg = $("tbTargets"); tg.textContent = "";
    TB_TARGETS.forEach(function (n) {
      var b = el("button", "tb-chip tg", n ? "× " + n : "بلا حد"); b.type = "button";
      b.setAttribute("role", "radio"); b.setAttribute("aria-checked", n === tb.t ? "true" : "false");
      b.addEventListener("click", function () { tb.t = n; tb.c = 0; tb.r = 0; tbSave(); renderTasbih(); });
      tg.appendChild(b);
    });
    var on = ph.querySelector('[aria-checked="true"]');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "nearest" });
    tbUpdate();
  }
  function tbUpdate() {
    if (tb.day !== todayStr()) { tb.day = todayStr(); tb.dn = 0; }
    $("tbPhrase").textContent = tb.p;
    $("tbCount").textContent = tb.c;
    $("tbOf").textContent = tb.t ? "من " + tb.t : "تسبيحة";
    $("tbRing").style.setProperty("--p", tb.t ? (tb.c / tb.t * 100).toFixed(1) : (tb.c % 100));
    $("tbRound").textContent = tb.t && tb.c >= tb.t ? "✓ أتممت " + tb.t + " · اضغط لدورة جديدة" : tb.r ? "الدورة " + (tb.r + 1) : "";
    $("tbToday").textContent = tb.dn;
    $("tbTotal").textContent = (tb.tot && tb.tot[tb.p]) || 0;
    $("tbRounds").textContent = tb.r;
    $("tbPad").setAttribute("aria-label", tb.p + "، " + tb.c + (tb.t ? " من " + tb.t : "") + ". اضغط للتسبيح");
  }
  $("tbPad").addEventListener("click", function () {
    if (tb.day !== todayStr()) { tb.day = todayStr(); tb.dn = 0; }
    if (tb.t && tb.c >= tb.t) tb.c = 0;
    tb.c++; tb.dn++;
    tb.tot = tb.tot || {}; tb.tot[tb.p] = (tb.tot[tb.p] || 0) + 1;
    var pad = $("tbPad");
    if (tb.t && tb.c === tb.t) {
      tb.r++; haptic([70, 50, 70], 2);
      pad.classList.remove("hit"); void pad.offsetWidth; pad.classList.add("hit");
    } else haptic(18, 1);
    tbSave(); tbUpdate();
  });
  $("tbUndo").addEventListener("click", function () {
    if (tb.c <= 0) return;
    if (tb.t && tb.c === tb.t) tb.r = Math.max(0, tb.r - 1);
    tb.c--; tb.dn = Math.max(0, tb.dn - 1);
    if (tb.tot && tb.tot[tb.p]) tb.tot[tb.p]--;
    tbSave(); tbUpdate();
  });
  $("tbReset").addEventListener("click", function () {
    var b = $("tbReset");
    if (!b.dataset.sure && tb.c) { b.dataset.sure = "1"; b.textContent = "تأكيد التصفير"; setTimeout(function () { delete b.dataset.sure; b.textContent = "تصفير"; }, 3000); return; }
    delete b.dataset.sure; b.textContent = "تصفير";
    tb.c = 0; tb.r = 0; tbSave(); tbUpdate();
  });
  $("tbAddForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var v = $("tbAddIn").value.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!v) return;
    tb.custom = tb.custom || [];
    if (tbList().indexOf(v) < 0) tb.custom.push(v);
    tb.p = v; tb.c = 0; tb.r = 0; tbSave();
    $("tbAddIn").value = ""; $("tbAddForm").hidden = true;
    renderTasbih();
  });

  // ---------- focus mode: one dhikr full screen, tap anywhere to count ----------
  var fc = { items: [], i: 0, lp: null, lpFired: false, x0: 0, y0: 0, busy: false };
  function fcOpen() {
    fc.items = lastItems.filter(function (it) { return !removed[it.id]; });
    if (!fc.items.length) return;
    var first = 0;
    for (var k = 0; k < fc.items.length; k++) if (left(fc.items[k]) > 0) { first = k; break; }
    fc.i = first;
    $("focus").hidden = false; document.body.style.overflow = "hidden";
    fcShow();
  }
  function fcClose() { $("focus").hidden = true; document.body.style.overflow = ""; render(); }
  function fcShow() {
    var it = fc.items[fc.i], n = countOf(it), l = left(it);
    $("fcWhen").textContent = it.w || "";
    $("fcTxt").textContent = it.t;
    $("focus").classList.toggle("long", it.t.length > 220);
    $("fcSrc").textContent = (it.g ? it.g : "") + (it.s ? " · " + it.s : "");
    $("fcPos").textContent = (fc.i + 1) + " من " + fc.items.length;
    $("fcLeft").textContent = l === 0 ? "✓" : l;
    $("fcRing").classList.toggle("done", l === 0);
    $("fcRing").style.setProperty("--p", ((n - l) / n * 100).toFixed(1));
    var dots = $("fcDots"); dots.textContent = "";
    if (fc.items.length <= 40) fc.items.forEach(function (x, j) { dots.appendChild(el("i", j === fc.i ? "c" : left(x) === 0 ? "d" : "")); });
    $("fcBody").scrollTop = 0;
  }
  function fcGo(d) {
    var j = fc.i + d;
    if (j < 0 || j >= fc.items.length) return;
    var f = $("focus"); f.classList.add("swap");
    setTimeout(function () { fc.i = j; fcShow(); f.classList.remove("swap"); }, 160);
  }
  function fcTap() {
    if (fc.busy) return;
    checkDay();
    var it = fc.items[fc.i], l = left(it);
    if (l === 0) { fcGo(1); return; }
    prog.left[it.id] = l - 1; saveProg();
    var f = $("focus"); f.classList.add("tap"); setTimeout(function () { f.classList.remove("tap"); }, 90);
    fcShow();
    if (l - 1 > 0) { haptic(25, 1); return; }
    var allDone = fc.items.every(function (x) { return left(x) === 0; });
    if (allDone) {
      haptic([120, 70, 120, 70, 260], 3);
      markAdhkarDone(lastCat);
      fc.busy = true;
      setTimeout(function () { fc.busy = false; fcClose(); celebrate(lastCatObj); }, 450);
      return;
    }
    haptic([70, 50, 70], 2);
    var next = -1;
    for (var k = fc.i + 1; k < fc.items.length; k++) if (left(fc.items[k]) > 0) { next = k; break; }
    if (next < 0) for (k = 0; k < fc.i; k++) if (left(fc.items[k]) > 0) { next = k; break; }
    fc.busy = true;
    setTimeout(function () { fc.busy = false; if (next >= 0) fcGo(next - fc.i); }, 380);
  }
  function fcUndo() {
    var it = fc.items[fc.i], n = countOf(it), l = left(it);
    if (l >= n) return;
    prog.left[it.id] = l + 1; saveProg(); fcShow(); haptic(15, 1); toast("تراجعت عدّة واحدة");
  }
  $("focusBtn").addEventListener("click", fcOpen);
  $("fcClose").addEventListener("click", function (ev) { ev.stopPropagation(); fcClose(); });
  var fcArea = $("focus");
  fcArea.addEventListener("pointerdown", function (ev) {
    if (ev.target.closest("#fcClose")) return;
    fc.x0 = ev.clientX; fc.y0 = ev.clientY; fc.lpFired = false;
    fc.lp = setTimeout(function () { fc.lpFired = true; fcUndo(); }, 550);
  });
  fcArea.addEventListener("pointermove", function (ev) { if (fc.lp && (Math.abs(ev.clientX - fc.x0) > 10 || Math.abs(ev.clientY - fc.y0) > 10)) { clearTimeout(fc.lp); fc.lp = null; } });
  fcArea.addEventListener("pointercancel", function () { clearTimeout(fc.lp); fc.lp = null; });
  fcArea.addEventListener("pointerup", function (ev) {
    clearTimeout(fc.lp); fc.lp = null;
    if (ev.target.closest("#fcClose") || fc.lpFired) return;
    var dx = ev.clientX - fc.x0, dy = ev.clientY - fc.y0;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { fcGo(dx > 0 ? 1 : -1); return; } // RTL: swipe right = next
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) return; // a scroll, not a tap
    fcTap();
  });
  fcArea.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
  document.addEventListener("keydown", function (ev) {
    if ($("focus").hidden) return;
    if (ev.key === "Escape") fcClose();
    else if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); fcTap(); }
    else if (ev.key === "ArrowLeft") fcGo(1);
    else if (ev.key === "ArrowRight") fcGo(-1);
  });

  // ---------- updates: apply a new version as soon as the app is opened or brought back ----------
  // Compares the published files' fingerprints (ETag) with the ones this copy started with.
  var buildSig = null, updating = false;
  function fileSig(files) {
    return Promise.all(files.map(function (f) {
      return fetch(f + "?t=" + Date.now(), { method: "HEAD", cache: "no-store" })
        .then(function (r) { return r.ok ? (r.headers.get("etag") || r.headers.get("last-modified") || "") : ""; });
    })).then(function (a) { return a.join("|"); });
  }
  function checkForUpdate(files, canReload) {
    if (updating || navigator.onLine === false) return;
    fileSig(files).then(function (sig) {
      if (!sig.replace(/\|/g, "")) return;
      if (buildSig === null) { buildSig = sig; return; }
      if (sig !== buildSig && canReload()) { updating = true; location.reload(); }
    }).catch(function () {});
  }
  var APP_FILES = ["index.html", "app.js", "prayer.js"];
  function canReloadMain() { return !editing && $("focus").hidden && $("sheet").hidden && $("alertCard").hidden && $("myForm").hidden && $("celebrate").hidden; }
  setTimeout(function () { checkForUpdate(APP_FILES, canReloadMain); }, 1500);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") checkForUpdate(APP_FILES, canReloadMain);
  });
  setInterval(function () { if (document.visibilityState === "visible") checkForUpdate(APP_FILES, canReloadMain); }, 5 * 60000);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") { checkDay(); if (!editing) fetchShared(false); }
  });

  if (saved) { data = clone(saved); render(); }
  syncAdminUi();
  fetchShared(false);
  renderPrayer();
  locate();
  setTimeout(syncPush, 4000);

  if ("serviceWorker" in navigator) {
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (hadController && !reloaded && !editing) { reloaded = true; location.reload(); }
    });
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").then(function (reg) { reg.update(); }).catch(function () {});
    });
  }
})();
