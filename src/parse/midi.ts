import { Midi } from "@tonejs/midi";
import type { Hand, NoteEvent, Song } from "../types";

export async function parseMidi(file: File): Promise<Song> {
  const midi = new Midi(await file.arrayBuffer());
  const ppq = midi.header.ppq;
  const tracks = midi.tracks.filter((t) => t.notes.length && t.channel !== 9); // skip drums

  const notes: NoteEvent[] = [];
  tracks.forEach((track, i) => {
    for (const n of track.notes) {
      // Two+ tracks: assume track 1 = right hand, track 2 = left (how most piano MIDIs are made).
      // One track: split at middle C.
      const hand: Hand = tracks.length > 1 ? (i === 0 ? "right" : "left") : n.midi >= 60 ? "right" : "left";
      notes.push({
        midi: n.midi,
        start: n.ticks / ppq,
        duration: Math.max(n.durationTicks / ppq, 0.05),
        velocity: n.velocity,
        hand,
      });
    }
  });
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi);

  return {
    title: midi.name || file.name.replace(/\.midi?$/i, ""),
    bpm: Math.round(midi.header.tempos[0]?.bpm ?? 120),
    notes,
    length: Math.max(0, ...notes.map((n) => n.start + n.duration)),
  };
}
