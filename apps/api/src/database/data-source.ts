import 'reflect-metadata';
import { join } from 'node:path';
import { types as pgTypes } from 'pg';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { loadEnv, readEnv } from '../config/env';
import { SnakeNamingStrategy } from './naming';

/** pg type parsers scoped to our pool (never the global registry): DATE (OID 1082) stays a 'YYYY-MM-DD' string, not a local-midnight Date. */
const DATE_OID = 1082;
const poolTypes = {
  getTypeParser: ((oid: number, format?: 'text' | 'binary') => (oid === DATE_OID ? (v: string) => v : pgTypes.getTypeParser(oid, format as 'text'))) as typeof pgTypes.getTypeParser,
};

export function buildDataSourceOptions(): DataSourceOptions {
  const { db } = readEnv();
  return {
    type: 'postgres',
    host: db.host, port: db.port, username: db.user, password: db.password, database: db.name,
    ssl: db.ssl === 'no-verify' ? { rejectUnauthorized: false } : db.ssl,
    entities: [join(__dirname, 'entities', '*.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
    namingStrategy: new SnakeNamingStrategy(),
    // Options passed straight to the pg Pool. Session time zone is UTC regardless of the server default.
    extra: { max: db.poolMax, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, options: '-c timezone=UTC', types: poolTypes },
    synchronize: false,
  };
}

loadEnv();
// Default export for the TypeORM CLI.
export default new DataSource(buildDataSourceOptions());
