/** File metadata as returned by the files API (no storage path). IDs and sizes are decimal strings. */
export interface FileDto {
  id: string;
  module: string;
  entityType: string;
  entityId: string | null;
  originalName: string;
  mimeType: string;
  fileSize: string;
  createdAt: string;
}

/** Upload limits shared by API and web (client-side validation mirrors the server). */
export const FILE_MAX_BYTES = 50 * 1024 * 1024;
