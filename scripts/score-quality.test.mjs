import assert from "node:assert/strict";
import test from "node:test";
import { plausibleScore } from "./score-quality.mjs";

test("optical recognition rejects mostly empty bars, missing hands and large note count errors", () => {
  const bar = '<measure number="1"><note><pitch><step>C</step></pitch><staff>1</staff></note></measure>';
  const rest = "<measure><note><rest/></note></measure>";
  assert.equal(plausibleScore(rest.repeat(20), 20), false);
  assert.equal(plausibleScore(bar + rest.repeat(10), 4), false);
  assert.equal(plausibleScore(bar.repeat(24), 24, true), false);
  assert.equal(plausibleScore(bar.repeat(24), 90), false);
  assert.equal(plausibleScore(bar.repeat(80), 22), false);
  assert.equal(plausibleScore(bar.repeat(24) + rest, 26), true);
  assert.equal(plausibleScore(bar + bar.replace(">1<", ">2<"), 2, true), true);
});
