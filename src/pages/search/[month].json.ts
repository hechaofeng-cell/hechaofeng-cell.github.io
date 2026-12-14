import type { APIRoute } from 'astro';
import { byMonth } from '../../lib/log';
import type { PublicMemoryIndexItem } from '../../lib/memory-search';

export async function getStaticPaths() {
  return [...await byMonth()].map(([month,logs]) => {
    const items: PublicMemoryIndexItem[] = logs.map(({id,data,body}) => ({
      id, url: '/log/' + encodeURIComponent(id) + '/',
      title:data.title, date:data.date, tag:data.tag, project:data.project,
      tags:data.tags, excerpt:data.excerpt ?? '', quote:data.quote ?? '', content:body ?? '',
    }));
    return {params:{month}, props:{items}};
  });
}

export const GET: APIRoute = ({props}) => Response.json(props.items);
