// Refresh the compact reference index with "node scripts/index-midi.mjs <cache dir>".
// Only signatures and source paths go into the app. The scores stay at the publishers.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import midi from "@tonejs/midi";
import { signature } from "../src/parse/signature.ts";

const cache = process.argv[2];
if (!cache) throw new Error("provide a cache directory outside the repository");
await mkdir(cache, { recursive: true });
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

async function download(url) {
  const path = cache + "/" + hash(url);
  try { return await readFile(path); } catch {}
  await wait(220);
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(String(response.status));
  const bytes = Buffer.from(await response.arrayBuffer());
  await writeFile(path, bytes);
  return bytes;
}

async function index(source, root, paths) {
  const entries = [];
  for (const path of paths) {
    try {
      const data = await download(root + path);
      const song = new midi.Midi(data);
      const pitches = song.tracks.filter(t => t.channel !== 9).flatMap(t => t.notes)
        .sort((a,b) => a.ticks - b.ticks || a.midi - b.midi).map(n => n.midi);
      if (pitches.length < 8 || data.length > 500000) continue;
      entries.push({ source, path, hash: hash(data), ...signature(pitches) });
      if (entries.length % 100 === 0) console.log(source, entries.length);
    } catch (error) {
      console.warn(path, error.message);
    }
  }
  console.log(source, entries.length, "of", paths.size);
  if (entries.length < paths.size * .9 || entries.length < 100) throw new Error("check the catalog before updating");
  return entries;
}

async function mfiles() {
  const root = "https://www.mfiles.co.uk/";
  const paths = new Set();
  for (const page of ["classical-midi", "midi-traditional", "midi-original"]) {
    const html = String(await download(root + page + ".htm"));
    for (const [, path] of html.matchAll(/href="downloads\/([\w.-]+\.mid)"/gi)) paths.add(path);
  }
  return index("mfiles", root + "downloads/", paths);
}

async function mutopia() {
  const root = "https://www.mutopiaproject.org/";
  const paths = new Set();
  for (let offset = 0; offset < 1200; offset += 10) {
    const html = String(await download(root + "cgibin/make-table.cgi?Instrument=Piano&solo=1&startat=" + offset));
    for (const [, path] of html.matchAll(/href="https:\/\/www\.mutopiaproject\.org\/ftp\/([\w./-]+\.mid)"/gi)) paths.add(path);
    if (!html.includes(">Next 10")) break;
  }
  return index("mutopia", root + "ftp/", paths);
}

const entries = (await Promise.all([mfiles(), mutopia()])).flat();
await writeFile("public/references.json", "[\n"+entries.map(e => JSON.stringify(e)).join(",\n")+"\n]\n");
