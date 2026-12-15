import { pianoMidi, results } from "../lib/sequencer.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).end();
  const { id, q } = req.query;
  let path;
  if (typeof id === "string" && /^\d{1,8}$/.test(id) && q === undefined)
    path = "/app/api/get_proto.php?v=2&id=" + id;
  else if (typeof q === "string" && q.trim().length >= 2 && q.length <= 100 && id === undefined)
    path = "/sequences?" + new URLSearchParams({ search: q.trim(), sort: "2" });
  else return res.status(400).end();

  try {
    const response = await fetch("https://onlinesequencer.net" + path,
      { redirect: "error", signal: AbortSignal.timeout(8000),
        headers: { "User-Agent": "SophieLiPiano/1.0 (+https://www.sophieli.dev/piano)" } });
    if (!response.ok) throw new Error("source status " + response.status);
    const parts = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > 2000000) throw new Error("response too large");
      parts.push(chunk);
    }
    const data = Buffer.concat(parts);
    const output = id ? pianoMidi(data) : JSON.stringify(results(data.toString()));
    res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=600");
    res.setHeader("Content-Type", id ? "audio/midi" : "application/json");
    res.status(200).end(output);
  } catch (error) {
    console.error("Sequence import failed", error.message, error.cause?.code);
    res.status(502).end();
  }
}
