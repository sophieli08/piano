import { compareNotes } from "./compare";
import { Midi } from "@tonejs/midi";
import { pedalRelease } from "./pedal";
import type { Hand, NoteEvent, Song } from "../types";

// Compare notation in quarter notes. For playback, project MIDI tempo changes
// onto the player's constant clock, including notes that span a tempo change.
export function midiSong(midi: Midi, name: string, notation = false): Song {
  const ppq = midi.header.ppq;
  const bpm = Math.round(midi.header.tempos[0]?.bpm ?? 120);
  if (!(ppq > 0 && bpm > 0)) throw new Error("invalid MIDI timing");
  const tracks = midi.tracks.filter((t) => t.notes.length && t.channel !== 9);
  const notes: NoteEvent[] = [];
  const lastTick = midi.durationTicks;
  tracks.forEach((track, i) => {
    const controls = midi.tracks.filter(t => t.channel === track.channel)
      .flatMap(t => t.controlChanges[64] ?? []).sort((a, b) => a.ticks - b.ticks);
    const release = pedalRelease(controls, lastTick);
    for (const n of track.notes) {
      const off = n.ticks + n.durationTicks;
      const damp = notation ? off : release(off);
      // Only a two-track piano arrangement reliably separates the hands.
      const hand: Hand = tracks.length === 2 ? (i === 0 ? "right" : "left") : n.midi >= 60 ? "right" : "left";
      notes.push({
        midi: n.midi,
        start: notation ? n.ticks / ppq : n.time * bpm / 60,
        duration: Math.max(notation ? n.durationTicks / ppq : n.duration * bpm / 60, 0.01),
        soundDuration: damp > off ? (midi.header.ticksToSeconds(damp) - n.time) * bpm / 60 : undefined,
        velocity: n.velocity,
        hand,
      });
    }
  });
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
  if (!notes.length) throw new Error("no pitched notes in MIDI");
  return {
    title: midi.name || name.replace(/\.midi?$/i, ""),
    bpm, notes,
    length: notes.reduce((end, n) => Math.max(end, n.start + (n.soundDuration ?? n.duration)), 0),
  };
}

export async function parseMidi(file: File, notation = false) {
  return midiSong(new Midi(await file.arrayBuffer()), file.name, notation);
}

// Publisher-paired editions use MIDI for the performance. Project each
// printed beat onto its tempo map for both scrolling and click-to-seek.
export async function pairPerformance(score: Song, file: File) {
  const midi = new Midi(await file.arrayBuffer());
  const printed = midiSong(midi, file.name, true);
  const match = compareNotes(score.notes, printed.notes);
  // Small ornament and articulation differences are common. This is a
  // synchronization test only, never a claim of note-for-note agreement.
  if (match.ratio < 0.98 || Math.abs(score.length - printed.length) > 4) return;
  const offset = printed.notes[0].start - score.notes[0].start;
  return midiTimeline(midi, file.name, score, beat => beat + offset);
}

export function midiTimeline(midi: Midi, name: string, score: Song, originalBeat: (beat: number) => number) {
  const song = midiSong(midi, name);
  const toTime = (beat: number) => Math.min(song.length, midi.header.ticksToSeconds(
    Math.max(0, originalBeat(beat)) * midi.header.ppq) * song.bpm / 60);
  song.cursorBeats = score.cursorBeats?.map(toTime);
  return { song, toTime };
}
