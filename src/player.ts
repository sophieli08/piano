import * as Tone from "tone";
import { noteName } from "./noteNames";
import type { Hand, Song } from "./types";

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
  private held = new Map<string, number>(); // "hand:midi" -> overlapping count
  readonly sound: Record<Hand, boolean> = { right: true, left: true };

  constructor(
    private sampler: Tone.Sampler,
    private hooks: PlayerHooks,
  ) {
    // Notes still held when a loop jumps back would never get their release event.
    this.transport.on("loop", () => Tone.getDraw().schedule(() => this.silence(), Tone.now()));
  }

  private ticks = (beat: number) => `${Math.round(beat * this.transport.PPQ)}i`;

  load(song: Song) {
    this.stop();
    this.transport.cancel();
    this.song = song;
    this.transport.loop = false;
    this.setSpeed(this.speed);

    for (const n of song.notes) {
      this.transport.schedule((time) => {
        if (this.sound[n.hand] && this.sampler.loaded) {
          const secs = (n.duration * 60) / this.transport.bpm.value;
          this.sampler.triggerAttackRelease(noteName(n.midi), secs, time, n.velocity);
        }
        Tone.getDraw().schedule(() => this.down(n.midi, n.hand), time);
      }, this.ticks(n.start));
      this.transport.schedule((time) => {
        Tone.getDraw().schedule(() => this.up(n.midi, n.hand), time);
      }, this.ticks(n.start + n.duration * 0.95)); // tiny gap so repeated notes visibly re-press
    }
    song.cursorBeats?.forEach((beat, i) => {
      if (i === 0) return;
      this.transport.schedule((time) => Tone.getDraw().schedule(() => this.hooks.cursor(i), time), this.ticks(beat));
    });
    this.transport.schedule((time) => {
      Tone.getDraw().schedule(() => this.stop(), time);
    }, this.ticks(song.length + 0.5));
  }

  get playing() {
    return this.transport.state === "started";
  }

  /** Current position in beats. */
  get position() {
    return this.transport.ticks / this.transport.PPQ;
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
    this.silence();
  }

  stop() {
    this.transport.stop();
    this.transport.ticks = 0;
    this.silence();
    this.hooks.cursor(0);
    this.hooks.stopped();
  }

  seek(beat: number) {
    const wasPlaying = this.playing;
    if (wasPlaying) this.transport.pause();
    this.silence();
    this.transport.ticks = Math.round(beat * this.transport.PPQ);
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
    this.transport.setLoopPoints(this.ticks(from), this.ticks(to));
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

  private silence() {
    if (this.sampler.loaded) this.sampler.releaseAll();
    for (const k of this.held.keys()) {
      const [hand, midi] = k.split(":");
      this.hooks.release(Number(midi), hand as Hand);
    }
    this.held.clear();
  }
}
