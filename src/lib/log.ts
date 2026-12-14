import { getCollection, type CollectionEntry } from 'astro:content';

type Log = CollectionEntry<'log'>;

export async function getLogs() {
  const entries = await getCollection('log', ({data}) =>
    !data.hidden && !data.preview && (!data.visibility || data.visibility === 'public'));
  return entries.sort((a,b) => b.data.date.localeCompare(a.data.date) || b.id.localeCompare(a.id));
}

export function byProject(logs: Log[], project: string) {
  return logs.filter(entry => entry.data.project === project).reverse();
}

export async function byMonth() {
  const groups = new Map<string, Log[]>();
  for (const entry of await getLogs()) {
    const month = entry.data.date.slice(0,7);
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month)!.push(entry);
  }
  return groups;
}
