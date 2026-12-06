/**
 * Minimal query surface the ingest needs; a pg.Client or pg.Pool satisfies it, so tests can pass a fake.
 * Each call must stand alone (no begin/commit across calls), which keeps it safe on a pool.
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}
