import { fingerprint } from "./pdf";
import { parseMidi } from "./midi";
import { compareNotes } from "./compare";
import { publicTitle, shortlist, signature, type Entry } from "./signature";
import type { Song } from "../types";

const root = import.meta.env.BASE_URL;
const bitmidi = "https://bitmidi.com";
const mfiles = "https://www.mfiles.co.uk/downloads/";
const mutopia = "https://www.mutopiaproject.org/ftp/";
const options = { credentials: "omit", referrerPolicy: "no-referrer" } as const;

interface Candidate {
  url: string;
  name: string;
  source: string;
  href: string;
  hash?: string;
}

async function read(url: string) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(3500) });
  if (!response.ok) throw new Error("reference unavailable");
  return response;
}

async function fromNotes(score: Song, hints: string[]): Promise<Candidate[]> {
  const entries: Entry[] = await (await read(root + "references.json")).json();
  const notes = signature(score.notes.map(n => n.midi));
  return shortlist(entries, notes, hints).map(({ source, path, hash }) => ({
    source, name: path.split("/").at(-1)!, hash,
    url: source === "mfiles" ? mfiles + path : root + "api/midi?id=" + hash,
    href: source === "mfiles" ? mfiles + path : mutopia + path,
  }));
}

async function fromTitle(hints: string[]): Promise<Candidate[]> {
  const data = await read(root + "online-titles.gz");
  // Some hosts send Content-Encoding and the browser already decoded it.
  const bytes = new Uint8Array(await data.arrayBuffer());
  const titles = bytes[0] === 31 && bytes[1] === 139
    ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
    : new TextDecoder().decode(bytes);
  const title = publicTitle(titles.split("\n"), hints);
  if (!title) return [];
  const response = await read(bitmidi + "/api/midi/search?q=" + encodeURIComponent(title));
  const hits: {name: string; downloadUrl: string}[] = (await response.json()).result.results;
  return hits.filter(hit => /^\/uploads\/\d+\.mid$/.test(hit.downloadUrl))
    .slice(0, 4).map(hit => ({
      name: hit.name.slice(0, 110), url: bitmidi + hit.downloadUrl,
      href: bitmidi + hit.downloadUrl, source: "BitMidi",
    }));
}

// Parsing unrelated multi-track files can be expensive. Run in a disposable
// worker so a new upload, cancel, or timeout stops networking and CPU work.
self.onmessage = async ({ data }: MessageEvent<{ score: Song; hints: string[] }>) => {
  const { score, hints } = data;
  let unavailable = false;
  const check = async (candidate: Candidate) => {
    const response = await read(candidate.url);
    if (Number(response.headers.get("content-length")) > 500000) return;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 500000 || new DataView(bytes).getUint32(0) !== 0x4d546864) return;
    if (candidate.hash && await fingerprint(bytes) !== candidate.hash) throw new Error("edition changed");
    const file = new File([bytes], candidate.name, { type: "audio/midi" });
    const reference = await parseMidi(file, true);
    const result = compareNotes(score.notes, reference.notes);
    if (result.agrees || (result.matched >= 8 && result.ratio >= 0.8)) {
      postMessage({ file, source: candidate.source, href: candidate.href, ...result, bpm: reference.bpm });
    }
  };
  const search = async (candidates: Promise<Candidate[]>) => {
    try {
      await Promise.all((await candidates).map(candidate => check(candidate).catch(() => { unavailable = true; })));
    } catch { unavailable = true; }
  };
  await Promise.all([search(fromNotes(score, hints)), search(fromTitle(hints))]);
  postMessage({ done: true, unavailable });
};
