/* Unit tests for the polish pass: the new parts are readable in all eight themes (WCAG AA), they move only when motion
   is welcome, and something that didn't load says so in its place with Try again (src/client/05-grid.js tileFail,
   00-core.js pageStale). Run from test/unit.mjs. */
import assert from 'node:assert/strict';
import fs from 'node:fs';

export default async function polishTests(t) {
  const L = globalThis.__casatorchLook, themes = L.lkThemes(), rgb = (th, k) => L.lkParseRgba(th.tokens[k]);
  const mix = (a, b, p) => [0, 1, 2].map((i) => Math.round(a[i] * p + b[i] * (1 - p))).concat(1);
  const hex = (c) => `#${c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  t('polish: the inbox count, the timeline\'s play button, inline errors and the "behind" note pass AA in every theme', () => {
    const fails = [];
    for (const th of themes) {
      const page = L.lkOver(rgb(th, 'bg'), [0, 0, 0, 1]), solid = L.lkOver(rgb(th, 'solid'), [0, 0, 0, 1]), glass = L.lkOver(rgb(th, 'surface'), L.lkParseRgba(page));
      const pairs = {
        'inbox count (page color on --bad)': [th.tokens.bg.startsWith('#') ? th.tokens.bg : hex(L.lkParseRgba(page)), th.tokens.bad],
        'play button': [th.tokens['on-accent'], th.tokens.accent],
        'tile error text': [th.tokens.text, hex(mix(rgb(th, 'bad'), L.lkParseRgba(solid), 0.09))],
        'tile error detail': [th.tokens.muted, hex(mix(rgb(th, 'bad'), L.lkParseRgba(solid), 0.09))],
        'behind note': [th.tokens.text, hex(mix(rgb(th, 'warn'), L.lkParseRgba(glass), 0.10))],
        'unread inbox row': [th.tokens.text, hex(mix(rgb(th, 'accent'), L.lkParseRgba(L.lkOver(rgb(th, 'surface-2'), L.lkParseRgba(solid))), 0.08))],
      };
      for (const [name, [fg, bg]] of Object.entries(pairs)) { const c = L.lkContrast(fg, typeof bg === 'string' ? bg : hex(bg)); if (c < 4.5) fails.push(`${th.id}: ${name} ${c.toFixed(2)}`); }
    }
    assert.deepEqual(fails, []);
  });
  t('polish: every animation stops when the device asks for less motion', () => {
    const css = fs.readFileSync(new URL('../public/app.css', import.meta.url), 'utf8');
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ animation-duration: \.01ms !important; transition-duration: \.01ms !important; \} \}/);
    let tail = css.slice(css.indexOf('/* ---- Timeline (24t-timeline.js) ---- */'));
    /* The one exception: big alerts, the leak alarm and bin night move on purpose (a pet bowl filling, bins rocking) -
       and every bit of that stops when the device asks for less motion. */
    const a0 = tail.indexOf('/* ---- Big alerts, the leak alarm'), a1 = tail.indexOf('\n/* ---- ', a0 + 10), alarms = a0 >= 0 ? tail.slice(a0, a1 > a0 ? a1 : undefined) : '';
    if (alarms) {
      tail = tail.replace(alarms, '');
      assert.match(alarms, /@media \(prefers-reduced-motion: reduce\) \{ \.alm-card, \.leak-card, \.alm-art \*, \.bin-svg, \.bin-lid \{ animation: none !important; \}/, 'the alarms\' motion stops for less motion');
      assert.match(alarms, /@media \(prefers-reduced-motion: reduce\) \{ \.bin-banner::after \{ animation: none; \} \}/);
    }
    assert.doesNotMatch(tail.replace(/@media \(prefers-reduced-motion: reduce\) \{ \.a-kibble \{ display: none; \} \}/, ''), /@keyframes|animation:/, 'the new parts add no motion of their own');
  });
  t('polish: a tile that fails says so with Try again; a page that can\'t update says how old it is', () => {
    const grid = fs.readFileSync(new URL('../src/client/05-grid.js', import.meta.url), 'utf8'), core = fs.readFileSync(new URL('../src/client/00-core.js', import.meta.url), 'utf8');
    assert.match(grid, /catch \(err\) \{ L\.body\.replaceChildren\(tileFail\(err, \(\) => paint\(node, true\)\)\); \}/);
    assert.match(grid, /function tileFail\(err, retry\)[\s\S]{0,600}role: 'alert'[\s\S]{0,600}T\('Try again'\)/);
    assert.match(core, /try \{ await r\(\); pageStale\(null\); \} catch \(err\) \{ if \(r === refresher && !err\?\.aborted\) pageStale\(err\); \}/);
    assert.doesNotMatch(grid + fs.readFileSync(new URL('../src/client/06d-drawer.js', import.meta.url), 'utf8'), /Could not load: \{message\}/, 'no bare message without a way to try again');
  });
  t('polish: one set of design tokens; the new motion stops when the device asks for less; the wizard\'s buttons sit on a solid bar', () => {
    const css = fs.readFileSync(new URL('../public/app.css', import.meta.url), 'utf8'), setup = fs.readFileSync(new URL('../public/setup.css', import.meta.url), 'utf8');
    for (const k of ['--sp-4', '--fs-md', '--r-md', '--ease', '--t-med', '--shadow-1', '--shadow-2', '--shadow-3', '--ring']) assert.match(css, new RegExp(`${k}:`), k);
    assert.match(css, /\.btn:focus-visible \{ outline: none; box-shadow: var\(--ring\); \}/, 'one keyboard ring on buttons');
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ #modal, #modal \.box, \.toast \{ animation: none; \}/);
    assert.match(css, /\.tl-day \{ content-visibility: auto;/, 'long timelines draw only what is on screen');
    assert.doesNotMatch(css.slice(css.indexOf('/* themes:begin'), css.indexOf('/* themes:end */')), /--shadow|--sp-|--ring/, 'the themes stay colors only (their contrast checks)');
    assert.match(setup, /footer \{ margin: 0 -18px;[^}]*backdrop-filter: blur/, 'the wizard footer is frosted');
    assert.match(setup, /@media \(prefers-reduced-motion: reduce\) \{ button, \.opt \{ transition: none; \}/);
  });
}
