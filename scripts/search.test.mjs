import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { findPieces, locationFor, scanHint, downloadPiece } from "../src/search.ts";

const scores = JSON.parse(readFileSync("src/scores.json", "utf8"));
const ballade = scores.find(p => p.id === "chopin_ballade_2");

test("IMSLP filename suggests the paired Chopin Ballade first", () => {
  const query = scanHint("IMSLP129296-PMLP01647-FChopin_Ballade_No.2,_Op.38_BH_FE.pdf");
  assert.equal(query, "Chopin Ballade No.2, Op.38");
  for (const text of [query, "Chopin op38", "ballade 2 chopin", "Frederic opus 38", "Ballade No 2"]) {
    assert.equal(findPieces(scores, text)[0], ballade);
  }
});

test("search by composer, title and exact numbers", () => {
  assert(findPieces(scores, "Chopin").length >= 40);
  assert(findPieces(scores, "fur elise").some(p => p.composer.includes("Beethoven")));
  assert.equal(findPieces([ballade], "op. 3").length, 0);
  assert.equal(findPieces(scores, "missing xyz").length, 0);
  assert.equal(findPieces(scores, "   ").length, 0);
});

test("catalog paths are unique and point to the expected edition types", () => {
  assert.equal(new Set(scores.map(p => p.id)).size, scores.length);
  for (const piece of scores) {
    assert.match(piece.id, /^[a-z0-9_-]+$/i);
    assert(piece.composer && piece.title);
    const {score, performance, page} = locationFor(piece);
    assert.match(page, /^https:\/\/(pianobit|pianosoloist)\.app\/songs?\//);
    assert.equal(!!score, piece.sheet);
    assert(score || performance);
  }
});

test("a missing MIDI leaves the sheet usable and HTML is never opened as a score", async t => {
  const signal = new AbortController().signal;
  const mock = t.mock.method(globalThis, "fetch", async url => url.endsWith(".mid")
    ? new Response(null, {status:404}) : new Response(new Uint8Array([80,75,3,4])));
  const result = await downloadPiece(ballade, signal);
  assert.equal(result.file.name, "chopin_ballade_2.mxl");
  assert.equal(result.audio, undefined);
  mock.mock.mockImplementation(async () => new Response("<html>missing</html>"));
  await assert.rejects(downloadPiece(ballade, signal), /unavailable/);
});

test("the PianoBit Für Elise result has a local score and its original MIDI", () => {
  const piece = findPieces(scores, "Fur Elise").find(p => p.id === "beethoven_fur_elise");
  const { score, performance } = locationFor(piece);
  assert.equal(piece.sheet, true);
  assert.equal(score, "/piano/songs/fur-elise.mxl");
  assert.equal(readFileSync(score.replace("/piano/", "public/")).readUInt32BE(0), 0x504b0304);
  assert.match(performance, /beethoven_fur_elise\.mid$/);
});
