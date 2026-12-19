/* dict-learn — Pimsleur-first learning app.
 *
 * One screen, one item, one loop. Each item has two stages:
 *   1. WORD: cue (base) -> SILENCE -> target word -> slow + slower shadow repeats
 *   2. SENTENCE: cue -> SILENCE -> target sentence -> slow + slower -> self-grade
 *
 * Design notes:
 *  - Active recall, not recognition: the answer is never visible during the
 *    pause, and the learner must produce it before seeing it.
 *  - Content comes from the aligned bilingual examples already bundled
 *    (lang/vi.json + lang/en.json); drills.json is only a fallback.
 *  - Progression follows the 80% rule on the day's 12 x n new items (n from
 *    settings); missed items are recycled on a simple 1 / 3 / 7-day gap.
 *  - Passive listening reuses the same deck (native background audio on
 *    Android via TTS.audio, sequential TTS on the web).
 */
(function () {
  "use strict";
  if (typeof window === "undefined") return;
  var D = window.document;
  if (!D || !D.getElementById) return;

  var SILENCE_MS = 4000;      // video: 3-5 seconds of enforced retrieval
  var WORD_SILENCE_MS = 3000; // words are shorter: a 3s pause is enough
  var EARLY_REVEAL_MS = 2000; // accessibility: never block longer than this
  var LESSON_SIZE = 12;       // video: 10-15 useful items per day
  var PASS_RATE = 0.8;        // video: move on only at ~80% correct
  var REVIEW_CAP = 6;        // old items mixed into a new lesson
  function baseLang() {
    var v = prefGet("dict_pimsleur_base", "vi");
    return /^[a-z]{2,3}$/.test(v) ? v : "vi";
  }
  function targetLang() {
    var v = prefGet("dict_pimsleur_target", "en");
    return /^[a-z]{2,3}$/.test(v) ? v : "en";
  }
  // A sitting is n consecutive lessons of 12 items (1 = the normal 12).
  function batchSize() {
    var v = parseInt(prefGet("dict_pimsleur_batch", "1"), 10);
    return isFinite(v) && v >= 1 ? Math.min(10, v) : 1;
  }
  function dailyTarget() { return LESSON_SIZE * batchSize(); }
  // Progress is per language pair; the old "…_vi_en" key still matches.
  function storeKey() { return "dict_pimsleur_v1_" + baseLang() + "_" + targetLang(); }

  // Each word gets a stable accent from the target language's world voices.
  // Hashing the item id keeps a word's voice the same across replays, lessons
  // and listening, while different words spread across accents naturally.
  var VOICE_VARIANTS = {
    en: ["en-US", "en-GB", "en-AU", "en-IN", "en-CA", "en-NZ", "en-ZA", "en-IE", "en-SG"],
    es: ["es-ES", "es-MX", "es-AR", "es-CO", "es-CL", "es-US"],
    fr: ["fr-FR", "fr-CA", "fr-BE", "fr-CH"],
    de: ["de-DE", "de-AT", "de-CH"],
    pt: ["pt-BR", "pt-PT", "pt-AO"],
    it: ["it-IT", "it-CH"],
    ar: ["ar-SA", "ar-EG", "ar-AE", "ar-MA"],
    ru: ["ru-RU"], ja: ["ja-JP"], ko: ["ko-KR"],
    zh: ["zh-CN", "zh-TW"], hi: ["hi-IN"], vi: ["vi-VN"]
  };
  // The reading sequence: an ordered list of reads, each either the learned
  // word (target) or its meaning (base), at a speed factor. Presets are just
  // named sequences; the editor is the same list.
  var MAX_SEQ = 8;
  var SEQ_PRESETS = [
    { key: "default", label: "Nhắc 3 lần", steps: [
      { side: "target", speed: 1 }, { side: "target", speed: 0.75 },
      { side: "target", speed: 0.55 }, { side: "base", speed: 1 }] },
    { key: "pimsleur", label: "Pimsleur", steps: [
      { side: "base", speed: 1 }, { side: "target", speed: 1 }] },
    { key: "understand", label: "Hiểu", steps: [
      { side: "target", speed: 1 }, { side: "target", speed: 0.75 },
      { side: "base", speed: 1 }, { side: "target", speed: 1 }] },
    { key: "memorize", label: "Ghi nhớ", steps: [
      { side: "target", speed: 1 }, { side: "target", speed: 0.75 },
      { side: "target", speed: 1 }, { side: "base", speed: 1 },
      { side: "target", speed: 1 }, { side: "target", speed: 0.75 }] },
    { key: "fast", label: "Nghe nhanh", steps: [
      { side: "target", speed: 1.1 }, { side: "target", speed: 1 },
      { side: "base", speed: 1.1 }, { side: "target", speed: 1.1 }] },
    { key: "contrast", label: "Đối chiếu A ↔ B", steps: [
      { side: "target", speed: 1 }, { side: "base", speed: 1 },
      { side: "target", speed: 1 }, { side: "base", speed: 1 }] }
  ];
  function voiceLang(item, lang) {
    var list = VOICE_VARIANTS[lang] || [];
    if (list.length < 2) return lang;
    var h = 0, key = String((item && item.id) || "") + "|" + lang;
    for (var i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    return list[Math.abs(h) % list.length];
  }
  // The canonical voice for a language: the variant the learner picked in
  // Settings, or the first world variant. The answer chain starts and ends
  // with it, so the learner's last impression is the standard pronunciation;
  // only the middle shadow reads use a variant.
  function standardVoiceLang(lang) {
    var list = VOICE_VARIANTS[lang] || [];
    if (!list.length) return lang;
    var saved = prefGet("dict_pimsleur_voice_" + lang, "");
    return list.indexOf(saved) >= 0 ? saved : list[0];
  }
  // Human names for the configured pair, used by the settings labels.
  function langName(code) {
    try {
      if (typeof Intl !== "undefined" && Intl.DisplayNames) {
        var n = new Intl.DisplayNames(["vi"], { type: "language" }).of(code);
        if (n) return n;
      }
    } catch (e) {}
    if (data && data.langs) {
      for (var i = 0; i < data.langs.length; i++) {
        if (data.langs[i] && data.langs[i].code === code) return data.langs[i].native;
      }
    }
    return String(code || "").toUpperCase();
  }
  function regionName(code) {
    var region = String(code || "").split("-")[1] || "";
    if (!region) return "";
    try {
      if (typeof Intl !== "undefined" && Intl.DisplayNames) {
        return new Intl.DisplayNames(["vi"], { type: "region" }).of(region) || region;
      }
    } catch (e) {}
    return region;
  }
  function voiceLabel(lang, code) {
    var name = langName(lang), region = regionName(code);
    return region ? name + " · " + region : name;
  }

  var $ = function (id) { return D.getElementById(id) || null; };
  var els = {};
  var data = null;            // { concepts: [], pool: [] }
  var progress = null;
  var session = null;         // { lessonIndex, queue, pos, lessonIds, results, phase }
  var timers = [];
  // Monotonic token for the learning flow. Every async continuation captures
  // it and becomes a no-op once the screen/item/stage has moved on, so a late
  // TTS or mic callback can never act on a different item than the one shown.
  var flowToken = 0;
  function bumpFlow() { flowToken++; return flowToken; }

  // Explicit state machine for one lesson item: cue -> silence -> answer,
  // then back to cue for the next stage/item (or done at the end). Illegal
  // transitions are rejected, so a late callback can never move the flow
  // backwards or jump straight to the answer.
  var PHASE = { HOME: "home", CUE: "cue", SILENCE: "silence", ANSWER: "answer", DONE: "done" };
  var FLOW = {
    home:    { home: 1, cue: 1 },
    cue:     { cue: 1, silence: 1, home: 1, done: 1 },
    silence: { answer: 1, cue: 1, home: 1, done: 1 },
    answer:  { cue: 1, home: 1, done: 1 },
    done:    { done: 1, cue: 1, home: 1 }
  };
  function canGo(from, to) { return !!(FLOW[from] && FLOW[from][to]); }
  function setPhase(to) {
    var from = session && session.phase ? session.phase : PHASE.HOME;
    if (!canGo(from, to)) return false;
    if (session) session.phase = to;
    return true;
  }
  var micActive = false;
  var micToken = 0;
  var micMatched = false;
  var lastBack = 0;
  var toastTimer = null;
  // One object owns listening's mutable sync state: playback state, current
  // track index, the token that invalidates pending async chains, whether the
  // native queue owns playback, speed and the sleep deadline. Every write goes
  // through the helpers below, so the fields can never drift apart.
  var listening = {
    state: "idle", index: 0, token: 0, nativeStarted: false, speed: 1, sleepAt: 0,
    list: null, blockStart: 0
  };
  var LISTEN_FLOW = {
    idle:    { playing: 1 },
    playing: { paused: 1, idle: 1 },
    paused:  { playing: 1, idle: 1 }
  };
  function listenCanGo(from, to) { return !!(LISTEN_FLOW[from] && LISTEN_FLOW[from][to]); }
  function isListenPlaying() { return listening.state === "playing"; }
  function setListenState(to) {
    if (!listenCanGo(listening.state, to)) return false;
    listening.state = to;
    return true;
  }
  function listenStep() { return ++listening.token; }
  function listenIsCurrent(token) { return token === listening.token; }
  function listenSetIndex(i, total) {
    var n = total > 0 ? ((i % total) + total) % total : 0;
    if (n === listening.index) return false;
    listening.index = n;
    listening.token++; // a track change invalidates the old chain
    return true;
  }
  function listenNative(on) {
    if (!!on === listening.nativeStarted) return;
    listening.nativeStarted = !!on;
    listening.token++;
  }
  function listenReset() {
    listening.index = 0;
    listening.sleepAt = 0;
    listening.nativeStarted = false;
    listening.list = null;
    listening.blockStart = session ? session.lessonIndex : 0;
    listening.token++;
  }

  function pad(n) { return String(n).padStart(2, "0"); }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function isoOf(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function isoAfter(days) {
    var d = new Date();
    d.setDate(d.getDate() + days);
    return isoOf(d);
  }
  function prefGet(key, dflt) {
    try { var v = window.localStorage.getItem(key); return v == null ? dflt : v; } catch (e) { return dflt; }
  }
  function prefSet(key, v) {
    try { window.localStorage.setItem(key, String(v)); } catch (e) {}
  }
  function practiceSpeed() {
    var v = parseFloat(prefGet("dict_pimsleur_speed", "1"));
    return isFinite(v) && v > 0 ? v : 1;
  }
  function micEnabled() { return prefGet("dict_pimsleur_mic", "1") !== "0"; }
  // Reading cadence: how many times the answer (secondary) and the meaning
  // (primary) are read in the answer block, and in which order. Values are
  // clamped, so a bad stored pref can never break the loop.
  function secondaryReads() {
    var v = parseInt(prefGet("dict_pimsleur_reads_secondary", "3"), 10);
    return isFinite(v) ? Math.max(1, Math.min(5, v)) : 3;
  }
  function primaryReads() {
    var v = parseInt(prefGet("dict_pimsleur_reads_primary", "1"), 10);
    return isFinite(v) ? Math.max(0, Math.min(2, v)) : 1;
  }
  function readOrder() {
    return prefGet("dict_pimsleur_read_order", "secondary_first") === "primary_first"
      ? "primary_first" : "secondary_first";
  }
  // Speed factors for n secondary reads: first normal, middle slow, last
  // slower (two reads stay gentle: normal then slow).
  function readSpeeds(n) {
    var out = [];
    for (var i = 0; i < n; i++) {
      if (i === 0) out.push(1);
      else if (i === n - 1) out.push(n === 2 ? 0.75 : 0.55);
      else out.push(0.75);
    }
    return out;
  }
  // The answer block of one item, shared by playback and the settings preview:
  // the target group and the meaning group in the configured order. Each
  // secondary read carries its speed factor and which voice to use.
  function clampFactor(v) {
    v = parseFloat(v);
    if (!isFinite(v)) return 1;
    return Math.max(0.5, Math.min(1.5, v));
  }
  function readGap() {
    var v = parseInt(prefGet("dict_pimsleur_gap_read", "800"), 10);
    return isFinite(v) ? Math.max(0, Math.min(3000, v)) : 800;
  }
  function itemGap() {
    var v = parseInt(prefGet("dict_pimsleur_gap_item", "1400"), 10);
    return isFinite(v) ? Math.max(0, Math.min(5000, v)) : 1400;
  }
  // A sequence saved before sequences existed: carry the old counts/order over
  // so an update never loses the learner's setting.
  function legacySequence() {
    var plan = [];
    var factors = readSpeeds(secondaryReads());
    for (var i = 0; i < factors.length; i++) plan.push({ side: "target", speed: factors[i] });
    var pri = [];
    for (var k = 0; k < primaryReads(); k++) pri.push({ side: "base", speed: 1 });
    return readOrder() === "primary_first" ? pri.concat(plan) : plan.concat(pri);
  }
  function storedSequence() {
    var raw = prefGet("dict_pimsleur_seq", "");
    if (!raw) return null;
    try {
      var arr = JSON.parse(raw);
      if (!arr || !arr.length) return null;
      var out = [];
      for (var i = 0; i < arr.length && i < MAX_SEQ; i++) {
        var s = arr[i];
        if (!s || (s.side !== "target" && s.side !== "base")) continue;
        out.push({ side: s.side, speed: clampFactor(s.speed) });
      }
      return out.length ? out : null;
    } catch (e) { return null; }
  }
  function hasTarget(seq) {
    for (var i = 0; i < seq.length; i++) if (seq[i].side === "target") return true;
    return false;
  }
  // One reading model for study, listening and the native queue. A saved
  // sequence wins; otherwise the pre-sequence settings are carried over.
  // A base-only sequence is allowed on purpose ("chỉ nghe nghĩa"); the
  // example pair is skipped then, because the example is target-language
  // practice, not another meaning to repeat.
  function readingSequence() {
    var seq = storedSequence() || legacySequence();
    return seq.slice(0, MAX_SEQ);
  }
  function saveSequence(seq) {
    prefSet("dict_pimsleur_seq", JSON.stringify(seq.slice(0, MAX_SEQ)));
  }
  function sameSeq(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i].side !== b[i].side || Math.abs(a[i].speed - b[i].speed) > 1e-9) return false;
    }
    return true;
  }
  function presetKey(seq) {
    for (var i = 0; i < SEQ_PRESETS.length; i++) {
      if (sameSeq(seq, SEQ_PRESETS[i].steps)) return SEQ_PRESETS[i].key;
    }
    return "";
  }
  // The same sequence in the queue's compact form: steps;readGap;itemGap.
  function readingPlanString() {
    var seq = readingSequence();
    var parts = seq.map(function (s) { return (s.side === "target" ? "T" : "B") + ":" + s.speed; });
    return parts.join(",") + ";" + readGap() + ";" + itemGap();
  }
  // Annotate the sequence with the voice rule: among the target reads the
  // first and last use the canonical voice, the middle ones the world accent.
  function seqWithVoices(seq) {
    var targets = 0, i;
    for (i = 0; i < seq.length; i++) if (seq[i].side === "target") targets++;
    var seen = 0;
    return seq.map(function (s) {
      if (s.side !== "target") return { side: "base", speed: s.speed, voice: "standard" };
      var idx = seen++;
      return { side: "target", speed: s.speed, voice: (idx === 0 || idx === targets - 1) ? "standard" : "variant" };
    });
  }
  // The queue's order names: base_first reads the meaning first, target_first
  // the learned word first. One setting, the same meaning on both platforms.
  function nativeOrder() {
    return readOrder() === "primary_first" ? "base_first" : "target_first";
  }
  function langNative(code) {
    var name = code;
    var list = (data && data.langs) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].code === code) { name = list[i].native || code; break; }
    }
    return name;
  }
  function applyTheme(t) {
    if (!D.documentElement) return;
    if (t === "light" || t === "dark") {
      if (D.documentElement.setAttribute) D.documentElement.setAttribute("data-theme", t);
    } else if (D.documentElement.removeAttribute) {
      D.documentElement.removeAttribute("data-theme");
    }
  }
  function dailyStats() {
    var today = todayISO(), done = 0, days = {};
    Object.keys(progress.items || {}).forEach(function (id) {
      var rec = progress.items[id];
      if (!rec || !rec.last) return;
      var day = String(rec.last).slice(0, 10);
      days[day] = 1;
      if (day === today) done++;
    });
    var streak = 0, d = new Date();
    if (!days[today]) d.setDate(d.getDate() - 1); // streak survives until today is done
    while (days[isoOf(d)]) { streak++; d.setDate(d.getDate() - 1); }
    return { done: done, streak: streak };
  }
  // Overall progress over the whole dictionary, independent of today's
  // sitting: which lesson block the learner is on and how many items have
  // an SRS record at all ("thuộc").
  function poolTotal() { return data && data.pool ? data.pool.length : 0; }
  function totalLessons() { return Math.max(1, Math.ceil(poolTotal() / LESSON_SIZE)); }
  function learnedCount() {
    var n = 0;
    Object.keys(progress.items || {}).forEach(function (id) {
      if (data && data.byId && data.byId[id]) n++;
    });
    return n;
  }
  // Vietnamese thousands separator for the big overall numbers (12000 -> 12.000).
  function groupNum(n) {
    return String(Math.max(0, Math.floor(n || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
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
  // Swap an icon button's SVG symbol (and mirror it in dataset for tests).
  function setIcon(el, name) {
    if (!el) return;
    if (el.dataset) el.dataset.icon = name;
    var use = el.querySelector ? el.querySelector("use") : null;
    if (use) use.setAttribute("href", "#i-" + name);
  }
  function width(el, pct) { if (el) el.style.width = Math.max(0, Math.min(100, pct)) + "%"; }
  // Long sentences get a smaller type size so they stay inside the reserved
  // layout area instead of resizing the card.
  function fitText(el, str) {
    if (!el) return;
    text(el, str);
    if (!el.classList) return;
    el.classList.toggle("is-long", str.length > 80);
    el.classList.toggle("is-xlong", str.length > 120);
  }

  function cacheEls() {
    var ids = ["pimsleur-screen", "pm-safety", "pm-safety-ok", "pm-sound",
      "pm-loading", "pm-error", "pm-retry", "pm-home", "pm-kicker", "pm-title", "pm-home-sub",
      "pm-progress-wrap", "pm-progress-bar", "pm-ring-fg", "pm-overall-text", "pm-today", "pm-streak", "pm-start", "pm-listen",
      "pm-known",
      "pm-settings", "pm-settings-open", "pm-settings-close", "pm-base", "pm-target",
      "pm-speed", "pm-batch", "pm-theme", "pm-mic-toggle", "pm-reset",
      "pm-advanced", "pm-advanced-toggle",
      "pm-voice-row", "pm-voice", "pm-voice-note", "pm-voice-sys",
      "pm-preset-default", "pm-preset-pimsleur", "pm-preset-understand", "pm-preset-memorize", "pm-preset-fast", "pm-preset-contrast",
      "pm-gap-read", "pm-gap-item", "pm-seq-add", "pm-preview-live", "pm-preview-play", "pm-read-defaults",
      "pm-step", "pm-counter", "pm-quit", "pm-cue-wrap", "pm-cue", "pm-hint",
      "pm-silence", "pm-count", "pm-mic", "pm-mic-label",
      "pm-mic-note", "pm-mic-input", "pm-reveal", "pm-answer", "pm-answer-text",
      "pm-continue", "pm-grade", "pm-grade-q", "pm-right", "pm-hard", "pm-wrong", "pm-skip",
      "pm-done", "pm-done-title", "pm-done-sub",
      "pm-score-num", "pm-next", "pm-again", "pm-home-btn",
      "pm-listen-screen", "pm-listen-counter", "pm-listen-close", "pm-listen-block-label",
      "pm-listen-word", "pm-listen-meaning", "pm-listen-prev", "pm-listen-toggle",
      "pm-listen-block-prev", "pm-listen-block-next",
      "pm-listen-next", "pm-listen-speed", "pm-listen-sleep",
      "pm-listen-ex-target", "pm-listen-ex-base", "pm-toast"];
    // The sequence editor has MAX_SEQ identical rows; keep their ids in one
    // place so the markup, the cache and the tests cannot drift.
    for (var s = 0; s < MAX_SEQ; s++) {
      ids.push("pm-seq-" + s, "pm-seq-" + s + "-lang", "pm-seq-" + s + "-speed",
        "pm-seq-" + s + "-left", "pm-seq-" + s + "-right", "pm-seq-" + s + "-del");
    }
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
    if (raw.resume && typeof raw.resume === "object") p.resume = raw.resume;
    return p;
  }
  function readProgress() {
    if (window.SrsStore && window.SrsStore.get) {
      return window.SrsStore.get(storeKey()).then(normalizeProgress, function () {
        return readProgressLocal();
      });
    }
    return Promise.resolve(readProgressLocal());
  }
  function readProgressLocal() {
    try {
      return normalizeProgress(JSON.parse(window.localStorage.getItem(storeKey()) || "null"));
    } catch (e) { return blankProgress(); }
  }
  function writeProgress() {
    if (window.SrsStore && window.SrsStore.set) {
      return window.SrsStore.set(storeKey(), progress).catch(function () { writeProgressLocal(); });
    }
    return Promise.resolve(writeProgressLocal());
  }
  function writeProgressLocal() {
    try { window.localStorage.setItem(storeKey(), JSON.stringify(progress)); } catch (e) {}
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
    // Only the aligned bilingual data: drills.json is 22 MB and was fetched +
    // parsed on every boot just for a fallback that the aligned examples make
    // unnecessary (every concept has a vi/en example).
    var tl = targetLang();
    return Promise.all([
      fetchJSON(base + "concepts.json"),
      fetchJSON(base + "langs.json"),
      fetchJSON(base + "lang/" + baseLang() + ".json"),
      fetchJSON(base + "lang/" + tl + ".json")
    ]).then(function (parts) {
      var concepts = parts[0] || [];
      var langs = parts[1] || [];
      var base = parts[2] || { e: {} };
      var learn = parts[3] || { e: {} };
      var pool = [];
      for (var rank = 0; rank < concepts.length; rank++) {
        var id = concepts[rank];
        var cue = String((base.e && base.e[id]) || "").trim();
        var answer = String((learn.e && learn.e[id]) || "").trim();
        if (!cue || !answer) continue;
        pool.push({
          id: id, s: answer, h: cue,
          wv: String((base.w && base.w[id]) || "").trim(),
          we: String((learn.w && learn.w[id]) || "").trim(),
          rank: rank, level: levelOf(rank)
        });
      }
      if (!pool.length) throw new Error("Ngôn ngữ này chưa có đủ dữ liệu song ngữ");
      var byId = {};
      for (var k = 0; k < pool.length; k++) byId[pool[k].id] = pool[k];
      data = { concepts: concepts, pool: pool, byId: byId, langs: langs };
    });
  }

  // --------------------------------------------------------------- session
  function maxLessonIndex() {
    return Math.max(0, Math.ceil(data.pool.length / LESSON_SIZE) - 1);
  }
  function maxLessonStart() {
    return Math.max(0, Math.ceil(data.pool.length / LESSON_SIZE) - batchSize());
  }
  function lessonItems(index, count) {
    var need = LESSON_SIZE * (count || 1);
    var start = index * LESSON_SIZE;
    var out = data.pool.slice(start, start + need);
    if (out.length < need) {
      for (var i = 0; out.length < need && i < data.pool.length; i++) out.push(data.pool[i]);
    }
    return out;
  }
  function buildSession(forceIndex) {
    var today = todayISO();
    var lessonIndex = forceIndex == null ? progress.unlocked : forceIndex;
    // Never slice past the pool: the old wrap-around silently replayed lesson 1.
    var maxStart = maxLessonStart();
    if (lessonIndex > maxStart) lessonIndex = maxStart;
    if (lessonIndex < 0) lessonIndex = 0;
    var count = batchSize();
    var fresh = lessonItems(lessonIndex, count);
    var freshIds = {};
    for (var i = 0; i < fresh.length; i++) freshIds[fresh[i].id] = 1;
    var review = [];
    Object.keys(progress.items || {}).forEach(function (id) {
      var rec = progress.items[id];
      if (!rec || !rec.due || rec.due > today || freshIds[id]) return;
      var found = data.byId[id];
      if (found) review.push(found);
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
      lessonCount: count,
      queue: queue,
      pos: 0,
      stage: 0, // 0 = word, 1 = sentence
      lessonIds: fresh.map(function (x) { return x.id; }),
      results: {},
      phase: "home"
    };
    return session;
  }
  function current() {
    return session && session.queue && session.queue[session.pos] ? session.queue[session.pos] : null;
  }
  function hasWordStage(q) {
    return !!(q && q.item && q.item.wv && q.item.we);
  }
  function stageCue(q) {
    return session.stage === 0 ? q.item.wv : q.item.h;
  }
  function stageAnswer(q) {
    return session.stage === 0 ? q.item.we : q.item.s;
  }
  // Longer sentences need more retrieval time (3s floor, 7s ceiling).
  function silenceFor(q) {
    if (!q) return SILENCE_MS;
    if (session.stage === 0) return WORD_SILENCE_MS;
    var words = String(q.item.s || "").split(/\s+/).filter(Boolean).length;
    return Math.min(7000, Math.max(SILENCE_MS, 2500 + words * 350));
  }

  // ------------------------------------------------------------------- TTS
  function soundEnabled() {
    try { return window.localStorage.getItem("dict_pimsleur_muted") !== "1"; } catch (e) { return true; }
  }
  function syncSound() {
    if (!els["pm-sound"]) return;
    var on = soundEnabled();
    setIcon(els["pm-sound"], on ? "sound" : "muted");
    if (els["pm-sound"].setAttribute) els["pm-sound"].setAttribute("aria-label", on ? "Tắt âm thanh" : "Bật âm thanh");
  }
  function speak(text, lang, speed) {
    if (!soundEnabled() || !window.TTS || !window.TTS.speak) return Promise.resolve(false);
    var opts = speed ? { speed: speed } : undefined;
    return window.TTS.speak(text, lang, opts).then(function (r) { return !!(r && r.ok); },
      function () { return false; });
  }
  function speakThen(text, lang, speed, fn, fallbackMs) {
    var fired = false, my = flowToken;
    function go() {
      if (fired || my !== flowToken) return;
      fired = true;
      fn();
    }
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
    return true;
  }
  // Single-mode app: there is no legacy UI to switch to.
  function setActive() {
    if (D.body) D.body.classList.add("pimsleur-mode");
  }

  function renderHome() {
    clearTimers();
    bumpFlow();
    if (session) setPhase(PHASE.HOME);
    show(els["pm-loading"], false);
    show(els["pm-error"], false);
    show(els["pm-step"], false);
    show(els["pm-done"], false);
    show(els["pm-listen-screen"], false);
    show(els["pm-settings"], false);
    show(els["pm-home"], true);
    if (!data) return;
    var n = buildSession(null);
    var level = n.queue.length ? n.queue[0].item.level : "A1";
    var stats = dailyStats();
    var span = n.lessonIndex + 1 + (n.lessonCount > 1 ? "–" + (n.lessonIndex + n.lessonCount) : "");
    var minutes = Math.max(1, Math.round(dailyTarget() * 2 / 3));
    text(els["pm-kicker"], "BÀI " + span + " · " + level);
    text(els["pm-title"], "Bài học hôm nay");
    text(els["pm-home-sub"], dailyTarget() + " mục · khoảng " + minutes + " phút");
    text(els["pm-today"], "Hôm nay " + Math.min(dailyTarget(), stats.done) + "/" + dailyTarget());
    // Overall ring: learned items over the whole pool (dashoffset 0 = full).
    var ring = els["pm-ring-fg"], overall = learnedCount(), pool = poolTotal();
    if (ring && ring.setAttribute) {
      var CIRC = 100.53; // 2 * pi * r, r = 16
      ring.setAttribute("stroke-dashoffset", String(Math.round((1 - (pool ? overall / pool : 0)) * CIRC * 100) / 100));
    }
    text(els["pm-overall-text"], "Đã thuộc " + groupNum(overall) + "/" + groupNum(pool)
      + " từ · Bài " + groupNum(n.lessonIndex + 1) + "/" + groupNum(totalLessons()));
    text(els["pm-streak"], "Chuỗi " + stats.streak + " ngày");
    width(els["pm-progress-bar"], Math.min(100, Math.round(stats.done / dailyTarget() * 100)));
    var resume = progress.resume && progress.resume.lessonIndex === n.lessonIndex ? progress.resume : null;
    if (els["pm-start"]) els["pm-start"].textContent = resume
      ? "Học tiếp (mục " + Math.min(resume.pos + 1, resume.queue.length) + "/" + resume.queue.length + ")"
      : "Bắt đầu học";
    if (els["pm-known"]) {
      els["pm-known"].textContent = "Đã biết bài này? Bỏ qua bài";
      show(els["pm-known"], n.lessonIndex < maxLessonStart());
    }
  }

  function fillLangSelect(sel, value) {
    if (!sel || !data) return;
    var langs = data.langs || [];
    if (!sel.options || !sel.options.length) {
      if ("innerHTML" in sel) sel.innerHTML = "";
      for (var i = 0; i < langs.length; i++) {
        var l = langs[i];
        if (!l || !l.code) continue;
        var opt = D.createElement("option");
        opt.value = l.code;
        opt.textContent = l.native || l.code;
        sel.appendChild(opt);
      }
    }
    sel.value = value;
  }
  function fillVoiceSelect(sel, lang) {
    if (!sel) return;
    var list = VOICE_VARIANTS[lang] || [];
    if ("innerHTML" in sel) sel.innerHTML = "";
    for (var i = 0; i < list.length; i++) {
      var opt = D.createElement("option");
      opt.value = list[i];
      opt.textContent = voiceLabel(lang, list[i]);
      sel.appendChild(opt);
    }
    sel.value = standardVoiceLang(lang);
  }
  // Which voices the device really has. null = cannot tell (native TTS owns it).
  function voiceAvailability(lang) {
    try {
      var cap = window.CapBridge && window.CapBridge.getApp ? window.CapBridge.getApp() : null;
      if (cap) return null;
      if (!window.speechSynthesis || !window.speechSynthesis.getVoices) return null;
      var vs = window.speechSynthesis.getVoices() || [];
      if (!vs.length) return null;
      var want = String(lang).toLowerCase().replace("_", "-");
      var base = want.slice(0, 2), exact = 0, any = 0;
      for (var i = 0; i < vs.length; i++) {
        var v = String(vs[i].lang || "").toLowerCase().replace("_", "-");
        if (v === want) exact++;
        if (v.indexOf(base) === 0) any++;
      }
      return { exact: exact > 0, any: any > 0 };
    } catch (e) { return null; }
  }
  function syncVoiceNote() {
    var lang = targetLang(), avail = voiceAvailability(standardVoiceLang(lang));
    var note = "", needSettings = true;
    if (avail) {
      if (avail.exact) needSettings = false;
      else if (avail.any) note = "Máy chưa có đúng giọng " + voiceLabel(lang, standardVoiceLang(lang)) + " — app dùng giọng gần nhất.";
      else note = "Máy chưa có giọng " + langName(lang) + ".";
    }
    text(els["pm-voice-note"], note);
    show(els["pm-voice-note"], !!note);
    show(els["pm-voice-sys"], needSettings);
  }
  function seqRow(i, part) { return "pm-seq-" + i + (part ? "-" + part : ""); }
  function canDeleteStep(seq, idx) {
    // Any step can go while more than one remains. A base-only sequence is
    // allowed; an empty one is not.
    return !!seq[idx] && seq.length > 1;
  }
  function syncPreview() {
    var seq = readingSequence();
    var t = String(targetLang()).toUpperCase(), b = String(baseLang()).toUpperCase();
    text(els["pm-preview-live"], "Bạn sẽ nghe: " + seq.map(function (s) {
      return s.side === "target" ? t : b;
    }).join(" → "));
  }
  function syncSeqEditor() {
    var seq = readingSequence(), key = presetKey(seq), i;
    for (var p = 0; p < SEQ_PRESETS.length; p++) {
      var btn = els["pm-preset-" + SEQ_PRESETS[p].key];
      if (!btn || !btn.classList) continue;
      var on = SEQ_PRESETS[p].key === key;
      btn.classList.toggle("is-on", on);
      if (btn.setAttribute) btn.setAttribute("aria-pressed", on ? "true" : "false");
    }
    for (i = 0; i < MAX_SEQ; i++) {
      var step = seq[i];
      show(els[seqRow(i)], !!step);
      if (!step) continue;
      var langBtn = els[seqRow(i, "lang")];
      text(langBtn, step.side === "target"
        ? String(targetLang()).toUpperCase() : String(baseLang()).toUpperCase());
      if (langBtn && langBtn.classList) langBtn.classList.toggle("is-base", step.side === "base");
      if (els[seqRow(i, "speed")]) els[seqRow(i, "speed")].value = String(step.speed);
      if (els[seqRow(i, "left")]) els[seqRow(i, "left")].disabled = i === 0;
      if (els[seqRow(i, "right")]) els[seqRow(i, "right")].disabled = i === seq.length - 1;
      if (els[seqRow(i, "del")]) els[seqRow(i, "del")].disabled = !canDeleteStep(seq, i);
    }
    if (els["pm-seq-add"]) els["pm-seq-add"].disabled = seq.length >= MAX_SEQ;
    if (els["pm-gap-read"]) els["pm-gap-read"].value = String(readGap());
    if (els["pm-gap-item"]) els["pm-gap-item"].value = String(itemGap());
    syncPreview();
  }
  function applySeq(seq) {
    saveSequence(seq);
    syncSeqEditor();
    pushListenConfig();
  }
  // One speed preference, two views (settings and listening).
  function syncSpeedViews() {
    var v = String(practiceSpeed());
    if (els["pm-speed"]) els["pm-speed"].value = v;
    if (els["pm-listen-speed"]) els["pm-listen-speed"].value = v;
  }
  function syncSettings() {
    fillLangSelect(els["pm-base"], baseLang());
    fillLangSelect(els["pm-target"], targetLang());
    syncSpeedViews();
    if (els["pm-theme"]) els["pm-theme"].value = prefGet("dict_pimsleur_theme", "auto");
    if (els["pm-mic-toggle"]) els["pm-mic-toggle"].checked = micEnabled();
    if (els["pm-batch"]) els["pm-batch"].value = String(batchSize());
    fillVoiceSelect(els["pm-voice"], targetLang());
    show(els["pm-voice-row"], (VOICE_VARIANTS[targetLang()] || []).length > 1);
    syncVoiceNote();
    syncSeqEditor();
  }
  var previewToken = 0;
  function stopPreview() { previewToken++; }
  // Speak the exact plan the learner will hear, with the current sample item.
  function playPreview() {
    if (!data) return;
    var item = session && session.queue && session.queue.length
      ? session.queue[0].item
      : (data.pool && data.pool.length ? data.pool[0] : null);
    if (!item) return;
    stopPreview();
    var token = previewToken;
    var word = item.we || item.s, meaning = item.wv || item.h;
    var std = standardVoiceLang(targetLang()), variant = voiceLang(item, targetLang());
    function previewSteps(targetText, primaryText) {
      return seqWithVoices(readingSequence()).map(function (st) {
        if (st.side === "base") {
          return primaryText ? { t: primaryText, l: baseLang(), sp: practiceSpeed() } : null;
        }
        return {
          t: targetText,
          l: st.voice === "standard" ? std : variant,
          sp: Math.max(0.5, practiceSpeed() * st.speed)
        };
      }).filter(Boolean);
    }
    var plan = previewSteps(word, meaning);
    if (hasTarget(readingSequence())) plan = plan.concat(previewSteps(item.s, item.h));
    (function run(i) {
      if (token !== previewToken || i >= plan.length) return;
      var st = plan[i];
      speak(st.t, st.l, st.sp).then(function () { later(function () { run(i + 1); }, 350); });
    })(0);
  }
  function resetReadDefaults() {
    saveSequence(SEQ_PRESETS[0].steps.map(function (s) { return { side: s.side, speed: s.speed }; }));
    prefSet("dict_pimsleur_reads_secondary", "3");
    prefSet("dict_pimsleur_reads_primary", "1");
    prefSet("dict_pimsleur_read_order", "secondary_first");
    prefSet("dict_pimsleur_gap_read", "800");
    prefSet("dict_pimsleur_gap_item", "1400");
    syncSeqEditor();
    pushListenConfig();
    toast("Đã về mặc định cách đọc.");
  }
  var settingsReturn = null;
  var settingsWasPlaying = false;
  // Settings is a modal: closed <-> open, never open twice.
  var settingsState = "closed";
  var SETTINGS_FLOW = { closed: { open: 1 }, open: { closed: 1 } };
  function settingsCanGo(from, to) { return !!(SETTINGS_FLOW[from] && SETTINGS_FLOW[from][to]); }
  function setSettingsState(to) {
    if (!settingsCanGo(settingsState, to)) return false;
    settingsState = to;
    return true;
  }
  function visible(el) { return !!el && !el.classList.contains("hidden"); }
  function setAdvanced(open) {
    show(els["pm-advanced"], open);
    if (els["pm-advanced-toggle"] && els["pm-advanced-toggle"].setAttribute) {
      els["pm-advanced-toggle"].setAttribute("aria-expanded", open ? "true" : "false");
    }
  }
  function openSettings() {
    if (!setSettingsState("open")) return; // already open
    var listenOpen = visible(els["pm-listen-screen"]);
    var stepOpen = visible(els["pm-step"]);
    var doneOpen = visible(els["pm-done"]);
    settingsReturn = listenOpen ? "listen" : stepOpen ? "step" : doneOpen ? "done" : "home";
    settingsWasPlaying = listenOpen && isListenPlaying();
    if (listenOpen) listenPause();
    clearTimers();
    bumpFlow();
    show(els["pm-home"], false);
    show(els["pm-step"], false);
    show(els["pm-done"], false);
    show(els["pm-listen-screen"], false);
    show(els["pm-settings"], true);
    setAdvanced(false); // advanced reading options start collapsed
    syncSettings();
  }
  function closeSettings() {
    if (!setSettingsState("closed")) return; // not open
    stopPreview();
    show(els["pm-settings"], false);
    var back = settingsReturn;
    var resumeAudio = settingsWasPlaying;
    settingsReturn = null;
    settingsWasPlaying = false;
    if (back === "listen") {
      show(els["pm-listen-screen"], true);
      renderListen();
      if (resumeAudio) listenPlay();
    } else if (back === "step" && session && session.phase !== "done") {
      show(els["pm-step"], true);
      renderStep();
    } else if (back === "done") {
      show(els["pm-done"], true);
    } else {
      renderHome();
    }
  }
  var resetArmed = 0;
  function resetProgress() {
    var now = Date.now();
    if (now - resetArmed > 3000) {
      resetArmed = now;
      if (els["pm-reset"]) els["pm-reset"].textContent = "Chắc chắn? Bấm lần nữa";
      return;
    }
    resetArmed = 0;
    progress = blankProgress();
    progress.safetySeen = true;
    writeProgress();
    if (els["pm-reset"]) els["pm-reset"].textContent = "Đặt lại tiến độ";
    toast("Đã đặt lại tiến độ.");
    closeSettings();
  }

  var knownArmed = 0;
  function markLessonKnown() {
    if (!session) return;
    var now = Date.now();
    if (now - knownArmed > 3000) {
      knownArmed = now;
      if (els["pm-known"]) els["pm-known"].textContent = "Chắc chắn? Bấm lần nữa";
      return;
    }
    knownArmed = 0;
    var ids = session.lessonIds.slice();
    var today = todayISO();
    for (var i = 0; i < ids.length; i++) {
      // Never overwrite an item missed today: it must come back soon, not
      // in 60 days just because the rest of the lesson is marked known.
      var rec = progress.items[ids[i]];
      if (rec && rec.correct === false && rec.last === today) continue;
      progress.items[ids[i]] = {
        correct: true, interval: 60, reps: 3, ease: 2.5,
        due: isoAfter(60), last: today
      };
    }
    var idx = session.lessonIndex, count = session.lessonCount || 1;
    for (var l = 0; l < count; l++) progress.lessons[idx + l] = { acc: 1, at: todayISO() };
    progress.unlocked = Math.max(progress.unlocked, idx + count);
    if (progress.resume && progress.resume.lessonIndex === idx) delete progress.resume;
    writeProgress();
    toast("Đã đánh dấu thuộc bài " + (idx + 1) + (count > 1 ? "–" + (idx + count) : "")
      + " · đã mở bài tiếp.");
    renderHome();
  }

  function startSession() {
    if (!data) return;
    clearTimers();
    resumeSession();
    setPhase(PHASE.CUE);
    show(els["pm-home"], false);
    show(els["pm-done"], false);
    show(els["pm-step"], true);
    renderStep();
  }
  function resumeSession() {
    var r = progress.resume;
    if (!r || !session || r.lessonIndex !== session.lessonIndex || !Array.isArray(r.queue)) return false;
    var rebuilt = [];
    for (var i = 0; i < r.queue.length; i++) {
      var it = data.byId[r.queue[i].id];
      if (!it) return false;
      rebuilt.push({ item: it, review: !!r.queue[i].review, retry: !!r.queue[i].retry });
    }
    if (!rebuilt.length || r.pos >= rebuilt.length) return false;
    session.queue = rebuilt;
    session.pos = Math.max(0, r.pos);
    session.stage = r.stage ? 1 : 0;
    session.results = r.results && typeof r.results === "object" ? r.results : {};
    return true;
  }
  function saveResume() {
    if (!session || session.phase === "done") return;
    progress.resume = {
      lessonIndex: session.lessonIndex,
      pos: session.pos,
      stage: session.stage,
      results: session.results,
      queue: session.queue.map(function (e) {
        return { id: e.item.id, review: !!e.review, retry: !!e.retry };
      })
    };
    writeProgress();
  }
  function renderStep() {
    var q = current();
    if (!q) { finish(); return; }
    clearTimers();
    bumpFlow();
    // Stop a recognizer left over from the previous item: its late transcript
    // used to be compared against the *next* word.
    stopMic();
    micMatched = false;
    if (session.stage === 0 && !hasWordStage(q)) session.stage = 1;
    var isWord = session.stage === 0;
    setPhase(PHASE.CUE);
    text(els["pm-counter"], "Mục " + (session.pos + 1) + "/" + session.queue.length
      + (q.retry ? " · nhắc lại" : q.review ? " · ôn lại" : ""));
    var seqNow = readingSequence(), hasTargetStep = false;
    for (var si = 0; si < seqNow.length; si++) if (seqNow[si].side === "target") hasTargetStep = true;
    text(els["pm-hint"], isWord
      ? (hasTargetStep ? "Nghe và nhắc lại từ" : "Nghe và hiểu nghĩa")
      : (hasTargetStep ? "Nghe và nhắc lại câu" : "Nghe và hiểu nghĩa câu"));
    fitText(els["pm-cue"], stageCue(q));
    fitText(els["pm-answer-text"], stageAnswer(q));
    text(els["pm-mic-note"], "");
    text(els["pm-mic-label"], "Nói thử");
    show(els["pm-mic"], micEnabled());
    show(els["pm-cue-wrap"], true);
    show(els["pm-silence"], false);
    show(els["pm-answer"], false);
    show(els["pm-continue"], false);
    show(els["pm-grade-q"], false);
    show(els["pm-grade"], true);
    if (window.TTS && window.TTS.cancel) { try { window.TTS.cancel(); } catch (e) {} }
    speakThen(stageCue(q), baseLang(), practiceSpeed(), function () { enterSilence(flowToken); }, 2400);
  }
  function enterSilence(myToken) {
    if (!session || !isActive()) return;
    if (myToken != null && myToken !== flowToken) return;   // stale TTS completion
    var itemId = current() ? current().item.id : "", itemStage = session.stage;
    if (!setPhase(PHASE.SILENCE)) return;                   // already moved on
    show(els["pm-silence"], true);
    if (els["pm-reveal"]) els["pm-reveal"].disabled = true;
    var ms = silenceFor(current());
    var left = Math.ceil(ms / 1000);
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
      var c = current();
      if (session && session.phase === "silence" && myToken === flowToken
          && c && c.item.id === itemId && session.stage === itemStage) reveal();
    }, ms);
  }
  function reveal() {
    if (!session || !setPhase(PHASE.ANSWER)) return;
    clearTimers();
    stopMicAndInvalidate(); // ignore the recognizer's final callback after reveal
    show(els["pm-silence"], false);
    show(els["pm-answer"], true);
    var q = current();
    if (!q) return;
    var spokenId = q.item.id, spokenStage = session.stage;
    // Answer block: secondary (the answer) read n times at falling speeds,
    // primary (the meaning) read m times, in the configured order. The first
    // and last secondary reads use the canonical voice so the learner always
    // ends on the standard pronunciation; middles use the world accent.
    function stillHere() {
      var c = current();
      return !!(session && session.phase === "answer" && c
        && c.item.id === spokenId && session.stage === spokenStage);
    }
    var standardLang = standardVoiceLang(targetLang());
    var variantLang = voiceLang(q.item, targetLang());
    var seq = seqWithVoices(readingSequence()).map(function (step) {
      return {
        side: step.side === "base" ? "primary" : "secondary",
        speed: step.side === "base" ? practiceSpeed() : Math.max(0.5, practiceSpeed() * step.speed),
        lang: step.side === "base" ? baseLang() : (step.voice === "standard" ? standardLang : variantLang)
      };
    });
    function playAt(n) {
      if (n >= seq.length || !stillHere()) return;
      var step = seq[n], c = current();
      if (!c) return;
      var say = step.side === "primary" ? stageCue(c) : stageAnswer(c);
      speak(say, step.lang, step.speed).then(function (ok) {
        if (!ok || !stillHere()) return;
        later(function () { playAt(n + 1); }, 650);
      });
    }
    playAt(0);
    var isWord = session.stage === 0;
    show(els["pm-grade"], !isWord);
    show(els["pm-grade-q"], !isWord);
    show(els["pm-continue"], isWord);
    if (micMatched) toast("Mic nghe đúng — bạn nói ổn!");
  }
  function continueStage() {
    if (!session || session.phase !== "answer" || session.stage !== 0) return;
    session.stage = 1;
    saveResume();
    renderStep();
  }
  // Pure SRS step: expanding intervals with an ease factor (SM-2 style,
  // capped at 180 days). "Gần đúng" keeps the item alive but barely grows
  // the gap; "Chưa được" resets it. Kept pure so the schedule is testable.
  function nextSrs(prev, kind) {
    var ease = prev && prev.ease ? prev.ease : 2.3;
    var reps = prev && prev.reps ? prev.reps : 0;
    var interval;
    if (kind === "again") {
      interval = 1;
      reps = 0;
      ease = Math.max(1.3, ease - 0.2);
    } else if (kind === "hard") {
      reps += 1;
      interval = Math.max(1, Math.min(60, Math.round((prev && prev.interval ? prev.interval : 2) * 1.2)));
      ease = Math.max(1.3, ease - 0.05);
    } else {
      reps += 1;
      interval = reps === 1 ? 1
        : Math.min(180, Math.max(3, Math.round((prev && prev.interval ? prev.interval : 3) * ease)));
      ease = Math.min(2.8, ease + 0.05);
    }
    return {
      correct: kind !== "again", interval: interval, reps: reps, ease: ease,
      due: isoAfter(interval), last: todayISO()
    };
  }
  function grade(kind) {
    if (!session || session.phase !== "answer" || session.stage !== 1) return;
    var q = current();
    if (!q) return;
    var ok = kind !== "again";
    var id = q.item.id;
    var first = !Object.prototype.hasOwnProperty.call(session.results, id);
    if (first) {
      session.results[id] = ok;
      progress.items[id] = nextSrs(progress.items[id] || null, kind);
      // Re-ask a missed item once at the end of the same session; retries
      // never change the 80% score.
      if (kind === "again") session.queue.push({ item: q.item, review: q.review, retry: true });
    }
    session.pos++;
    session.stage = 0;
    if (session.pos >= session.queue.length) finish();
    else { saveResume(); renderStep(); }
  }
  function skipItem() {
    if (!session || session.phase !== "answer") return;
    var q = current();
    if (!q) return;
    var id = q.item.id;
    if (!Object.prototype.hasOwnProperty.call(session.results, id)) {
      session.results[id] = true;
      progress.items[id] = {
        correct: true, interval: 60, reps: 3, ease: 2.5,
        due: isoAfter(60), last: todayISO()
      };
    }
    toast("Đã đánh dấu thuộc · hẹn lại sau 60 ngày.");
    session.pos++;
    session.stage = 0;
    if (session.pos >= session.queue.length) finish();
    else { saveResume(); renderStep(); }
  }
  function finish() {
    clearTimers();
    setPhase(PHASE.DONE);
    delete progress.resume;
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
    var firstLesson = session.lessonIndex, lessonCount = session.lessonCount || 1;
    for (var l = 0; l < lessonCount; l++) progress.lessons[firstLesson + l] = { acc: acc, at: todayISO() };
    if (passed) progress.unlocked = Math.max(progress.unlocked, firstLesson + lessonCount);
    writeProgress();
    text(els["pm-score-num"], Math.round(acc * 100));
    text(els["pm-done-title"], passed ? "Nói tốt rồi!" : "Ôn thêm một vòng nữa");
    text(els["pm-done-sub"], "Đúng " + correct + "/" + total + " mục. "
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
    var want = normalize(stageAnswer(q)).split(" ").filter(Boolean);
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
  function stopMic() {
    if (!micActive) return false;
    if (window.MicAsr && window.MicAsr.stop) { try { window.MicAsr.stop(); } catch (e) {} }
    micActive = false;
    if (els["pm-mic"]) els["pm-mic"].textContent = "🎤 Nói thử";
    return true;
  }
  // Use when the item identity does NOT change (reveal, language switch):
  // the token makes sure the recognizer's final callback is dropped.
  function stopMicAndInvalidate() { if (stopMic()) micToken++; }
  function toggleMic() {
    if (!micEnabled()) return;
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
    var myMic = ++micToken;
    var micItemId = current() ? current().item.id : "";
    var micStage = session ? session.stage : 0;
    if (els["pm-mic"]) els["pm-mic"].textContent = "⏹ Dừng ghi âm";
    text(els["pm-mic-note"], session && session.stage === 0
      ? "Đang nghe… nói từ ngay."
      : "Đang nghe… nói câu ngay.");
    try {
      window.MicAsr.start(input, targetLang(), function (ev) {
        if (!ev || myMic !== micToken) return;            // superseded recording
        var c = current();
        if (!c || c.item.id !== micItemId || (session && session.stage !== micStage)) return;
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

  // -------------------------------------------------------------- listening
  function listenList() {
    if (listening.list) return listening.list;
    return session && session.queue ? session.queue : [];
  }
  function nativeAudioAvailable() {
    return !!(window.TTS && window.TTS.audio && window.TTS.audio.available && window.TTS.audio.available());
  }
  function trackOf(entry) {
    var it = entry.item;
    return {
      id: it.id, level: it.level,
      word: it.we || it.s, meaning: it.wv || it.h,
      ro: "", ipa: "",
      exTarget: it.s, exBase: it.h,
      targetLang: voiceLang(it, targetLang()), baseLang: baseLang(),
      standardLang: standardVoiceLang(targetLang()), drills: []
    };
  }
  // Speed is one preference: the listening view follows the settings view.
  function readingSpeed() {
    listening.speed = practiceSpeed();
    if (els["pm-listen-speed"]) els["pm-listen-speed"].value = String(listening.speed);
  }
  // Push every reading option to a running native queue, so changing one
  // mid-listening applies to the next items instead of being dropped.
  function pushListenConfig() {
    if (!(listening.nativeStarted && nativeAudioAvailable() && window.TTS.audio.updateConfig)) return;
    try {
      window.TTS.audio.updateConfig({
        speed: practiceSpeed(),
        order: nativeOrder(),
        targetRepeat: secondaryReads(),
        primaryRepeat: primaryReads(),
        readingPlan: readingPlanString()
      });
    } catch (e) {}
  }
  function sleepMinutes() {
    var v = els["pm-listen-sleep"] ? parseInt(els["pm-listen-sleep"].value, 10) : 0;
    return isFinite(v) && v > 0 ? v : 0;
  }
  var listenRows = ["pm-listen-word", "pm-listen-meaning", "pm-listen-ex-target", "pm-listen-ex-base"];
  // Show the whole bilingual deck at all times; nothing is hidden while
  // playing, so the card never shrinks or jumps.
  function fillListenDeck(it) {
    text(els["pm-listen-word"], it ? (it.we || it.s) : "");
    text(els["pm-listen-meaning"], it ? (it.wv || it.h) : "");
    text(els["pm-listen-ex-target"], it ? (it.s || "") : "");
    text(els["pm-listen-ex-base"], it ? (it.h || "") : "");
  }
  // Highlight the row being spoken instead of replacing the visible text.
  function showListenLine(line) {
    var want = normalize(line);
    for (var i = 0; i < listenRows.length; i++) {
      var row = els[listenRows[i]];
      if (!row || !row.classList) continue;
      row.classList.toggle("pm-listen-active", !!want && normalize(row.textContent) === want);
    }
  }
  function renderListen() {
    var list = listenList();
    if (!list.length) return;
    var idx = listening.index % list.length;
    var it = list[idx].item;
    text(els["pm-listen-counter"], "Mục " + (idx + 1) + "/" + list.length);
    text(els["pm-listen-block-label"], "Bài " + (listening.blockStart + 1));
    var blockStep = Math.max(1, batchSize());
    if (els["pm-listen-block-prev"]) els["pm-listen-block-prev"].disabled = listening.blockStart <= 0;
    if (els["pm-listen-block-next"]) els["pm-listen-block-next"].disabled = listening.blockStart + blockStep > maxLessonStart();
    fillListenDeck(it);
    showListenLine("");
    if (els["pm-listen-toggle"]) {
      var playing = isListenPlaying();
      setIcon(els["pm-listen-toggle"], playing ? "pause" : "play");
      if (els["pm-listen-toggle"].setAttribute) els["pm-listen-toggle"].setAttribute("aria-label", playing ? "Tạm dừng" : "Phát");
    }
  }
  function openListen() {
    if (!data) return;
    if (!session) buildSession(null);
    listening.list = null;
    listening.blockStart = session.lessonIndex;
    clearTimers();
    show(els["pm-home"], false);
    show(els["pm-step"], false);
    show(els["pm-done"], false);
    show(els["pm-listen-screen"], true);
    listenSetIndex(0, listenList().length);
    readingSpeed();
    renderListen();
    var first = listenList()[0];
    showListenLine(first ? (first.item.wv || first.item.h) : "");
    listenPlay();
  }
  function listenPlay() {
    var list = listenList();
    if (!list.length) return;
    if (isListenPlaying()) {
      if (listening.nativeStarted && nativeAudioAvailable()) {
        try { window.TTS.audio.resume(); } catch (e) {}
      }
      return;
    }
    if (!setListenState("playing")) return;
    if (!nativeAudioAvailable() && !listening.sleepAt) {
      var mins = sleepMinutes();
      listening.sleepAt = mins ? Date.now() + mins * 60000 : 0;
    }
    renderListen();
    if (nativeAudioAvailable()) {
      if (listening.nativeStarted) {
        try { window.TTS.audio.resume(); } catch (e) {}
        return;
      }
      listenNative(true);
      // Ask for the notification permission in the background: on Android 13+
      // the native request can stay pending while a dialog is open, which used
      // to block the audio queue from ever starting.
      if (window.TTS.audio.ensureNotificationPermission) {
        try { window.TTS.audio.ensureNotificationPermission(); } catch (e) {}
      }
      window.TTS.audio.startQueue({
        tracks: list.map(trackOf),
        startIndex: listening.index,
        config: {
          preset: "deep", order: nativeOrder(), targetRepeat: secondaryReads(),
          primaryRepeat: primaryReads(), readingPlan: readingPlanString(),
          speed: listening.speed, repeatMode: "all", includeDrills: false,
          preferOffline: false
        },
        sleepMinutes: sleepMinutes()
      }).catch(function () {
        listenNative(false);
        webListenStep();
      });
      return;
    }
    webListenStep();
  }
  function listenPause() {
    setListenState("paused"); // no-op unless it was playing
    listenStep();
    if (listening.nativeStarted && nativeAudioAvailable()) {
      try { window.TTS.audio.pause(); } catch (e) {}
    }
    if (window.TTS && window.TTS.cancel) { try { window.TTS.cancel(); } catch (e) {} }
    renderListen();
  }
  function listenStop() {
    listenPause();
    setListenState("idle");
    if (listening.nativeStarted && nativeAudioAvailable()) {
      try { window.TTS.audio.stop(); } catch (e) {}
    }
    listenReset();
    fillListenDeck(null);
    showListenLine("");
  }
  function listenToggle() {
    if (isListenPlaying()) listenPause(); else listenPlay();
  }
  // A sitting is n lessons of 12 items. The block buttons jump a whole
  // sitting at once (12 / 24 / ... / 120), immediately, with no confirmation:
  // they swap the listening list for the next/previous sitting without
  // touching the study session or its resume.
  function listenJumpBlock(delta) {
    if (!session || !data) return;
    var step = Math.max(1, batchSize());
    var target = Math.max(0, Math.min(listening.blockStart + delta * step, maxLessonStart()));
    if (target === listening.blockStart) return;
    listening.blockStart = target;
    listening.list = lessonItems(target, step).map(function (it) { return { item: it, review: false }; });
    listening.index = 0;
    listening.token++; // a new list invalidates the old chain
    renderListen();
    if (listening.nativeStarted && nativeAudioAvailable()) {
      var wasPlaying = isListenPlaying();
      try { window.TTS.audio.stop(); } catch (e) {}
      listening.nativeStarted = false;
      if (wasPlaying) {
        setListenState("paused"); // playing -> paused is legal; then restart the queue
        listenPlay();
      }
      return;
    }
    if (isListenPlaying()) {
      if (window.TTS && window.TTS.cancel) { try { window.TTS.cancel(); } catch (e) {} }
      webListenStep();
    }
  }
  function listenJump(delta) {
    var list = listenList();
    if (!list.length) return;
    listenSetIndex(listening.index + delta, list.length);
    renderListen();
    if (listening.nativeStarted && nativeAudioAvailable()) {
      try { window.TTS.audio.seek(listening.index); } catch (e) {}
      return;
    }
    if (isListenPlaying()) {
      if (window.TTS && window.TTS.cancel) { try { window.TTS.cancel(); } catch (e) {} }
      webListenStep();
    }
  }
  function speakAwait(t, lang, speed) {
    if (!t || !window.TTS || !window.TTS.speak) return Promise.resolve(false);
    var opts = { awaitEnd: true };
    if (speed) opts.speed = speed;
    return window.TTS.speak(t, lang, opts).then(function (r) { return !!(r && r.ok); },
      function () { return false; });
  }
  function webListenStep() {
    if (!isListenPlaying()) return;
    var list = listenList();
    if (!list.length) return;
    var idx = listening.index % list.length;
    var it = list[idx].item;
    renderListen();
    var token = listenStep();
    var speed = listening.speed;
    var vlang = voiceLang(it, targetLang());
    var stdlang = standardVoiceLang(targetLang());
    var wordText = it.we || it.s;
    var meaningText = it.wv || it.h;
    var rg = readGap(), ig = itemGap();
    // The same sequence is applied to the word pair and to the example pair,
    // so a base-only sequence really means "only the meanings".
    function planSteps(targetText, primaryText, targetRole, primaryRole) {
      return seqWithVoices(readingSequence()).map(function (st) {
        if (st.side === "base") {
          return primaryText
            ? { t: primaryText, l: baseLang(), sp: null, gap: rg, role: primaryRole, note: "Nghe nghĩa…" }
            : null;
        }
        return {
          t: targetText,
          l: st.voice === "standard" ? stdlang : vlang,
          sp: Math.max(0.5, speed * st.speed),
          gap: rg,
          role: targetRole,
          note: st.speed >= 1 ? "Nghe ngoại ngữ…" : st.speed >= 0.75 ? "Nhắc lại chậm…" : "Nghe chậm hơn nữa…"
        };
      }).filter(Boolean);
    }
    var steps = planSteps(wordText, meaningText, "word", "meaning");
    // No target read = meaning-only: the example is skipped entirely.
    var exSteps = hasTarget(readingSequence()) ? planSteps(it.s, it.h, "ex_target", "ex_base") : [];
    if (exSteps.length) {
      exSteps[exSteps.length - 1].gap = ig; // breathe before the next item
      steps = steps.concat(exSteps);
    } else if (steps.length) {
      steps[steps.length - 1].gap = ig;
    }
    (function run(i) {
      if (!isListenPlaying() || !listenIsCurrent(token)) return;
      if (listening.sleepAt && Date.now() >= listening.sleepAt) {
        listening.sleepAt = 0;
        listenPause();
        toast("Đã hẹn giờ tắt.");
        return;
      }
      if (i >= steps.length) {
        listenSetIndex(idx + 1, list.length);
        webListenStep();
        return;
      }
      var st = steps[i];
      showListenLine(st.t);
      speakAwait(st.t, st.l, st.sp).then(function () {
        if (!isListenPlaying() || !listenIsCurrent(token)) return;
        later(function () { run(i + 1); }, st.gap);
      });
    })(0);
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
    click("pm-safety-ok", function () {
      progress.safetySeen = true;
      prefSet("dict_pimsleur_safety_seen", "1");
      writeProgress();
      show(els["pm-safety"], false);
    });
    click("pm-start", startSession);
    click("pm-known", markLessonKnown);
    click("pm-quit", function () { saveResume(); clearTimers(); renderHome(); });
    click("pm-cue", function () {
      var q = current();
      if (q) speak(stageCue(q), baseLang(), practiceSpeed());
    });
    if (els["pm-cue"] && els["pm-cue"].addEventListener) {
      els["pm-cue"].addEventListener("keydown", function (ev) {
        var k = ev && (ev.key || ev.keyCode);
        if (k !== "Enter" && k !== " " && k !== "Spacebar" && k !== 13 && k !== 32) return;
        if (ev.preventDefault) ev.preventDefault();
        var q = current();
        if (q) speak(stageCue(q), baseLang(), practiceSpeed());
      });
    }
    click("pm-mic", toggleMic);
    click("pm-reveal", reveal);
    click("pm-continue", continueStage);
    click("pm-retry", function () { boot(); });
    click("pm-settings-open", openSettings);
    click("pm-settings-close", closeSettings);
    click("pm-advanced-toggle", function () { setAdvanced(!visible(els["pm-advanced"])); });
    click("pm-reset", resetProgress);
    function bindPref(id, key, evt) {
      var el = els[id];
      if (!el || !el.addEventListener) return;
      el.addEventListener(evt || "change", function () {
        if (id === "pm-theme") { prefSet("dict_pimsleur_theme", el.value); applyTheme(el.value); }
        else if (id === "pm-mic-toggle") prefSet("dict_pimsleur_mic", el.checked ? "1" : "0");
      });
    }
    if (els["pm-batch"] && els["pm-batch"].addEventListener) {
      els["pm-batch"].addEventListener("change", function () {
        prefSet("dict_pimsleur_batch", els["pm-batch"].value);
        syncPreview();
        if (visible(els["pm-home"])) renderHome();
      });
    }
    if (els["pm-speed"] && els["pm-speed"].addEventListener) {
      els["pm-speed"].addEventListener("change", function () {
        prefSet("dict_pimsleur_speed", els["pm-speed"].value);
        syncSpeedViews();
        readingSpeed();
        pushListenConfig();
      });
    }
    function bindSeqRow(idx) {
      click(seqRow(idx, "lang"), function () {
        var seq = readingSequence().slice();
        if (!seq[idx]) return;
        seq[idx].side = seq[idx].side === "target" ? "base" : "target";
        applySeq(seq);
      });
      var sp = els[seqRow(idx, "speed")];
      if (sp && sp.addEventListener) {
        sp.addEventListener("change", function () {
          var seq = readingSequence().slice();
          if (!seq[idx]) return;
          seq[idx].speed = clampFactor(sp.value);
          applySeq(seq);
        });
      }
      click(seqRow(idx, "left"), function () {
        var seq = readingSequence().slice();
        if (idx <= 0 || !seq[idx]) return;
        var tmp = seq[idx - 1]; seq[idx - 1] = seq[idx]; seq[idx] = tmp;
        applySeq(seq);
      });
      click(seqRow(idx, "right"), function () {
        var seq = readingSequence().slice();
        if (!seq[idx] || idx >= seq.length - 1) return;
        var tmp = seq[idx + 1]; seq[idx + 1] = seq[idx]; seq[idx] = tmp;
        applySeq(seq);
      });
      click(seqRow(idx, "del"), function () {
        var seq = readingSequence().slice();
        if (!seq[idx] || !canDeleteStep(seq, idx)) return;
        seq.splice(idx, 1);
        applySeq(seq);
      });
    }
    for (var si = 0; si < MAX_SEQ; si++) bindSeqRow(si);
    click("pm-seq-add", function () {
      var seq = readingSequence().slice();
      if (seq.length >= MAX_SEQ) return;
      var last = seq[seq.length - 1];
      seq.push({ side: last && last.side === "base" ? "target" : "base", speed: 1 });
      applySeq(seq);
    });
    for (var pi = 0; pi < SEQ_PRESETS.length; pi++) {
      (function (preset) {
        click("pm-preset-" + preset.key, function () {
          applySeq(preset.steps.map(function (s) { return { side: s.side, speed: s.speed }; }));
        });
      })(SEQ_PRESETS[pi]);
    }
    ["pm-gap-read", "pm-gap-item"].forEach(function (id) {
      if (!els[id] || !els[id].addEventListener) return;
      els[id].addEventListener("change", function () {
        prefSet(id === "pm-gap-read" ? "dict_pimsleur_gap_read" : "dict_pimsleur_gap_item", els[id].value);
        syncSeqEditor();
        pushListenConfig();
      });
    });
    click("pm-read-defaults", resetReadDefaults);
    click("pm-preview-play", playPreview);
    click("pm-voice-sys", function () {
      if (window.TTS && window.TTS.openSettings) window.TTS.openSettings();
    });
    if (els["pm-voice"] && els["pm-voice"].addEventListener) {
      els["pm-voice"].addEventListener("change", function () {
        prefSet("dict_pimsleur_voice_" + targetLang(), els["pm-voice"].value);
        syncVoiceNote();
      });
    }
    bindPref("pm-theme", "theme");
    bindPref("pm-mic-toggle", "mic", "change");
    function changeLang(which) {
      var b = baseLang(), t = targetLang();
      var code = els[which === "base" ? "pm-base" : "pm-target"].value;
      if (!code) return;
      if (which === "base") {
        if (code === t) t = b; // swap instead of allowing base === target
        b = code;
      } else {
        if (code === b) b = t;
        t = code;
      }
      prefSet("dict_pimsleur_base", b);
      prefSet("dict_pimsleur_target", t);
      listenStop();
      stopMicAndInvalidate(); // a recording must not survive the language switch
      data = null;
      session = null;
      progress = null;
      boot();
    }
    if (els["pm-base"] && els["pm-base"].addEventListener) {
      els["pm-base"].addEventListener("change", function () { changeLang("base"); });
    }
    if (els["pm-target"] && els["pm-target"].addEventListener) {
      els["pm-target"].addEventListener("change", function () { changeLang("target"); });
    }
    click("pm-skip", skipItem);
    click("pm-right", function () { grade("good"); });
    click("pm-hard", function () { grade("hard"); });
    click("pm-wrong", function () { grade("again"); });
    click("pm-listen", openListen);
    click("pm-listen-close", function () {
      listenStop();
      show(els["pm-listen-screen"], false);
      renderHome();
    });
    click("pm-listen-toggle", listenToggle);
    click("pm-listen-prev", function () { listenJump(-1); });
    click("pm-listen-block-prev", function () { listenJumpBlock(-1); });
    click("pm-listen-block-next", function () { listenJumpBlock(1); });
    click("pm-listen-next", function () { listenJump(1); });
    if (els["pm-listen-speed"] && els["pm-listen-speed"].addEventListener) {
      els["pm-listen-speed"].addEventListener("change", function () {
        prefSet("dict_pimsleur_speed", els["pm-listen-speed"].value);
        syncSpeedViews();
        readingSpeed();
        if (listening.nativeStarted && nativeAudioAvailable() && window.TTS.audio.updateConfig) {
          pushListenConfig();
          return;
        }
        if (isListenPlaying()) {
          // Restart the sequential chain: invalidate the old one, cancel its
          // in-flight utterance, then start again with the new speed.
          listenStep();
          if (window.TTS && window.TTS.cancel) { try { window.TTS.cancel(); } catch (e) {} }
          webListenStep();
        }
      });
    }
    if (els["pm-listen-sleep"] && els["pm-listen-sleep"].addEventListener) {
      els["pm-listen-sleep"].addEventListener("change", function () {
        var mins = sleepMinutes();
        listening.sleepAt = mins ? Date.now() + mins * 60000 : 0;
      });
    }
    if (window.TTS && window.TTS.audio && window.TTS.audio.onState) {
      try {
        window.TTS.audio.onState(function (st) {
          if (!st || !els["pm-listen-screen"] || els["pm-listen-screen"].classList.contains("hidden")) return;
          if (typeof st.index === "number" && st.index >= 0
              && listenSetIndex(st.index, st.total || listenList().length)) {
            // The native queue advanced on its own: refresh the whole deck so
            // the bilingual rows always match the index being spoken.
            renderListen();
          } else if (st.meaning) {
            text(els["pm-listen-meaning"], st.meaning);
          }
          if (st.stepText) showListenLine(st.stepText);
          if (st.total) text(els["pm-listen-counter"], "Mục " + ((st.index || 0) + 1) + "/" + st.total);
          if (st.status) {
            var want = (st.status === "playing" || st.status === "loading") ? "playing" : "paused";
            setListenState(want); // idle -> paused is rejected (never started)
            if (els["pm-listen-toggle"]) {
              var playing = isListenPlaying();
              setIcon(els["pm-listen-toggle"], playing ? "pause" : "play");
              if (els["pm-listen-toggle"].setAttribute) els["pm-listen-toggle"].setAttribute("aria-label", playing ? "Tạm dừng" : "Phát");
            }
          }
        });
      } catch (e) {}
    }
    click("pm-again", function () { buildSession(session.lessonIndex); startSession(); });
    click("pm-home-btn", renderHome);

    // Android back: quit the current step; 2 presses to leave the app.
    if (D.addEventListener) {
      D.addEventListener("backbutton", function (e) {
        if (!isActive()) return;
        if (e && e.stopImmediatePropagation) e.stopImmediatePropagation();
        if (e && e.preventDefault) e.preventDefault();
        clearTimers();
        if (els["pm-settings"] && !els["pm-settings"].classList.contains("hidden")) {
          closeSettings();
          return;
        }
        if (els["pm-listen-screen"] && !els["pm-listen-screen"].classList.contains("hidden")) {
          listenStop();
          show(els["pm-listen-screen"], false);
          renderHome();
          return;
        }
        if (session && session.phase !== "home" && session.phase !== "done") {
          saveResume();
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
  var bootToken = 0;
  function boot() {
    var myBoot = ++bootToken;
    applyTheme(prefGet("dict_pimsleur_theme", "auto"));
    if (els["pm-batch"]) els["pm-batch"].value = String(batchSize());
    text(els["pm-loading"], "Đang chuẩn bị " + dailyTarget() + " mục hôm nay…");
    show(els["pm-loading"], true);
    show(els["pm-error"], false);
    show(els["pm-retry"], false);
    show(els["pm-home"], false);
    return loadData().then(function () {
      if (myBoot !== bootToken) return null;
      return readProgress();
    }).then(function (p) {
      if (myBoot !== bootToken || !p) return;
      progress = p;
      syncSound();
      if (!progress.safetySeen && prefGet("dict_pimsleur_safety_seen", "0") !== "1") {
        show(els["pm-safety"], true);
      }
      renderHome();
    }).catch(function (err) {
      show(els["pm-loading"], false);
      show(els["pm-error"], true);
      show(els["pm-retry"], true);
      text(els["pm-error"], "Không tải được kho câu: " + (err && err.message ? err.message : err));
    });
  }

  cacheEls();
  if (!els["pimsleur-screen"]) return; // older harness without the screen: no-op
  setActive(true);
  wire();
  boot();
  window.Pimsleur = {
    active: isActive,
    setActive: setActive,
    boot: boot,
    progress: function () { return progress; },
    session: function () { return session; },
    canGo: canGo,
    nextSrs: nextSrs,
    phase: function () { return session ? session.phase : null; },
    listenCanGo: listenCanGo,
    listenPhase: function () { return listening.state; },
    listenIndex: function () { return listening.index; },
    settingsCanGo: settingsCanGo,
    settingsPhase: function () { return settingsState; },
    voiceLang: voiceLang,
    standardVoiceLang: standardVoiceLang,
    nativeOrder: nativeOrder
  };
})();
