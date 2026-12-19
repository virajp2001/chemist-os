import 'server-only';

export type Paginated<T> = { items: T[]; total: number; page: number; limit: number };

/** In-memory pagination. Move to backend query params when datasets grow large. */
export function paginate<T>(rows: T[], page: number, limit: number): Paginated<T> {
  const start = (page - 1) * limit;
  return { items: rows.slice(start, start + limit), total: rows.length, page, limit };
}
