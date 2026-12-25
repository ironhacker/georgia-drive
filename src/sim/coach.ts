import { FT, LANE, Route, Signal, STOP_LINE } from './layout';
import { Monitor } from './monitor';
import { FRONT, Vehicle } from './vehicle';

/** Chooses what the instructor says. Each line is said once, and it never tells the learner when to go. */
export class Coach {
  line = '';
  private said = new Set<string>();
  constructor(private route: Route, private guided: boolean) {
    this.say('start', `At the stop sign, ${route === 'straight' ? 'go straight across' : `turn ${route}`}.` +
      (guided ? ' Ease onto the gas when ready.' : ''));
  }
  private say(key: string, text: string) {
    if (this.said.has(key)) return false;
    this.said.add(key); this.line = text;
    return true;
  }
  step(v: Vehicle, m: Monitor, signal: Signal) {
    if (!this.guided) return;
    const front = v.point(FRONT, 0)[1], toTurn = front - LANE;
    if (!m.crossedLine) {
      if (toTurn < 165 * FT && this.route !== 'straight' && signal !== this.route &&
        this.say('signal', `Signal ${this.route} now. Georgia asks for at least 100 feet.`)) return;
      if (front < STOP_LINE + 28 && this.say('brake', 'Stop sign ahead. Brake early and gently.')) return;
      if (m.stopped && this.say('look', 'Good stop. Look left, right, then left again.')) return;
      if (v.v < 0.05 && front > STOP_LINE + 4 && front < STOP_LINE + 15 &&
        this.say('short', 'A little far back. Roll up to the line and stop again.')) return;
    }
    if (m.crossedLine && !m.stopped && this.say('missed', 'That needed a full stop. Stop now if it is safe.')) return;
    if (m.stopped && !m.entered && m.checkedLeftRightLeft &&
      this.say('gap', 'Go only when no car is close enough to have to brake for you.')) return;
    if (m.entered && Math.hypot(v.x, v.z) > 18) this.say('away', 'Settle in the middle of your lane and build speed smoothly.');
  }
}
