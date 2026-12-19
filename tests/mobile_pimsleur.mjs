/**
 * Functional E2E for the Pimsleur-first mode: real pimsleur.js + real data,
 * in a minimal DOM sandbox (no device needed).
 *
 * Usage: node tests/mobile_pimsleur.mjs
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import assert from 'assert';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const WWW = path.join(here, '..', 'mobile', 'www');

class El {
  constructor(id) {
    this.id = id; this.children = []; this.dataset = {}; this.style = {};
    this.attrs = {};
    this.disabled = false; this.textContent = ''; this.innerHTML = '';
    this.classList = {
      _s: new Set(),
      add: (...c) => c.forEach((x) => this.classList._s.add(x)),
      remove: (...c) => c.forEach((x) => this.classList._s.delete(x)),
      toggle: (c, force) => {
        const want = force === undefined ? !this.classList._s.has(c) : force;
        if (want) this.classList._s.add(c); else this.classList._s.delete(c);
      },
      contains: (c) => this.classList._s.has(c),
    };
    this.listeners = {};
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  dispatch(t, ev = {}) {
    (this.listeners[t] || []).forEach((f) => f(ev));
    if (typeof this['on' + t] === 'function') this['on' + t](ev);
  }
  appendChild(c) { this.children.push(c); c.parentNode = this; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); }
  querySelector() { return null; }
  setPointerCapture() {}
  focus() {}
}

const IDS = [
  'pimsleur-screen', 'pm-safety', 'pm-safety-ok', 'pm-sound',
  'pm-loading', 'pm-error', 'pm-home', 'pm-kicker', 'pm-title', 'pm-home-sub',
  'pm-progress-wrap', 'pm-progress-bar', 'pm-ring-fg', 'pm-overall-text', 'pm-today', 'pm-streak', 'pm-start', 'pm-listen', 'pm-known',
  'pm-settings', 'pm-settings-open', 'pm-settings-close', 'pm-base', 'pm-target', 'pm-speed', 'pm-batch', 'pm-theme',
  'pm-mic-toggle', 'pm-reset', 'pm-retry',
  'pm-advanced', 'pm-advanced-toggle',
  'pm-voice-row', 'pm-voice', 'pm-voice-note', 'pm-voice-sys',
  'pm-preset-default', 'pm-preset-pimsleur', 'pm-preset-understand', 'pm-preset-memorize', 'pm-preset-fast', 'pm-preset-contrast',
  'pm-gap-read', 'pm-gap-item', 'pm-seq-add', 'pm-preview-live', 'pm-preview-play', 'pm-read-defaults',
  'pm-step', 'pm-counter', 'pm-quit', 'pm-cue-wrap', 'pm-cue', 'pm-hint',
  'pm-silence', 'pm-count', 'pm-mic', 'pm-mic-label',
  'pm-mic-note', 'pm-mic-input', 'pm-reveal', 'pm-answer', 'pm-answer-text',
  'pm-continue', 'pm-grade', 'pm-grade-q', 'pm-right', 'pm-hard', 'pm-wrong', 'pm-skip',
  'pm-done', 'pm-done-title', 'pm-done-sub',
  'pm-score-num', 'pm-next', 'pm-again', 'pm-home-btn',
  'pm-listen-screen', 'pm-listen-counter', 'pm-listen-close', 'pm-listen-block-label',
  'pm-listen-word', 'pm-listen-meaning', 'pm-listen-prev', 'pm-listen-toggle',
  'pm-listen-next', 'pm-listen-block-prev', 'pm-listen-block-next', 'pm-listen-speed', 'pm-listen-sleep',
  'pm-listen-ex-target', 'pm-listen-ex-base', 'pm-toast',
];
// The sequence editor rows share one naming scheme with the app.
for (let i = 0; i < 8; i++) {
  IDS.push('pm-seq-' + i, 'pm-seq-' + i + '-lang', 'pm-seq-' + i + '-speed',
    'pm-seq-' + i + '-left', 'pm-seq-' + i + '-right', 'pm-seq-' + i + '-del');
}

function buildSandbox(afterLibs) {
  const els = {};
  IDS.forEach((id) => (els[id] = new El(id)));
  const body = new El('body');
  body.classList.add('pimsleur-mode');
  const listeners = {};
  const doc = {
    _els: els,
    getElementById: (id) => els[id] || null,
    createElement: (tag) => new El(tag),
    createTextNode: (t) => ({ nodeValue: t }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
    body,
  };
  const storage = (() => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  })();
  const win = {
    document: doc,
    localStorage: storage,
    location: { search: '' },
    fetch: (url) => Promise.resolve({
      ok: true, status: 200,
      json: () => Promise.resolve(JSON.parse(fs.readFileSync(path.join(WWW, url), 'utf8'))),
    }),
    speechSynthesis: { cancel() {}, speak() {} },
    SpeechSynthesisUtterance: function (t) { this.text = t; },
    setTimeout, clearTimeout, setInterval, clearInterval,
    Date, Math, JSON, Promise,
    addEventListener() {}, removeEventListener() {},
  };
  win.window = win; win.globalThis = win;
  vm.createContext(win);
  ['srs-store.js', 'tts.js', 'asr-mobile.js'].forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(WWW, f), 'utf8'), win, { filename: f });
  });
  if (afterLibs) afterLibs(win);
  vm.runInContext(fs.readFileSync(path.join(WWW, 'pimsleur.js'), 'utf8'), win, { filename: 'pimsleur.js' });
  // deterministic TTS: no speech engine timing in the test
  win.TTS.speak = () => Promise.resolve({ ok: true, result: 'spoken', engine: 'test' });
  win.TTS.cancel = () => {};
  return { win, els, body, doc, listeners };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { win, els, body, doc } = buildSandbox();
  assert.ok(win.Pimsleur, 'Pimsleur module loaded');
  await wait(80);
  async function untilHome() {
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    assert.ok(!els['pm-home'].classList.contains('hidden'), 'home visible after boot');
  }

  // 1) boot: 12 curated sentences, first lesson, safety notice
  assert.ok(!els['pm-home'].classList.contains('hidden'), 'home card visible after boot');
  assert.ok(els['pm-kicker'].textContent.includes('BÀI 1'), 'lesson 1 shown: ' + els['pm-kicker'].textContent);
  assert.ok(!els['pm-safety'].classList.contains('hidden'), 'driving safety notice shown');
  // content comes from the aligned vi/en data: word first, then example sentence
  const vi = JSON.parse(fs.readFileSync(path.join(WWW, 'data/lang/vi.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(WWW, 'data/lang/en.json'), 'utf8'));
  const concept = JSON.parse(fs.readFileSync(path.join(WWW, 'data/concepts.json'), 'utf8'))[0];
  assert.ok(vi.e[concept] && en.e[concept], 'first concept has an aligned pair');
  assert.ok(vi.w[concept] && en.w[concept], 'first concept has a word pair');
  const wordCue = vi.w[concept];
  const wordAnswer = en.w[concept];
  const sentenceCue = vi.e[concept];
  const sentenceAnswer = en.e[concept];
  console.log('OK  boot: lesson 1 with 12 word+sentence items + safety notice');

  els['pm-safety-ok'].dispatch('click');
  assert.ok(els['pm-safety'].classList.contains('hidden'), 'safety notice dismissed');

  // 2) start: cue -> silence, answer hidden
  els['pm-start'].dispatch('click');
  await wait(20);
  assert.ok(!els['pm-step'].classList.contains('hidden'), 'step card visible');
  assert.ok(!els['pm-silence'].classList.contains('hidden'), 'silence phase active');
  assert.ok(els['pm-answer'].classList.contains('hidden'), 'answer hidden during silence');
  assert.strictEqual(els['pm-cue'].textContent, wordCue, 'cue is the Vietnamese word');
  console.log('OK  word cue -> silence with answer hidden');

  // 3) word stage -> sentence stage -> grade; 12/12 correct -> lesson 2 unlocked
  async function finishItem(ok) {
    await wait(5);
    els['pm-reveal'].dispatch('click');    // word answer
    els['pm-continue'].dispatch('click');  // word -> sentence
    await wait(5);
    els['pm-reveal'].dispatch('click');    // sentence answer
    (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
  }
  els['pm-reveal'].dispatch('click');
  assert.ok(!els['pm-answer'].classList.contains('hidden'), 'answer revealed');
  assert.strictEqual(els['pm-answer-text'].textContent, wordAnswer, 'word answer first');
  assert.ok(els['pm-grade'].classList.contains('hidden'), 'grade hidden at word stage');
  assert.ok(!els['pm-continue'].classList.contains('hidden'), 'continue shown at word stage');
  els['pm-continue'].dispatch('click');
  assert.strictEqual(els['pm-cue'].textContent, sentenceCue, 'sentence cue after continue');
  await wait(5);
  els['pm-reveal'].dispatch('click');
  assert.strictEqual(els['pm-answer-text'].textContent, sentenceAnswer, 'sentence answer');
  assert.ok(!els['pm-grade'].classList.contains('hidden'), 'grade shown at sentence stage');
  els['pm-right'].dispatch('click');
  assert.ok(els['pm-counter'].textContent.startsWith('Mục 2/'), 'advanced to item 2');
  assert.ok(/^Mục 2\/\d+$/.test(els['pm-counter'].textContent),
    'counter is item-only, no repeated overall progress: ' + els['pm-counter'].textContent);
  els['pm-settings-open'].dispatch('click');
  els['pm-settings-close'].dispatch('click');
  assert.ok(!els['pm-step'].classList.contains('hidden'), 'settings returns to the lesson');
  for (let i = 2; i <= 12; i++) await finishItem(true);
  assert.ok(!els['pm-done'].classList.contains('hidden'), 'summary visible');
  assert.strictEqual(els['pm-score-num'].textContent, '100', '100% accuracy');
  assert.ok(els['pm-done-title'].textContent.includes('Nói tốt'), 'success copy');
  const p1 = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
  assert.strictEqual(p1.unlocked, 1, 'lesson 2 unlocked at 100%');
  assert.strictEqual(p1.items[concept].reps, 1, 'SRS reps recorded');
  assert.strictEqual(p1.items[concept].interval, 1, 'first success = 1 day');
  console.log('OK  12/12 graded -> 100% -> next lesson unlocked + persisted');

  // 4) 80% gate: 9/12 correct (75%) must NOT unlock lesson 3
  els['pm-next'].dispatch('click');
  await wait(20);
  for (let i = 1; i <= 12; i++) await finishItem(i > 3);
  assert.strictEqual(win.Pimsleur.session().queue.length, 15, '3 missed items requeued in-session');
  for (let i = 0; i < 5 && els['pm-done'].classList.contains('hidden'); i++) await finishItem(true);
  assert.strictEqual(els['pm-score-num'].textContent, '75', '75% accuracy');
  assert.ok(els['pm-done-title'].textContent.includes('thêm một vòng'), 'gate copy');
  const p2 = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
  assert.strictEqual(p2.unlocked, 1, 'lesson 3 stays locked below 80%');
  console.log('OK  75% -> 80% gate keeps lesson locked');

  // 5) resume: quitting mid-lesson remembers the position
  els['pm-again'].dispatch('click');
  await wait(20);
  await finishItem(true);
  await finishItem(true);
  els['pm-quit'].dispatch('click');
  assert.ok(els['pm-start'].textContent.includes('Học tiếp'), 'resume label: ' + els['pm-start'].textContent);
  els['pm-start'].dispatch('click');
  await wait(20);
  assert.ok(els['pm-counter'].textContent.startsWith('Mục 3/'), 'resumed at item 3: ' + els['pm-counter'].textContent);
  console.log('OK  resume mid-lesson');

  // 6) skip marks the item as mastered (60-day gap) and advances
  await wait(5);
  els['pm-reveal'].dispatch('click');
  els['pm-skip'].dispatch('click');
  assert.ok(els['pm-counter'].textContent.startsWith('Mục 4/'), 'skip advances: ' + els['pm-counter'].textContent);
  console.log('OK  skip marks known item and advances');

  // 7) listening shows the line being spoken
  const firstListen = win.Pimsleur.session().queue[0].item;
  // Force an accent that differs from the standard so the middle read is
  // provably not the canonical voice.
  let lf = 0;
  while (win.Pimsleur.voiceLang(firstListen, 'en') === win.Pimsleur.standardVoiceLang('en') && lf < 50) {
    firstListen.id = 'LISTEN_FORCE_' + (++lf);
  }
  const listenStd = win.Pimsleur.standardVoiceLang('en');
  const listenVariant = win.Pimsleur.voiceLang(firstListen, 'en');
  assert.notStrictEqual(listenVariant, listenStd, 'listen item has a non-standard accent');
  const listenSpoken = [];
  win.TTS.speak = (text, lang, opts) => {
    listenSpoken.push({ text, lang, speed: opts && opts.speed });
    return Promise.resolve({ ok: true });
  };
  els['pm-listen'].dispatch('click');
  assert.strictEqual(els['pm-listen-meaning'].textContent, firstListen.wv, 'base text shown');
  assert.strictEqual(els['pm-listen-word'].textContent, firstListen.we || firstListen.s, 'target text shown');
  assert.ok(els['pm-listen-ex-target'].textContent, 'target example shown');
  assert.ok(els['pm-listen-ex-base'].textContent, 'base example shown');
  assert.ok(els['pm-listen-word'].classList.contains('pm-listen-active'),
    'spoken row highlighted (the answer comes first by default)');
  // settings must return to the listening screen, not to home
  els['pm-settings-open'].dispatch('click');
  assert.ok(!els['pm-settings'].classList.contains('hidden'), 'settings open from listening');
  els['pm-settings-close'].dispatch('click');
  assert.ok(!els['pm-listen-screen'].classList.contains('hidden'), 'back to listening after settings');
  // The 3 word reads: standard, variant, standard (same rule as the lesson).
  await wait(3600);
  const listenWordReads = listenSpoken.filter((c) => c.text === (firstListen.we || firstListen.s));
  assert.ok(listenWordReads.length >= 3, 'word read 3 times: ' + JSON.stringify(listenSpoken.slice(0, 6)));
  // The settings round-trip restarts the chain, so check the last full pass.
  assert.deepStrictEqual(listenWordReads.slice(-3).map((c) => c.lang), [listenStd, listenVariant, listenStd],
    'listen: standard -> variant -> standard: ' + JSON.stringify(listenWordReads.slice(-3)));
  els['pm-listen-close'].dispatch('click');
  console.log('OK  listening shows the current line + standard/variant/standard reads');

  // 8) single-mode app: no legacy UI to fall back to
  assert.ok(body.classList.contains('pimsleur-mode'), 'still in single Pimsleur mode');
  assert.strictEqual(doc.querySelector('#bottom-nav'), null, 'no legacy bottom nav');
  console.log('OK  single-mode app, no legacy switch');

  // 9) home stats + settings + sleep timer wiring
  assert.ok(/Hôm nay \d+\/12/.test(els['pm-today'].textContent), 'today progress: ' + els['pm-today'].textContent);
  assert.ok(/Chuỗi \d+ ngày/.test(els['pm-streak'].textContent), 'streak: ' + els['pm-streak'].textContent);
  els['pm-settings-open'].dispatch('click');
  assert.ok(!els['pm-settings'].classList.contains('hidden'), 'settings open');
  els['pm-settings-close'].dispatch('click');
  assert.ok(els['pm-settings'].classList.contains('hidden'), 'settings close');
  console.log('OK  home stats + settings open/close');

  // 9) switch the target language: Vietnamese stays the cue, the answer changes
  els['pm-target'].value = 'ja';
  els['pm-target'].dispatch('change');
  await untilHome();
  els['pm-start'].dispatch('click');
  await wait(20);
  const ja = JSON.parse(fs.readFileSync(path.join(WWW, 'data/lang/ja.json'), 'utf8'));
  assert.strictEqual(els['pm-cue'].textContent, vi.w[concept], 'cue stays Vietnamese');
  els['pm-reveal'].dispatch('click');
  assert.strictEqual(els['pm-answer-text'].textContent, ja.w[concept], 'answer is Japanese');
  console.log('OK  target language switch (vi -> ja)');

  // 10) the base language is selectable too
  els['pm-base'].value = 'en';
  els['pm-base'].dispatch('change');
  await untilHome();
  els['pm-start'].dispatch('click');
  await wait(20);
  assert.strictEqual(els['pm-cue'].textContent, en.w[concept], 'cue follows the base language');
  els['pm-reveal'].dispatch('click');
  assert.strictEqual(els['pm-answer-text'].textContent, ja.w[concept], 'answer still Japanese');
  console.log('OK  base language switch (vi -> en)');

  // 11) 'đã thuộc bài này' unlocks the next 12 without going through them
  els['pm-quit'].dispatch('click');
  els['pm-known'].dispatch('click');
  assert.ok(els['pm-known'].textContent.includes('Chắc chắn'), 'first tap arms the action');
  els['pm-known'].dispatch('click');
  assert.ok(els['pm-kicker'].textContent.includes('BÀI 2'), 'next lesson shown: ' + els['pm-kicker'].textContent);
  assert.ok(/^Đã thuộc [\d.]+\/[\d.]+ từ · Bài [\d.]+\/[\d.]+$/.test(els['pm-overall-text'].textContent), 'overall text: ' + els['pm-overall-text'].textContent);
  assert.ok(parseFloat(els['pm-ring-fg'].attrs['stroke-dashoffset']) < 100.53, 'ring shows non-zero progress: ' + els['pm-ring-fg'].attrs['stroke-dashoffset']);
  const pKnown = await win.SrsStore.get('dict_pimsleur_v1_en_ja');
  assert.strictEqual(pKnown.unlocked, 1, 'lesson unlocked by mark-known');
  assert.strictEqual(pKnown.items[concept].interval, 60, 'known item scheduled 60 days');
  console.log('OK  mark lesson known -> next lesson');



async function batchTests() {
  const { win, els } = buildSandbox();
  await wait(80);
  for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
  assert.ok(!els['pm-home'].classList.contains('hidden'), 'batch: home visible');
  els['pm-safety-ok'].dispatch('click');

  // Default: one lesson of 12.
  assert.strictEqual(els['pm-title'].textContent, 'Bài học hôm nay');
  assert.ok(els['pm-home-sub'].textContent.startsWith('12 mục'), 'one lesson: ' + els['pm-home-sub'].textContent);
  assert.strictEqual(win.Pimsleur.session().queue.length, 12, 'default queue = 12');

  // A fast learner picks 2 x 12 = 24 items, spanning two real lessons.
  els['pm-batch'].value = '2';
  els['pm-batch'].dispatch('change');
  assert.ok(els['pm-home-sub'].textContent.startsWith('24 mục'), 'two lessons: ' + els['pm-home-sub'].textContent);
  assert.ok(els['pm-kicker'].textContent.includes('BÀI 1–2'), els['pm-kicker'].textContent);
  assert.strictEqual(win.Pimsleur.session().queue.length, 24, '2x queue = 24');
  assert.ok(/Hôm nay \d+\/24/.test(els['pm-today'].textContent), els['pm-today'].textContent);

  // 10 x 12 = 120 in one sitting, for the "superhuman" learner.
  els['pm-batch'].value = '10';
  els['pm-batch'].dispatch('change');
  assert.ok(els['pm-home-sub'].textContent.startsWith('120 mục'), 'ten lessons: ' + els['pm-home-sub'].textContent);
  assert.strictEqual(win.Pimsleur.session().queue.length, 120, '10x queue = 120');
  assert.ok(els['pm-kicker'].textContent.includes('BÀI 1–10'), els['pm-kicker'].textContent);

  // Marking the sitting known unlocks all covered lessons, not just one.
  els['pm-batch'].value = '2';
  els['pm-batch'].dispatch('change');
  els['pm-known'].dispatch('click');
  els['pm-known'].dispatch('click');
  const p = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
  assert.strictEqual(p.unlocked, 2, '2x mark-known unlocks 2 lessons');
  assert.ok(els['pm-kicker'].textContent.includes('BÀI 3'), els['pm-kicker'].textContent);
  console.log('OK  n x 12 lesson size (24 / 120) + unlock advances n lessons');

  // Answer is read three times: normal, slow, slower.
  els['pm-batch'].value = '1';
  els['pm-batch'].dispatch('change');
  await win.Pimsleur.boot();
  els['pm-start'].dispatch('click');
  await wait(20);
  const spoken = [];
  win.TTS.speak = (text, lang, opts) => {
    spoken.push({ text, lang, speed: opts && opts.speed });
    return Promise.resolve({ ok: true });
  };
  const stdLang = win.Pimsleur.standardVoiceLang('en');
  const expectedItem = win.Pimsleur.session().queue[0].item;
  // Force an accent that differs from the standard so the middle read is
  // provably not the canonical voice.
  let forced = 0;
  while (win.Pimsleur.voiceLang(expectedItem, 'en') === stdLang && forced < 50) {
    expectedItem.id = 'FORCE_' + (++forced);
  }
  const expectedVariant = win.Pimsleur.voiceLang(expectedItem, 'en');
  assert.notStrictEqual(expectedVariant, stdLang, 'test item has a non-standard accent');
  const expectedAnswer = expectedItem.we;
  const before = spoken.length;
  els['pm-reveal'].dispatch('click');
  await wait(1500);
  const answerReads = spoken.slice(before).filter((c) => c.text === expectedAnswer);
  assert.strictEqual(answerReads.length, 3, 'answer spoken 3 times: ' + JSON.stringify(spoken.slice(before)));
  assert.deepStrictEqual(answerReads.map((c) => c.speed), [1, 0.75, 0.55], 'normal -> slow -> slower');
  assert.deepStrictEqual(answerReads.map((c) => c.lang), [stdLang, expectedVariant, stdLang],
    'standard -> variant -> standard: ' + JSON.stringify(answerReads));
  console.log('OK  answer read 3x: standard, variant, standard (1.0 / 0.75 / 0.55)');

  // Reading cadence is configurable: counts, order and speeds.
  {
    const { win: w2, els: e2 } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && e2['pm-home'].classList.contains('hidden'); i++) await wait(20);
    w2.localStorage.setItem('dict_pimsleur_reads_secondary', '2');
    w2.localStorage.setItem('dict_pimsleur_reads_primary', '2');
    w2.localStorage.setItem('dict_pimsleur_read_order', 'primary_first');
    await w2.Pimsleur.boot();
    e2['pm-safety-ok'].dispatch('click');
    e2['pm-start'].dispatch('click');
    await wait(20);
    const spoken2 = [];
    w2.TTS.speak = (text, lang, opts) => {
      spoken2.push({ text, lang, speed: opts && opts.speed });
      return Promise.resolve({ ok: true });
    };
    const item2 = w2.Pimsleur.session().queue[0].item;
    const before2 = spoken2.length;
    e2['pm-reveal'].dispatch('click');
    await wait(3000);
    const block2 = spoken2.slice(before2);
    const isPri = (c) => c.text === item2.wv;
    const isSec = (c) => c.text === item2.we;
    assert.strictEqual(block2.filter(isSec).length, 2, 'two answer reads: ' + JSON.stringify(block2));
    assert.strictEqual(block2.filter(isPri).length, 2, 'two meaning reads: ' + JSON.stringify(block2));
    assert.ok(block2.findIndex(isSec) > block2.map(isPri).lastIndexOf(true), 'primary reads come first');
    assert.deepStrictEqual(block2.filter(isSec).map((c) => c.speed), [1, 0.75], 'two reads: normal then slow');
    e2['pm-quit'].dispatch('click');
    console.log('OK  reading cadence is configurable (counts, order, speeds)');
  }
}

  // markLessonKnown: unlocks n lessons, schedules 60 days, drops the resume.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-batch'].value = '2';
    els['pm-batch'].dispatch('change');
    const ids = win.Pimsleur.session().lessonIds;
    assert.strictEqual(ids.length, 24, 'two lessons in the sitting');
    // Leave a real resume entry behind, so the cleanup below is observable.
    els['pm-start'].dispatch('click');
    await wait(10);
    els['pm-reveal'].dispatch('click');
    els['pm-continue'].dispatch('click');
    await wait(5);
    els['pm-reveal'].dispatch('click');
    els['pm-right'].dispatch('click');
    await wait(5);
    els['pm-quit'].dispatch('click');
    assert.ok(win.Pimsleur.progress().resume, 'resume exists before mark-known');
    els['pm-known'].dispatch('click'); // arm
    assert.ok(els['pm-known'].textContent.includes('Chắc chắn'), 'first tap only arms');
    assert.strictEqual((await win.SrsStore.get('dict_pimsleur_v1_vi_en')).unlocked, 0, 'armed tap changes nothing');
    els['pm-known'].dispatch('click'); // confirm
    const p = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
    assert.strictEqual(p.unlocked, 2, 'unlocks n lessons');
    assert.ok(els['pm-kicker'].textContent.includes('BÀI 3'), 'home moves to lesson 3: ' + els['pm-kicker'].textContent);
    const d = new Date(); d.setDate(d.getDate() + 60);
    const due60 = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    ids.forEach((id) => {
      assert.strictEqual(p.items[id].interval, 60, '60-day interval');
      assert.strictEqual(p.items[id].due, due60, 'due in 60 days');
    });
    assert.strictEqual(p.resume, undefined, 'no resume entry is left behind');
    console.log('OK  mark lesson known: n lessons, 60 days, no resume');
  }

  // Changing the n x 12 batch size mid-lesson keeps the current progress.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    async function gradeCurrent(ok) {
      await wait(5);
      els['pm-reveal'].dispatch('click');
      els['pm-continue'].dispatch('click');
      await wait(5);
      els['pm-reveal'].dispatch('click');
      (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
      await wait(5);
    }
    await gradeCurrent(true);
    await gradeCurrent(true);
    const results = JSON.stringify(win.Pimsleur.session().results);
    els['pm-settings-open'].dispatch('click');
    els['pm-batch'].value = '3';
    els['pm-batch'].dispatch('change');
    els['pm-settings-close'].dispatch('click');
    await wait(5);
    assert.strictEqual(win.Pimsleur.session().pos, 2, 'position survives the change');
    assert.ok(els['pm-counter'].textContent.startsWith('Mục 3/12'), 'still on the same queue: ' + els['pm-counter'].textContent);
    els['pm-quit'].dispatch('click');
    assert.ok(els['pm-home-sub'].textContent.startsWith('36 mục'), 'home reflects the new batch: ' + els['pm-home-sub'].textContent);
    assert.ok(els['pm-start'].textContent.includes('Học tiếp') && els['pm-start'].textContent.includes('/12'),
      'resume keeps the in-progress queue: ' + els['pm-start'].textContent);
    els['pm-start'].dispatch('click');
    await wait(10);
    assert.strictEqual(win.Pimsleur.session().queue.length, 12, 'resumed queue is the one in progress');
    assert.strictEqual(win.Pimsleur.session().pos, 2, 'resumed at the same position');
    assert.strictEqual(JSON.stringify(win.Pimsleur.session().results), results, 'graded results preserved');
    console.log('OK  changing n x 12 mid-lesson keeps progress');
  }

  // 80% gate after resume + review items do not skew the new-lesson score.
  {
    async function gradeCurrent(win, els, ok) {
      await wait(5);
      els['pm-reveal'].dispatch('click');
      els['pm-continue'].dispatch('click'); // no-op unless at the word answer
      await wait(5);
      els['pm-reveal'].dispatch('click');   // no-op unless still in silence
      (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
      await wait(5);
    }
    async function driveLesson(win, els, decide) {
      for (let guard = 0; guard < 90 && els['pm-done'].classList.contains('hidden'); guard++) {
        const s = win.Pimsleur.session();
        const e = s && s.queue[s.pos];
        if (!e) break;
        const first = !Object.prototype.hasOwnProperty.call(s.results, e.item.id);
        await gradeCurrent(win, els, decide(e, first));
      }
      assert.ok(!els['pm-done'].classList.contains('hidden'), 'lesson finished');
    }
    async function resumedLesson() {
      const { win, els } = buildSandbox();
      await wait(80);
      for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
      els['pm-safety-ok'].dispatch('click');
      els['pm-start'].dispatch('click');
      await wait(10);
      await gradeCurrent(win, els, true);   // item 1 graded
      await wait(5);
      els['pm-reveal'].dispatch('click');   // item 2 word answer
      els['pm-continue'].dispatch('click'); // -> sentence stage
      await wait(5);
      els['pm-quit'].dispatch('click');
      els['pm-start'].dispatch('click');    // resume
      await wait(10);
      assert.strictEqual(win.Pimsleur.session().stage, 1, 'resumed on the sentence stage');
      return { win, els };
    }

    // Below 80%: 1 correct before the quit + 8 of the remaining 11 -> 9/12 = 75%.
    {
      const { win, els } = await resumedLesson();
      let wrong = 0;
      await driveLesson(win, els, (e, first) => (first && wrong++ < 3 ? false : true));
      assert.strictEqual(els['pm-score-num'].textContent, '75', 'resumed score is first-attempt only');
      assert.ok(els['pm-done-title'].textContent.includes('thêm một vòng'), 'gate copy after resume');
      const p = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
      assert.strictEqual(p.unlocked, 0, 'below 80% after resume keeps the next lesson locked');
    }

    // Above 80%: 1 + 9 of 11 -> 10/12 = 83%.
    {
      const { win, els } = await resumedLesson();
      let wrong = 0;
      await driveLesson(win, els, (e, first) => (first && wrong++ < 2 ? false : true));
      assert.strictEqual(els['pm-score-num'].textContent, '83', 'score after resume');
      const p = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
      assert.strictEqual(p.unlocked, 1, '>=80% after resume unlocks the next lesson');
    }

    // Review items never count: all new items right, all 6 reviews wrong.
    {
      const { win, els } = buildSandbox();
      await wait(80);
      for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
      els['pm-safety-ok'].dispatch('click');
      els['pm-start'].dispatch('click');
      await wait(10);
      await driveLesson(win, els, () => true); // lesson 1 at 100%
      const prog = win.Pimsleur.progress();
      Object.keys(prog.items).forEach((id) => { prog.items[id].due = '2000-01-01'; });
      els['pm-home-btn'].dispatch('click');
      await wait(5);
      els['pm-start'].dispatch('click');
      await wait(10);
      assert.strictEqual(win.Pimsleur.session().queue.filter((e) => e.review).length, 6, '6 reviews mixed in');
      await driveLesson(win, els, (e) => !e.review); // new right, reviews wrong
      assert.strictEqual(els['pm-score-num'].textContent, '100', 'reviews are excluded from accuracy');
      const p = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
      assert.strictEqual(p.unlocked, 2, 'review mistakes do not lock the next lesson');
    }
    console.log('OK  80% gate after resume + reviews excluded from the score');
  }

  // Resume: quitting mid item (sentence stage, partially graded queue) must
  // restore the same queue, position, stage and results.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    async function finishItem(ok) {
      await wait(5);
      els['pm-reveal'].dispatch('click');
      els['pm-continue'].dispatch('click');
      await wait(5);
      els['pm-reveal'].dispatch('click');
      (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
    }
    await finishItem(true); // item 1 graded
    await wait(5);
    els['pm-reveal'].dispatch('click');    // item 2, word answer
    els['pm-continue'].dispatch('click');  // -> sentence stage
    await wait(5);
    const s0 = win.Pimsleur.session();
    const before = {
      queue: s0.queue.map((e) => e.item.id),
      pos: s0.pos,
      stage: s0.stage,
      results: JSON.stringify(s0.results),
    };
    assert.strictEqual(before.stage, 1, 'quit from the sentence stage');
    els['pm-quit'].dispatch('click');
    assert.ok(els['pm-start'].textContent.includes('Học tiếp'), 'resume offered: ' + els['pm-start'].textContent);
    els['pm-start'].dispatch('click');
    await wait(10);
    const s1 = win.Pimsleur.session();
    assert.deepStrictEqual(s1.queue.map((e) => e.item.id), before.queue, 'same queue');
    assert.strictEqual(s1.pos, before.pos, 'same position');
    assert.strictEqual(s1.stage, 1, 'sentence stage restored');
    assert.strictEqual(JSON.stringify(s1.results), before.results, 'results restored');
    assert.strictEqual(els['pm-cue'].textContent, s1.queue[s1.pos].item.h, 'sentence cue shown after resume');
    console.log('OK  resume restores queue, position, stage and results');
  }

  // Web-fallback chain: jumping to another track mid-sequence must cancel the
  // old chain, even when its in-flight TTS promise resolves afterwards.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    const pending = [];
    const speaks = [];
    win.TTS.speak = (t, l) => {
      speaks.push(t);
      return new Promise((r) => pending.push(() => r({ ok: true })));
    };
    win.TTS.cancel = () => {};
    els['pm-listen'].dispatch('click'); // web fallback: no native audio bridge
    await wait(5);
    assert.strictEqual(pending.length, 1, 'chain speaks step 0');
    const oldTarget = win.Pimsleur.session().queue[0].item.we;
    const countTarget = () => speaks.filter((x) => x === oldTarget).length;
    pending[0]();
    await wait(950); // the 900ms gap schedules the next step
    assert.strictEqual(pending.length, 2, 'chain speaks step 1');
    const targetBefore = countTarget();
    els['pm-listen-next'].dispatch('click'); // jump: token invalidated
    await wait(5);
    assert.strictEqual(pending.length, 3, 'new chain starts for the new track');
    pending[1](); // stale promise from the old chain resolves late
    await wait(1100); // long enough for the old chain to speak again if unguarded
    assert.strictEqual(countTarget(), targetBefore, 'stale chain plays no further audio');
    console.log('OK  web-fallback chain is cancelled by the token on jump');
  }

  // Sleep timer: when the deadline passes mid-chain, the chain stops, the
  // playback state pauses and the user is told, with no further audio.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    const pending = [];
    win.TTS.speak = () => new Promise((r) => pending.push(() => r({ ok: true })));
    win.TTS.cancel = () => {};
    const realNow = win.Date.now;
    els['pm-listen'].dispatch('click'); // chain starts, no deadline yet
    await wait(5);
    assert.strictEqual(pending.length, 1, 'chain speaks step 0');
    // Arm a 10 minute sleep timer, then fast-forward the clock past it.
    els['pm-listen-sleep'].value = '10';
    els['pm-listen-sleep'].dispatch('change');
    pending[0](); // schedules the next step in 900ms
    win.Date.now = () => realNow() + 11 * 60000;
    try {
      await wait(950); // next step runs and must notice the expired deadline
    } finally {
      win.Date.now = realNow;
    }
    assert.strictEqual(win.Pimsleur.listenPhase(), 'paused', 'deadline pauses playback');
    assert.ok(els['pm-toast'].textContent.includes('hẹn giờ tắt'), 'user is told: ' + els['pm-toast'].textContent);
    assert.strictEqual(pending.length, 1, 'no further audio from the chain');
    await wait(500);
    assert.strictEqual(pending.length, 1, 'still silent after the pause');
    console.log('OK  sleep timer cuts the chain and pauses');
  }

  // Native queue auto-advance while the listening screen is open: the deck
  // must follow the index the native service reports, not stay on the first.
  {
    const native = { handler: null };
    const { win, els } = buildSandbox((w) => {
      w.TTS.audio = {
        available: () => true,
        onState: (fn) => { native.handler = fn; },
        startQueue: (payload) => { native.payload = payload; return Promise.resolve({ ok: true }); },
        ensureNotificationPermission: () => {},
        pause: () => {}, resume: () => {}, stop: () => {}, seek: () => {}, updateConfig: () => {}
      };
    });
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-listen'].dispatch('click');
    await wait(10);
    assert.strictEqual(win.Pimsleur.listenPhase(), 'playing', 'native listening starts');
    assert.strictEqual(native.payload.config.targetRepeat, 3, 'native repeat = configured answer reads');
    assert.strictEqual(native.payload.config.primaryRepeat, 1, 'native reads the meaning as configured');
    assert.strictEqual(native.payload.config.order, 'target_first', 'default order: answer first');
    assert.strictEqual(native.payload.config.readingPlan, 'T:1,T:0.75,T:0.55,B:1;800;1400',
      'native gets the exact reading plan');
    assert.ok(native.handler, 'onState handler registered');
    const second = win.Pimsleur.session().queue[1].item;
    native.handler({ status: 'playing', index: 1, total: 12 });
    assert.strictEqual(els['pm-listen-word'].textContent, second.we || second.s, 'deck follows the native index');
    assert.strictEqual(els['pm-listen-ex-target'].textContent, second.s, 'example follows too');
    assert.ok(/^Mục \d+\/12$/.test(els['pm-listen-counter'].textContent),
      'item counter only in listening: ' + els['pm-listen-counter'].textContent);
    // A late state after the screen closed must not repaint it.
    els['pm-listen-close'].dispatch('click');
    native.handler({ status: 'playing', index: 5, total: 12 });
    assert.strictEqual(els['pm-listen-word'].textContent, '', 'closed screen ignores late native state');
    console.log('OK  native queue auto-advance refreshes the listening deck');
  }

  // Sub-flows (listening, settings) are explicit state machines too.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');

    // Settings modal: closed <-> open only.
    assert.ok(win.Pimsleur.settingsCanGo('closed', 'open') && win.Pimsleur.settingsCanGo('open', 'closed'));
    assert.ok(!win.Pimsleur.settingsCanGo('open', 'open'), 'settings cannot open twice');
    els['pm-settings-open'].dispatch('click');
    assert.strictEqual(win.Pimsleur.settingsPhase(), 'open', 'settings opens');
    els['pm-settings-open'].dispatch('click');
    assert.strictEqual(win.Pimsleur.settingsPhase(), 'open', 'double open is a no-op');
    els['pm-settings-close'].dispatch('click');
    assert.strictEqual(win.Pimsleur.settingsPhase(), 'closed', 'settings closes');
    els['pm-settings-close'].dispatch('click');
    assert.strictEqual(win.Pimsleur.settingsPhase(), 'closed', 'double close is a no-op');

    // Listening playback: idle -> playing <-> paused -> idle.
    assert.ok(win.Pimsleur.listenCanGo('idle', 'playing'));
    assert.ok(win.Pimsleur.listenCanGo('playing', 'paused') && win.Pimsleur.listenCanGo('paused', 'playing'));
    assert.ok(win.Pimsleur.listenCanGo('playing', 'idle') && win.Pimsleur.listenCanGo('paused', 'idle'));
    assert.ok(!win.Pimsleur.listenCanGo('idle', 'paused'), 'cannot pause what never started');
    assert.ok(!win.Pimsleur.listenCanGo('idle', 'idle'));
    els['pm-listen'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenPhase(), 'playing', 'listening starts playing');
    els['pm-listen-toggle'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenPhase(), 'paused', 'toggle pauses');
    els['pm-listen-toggle'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenPhase(), 'playing', 'toggle resumes');
    // Opening settings pauses; closing resumes the same state machine.
    els['pm-settings-open'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenPhase(), 'paused', 'settings pauses listening');
    els['pm-settings-close'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenPhase(), 'playing', 'closing settings resumes listening');
    els['pm-listen-close'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenPhase(), 'idle', 'closing listening stops it');

    // A second open used to repoint the return target at home (the lesson is
    // hidden while settings is shown), so closing landed on the wrong screen.
    els['pm-start'].dispatch('click');
    await wait(10);
    els['pm-settings-open'].dispatch('click');
    els['pm-settings-open'].dispatch('click'); // illegal open -> open
    els['pm-settings-close'].dispatch('click');
    assert.ok(!els['pm-step'].classList.contains('hidden'), 'double open still returns to the lesson');
    assert.ok(els['pm-home'].classList.contains('hidden'), 'double open does not fall back to home');
    console.log('OK  listening + settings sub-flows reject illegal transitions');
  }

  // Explicit flow state machine: only legal transitions move the phase.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    const canGo = win.Pimsleur.canGo;
    assert.ok(canGo('cue', 'silence') && canGo('silence', 'answer') && canGo('answer', 'cue'),
      'forward path cue -> silence -> answer -> cue is legal');
    assert.ok(!canGo('answer', 'silence'), 'cannot go back to silence');
    assert.ok(!canGo('cue', 'answer'), 'cannot skip silence');
    assert.ok(!canGo('home', 'silence') && !canGo('done', 'answer'),
      'home/done cannot enter a lesson phase');

    els['pm-safety-ok'].dispatch('click');
    let reads = 0;
    win.TTS.speak = () => { reads++; return Promise.resolve({ ok: true }); };
    els['pm-start'].dispatch('click');
    await wait(10);
    const before = reads;
    els['pm-reveal'].dispatch('click');
    els['pm-reveal'].dispatch('click'); // illegal answer -> answer: ignored
    await wait(1500);
    assert.strictEqual(reads - before, 3, 'double reveal reads once (3 passes), got ' + (reads - before));
    console.log('OK  explicit flow state machine rejects illegal transitions');
  }

  // Keyboard users: the cue is a button, so Enter and Space must replay it.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    const spoken = [];
    win.TTS.speak = (t, l) => { spoken.push(t); return Promise.resolve({ ok: true }); };
    els['pm-start'].dispatch('click');
    await wait(10);
    const cue = els['pm-cue'].textContent;
    const before = spoken.length;
    els['pm-cue'].dispatch('keydown', { key: 'Enter' });
    await wait(5);
    assert.strictEqual(spoken.length, before + 1, 'Enter replays the cue');
    assert.strictEqual(spoken[spoken.length - 1], cue, 'replays the visible cue');
    els['pm-cue'].dispatch('keydown', { key: ' ' });
    await wait(5);
    assert.strictEqual(spoken.length, before + 2, 'Space replays the cue');
    els['pm-cue'].dispatch('keydown', { key: 'a' });
    await wait(5);
    assert.strictEqual(spoken.length, before + 2, 'other keys do nothing');
    console.log('OK  cue is keyboard accessible (Enter / Space)');
  }

  // Stale audio callbacks: a superseded TTS completion must never start the
  // countdown (or reveal) for the item that is now on screen.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    const pending = [];
    win.TTS.speak = () => new Promise((r) => pending.push(() => r({ ok: true })));
    els['pm-start'].dispatch('click');
    await wait(10);
    assert.strictEqual(pending.length, 1, 'first cue speaks');
    els['pm-settings-open'].dispatch('click');
    els['pm-settings-close'].dispatch('click'); // re-render the same item
    await wait(10);
    assert.strictEqual(pending.length, 2, 'cue speaks again after returning');
    pending[0](); // late completion of the superseded call
    await wait(30);
    assert.ok(els['pm-silence'].classList.contains('hidden'), 'stale cue completion does not start the countdown');
    pending[1]();
    await wait(30);
    assert.ok(!els['pm-silence'].classList.contains('hidden'), 'current cue completion starts the countdown');
    console.log('OK  stale TTS completion ignored (no display/audio desync)');
  }

  // SRS schedule: 1 -> 3 -> 7 -> ... capped at 180 days; ease moves per grade.
  {
    const { win } = buildSandbox();
    await wait(80);
    const nextSrs = win.Pimsleur.nextSrs;
    assert.ok(nextSrs, 'SRS step exposed');
    // Real chain of successes from scratch.
    let rec = null;
    const chain = [];
    for (let i = 0; i < 40; i++) { rec = nextSrs(rec, 'right'); chain.push(rec.interval); }
    assert.deepStrictEqual(chain.slice(0, 3), [1, 3, 7], 'expanding 1/3/7: ' + chain.slice(0, 5).join('/'));
    for (let i = 1; i < chain.length; i++) assert.ok(chain[i] >= chain[i - 1], 'never shrinks');
    assert.strictEqual(Math.max(...chain), 180, 'capped at 180 days');
    assert.strictEqual(chain[chain.length - 1], 180, 'stays at the cap');
    // Ease: +0.05 capped at 2.8 on a good answer.
    assert.strictEqual(nextSrs({ ease: 2.75, interval: 100, reps: 5 }, 'right').ease, 2.8, 'ease cap 2.8');
    // 'Gần đúng' (hard): ease -0.05 with a 1.3 floor, interval x1.2 capped at 60.
    assert.strictEqual(nextSrs({ ease: 1.32, interval: 50, reps: 2 }, 'hard').ease, 1.3, 'hard ease floor');
    assert.strictEqual(nextSrs({ ease: 2.3, interval: 100, reps: 2 }, 'hard').interval, 60, 'hard interval cap');
    // 'Chưa được' (again): ease -0.2 with a 1.3 floor, interval reset, reps reset.
    const again = nextSrs({ ease: 1.4, interval: 100, reps: 9 }, 'again');
    assert.strictEqual(again.ease, 1.3, 'again ease floor');
    assert.strictEqual(again.interval, 1, 'again resets the interval');
    assert.strictEqual(again.reps, 0, 'again resets reps');
    assert.strictEqual(again.correct, false, 'again is not a success');
    // First ever success.
    assert.strictEqual(nextSrs(null, 'right').interval, 1, 'first success = 1 day');
    console.log('OK  SRS 1/3/7 -> 180 cap + ease floors/caps');
  }

  // Voice variety: stable per word, spread across world accents.
  const vl = win.Pimsleur.voiceLang;
  assert.strictEqual(vl({ id: 'WORD_A' }, 'en'), vl({ id: 'WORD_A' }, 'en'), 'voice stable for a word');
  const accents = new Set();
  for (let i = 0; i < 60; i++) accents.add(vl({ id: 'WORD_' + i }, 'en'));
  assert.ok(accents.size >= 5, 'accents spread across words: ' + accents.size);
  assert.ok(/^en-[A-Z]{2}$/.test(vl({ id: 'WORD_1' }, 'en')), 'locale-tagged voice');
  assert.strictEqual(vl({ id: 'WORD_1' }, 'ja'), 'ja', 'single-voice languages unchanged');
  console.log('OK  per-word world voices (' + accents.size + ' accents over 60 words)');

  await batchTests();

  // Skip item: marks known (60 days), counts as correct in the score.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    async function gradeCurrent(ok) {
      await wait(5);
      els['pm-reveal'].dispatch('click');
      els['pm-continue'].dispatch('click');
      await wait(5);
      els['pm-reveal'].dispatch('click');
      (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
      await wait(5);
    }
    const id0 = win.Pimsleur.session().queue[0].item.id;
    els['pm-reveal'].dispatch('click');
    els['pm-continue'].dispatch('click');
    await wait(5);
    els['pm-reveal'].dispatch('click');
    els['pm-skip'].dispatch('click');
    const rec = win.Pimsleur.progress().items[id0];
    assert.strictEqual(rec.interval, 60, 'skip schedules 60 days');
    assert.strictEqual(rec.reps, 3, 'skip marks it as well known');
    assert.strictEqual(rec.ease, 2.5);
    const d = new Date(); d.setDate(d.getDate() + 60);
    const due60 = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    assert.strictEqual(rec.due, due60, 'skip is due in 60 days');
    assert.strictEqual(win.Pimsleur.session().results[id0], true, 'skip counts as correct');
    assert.ok(els['pm-counter'].textContent.startsWith('Mục 2/'), 'skip advances');
    for (let g = 0; g < 30 && els['pm-done'].classList.contains('hidden'); g++) {
      const cur = win.Pimsleur.session();
      if (!cur || !cur.queue[cur.pos]) break;
      await gradeCurrent(true);
    }
    assert.strictEqual(els['pm-score-num'].textContent, '100', 'skipped item is part of the 100%');
    console.log('OK  skip marks known (60 days) and counts as correct');
  }

  // Review item SRS: a wrong review is re-asked once, but the retry must not
  // apply the SRS update a second time.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    async function gradeCurrent(ok) {
      await wait(5);
      els['pm-reveal'].dispatch('click');
      els['pm-continue'].dispatch('click');
      await wait(5);
      els['pm-reveal'].dispatch('click');
      (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
      await wait(5);
    }
    for (let g = 0; g < 30 && els['pm-done'].classList.contains('hidden'); g++) {
      const cur = win.Pimsleur.session();
      if (!cur || !cur.queue[cur.pos]) break;
      await gradeCurrent(true);
    }
    assert.ok(!els['pm-done'].classList.contains('hidden'), 'lesson 1 finished');
    // Age every item so the next lesson mixes reviews in.
    const prog = win.Pimsleur.progress();
    Object.keys(prog.items).forEach((id) => { prog.items[id].due = '2000-01-01'; });
    els['pm-home-btn'].dispatch('click');
    await wait(5);
    els['pm-start'].dispatch('click');
    await wait(10);
    const reviewEntry = win.Pimsleur.session().queue.find((e) => e.review);
    assert.ok(reviewEntry, 'a review item is in the queue');
    const reviewId = reviewEntry.item.id;
    let afterWrong = null, afterRetry = null;
    for (let g = 0; g < 80 && !afterRetry; g++) {
      const s = win.Pimsleur.session();
      const e = s && s.queue[s.pos];
      if (!e) break;
      const wrong = e.review && !e.retry && e.item.id === reviewId && !afterWrong;
      await gradeCurrent(!wrong);
      const snap = JSON.parse(JSON.stringify(win.Pimsleur.progress().items[reviewId]));
      if (wrong) afterWrong = snap;
      if (e.retry && e.item.id === reviewId) afterRetry = snap;
    }
    assert.ok(afterWrong && afterRetry, 'wrong review then retry');
    assert.strictEqual(afterWrong.correct, false, 'wrong review recorded');
    assert.deepStrictEqual(afterRetry, afterWrong, 'retry does not re-apply the SRS update');
    console.log('OK  review SRS applied once (wrong + requeue retry)');
  }

  // Mark known must not overwrite an item missed today (it must return soon).
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    async function gradeCurrent(ok) {
      await wait(5);
      els['pm-reveal'].dispatch('click');
      els['pm-continue'].dispatch('click');
      await wait(5);
      els['pm-reveal'].dispatch('click');
      (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
      await wait(5);
    }
    const id0 = win.Pimsleur.session().queue[0].item.id;
    await gradeCurrent(false); // failed today
    els['pm-quit'].dispatch('click');
    assert.strictEqual(win.Pimsleur.progress().items[id0].correct, false, 'failure persisted');
    const other = win.Pimsleur.session().lessonIds.find((id) => id !== id0);
    els['pm-known'].dispatch('click');
    els['pm-known'].dispatch('click');
    const p = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
    assert.strictEqual(p.items[id0].correct, false, 'mark known keeps the failure');
    assert.strictEqual(p.items[id0].interval, 1, 'failed item keeps its short interval');
    assert.strictEqual(p.items[other].interval, 60, 'other items are scheduled 60 days');
    assert.strictEqual(p.unlocked, 1, 'lesson still unlocks');
    console.log('OK  mark known preserves an item missed today');
  }

  // finish() records lessons[] on repeat: a failed attempt, then a pass.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    async function drive(decide) {
      for (let g = 0; g < 40 && els['pm-done'].classList.contains('hidden'); g++) {
        const s = win.Pimsleur.session();
        const e = s && s.queue[s.pos];
        if (!e) break;
        const first = !Object.prototype.hasOwnProperty.call(s.results, e.item.id);
        await wait(5);
        els['pm-reveal'].dispatch('click');
        els['pm-continue'].dispatch('click');
        await wait(5);
        els['pm-reveal'].dispatch('click');
        (decide(e, first) ? els['pm-right'] : els['pm-wrong']).dispatch('click');
        await wait(5);
      }
      assert.ok(!els['pm-done'].classList.contains('hidden'), 'lesson finished');
    }
    let wrong = 0;
    await drive((e, first) => (first && wrong++ < 4 ? false : true)); // 8/12
    let p = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
    assert.strictEqual(p.unlocked, 0, 'failed attempt does not unlock');
    assert.ok(p.lessons[0], 'failed attempt has a lesson record');
    assert.ok(Math.abs(p.lessons[0].acc - 8 / 12) < 1e-9, 'failed attempt accuracy: ' + p.lessons[0].acc);
    els['pm-again'].dispatch('click'); // repeat the same lesson
    await wait(10);
    await drive(() => true);
    p = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
    assert.strictEqual(p.lessons[0].acc, 1, 'repeat overwrites the lesson record');
    assert.strictEqual(p.unlocked, 1, 'repeat unlocks exactly one lesson');
    console.log('OK  lessons[] recorded on a failed attempt and updated on repeat');
  }

  // Read-aloud path: muted and TTS-error still enter silence, and a hung
  // engine is rescued by the fallback instead of blocking forever.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    let calls = 0;
    win.TTS.speak = () => { calls++; return Promise.resolve({ ok: true }); };
    win.localStorage.setItem('dict_pimsleur_muted', '1');
    els['pm-start'].dispatch('click');
    await wait(20);
    assert.strictEqual(calls, 0, 'muted never calls TTS');
    assert.ok(!els['pm-silence'].classList.contains('hidden'), 'muted enters silence');
    els['pm-quit'].dispatch('click');
    win.localStorage.removeItem('dict_pimsleur_muted');
    win.TTS.speak = () => Promise.reject(new Error('engine down'));
    els['pm-start'].dispatch('click');
    await wait(20);
    assert.ok(!els['pm-silence'].classList.contains('hidden'), 'TTS error still enters silence');
    els['pm-quit'].dispatch('click');
    win.TTS.speak = () => new Promise(() => {}); // engine never answers
    els['pm-start'].dispatch('click');
    await wait(100);
    assert.ok(els['pm-silence'].classList.contains('hidden'), 'does not enter silence before the fallback');
    await wait(2500);
    assert.ok(!els['pm-silence'].classList.contains('hidden'), 'fallback enters silence after 2.4s');
    console.log('OK  muted / TTS error / hung engine all reach silence');
  }

  // Switching language mid-session keeps the previous language's progress.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    const untilHome = async () => {
      for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
      assert.ok(!els['pm-home'].classList.contains('hidden'), 'home visible');
    };
    await untilHome();
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    async function gradeCurrent(ok) {
      await wait(5);
      els['pm-reveal'].dispatch('click');
      els['pm-continue'].dispatch('click');
      await wait(5);
      els['pm-reveal'].dispatch('click');
      (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
      await wait(5);
    }
    await gradeCurrent(true);
    await gradeCurrent(true);
    await wait(50); // let the store writes settle
    const enStore = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
    assert.ok(enStore.items, 'vi/en store exists');
    assert.strictEqual(Object.keys(enStore.items).length, 2, 'vi/en progress saved');
    // Switch the target language away.
    els['pm-settings-open'].dispatch('click');
    els['pm-target'].value = 'ja';
    els['pm-target'].dispatch('change');
    await untilHome();
    const jaStore = await win.SrsStore.get('dict_pimsleur_v1_vi_ja');
    assert.strictEqual(Object.keys(jaStore.items || {}).length, 0, 'the new pair starts empty');
    // Switch back: the old progress and the resume position must survive.
    els['pm-settings-open'].dispatch('click');
    els['pm-target'].value = 'en';
    els['pm-target'].dispatch('change');
    await untilHome();
    const enAgain = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
    assert.ok(enAgain.items, 'vi/en store still exists');
    assert.strictEqual(Object.keys(enAgain.items).length, 2, 'vi/en progress intact');
    assert.ok(els['pm-start'].textContent.includes('Học tiếp'), 'resume offered: ' + els['pm-start'].textContent);
    els['pm-start'].dispatch('click');
    await wait(10);
    assert.ok(els['pm-counter'].textContent.startsWith('Mục 3/'), 'resumed at item 3: ' + els['pm-counter'].textContent);
    console.log('OK  language switch keeps the previous pair progress');
  }

  // A mic transcript that arrives after the item changed must be ignored.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    async function gradeCurrent(ok) {
      await wait(5);
      els['pm-reveal'].dispatch('click');
      els['pm-continue'].dispatch('click');
      await wait(5);
      els['pm-reveal'].dispatch('click');
      (ok ? els['pm-right'] : els['pm-wrong']).dispatch('click');
      await wait(5);
    }
    let micCb = null;
    win.MicAsr = { supported: true, start: (input, lang, cb) => { micCb = cb; }, stop: () => {} };
    els['pm-mic'].dispatch('click');
    assert.ok(micCb, 'recognizer started');
    // Layer 1: the mic token. Revealing stops the recognizer and invalidates
    // its callback even though the item and stage are unchanged.
    els['pm-reveal'].dispatch('click');
    const word = win.Pimsleur.session().queue[0].item.we;
    els['pm-mic-note'].textContent = '';
    micCb({ final: word });
    await wait(10);
    assert.strictEqual(els['pm-mic-note'].textContent, '', 'late transcript after reveal ignored');
    // Layer 2: the item identity. Record at the sentence answer, then grade:
    // no reveal happens afterwards, so the token is NOT bumped and only the
    // item guard can reject the late transcript.
    els['pm-continue'].dispatch('click');
    await wait(5);
    els['pm-reveal'].dispatch('click');
    await wait(5);
    els['pm-mic'].dispatch('click');
    assert.ok(micCb, 'second recognizer started');
    const micCb2 = micCb;
    els['pm-right'].dispatch('click');
    await wait(5);
    const st = win.Pimsleur.session();
    const q = st.queue[st.pos];
    const expected = st.stage === 0 ? q.item.we : q.item.s;
    assert.strictEqual(els['pm-mic-note'].textContent, '', 'note cleared for the new item');
    micCb2({ final: expected });
    await wait(10);
    assert.strictEqual(els['pm-mic-note'].textContent, '', 'late transcript ignored after the item changed');
    console.log('OK  late mic transcripts ignored (token + item guards)');
  }

  // Advancing during silence is ignored and never leaks the previous answer.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(10);
    assert.ok(!els['pm-silence'].classList.contains('hidden'), 'in silence');
    const cue = els['pm-cue'].textContent;
    els['pm-skip'].dispatch('click');     // would mark known and advance
    els['pm-right'].dispatch('click');    // would grade
    els['pm-continue'].dispatch('click'); // would jump to the sentence
    await wait(10);
    assert.ok(els['pm-answer'].classList.contains('hidden'), 'answer still hidden');
    assert.ok(els['pm-counter'].textContent.startsWith('Mục 1/'), 'still on the same item');
    assert.strictEqual(els['pm-cue'].textContent, cue, 'cue unchanged');
    await wait(3300); // the silence timer fires naturally
    assert.ok(!els['pm-answer'].classList.contains('hidden'), 'silence reveals the current answer');
    assert.strictEqual(els['pm-answer-text'].textContent, win.Pimsleur.session().queue[0].item.we,
      'revealed answer belongs to the current item');
    console.log('OK  actions during silence are ignored; reveal stays on the current item');
  }

  // Switching language while the mic is recording: stop it, drop its result.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    let micCb = null, stopped = 0;
    win.MicAsr = { supported: true, start: (input, lang, cb) => { micCb = cb; }, stop: () => { stopped++; } };
    els['pm-mic'].dispatch('click');
    assert.ok(micCb, 'recognizer started');
    els['pm-settings-open'].dispatch('click');
    els['pm-target'].value = 'ja';
    els['pm-target'].dispatch('change');
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    assert.strictEqual(stopped, 1, 'recognizer stopped on language switch');
    const st = win.Pimsleur.session();
    const q = st.queue[st.pos];
    const expected = st.stage === 0 ? q.item.we : q.item.s;
    els['pm-mic-note'].textContent = '';
    micCb({ final: expected }); // the recognizer's late result
    await wait(10);
    assert.strictEqual(els['pm-mic-note'].textContent, '', 'stale transcript ignored after the switch');
    console.log('OK  language switch stops the mic and drops its transcript');
  }

  // Changing the listening speed mid-chain restarts the chain at the new speed.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    const pending = [];
    let cancels = 0;
    win.TTS.speak = (t, l, o) => {
      const rec = { t, speed: o && o.speed };
      pending.push(rec);
      return new Promise((r) => { rec.resolve = () => r({ ok: true }); });
    };
    win.TTS.cancel = () => { cancels++; };
    els['pm-listen'].dispatch('click');
    await wait(5);
    assert.strictEqual(pending.length, 1, 'chain speaks step 0');
    pending[0].resolve();
    await wait(950);
    assert.strictEqual(pending.length, 2, 'chain speaks step 1');
    assert.strictEqual(pending[1].speed, 0.75, 'the second read is slower');
    els['pm-listen-speed'].value = '0.85';
    els['pm-listen-speed'].dispatch('change');
    await wait(5);
    assert.strictEqual(pending.length, 3, 'chain restarted immediately');
    assert.strictEqual(pending[2].speed, 0.85, 'the new speed applies');
    assert.ok(cancels >= 1, 'the old utterance was cancelled');
    pending[1].resolve(); // in-flight utterance of the old chain
    await wait(1100);
    assert.strictEqual(pending.length, 3, 'old chain speaks no more');
    pending[2].resolve();
    await wait(950);
    assert.strictEqual(pending.length, 4, 'new chain continues');
    assert.ok(Math.abs(pending[3].speed - 0.85 * 0.75) < 1e-9, 'repeats stay slower at the new speed');
    console.log('OK  speed change restarts the chain at the new speed');
  }

  // Switching language on the listening screen must stop the native queue.
  {
    const native = { starts: 0, stops: 0 };
    const { win, els } = buildSandbox((w) => {
      w.TTS.audio = {
        available: () => true,
        onState: () => {},
        startQueue: (payload) => { native.starts++; native.payload = payload; return Promise.resolve({ ok: true }); },
        ensureNotificationPermission: () => {},
        pause: () => {}, resume: () => {}, seek: () => {}, updateConfig: () => {},
        stop: () => { native.stops++; }
      };
    });
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-listen'].dispatch('click');
    await wait(5);
    assert.strictEqual(native.starts, 1, 'native queue started');
    const firstTrack = native.payload.tracks[0];
    assert.strictEqual(firstTrack.standardLang, 'en-US', 'native track carries the standard voice');
    assert.ok(/^en-/.test(firstTrack.targetLang), 'native track carries a world accent: ' + firstTrack.targetLang);
    els['pm-settings-open'].dispatch('click');
    els['pm-target'].value = 'ja';
    els['pm-target'].dispatch('change');
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    assert.strictEqual(native.stops, 1, 'native queue stopped on language switch');
    assert.strictEqual(win.Pimsleur.listenPhase(), 'idle', 'listening state reset');
    console.log('OK  language switch on the listening screen stops the native queue');
  }

  // Block next/prev swaps to the next/previous sitting immediately, no confirm.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    await win.Pimsleur.boot();
    els['pm-listen'].dispatch('click');
    await wait(5);
    assert.strictEqual(els['pm-listen-toggle'].dataset.icon, 'pause', 'playing shows the pause icon');
    assert.strictEqual(els['pm-listen-toggle'].attrs['aria-label'], 'Tạm dừng', 'pause label');
    els['pm-listen-toggle'].dispatch('click');
    assert.strictEqual(els['pm-listen-toggle'].dataset.icon, 'play', 'paused shows the play icon');
    assert.strictEqual(els['pm-listen-toggle'].attrs['aria-label'], 'Phát', 'play label');
    els['pm-listen-toggle'].dispatch('click');
    assert.strictEqual(els['pm-listen-toggle'].dataset.icon, 'pause', 'resumed shows the pause icon');
    const deck = () => els['pm-listen-word'].textContent + '|' + els['pm-listen-meaning'].textContent;
    const firstDeck = deck();
    const queueLen = win.Pimsleur.session().queue.length;
    const posBefore = win.Pimsleur.session().pos;
    assert.strictEqual(els['pm-listen-block-prev'].disabled, true, 'no previous sitting at the first');
    assert.strictEqual(els['pm-listen-block-next'].disabled, false, 'next sitting available');
    els['pm-listen-block-next'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenIndex(), 0, 'block jump restarts at the sitting start');
    assert.strictEqual(els['pm-listen-block-prev'].disabled, false, 'previous sitting now available');
    const nextDeck = deck();
    assert.notStrictEqual(nextDeck, firstDeck, 'block next shows the next sitting: ' + firstDeck + ' -> ' + nextDeck);
    assert.ok(/^Mục \d+\/12$/.test(els['pm-listen-counter'].textContent),
      'block jump keeps the item counter: ' + els['pm-listen-counter'].textContent);
    assert.strictEqual(win.Pimsleur.session().queue.length, queueLen, 'study session untouched');
    assert.strictEqual(win.Pimsleur.session().pos, posBefore, 'study position untouched');
    els['pm-listen-block-prev'].dispatch('click');
    assert.strictEqual(deck(), firstDeck, 'block prev returns to the first sitting');
    els['pm-listen-next'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenIndex(), 1, 'single next still moves one item');
    els['pm-listen-prev'].dispatch('click');
    assert.strictEqual(win.Pimsleur.listenIndex(), 0, 'single prev still moves one item');
    els['pm-listen-close'].dispatch('click');
    console.log('OK  block next/prev swaps the sitting; single next/prev unchanged');
  }

  // Icon-only controls: inline SVG symbols, words kept in aria-labels.
  {
    const html = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8');
    const iconChecks = [
      ['pm-listen-toggle', 'Phát', 'play'],
      ['pm-listen-prev', 'Câu trước', 'prev'],
      ['pm-listen-next', 'Câu sau', 'next'],
      ['pm-listen-block-prev', 'Bài trước', 'block-prev'],
      ['pm-listen-block-next', 'Bài sau', 'block-next'],
      ['pm-continue', 'Tiếp tục', 'arrow'],
      ['pm-reveal', 'Xem đáp án', 'eye'],
      ['pm-right', 'Nói được', 'check'],
      ['pm-wrong', 'Chưa được', 'x'],
      ['pm-hard', 'Gần đúng', 'approx'],
    ];
    for (const [id, label, icon] of iconChecks) {
      assert.ok(html.includes('id="i-' + icon + '"'), 'symbol i-' + icon + ' defined');
      const from = html.indexOf('id="' + id + '"');
      assert.ok(from > 0, id + ' exists');
      const button = html.slice(from, html.indexOf('</button>', from));
      assert.ok(button.includes('aria-label="' + label + '"'), id + ' keeps the words in aria-label');
      assert.ok(button.includes('<use href="#i-' + icon + '"/>'), id + ' uses the SVG icon i-' + icon);
    }
    console.log('OK  controls are SVG icons with words in aria-labels');
  }

  // Clarity pass: no emoji in the main screens, and the self-assessment
  // buttons say what they mean instead of showing only a symbol.
  {
    const html = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8');
    const start = html.indexOf('<section id="pimsleur-screen"');
    const main = html.slice(start, html.indexOf('</section>', start));
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2699}\u{26A0}\u{FE0F}]/u;
    const found = main.match(emoji);
    assert.strictEqual(found, null, 'no emoji in the main screens: ' + (found && found[0]));
    for (const [id, label] of [['pm-wrong', 'Chưa được'], ['pm-hard', 'Gần đúng'], ['pm-right', 'Nói được']]) {
      const from = html.indexOf('id="' + id + '"');
      const button = html.slice(from, html.indexOf('</button>', from));
      assert.ok(button.includes('<span>' + label + '</span>'), id + ' shows the word, not only the icon');
    }
    assert.ok(/id="pm-advanced" class="hidden"/.test(html), 'advanced reading options start collapsed');
    assert.ok(html.includes('id="pm-advanced-toggle"'), 'advanced toggle exists');
    assert.ok(html.includes('Bạn nói được không?'), 'the grade question is phrased plainly');
    // Every preset speed must exist in the row select, or it renders blank.
    const row0 = html.slice(html.indexOf('id="pm-seq-0-speed"'), html.indexOf('</select>', html.indexOf('id="pm-seq-0-speed"')));
    for (const sp of ['0.55', '0.75', '1', '1.1', '1.25', '1.5']) {
      assert.ok(row0.includes('value="' + sp + '"'), 'speed ' + sp + ' is offered in the editor');
    }
    console.log('OK  main screens use words + SVG icons; advanced options collapsed');
  }

  // Settings: the advanced reading options open and close explicitly, and
  // reopening settings always starts collapsed again.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-settings-open'].dispatch('click');
    assert.ok(els['pm-advanced'].classList.contains('hidden'), 'advanced starts collapsed');
    assert.strictEqual(els['pm-advanced-toggle'].attrs['aria-expanded'], 'false');
    els['pm-advanced-toggle'].dispatch('click');
    assert.ok(!els['pm-advanced'].classList.contains('hidden'), 'advanced opens');
    assert.strictEqual(els['pm-advanced-toggle'].attrs['aria-expanded'], 'true');
    els['pm-advanced-toggle'].dispatch('click');
    assert.ok(els['pm-advanced'].classList.contains('hidden'), 'advanced closes again');
    els['pm-advanced-toggle'].dispatch('click');
    els['pm-settings-close'].dispatch('click');
    els['pm-settings-open'].dispatch('click');
    assert.ok(els['pm-advanced'].classList.contains('hidden'), 'reopening settings starts collapsed');
    els['pm-settings-close'].dispatch('click');
    console.log('OK  advanced reading options are collapsed by default and toggle');
  }

  // Reading settings: presets, editable sequence, live summary, shared speed.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-settings-open'].dispatch('click');
    els['pm-advanced-toggle'].dispatch('click');
    // Default = the app's 3-read method, shown as the exact sequence.
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: EN → EN → EN → VI');
    assert.ok(els['pm-preset-default'].classList.contains('is-on'), 'the 3-read preset is active');
    assert.ok(!els['pm-seq-3'].classList.contains('hidden'), 'four steps shown');
    assert.ok(els['pm-seq-4'].classList.contains('hidden'), 'unused rows hidden');
    assert.strictEqual(els['pm-seq-0-lang'].textContent, 'EN');
    assert.strictEqual(els['pm-seq-3-lang'].textContent, 'VI');
    assert.strictEqual(els['pm-seq-0-speed'].value, '1');
    assert.strictEqual(els['pm-seq-1-speed'].value, '0.75');
    assert.strictEqual(els['pm-seq-3-speed'].value, '1');
    // The reference presets map to the same sequences as the screenshots.
    els['pm-preset-pimsleur'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: VI → EN', 'Pimsleur như ảnh');
    els['pm-preset-understand'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: EN → EN → VI → EN', 'Hiểu như ảnh');
    els['pm-preset-memorize'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: EN → EN → EN → VI → EN → EN', 'Ghi nhớ như ảnh');
    els['pm-preset-fast'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: EN → EN → VI → EN', 'Nghe nhanh như ảnh');
    assert.strictEqual(els['pm-seq-0-speed'].value, '1.1', 'Nghe nhanh giữ tốc độ 1.1');
    // A preset replaces the sequence and updates the summary immediately.
    els['pm-preset-contrast'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: EN → VI → EN → VI');
    assert.ok(els['pm-preset-contrast'].classList.contains('is-on'));
    assert.ok(!els['pm-preset-default'].classList.contains('is-on'), 'only one preset is active');
    // Editing one row: language, speed, reorder, delete, add.
    els['pm-seq-0-lang'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: VI → VI → EN → VI', 'row language toggles');
    els['pm-seq-1-speed'].value = '1.1';
    els['pm-seq-1-speed'].dispatch('change');
    els['pm-seq-0-right'].dispatch('click');
    assert.strictEqual(JSON.parse(win.localStorage.getItem('dict_pimsleur_seq'))[0].speed, 1.1,
      'reorder moved the 1.1 step to the front');
    els['pm-seq-3-del'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: VI → VI → EN', 'delete removes one step');
    els['pm-seq-add'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: VI → VI → EN → VI', 'add appends a step');
    // Deleting stops at the last remaining step: the sequence is never empty.
    for (let k = 0; k < 8; k++) {
      els['pm-seq-0-del'].dispatch('click');
      const kept = JSON.parse(win.localStorage.getItem('dict_pimsleur_seq'));
      assert.ok(kept.length >= 1, 'the sequence is never empty');
    }
    const saved = JSON.parse(win.localStorage.getItem('dict_pimsleur_seq'));
    assert.strictEqual(saved.length, 1, 'one step stays');
    // A base-only sequence is allowed: "chỉ nghe nghĩa".
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: VI');
    assert.strictEqual(saved[0].side, 'base', 'the last step can be a meaning');
    // The study screen tells the truth about a base-only plan.
    els['pm-settings-close'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(20);
    assert.strictEqual(els['pm-hint'].textContent, 'Nghe và hiểu nghĩa');
    els['pm-quit'].dispatch('click');
    // Reset restores the app default and the default gaps.
    els['pm-read-defaults'].dispatch('click');
    assert.strictEqual(els['pm-preview-live'].textContent, 'Bạn sẽ nghe: EN → EN → EN → VI');
    assert.ok(els['pm-preset-default'].classList.contains('is-on'), 'reset returns to the 3-read preset');
    assert.strictEqual(els['pm-gap-read'].value, '800');
    assert.strictEqual(els['pm-gap-item'].value, '1400');
    // One speed preference: both views stay in sync.
    els['pm-speed'].value = '0.85';
    els['pm-speed'].dispatch('change');
    assert.strictEqual(els['pm-listen-speed'].value, '0.85', 'listening follows the settings speed');
    els['pm-listen-speed'].value = '1.15';
    els['pm-listen-speed'].dispatch('change');
    assert.strictEqual(els['pm-speed'].value, '1.15', 'settings follows the listening speed');
    assert.strictEqual(win.localStorage.getItem('dict_pimsleur_speed'), '1.15', 'one stored speed');
    // Gaps are saved.
    els['pm-gap-read'].value = '1000';
    els['pm-gap-read'].dispatch('change');
    assert.strictEqual(win.localStorage.getItem('dict_pimsleur_gap_read'), '1000');
    // The standard voice is remembered per target language.
    els['pm-voice'].value = 'en-GB';
    els['pm-voice'].dispatch('change');
    assert.strictEqual(win.Pimsleur.standardVoiceLang('en'), 'en-GB', 'picked standard voice');
    els['pm-settings-close'].dispatch('click');
    console.log('OK  reading sequence editor: presets, rows, gaps, shared speed');
  }

  // A saved sequence drives the study answer block, not just the preview.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    win.localStorage.setItem('dict_pimsleur_seq', JSON.stringify([
      { side: 'base', speed: 1 }, { side: 'target', speed: 1 }, { side: 'base', speed: 1 }
    ]));
    await win.Pimsleur.boot();
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(20);
    const spoken = [];
    win.TTS.speak = (t, l, o) => { spoken.push({ t, speed: o && o.speed }); return Promise.resolve({ ok: true }); };
    els['pm-reveal'].dispatch('click');
    await wait(2500);
    const item = win.Pimsleur.session().queue[0].item;
    const block = spoken.filter((c) => c.t === item.we || c.t === item.wv);
    assert.deepStrictEqual(block.map((c) => c.t), [item.wv, item.we, item.wv],
      'saved sequence order is what the learner hears');
    els['pm-quit'].dispatch('click');
    console.log('OK  saved reading sequence drives the study answer block');
  }

  // The reading order drives passive listening too.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    assert.strictEqual(win.Pimsleur.nativeOrder(), 'target_first', 'default: answer first in the queue');
    win.localStorage.setItem('dict_pimsleur_read_order', 'primary_first');
    assert.strictEqual(win.Pimsleur.nativeOrder(), 'base_first', 'meaning first when configured');
    await win.Pimsleur.boot();
    els['pm-safety-ok'].dispatch('click');
    const spoken = [];
    win.TTS.speak = (text, lang, opts) => { spoken.push({ text, lang }); return Promise.resolve({ ok: true }); };
    win.TTS.cancel = () => {};
    els['pm-listen'].dispatch('click');
    const item = win.Pimsleur.session().queue[0].item;
    assert.strictEqual(spoken[0].text, item.wv || item.h, 'meaning first when configured');
    assert.strictEqual(spoken[0].lang, 'vi', 'meaning is read in the base language');
    assert.ok(els['pm-listen-meaning'].classList.contains('pm-listen-active'),
      'meaning row highlighted first');
    els['pm-listen-close'].dispatch('click');
    console.log('OK  reading order applies to listening');
  }

  // The reading sequence applies to the example pair too, not just the word.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    win.localStorage.setItem('dict_pimsleur_seq', JSON.stringify([
      { side: 'target', speed: 1 }, { side: 'base', speed: 1 }
    ]));
    win.localStorage.setItem('dict_pimsleur_gap_read', '0');
    win.localStorage.setItem('dict_pimsleur_gap_item', '0');
    await win.Pimsleur.boot();
    els['pm-safety-ok'].dispatch('click');
    const spoken = [];
    win.TTS.speak = (t, l, o) => { spoken.push({ t, l }); return Promise.resolve({ ok: true }); };
    win.TTS.cancel = () => {};
    els['pm-listen'].dispatch('click');
    await wait(150);
    const item = win.Pimsleur.session().queue[0].item;
    assert.deepStrictEqual(spoken.slice(0, 4).map((c) => c.t), [item.we, item.wv, item.s, item.h],
      'word pair then example pair, same sequence: ' + JSON.stringify(spoken.slice(0, 4).map((c) => c.t)));
    els['pm-listen-close'].dispatch('click');
    console.log('OK  reading sequence applies to the example pair');
  }

  // Meaning-only plans skip the example entirely: it is target-language
  // practice, not another meaning to repeat.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    win.localStorage.setItem('dict_pimsleur_seq', JSON.stringify([{ side: 'base', speed: 1 }]));
    win.localStorage.setItem('dict_pimsleur_gap_read', '0');
    win.localStorage.setItem('dict_pimsleur_gap_item', '5000');
    await win.Pimsleur.boot();
    els['pm-safety-ok'].dispatch('click');
    const spoken = [];
    win.TTS.speak = (t, l, o) => { spoken.push({ t, l }); return Promise.resolve({ ok: true }); };
    win.TTS.cancel = () => {};
    els['pm-listen'].dispatch('click');
    await wait(150);
    const item = win.Pimsleur.session().queue[0].item;
    assert.strictEqual(spoken.length, 1,
      'one read per item: ' + JSON.stringify(spoken.map((c) => c.t)));
    assert.strictEqual(spoken[0].t, item.wv, 'the meaning is read');
    assert.ok(!spoken.some((c) => c.t === item.s || c.t === item.h), 'the example is not read');
    els['pm-listen-close'].dispatch('click');
    console.log('OK  meaning-only sequence skips the example');
  }

  // The study screen says what to do, keeps the counter item-only, and only
  // asks for a self-grade after a sentence.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    els['pm-start'].dispatch('click');
    await wait(20);
    assert.ok(els['pm-counter'].textContent.startsWith('Mục 1/'), els['pm-counter'].textContent);
    assert.ok(!els['pm-counter'].textContent.includes('thuộc'), 'no repeated overall progress in the step');
    assert.strictEqual(els['pm-hint'].textContent, 'Nghe và nhắc lại từ');
    assert.strictEqual(els['pm-mic-label'].textContent, 'Nói thử');
    assert.ok(els['pm-grade-q'].classList.contains('hidden'), 'no grade question at the word stage');
    els['pm-reveal'].dispatch('click');
    els['pm-continue'].dispatch('click');
    await wait(20);
    assert.strictEqual(els['pm-hint'].textContent, 'Nghe và nhắc lại câu');
    els['pm-reveal'].dispatch('click');
    assert.ok(!els['pm-grade-q'].classList.contains('hidden'), 'sentence asks: bạn nói được không?');
    els['pm-right'].dispatch('click');
    await wait(20);
    assert.ok(els['pm-counter'].textContent.startsWith('Mục 2/'), 'grade advances to the next item: ' + els['pm-counter'].textContent);
    els['pm-quit'].dispatch('click');
    console.log('OK  study screen guides the learner; grade question only for sentences');
  }

  // The sleep deadline survives pause/play: resuming after it must not extend it.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    const pending = [];
    win.TTS.speak = () => new Promise((r) => pending.push(() => r({ ok: true })));
    win.TTS.cancel = () => {};
    els['pm-listen'].dispatch('click');
    await wait(5);
    els['pm-listen-sleep'].value = '10';
    els['pm-listen-sleep'].dispatch('change'); // deadline = now + 10 min
    els['pm-listen-toggle'].dispatch('click'); // pause
    assert.strictEqual(win.Pimsleur.listenPhase(), 'paused', 'paused');
    const realNow = win.Date.now;
    win.Date.now = () => realNow() + 11 * 60000; // the deadline passes while paused
    try {
      els['pm-listen-toggle'].dispatch('click'); // resume after the deadline
      await wait(10);
      assert.strictEqual(win.Pimsleur.listenPhase(), 'paused', 'the old deadline still cuts playback');
      assert.ok(els['pm-toast'].textContent.includes('hẹn giờ tắt'), 'user is told: ' + els['pm-toast'].textContent);
      const count = pending.length;
      await wait(300);
      assert.strictEqual(pending.length, count, 'no further audio');
    } finally {
      win.Date.now = realNow;
    }
    console.log('OK  sleep deadline survives pause/play');
  }

  // Listening navigation: prev/next wrap around and the deck follows.
  {
    const { win, els } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    win.TTS.speak = () => new Promise(() => {}); // hold the chain in place
    win.TTS.cancel = () => {};
    els['pm-listen'].dispatch('click');
    await wait(5);
    const total = win.Pimsleur.session().queue.length;
    const list = win.Pimsleur.session().queue;
    const deck = () => ({
      word: els['pm-listen-word'].textContent,
      counter: (els['pm-listen-counter'].textContent || '').split(' · ')[0],
      index: list.findIndex((e) => (e.item.we || e.item.s) === els['pm-listen-word'].textContent),
    });
    assert.strictEqual(deck().counter, 'Mục 1/' + total, 'starts on the first item');
    assert.doesNotThrow(() => els['pm-listen-prev'].dispatch('click'), 'prev wraps without error');
    assert.strictEqual(deck().counter, 'Mục ' + total + '/' + total, 'prev from the first wraps to the last');
    assert.strictEqual(deck().index, total - 1, 'deck shows the last item');
    assert.doesNotThrow(() => els['pm-listen-next'].dispatch('click'), 'next wraps without error');
    assert.strictEqual(deck().counter, 'Mục 1/' + total, 'next from the last wraps to the first');
    assert.strictEqual(deck().index, 0, 'deck shows the first item');
    els['pm-listen-next'].dispatch('click');
    assert.strictEqual(deck().counter, 'Mục 2/' + total, 'next moves forward');
    assert.strictEqual(deck().index, 1, 'deck follows next');
    els['pm-listen-prev'].dispatch('click');
    assert.strictEqual(deck().index, 0, 'prev moves back');
    console.log('OK  listening prev/next wrap around and the deck stays in sync');
  }

  // Android back button: leaves settings, listening and a lesson in order.
  {
    const { win, els, listeners } = buildSandbox();
    await wait(80);
    for (let i = 0; i < 150 && els['pm-home'].classList.contains('hidden'); i++) await wait(20);
    els['pm-safety-ok'].dispatch('click');
    const back = () => (listeners.backbutton || []).forEach((f) => f({}));
    assert.ok((listeners.backbutton || []).length === 1, 'back handler registered');
    // 1) From settings: closes it and returns to the previous screen.
    els['pm-settings-open'].dispatch('click');
    back();
    assert.strictEqual(win.Pimsleur.settingsPhase(), 'closed', 'back closes settings');
    assert.ok(!els['pm-home'].classList.contains('hidden'), 'back returns to home');
    // 2) From listening: stops playback and returns home.
    els['pm-listen'].dispatch('click');
    await wait(5);
    back();
    assert.strictEqual(win.Pimsleur.listenPhase(), 'idle', 'back stops listening');
    assert.ok(els['pm-listen-screen'].classList.contains('hidden'), 'back closes the listening screen');
    assert.ok(!els['pm-home'].classList.contains('hidden'), 'back goes home');
    // 3) From a lesson: saves the resume and returns home.
    els['pm-start'].dispatch('click');
    await wait(10);
    back();
    assert.ok(els['pm-step'].classList.contains('hidden'), 'back leaves the lesson');
    assert.ok(!els['pm-home'].classList.contains('hidden'), 'home after leaving the lesson');
    assert.ok(win.Pimsleur.progress().resume, 'resume saved');
    // 4) At home: first back only warns, a second one would exit.
    back();
    assert.ok(els['pm-toast'].textContent.includes('Nhấn lần nữa'), 'first back warns: ' + els['pm-toast'].textContent);
    console.log('OK  Android back leaves settings, listening and lesson in order');
  }

  // Network failure while loading language data: error + retry, then recover.
  {
    let realFetch = null;
    const { win, els } = buildSandbox((w) => {
      realFetch = w.fetch;
      w.fetch = (url) => (String(url).indexOf('lang/en.json') >= 0
        ? Promise.reject(new Error('offline'))
        : realFetch(url));
    });
    await wait(120);
    assert.ok(!els['pm-error'].classList.contains('hidden'), 'error shown');
    assert.ok(els['pm-error'].textContent.indexOf('offline') >= 0, 'message: ' + els['pm-error'].textContent);
    assert.ok(!els['pm-retry'].classList.contains('hidden'), 'retry offered');
    assert.ok(els['pm-home'].classList.contains('hidden'), 'home not shown');
    win.fetch = realFetch; // network is back
    els['pm-retry'].dispatch('click');
    await wait(150);
    assert.ok(!els['pm-home'].classList.contains('hidden'), 'retry recovers');
    console.log('OK  network failure during language load shows an error and retries');
  }

  console.log('\nALL PIMSLEUR MODE TESTS PASSED');
}
main().catch((e) => { console.error('FAIL', e); process.exit(1); });
