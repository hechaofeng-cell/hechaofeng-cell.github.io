import type { APIRoute } from 'astro';
import { getLogs } from '../lib/log';
import type { PublicMemoryIndexItem } from '../lib/memory-search';

function stripMarkdown(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const GET: APIRoute = async () => {
  // getLogs() already filters out hidden: true entries. Also exclude preview-only drafts.
  const entries = (await getLogs()).filter(({ data }) => !data.preview);
  const index: PublicMemoryIndexItem[] = entries.map((entry) => ({
    id: entry.id,
    url: `/log/${encodeURIComponent(entry.id)}/`,
    title: entry.data.title,
    date: entry.data.date,
    tag: entry.data.tag,
    excerpt: entry.data.excerpt ?? '',
    quote: entry.data.quote ?? '',
    content: stripMarkdown(entry.body ?? '').slice(0, 2600),
  }));

  return new Response(JSON.stringify(index), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
