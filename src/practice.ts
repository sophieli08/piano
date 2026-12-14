import { noteName } from "./noteNames";
import type { NoteEvent } from "./types";

interface Step {
  beat: number;
  notes: number[];
}

function scoreSteps(notes: NoteEvent[], start: number): Step[] {
  const steps: Step[] = [];
  for (const note of notes) {
    if (note.start < start - 0.025) continue;
    const last = steps.at(-1);
    if (last && note.start - last.beat <= 0.025) {
      if (!last.notes.includes(note.midi)) last.notes.push(note.midi);
    } else {
      steps.push({ beat: note.start, notes: [note.midi] });
    }
  }
  return steps;
}

// Interpolate spectral peaks between FFT bins, then screen out piano overtones.
function pitches(spectrum: Float32Array, binHz: number, expected: number[]): number[] {
  let loudest = -Infinity;
  for (const db of spectrum) loudest = Math.max(loudest, db);
  const floor = Math.max(-70, loudest - 27);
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
      return multiple >= 2 && multiple <= 12 && db < lower.db + (expected.includes(midi) ? 3 : 14) &&
        Math.abs(1200 * Math.log2(hz / (multiple * lower.hz))) < 45;
    });
    if (!overtone) peaks.push({ midi, hz, db });
  }
  return peaks.map(p => p.midi);
}

export class MicPractice {
  private session?: AbortController;

  constructor(
    private button: HTMLButtonElement,
    private feedback: HTMLElement,
    private seek: (beat: number) => void,
  ) {}

  get active() { return !!this.session; }

  stop(message = "") {
    this.session?.abort();
    this.session = undefined;
    this.button.textContent = "practice with mic";
    this.button.setAttribute("aria-pressed", "false");
    this.feedback.textContent = message;
    this.feedback.hidden = !message;
  }

  async start(notes: NoteEvent[], start: number) {
    this.stop();
    const steps = scoreSteps(notes, start);
    if (!steps.length) return this.stop("no notes ahead for the selected hands");
    const session = new AbortController();
    this.session = session;
    this.button.textContent = "stop listening";
    this.button.setAttribute("aria-pressed", "true");
    this.feedback.hidden = false;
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
      analyser.fftSize = 4096;
      analyser.smoothingTimeConstant = 0;
      audio.createMediaStreamSource(stream).connect(analyser);
      const spectrum = new Float32Array(analyser.frequencyBinCount);
      const wave = new Float32Array(analyser.fftSize);
      const blocked = new Set<number>();
      let pos = 0, stable = 0, lastMatch = -Infinity, previousRms = 0, previousHeard = "";
      this.seek(steps[0].beat);
      const frame = (time: number) => {
        if (session.signal.aborted) return;
        analyser.getFloatFrequencyData(spectrum);
        analyser.getFloatTimeDomainData(wave);
        let energy = 0;
        for (let i = wave.length - 512; i < wave.length; i++) energy += wave[i] ** 2;
        const rms = Math.sqrt(energy / 512);
        const expected = steps[pos].notes;
        const heard = rms < 0.002 ? [] : pitches(spectrum, audio.sampleRate / analyser.fftSize, expected);
        // Require a release or a fresh attack to count a repeated note.
        if (rms > previousRms * 1.8 && rms > 0.006 && time - lastMatch > 120) blocked.clear();
        previousRms = rms;
        for (const midi of blocked) if (!heard.includes(midi)) blocked.delete(midi);
        const played = heard.filter(n => !blocked.has(n));
        const names = heard.map(noteName).join(" + ");
        const matches = expected.every(n => played.includes(n)) && played.every(n => expected.includes(n));
        stable = matches ? (names === previousHeard ? stable + 1 : 1) : 0;
        previousHeard = names;
        if (stable >= 2 && time - lastMatch > 85) {
          for (const midi of heard) blocked.add(midi);
          pos++;
          if (pos === steps.length) return this.stop(`finished · ${pos} of ${pos} matched`);
          this.seek(steps[pos].beat);
          lastMatch = time;
          stable = 0;
        }
        const target = steps[pos].notes.map(noteName).join(" + ");
        const message = `${pos} of ${steps.length} matched · play ${target}` + (names ? ` · heard ${names}` : "");
        if (this.feedback.textContent !== message) this.feedback.textContent = message;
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
