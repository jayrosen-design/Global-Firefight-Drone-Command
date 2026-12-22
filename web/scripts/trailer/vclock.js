// Deterministic frame stepping. After __startManual(), requestAnimationFrame callbacks only run on __step(ms),
// and performance.now(), timers of 50 ms or more and CSS animations all follow that virtual clock, so slow
// software rendering still records at true speed. Set window.__skip to step the game without drawing.
(() => {
  const realNow = performance.now.bind(performance), realRaf = window.requestAnimationFrame.bind(window);
  const realSet = window.setTimeout.bind(window), realClear = window.clearTimeout.bind(window), realEvery = window.setInterval.bind(window);
  const timers = new Map(), born = new WeakMap();
  let manual = false, vt = 0, q = [], id = 1e9;
  const add = (fn, ms, every, args) => { timers.set(++id, { fn, at: vt + ms, every, args }); return id; };
  performance.now = () => (manual ? vt : realNow());
  window.requestAnimationFrame = (cb) => { if (!manual) return realRaf(cb); q.push(cb); return q.length; };
  window.setTimeout = (fn, ms = 0, ...args) => (manual && ms >= 50 ? add(fn, ms, 0, args) : realSet(fn, ms, ...args));
  window.setInterval = (fn, ms = 0, ...args) => (manual && ms >= 50 ? add(fn, ms, ms, args) : realEvery(fn, ms, ...args));
  window.clearTimeout = window.clearInterval = (t) => { if (!timers.delete(t)) realClear(t); };
  window.__startManual = () => { vt = realNow(); manual = true; };
  window.__step = (ms) => {
    vt += ms;
    for (const [k, t] of [...timers]) {
      if (t.at > vt) continue;
      if (t.every) t.at += t.every; else timers.delete(k);
      t.fn(...t.args);
    }
    for (const a of document.getAnimations()) {
      if (!born.has(a)) { born.set(a, vt); a.pause(); }
      const at = vt - born.get(a);
      if (at >= a.effect.getComputedTiming().endTime) a.finish(); else a.currentTime = at;
    }
    const cbs = q; q = [];
    for (const cb of cbs) { try { cb(vt); } catch (e) { console.error(e); } }
    return cbs.length;
  };
  for (const f of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const P = WebGL2RenderingContext.prototype, o = P[f];
    P[f] = function (...a) { if (!window.__skip) o.apply(this, a); };
  }
})();
