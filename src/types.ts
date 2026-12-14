export type Hand = "right" | "left";

/** One note to play. Times are in quarter-note beats so tempo changes are just a bpm change. */
export interface NoteEvent {
  midi: number;
  start: number;
  duration: number;
  soundDuration?: number; // includes sustain after the key goes up
  velocity: number;
  hand: Hand;
}

export interface Song {
  title: string;
  bpm: number;
  notes: NoteEvent[];
  /** Beat length of the whole piece. */
  length: number;
  /** For MusicXML: beat of each cursor step, so the sheet cursor can follow along. */
  cursorBeats?: number[];
  /** The score is marked "swing". */
  swing?: boolean;
}
