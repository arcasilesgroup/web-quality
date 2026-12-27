// The design pass fixtures: one sound page carrying every pattern the pass must leave alone,
// and one broken page per rule, each the sound page with one fault added. Kept beside the
// browser suite so the same pages prove the pass in evidence runs too.

/**
 * A page that breaks none of the nine design checks, carrying every pattern the pass must
 * leave alone: an acronym, a typed multi-word name in a heading, a multi-word heading
 * joined by a separator, a one-colour gradient, a photo veil, a select arrow, key caps,
 * code, chart bars, a control inside a bordered box and a headline colour plate.
 */
export function designSoundPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Design pass fixture</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font: 16px/1.5 system-ui, sans-serif; color: #1a1a1a; background: #ffffff; }
  main { max-width: 760px; }
  article { margin: 0 0 24px; }
  h2 { font-size: 24px; margin: 0 0 8px; }
  p { margin: 0 0 8px; }
  nav.tabs { display: flex; gap: 8px; margin-bottom: 16px; }
  nav.tabs a { display: inline-flex; align-items: center; height: 40px; padding: 0 12px; color: #1a1a1a; }
  .mark { position: relative; z-index: 0; display: inline-block; }
  .mark::before { content: ""; position: absolute; left: 0; top: 0.15em; width: 100%; height: 0.9em; background: #ffe58a; z-index: -1; }
  .field { border: 1px solid #999999; padding: 12px; margin: 0 0 16px; max-width: 320px; }
  .field label { display: block; font-size: 14px; }
  .field input, .field select { width: 100%; height: 36px; padding: 6px; font: inherit; }
  .field select { appearance: none; background-image: linear-gradient(45deg, transparent 50%, #333333 50%), linear-gradient(135deg, transparent 50%, #333333 50%); background-size: 8px 8px; background-repeat: no-repeat; background-position: right 8px top 14px, right 4px top 14px; }
  .wash { background: linear-gradient(#f4f4f4, #f4f4f4); padding: 12px; margin: 0 0 16px; }
  .photo { position: relative; display: block; margin: 0 0 16px; max-width: 320px; }
  .photo img { display: block; width: 100%; height: auto; }
  .veil { position: absolute; left: 0; right: 0; top: 0; bottom: 0; display: flex; align-items: flex-end; padding: 8px; color: #ffffff; background: linear-gradient(180deg, rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0.45)); }
  .chart { display: flex; align-items: flex-end; gap: 6px; height: 96px; border: 1px solid #cccccc; padding: 8px; margin: 0 0 16px; max-width: 240px; }
  .bar { width: 18px; border: 1px solid #1a1a1a; }
  .tools { display: flex; gap: 8px; align-items: center; margin: 0 0 16px; }
  kbd { border: 1px solid #999999; border-radius: 3px; padding: 2px 6px; font: 13px/1.4 ui-monospace, monospace; }
  pre.code { margin: 0 0 16px; padding: 12px; background: #f4f4f4; font: 14px/1.5 ui-monospace, monospace; }
  .cta, .outline { display: inline-flex; align-items: center; height: 48px; padding: 0 20px; border: 1px solid #1a1a1a; background: transparent; color: #1a1a1a; font: inherit; text-decoration: none; }
  .actions { margin-top: 16px; display: flex; gap: 12px; align-items: center; }
  .half-stripe { position: relative; padding: 12px; margin: 0 0 16px; max-width: 320px; }
  .half-stripe::before { content: ""; position: absolute; left: 0; top: 0; width: 4px; height: 30%; background: #cc0000; }
  .bg-photo { position: relative; margin: 0 0 16px; max-width: 320px; height: 120px; background: url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='120'%3E%3Crect width='320' height='120' fill='%23888888'/%3E%3C/svg%3E") center/cover no-repeat; }
  .bg-veil { position: absolute; inset: 0; display: flex; align-items: flex-end; padding: 8px; color: #ffffff; background: linear-gradient(180deg, rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0.45)); }
  .keycap { display: inline-block; border: 1px solid #999999; border-radius: 3px; padding: 2px 6px; font: 13px/1.4 ui-monospace, monospace; box-shadow: 0 0 12px 2px rgba(51, 102, 255, 0.8); }
  .grey-band { display: flex; gap: 12px; align-items: center; background: #e8e8e8; padding: 12px; margin: 0 0 16px; max-width: 320px; }
  .white-btn { display: inline-flex; align-items: center; height: 40px; padding: 0 16px; border: 1px solid #999999; background: #ffffff; color: #1a1a1a; font: inherit; }
  .item-date { display: block; font-size: 12px; margin: 0; }
</style>
</head>
<body>
<main id="top">
  <article>
    <h2>Reading the floor · Measuring the page</h2>
    <p class="lead">A stylesheet is a claim. The painted pixel is the evidence.</p>
    <p>Rated in ACID terms by the team. Read <a href="#top">the method</a> first.</p>
  </article>
  <article>
    <h2><span class="mark">Reading</span> the floor</h2>
    <p>Headline words sit on a colour plate, which is not a gradient or a stripe.</p>
  </article>
  <article class="poster">
    <h2 class="poster-title"><span class="poster-name">ANNUAL DESIGN SUMMIT</span></h2>
    <p>The event name is typed by its organiser and stays as written.</p>
  </article>
  <nav class="tabs"><a href="#top">Method</a><a href="#top">Numbers</a></nav>
  <div class="field">
    <label for="plan">Choose a plan</label>
    <select id="plan"><option>Starter plan</option><option>Team plan</option></select>
  </div>
  <div class="field">
    <label for="email">Email address</label>
    <input id="email" type="email" value="reader@example.test">
  </div>
  <div class="wash">One-colour wash behind this sentence.</div>
  <figure class="photo">
    <img src="data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='120'%3E%3Crect width='320' height='120' fill='%23888888'/%3E%3C/svg%3E" width="320" height="120" alt="">
    <div class="veil">Caption over a photo</div>
  </figure>
  <div class="bg-photo"><div class="bg-veil">Caption over a CSS background photo</div></div>
  <div class="half-stripe">A stripe shorter than half the row's height.</div>
  <div class="chart" aria-hidden="true"><div class="bar" style="height: 40px"></div><div class="bar" style="height: 72px"></div><div class="bar" style="height: 56px; background: linear-gradient(180deg, #3366ff, #ff3366)"></div></div>
  <div class="tools"><kbd>Ctrl</kbd><kbd>K</kbd><span class="keycap">Esc</span></div>
  <pre class="code"><code>const answer = 42;</code></pre>
  <div class="actions"><a class="cta" href="#top">Read the method</a><button class="outline" type="button">Open the notes</button></div>
  <div class="grey-band"><button class="white-btn" type="button">Keep notes</button><button class="white-btn" type="button">Share page</button></div>
  <article>
    <p>Releases move on the first Monday.</p>
    <small class="item-date">12 March</small>
  </article>
  <article>
    <h2>Next item heading</h2>
    <p>The date above belongs to the item before.</p>
  </article>
  <p><span class="term">ACID</span></p>
</main>
</body>
</html>
`;
}

/**
 * One page per design rule, each the sound page with exactly one fault added. `rule` is the
 * prefix every finding of that page starts with; motion carries a decorative loop, a live
 * state loop and a loop declared only under normal motion preferences.
 */
export const DESIGN_DEFECTS: Readonly<Record<string, { readonly block: string; readonly rule: string; readonly count: number }>> = {
  "design-capitals.html": {
    rule: "capitals:",
    count: 6,
    block: `  <article>
    <p class="eyebrow" style="font-size: 12px; margin: 0 0 14px">Overview</p>
    <h2 style="font-size: 28px; margin: 0 0 4px">Pricing</h2>
    <p style="margin: 0">Plans for every team.</p>
  </article>
  <p><span class="badge" style="text-transform: uppercase">Featured</span></p>
  <p><span class="nav-tag" style="text-transform: uppercase">About us</span></p>
  <p><span class="badge" style="text-transform: uppercase">New</span></p>
  <p><span class="step">01</span></p>
  <div class="actions"><button class="outline" type="button">SAVE CHANGES</button></div>`,
  },
  "design-separators.html": {
    rule: "separators:",
    count: 1,
    block: `  <p class="meta">Free public search · No account needed</p>`,
  },
  "design-nested-borders.html": {
    rule: "nested-borders:",
    count: 1,
    block: `  <div class="panel" style="border: 1px solid #999999; padding: 12px"><div class="inner" style="border: 1px solid #cccccc; padding: 12px">A second border sits inside the first one here.</div></div>`,
  },
  "design-side-stripe.html": {
    rule: "side-stripe:",
    count: 5,
    block: `  <style>
    .pseudo-row { position: relative; padding: 12px; }
    .pseudo-row::before { content: ""; position: absolute; left: 0; top: 0; width: 4px; height: 100%; background: #cc0000; }
    .child-row { position: relative; padding: 12px; }
    .row-stripe { position: absolute; left: 0; top: 0; width: 4px; height: 100%; background: #cc0000; }
  </style>
  <div class="notice" style="border-left: 4px solid #cc0000; padding: 12px">A notice marked by a stripe along its left edge.</div>
  <div class="accent-card" style="border: 1px solid #999999; border-left: 4px solid #3366ff; padding: 12px">A card with an accent left border inside a grey border.</div>
  <div class="pseudo-row">A row marked by a pseudo-element stripe.</div>
  <div class="inset-row" style="box-shadow: inset 4px 0 0 0 #cc0000; padding: 12px">A row marked by an inset shadow.</div>
  <div class="child-row">A row marked by a thin child box.<span class="row-stripe" aria-hidden="true"></span></div>`,
  },
  "design-gradient.html": {
    rule: "decoration:",
    count: 1,
    block: `  <div class="gradient-card" style="background: linear-gradient(90deg, #3366ff, #ff3366); padding: 16px; color: #ffffff">A card painted with a two-colour gradient.</div>`,
  },
  "design-glow.html": {
    rule: "decoration:",
    count: 1,
    block: `  <div class="glow" style="padding: 16px; box-shadow: 0 0 14px 2px rgba(51, 102, 255, 0.8)">A card that casts a glow.</div>`,
  },
  "design-motion.html": {
    rule: "decoration:",
    count: 3,
    block: `  <style>
    @keyframes design-sway { from { transform: translateX(-2px); } to { transform: translateX(2px); } }
    @keyframes design-pulse { from { opacity: 0.4; } to { opacity: 1; } }
    .sway { display: inline-block; animation: design-sway 2s linear infinite; }
    .gated-sway { display: inline-block; }
    .live-dot { display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: #cc0000; animation: design-pulse 1s ease-in-out infinite; }
    @media (prefers-reduced-motion: no-preference) { .gated-sway { animation: design-sway 3s linear infinite; } }
  </style>
  <div class="sway">A chip that sways forever.</div>
  <span class="live-dot" role="status" aria-label="Live"></span>
  <div class="gated-sway">A chip that sways under normal motion only.</div>`,
  },
  "design-heading-spacing.html": {
    rule: "heading-spacing:",
    count: 1,
    block: `  <section class="spacing-block">
    <p style="font-size: 18px; margin: 0 0 4px">Introducing the section at normal reading size.</p>
    <h3 style="font-size: 28px; margin: 0 0 24px">Tight heading</h3>
    <p style="margin: 0">Body copy that belongs to the heading sits far below it.</p>
  </section>`,
  },
  "design-control-heights.html": {
    rule: "control-heights:",
    count: 1,
    block: `  <div class="row" style="display: flex; gap: 12px; align-items: center">
    <button class="outline" type="button" style="height: 32px; padding: 0 16px">Save</button>
    <button class="outline" type="button" style="height: 44px; padding: 0 16px">Cancel</button>
  </div>`,
  },
  "design-selection-weight.html": {
    rule: "selection-weight:",
    count: 1,
    block: `  <style>
    .sw-menu { display: flex; gap: 8px; list-style: none; margin: 0; padding: 0; }
    .sw-menu li { display: flex; }
    .sw-link { display: inline-flex; align-items: center; height: 40px; padding: 0 12px; font-weight: 500; color: #1a1a1a; }
    .sw-link[aria-current="page"] { font-weight: 700; }
  </style>
  <ul class="sw-menu"><li><a class="sw-link" href="#top">Method</a></li><li><a class="sw-link" href="#top" aria-current="page">Numbers</a></li></ul>`,
  },
  "design-filled-buttons.html": {
    rule: "filled-buttons:",
    count: 1,
    block: `  <div class="filled-row" style="display: flex; gap: 12px">
    <button type="button" style="height: 40px; padding: 0 16px; border: 0; border-radius: 4px; background: #1a1a1a; color: #ffffff; font: inherit">Save changes</button>
    <button type="button" style="height: 40px; padding: 0 16px; border: 0; border-radius: 4px; background: #1a1a1a; color: #ffffff; font: inherit">Publish page</button>
  </div>`,
  },
};

/** A single design fault that breaks no floor: a side stripe on a quiet notice. */
export const DESIGN_NOTICE_BLOCK =
  '<div class="notice" style="border-left: 4px solid #cc0000; padding: 12px">A notice marked by a stripe along its left edge.</div>';
