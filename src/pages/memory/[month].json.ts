import type { APIRoute } from 'astro';
import { byMonth } from '../../lib/log';

export async function getStaticPaths() {
  const groups = await byMonth();
  return [...groups].map(([month, logs]) => ({
    params: { month },
    props: { cards: logs.map(({ id, data: { title, date, tag, excerpt } }) =>
      ({ id, title, date, tag, excerpt })) },
  }));
}

export const GET: APIRoute = ({ props }) => Response.json(props.cards);
