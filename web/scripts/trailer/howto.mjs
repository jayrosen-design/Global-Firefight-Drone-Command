import fs from 'node:fs';
import path from 'node:path';
import { ease, FPS, HERE, Rig } from './capture.mjs';

// Records the how-to-play video from one real mission, in three cuts: mouse and keys, phone upright, phone sideways.
// Same server as capture.mjs. Every click, tap and key press in it is a real one.
//   node scripts/trailer/howto.mjs [cut-take …]   (no arguments: everything; takes are independent, so run several at once)
//   bash scripts/trailer/howto.sh                 (needs ffmpeg)
const MISSION = 'paradise';

/** Screen (the caption band sits above the game, so it never covers what it points at) and wording of each cut. */
const CUTS = {
  desktop: {
    screen: { w: 1280, h: 808, dpr: 1.25 }, band: 88,
    goal: 'aside .glass > div:has(.meter)',
    send: ['Click a fire.', 'Drones launch and drop on it by themselves.'],
    again: ['Click it again until it goes out.', 'Then the next one. Keys <b>1 2 3</b> speed up time.'],
    fly: ['Or fly a drone yourself.', 'Press <b>TACTICAL DRONE VIEW</b>.'],
    stick: 'footer .btn--tall',
    drop: ['Ring on the flames, then <b>SPACE</b>.', 'Steer with <b>W A S D</b>.'],
    refill: ['Tank empty? Follow the <b>REFILL</b> arrow.', 'Then hold <b>Q</b> to go low and fill up.'],
  },
  phone: {
    screen: { w: 390, h: 786, dpr: 2, phone: true }, band: 122,
    goal: '.chud__chip',
    send: ['Tap a fire.', 'Drones launch and drop on it by themselves.'],
    again: ['Tap it again until it goes out.', 'Then the next one. Tap <b>1×</b> to speed up time.'],
    fly: ['Or fly a drone yourself.', 'Tap <b>FLY</b> once a drone is on its way.'],
    stick: '.chud__card-actions .btn:last-child',
    drop: ['Ring on the flames, then <b>DROP</b>.', 'Steer with your left thumb.'],
    refill: ['Tank empty? Follow the <b>REFILL</b> arrow.', 'Then hold <b>▼</b> to go low and fill up.'],
  },
};
CUTS.sideways = { ...CUTS.phone, screen: { w: 844, h: 432, dpr: 1.5, phone: true }, band: 62 };
const GOAL = ['Put out every fire.', 'You lose if under 25% of property is left, or the money runs out.'];

const STYLE = (band) => `
  main.game { top: ${band}px !important; }
  #ht-band { position: fixed; inset: 0 0 auto; height: ${band}px; z-index: 9999; display: flex; align-items: center; gap: 16px; padding: 0 22px; background: #0b1622; color: #fff; font-family: 'JetBrains Mono', ui-monospace, monospace; }
  #ht-n { flex: none; display: grid; place-items: center; min-width: 46px; height: 46px; padding: 0 10px; border-radius: 23px; background: #ff8a3d; color: #1c0a00; font-size: 24px; font-weight: 900; }
  #ht-n.goal { font-size: 15px; letter-spacing: 0.08em; }
  #ht-text { flex: 1; line-height: 1.25; font-size: 28px; font-weight: 800; }
  #ht-text small { display: block; margin-top: 3px; font-size: 18px; font-weight: 500; color: rgba(255,255,255,0.85); }
  #ht-text b { color: #ffc26b; font-weight: inherit; }
  #ht-keys { display: none; grid-template-columns: repeat(3, 32px) 128px; gap: 5px; }
  #ht-keys i { display: grid; place-items: center; height: 32px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.45); font-size: 14px; font-weight: 800; font-style: normal; }
  #ht-keys i.on { background: #ffc26b; border-color: #ffc26b; color: #1c0a00; }
  #ht-spot { position: fixed; z-index: 9990; pointer-events: none; border: 3px solid #ffc26b; border-radius: 12px; box-shadow: 0 0 0 9999px rgba(0,0,0,0.62); opacity: 0; }
  #ht-cursor { position: fixed; left: 0; top: 0; z-index: 9995; pointer-events: none; filter: drop-shadow(0 2px 4px #000); opacity: 0; }
  .ht-ring { position: fixed; z-index: 9994; pointer-events: none; border: 4px solid #fff; border-radius: 50%; box-shadow: 0 0 12px #000; }
  .ht-thumb { position: fixed; z-index: 9995; pointer-events: none; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%; background: rgba(255,255,255,0.4); border: 2px solid #fff; box-shadow: 0 0 12px rgba(0,0,0,0.6); }
  @media (max-width: 500px) { #ht-band { padding: 0 14px; gap: 12px; } #ht-text { font-size: 23px; } #ht-text small { font-size: 16px; } }
  @media (max-height: 500px) { #ht-n { min-width: 38px; height: 38px; } #ht-text { font-size: 20px; line-height: 1.2; } #ht-text small { margin: 0; font-size: 15px; } }`;
const ARROW = '<svg width="34" height="44" viewBox="0 0 17 22"><path d="M1 1v16l4-3.6 2.6 6.2 3-1.3L8 12.3h5.6z" fill="#fff" stroke="#000" stroke-width="1.2" stroke-linejoin="round"/></svg>';

/** The trailer's rig with a caption band, a pointer to watch and, on a phone, real thumbs on the on-screen controls instead of keys. */
class Lesson extends Rig {
  async start(cut, take) {
    this.cut = CUTS[cut];
    this.phone = !!this.cut.screen.phone;
    this.dir = path.join(HERE, 'frames', `howto-${cut}`, take);
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.n = 0;
    this.at = [this.cut.screen.w * 0.62, this.cut.screen.h * 0.8];
    this.touches = new Map();
    this.cdp = await this.page.context().newCDPSession(this.page);
    await this.page.addStyleTag({ content: STYLE(this.cut.band) });
    await this.run((arrow) => {
      document.body.insertAdjacentHTML('beforeend', `<div id="ht-spot"></div><div id="ht-cursor">${arrow}</div><div id="ht-band"><span id="ht-n"></span><div id="ht-text"></div>
        <div id="ht-keys"><i data-k="q">Q</i><i data-k="w">W</i><i data-k="e">E</i><span></span><i data-k="a">A</i><i data-k="s">S</i><i data-k="d">D</i><i data-k=" ">SPACE</i></div></div>`);
    }, ARROW);
  }
  /** What the caption band says from here on. */
  say(n, [title, sub], keys = false) {
    return this.run(([n, title, sub, keys]) => {
      const badge = document.querySelector('#ht-n');
      badge.textContent = n;
      badge.className = n === 'GOAL' ? 'goal' : '';
      document.querySelector('#ht-text').innerHTML = `<span>${title}</span><small>${sub}</small>`;
      document.querySelector('#ht-keys').style.display = keys ? 'grid' : 'none';
    }, [n, title, sub, keys && !this.phone]);
  }
  /** Films `seconds` of the game; `each(progress, time)` runs before every frame. */
  async film(seconds, each) {
    const n = Math.round(seconds * FPS);
    for (let f = 1; f <= n; f++) {
      await each?.(f / n, f / FPS);
      await this.step();
      await this.run((held) => { for (const k of document.querySelectorAll('#ht-keys [data-k]')) k.classList.toggle('on', held.includes(k.dataset.k)); }, [...this.held]);
      await this.page.screenshot({ path: path.join(this.dir, `f${String(this.n++).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
    }
  }
  async centre(sel) {
    const q = await this.page.locator(sel).first().boundingBox();
    return [q.x + q.width / 2, q.y + q.height / 2];
  }
  /** Where a fire is drawn: its label hangs 30 px above it. */
  fire(name) {
    return this.run((name) => {
      const r = [...document.querySelectorAll('.hud-label')].find((e) => e.textContent.includes(name)).getBoundingClientRect();
      return [r.left + r.width / 2, r.bottom + 30];
    }, name);
  }
  /** Rings an element and dims the rest while filming. */
  async spotlight(sel, seconds) {
    const q = await this.page.locator(sel).first().boundingBox();
    await this.run((q) => Object.assign(document.querySelector('#ht-spot').style, { left: `${q.x - 10}px`, top: `${q.y - 8}px`, width: `${q.width + 20}px`, height: `${q.height + 16}px` }), q);
    await this.film(seconds, (p, t) => this.run((o) => { document.querySelector('#ht-spot').style.opacity = o; }, Math.min(1, t / 0.25, (seconds - t) / 0.25)));
  }
  /** Moves the pointer to a spot (a function, as fires move with the globe) and presses there. */
  async press(where, seconds) {
    const from = this.at;
    await this.film(seconds, async (p) => {
      const to = await where(), k = ease(p);
      this.at = [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
      await this.run(([x, y, phone]) => {
        const c = document.querySelector('#ht-cursor');
        for (const a of c.getAnimations()) a.cancel();
        c.style.opacity = 1;
        if (phone) c.className = 'ht-thumb', c.innerHTML = '', c.style.left = `${x}px`, c.style.top = `${y}px`;
        else c.style.transform = `translate(${x - 2}px, ${y - 2}px)`;
      }, [...this.at, this.phone]);
      if (!this.phone) await this.page.mouse.move(...this.at);
    });
    await (this.phone ? this.page.touchscreen.tap(...this.at) : this.page.mouse.click(...this.at));
    await this.run(([x, y]) => {
      const ring = document.createElement('div');
      ring.className = 'ht-ring';
      document.body.appendChild(ring);
      ring.animate([{ left: `${x - 8}px`, top: `${y - 8}px`, width: '16px', height: '16px', opacity: 1 }, { left: `${x - 60}px`, top: `${y - 60}px`, width: '120px', height: '120px', opacity: 0 }], { duration: 600, fill: 'forwards', easing: 'ease-out' });
      document.querySelector('#ht-cursor').animate([{ opacity: 1 }, { opacity: 1 }, { opacity: 0 }], { duration: 900, fill: 'forwards' }); // out of the way of what it set off
    }, this.at);
  }
  async hold(k, on) {
    if (!this.phone) return super.hold(k, on);
    if (on) this.held.add(k); else this.held.delete(k);
  }
  async fly(opts) {
    const t = await super.fly(opts);
    if (this.phone) await this.thumbs();
    return t;
  }
  /** Turns the keys `fly` wants held into touches: left thumb on the stick, right thumb on a button. */
  async thumbs() {
    if (!this.pads) this.pads = { stick: await this.centre('.touch__stick'), ' ': await this.centre('.touch__btn--drop'), q: await this.centre('[aria-label=Descend]'), e: await this.centre('[aria-label=Climb]') };
    const { held, pads } = this, was = this.lean ?? [0, 0];
    const want = [(held.has('d') ? 1 : 0) - (held.has('a') ? 1 : 0), held.has('w') ? -0.8 : 0];
    this.lean = want.map((v, i) => was[i] + (v - was[i]) * 0.35);
    const next = new Map([[1, [pads.stick[0] + this.lean[0] * 50, pads.stick[1] + this.lean[1] * 50]]]);
    const button = [' ', 'q', 'e'].find((k) => held.has(k));
    if (button) next.set({ ' ': 2, q: 3, e: 4 }[button], pads[button]);
    const send = (type, points) => this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...points].map(([id, [x, y]]) => ({ id, x, y })) });
    // DevTools can only lift every finger at once, so to lift one the stick is let go and taken again before the next frame.
    if ([...this.touches.keys()].some((id) => !next.has(id))) {
      await send('touchEnd', []);
      this.touches.clear();
    }
    if (!this.touches.size) await send('touchStart', [[1, pads.stick]]);
    await send('touchMove', [[1, next.get(1)], ...[...next].filter(([id]) => id !== 1 && this.touches.has(id))]);
    if ([...next.keys()].some((id) => id !== 1 && !this.touches.has(id))) await send('touchStart', next);
    this.touches = next;
    await this.run((pts) => {
      document.querySelectorAll('.ht-thumb').forEach((e) => e.remove());
      for (const [x, y] of pts) document.body.insertAdjacentHTML('beforeend', `<div class="ht-thumb" style="left:${x}px;top:${y}px"></div>`);
    }, [...next.values()]);
  }
}

const TAKES = {
  globe: async (r) => {
    const { cut } = r, first = () => r.fire('Pulga'), next = () => r.fire('THREATENS');
    await r.run((id) => { window.__game.getState().startScenario(id); }, MISSION);
    await r.page.waitForTimeout(5000);
    await r.run(() => window.__startManual());
    await r.step(2);
    await r.say('GOAL', GOAL);
    await r.spotlight(cut.goal, 3.8);
    await r.say(1, cut.send);
    await r.press(first, 1.1);
    await r.page.waitForTimeout(3500); // the live feed loads in real time
    await r.film(3.2);
    await r.say(2, cut.again);
    await r.press(first, 0.8);
    await r.film(3.8); // out, with a moment to see it
    await r.press(next, 0.7);
    await r.film(0.9);
    await r.say(3, cut.fly);
    await r.press(() => r.centre(cut.stick), 1);
    await r.film(0.6);
  },
  drop: async (r) => {
    await r.tactical(MISSION);
    await r.until((t) => t.near < (r.phone ? 130 : 200), { alt: 95, drop: false });
    await r.say(4, r.cut.drop, true);
    await r.film(6.2, () => r.fly({ alt: 95 }));
  },
  refill: async (r) => {
    await r.tactical(MISSION);
    await r.run(() => window.__game.setState((s) => ({ drones: s.drones.map((d) => ({ ...d, payloadLitres: 0 })) })));
    await r.until((t) => t.waterDist < 170, { to: 'water', alt: 45, drop: false });
    await r.say(5, r.cut.refill, true);
    await r.film(5, async () => { const t = await r.state(); await r.fly({ to: t.waterDist > 30 ? 'water' : 'ahead', alt: t.waterDist > 80 ? 45 : 8, drop: false, throttle: t.waterDist > 60 }); });
  },
};

const all = Object.keys(CUTS).flatMap((cut) => Object.keys(TAKES).map((take) => `${cut}-${take}`));
for (const id of process.argv.length > 2 ? process.argv.slice(2) : all) {
  const [cut, take] = id.split('-'), t0 = Date.now();
  const r = await Lesson.open({ ...CUTS[cut].screen, tier: cut === 'desktop' && take !== 'globe' ? 'high' : 'medium' });
  await r.start(cut, take);
  await TAKES[take](r);
  console.log(`${id}: ${r.n} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s${r.errors.length ? ` ERRORS ${r.errors[0]}` : ''}`);
  await r.browser.close();
}
