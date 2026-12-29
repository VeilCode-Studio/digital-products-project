// Reading every row of a list that keeps growing. The database hands back at most 1,000 rows a request without
// saying it stopped, so totals would quietly come out too low.

type Page = PromiseLike<{ data: unknown; error: unknown }>;

/** Every row, a batch at a time. The query must have a fixed order. `failed` is thrown when a batch can't be read. */
export async function readAll<T>(page: (from: number, to: number) => Page, failed: () => Error, batch = 500): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += batch) {
    const { data, error } = await page(from, from + batch - 1);
    if (error) throw failed();
    const found = (data ?? []) as T[];
    rows.push(...found);
    if (found.length < batch) return rows;
  }
}

/** The same for "one of these values": long lists are asked in parts, since they travel in the request's address. */
export async function readAllIn<T>(values: string[], page: (part: string[], from: number, to: number) => Page, failed: () => Error, size = 100): Promise<T[]> {
  const parts = Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size));
  return (await Promise.all(parts.map((part) => readAll<T>((from, to) => page(part, from, to), failed)))).flat();
}
