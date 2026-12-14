// Compare the recognizer's final pitches with the independent segmentation
// stage. These broad limits catch lost systems and runaway repeated symbols.
// Rest-only bars and a few missed or extra detections are normal.
export function plausibleScore(xml, detectedHeads, grandStaff = false) {
  const pitches = xml.match(/<pitch\b/g)?.length ?? 0;
  if (!pitches) return false;
  if (grandStaff && !/<staff>2<\/staff>/.test(xml)) return false;
  if (detectedHeads >= 16 && (pitches < detectedHeads * 0.65 || pitches > detectedHeads * 1.6)) return false;
  const measures = xml.match(/<measure\b[^>]*>[\s\S]*?<\/measure>/g) ?? [];
  const sounding = measures.filter((m) => m.includes("<pitch>")).length;
  return measures.length > 0 && (measures.length < 6 || sounding * 2 >= measures.length);
}
