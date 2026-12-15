import type { Hand, NoteEvent } from "./types";

export type Hands = Hand | "both";
export interface Step {
  beat: number;
  notes: Map<number, Hand>;
}

// Group near-simultaneous attacks, keeping repeated notes on separate beats.
export function scoreSteps(notes: NoteEvent[], start: number, hands: Hands): Step[] {
  const steps: Step[] = [];
  const selected = notes.filter(n => (hands === "both" || n.hand === hands) && n.start >= start - 0.025);
  for (const note of selected.sort((a, b) => a.start - b.start)) {
    let step = steps.at(-1);
    if (!step || note.start - step.beat > 0.025) {
      step = { beat: note.start, notes: new Map() };
      steps.push(step);
    }
    step.notes.set(note.midi, note.hand);
  }
  return steps;
}

export class Lesson {
  readonly hands: Hands;
  readonly steps: Step[];
  position = 0;
  private played = new Set<number>();

  constructor(notes: NoteEvent[], start: number, hands: Hands) {
    this.hands = hands;
    this.steps = scoreSteps(notes, start, hands);
  }

  get current(): Step | undefined { return this.steps[this.position]; }

  // A mouse can play a chord one pitch at a time. A wrong pitch resets the chord.
  press(...pitches: number[]) {
    if (pitches.some(midi => !this.current?.notes.has(midi))) {
      this.played.clear();
      return false;
    }
    for (const midi of pitches) this.played.add(midi);
    return this.matches([...this.played]);
  }

  matches(played: number[]) {
    const expected = this.current?.notes;
    return !!expected && expected.size === played.length && [...expected.keys()].every(n => played.includes(n));
  }

  advance() {
    this.played.clear();
    this.position++;
  }

  remaining() {
    return new Map([...this.current?.notes ?? []].filter(([m]) => !this.played.has(m)));
  }
}
