import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import * as blob from "@vercel/blob";

const prefix = "songs/";
const validId = /^[a-f0-9]{64}-[\w-]{1,480}$/;
const digest = data => createHash("sha256").update(data).digest();
const equal = (a, b) => typeof a === "string" && timingSafeEqual(digest(a), digest(b));
const session = (key, expires) => createHmac("sha256", key).update(String(expires)).digest("hex");

function isPublisher(req, key) {
  const cookie = req.headers.cookie?.match(/(?:^|; *)pianoPublisher=(\d+)\.([a-f0-9]{64})(?:;|$)/);
  return Boolean(key && cookie && Number(cookie[1]) > Date.now() && equal(cookie[2], session(key, cookie[1])));
}

// Only reviewed scores enter this store. The index can be read without
// downloading any scores or maintaining a second, mutable manifest.
export async function songs(req, res, store = blob) {
  res.setHeader("Cache-Control", "private, no-store");
  const key = process.env.PIANO_PUBLISH_KEY;
  const publisher = isPublisher(req, key);
  const { id } = req.query;
  if (id !== undefined && (typeof id !== "string" || !validId.test(id))) return res.status(400).end();
  const path = prefix + id + ".json";
  if (req.method === "GET") {
    if (id) {
      const entry = await store.get(path, { access: "private", useCache: false });
      if (!entry) return res.status(404).end();
      return res.json(await new Response(entry.stream).json());
    }
    const songs = [];
    let cursor;
    do {
      const page = await store.list({ prefix, cursor });
      for (const file of page.blobs) {
        const id = file.pathname.slice(prefix.length, -5);
        if (validId.test(id)) songs.push({ id, title: Buffer.from(id.slice(65), "base64url").toString() });
      }
      cursor = page.cursor;
    } while (cursor);
    return res.json({ publisher, songs });
  }
  if (req.method !== "POST") return res.status(405).end();
  if (req.headers["content-type"]?.split(";")[0] !== "application/json" ||
      (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")) return res.status(403).end();
  const body = req.body ?? {};
  if (body.action === "unlock" && key && equal(body.key, key)) {
    const age = 60 * 60 * 24 * 90;
    const expires = Date.now() + age * 1000;
    res.setHeader("Set-Cookie", `pianoPublisher=${expires}.${session(key, expires)}; HttpOnly; Secure; SameSite=Strict; Path=/piano/api/; Max-Age=${age}`);
    return res.json({ publisher: true });
  }
  if (!publisher) return res.status(403).end();
  if (body.action === "remove" && id) {
    await store.del(path);
    return res.json({ removed: true });
  }
  const { title, format, data, reviewed } = body;
  if (body.action !== "publish" || reviewed !== true || typeof title !== "string" ||
      !title.trim() || title.length > 90 || !["musicxml", "xml", "mxl", "midi", "mid"].includes(format) ||
      typeof data !== "string" || !data.length || data.length > 4000000) return res.status(400).end();
  const bytes = Buffer.from(data, "base64");
  if (data !== bytes.toString("base64") || !(format.startsWith("mid") ? bytes.toString("ascii",0,4) === "MThd" :
      format === "mxl" ? bytes.toString("ascii",0,2) === "PK" : /<score-(partwise|timewise)\b/.test(bytes.toString())))
    return res.status(400).end();
  const hash = digest(bytes).toString("hex");
  const songId = hash + "-" + Buffer.from(title.trim()).toString("base64url");
  const existing = await store.list({ prefix: prefix + hash + "-", limit: 1 });
  if (existing.blobs.length) return res.status(409).end();
  await store.put(prefix + songId + ".json", JSON.stringify({ title: title.trim(), format, data }),
    { access: "private", contentType: "application/json", addRandomSuffix: false });
  return res.json({ id: songId });
}

export default async function handler(req, res) {
  try { await songs(req, res); }
  catch { res.status(503).json({ error: "shared songs unavailable" }); }
}
