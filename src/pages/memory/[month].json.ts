import type { APIRoute } from 'astro';
import { getLogs } from '../../lib/log';

export async function getStaticPaths() {
  const entries = (await getLogs()).filter(({ data }) => !data.preview);
  const groups = new Map<string, typeof entries>();
  for (const entry of entries) {
    const month = entry.data.date.slice(0, 7);
    if (!groups.has(month)) groups.set(month, []);
    groups.get(month)!.push(entry);
  }
  return [...groups].map(([month, logs]) => ({
    params: { month },
    props: { cards: logs.map(({ id, data: { title, date, tag, excerpt } }) =>
      ({ id, title, date, tag, excerpt })) },
  }));
}

export const GET: APIRoute = ({ props }) => Response.json(props.cards);
