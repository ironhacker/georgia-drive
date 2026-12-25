/**
 * What the lesson checks. `law` items cite Georgia Code; `habit` items are safe-driving practice.
 *
 * confirmed: false means the wording has NOT been compared with the official text. The build
 * environment could not open those sites, so summaries came from search excerpts. Compare each
 * with the source, then flip the flag. Unconfirmed items are marked in the lesson review.
 */
export type RuleId = 'stop' | 'yield' | 'signal' | 'speed' | 'lane' | 'look' | YardRule;
export type YardRule = 'lines' | 'backStraight' | 'distance' | 'turned' | 'moves' | 'shoulder' | 'inside' | 'straight' | 'curb' | 'contact' | 'behind' | 'slow' | 'parkSignal';
export interface Rule { title: string; text: string; kind: 'law' | 'habit'; cite: string; url: string; confirmed: boolean }

const code = (article: number, s: string) =>
  `https://law.justia.com/codes/georgia/title-40/chapter-6/article-${article}/section-${s}/`;

export const RULES = {
  stop: { title: 'Full stop at the line', kind: 'law', cite: 'O.C.G.A. § 40-6-72(b)', url: code(4, '40-6-72'), confirmed: false,
    text: 'Stop at the marked stop line. With no line, stop before the crosswalk.' },
  yield: { title: 'Yield before you go', kind: 'law', cite: 'O.C.G.A. § 40-6-72(b)', url: code(4, '40-6-72'), confirmed: false,
    text: 'After stopping, yield to any vehicle in the intersection or close enough to be an immediate hazard.' },
  signal: { title: 'Signal your turn', kind: 'law', cite: 'O.C.G.A. § 40-6-123', url: code(6, '40-6-123'), confirmed: false,
    text: 'Signal continuously for at least 100 feet before turning.' },
  speed: { title: 'Speed limit', kind: 'law', cite: 'O.C.G.A. § 40-6-181', url: code(9, '40-6-181'), confirmed: false,
    text: 'Stay at or under the posted limit: 30 mph on this street, 35 mph on the main road.' },
  lane: { title: 'Keep to your lane', kind: 'law', cite: 'O.C.G.A. § 40-6-40, § 40-6-120', url: code(6, '40-6-120'), confirmed: false,
    text: 'Drive on the right half of the road, and finish your turn in the correct lane.' },
  look: { title: 'Look left, right, left', kind: 'habit', cite: 'Safe-driving habit', url: '', confirmed: true,
    text: 'Turn your head to check left, right, then left again before pulling out.' },
} as Record<RuleId, Rule>;
const ROAD_TEST = 'https://dds.georgia.gov/node/33631';
const YARD: Record<YardRule, Rule> = {
  lines: { title: 'Between the lines', kind: 'habit', cite: 'Georgia road test', url: ROAD_TEST, confirmed: false, text: 'Do not cross the boundary lines. The 12 ft lane width is ours.' },
  backStraight: { title: 'Straight and steady', kind: 'habit', cite: 'Georgia road test', url: ROAD_TEST, confirmed: false, text: 'Back up as straight as you can.' },
  distance: { title: 'Back up 50 feet', kind: 'habit', cite: 'Georgia road test', url: ROAD_TEST, confirmed: false, text: 'Back up about 50 feet at a slow speed, no more than 10 mph.' },
  turned: { title: 'Facing the other way', kind: 'habit', cite: 'Georgia road test', url: ROAD_TEST, confirmed: false, text: 'Turn the car around in a narrow space and finish on the right side. The 30 ft street width is ours.' },
  moves: { title: 'Three moves', kind: 'habit', cite: 'Georgia road test', url: ROAD_TEST, confirmed: false, text: 'Forward, back, forward.' },
  shoulder: { title: 'Check before you turn', kind: 'habit', cite: 'Safe-driving habit', url: '', confirmed: true, text: 'Look over your left shoulder before you swing across the street.' },
  inside: { title: 'Inside the space', kind: 'habit', cite: 'Good parking', url: '', confirmed: true, text: 'All four corners between the lines.' },
  straight: { title: 'Parked straight', kind: 'habit', cite: 'Good parking', url: '', confirmed: true, text: 'In line with the space.' },
  curb: { title: 'Close to the curb', kind: 'law', cite: 'O.C.G.A. § 40-6-200', url: 'https://law.justia.com/codes/georgia/title-40/chapter-6/article-10/part-1/section-40-6-200/', confirmed: false,
    text: 'On a two-way road, park with the right wheels within 12 inches of the curb. The road test limit is 18 inches.' },
  contact: { title: 'No bumps', kind: 'habit', cite: 'Good parking', url: '', confirmed: true, text: 'Do not touch other cars or the curb.' },
  behind: { title: 'Look before backing', kind: 'law', cite: 'O.C.G.A. § 40-6-240', url: code(11, '40-6-240'), confirmed: false,
    text: 'Back up only when it is safe. Turn and look behind you before you move, not only at the camera.' },
  slow: { title: 'Walking pace', kind: 'habit', cite: 'Safe-driving habit', url: '', confirmed: true, text: 'Under 10 mph in the lot and under 5 mph in reverse.' },
  parkSignal: { title: 'Signal your move', kind: 'habit', cite: 'Safe-driving habit', url: '', confirmed: true, text: 'Signal toward the space before you turn or back in.' },
};
Object.assign(RULES, YARD);
export const RULE_ORDER: RuleId[] = ['stop', 'yield', 'look', 'signal', 'speed', 'lane'];
