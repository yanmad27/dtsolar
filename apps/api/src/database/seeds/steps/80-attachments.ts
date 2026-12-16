import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { SeedStep } from '../seed-step';
import { readEnv } from '../../../config/env';
import { vn } from '../dtsolar-fixture';
import { keepUpdatedAt } from '../seed-sql';
import { DRAWER_ATTACHMENTS, DRAWER_TICKET } from '../dtsolar-tickets';

// A valid 8x8 JPEG (SOI..EOI), stands in for the on-site photo.
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAACKADAAQAAAABAAAACAAAAAD/7QA4UGhvdG9zaG9wIDMuMAA4QklNBAQAAAAAAAA4QklNBCUAAAAAABDUHYzZjwCyBOmACZjs+EJ+/8AAEQgACAAIAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/bAEMAAgICAgICAwICAwUDAwMFBgUFBQUGCAYGBgYGCAoICAgICAgKCgoKCgoKCgwMDAwMDA4ODg4ODw8PDw8PDw8PD//bAEMBAgICBAQEBwQEBxALCQsQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEP/dAAQAAf/aAAwDAQACEQMRAD8A87ooor8rP4DP/9k=', 'base64');
const LOG = Buffer.from([
  '[2025-01-16 09:31:12] INV-02 communication timeout (SmartLogger -> inverter), retry 3/3',
  '[2025-01-16 09:31:42] INV-02 status: offline; DC input present, AC output 0 kW',
  '[2025-01-16 09:40:05] SCADA link to INV-02 lost; other inverters (INV-01, INV-03..07) reachable',
  '[2025-01-16 10:15:00] Technician on site: network cable between SmartLogger and INV-02 suspected',
  '',
].join('\n'), 'utf8');
const CONTENT = [LOG, JPEG];
const AT = [vn(2025, 1, 16, 10, 30), vn(2025, 1, 16, 11, 0)];

/**
 * The 2 attachments of ticket BT-250116-0043 (spec 7.6): `files` rows (module `tickets`, entity `ticket`) keyed by `(entity, original name)` plus the
 * small placeholder bytes under the configured storage root (outside the source tree). Missing rows/files are created; a re-run changes nothing.
 */
const step: SeedStep = {
  name: 'attachments',
  async run({ ds, organizationId: org }) {
    const [ticket] = (await ds.query('SELECT id, assignee_id FROM tickets WHERE organization_id = $1 AND code = $2 AND deleted_at IS NULL', [org, DRAWER_TICKET])) as { id: string; assignee_id: string }[];
    if (!ticket) return;
    const root = resolve(readEnv().storageRoot);
    for (const [i, att] of DRAWER_ATTACHMENTS.entries()) {
      const ext = att.name.slice(att.name.lastIndexOf('.'));
      const storedName = `seed-${DRAWER_TICKET.toLowerCase()}-${i + 1}${ext}`;
      const bytes = CONTENT[i];
      const [row] = (await ds.query('SELECT id, relative_path, mime_type, file_size FROM files WHERE organization_id = $1 AND entity_type = $2 AND entity_id = $3 AND original_name = $4 AND deleted_at IS NULL', [org, 'ticket', ticket.id, att.name])) as { id: string; relative_path: string; mime_type: string; file_size: string }[];
      // An existing row is reconciled in place: its own path gets the bytes back, its metadata is corrected.
      const relativePath = row?.relative_path ?? ['organizations', org, 'tickets', '2025', '01', storedName].join('/');
      const abs = resolve(root, relativePath);
      if (relative(root, abs).startsWith('..') || isAbsolute(relativePath)) continue;
      if (!(await stat(abs).then((s) => s.isFile() && s.size === bytes.length, () => false))) {
        await mkdir(dirname(abs), { recursive: true });
        await writeFile(abs, bytes);
      }
      if (row) {
        if (row.mime_type !== att.mime || Number(row.file_size) !== bytes.length) await keepUpdatedAt(ds, 'UPDATE files SET mime_type = $1, file_size = $2, updated_at = created_at WHERE id = $3', [att.mime, bytes.length, row.id]);
        continue;
      }
      await ds.query('INSERT INTO files (organization_id, module, entity_type, entity_id, original_name, stored_name, mime_type, file_size, relative_path, uploaded_by, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)',
        [org, 'tickets', 'ticket', ticket.id, att.name, storedName, att.mime, bytes.length, relativePath, ticket.assignee_id, AT[i], AT[i]]);
    }
  },
};
export default step;
