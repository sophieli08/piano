import type { SavedSong } from "../library";
import type { Song } from "../types";
import { compareNotes } from "./compare";
import { parseMidi } from "./midi";

const catalog = ["ode-to-joy", "city-of-stars", "waltz-in-a-minor", "mia-and-sebastians-theme"];
const key = (name: string) => name.toLowerCase().replace(/\.(pdf|midi?)$/, "")
  .replace(/\band\b/g, "").replace(/[^a-z0-9]/g, "");

export function savedReference(song?: SavedSong) {
  return song?.reference && new File([song.reference.file], song.reference.name);
}

async function check(score: Song, file: File) {
  const reference = await parseMidi(file, true);
  const result = compareNotes(score.notes, reference.notes);
  const tempo = score.bpm === reference.bpm ? "" : ` · MIDI starts at ${reference.bpm} bpm`;
  const message = result.agrees ? "pitches + rhythm match" + tempo :
    result.matched === result.total ? "note lengths differ" :
    `mismatch · ${result.matched}/${result.total} note starts match`;
  return { file, message, ...result };
}

export async function compareMidi(score: Song, library: SavedSong[], selected: File | undefined, signal: AbortSignal) {
  if (selected) return check(score, selected);
  const candidates = library.filter(s => /\.midi?$/i.test(s.name)).map(s => ({
    name: s.name, read: async () => new File([s.file], s.name),
  }));
  for (const id of catalog) {
    const name = id + ".mid";
    candidates.push({ name, read: async () => {
      const res = await fetch(import.meta.env.BASE_URL + "songs/" + name, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(3500)]),
      });
      if (!res.ok) throw new Error("reference unavailable");
      return new File([await res.blob()], name);
    } });
  }
  // A title alone can suggest a reference but cannot confirm an arrangement.
  const results = await Promise.all(candidates.map(async c => {
    try {
      const file = await c.read();
      signal.throwIfAborted();
      const result = await check(score, file);
      if (key(score.title) === key(c.name) || (result.ratio >= 0.8 && result.matched >= 8))
        return result;
    } catch { /* One broken or unavailable file shouldn't block the score. */ }
  }));
  return results.filter(r => r !== undefined)
    .sort((a, b) => b.ratio - a.ratio || b.lengths - a.lengths)[0];
}
