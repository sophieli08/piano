// Compact lookup hints, never proof. A bag of pitch classes tolerates a few
// recognition errors. Ordered pitch windows also distinguish similar pieces.
export function signature(pitches: number[]) {
  const histogram = Array<number>(12).fill(0);
  const windows = new Set<number>();
  let code = 0;
  for (let i = 0; i < pitches.length; i++) {
    const pitch = pitches[i];
    histogram[pitch % 12]++;
    code = ((code << 7) | pitch) & 0xfffffff;
    if (i >= 3) windows.add(Math.imul(code ^ (code >>> 13), 0x9e3779b1) >>> 0);
  }
  return {
    count: pitches.length,
    histogram: histogram.map(n => Math.round(n * 255 / pitches.length)),
    windows: [...windows].sort((a,b) => a-b).slice(0, 12),
  };
}

type Signature = ReturnType<typeof signature>;
export interface Entry extends Signature { source: "mutopia" | "mfiles"; path: string; hash: string }

export function normalize(title: string) {
  return title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\.(?:pdf|musicxml|xml|mxl|midi?)$/, "")
    .replace(/[^a-z0-9]+/g, " ").trim().slice(0, 150);
}

// Rank using note content first. A spelling match is useful for finding
// other editions, but never participates in the final note comparison.
export function shortlist(entries: Entry[], score: Signature, hints: string[]) {
  const names = hints.map(normalize).filter(name => name.length >= 5);
  const hashes = new Set(score.windows);
  return entries.map(entry => {
    const overlap = entry.windows.filter(n => hashes.has(n)).length / Math.max(1, hashes.size);
    const distance = entry.histogram.reduce((s, n, i) => s + Math.abs(n - score.histogram[i]), 0) / 510;
    const size = Math.min(entry.count, score.count) / Math.max(entry.count, score.count);
    const name = normalize(entry.path.split("/").at(-1)!);
    const title = name.length >= 5 && names.some(h => h.includes(name) || name.includes(h));
    const rank = 4 * overlap + 2 * size - 2 * distance + Number(title);
    return { entry, rank, plausible: title || overlap >= 0.25 || (distance < 0.09 && size >= 0.9) };
  }).filter(c => c.plausible).sort((a,b) => b.rank - a.rank).slice(0, 4).map(c => c.entry);
}

// Return a known catalog phrase only. Never pass the raw hint to search.
export function publicTitle(titles: string[], hints: string[]) {
  const queries = hints.map(h => normalize(h).replace(/\b(?:sheet music|piano solo|score|scan|piano|final|copy)\b/g, "")
    .replace(/ +/g, " ").trim()).filter(h => h.length >= 5 && /[a-z]{3}/.test(h));
  let best = "", rank = 0;
  for (const title of titles) {
    for (const q of queries) {
      if (q === title) return title;
      const candidate = " " + title + " ", search = " " + q + " ";
      if (!candidate.includes(search) && !search.includes(candidate)) continue;
      const score = Math.min(title.length, q.length) / Math.max(title.length, q.length);
      if (score > rank && score > 0.38) { best = title; rank = score; }
    }
  }
  return best;
}
