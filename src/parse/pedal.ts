// MIDI CC64 holds the dampers up after a key is released. Keep the physical
// key duration separate for the keyboard, practice and score comparison.
export function pedalRelease(controls: {ticks: number; value: number}[], end: number) {
  const spans: {down: number; up: number}[] = [];
  let down: number | undefined;
  for (const event of controls) {
    if (event.value >= 0.5) down ??= event.ticks;
    else if (down !== undefined) {
      spans.push({ down, up: event.ticks });
      down = undefined;
    }
  }
  if (down !== undefined) spans.push({ down, up: end });
  return (tick: number) => {
    let lo = 0, hi = spans.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      // A key ending on the pedal change belongs to the preceding harmony.
      if (spans[mid].down < tick) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(tick, spans[lo - 1]?.up ?? tick);
  };
}
