type Chunk<T> = { data: T[] | null; error: { code?: string; message?: string } | null }

export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<Chunk<T>>, chunk = 1000): Promise<T[]> {
  const all: T[] = []
  for (let from = 0; ; from += chunk) {
    const { data, error } = await page(from, from + chunk - 1)
    if (error) throw error
    const rows = data ?? []
    all.push(...rows)
    if (rows.length < chunk) return all
  }
}
