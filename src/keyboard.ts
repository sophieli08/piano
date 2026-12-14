import { isBlack, noteName } from "./noteNames";
import type { Hand } from "./types";

export type PressSource = Hand | "you";

/**
 * The on-screen piano. White keys sit in a flex row; black keys are absolutely
 * positioned on top. A key can be held by several sources at once (song + you).
 */
export class Keyboard {
  private keys = new Map<number, HTMLElement>();
  private holders = new Map<number, Set<PressSource>>();
  private lo = 0;
  private hi = 0;

  constructor(
    private root: HTMLElement,
    private onUserPress: (midi: number) => void,
    private onUserRelease: (midi: number) => void,
  ) {
    this.setRange(48, 84);
    this.bindPointer();
  }

  /** Redraw to cover [lo, hi], widened so it starts on C and ends on B/C. */
  setRange(lo: number, hi: number) {
    lo = lo - (lo % 12);
    hi = hi + ((12 - (hi % 12)) % 12);
    if (lo === this.lo && hi === this.hi) return;
    this.lo = lo;
    this.hi = hi;
    this.root.replaceChildren();
    this.keys.clear();

    const whites = [];
    for (let m = lo; m <= hi; m++) if (!isBlack(m)) whites.push(m);
    const w = 100 / whites.length;

    let whiteIndex = 0;
    for (let m = lo; m <= hi; m++) {
      const el = document.createElement("div");
      el.dataset.midi = String(m);
      const label = document.createElement("span");
      label.className = "name";
      label.textContent = noteName(m);
      const hint = document.createElement("span");
      hint.className = "hint";
      el.append(hint, label);
      if (isBlack(m)) {
        el.className = "key black";
        el.style.left = `${whiteIndex * w - w * 0.3}%`;
        el.style.width = `${w * 0.6}%`;
      } else {
        el.className = "key white";
        el.style.left = `${whiteIndex * w}%`;
        el.style.width = `${w}%`;
        whiteIndex++;
      }
      this.root.append(el);
      this.keys.set(m, el);
    }
    for (const [m, set] of this.holders) if (set.size) this.paint(m);
  }

  get range() {
    return [this.lo, this.hi] as const;
  }

  /** Show which computer key plays each piano key. */
  setHints(map: Map<number, string>) {
    for (const [m, el] of this.keys) {
      (el.querySelector(".hint") as HTMLElement).textContent = map.get(m) ?? "";
    }
  }

  press(midi: number, source: PressSource) {
    let set = this.holders.get(midi);
    if (!set) this.holders.set(midi, (set = new Set()));
    set.add(source);
    this.paint(midi);
  }

  release(midi: number, source: PressSource) {
    this.holders.get(midi)?.delete(source);
    this.paint(midi);
  }

  releaseAll(source: PressSource) {
    for (const [m, set] of this.holders) if (set.delete(source)) this.paint(m);
  }

  private paint(midi: number) {
    const el = this.keys.get(midi);
    if (!el) return;
    const set = this.holders.get(midi) ?? new Set();
    el.classList.toggle("down", set.size > 0);
    el.classList.toggle("right", set.has("right"));
    el.classList.toggle("left", set.has("left"));
    el.classList.toggle("you", set.has("you"));
  }

  private bindPointer() {
    const held = new Map<number, number>(); // pointerId -> midi
    const keyAt = (e: PointerEvent) => {
      const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>(".key");
      return el && this.root.contains(el) ? Number(el.dataset.midi) : undefined;
    };
    const down = (id: number, m: number) => {
      held.set(id, m);
      this.onUserPress(m);
    };
    const up = (id: number) => {
      const m = held.get(id);
      if (m === undefined) return;
      held.delete(id);
      this.onUserRelease(m);
    };
    this.root.addEventListener("pointerdown", (e) => {
      const m = keyAt(e);
      if (m === undefined) return;
      e.preventDefault();
      this.root.setPointerCapture(e.pointerId);
      down(e.pointerId, m);
    });
    // Sliding across keys while held plays each one (glissando).
    this.root.addEventListener("pointermove", (e) => {
      if (!held.has(e.pointerId)) return;
      const m = keyAt(e);
      if (m !== undefined && m !== held.get(e.pointerId)) {
        up(e.pointerId);
        down(e.pointerId, m);
      }
    });
    for (const type of ["pointerup", "pointercancel"] as const) {
      this.root.addEventListener(type, (e) => up(e.pointerId));
    }
  }
}
