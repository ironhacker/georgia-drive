/**
 * World layout in metres. -Z is "north": the learner drives north up a side street
 * to a two-way stop at the origin. The main road runs along X and has no stop sign.
 * Traffic keeps right, so the learner's lane is x in [0, LANE].
 */
export const LANE = 3.6;
export const STOP_LINE = 9.7; // near edge of the line, as the learner reaches it
export const START_Z = 100;
export const FT = 0.3048;
export const MPH = 0.44704;
export const SIDE_LIMIT = 30 * MPH;
export const MAIN_LIMIT = 35 * MPH;

export type Route = 'left' | 'straight' | 'right';
export type Signal = 'left' | 'right' | 'off';
