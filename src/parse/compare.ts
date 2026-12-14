import type { NoteEvent } from "../types";

// Both readers sort by beat. Ignore leading silence, tempo, tracks and chord
// order, but never reuse a reference note or stretch away missing measures.
export function compareNotes(score: NoteEvent[], reference: NoteEvent[]) {
  const pitches = new Map<number, { notes: NoteEvent[]; next: number }>();
  for (const n of reference) {
    if (!pitches.has(n.midi)) pitches.set(n.midi, { notes: [], next: 0 });
    pitches.get(n.midi)!.notes.push(n);
  }
  let matched = 0, lengths = 0;
  const offset = (reference[0]?.start ?? 0) - (score[0]?.start ?? 0);
  const tolerance = 1 / 16;
  let firstDifference: number | undefined;
  const flag = (beat: number) => {
    firstDifference = Math.max(0, Math.min(firstDifference ?? Infinity, beat));
  };
  for (const n of score) {
    const bucket = pitches.get(n.midi);
    if (!bucket) { flag(n.start); continue; }
    const onset = n.start + offset;
    while (bucket.notes[bucket.next]?.start < onset - tolerance) {
      flag(bucket.notes[bucket.next++].start - offset);
    }
    const other = bucket.notes[bucket.next];
    if (!other || Math.abs(other.start - onset) > tolerance) { flag(n.start); continue; }
    bucket.next++;
    matched++;
    // Small articulation gaps in MIDI exports are normal.
    if (Math.abs(n.duration - other.duration) <= Math.max(tolerance, n.duration * 0.2)) lengths++;
    else flag(n.start);
  }
  for (const bucket of pitches.values()) {
    const extra = bucket.notes[bucket.next];
    if (extra) flag(extra.start - offset);
  }
  const total = Math.max(score.length, reference.length);
  return { matched, lengths, firstDifference, total, ratio: total ? matched / total : 0,
    agrees: total > 0 && lengths === total };
}
