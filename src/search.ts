import { normalize } from "./parse/signature.ts";

export interface Piece {
  source: string;
  id: string;
  title: string;
  composer: string;
  sheet: boolean;
  detail?: string;
}

export const featured: Piece[] = [
  { id: "os-4315430", title: "Cornfield Chase (Interstellar)", composer: "Hans Zimmer",
    source: "Online Sequencer", detail: "by Yummers / 2:08", sheet: false },
  { id: "os-5489854", title: "Bags", composer: "Clairo",
    source: "Online Sequencer", detail: "by kyky_023 / 4:16", sheet: false },
  { id: "os-4352388", title: "Honeymoon Avenue (intro only)", composer: "Ariana Grande",
    source: "Online Sequencer", detail: "by Buzzy / 0:17", sheet: false },
  { id: "cigarette-smoke-chords", title: "Cigarette Smoke (chorus chords only)", composer: "Olivia Rodrigo",
    source: "piano tutorial", detail: "8-bar practice exercise", sheet: true },
];

function words(text: string) {
  return normalize(text).replace(/\band\b/g, " ").replace(/([a-z])([0-9])/g, "$1 $2").replace(/([0-9])([a-z])/g, "$1 $2")
    .replace(/\b(?:no|number)\b/g, "").replace(/\bopus\b/g, "op").split(/ +/).filter(Boolean);
}

export function scanHint(name: string) {
  return name.replace(/\.pdf$/i, "").replace(/^(?:IMSLP\d+[-_ ]+)?(?:PMLP\d+[-_ ]+)?/i, "")
    .replace(/^[A-Z](?=[A-Z][a-z])/, "").replace(/(?:[_ -]+[A-Z]{2,4})+$/, "")
    .replace(/[_-]+/g, " ").trim();
}

// All terms must be present. Keep number matches exact so Op. 38 never
// becomes Op. 380 and a search for No. 2 does not bring back No. 20.
export function findPieces(entries: Piece[], query: string) {
  const terms = words(query.replace(/\s+by\s+/gi, " "));
  if (!terms.length) return [];
  return entries.flatMap(piece => {
    const title = words(piece.title);
    const all = title.concat(words(piece.composer));
    let rank = piece.sheet ? 10 : 0;
    for (const term of terms) {
      if (title.includes(term)) rank += 2;
      else if (all.includes(term)) rank++;
      else if (/^\d+$/.test(term) || !all.some(w => w.startsWith(term))) return [];
    }
    if (piece.source === "PianoBit" && piece.sheet) rank++;
    return [{ piece, rank }];
  }).sort((a,b) => b.rank - a.rank || a.piece.title.localeCompare(b.piece.title, "en", {numeric:true}))
    .map(r => r.piece);
}

const bit = "https://pianobit.app";
const solo = "https://pianosoloist.app";
const midi = "https://bitmidi.com";

export function locationFor(piece: Piece) {
  const { source, id, sheet } = piece;
  if (id === "cigarette-smoke-chords")
    return { page: "https://www.youtube.com/watch?v=b0XMt9HlTM0", score: "/piano/songs/cigarette-smoke-chords.mxl" };
  if (source === "Online Sequencer" && /^os-\d{1,8}$/.test(id))
    return { page: "https://onlinesequencer.net/" + id.slice(3), performance: "/piano/api/sequences?id=" + id.slice(3) };
  if (id === "beethoven_fur_elise")
    return { page: bit + "/song/" + id, score: "/piano/songs/fur-elise.mxl",
      performance: bit + "/songs/midi/" + id + ".mid" };
  if (source === "Piano Soloist")
    return { page: solo + "/songs/" + id, score: solo + "/library/" + id + ".mxl" };
  if (source === "PianoBit")
    return { page: bit + "/song/" + id, score: sheet ? bit + "/songs/xml/" + id + ".mxl" : undefined,
      performance: bit + "/songs/midi/" + id + ".mid" };
  return { page: midi + "/uploads/" + id + ".mid", performance: midi + "/uploads/" + id + ".mid" };
}

function online(url: string, signal: AbortSignal) {
  return fetch(url, { credentials: "omit", referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
}

// Only explicit searches go to the wider MIDI library. The local catalog
// and PDF filename suggestions require no search request.
async function searchMidi(query: string, signal: AbortSignal) {
  const r = await online(midi + "/api/midi/search?q=" + encodeURIComponent(query), signal);
  if (!r.ok) throw new Error("search failed");
  const hits: { name: string; downloadUrl: string }[] = (await r.json()).result.results;
  const tracks = hits.flatMap(hit => {
    const id = /^\/uploads\/(\d+)\.mid$/.exec(hit.downloadUrl)?.[1];
    if (!id || typeof hit.name !== "string") return [];
    return [{ id, title: hit.name.replace(/\.midi?$/i, "").replace(/&/g, "+").replace(/[–—]/g, "-"),
      composer: "", sheet: false, source: "BitMidi" }];
  });
  return findPieces(tracks, query);
}

async function searchSequences(query: string, signal: AbortSignal): Promise<Piece[]> {
  const response = await online("/piano/api/sequences?q=" + encodeURIComponent(query), signal);
  if (!response.ok) throw new Error("search failed");
  const hits: { id: string; title: string; detail: string }[] = await response.json();
  return hits.filter(hit => /^os-\d{1,8}$/.test(hit.id)).map(({ id, title, detail }) => ({
    id, title, detail, composer: "", source: "Online Sequencer", sheet: false,
  }));
}

export async function searchOnline(query: string, signal: AbortSignal) {
  const providers = await Promise.allSettled([searchSequences(query, signal), searchMidi(query, signal)]);
  signal.throwIfAborted();
  return {
    tracks: providers.flatMap(result => result.status === "fulfilled" ? result.value : []),
    unavailable: ["Online Sequencer", "BitMidi"].filter((_, i) => providers[i].status === "rejected"),
  };
}

async function getFile(url: string, signal: AbortSignal, name = url.split("/").at(-1)!) {
  const r = await online(url, signal);
  const limit = 5_000_000;
  if (!r.ok || Number(r.headers.get("content-length")) > limit) throw new Error("file unavailable");
  const data = await r.arrayBuffer();
  const magic = new DataView(data).getUint32(0);
  if (data.byteLength > limit || magic !== (name.endsWith(".mid") ? 0x4d546864 : 0x504b0304))
    throw new Error("invalid score");
  return new File([data], name);
}

export async function downloadPiece(piece: Piece, signal: AbortSignal) {
  const { score, performance, page } = locationFor(piece);
  const [sheet, audio] = await Promise.all([score, performance].map(
    url => url ? getFile(url, signal, piece.source === "Online Sequencer" ? piece.id + ".mid" : undefined).catch(() => undefined) : undefined));
  signal.throwIfAborted();
  const file = sheet ?? audio;
  if (!file) throw new Error("edition unavailable");
  return { file, page, audio: sheet && audio };
}
