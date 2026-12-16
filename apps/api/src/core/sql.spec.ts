import { QueryFailedError } from 'typeorm';
import { dupKeyConstraint, isDupKey } from './errors';
import { ciLike, escapeLike, likeContains } from './pagination';
import { inList, ph, phs, quoteId, upsertSql } from './sql';

describe('isDupKey (PG 23505)', () => {
  it('detects a wrapped TypeORM error and a raw pg error, rejects others', () => {
    expect(isDupKey(new QueryFailedError('q', [], Object.assign(new Error('dup'), { code: '23505' })))).toBe(true);
    expect(isDupKey({ code: '23505' })).toBe(true);
    expect(isDupKey({ code: 'ER_DUP_ENTRY' })).toBe(false);
    expect(isDupKey({ driverError: { code: '23503' } })).toBe(false);
    expect(isDupKey(null)).toBe(false);
  });
});

describe('dupKeyConstraint', () => {
  it('returns the constraint name only for unique violations', () => {
    const pg = Object.assign(new Error('dup'), { code: '23505', constraint: 'uq_sites_serial' });
    expect(dupKeyConstraint(new QueryFailedError('q', [], pg))).toBe('uq_sites_serial');
    expect(dupKeyConstraint(pg)).toBe('uq_sites_serial');
    expect(dupKeyConstraint({ code: '23503', constraint: 'fk_x' })).toBeUndefined();
    expect(dupKeyConstraint(new Error('x'))).toBeUndefined();
    expect(dupKeyConstraint(null)).toBeUndefined();
  });
});

describe('ciLike', () => {
  it('emits unaccent+lower on a C-collated column with a single-backslash ESCAPE', () => {
    expect(ciLike('c.name', ':q')).toBe(`lower(f_unaccent(c.name COLLATE "C")) LIKE lower(f_unaccent(:q)) ESCAPE '\\'`);
    expect(ciLike('"name"', '$2')).toContain('f_unaccent($2)');
  });
  it('escapes %, _ and \\ and NFC-normalises the term', () => {
    expect(escapeLike('50%_a\\')).toBe('50\\%\\_a\\\\');
    expect(likeContains('a%b_c')).toBe('%a\\%b\\_c%');
    const decomposed = 'Ha\u0300 No\u0323\u0302i'; // NFD
    expect(likeContains(decomposed)).toBe(`%${decomposed.normalize('NFC')}%`);
    expect(likeContains(decomposed)).not.toBe(`%${decomposed}%`);
  });
});

describe('sql helpers', () => {
  it('placeholders and identifiers', () => {
    expect(ph(3)).toBe('$3');
    expect(phs(3, 2)).toBe('$2, $3, $4');
    expect(quoteId('a"b')).toBe('"a""b"');
  });
  it('inList uses a typed bigint[] ANY', () => {
    expect(inList('s."id"', 2)).toBe('s."id" = ANY($2::bigint[])');
  });
  it('upsertSql: update non-conflict cols, DO NOTHING, returning', () => {
    expect(upsertSql('t', ['org', 'k', 'v'], ['org', 'k'])).toBe('INSERT INTO "t" ("org", "k", "v") VALUES ($1, $2, $3) ON CONFLICT ("org", "k") DO UPDATE SET "v" = EXCLUDED."v"');
    expect(upsertSql('t', ['org', 'k', 'v'], ['org', 'k'], { doNothing: true })).toMatch(/ON CONFLICT \("org", "k"\) DO NOTHING$/);
    expect(upsertSql('t', ['k'], ['k'])).toMatch(/DO NOTHING$/);
    expect(upsertSql('t', ['k', 'v'], ['k'], { returning: ['id'] })).toMatch(/EXCLUDED\."v" RETURNING "id"$/);
  });
});
