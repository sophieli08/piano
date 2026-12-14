// Keep the search vocabulary public. Match filename/title hints on-device so
// the only query sent to BitMidi is a phrase from its own public song list.
import { gzipSync } from "node:zlib";
import { writeFile } from "node:fs/promises";

const root = "https://bitmidi.com/";
async function read(path) {
  const response = await fetch(root + path);
  if (!response.ok) throw new Error("could not load " + path);
  return response.text();
}
const titles = new Set();
for (const [, path] of (await read("sitemap.xml")).matchAll(/bitmidi\.com\/(sitemap-\d+\.xml)</g)) {
  for (const [, slug] of (await read(path)).matchAll(/bitmidi\.com\/([a-z0-9_-]+)-mid(?:-\d+)?</g)) {
    const words = slug.replace(/[-_]+/g, " ").replace(/ \d{1,2}$/, "").trim();
    if (words.length >= 5 && words.length <= 90 && /[a-z]{3}/.test(words)) titles.add(words);
  }
}
if (titles.size < 50000) throw new Error("incomplete title index");
console.log(titles.size, "search titles");
await writeFile("public/online-titles.gz", gzipSync([...titles].sort().join("\n"), { level: 9 }));
