/**
 * On-screen stick, −1…1 like the gamepad's: + throttle forward, + turn left. The HUD writes it, the flight loop reads it.
 * `look` is on foot only: how far the spraying thumb has slid since it was last read, + left.
 */
export const touchStick = { throttle: 0, turn: 0, boost: false, look: 0 };
