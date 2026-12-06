/** Minimal query surface the ingest needs; a pg.Client or pg.Pool satisfies it, so tests can pass a fake. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}
