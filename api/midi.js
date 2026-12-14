// Mutopia's FTP directory doesn't support browser CORS. Accept only the
// digest of a listed MIDI, never a user-provided URL or search string.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const catalog = JSON.parse(readFileSync(new URL("../public/references.json", import.meta.url), "utf8"));
const files = new Map(catalog.filter(e => e.source === "mutopia").map(e => [e.hash, e.path]));

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  const path = files.get(req.query.id);
  if (!path) return res.status(404).end();
  try {
    const response = await fetch("https://www.mutopiaproject.org/ftp/" + path, {
      signal: AbortSignal.timeout(4000), redirect: "error",
    });
    if (!response.ok) return res.status(502).end();
    const bytes = Buffer.from(await response.arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== req.query.id) return res.status(502).end();
    res.setHeader("Content-Type", "audio/midi");
    res.setHeader("Cache-Control", "public, max-age=86400, s-maxage=604800");
    return res.end(bytes);
  } catch {
    return res.status(502).end();
  }
}
