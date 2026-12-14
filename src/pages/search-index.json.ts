import type { APIRoute } from 'astro';
import { byMonth } from '../lib/log';

export const GET: APIRoute = async () => Response.json({
  version: 2,
  months: [...(await byMonth()).keys()],
});
