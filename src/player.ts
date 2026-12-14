import * as Tone from "tone";
import { noteName } from "./noteNames";
import type { Hand, NoteEvent, Song } from "./types";

export interface PlayerHooks {
  press(midi: number, hand: Hand): void;
  release(midi: number, hand: Hand): void;
  cursor(step: number): void;
  stopped(): void;
}

/**
 * Schedules a Song on Tone's Transport. Everything is placed in ticks (beats * PPQ),
 * so changing transport bpm speeds the whole song up or down, even mid-play.
 */
export class Player {
  private transport = Tone.getTransport();
  private song?: Song;
  private speed = 1;
  private voices = new Map<number, NoteEvent>();
  private held = new Map<string, number>(); // "hand:midi" -> overlapping count
  readonly sound: Record<Hand, boolean> = { right: true, left: true };
  private swing = false;

  constructor(
    private sampler: Tone.Sampler,
    private hooks: PlayerHooks,
  ) {
    // Notes still held when a loop jumps back would never get their release event.
    this.transport.on("loop", (time) => {
      this.releaseVoices(time);
      Tone.getDraw().schedule(() => this.clearKeys(), time);
    });
  }

  private ticks = (beat: number) => `${Math.round(beat * this.transport.PPQ)}i`;

  /**
   * Swing: within each beat, the off-beat eighth lands 2/3 of the way through instead
   * of halfway. Stretching the first half and squashing the second keeps every note in order.
   */
  private time = (beat: number) => {
    if (!this.swing) return beat;
    const whole = Math.floor(beat);
    const f = beat - whole;
    return whole + (f <= 0.5 ? f * (4 / 3) : 2 / 3 + (f - 0.5) * (2 / 3));
  };

  setSwing(on: boolean) {
    if (on === this.swing) return;
    const pos = this.position;
    const wasPlaying = this.playing;
    this.swing = on;
    if (!this.song) return;
    this.load(this.song);
    this.seek(pos);
    if (wasPlaying) this.play();
  }

  load(song: Song, swing = this.swing) {
    this.swing = swing;
    this.stop();
    this.transport.cancel();
    this.song = song;
    this.transport.loop = false;
    this.setSpeed(this.speed);

    for (const n of song.notes) {
      const start = this.time(n.start);
      const end = this.time(n.start + n.duration);
      this.transport.schedule((time) => {
        if (this.sound[n.hand] && this.sampler.loaded) {
          const pitch = noteName(n.midi);
          if (this.voices.has(n.midi)) this.sampler.triggerRelease(pitch, time);
          this.sampler.triggerAttack(pitch, time, n.velocity);
          this.voices.set(n.midi, n);
        }
        Tone.getDraw().schedule(() => this.down(n.midi, n.hand), time);
      }, this.ticks(start));
      // Release on the transport clock so speed changes also affect held notes.
      this.transport.schedule((time) => {
        if (this.voices.get(n.midi) !== n) return; // already struck again
        this.sampler.triggerRelease(noteName(n.midi), time);
        this.voices.delete(n.midi);
      }, this.ticks(this.time(n.start + (n.soundDuration ?? n.duration))));
      this.transport.schedule((time) => {
        Tone.getDraw().schedule(() => this.up(n.midi, n.hand), time);
      }, this.ticks(start + (end - start) * 0.95)); // tiny gap so repeated notes visibly re-press
    }
    song.cursorBeats?.forEach((beat, i) => {
      if (i === 0) return;
      this.transport.schedule((time) => Tone.getDraw().schedule(() => this.hooks.cursor(i), time), this.ticks(this.time(beat)));
    });
    this.transport.schedule((time) => {
      Tone.getDraw().schedule(() => this.stop(), time);
    }, this.ticks(this.time(song.length) + 0.5));
  }

  get playing() {
    return this.transport.state === "started";
  }

  /** Current position in beats. */
  get position() {
    return this.untime(this.transport.ticks / this.transport.PPQ);
  }

  private untime(t: number) {
    if (!this.swing) return t;
    const whole = Math.floor(t);
    const f = t - whole;
    return whole + (f <= 2 / 3 ? f * 0.75 : 0.5 + (f - 2 / 3) * 1.5);
  }

  get length() {
    return this.song?.length ?? 0;
  }

  play() {
    if (!this.song) return;
    if (this.position >= this.song.length) this.seek(0);
    this.transport.start();
  }

  pause() {
    this.transport.pause();
    this.cancelPlayback();
  }

  stop() {
    this.transport.stop();
    this.transport.ticks = 0;
    this.cancelPlayback();
    this.hooks.cursor(0);
    this.hooks.stopped();
  }

  seek(beat: number) {
    const wasPlaying = this.playing;
    if (wasPlaying) this.transport.pause();
    this.cancelPlayback();
    this.transport.ticks = Math.round(this.time(beat) * this.transport.PPQ);
    this.hooks.cursor(this.cursorIndexAt(beat));
    if (wasPlaying) this.transport.start();
  }

  setSpeed(factor: number) {
    this.speed = factor;
    if (this.song) this.transport.bpm.value = this.song.bpm * factor;
  }

  /** Loop between two beats; pass undefined to stop looping. */
  setLoop(from?: number, to?: number) {
    if (from === undefined || to === undefined || to <= from) {
      this.transport.loop = false;
      return;
    }
    this.transport.setLoopPoints(this.ticks(this.time(from)), this.ticks(this.time(to)));
    this.transport.loop = true;
  }

  private cursorIndexAt(beat: number) {
    const beats = this.song?.cursorBeats ?? [];
    let i = 0;
    while (i + 1 < beats.length && beats[i + 1] <= beat + 1e-6) i++;
    return i;
  }

  private down(midi: number, hand: Hand) {
    const k = `${hand}:${midi}`;
    this.held.set(k, (this.held.get(k) ?? 0) + 1);
    this.hooks.press(midi, hand);
  }

  private up(midi: number, hand: Hand) {
    const k = `${hand}:${midi}`;
    const c = (this.held.get(k) ?? 0) - 1;
    if (c > 0) return void this.held.set(k, c);
    this.held.delete(k);
    this.hooks.release(midi, hand);
  }

  private cancelPlayback() {
    // Transport schedules upcoming keys and cursor moves ahead of the audio.
    // Drop those pending draws before seeking, pausing or loading a score.
    Tone.getDraw().cancel(0);
    this.releaseVoices(Tone.immediate());
    this.clearKeys();
  }

  private releaseVoices(time: number) {
    for (const midi of this.voices.keys()) this.sampler.triggerRelease(noteName(midi), time);
    this.voices.clear();
  }

  private clearKeys() {
    for (const k of this.held.keys()) {
      const [hand, midi] = k.split(":");
      this.hooks.release(Number(midi), hand as Hand);
    }
    this.held.clear();
  }
}
