import { CircuitComponent } from '../types/circuit';

/**
 * Parses a comma- or semicolon-separated custom tags string into clean, unique tags.
 * Strips optional leading `#` characters and deduplicates case-insensitively while preserving display case.
 */
export function parseComponentTags(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const segment of raw.split(/[,;]+/)) {
    const cleaned = segment.trim().replace(/^#+/, '').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

export function formatComponentTags(tags: string[]): string {
  return parseComponentTags(tags.join(', ')).join(', ');
}

export function addComponentTag(raw: unknown, addition: string): string {
  const existing = parseComponentTags(raw);
  const toAdd = parseComponentTags(addition);
  if (toAdd.length === 0) return existing.join(', ');
  return parseComponentTags([...existing, ...toAdd].join(', ')).join(', ');
}

export function removeComponentTag(raw: unknown, tagToRemove: string): string {
  const target = tagToRemove.trim().replace(/^#+/, '').trim().toLowerCase();
  const remaining = parseComponentTags(raw).filter(
    (tag) => tag.toLowerCase() !== target
  );
  return remaining.join(', ');
}

export function getComponentCustomTags(comp: CircuitComponent): string[] {
  return parseComponentTags(comp.properties.custom_tags);
}

/**
 * Reads user-defined notes for any component, preferring `properties.custom_notes`
 * (editable via PropertiesPanel + undo history) with fallback to top-level `comp.notes`.
 */
export function getComponentCustomNotes(comp: CircuitComponent): string {
  if (typeof comp.properties.custom_notes === 'string') {
    return comp.properties.custom_notes;
  }
  if (typeof comp.notes === 'string') {
    return comp.notes;
  }
  return '';
}

export function matchesComponentNotesQuery(
  comp: CircuitComponent,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return getComponentCustomNotes(comp).toLowerCase().includes(q);
}

export interface CustomTagSummary {
  tag: string;
  count: number;
}

/**
 * Collects all unique custom tags assigned across circuit components with occurrence counts.
 */
export function collectAllCustomTags(components: CircuitComponent[]): CustomTagSummary[] {
  const counts = new Map<string, { tag: string; count: number }>();

  for (const comp of components) {
    for (const tag of getComponentCustomTags(comp)) {
      const key = tag.toLowerCase();
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { tag, count: 1 });
      }
    }
  }

  return Array.from(counts.values()).sort(
    (a, b) => b.count - a.count || a.tag.localeCompare(b.tag)
  );
}

/**
 * Returns true if the component's custom tags match all comma/semicolon-separated terms in `query`.
 */
export function matchesComponentTagQuery(
  comp: CircuitComponent,
  query: string
): boolean {
  const terms = parseComponentTags(query).map((t) => t.toLowerCase());
  if (terms.length === 0) return true;

  const compTags = getComponentCustomTags(comp).map((t) => t.toLowerCase());
  if (compTags.length === 0) return false;

  return terms.every((term) => compTags.some((tag) => tag.includes(term)));
}

/**
 * Finds all circuit components whose custom tags match a non-empty tag query.
 */
export function findComponentsByTag(
  components: CircuitComponent[],
  query: string
): CircuitComponent[] {
  const terms = parseComponentTags(query);
  if (terms.length === 0) return [];
  return components.filter((comp) => matchesComponentTagQuery(comp, query));
}

/**
 * Collects the set of symbol type IDs among placed components matching a tag query.
 */
export function collectMatchingSymbolTypesByTag(
  components: CircuitComponent[],
  query: string
): Set<string> {
  const matched = findComponentsByTag(components, query);
  return new Set(matched.map((c) => c.type));
}
