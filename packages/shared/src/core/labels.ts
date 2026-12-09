/** Vietnamese label maps: one `Record<Id, string>` per enum, defined next to the enum in its feature file. */
export type LabelMap<K extends string> = Record<K, string>;
/** Label for an id, falling back to the raw id for unknown values. */
export const labelOf = <K extends string>(map: LabelMap<K>, id: string | null | undefined): string =>
  (id && (map as Record<string, string>)[id]) || id || '';
