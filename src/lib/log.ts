import { getCollection } from 'astro:content';

export async function getLogs() {
  return (await getCollection('log')).sort(
    (a, b) => b.data.date.localeCompare(a.data.date) || b.id.localeCompare(a.id),
  );
}
