import 'reflect-metadata';
import { join } from 'node:path';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { loadEnv, readEnv } from '../config/env';
import { SnakeNamingStrategy } from './naming';

export function buildDataSourceOptions(): DataSourceOptions {
  const { db, nodeEnv } = readEnv();
  return {
    type: 'mysql',
    host: db.host, port: db.port, username: db.user, password: db.password, database: db.name,
    charset: 'utf8mb4', timezone: 'Z',
    entities: [join(__dirname, 'entities', '*.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
    namingStrategy: new SnakeNamingStrategy(),
    // mysql:8 caching_sha2 over plain TCP (local docker); use TLS in production.
    // DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true opts in for a private container network (docker-compose.dokploy.yml).
    extra: nodeEnv !== 'production' || process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true' ? { allowPublicKeyRetrieval: true } : {},
    synchronize: false,
  };
}

loadEnv();
// Default export for the TypeORM CLI.
export default new DataSource(buildDataSourceOptions());
