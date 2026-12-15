import { noteName } from "./noteNames";
import type { NoteEvent } from "./types";
import { Lesson, type Hands, type Step } from "./steps";

// Interpolate spectral peaks between FFT bins, then screen out piano overtones.
function pitches(spectrum: Float32Array, binHz: number, expected: number[]): number[] {
  let loudest = -Infinity;
  for (const db of spectrum) loudest = Math.max(loudest, db);
  const floor = Math.max(-70, loudest - 21);
  const peaks: { midi: number; hz: number; db: number }[] = [];
  for (let i = Math.max(2, Math.floor(26 / binHz)); i * binHz < 4250 && i + 1 < spectrum.length; i++) {
    const db = spectrum[i], left = spectrum[i - 1], right = spectrum[i + 1];
    if (db < floor || db <= left || db < right) continue;
    const hz = (i + 0.5 * (left - right) / (left - 2 * db + right)) * binHz;
    const pitch = 69 + 12 * Math.log2(hz / 440);
    const midi = Math.round(pitch);
    if (midi < 21 || midi > 108 || Math.abs(midi - pitch) > 0.45) continue;
    const overtone = peaks.some(lower => {
      const multiple = Math.round(hz / lower.hz);
      return multiple >= 2 && multiple <= 24 && db < lower.db + (expected.includes(midi) ? 3 : 22) &&
        Math.abs(1200 * Math.log2(hz / (multiple * lower.hz))) < (multiple <= 4 ? 42 : 60);
    });
    if (!overtone) peaks.push({ midi, hz, db });
  }
  return peaks.map(p => p.midi);
}

export class Practice {
  private session?: AbortController;
  private lesson?: Lesson;
  private mode: "keys" | "mic" = "keys";

  constructor(
    private button: HTMLElement,
    private feedback: HTMLElement,
    private seek: (beat: number) => void,
    private highlight: (notes: Step["notes"]) => void,
    private hints: () => Map<number, string>,
  ) {}

  get active() { return !!this.session; }
  get listening() { return this.active && this.mode === "mic"; }

  stop(message = "") {
    this.session?.abort();
    this.session = undefined;
    this.lesson = undefined;
    this.highlight(new Map());
    this.button.removeAttribute("data-active");
    this.button.textContent = "learn";
    this.feedback.textContent = message;
    this.feedback.hidden = !message;
  }

  refresh(heard = "") {
    const lesson = this.lesson;
    if (!lesson?.current) return;
    const hints = this.listening ? undefined : this.hints();
    const target = [...lesson.remaining().keys()].map(m => {
      const key = hints?.get(m);
      return noteName(m) + (key ? " [" + key + "]" : "");
    }).join(" + ");
    const hand = lesson.hands === "both" ? "both hands" : lesson.hands + " hand";
    const message = hand + " / " + lesson.position + " of " + lesson.steps.length + " matched / play " + target +
      (heard ? " / heard " + heard : "");
    if (this.feedback.textContent !== message) this.feedback.textContent = message;
  }

  private showStep(lesson: Lesson) {
    if (!lesson.current) return this.stop("finished / " + lesson.steps.length + " matched");
    this.seek(lesson.current.beat);
    this.highlight(lesson.current.notes);
    this.refresh();
  }

  press(midi: number) {
    const lesson = this.lesson;
    if (!lesson || this.listening) return;
    if (lesson.press(midi)) {
      lesson.advance();
      this.showStep(lesson);
    } else {
      this.highlight(lesson.remaining());
      this.refresh(noteName(midi));
    }
  }

  async start(notes: NoteEvent[], start: number, hands: Hands, mode: "keys" | "mic") {
    this.stop();
    const lesson = new Lesson(notes, start, hands);
    if (!lesson.current) return this.stop("no notes ahead for this hand. rewind or choose another hand.");
    const session = new AbortController();
    this.session = session;
    this.mode = mode;
    this.lesson = lesson;
    this.button.setAttribute("data-active", "");
    this.button.textContent = "stop";
    this.feedback.hidden = false;
    this.showStep(lesson);
    if (mode === "keys") return;
    this.feedback.textContent = "waiting for microphone access…";
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("microphone access is unavailable in this browser");
      const audio = new AudioContext({ latencyHint: "interactive", sampleRate: 32000 });
      session.signal.addEventListener("abort", () => { void audio.close(); }, { once: true });
      await audio.resume();
      if (session.signal.aborted) return;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const release = () => stream.getTracks().forEach(track => track.stop());
      if (session.signal.aborted) { release(); return; }
      session.signal.addEventListener("abort", release, { once: true });
      stream.getAudioTracks()[0].addEventListener("ended", () => this.stop("microphone disconnected"), { signal: session.signal });
      const analyser = audio.createAnalyser();
      analyser.fftSize = hands === "both" ? 8192 : 4096;
      analyser.smoothingTimeConstant = 0;
      audio.createMediaStreamSource(stream).connect(analyser);
      const spectrum = new Float32Array(analyser.frequencyBinCount);
      const wave = new Float32Array(analyser.fftSize);
      const blocked = new Set<number>();
      let stable = 0, lastMatch = -Infinity, recentPeak = 0;
      let previousHeard: string | undefined;
      const frame = (time: number) => {
        if (session.signal.aborted) return;
        analyser.getFloatFrequencyData(spectrum);
        analyser.getFloatTimeDomainData(wave);
        let energy = 0;
        for (let i = wave.length - 512; i < wave.length; i++) energy += wave[i] ** 2;
        const rms = Math.sqrt(energy / 512);
        const expected = [...lesson.current!.notes.keys()];
        const heard = rms < 0.002 ? [] : pitches(spectrum, audio.sampleRate / analyser.fftSize, expected);
        // A sustained piano note can lose its fundamental and then regain it.
        // Re-arm it on silence or a new attack, never on one missing FFT peak.
        if (rms < 0.002 || (rms > recentPeak * 2 && time - lastMatch > 120)) blocked.clear();
        recentPeak = Math.max(rms, recentPeak * 0.94);
        const played = heard.filter(n => !blocked.has(n));
        const names = played.map(noteName).join(" + ");
        // Piano overtones can mask one note of an octave. Accept rolled
        // chords too, but wait for every pitch before moving the cursor.
        const matches = played.length > 0 && played.every(m => lesson.current!.notes.has(m));
        stable = matches ? (names === previousHeard ? stable + 1 : 1) : 0;
        const changed = names !== previousHeard;
        previousHeard = names;
        if (stable >= 2 && time - lastMatch > 85) {
          blocked.clear();
          for (const midi of heard) blocked.add(midi);
          if (lesson.press(...played)) {
            lesson.advance();
            this.showStep(lesson);
            if (session.signal.aborted) return;
          } else {
            this.highlight(lesson.remaining());
            this.refresh();
          }
          lastMatch = time;
          stable = 0;
        } else if (changed) {
          this.refresh(names);
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    } catch (error) {
      if (session.signal.aborted) return;
      const message = error instanceof DOMException && error.name === "NotAllowedError"
        ? "allow microphone access to practice"
        : "couldn't start the microphone. check your input and try again.";
      this.stop(message);
    }
  }
}
