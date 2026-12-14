import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { songs } from "../api/songs.js";

test("only the publisher can share reviewed songs or remove them", async () => {
  const previous = process.env.PIANO_PUBLISH_KEY;
  const key = process.env.PIANO_PUBLISH_KEY = randomUUID();
  const files = new Map();
  const store = {
    async list({ prefix }) {
      return { blobs: [...files.keys()].filter(k => k.startsWith(prefix)).map(pathname => ({ pathname })) };
    },
    async put(path, data) { files.set(path, data); },
    async get(path) { return files.has(path) && { stream: files.get(path) }; },
    async del(path) { files.delete(path); },
  };
  async function call(body, cookie, id) {
    const res = {
      code: 200,
      status(code) { this.code = code; return this; },
      setHeader(k,v) { if (k === "Set-Cookie") this.cookie = v.split(";")[0]; },
      end() {},
      json(data) { this.body = data; },
    };
    await songs({ method: body ? "POST" : "GET", query: { id }, body,
      headers: { "content-type": "application/json", cookie } }, res, store);
    return res;
  }
  try {
    const data = readFileSync("public/songs/ode-to-joy.mid", "base64");
    const post = { action: "publish", reviewed: true, title: "étude / 1", data, format: "mid" };
    assert.equal((await call(post)).code, 403);
    assert.equal((await call({ action: "unlock", key: "wrong" })).code, 403);
    const { cookie } = await call({ action: "unlock", key });
    assert.equal((await call({ ...post, reviewed: false }, cookie)).code, 400);
    assert.equal((await call({ ...post, format: "pdf" }, cookie)).code, 400);
    const { id } = (await call(post, cookie)).body;
    assert.equal((await call(post, cookie)).code, 409);
    assert.deepEqual((await call()).body, { songs: [{ id, title: post.title }], publisher: false });
    assert.deepEqual((await call(undefined, undefined, id)).body, { data, format: "mid", title: post.title });
    assert.equal((await call({ action: "remove" }, undefined, id)).code, 403);
    assert.equal((await call({ action: "remove" }, cookie, id)).code, 200);
    assert.equal((await call()).body.songs.length, 0);
  } finally {
    if (previous === undefined) delete process.env.PIANO_PUBLISH_KEY;
    else process.env.PIANO_PUBLISH_KEY = previous;
  }
});
