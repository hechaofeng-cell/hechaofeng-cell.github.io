import { isLogDate } from './content-format';

export const growthStorageKey = 'he-growth-list';

export interface GrowthItem {
  title: string;
  date: string;
  done: boolean;
  hidden: boolean;
}

export interface GrowthList {
  visible: boolean;
  items: GrowthItem[];
}

function isGrowthItem(item: unknown): item is GrowthItem {
  if (!item || typeof item !== 'object') return false;
  const { title, date, done, hidden } = item as Partial<GrowthItem>;
  return typeof title === 'string' && Boolean(title.trim())
    && typeof date === 'string' && (!date || isLogDate(date))
    && typeof done === 'boolean' && typeof hidden === 'boolean';
}

export function readGrowthList(): GrowthList {
  const empty = { visible: true, items: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(growthStorageKey) ?? 'null');
    if (typeof raw?.visible !== 'boolean' || !Array.isArray(raw?.items)) return empty;
    return { visible: raw.visible, items: raw.items.filter(isGrowthItem) };
  } catch {
    return empty;
  }
}

export function writeGrowthList(list: GrowthList): void {
  localStorage.setItem(growthStorageKey, JSON.stringify(list));
}
