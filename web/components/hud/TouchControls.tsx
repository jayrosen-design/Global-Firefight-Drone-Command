'use client';
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';
import { touchStick } from '@/lib/touchStick';

/** Travel of the stick in pixels, and how far past it (straight ahead) kicks in the boost. */
const REACH = 52;
const BOOST_AT = 1.35;
const DEAD = 0.12;

/** Pixels a thumb slides to turn the view by one radian, on foot. */
const LOOK = 190;

/** Two-thumb flying: a stick that appears under the left thumb, buttons under the right. */
export function TouchControls({ armed, onTarget, survivor, hint }: { armed: boolean; onTarget: boolean; survivor: boolean; hint: boolean }) {
  return (
    <div className="touch" onContextMenu={(e) => e.preventDefault()}>
      <Stick hint={hint && 'STEER'} label="Flight stick" />
      <div className="touch__pad">
        {survivor && <Hold k="r" className="touch__btn--lift">LIFT</Hold>}
        <div className="touch__climb">
          <Hold k="e" label="Climb">▲</Hold>
          <Hold k="q" label="Descend">▼</Hold>
        </div>
        <Hold k=" " className={`touch__btn--drop ${onTarget ? 'is-hot' : ''} ${armed ? '' : 'is-empty'}`}>DROP</Hold>
      </div>
    </div>
  );
}

/** On foot: the same stick runs, holding the button sprays, and sliding the right thumb anywhere turns the view. */
export function FootControls({ armed, onTarget, hint }: { armed: boolean; onTarget: boolean; hint: boolean }) {
  return (
    <div className="touch" onContextMenu={(e) => e.preventDefault()}>
      <Stick hint={hint && 'RUN'} label="Running stick" />
      <Look />
      <div className="touch__pad">
        <Hold k=" " look className={`touch__btn--drop touch__btn--spray ${onTarget ? 'is-hot' : ''} ${armed ? '' : 'is-empty'}`}>SPRAY</Hold>
      </div>
    </div>
  );
}

const centre = () => void Object.assign(touchStick, { throttle: 0, turn: 0, boost: false, look: 0 });

/** Turns the view with the thumb that starts here. */
function Look() {
  const last = useRef<{ id: number; x: number } | null>(null);
  const end = (e: PointerEvent) => void (last.current?.id === e.pointerId && (last.current = null));
  return (
    <div
      className="touch__look"
      onPointerDown={(e) => {
        if (last.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        last.current = { id: e.pointerId, x: e.clientX };
      }}
      onPointerMove={(e) => {
        if (last.current?.id !== e.pointerId) return;
        touchStick.look -= (e.clientX - last.current.x) / LOOK;
        last.current.x = e.clientX;
      }}
      onPointerUp={end}
      onPointerCancel={end}
    />
  );
}

function Stick({ hint, label }: { hint: string | false; label: string }) {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const from = useRef<{ id: number; x: number; y: number } | null>(null);
  const release = () => {
    from.current = null;
    centre();
    base.current?.removeAttribute('style');
    base.current?.classList.remove('is-held', 'is-boost');
    knob.current?.removeAttribute('style');
  };
  useEffect(() => centre, []);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (from.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    from.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    const zone = e.currentTarget.getBoundingClientRect();
    Object.assign(base.current!.style, { left: `${e.clientX - zone.left}px`, top: `${e.clientY - zone.top}px`, bottom: 'auto' });
    base.current!.classList.add('is-held');
  };
  const move = (e: PointerEvent) => {
    const o = from.current;
    if (!o || o.id !== e.pointerId) return;
    const dx = (e.clientX - o.x) / REACH, dy = (e.clientY - o.y) / REACH, len = Math.hypot(dx, dy), k = len > 1 ? 1 / len : 1;
    const axis = (v: number) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));
    touchStick.throttle = -axis(dy * k);
    touchStick.turn = -axis(dx * k);
    touchStick.boost = -dy > BOOST_AT;
    base.current!.classList.toggle('is-boost', touchStick.boost);
    knob.current!.style.transform = `translate(${dx * k * REACH}px, ${dy * k * REACH}px)`;
  };
  const up = (e: PointerEvent) => from.current?.id === e.pointerId && release();
  return (
    <div className="touch__zone" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label={label}>
      <div ref={base} className="touch__stick">
        <div ref={knob} className="touch__knob" />
        {hint && <span>{hint}</span>}
      </div>
    </div>
  );
}

/** Button that holds down the key it stands for, so every control keeps a single handler. */
function Hold({ k, label, look = false, className = '', children }: { k: string; label?: string; look?: boolean; className?: string; children: ReactNode }) {
  const held = useRef(false);
  const x = useRef(0);
  const press = (on: boolean) => {
    if (on === held.current) return;
    held.current = on;
    window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key: k }));
  };
  useEffect(() => () => {
    if (held.current) window.dispatchEvent(new KeyboardEvent('keyup', { key: k }));
  }, [k]);
  return (
    <button
      className={`touch__btn ${className}`}
      aria-label={label}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        x.current = e.clientX;
        press(true);
      }}
      onPointerMove={look ? (e) => {
        if (!held.current) return;
        touchStick.look -= (e.clientX - x.current) / LOOK;
        x.current = e.clientX;
      } : undefined}
      onPointerUp={() => press(false)}
      onPointerCancel={() => press(false)}
    >
      {children}
    </button>
  );
}
