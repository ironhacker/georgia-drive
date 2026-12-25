/**
 * What the lesson checks. `law` items cite Georgia Code; `habit` items are safe-driving practice.
 *
 * confirmed: false means the wording has NOT been compared with the official text. The build
 * environment could not open those sites, so summaries came from search excerpts. Compare each
 * with the source, then flip the flag. Unconfirmed items are marked in the lesson review.
 */
export type RuleId = 'stop' | 'yield' | 'signal' | 'speed' | 'lane' | 'look';
export interface Rule { title: string; text: string; kind: 'law' | 'habit'; cite: string; url: string; confirmed: boolean }

const code = (article: number, s: string) =>
  `https://law.justia.com/codes/georgia/title-40/chapter-6/article-${article}/section-${s}/`;

export const RULES: Record<RuleId, Rule> = {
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
};
export const RULE_ORDER: RuleId[] = ['stop', 'yield', 'look', 'signal', 'speed', 'lane'];
