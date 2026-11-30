import { getCollection } from 'astro:content';

export async function getLogs() {
  return (await getCollection('log', (entry) => entry.data.hidden !== true)).sort(
    (a, b) => b.data.date.localeCompare(a.data.date) || b.id.localeCompare(a.id),
  );
}
