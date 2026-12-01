/* dict-learn — Pimsleur-first learning mode.
 *
 * One screen, one sentence, one loop:
 *   cue (base language) -> 3-5s SILENCE (no answer on screen) -> answer (target)
 *   -> optional slow shadow repeat -> self-grade -> next.
 *
 * Design notes:
 *  - Active recall, not recognition: the answer is never visible during the
 *    pause, and the learner must produce the sentence before seeing it.
 *  - Content is curated from the existing drills.json (rows with a non-empty
 *    Vietnamese hint), so there is no new paid LLM call and no new data file.
 *  - Progression follows the 80% rule: a lesson unlocks the next one only
 *    after >=80% of its sentences were said correctly. Missed sentences are
 *    recycled into later sessions with a simple 1 / 3 / 7-day gap.
 *  - The legacy app.js UI is left intact (DOM ids + E2E harness contract).
 *    This module only overlays it; "Giao diện cũ" switches back.
 */
(function () {
  "use strict";
  if (typeof window === "undefined") return;
  var D = window.document;
  if (!D || !D.getElementById) return;

  var SILENCE_MS = 4000;      // video: 3-5 seconds of enforced retrieval
  var EARLY_REVEAL_MS = 2000; // accessibility: never block longer than this
  var LESSON_SIZE = 12;       // video: 10-15 useful sentences per day
  var PASS_RATE = 0.8;        // video: move on only at ~80% correct
  var REVIEW_CAP = 6;         // old sentences mixed into a new lesson
  var STORE_KEY = "dict_pimsleur_v1_vi_en";
  var MODE_KEY = "dict_pimsleur_enabled";

  var $ = function (id) { return D.getElementById(id) || null; };
  var els = {};
  var data = null;            // { concepts: [], pool: [] }
  var progress = null;
  var session = null;         // { lessonIndex, queue, pos, lessonIds, results, phase }
  var timers = [];
  var micActive = false;
  var micMatched = false;
  var lastBack = 0;
  var toastTimer = null;

  function pad(n) { return String(n).padStart(2, "0"); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function isoAfter(days) {
    var d = new Date();
    d.setDate(d.getDate() + days);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function levelOf(rank) {
    if (rank < 2000) return "A1";
    if (rank < 4000) return "A2";
    if (rank < 6000) return "B1";
    if (rank < 8000) return "B2";
    if (rank < 10000) return "C1";
    return "C2";
  }
  function normalize(s) {
    var out = String(s == null ? "" : s).toLowerCase();
    if (out.normalize) out = out.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return out.replace(/[’‘]/g, "'")
      .replace(/[.,!?;:"()\[\]¡¿。、！？…—–]/g, " ")
      .replace(/\s+/g, " ").trim();
  }
  function clearTimers() {
    for (var i = 0; i < timers.length; i++) {
      try { clearTimeout(timers[i]); clearInterval(timers[i]); } catch (e) {}
    }
    timers = [];
  }
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function show(el, yes) { if (el) el.classList.toggle("hidden", !yes); }
  function text(el, s) { if (el) el.textContent = String(s == null ? "" : s); }
  function width(el, pct) { if (el) el.style.width = Math.max(0, Math.min(100, pct)) + "%"; }

  function cacheEls() {
    var ids = ["pimsleur-screen", "pm-safety", "pm-safety-ok", "pm-sound", "pm-legacy",
      "pm-loading", "pm-error", "pm-home", "pm-kicker", "pm-title", "pm-home-sub",
      "pm-progress-wrap", "pm-progress-bar", "pm-start", "pm-step", "pm-counter", "pm-quit",
      "pm-cue-wrap", "pm-cue", "pm-cue-play", "pm-silence", "pm-count", "pm-mic",
      "pm-mic-note", "pm-mic-input", "pm-reveal", "pm-answer", "pm-answer-text",
      "pm-slow", "pm-right", "pm-wrong", "pm-done", "pm-done-title", "pm-done-sub",
      "pm-score-num", "pm-next", "pm-again", "pm-home-btn", "pm-toast"];
    for (var i = 0; i < ids.length; i++) els[ids[i]] = $(ids[i]);
  }

  // ---------------------------------------------------------------- storage
  function blankProgress() {
    return { v: 1, unlocked: 0, lessons: {}, items: {}, safetySeen: false };
  }
  function normalizeProgress(raw) {
    var p = blankProgress();
    if (!raw || typeof raw !== "object") return p;
    p.unlocked = Math.max(0, parseInt(raw.unlocked, 10) || 0);
    p.safetySeen = !!raw.safetySeen;
    if (raw.lessons && typeof raw.lessons === "object") p.lessons = raw.lessons;
    if (raw.items && typeof raw.items === "object") p.items = raw.items;
    return p;
  }
  function readProgress() {
    if (window.SrsStore && window.SrsStore.get) {
      return window.SrsStore.get(STORE_KEY).then(normalizeProgress, function () {
        return readProgressLocal();
      });
    }
    return Promise.resolve(readProgressLocal());
  }
  function readProgressLocal() {
    try {
      return normalizeProgress(JSON.parse(window.localStorage.getItem(STORE_KEY) || "null"));
    } catch (e) { return blankProgress(); }
  }
  function writeProgress() {
    if (window.SrsStore && window.SrsStore.set) {
      return window.SrsStore.set(STORE_KEY, progress).catch(function () { writeProgressLocal(); });
    }
    return Promise.resolve(writeProgressLocal());
  }
  function writeProgressLocal() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(progress)); } catch (e) {}
  }

  // ------------------------------------------------------------------ data
  function fetchJSON(url) {
    return window.fetch(url).then(function (r) {
      if (!r || !r.ok && r.ok !== undefined) throw new Error("HTTP " + (r && r.status));
      return r.json();
    });
  }
  function loadData() {
    var lite = !!(window.location && /[?&]lite=1/.test(window.location.search || ""));
    var base = lite ? "data/lite/" : "data/";
    // Prefer the aligned vi<->en examples: they are natural, short, communicative
    // sentences. drills.json is only a fallback (its hints read like templates).
    return Promise.all([
      fetchJSON(base + "concepts.json"),
      fetchJSON(base + "lang/vi.json"),
      fetchJSON(base + "lang/en.json"),
      fetchJSON(base + "drills.json")
    ]).then(function (parts) {
      var concepts = parts[0] || [];
      var vi = parts[1] || { e: {} };
      var en = parts[2] || { e: {} };
      var drills = parts[3] || {};
      var pool = [];
      for (var rank = 0; rank < concepts.length; rank++) {
        var id = concepts[rank];
        var cue = String((vi.e && vi.e[id]) || "").trim();
        var answer = String((en.e && en.e[id]) || "").trim();
        if (!cue || !answer) {
          var rows = drills[id];
          if (!rows || !rows.length) continue;
          var pick = null;
          for (var i = 0; i < rows.length; i++) {
            var r = rows[i];
            if (!r || !r.s || !(r.h || "").trim()) continue;
            if (r.t === "present_simple" && r.p === "affirmative") { pick = r; break; }
            if (!pick) pick = r;
          }
          if (!pick) continue;
          cue = String(pick.h).trim();
          answer = String(pick.s).trim();
        }
        pool.push({ id: id, s: answer, h: cue, rank: rank, level: levelOf(rank) });
      }
      if (!pool.length) throw new Error("Không có câu song ngữ trong kho dữ liệu");
      data = { concepts: concepts, pool: pool };
    });
  }

  // --------------------------------------------------------------- session
  function lessonItems(index) {
    var start = index * LESSON_SIZE;
    var out = data.pool.slice(start, start + LESSON_SIZE);
    if (out.length < LESSON_SIZE) {
      for (var i = 0; out.length < LESSON_SIZE && i < data.pool.length; i++) out.push(data.pool[i]);
    }
    return out;
  }
  function buildSession(forceIndex) {
    var today = todayISO();
    var lessonIndex = forceIndex == null ? progress.unlocked : forceIndex;
    var fresh = lessonItems(lessonIndex);
    var freshIds = {};
    for (var i = 0; i < fresh.length; i++) freshIds[fresh[i].id] = 1;
    var review = [];
    Object.keys(progress.items || {}).forEach(function (id) {
      var rec = progress.items[id];
      if (!rec || !rec.due || rec.due > today || freshIds[id]) return;
      for (var j = 0; j < data.pool.length; j++) {
        if (data.pool[j].id === id) { review.push(data.pool[j]); break; }
      }
    });
    review.sort(function (a, b) {
      var da = progress.items[a.id].due || "", db = progress.items[b.id].due || "";
      return da < db ? -1 : da > db ? 1 : a.rank - b.rank;
    });
    review = review.slice(0, REVIEW_CAP);
    // interleave: old sentences sit between new ones (video: trộn câu cũ vào giữa bài mới)
    var queue = [], ri = 0, fi = 0;
    while (fi < fresh.length || ri < review.length) {
      if (fi < fresh.length) queue.push({ item: fresh[fi], review: false });
      if (ri < review.length && fi >= 1) queue.push({ item: review[ri++], review: true });
      fi++;
    }
    session = {
      lessonIndex: lessonIndex,
      queue: queue,
      pos: 0,
      lessonIds: fresh.map(function (x) { return x.id; }),
      results: {},
      phase: "home"
    };
    return session;
  }
  function current() {
    return session && session.queue && session.queue[session.pos] ? session.queue[session.pos] : null;
  }

  // ------------------------------------------------------------------- TTS
  function soundEnabled() {
    try { return window.localStorage.getItem("dict_pimsleur_muted") !== "1"; } catch (e) { return true; }
  }
  function syncSound() {
    if (els["pm-sound"]) els["pm-sound"].textContent = soundEnabled() ? "🔊" : "🔇";
  }
  function speak(text, lang, speed) {
    if (!soundEnabled() || !window.TTS || !window.TTS.speak) return Promise.resolve(false);
    var opts = speed ? { speed: speed } : undefined;
    return window.TTS.speak(text, lang, opts).then(function (r) { return !!(r && r.ok); },
      function () { return false; });
  }
  function speakThen(text, lang, speed, fn, fallbackMs) {
    var fired = false;
    function go() { if (!fired) { fired = true; fn(); } }
    speak(text, lang, speed).then(go, go);
    later(go, fallbackMs || 2600); // never wait forever on a broken engine
  }

  // ------------------------------------------------------------------- UI
  function toast(msg) {
    var t = els["pm-toast"];
    if (!t) return;
    text(t, msg);
    show(t, true);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { show(t, false); }, 2200);
  }
  function isActive() {
    return !!D.body && D.body.classList.contains("pimsleur-mode");
  }
  function setActive(on, persist) {
    if (!D.body) return;
    D.body.classList.toggle("pimsleur-mode", !!on);
    var screen = els["pimsleur-screen"];
    if (screen) screen.style.display = on ? "" : "none";
    if (persist) {
      try { window.localStorage.setItem(MODE_KEY, on ? "1" : "0"); } catch (e) {}
    }
    if (!on && !$("pm-floating-back")) {
      var btn = D.createElement("button");
      btn.id = "pm-floating-back";
      btn.className = "pm-floating-back";
      btn.type = "button";
      btn.textContent = "🎧";
      btn.title = "Về bài học Pimsleur";
      if (btn.setAttribute) btn.setAttribute("aria-label", "Về bài học Pimsleur");
      btn.onclick = function () {
        if (btn.parentNode) btn.parentNode.removeChild(btn);
        setActive(true, true);
        if (!data) boot(); else renderHome();
      };
      if (D.body.appendChild) D.body.appendChild(btn);
    }
  }

  function renderHome() {
    clearTimers();
    if (session) session.phase = "home";
    show(els["pm-loading"], false);
    show(els["pm-error"], false);
    show(els["pm-step"], false);
    show(els["pm-done"], false);
    show(els["pm-home"], true);
    if (!data) return;
    var n = buildSession(null);
    var level = n.queue.length ? n.queue[0].item.level : "A1";
    var done = 0, total = 0;
    Object.keys(progress.lessons || {}).forEach(function (k) {
      done++;
      total = Math.max(total, progress.lessons[k].acc || 0);
    });
    text(els["pm-kicker"], "BÀI " + (n.lessonIndex + 1) + " · " + level);
    text(els["pm-title"], "12 câu hôm nay");
    var reviewCount = n.queue.filter(function (q) { return q.review; }).length;
    text(els["pm-home-sub"], "Nghe tiếng Việt, tự nói, rồi nghe đáp án."
      + (reviewCount ? " Kèm " + reviewCount + " câu cũ cần ôn." : ""));
    show(els["pm-progress-wrap"], done > 0);
    width(els["pm-progress-bar"], Math.min(100, done * 6));
    if (els["pm-start"]) els["pm-start"].textContent = "Bắt đầu bài " + (n.lessonIndex + 1) + " →";
  }

  function startSession() {
    if (!data) return;
    clearTimers();
    session.phase = "cue";
    show(els["pm-home"], false);
    show(els["pm-done"], false);
    show(els["pm-step"], true);
    renderStep();
  }
  function renderStep() {
    var q = current();
    if (!q) { finish(); return; }
    clearTimers();
    micActive = false;
    micMatched = false;
    session.phase = "cue";
    text(els["pm-counter"], (session.pos + 1) + " / " + session.queue.length + (q.review ? " · ôn lại" : ""));
    text(els["pm-cue"], q.item.h);
    text(els["pm-answer-text"], q.item.s);
    text(els["pm-mic-note"], "");
    if (els["pm-mic"]) els["pm-mic"].textContent = "🎤 Nói thử";
    show(els["pm-cue-wrap"], true);
    show(els["pm-silence"], false);
    show(els["pm-answer"], false);
    if (window.TTS && window.TTS.cancel) { try { window.TTS.cancel(); } catch (e) {} }
    speakThen(q.item.h, "vi", null, enterSilence, 2400);
  }
  function enterSilence() {
    if (!session || !isActive()) return;
    session.phase = "silence";
    show(els["pm-silence"], true);
    if (els["pm-reveal"]) els["pm-reveal"].disabled = true;
    var left = Math.ceil(SILENCE_MS / 1000);
    text(els["pm-count"], left);
    var tick = setInterval(function () {
      left--;
      if (left > 0) text(els["pm-count"], left);
    }, 1000);
    timers.push(tick);
    later(function () {
      try { clearInterval(tick); } catch (e) {}
      if (els["pm-reveal"]) els["pm-reveal"].disabled = false;
    }, EARLY_REVEAL_MS);
    later(function () {
      try { clearInterval(tick); } catch (e) {}
      if (session && session.phase === "silence") reveal();
    }, SILENCE_MS);
  }
  function reveal() {
    if (!session || session.phase !== "silence") return;
    clearTimers();
    if (window.MicAsr && window.MicAsr.stop && micActive) {
      try { window.MicAsr.stop(); } catch (e) {}
      micActive = false;
    }
    session.phase = "answer";
    show(els["pm-silence"], false);
    show(els["pm-answer"], true);
    var q = current();
    if (!q) return;
    speak(q.item.s, "en", null);
    if (micMatched) toast("🎤 Nghe đúng — bạn nói ổn!");
  }
  function grade(ok) {
    if (!session || session.phase !== "answer") return;
    var q = current();
    if (!q) return;
    var id = q.item.id;
    session.results[id] = !!ok;
    var prev = progress.items[id];
    // simple, evidence-based gaps: 1 day -> 3 days -> 7 days (no 11-step formula)
    var interval = ok
      ? (prev && prev.interval ? Math.min(7, prev.interval === 1 ? 3 : prev.interval * 2) : 1)
      : 1;
    progress.items[id] = {
      correct: !!ok,
      interval: interval,
      due: isoAfter(interval),
      last: todayISO()
    };
    writeProgress();
    session.pos++;
    if (session.pos >= session.queue.length) finish();
    else renderStep();
  }
  function finish() {
    clearTimers();
    session.phase = "done";
    show(els["pm-step"], false);
    show(els["pm-done"], true);
    var correct = 0, total = 0;
    for (var i = 0; i < session.lessonIds.length; i++) {
      var id = session.lessonIds[i];
      if (Object.prototype.hasOwnProperty.call(session.results, id)) {
        total++;
        if (session.results[id]) correct++;
      }
    }
    var acc = total ? correct / total : 0;
    var passed = acc >= PASS_RATE;
    progress.lessons[session.lessonIndex] = { acc: acc, at: todayISO() };
    if (passed) progress.unlocked = Math.max(progress.unlocked, session.lessonIndex + 1);
    writeProgress();
    text(els["pm-score-num"], Math.round(acc * 100));
    text(els["pm-done-title"], passed ? "Nói tốt rồi!" : "Ôn thêm một vòng nữa");
    text(els["pm-done-sub"], "Đúng " + correct + "/" + total + " câu. "
      + (passed ? "Đã mở bài tiếp theo." : "Đúng 80% mới sang bài mới. Ôn lại nhé."));
    if (els["pm-next"]) els["pm-next"].textContent = passed ? "Bài tiếp theo →" : "Ôn bài này →";
    if (els["pm-next"]) els["pm-next"].onclick = passed ? function () {
      buildSession(null); renderHome(); startSession();
    } : function () {
      buildSession(session.lessonIndex); startSession();
    };
  }

  // ------------------------------------------------------------------- mic
  function micCompare(transcript) {
    var q = current();
    if (!q) return;
    var want = normalize(q.item.s).split(" ").filter(Boolean);
    var got = normalize(transcript).split(" ").filter(Boolean);
    if (!want.length || !got.length) return;
    var hit = 0;
    for (var i = 0; i < got.length; i++) {
      if (want.indexOf(got[i]) !== -1) hit++;
    }
    var score = hit / Math.max(want.length, got.length);
    micMatched = score >= 0.7;
    text(els["pm-mic-note"], micMatched
      ? "✅ Nghe khớp câu. Bấm “Nói được” nhé."
      : "Nghe được: “" + transcript + "”. Tự đánh giá sau khi xem đáp án.");
  }
  function toggleMic() {
    if (!window.MicAsr || !window.MicAsr.supported) {
      text(els["pm-mic-note"], "Máy không hỗ trợ mic. Tự nói rồi bấm “Xem đáp án”.");
      return;
    }
    if (micActive) {
      if (window.MicAsr.stop) window.MicAsr.stop();
      micActive = false;
      if (els["pm-mic"]) els["pm-mic"].textContent = "🎤 Nói thử";
      return;
    }
    var input = els["pm-mic-input"] || D.createElement("input");
    micActive = true;
    if (els["pm-mic"]) els["pm-mic"].textContent = "⏹ Dừng ghi âm";
    text(els["pm-mic-note"], "Đang nghe… nói câu tiếng Anh ngay.");
    try {
      window.MicAsr.start(input, "en", function (ev) {
        if (!ev) return;
        if (ev.final) micCompare(String(ev.final));
        if (ev.done) {
          micActive = false;
          if (els["pm-mic"]) els["pm-mic"].textContent = "🎤 Nói thử";
        }
        if (ev.error && !ev.done) {
          micActive = false;
          text(els["pm-mic-note"], "Mic: " + (ev.error || "không rõ lỗi"));
        }
      });
    } catch (e) {
      micActive = false;
      text(els["pm-mic-note"], "Không mở được mic — tự nói nhé.");
    }
  }

  // ------------------------------------------------------------------ wire
  function wire() {
    function click(id, fn) {
      var el = $(id);
      if (el && el.addEventListener) el.addEventListener("click", fn);
    }
    click("pm-sound", function () {
      var muted = !soundEnabled();
      try { window.localStorage.setItem("dict_pimsleur_muted", muted ? "1" : "0"); } catch (e) {}
      syncSound();
    });
    click("pm-legacy", function () { setActive(false, true); });
    click("pm-safety-ok", function () {
      progress.safetySeen = true;
      writeProgress();
      show(els["pm-safety"], false);
    });
    click("pm-start", startSession);
    click("pm-quit", function () { clearTimers(); renderHome(); });
    click("pm-cue-play", function () {
      var q = current();
      if (q) speak(q.item.h, "vi", null);
    });
    click("pm-mic", toggleMic);
    click("pm-reveal", reveal);
    click("pm-slow", function () {
      var q = current();
      if (q) speak(q.item.s, "en", 0.75);
    });
    click("pm-right", function () { grade(true); });
    click("pm-wrong", function () { grade(false); });
    click("pm-again", function () { buildSession(session.lessonIndex); startSession(); });
    click("pm-home-btn", renderHome);

    // Android back: quit the current step; 2 presses to leave the app.
    if (D.addEventListener) {
      D.addEventListener("backbutton", function (e) {
        if (!isActive()) return;
        if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
        if (e && e.preventDefault) e.preventDefault();
        clearTimers();
        if (session && session.phase !== "home" && session.phase !== "done") {
          renderHome();
          return;
        }
        var now = Date.now();
        if (now - lastBack < 2500) {
          var cap = window.CapBridge && window.CapBridge.getApp ? window.CapBridge.getApp() : null;
          if (cap && cap.exitApp) cap.exitApp();
        } else {
          lastBack = now;
          toast("Nhấn lần nữa để thoát.");
        }
      }, true);
    }
  }

  // ------------------------------------------------------------------ boot
  function boot() {
    show(els["pm-loading"], true);
    show(els["pm-error"], false);
    show(els["pm-home"], false);
    return loadData().then(function () {
      return readProgress();
    }).then(function (p) {
      progress = p;
      syncSound();
      if (!progress.safetySeen) show(els["pm-safety"], true);
      renderHome();
    }).catch(function (err) {
      show(els["pm-loading"], false);
      show(els["pm-error"], true);
      text(els["pm-error"], "Không tải được kho câu: " + (err && err.message ? err.message : err));
    });
  }

  cacheEls();
  if (!els["pimsleur-screen"]) return; // legacy harness / old HTML: no-op
  var saved = null;
  try { saved = window.localStorage.getItem(MODE_KEY); } catch (e) {}
  setActive(saved !== "0", false);
  wire();
  if (isActive()) boot();
  window.Pimsleur = {
    active: isActive,
    setActive: setActive,
    boot: boot,
    progress: function () { return progress; },
    session: function () { return session; }
  };
})();
