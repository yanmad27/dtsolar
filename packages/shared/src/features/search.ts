/** Global top-bar search (docs/api-contract.md "Search & notifications"). IDs are decimal strings. */
export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 100;
export const SEARCH_LIMIT_PER_SECTION = 5;

export interface SearchHit {
  id: string;
  label: string;
  sublabel: string | null;
  /** Web route to open the hit. */
  href: string;
  /** True for a draft site (`ban_nhap`) and for its devices; always false for customers and tickets. */
  draft: boolean;
}

/** A section is `[]` when the caller lacks its read permission or nothing matched. */
export interface SearchResponse {
  customers: SearchHit[];
  sites: SearchHit[];
  devices: SearchHit[];
  tickets: SearchHit[];
}
