/** Server-side fetch for SSG/SSR pages (catalog, verify). Hits the API directly. */
const API = process.env.API_URL ?? 'http://localhost:4000';

export async function serverGet<T>(
  path: string,
  revalidate = 60,
): Promise<T | null> {
  try {
    const res = await fetch(`${API}${path}`, { next: { revalidate } });
    if (!res.ok) return null;
    const json = await res.json();
    return json.data as T;
  } catch {
    return null;
  }
}
