/** Media queries shared by Tailwind (`compact:`, `touch:`, `@screen`) and the components that render something different. */
export const SCREENS = {
  /** Phones in either direction, and tablets held in the hand: the HUD folds into buttons and pull-up sheets. */
  compact: '(max-width: 900px), (max-height: 520px), (pointer: coarse) and (max-width: 1200px)',
  /** Fingers, not a mouse: on-screen flying controls and finger-sized targets. */
  touch: '(pointer: coarse)',
  /** Low desktop windows (a small laptop): the globe panels drop their extras so they don't overlap. */
  short: '(max-height: 760px)',
};
