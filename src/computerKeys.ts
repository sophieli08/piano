// Play the piano from a QWERTY keyboard, the usual "virtual piano" layout:
//   W E   T Y U   O P        <- black keys
//  A S D F G H J K L ;       <- white keys, A = C
// Z / X shift an octave, [ / ] shift a semitone.
const LAYOUT: [string, number][] = [
  ["a", 0], ["w", 1], ["s", 2], ["e", 3], ["d", 4], ["f", 5], ["t", 6], ["g", 7],
  ["y", 8], ["h", 9], ["u", 10], ["j", 11], ["k", 12], ["o", 13], ["l", 14], ["p", 15], [";", 16],
];
const SHIFTS = new Map<string, number>([["z", -12], ["x", 12], ["[", -1], ["]", 1]] as const);
const OFFSETS = new Map(LAYOUT);

export class ComputerKeys {
  private base = 60; // A key = middle C
  private held = new Map<string, number>();

  constructor(
    private onPress: (midi: number) => void,
    private onRelease: (midi: number) => void,
    private onOctave: (base: number) => void,
  ) {
    window.addEventListener("keydown", (e) => this.down(e));
    window.addEventListener("keyup", (e) => this.up(e));
    window.addEventListener("blur", () => this.releaseAll());
  }

  /** midi -> label, for printing hints on the keys. */
  hints() {
    const map = new Map<number, string>();
    for (const [k, off] of LAYOUT) if (this.base + off <= 108) map.set(this.base + off, k.toUpperCase());
    return map;
  }

  get octaveBase() {
    return this.base;
  }

  setBase(midi: number) {
    if (!Number.isInteger(midi) || midi < 21 || midi > 108 || midi === this.base) return;
    this.releaseAll();
    this.base = midi;
    this.onOctave(midi);
  }

  private typing(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    return e.metaKey || e.ctrlKey || e.altKey || t.matches("input[type=text], input[type=search], input[type=number], textarea, select");
  }

  private down(e: KeyboardEvent) {
    if (this.typing(e)) return;
    const k = e.key.toLowerCase();
    const shift = SHIFTS.get(k);
    if (shift !== undefined) {
      if (!e.repeat) this.setBase(this.base + shift);
      return;
    }
    const off = OFFSETS.get(k);
    if (off === undefined) return;
    e.preventDefault();
    if (e.repeat || this.held.has(k)) return; // holding a key shouldn't retrigger it
    const midi = this.base + off;
    if (midi > 108) return;
    this.held.set(k, midi);
    this.onPress(midi);
  }

  private up(e: KeyboardEvent) {
    const k = e.key.toLowerCase();
    const midi = this.held.get(k);
    if (midi === undefined) return;
    this.held.delete(k);
    this.onRelease(midi);
  }

  private releaseAll() {
    for (const midi of this.held.values()) this.onRelease(midi);
    this.held.clear();
  }
}
