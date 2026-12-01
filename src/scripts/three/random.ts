/** Repeatable pseudo-random numbers in [0, 1), so a set looks the same on every visit. */
export function seeded(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
