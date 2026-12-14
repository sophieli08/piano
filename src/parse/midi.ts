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
      const hand: Hand = tracks.length > 1 ? (i === 0 ? "right" : "left") : n.midi >= 60 ? "right" : "left";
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
