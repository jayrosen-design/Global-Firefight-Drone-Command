/** Game controller support: proportional stick flying, buttons that press the matching keys, and rumble. */

import { isTouch } from './device';

/** Standard-mapping button → the key it stands for, so every control keeps a single handler. */
const BUTTON_KEYS: Record<number, string> = { 0: ' ', 1: 'c', 2: 'r', 3: 'v', 5: 'n', 6: 'Shift', 7: ' ', 8: 'Escape', 9: 'p' };
const DEAD = 0.14;
const axis = (v = 0) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));
// Browsers leave getGamepads out on plain-HTTP origins.
export const connectedPad = () => navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard') ?? null;

export class GamepadInput {
  /** Stick positions, −1…1: + throttle forward, + turn left, + climb up, + look left (the last two are the right stick). */
  throttle = 0;
  turn = 0;
  climb = 0;
  look = 0;
  private held = new Set<string>();

  poll() {
    const p = connectedPad();
    this.throttle = -axis(p?.axes[1]);
    this.turn = -axis(p?.axes[0]);
    this.climb = -axis(p?.axes[3]);
    this.look = -axis(p?.axes[2]);
    const now = new Set(p?.buttons.flatMap((b, i) => (b.pressed && BUTTON_KEYS[i] ? [BUTTON_KEYS[i]] : [])));
    for (const key of now) if (!this.held.has(key)) window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    for (const key of this.held) if (!now.has(key)) window.dispatchEvent(new KeyboardEvent('keyup', { key }));
    this.held = now;
  }

  rumble(strength: number, ms: number) {
    if (isTouch()) navigator.vibrate?.(ms * strength * 0.3);
    void connectedPad()?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 });
  }
}
