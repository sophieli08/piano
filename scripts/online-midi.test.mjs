import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { publicTitle, shortlist, signature } from "../src/parse/signature.ts";
import { compareNotes } from "../src/parse/compare.ts";

test("a renamed scan ranks by its notes even with a reading error", () => {
  const notes = Array.from({length: 100}, (_,i) => 55 + i * i % 17);
  const piece = { ...signature(notes), path: "example.mid" };
  const other = { ...signature(notes.map(n => n+1)), path: "private-scan.mid" };
  notes[17]++;
  assert.equal(shortlist([other, piece], signature(notes), ["private-scan.pdf"])[0], piece);
});

test("a perfect lookup signature cannot validate the wrong rhythm", () => {
  const score = [62,64,65,62,60,62,64,65].map((midi,start) => ({midi,start,duration:1}));
  const other = score.map((n,i) => i === 2 ? {...n,start:2.1} : n);
  assert.deepEqual(signature(score.map(n=>n.midi)), signature(other.map(n=>n.midi)));
  const result = compareNotes(score, other);
  assert.equal(result.agrees, false);
  assert.equal(result.firstDifference, 2);
});

test("title lookup uses an existing public phrase and discards personal suffixes", () => {
  const titles = ["fur elise", "song", "theme song", "another tune"];
  assert.equal(publicTitle(titles, ["FÜR-ELISE piano (copy).pdf"]), "fur elise");
  assert.equal(publicTitle(titles, ["theme song - amy.pdf"]), "theme song");
  assert.equal(publicTitle(titles, ["private identifier 12345.pdf", "scan.pdf"]), "");
});

test("published catalogs contain valid paths, digests and titles", () => {
  const entries = JSON.parse(readFileSync("public/references.json", "utf8"));
  for (const source of ["mfiles","mutopia"]) assert(entries.filter(e => e.source === source).length > 100);
  for (const item of entries) {
    assert.match(item.path, /^[\w./-]+\.mid$/i);
    assert(!item.path.includes(".."));
    assert.match(item.hash, /^[a-f0-9]{64}$/);
    assert.equal(item.histogram.length, 12);
  }
  const titles = gunzipSync(readFileSync("public/online-titles.gz")).toString().split("\n");
  assert(titles.length > 50000);
  assert.equal(publicTitle(titles, ["fur elise.pdf"]), "fur elise");
});
