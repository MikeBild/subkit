export type FacetRow<D extends string> = Readonly<Record<D, string | null>> & {
  readonly n?: number;
};

export type FacetCounts<D extends string> = Record<D, Record<string, number>>;

export function countFacets<D extends string>(
  rows: ReadonlyArray<FacetRow<D>>,
  dimensions: readonly D[],
  filters: Partial<Record<D, string | undefined>>,
): FacetCounts<D> {
  const counts = Object.fromEntries(dimensions.map((d) => [d, {}])) as FacetCounts<D>;
  for (const row of rows) {
    for (const dimension of dimensions) {
      const others = dimensions.every((other) => {
        if (other === dimension) return true;
        const wanted = filters[other];
        return wanted === undefined || row[other] === wanted;
      });
      const value = row[dimension];
      if (!others || value === null) continue;
      const bucket: Record<string, number> = counts[dimension];
      bucket[value] = (bucket[value] ?? 0) + (row.n ?? 1);
    }
  }
  return counts;
}

export function stateFacet<S extends string>(
  counts: Readonly<Record<string, number>>,
  states: readonly S[],
): Record<"all" | S, number> {
  const out = { all: 0 } as Record<"all" | S, number>;
  for (const state of states) {
    const n = counts[state] ?? 0;
    out[state] = n;
    out.all += n;
  }
  return out;
}
