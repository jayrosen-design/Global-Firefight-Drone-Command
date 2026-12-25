import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Records the trailer shot by shot, and the README / landing-page stills, from the running game.
//   NEXT_PUBLIC_DISABLE_3D_TILES=1 next build && next start -p 3002
//   node scripts/trailer/capture.mjs [shot …]     (no arguments: everything; shots are independent, so run several at once)
//   bash scripts/trailer/encode.sh                (needs ffmpeg)
// howto.mjs, beside this file, records the how-to-play video with the same rig.
// Needs playwright-core and a Chromium (CHROMIUM_PATH). Set BASE to point at another server.
export const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE ?? 'http://localhost:3002/play';
export const FPS = 24;
const VCLOCK = fs.readFileSync(path.join(HERE, 'vclock.js'), 'utf8');

const STYLE = `
  body.tr-title .cs, body.tr-clean .thud, body.tr-clean .hud-label, body.tr-rts footer { visibility: hidden !important; }
  #tr-cap { position: fixed; inset: auto 0 0; height: 120px; z-index: 9999; pointer-events: none; display: flex; align-items: flex-end;
    justify-content: center; padding-bottom: 30px; background: linear-gradient(transparent, rgba(0,0,0,0.8)); }
  body.tr-top #tr-cap { inset: 64px 0 auto; height: auto; padding: 0; background: none; }
  #tr-cap span { font: 600 26px/1.2 'JetBrains Mono', ui-monospace, monospace; letter-spacing: 0.02em; color: #fff; text-shadow: 0 2px 5px #000, 0 0 22px #000; text-align: center; }
  #tr-cap b { color: #ffc26b; font-weight: 800; }
  #tr-card { position: fixed; inset: 0; z-index: 9998; pointer-events: none; display: flex; flex-direction: column; align-items: center; justify-content: center;
    text-align: center; background: radial-gradient(ellipse at center, rgba(2,5,9,0.25), rgba(2,5,9,0.8) 80%); }
  #tr-card .t1 { font: 900 78px/1 'JetBrains Mono', monospace; letter-spacing: 0.12em; color: #fff; text-shadow: 0 0 40px rgba(255,140,40,0.7), 0 2px 8px #000; }
  #tr-card .t2 { font: 700 26px/1 'JetBrains Mono', monospace; letter-spacing: 0.5em; color: #ffc26b; margin-top: 18px; }
  #tr-card .t3 { font: 500 18px/1.6 'JetBrains Mono', monospace; color: rgba(255,255,255,0.88); margin-top: 32px; text-shadow: 0 1px 4px #000; }`;

export class Rig {
  static async open({ w = 1280, h = 720, dpr = 1, tier = 'high', phone = false } = {}) {
    const r = new this();
    r.browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
    r.page = await r.browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, isMobile: phone, hasTouch: phone });
    r.errors = [];
    r.held = new Set();
    r.heading = 0;
    r.page.on('pageerror', (e) => r.errors.push(e.message));
    await r.page.addInitScript(VCLOCK);
    await r.page.addInitScript(`localStorage.setItem('gf-graphics','${tier}'); localStorage.setItem('gf-howto','seen')`);
    await r.page.goto(BASE, { waitUntil: 'load', timeout: 60000 });
    await r.page.waitForFunction(() => window.__game?.getState().feed, null, { timeout: 60000 });
    await r.page.addStyleTag({ content: STYLE });
    return r;
  }
  run(fn, a) { return this.page.evaluate(fn, a); }
  step(n = 1, ms = 1000 / FPS) {
    return this.run(async ([n, ms]) => { for (let i = 0; i < n; i++) { window.__step(ms); await new Promise((r) => setTimeout(r, 0)); } }, [n, ms]);
  }
  async skip(n, ms = 50) {
    await this.run(() => { window.__skip = true; });
    await this.step(n, ms);
    await this.run(() => { window.__skip = false; });
  }
  async hold(k, on) {
    if (on === this.held.has(k)) return;
    if (on) { this.held.add(k); await this.page.keyboard.down(k); } else { this.held.delete(k); await this.page.keyboard.up(k); }
  }
  async release() { for (const k of [...this.held]) await this.hold(k, false); }

  /** Start a campaign with a sortie already over its biggest fire (or `pick`-th biggest) and take the stick. */
  async tactical(id, pick = 0) {
    await this.run(async ([id, pick]) => {
      const G = window.__game;
      G.getState().startScenario(id);
      await new Promise((r) => setTimeout(r, 40));
      const f = [...G.getState().fires].sort((a, b) => b.frp - a.frp)[pick];
      G.getState().dispatchTo(f.id);
      G.setState((s) => ({ drones: s.drones.map((d) => ({ ...d, t: 1, state: 'onstation' })) }));
      G.getState().enterTactical(G.getState().drones[0].id);
    }, [id, pick]);
    await this.page.waitForFunction(() => window.__world && document.querySelector('.thud'), null, { timeout: 30000 });
    await this.page.waitForTimeout(1500);
    await this.run(() => window.__startManual());
    await this.step(2);
    await this.sight();
  }
  /** Fly a Drone Blitz round up to the attack on its (`out` + 1)th fire. */
  async blitz(country, missionId, out) {
    await this.run((pick) => { const s = window.__game.getState(); s.openBlitz(); s.pickBlitz(pick); s.startBlitz(); }, { country, missionId });
    await this.page.waitForFunction(() => window.__world?.sim.fronts.length && document.querySelector('.thud'), null, { timeout: 30000 });
    await this.run(() => window.__startManual());
    await this.step(2);
    const round = () => this.run(() => window.__game.getState().blitz);
    while ((await round()).phase === 'ready') await this.skip(4);
    for (let k = 0; ; k++) {
      await this.run(() => {
        const s = window.__game.getState(), t = window.__telemetry.getState(), far = (f) => Math.hypot(f.local[0] - t.x, f.local[1] - t.z);
        const next = s.fires.filter((f) => !f.extinguished).sort((a, b) => far(a) - far(b))[0];
        window.__game.setState({ drones: s.drones.map((d) => ({ ...d, targetFireId: next.id })) });
      });
      await this.sight();
      if (k === out) break;
      for (let i = 0; i < 700 && (await round()).out === k; i++) {
        if (i % 40 === 39) await this.sight();
        await this.fly({ alt: 74 });
        await this.skip(1, 1000 / FPS);
      }
    }
  }
  /** Play a Firefighter Blitz round for `seconds`: run to the nearest flames and hold the hose on them. */
  async onFoot(country, missionId, seconds) {
    await this.run((pick) => { const s = window.__game.getState(); s.openBlitz('firefighter'); s.pickBlitz(pick); s.startBlitz(); }, { country, missionId });
    await this.page.waitForFunction(() => window.__world?.sim.fronts.length && document.querySelector('.thud'), null, { timeout: 30000 });
    await this.run(() => window.__startManual());
    await this.step(2);
    for (let i = 0; i < 1500; i++) {
      const t = await this.run(() => {
        const s = window.__game.getState(), t = window.__telemetry.getState();
        let near = 1e9, brg = 0;
        window.__world.sim.forEachBurning((x, z, burn) => {
          const d = Math.hypot(x - t.x, z - t.z);
          if (burn > 0.12 && d < near) [near, brg] = [d, (Math.atan2(x - t.x, t.z - z) * 180) / Math.PI - t.heading];
        });
        return { near, brg: ((brg + 540) % 360) - 180, phase: s.blitz.phase, used: s.blitz.limit - s.blitz.clock, dry: t.spent || t.pressure < 0.35 };
      });
      if (t.phase === 'live') {
        if (t.used >= seconds) break;
        await this.hold('ArrowRight', t.brg > 6);
        await this.hold('ArrowLeft', t.brg < -6);
        await this.hold('w', t.near > 46 && Math.abs(t.brg) < 50);
        await this.hold('s', t.near < 32);
        await this.hold(' ', t.near < 88 && Math.abs(t.brg) < 34 && (this.held.has(' ') || !t.dry));
      }
      await this.skip(3, 1000 / 30);
    }
    this.keep = true; // Leave the keys down: the water should be in the picture.
  }
  /** Pick the hottest stretch of the target's front to attack. */
  async sight() {
    this.mark = await this.run(() => {
      const t = window.__telemetry.getState(), s = window.__game.getState(), { sim } = window.__world;
      const id = s.drones.find((d) => d.id === s.tacticalDroneId)?.targetFireId, f = sim.fronts.find((q) => q.id === id) ?? sim.fronts[0];
      let best = null, top = -1;
      for (let i = 0; i < 480; i++) {
        const a = i * 2.4, r = (f.radius * 1.3 * i) / 480, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
        const score = sim.massNear(x, z, 32).mass / (1 + Math.hypot(x - t.x, z - t.z) / 900);
        if (score > top) [top, best] = [score, [x, z]];
      }
      return best;
    });
  }
  state() {
    return this.run((mark) => {
      const t = window.__telemetry.getState(), s = window.__game.getState(), dx = mark[0] - t.x, dz = mark[1] - t.z;
      const near = Math.hypot(dx, dz), brg = (Math.atan2(dx, -dz) * 180) / Math.PI - t.heading;
      return { near, brg: ((brg + 540) % 360) - 180, heading: t.heading, alt: t.altitude, aim: t.aim, water: t.waterBearing, waterDist: t.waterDistance, scooping: t.scooping, drops: s.ledger.drops };
    }, this.mark);
  }
  /** One control decision, through real key presses. Steers on where the nose will be shortly, so turns settle. */
  async fly({ to = 'fire', alt = 95, drop = true, throttle = true } = {}) {
    const t = await this.state();
    const turn = ((t.heading - this.heading + 540) % 360) - 180;
    this.heading = t.heading;
    // Over the target: hold the line rather than circle it.
    if (to === 'fire' && t.near < 70) to = 'ahead';
    const err = (to === 'water' ? t.water : t.brg) - turn * 9, dead = this.held.has('a') || this.held.has('d') ? 2 : 7;
    await this.hold('a', to !== 'ahead' && err < -dead);
    await this.hold('d', to !== 'ahead' && err > dead);
    await this.hold('w', throttle);
    await this.hold('q', t.alt > alt + 5);
    await this.hold('e', t.alt < alt - 6);
    await this.hold(' ', drop && t.aim > 0.5);
    return t;
  }
  /** Fly without drawing until `done(state)`. */
  async until(done, opts, max = 700) {
    for (let i = 0; i < max; i++) {
      const t = await this.fly(opts);
      if (done(t)) return;
      await this.skip(1, 1000 / FPS);
    }
    throw new Error('pre-roll never reached its mark');
  }
}

const pct = (x) => Math.max(0, Math.min(1, x));
export const ease = (x) => pct(x) ** 2 * (3 - 2 * pct(x));
const globe = async (r, lat, lon, d) => r.run((c) => window.__game.setState({ cameraRequest: { lat: c[0], lon: c[1], distance: c[2], nonce: Math.random() } }), [lat, lon, d]);
const sortie = (r, ids) => r.run((n) => { for (const f of [...window.__game.getState().fires].sort((a, b) => b.frp - a.frp).slice(0, n)) window.__game.getState().dispatchTo(f.id); }, ids);

/** Opens the split view: an area feed, a thermal drone cam and a carrier close-up. */
const split = async (r, id) => {
  await r.run((id) => window.__game.getState().startScenario(id), id);
  await r.page.waitForTimeout(800);
  await r.run(() => {
    const G = window.__game, s = G.getState(), c = s.carriers[0];
    // Two fires far enough apart for a feed each.
    const by = [...s.fires].sort((a, b) => b.frp - a.frp), far = (f) => Math.hypot(f.lat - by[0].lat, f.lon - by[0].lon), fs = [by[0], by.reduce((a, b) => (far(b) > far(a) ? b : a))];
    s.dispatchTo(fs[0].id);
    s.dispatchTo(fs[1].id);
    G.setState((st) => ({ timeScale: 0.1, selection: null, drones: st.drones.map((d) => ({ ...d, t: 1, state: 'onstation' })) }));
    G.getState().openFeed({ lat: fs[0].lat, lon: fs[0].lon }, { fireId: fs[0].id });
    G.getState().openFeed({ lat: fs[1].lat, lon: fs[1].lon }, { fireId: fs[1].id, vision: 'ir' });
    G.getState().openFeed({ lat: c.lat, lon: c.lon }, { carrierId: c.id, focus: 'carrier' });
    const lead = G.getState().drones.find((d) => d.targetFireId === fs[0].id);
    G.getState().setFeedFocus(G.getState().feeds[0].id, 'drone', lead.id);
  });
  await r.page.waitForTimeout(4000);
  await r.run(() => { window.__startManual(); window.__game.setState({ timeScale: 3 }); });
  await r.skip(40);
};

const SHOTS = {
  title: {
    dur: 4.5, card: ['GLOBAL FIREFIGHT', 'DRONE COMMAND', 'Seven historic wildfires. Six nations. You fly the drones.'], body: 'tr-title',
    setup: async (r) => { await globe(r, 24, -96, 2.7); await r.page.waitForTimeout(3500); await r.run(() => window.__startManual()); },
    frame: (r, t) => globe(r, 24, -96 - t * 5, 2.7),
  },
  front: {
    dur: 5, cap: 'Every wildfire here spreads on <b>wind, slope and fuel</b>.', body: 'tr-clean',
    setup: async (r) => { await r.tactical('paradise'); await r.page.keyboard.press('c'); await r.until((t) => t.near < 400, { drop: false, alt: 80 }); },
    frame: (r) => r.fly({ drop: false, alt: 80, to: 'ahead', throttle: false }),
  },
  select: {
    dur: 5, cap: 'Command <b>six fire services</b>, each with its own drone and carrier.',
    setup: async (r) => { await r.page.waitForTimeout(3000); await r.run(() => window.__startManual()); },
    frame: async (r, t, f) => { if (f % 20 === 0) await r.page.keyboard.press(String((Math.floor(f / 20) % 6) + 1)); },
  },
  dispatch: {
    dur: 5.5, cap: 'Click a fire. <b>Drones launch</b> from the nearest carrier.', body: 'tr-rts',
    setup: async (r) => {
      await r.run(() => window.__game.getState().startScenario('blacksummer'));
      await globe(r, -36.2, 148.9, 1.24);
      await r.page.waitForTimeout(4500);
      await r.run(() => { window.__startManual(); window.__game.setState({ timeScale: 90, selection: null }); });
    },
    frame: async (r, t, f) => { if (f === 14) await sortie(r, 1); if (f === 34) await sortie(r, 2); if (f === 54) await sortie(r, 3); await globe(r, -36.2 - 0.3 * ease(t / 5), 148.9 + 0.3 * ease(t / 5), 1.24 - 0.1 * ease(t / 5)); },
  },
  split: {
    dur: 6, cap: 'Watch <b>up to four live feeds</b> while the globe keeps running.', tier: 'medium', body: 'tr-rts',
    setup: async (r) => { await split(r, 'blacksummer'); },
  },
  pilot: {
    dur: 6.5, cap: '<b>Take the stick.</b> Put the ring on the flames, then drop.', body: 'tr-top',
    setup: async (r) => { await r.tactical('paradise'); await r.until((t) => t.near < 340, { alt: 95 }); },
    frame: (r) => r.fly({ alt: 95 }),
  },
  night: {
    dur: 5, cap: 'Lead a <b>swarm</b> through the night over Chongqing.', body: 'tr-clean',
    setup: async (r) => { await r.tactical('chongqing'); await r.until((t) => t.near < 330, { drop: false, alt: 100 }); },
    frame: (r) => r.fly({ alt: 95 }),
  },
  scoop: {
    dur: 4, cap: 'Tank empty? <b>Skim the river.</b>', body: 'tr-top',
    setup: async (r) => {
      await r.tactical('paradise');
      await r.run(() => window.__game.setState((s) => ({ drones: s.drones.map((d) => ({ ...d, payloadLitres: 0 })) })));
      await r.until((t) => t.waterDist < 120, { to: 'water', alt: 20, drop: false });
    },
    frame: async (r) => { const t = await r.state(); await r.fly({ to: t.waterDist > 30 ? 'water' : 'ahead', alt: 9, drop: false, throttle: t.waterDist > 45 }); },
  },
  thermal: {
    dur: 3.5, cap: '<b>Thermal</b> sees people through the smoke.', body: 'tr-top',
    setup: async (r) => { await r.tactical('lahaina'); await r.run(() => window.__game.getState().setVisionMode('ir')); await r.until((t) => t.near < 420, { drop: false, alt: 90 }); },
    frame: (r) => r.fly({ alt: 85 }),
  },
  lidar: {
    dur: 3.5, cap: '<b>LIDAR</b> strips the smoke away.', body: 'tr-top',
    setup: async (r) => { await r.tactical('lahaina'); await r.run(() => window.__game.getState().setVisionMode('lidar')); await r.until((t) => t.near < 420, { drop: false, alt: 110 }); },
    frame: (r) => r.fly({ alt: 95, drop: false }),
  },
  out: {
    dur: 6.5, cap: 'Then watch it <b>go out</b>.', body: 'tr-top',
    setup: async (r) => {
      await r.tactical('blacksummer');
      // Late in the fight: one more good drop puts this fire out.
      await r.run(() => window.__game.setState((s) => { const d = s.drones.find((x) => x.id === s.tacticalDroneId); return { fires: s.fires.map((f) => (f.id === d.targetFireId ? { ...f, frp: f.initialFrp * 0.11 } : f)) }; }));
      await r.skip(60);
      await r.sight();
      await r.until((t) => t.near < 190, { alt: 90, drop: false });
    },
    frame: (r) => r.fly({ alt: 90 }),
  },
  debrief: {
    dur: 3, cap: 'Scored on <b>property and lives saved</b>, less what it cost.',
    setup: async (r) => {
      await r.run(() => {
        const G = window.__game;
        G.getState().startScenario('fortmcmurray');
        // Play the campaign out on the store: send drones to the nearest fire until it is won.
        for (let i = 0; i < 4000 && G.getState().mode === 'rts'; i++) {
          if (i % 15 === 0) for (const f of G.getState().fires) if (!f.extinguished && G.getState().dispatchTo(f.id)) break;
          G.getState().tick(0.1);
        }
      });
      await r.page.waitForTimeout(3000);
      await r.run(() => window.__startManual());
    },
  },
  end: {
    dur: 4.5, card: ['GLOBAL FIREFIGHT', 'DRONE COMMAND', 'Play free in your browser.'], body: 'tr-clean',
    setup: async (r) => { await r.tactical('lahaina', 1); await r.page.keyboard.press('c'); await r.until((t) => t.near < 420, { drop: false, alt: 90 }); },
    frame: (r) => r.fly({ drop: false, alt: 90, to: 'ahead', throttle: false }),
  },
};

const UPRIGHT = { w: 390, h: 844, phone: true }, SIDEWAYS = { w: 844, h: 390, phone: true };

/** Stills at twice the pixel density: [setup, frames to draw before the shutter, screen if not the desktop one]. */
const STILLS = {
  '01-campaign-menu': [async (r) => { await r.page.waitForTimeout(3500); await r.run(() => window.__startManual()); }, 3],
  '02-global-rts-freeplay': [async (r) => { await r.run(() => window.__game.getState().startFreePlay()); await globe(r, 18, 12, 2.5); await r.page.waitForTimeout(5000); await r.run(() => window.__startManual()); }, 3],
  '03-rts-dispatch': [async (r) => { await r.run(() => window.__game.getState().startScenario('blacksummer')); await globe(r, -36.3, 149.2, 1.2); await r.page.waitForTimeout(4500); await sortie(r, 4); await r.run(() => { window.__game.setState((s) => ({ drones: s.drones.map((d) => ({ ...d, t: 0.6 })) })); window.__startManual(); }); }, 3],
  '04-tactical-standard': [async (r) => { await r.tactical('paradise'); await r.until((t) => t.near < 400, { drop: false, alt: 95 }); }, 5],
  '05-tactical-drop': [async (r) => { await r.tactical('blacksummer'); await r.until((t) => t.drops > 0, { alt: 95 }); await r.skip(26, 1000 / FPS); }, 4],
  '06-tactical-ir-white-hot': [async (r) => { await r.tactical('saxon'); await r.run(() => window.__game.getState().setVisionMode('ir')); await r.until((t) => t.near < 230, { drop: false, alt: 90 }); }, 5],
  '07-tactical-lidar': [async (r) => { await r.tactical('lahaina'); await r.run(() => window.__game.getState().setVisionMode('lidar')); await r.until((t) => t.near < 330, { drop: false, alt: 100 }); }, 5],
  '08-mission-debrief': [SHOTS.debrief.setup, 60],
  '09-split-view-feeds': [(r) => split(r, 'blacksummer'), 6],
  '10-night-swarm': [async (r) => { await r.tactical('chongqing'); await r.until((t) => t.near < 300, { drop: false, alt: 100 }); }, 5],
  '11-river-scoop': [async (r) => { await SHOTS.scoop.setup(r); for (let i = 0; i < 300 && !(await r.state()).scooping; i++) { await SHOTS.scoop.frame(r); await r.skip(1, 1000 / FPS); } await r.skip(14, 1000 / FPS); }, 5],
  '12-phone-globe': [async (r) => {
    await r.run(() => window.__game.getState().startScenario('paradise'));
    await r.page.waitForTimeout(4500);
    await r.run(() => { const G = window.__game, f = G.getState().fires[0]; G.getState().dispatchTo(f.id); G.getState().select({ type: 'fire', id: f.id }); });
    await r.page.waitForTimeout(2500);
    await r.run(() => window.__startManual());
  }, 3, UPRIGHT],
  '13-phone-drone': [async (r) => { await r.tactical('paradise'); await r.until((t) => t.near < 330, { drop: false, alt: 95 }); }, 5, UPRIGHT],
  '14-phone-drone-sideways': [async (r) => { await r.tactical('blacksummer'); await r.until((t) => t.drops > 0, { alt: 95 }); await r.skip(26, 1000 / FPS); }, 4, SIDEWAYS],
  '15-blitz-select': [async (r) => { await r.run(() => { const s = window.__game.getState(); s.openBlitz(); s.pickBlitz({ country: 'CAN', missionId: 'fortmcmurray' }); }); await r.page.waitForTimeout(4500); await r.run(() => window.__startManual()); }, 3],
  '16-blitz-flight': [async (r) => { await r.blitz('AUS', 'blacksummer', 2); await r.until((t) => t.near < 150, { drop: false, alt: 74 }); await r.until((t) => t.near < 60, { alt: 74 }); await r.skip(12, 1000 / FPS); }, 4],
  '17-phone-blitz': [async (r) => { await r.run(() => { const s = window.__game.getState(); s.openBlitz(); s.pickBlitz({ country: 'BRA', missionId: 'pantanal' }); }); await r.page.waitForTimeout(4500); await r.run(() => window.__startManual()); }, 3, UPRIGHT],
  // 18 is a montage of how-to-play frames.
  '19-mission-briefing': [async (r) => { await r.page.locator('.mission-card').first().click(); await r.page.waitForTimeout(3000); await r.run(() => window.__startManual()); }, 3],
  '20-landing-page': [async (r) => { await r.page.goto(new URL('/', BASE).href); await r.page.waitForTimeout(9000); await r.run(() => window.__startManual()); }, 3],
  '21-firefighter-select': [async (r) => { await r.run(() => { const s = window.__game.getState(); s.openBlitz('firefighter'); s.pickBlitz({ country: 'AUS', missionId: 'blacksummer' }); }); await r.page.waitForTimeout(4500); await r.run(() => window.__startManual()); }, 3],
  '22-firefighter-blitz': [(r) => r.onFoot('AUS', 'blacksummer', 6), 6],
  '23-phone-firefighter': [(r) => r.onFoot('BRA', 'pantanal', 7), 6, UPRIGHT],
  '24-firefighter-night': [(r) => r.onFoot('CHN', 'chongqing', 6), 6],
};

async function record(id) {
  const shot = SHOTS[id], dir = path.join(HERE, 'frames', id), n = Math.round(shot.dur * FPS), t0 = Date.now();
  fs.mkdirSync(dir, { recursive: true });
  const r = await Rig.open({ tier: shot.tier });
  if (shot.body) await r.run((c) => document.body.classList.add(c), shot.body);
  await shot.setup(r);
  await r.run(({ cap, card }) => {
    const c = document.createElement('div');
    c.id = card ? 'tr-card' : 'tr-cap';
    c.innerHTML = card ? card.map((t, i) => `<div class="t${i + 1}">${t}</div>`).join('') : `<span>${cap}</span>`;
    document.body.appendChild(c);
  }, { cap: shot.cap, card: shot.card });
  for (let f = 0; f < n; f++) {
    await shot.frame?.(r, f / FPS, f);
    await r.run((a) => { document.querySelector('#tr-cap, #tr-card').style.opacity = a; }, id === 'end' ? pct(f / 10) : pct(Math.min(f / 9, (n - 1 - f) / 9)));
    await r.step();
    await r.page.screenshot({ path: path.join(dir, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
  }
  console.log(`${id}: ${n} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s${r.errors.length ? ` ERRORS ${r.errors[0]}` : ''}`);
  await r.browser.close();
}

async function still(id) {
  const [setup, frames, screen] = STILLS[id], dir = path.join(HERE, 'frames', 'stills');
  fs.mkdirSync(dir, { recursive: true });
  const r = await Rig.open({ w: 1600, h: 900, dpr: 2, ...screen });
  await setup(r);
  if (!r.keep) await r.release();
  await r.step(frames);
  await r.page.screenshot({ path: path.join(dir, `${id}.png`) });
  console.log(`${id}${r.errors.length ? ` ERRORS ${r.errors[0]}` : ''}`);
  await r.browser.close();
}

const ids = process.argv.slice(2);
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const id of ids.length ? ids : [...Object.keys(SHOTS), ...Object.keys(STILLS)]) await (SHOTS[id] ? record(id) : still(id));
