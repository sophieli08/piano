// Refresh with node scripts/index-scores.mjs. Only store catalog metadata.
// Scores and performances are fetched directly from their publishers on open.
import { writeFile } from "node:fs/promises";

async function page(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("could not load " + url);
  return (await response.text()).replace(/&amp;/g, "+").replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"').replace(/[–—]/g, "-").replace(/·/g, "/");
}
const bit = await page("https://pianobit.app/library");
const solo = await page("https://pianosoloist.app/songs");
const pieces = [];
for (const card of bit.split('class="card-title">').slice(1)) {
  const [, id, title] = card.match(/^<a href="\/song\/([\w-]+)">([^<]+)<\/a>/);
  const composer = card.match(/class="card-composer">([^<]+)</)[1];
  if (!card.includes('href="/songs/midi/' + id + '.mid"')) throw new Error(id);
  const sheet = id === "beethoven_fur_elise" || card.includes('href="/songs/xml/' + id + '.mxl"');
  pieces.push({ source: "PianoBit", id, title, composer, sheet });
}
const authors = new Map(pieces.map(p => [p.composer.split(" ").at(-1), p.composer]));
authors.set("J.S. Bach", "Johann Sebastian Bach");
authors.set("C.P.E. Bach", "Carl Philipp Emanuel Bach");
for (const card of solo.split('class="animated-list__item"').slice(1)) {
  const id = card.match(/href="\/songs\/([\w-]+)"/)?.[1];
  if (!id) continue;
  const [, title, author] = card.match(/overflow-wrap:anywhere">([^<]+)<\/div><div style="font-size:12px;[^>]*>([^<]+)/);
  const composer = authors.get(author) ?? author;
  pieces.push({ source: "Piano Soloist", id, title, composer, sheet: true });
}
if (pieces.length < 500 || new Set(pieces.map(p => p.id)).size !== pieces.length)
  throw new Error("check the library for missing or duplicate records");
console.log(pieces.length, "pieces,", pieces.filter(p => p.sheet).length, "with sheet music");
await writeFile("src/scores.json", "[\n" + pieces.map(p => JSON.stringify(p)).join(",\n") + "\n]\n");
