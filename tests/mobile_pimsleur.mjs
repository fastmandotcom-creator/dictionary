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
  'pimsleur-screen', 'pm-safety', 'pm-safety-ok', 'pm-sound', 'pm-legacy',
  'pm-loading', 'pm-error', 'pm-home', 'pm-kicker', 'pm-title', 'pm-home-sub',
  'pm-progress-wrap', 'pm-progress-bar', 'pm-start', 'pm-step', 'pm-counter', 'pm-quit',
  'pm-cue-wrap', 'pm-cue', 'pm-cue-play', 'pm-silence', 'pm-count', 'pm-mic',
  'pm-mic-note', 'pm-mic-input', 'pm-reveal', 'pm-answer', 'pm-answer-text',
  'pm-slow', 'pm-right', 'pm-wrong', 'pm-done', 'pm-done-title', 'pm-done-sub',
  'pm-score-num', 'pm-next', 'pm-again', 'pm-home-btn', 'pm-toast',
];

function buildSandbox() {
  const els = {};
  IDS.forEach((id) => (els[id] = new El(id)));
  const body = new El('body');
  body.classList.add('pimsleur-mode');
  const doc = {
    _els: els,
    getElementById: (id) => els[id] || null,
    createElement: (tag) => new El(tag),
    createTextNode: (t) => ({ nodeValue: t }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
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
  ['srs-store.js', 'tts.js', 'asr-mobile.js', 'pimsleur.js'].forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(WWW, f), 'utf8'), win, { filename: f });
  });
  // deterministic TTS: no speech engine timing in the test
  win.TTS.speak = () => Promise.resolve({ ok: true, result: 'spoken', engine: 'test' });
  win.TTS.cancel = () => {};
  return { win, els, body, doc };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { win, els, body, doc } = buildSandbox();
  assert.ok(win.Pimsleur, 'Pimsleur module loaded');
  await wait(80);

  // 1) boot: 12 curated sentences, first lesson, safety notice
  assert.ok(!els['pm-home'].classList.contains('hidden'), 'home card visible after boot');
  assert.ok(els['pm-kicker'].textContent.includes('BÀI 1'), 'lesson 1 shown: ' + els['pm-kicker'].textContent);
  assert.ok(!els['pm-safety'].classList.contains('hidden'), 'driving safety notice shown');
  // content now comes from the aligned vi/en examples (short, natural sentences)
  const vi = JSON.parse(fs.readFileSync(path.join(WWW, 'data/lang/vi.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(WWW, 'data/lang/en.json'), 'utf8'));
  const concept = JSON.parse(fs.readFileSync(path.join(WWW, 'data/concepts.json'), 'utf8'))[0];
  assert.ok(vi.e[concept] && en.e[concept], 'first concept has an aligned pair');
  const expectedCue = vi.e[concept];
  const expectedFirst = { s: en.e[concept] };
  console.log('OK  boot: lesson 1 with 12 curated sentences + safety notice');

  els['pm-safety-ok'].dispatch('click');
  assert.ok(els['pm-safety'].classList.contains('hidden'), 'safety notice dismissed');

  // 2) start: cue -> silence, answer hidden
  els['pm-start'].dispatch('click');
  await wait(20);
  assert.ok(!els['pm-step'].classList.contains('hidden'), 'step card visible');
  assert.ok(!els['pm-silence'].classList.contains('hidden'), 'silence phase active');
  assert.ok(els['pm-answer'].classList.contains('hidden'), 'answer hidden during silence');
  assert.strictEqual(els['pm-cue'].textContent, expectedCue, 'cue is the natural Vietnamese example');
  console.log('OK  cue -> 4s silence with answer hidden');

  // 3) reveal -> answer, then grade 12/12 correct -> lesson 2 unlocked
  els['pm-reveal'].dispatch('click');
  assert.ok(!els['pm-answer'].classList.contains('hidden'), 'answer revealed');
  assert.strictEqual(els['pm-answer-text'].textContent, expectedFirst.s, 'answer is the EN sentence');
  els['pm-right'].dispatch('click');
  assert.ok(els['pm-counter'].textContent.startsWith('2 /'), 'advanced to sentence 2');
  for (let i = 2; i <= 12; i++) {
    await wait(5);
    els['pm-reveal'].dispatch('click');
    els['pm-right'].dispatch('click');
  }
  assert.ok(!els['pm-done'].classList.contains('hidden'), 'summary visible');
  assert.strictEqual(els['pm-score-num'].textContent, '100', '100% accuracy');
  assert.ok(els['pm-done-title'].textContent.includes('Nói tốt'), 'success copy');
  const p1 = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
  assert.strictEqual(p1.unlocked, 1, 'lesson 2 unlocked at 100%');
  console.log('OK  12/12 graded -> 100% -> next lesson unlocked + persisted');

  // 4) 80% gate: 9/12 correct (75%) must NOT unlock lesson 3
  els['pm-next'].dispatch('click');
  await wait(20);
  for (let i = 1; i <= 12; i++) {
    await wait(5);
    els['pm-reveal'].dispatch('click');
    (i <= 3 ? els['pm-wrong'] : els['pm-right']).dispatch('click');
  }
  assert.strictEqual(els['pm-score-num'].textContent, '75', '75% accuracy');
  assert.ok(els['pm-done-title'].textContent.includes('thêm một vòng'), 'gate copy');
  const p2 = await win.SrsStore.get('dict_pimsleur_v1_vi_en');
  assert.strictEqual(p2.unlocked, 1, 'lesson 3 stays locked below 80%');
  console.log('OK  75% -> 80% gate keeps lesson locked');

  // 5) legacy fallback remains reachable
  els['pm-legacy'].dispatch('click');
  assert.ok(!doc.body.classList.contains('pimsleur-mode'), 'legacy UI restored');
  const back = body.children.find((c) => c.id === 'pm-floating-back');
  assert.ok(back, 'floating return button installed');
  console.log('OK  legacy switch + return path');

  console.log('\nALL PIMSLEUR MODE TESTS PASSED');
}
main().catch((e) => { console.error('FAIL', e); process.exit(1); });
