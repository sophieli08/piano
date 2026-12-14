import type { SavedSong } from "../library";
import type { Song } from "../types";
import { compareNotes } from "./compare";
import { parseMidi } from "./midi";
import { normalize } from "./signature";

const catalog = ["ode-to-joy", "city-of-stars", "waltz-in-a-minor", "mia-and-sebastians-theme"];
type Match = ReturnType<typeof compareNotes> & { file: File; bpm: number; source?: string; href?: string };

type Reference = File & { source?: string; href?: string };

export function savedReference(song?: SavedSong): Reference | undefined {
  if (!song?.reference) return;
  const { name, file, source, href } = song.reference;
  return Object.assign(new File([file], name), { source, href });
}

export async function checkMidi(score: Song, file: File): Promise<Match> {
  const reference = await parseMidi(file, true);
  return { file, bpm: reference.bpm, ...compareNotes(score.notes, reference.notes) };
}

export function describeMatch(score: Song, result: Match) {
  const tempo = score.bpm === result.bpm ? "" : " / MIDI starts at " + result.bpm + " bpm";
  const detail = result.agrees ? "pitches + rhythm match" + tempo :
    (result.matched === result.total ? "note lengths differ" :
      `${result.matched}/${result.total} note starts match`) + " / playback unverified";
  return result.file.name + " / " + detail;
}

function better(first?: Match, second?: Match) {
  if (!first || !second) return first ?? second;
  if (first.ratio !== second.ratio) return first.ratio > second.ratio ? first : second;
  return first.lengths >= second.lengths ? first : second;
}

function searchOnline(score: Song, hints: string[], signal: AbortSignal) {
  return new Promise<{ match?: Match; unavailable: boolean }>((resolve, reject) => {
    const worker = new Worker(new URL("./lookup.worker.ts", import.meta.url), { type: "module" });
    let match: Match | undefined;
    const finish = (unavailable: boolean) => {
      clearTimeout(timeout);
      worker.terminate();
      signal.removeEventListener("abort", abort);
      if (signal.aborted) reject(signal.reason);
      else resolve({ match, unavailable });
    };
    const abort = () => finish(true);
    const timeout = setTimeout(abort, 6000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => finish(true);
    worker.onmessage = ({ data }) => {
      if (data.done) return finish(data.unavailable);
      match = better(match, data);
      if (match?.agrees) finish(false);
    };
    worker.postMessage({ score, hints });
  });
}

export async function compareMidi(score: Song, library: SavedSong[], selected: Reference | undefined,
  signal: AbortSignal, hints: string[] = []) {
  // A confirmed saved pairing also works on a later visit without a connection.
  let paired: Match | undefined;
  if (selected) {
    paired = await checkMidi(score, selected).catch(() => undefined);
    signal.throwIfAborted();
    if (paired) {
      paired.source = selected.source;
      paired.href = selected.href;
      if (paired.agrees) return { match: paired, unavailable: false };
    }
  }

  const candidates = library.filter(s => /\.midi?$/i.test(s.name)).map(s => ({
    name: s.name, read: async () => new File([s.file], s.name), source: "your songs",
  }));
  for (const id of catalog) {
    const name = id + ".mid";
    candidates.push({ name, source: "built-in arrangement", read: async () => {
      const res = await fetch(import.meta.env.BASE_URL + "songs/" + name, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(3500)]),
      });
      if (!res.ok) throw new Error("reference unavailable");
      return new File([await res.blob()], name);
    } });
  }
  const online = searchOnline(score, [score.title, ...hints], signal).catch(() => ({ match: undefined, unavailable: true }));
  const local = await Promise.all(candidates.map(async c => {
    try {
      const result = await checkMidi(score, await c.read());
      if (result.agrees || normalize(score.title) === normalize(c.name) || (result.ratio >= 0.8 && result.matched >= 8))
        return { ...result, source: c.source };
    } catch { /* Skip individual missing or unreadable references. */ }
  }));
  const { match, unavailable } = await online;
  signal.throwIfAborted();
  return { match: [paired, ...local].reduce<Match | undefined>(better, match), unavailable };
}
