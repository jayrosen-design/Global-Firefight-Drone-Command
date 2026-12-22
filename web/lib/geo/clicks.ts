import { isTouch } from '@/lib/device';

/** Pixels the pointer may move between down and up for a globe click to count (larger = a drag/orbit). */
export const CLICK_DRAG_TOLERANCE_PX = 5;
/** A fingertip rolls further than a mouse slips. */
const TAP_TOLERANCE_PX = 14;
export const isDrag = (e: { delta: number }) => e.delta > (isTouch() ? TAP_TOLERANCE_PX : CLICK_DRAG_TOLERANCE_PX);
