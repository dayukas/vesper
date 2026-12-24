export type SettingsSearchCategoryId =
  | 'general'
  | 'appearance'
  | 'layout'
  | 'library'
  | 'playback'
  | 'sources'
  | 'privacy';

export const SETTINGS_SEARCH_CATEGORY_ORDER: ReadonlyArray<SettingsSearchCategoryId> = [
  'general',
  'appearance',
  'layout',
  'library',
  'playback',
  'sources',
  'privacy',
];

export const SETTINGS_SEARCH_CATEGORY_LABELS: Record<SettingsSearchCategoryId, string> = {
  general: 'General',
  appearance: 'Look & Theme',
  layout: 'Layout & Advanced',
  library: 'Library',
  playback: 'Playback',
  sources: 'Sources',
  privacy: 'Hidden',
};

export const SETTINGS_QUICK_SEARCH_SUGGESTIONS: ReadonlyArray<string> = [
  'Versions',
  'Home Canvas',
  'Theme',
  'Mini Player',
  'Crossfade',
  'Offline',
  'Discord',
  'Shortcuts',
];

export function tokenizeSettingsQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export function matchesSettingsQuery(query: string, ...terms: string[]): boolean {
  const tokens = tokenizeSettingsQuery(query);
  if (tokens.length === 0) return true;
  const hay = terms.join(' ').toLowerCase();
  return tokens.every((token) => hay.includes(token));
}

export interface SearchableSettingsCard {
  id: string;
  category: SettingsSearchCategoryId;
  visible: boolean;
}

export interface SettingsCategoryMatchSummary {
  id: SettingsSearchCategoryId;
  label: string;
  count: number;
}

export function summarizeSettingsSearchCategories(
  cards: ReadonlyArray<SearchableSettingsCard>
): SettingsCategoryMatchSummary[] {
  const counts = new Map<SettingsSearchCategoryId, number>();
  for (const card of cards) {
    if (!card.visible) continue;
    counts.set(card.category, (counts.get(card.category) ?? 0) + 1);
  }
  const summary: SettingsCategoryMatchSummary[] = [];
  for (const id of SETTINGS_SEARCH_CATEGORY_ORDER) {
    const count = counts.get(id) ?? 0;
    if (count > 0) {
      summary.push({
        id,
        label: SETTINGS_SEARCH_CATEGORY_LABELS[id],
        count,
      });
    }
  }
  return summary;
}
