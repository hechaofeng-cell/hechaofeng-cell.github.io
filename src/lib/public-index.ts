import { requestedMonths, type PublicMemoryIndexItem } from './memory-search.ts';

const shards = new Map<string, Promise<PublicMemoryIndexItem[]>>();
let available: string[] | undefined;

export async function loadPublicIndex(question: string) {
  if (!available) {
    const response = await fetch('/search-index.json');
    if (!response.ok) throw new Error('无法读取公开随记目录。');
    const index = await response.json();
    if (index.version !== 2 || !Array.isArray(index.months)) throw new Error('随记索引已更新，请刷新页面。');
    available = index.months as string[];
  }
  const months = requestedMonths(question);
  const keys = available.filter((key) => {
    const [year, month] = key.split('-').map(Number);
    return /^\d{4}-\d{2}$/.test(key) && (!months.size || months.has(month) || months.has(year * 12 + month));
  });
  const result: PublicMemoryIndexItem[] = [];
  for (let offset = 0; offset < keys.length; offset += 4) {
    const batch = await Promise.all(
      keys.slice(offset, offset + 4).map((key) => {
        if (!shards.has(key))
          shards.set(
            key,
            fetch('/search/' + key + '.json')
              .then(async (res) => {
                if (!res.ok) throw new Error('暂时无法读取 ' + key + ' 的随记，请重试。');
                return (await res.json()) as PublicMemoryIndexItem[];
              })
              .catch((error) => {
                shards.delete(key);
                throw error;
              }),
          );
        return shards.get(key)!;
      }),
    );
    result.push(...batch.flat());
  }
  return result;
}
