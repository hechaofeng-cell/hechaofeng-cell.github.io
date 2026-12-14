import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { isLogDate, logTags } from './lib/content-format';

export const collections = {
  log: defineCollection({
    loader: glob({ pattern: '*.md', base: './src/content/log' }),
    schema: z.object({
      title: z.string(),
      date: z.string().refine(isLogDate, '日期须为有效的 YYYY-MM-DD'),
      tag: z.enum(logTags),
      excerpt: z.string().optional(),
      quote: z.string().optional(),
      quoteAuthor: z.string().optional(),
      project: z.string().optional(),
      tags: z.array(z.string()).optional(),
      related: z.array(z.string()).optional(),
      updatedAt: z.string().refine(isLogDate).optional(),
      visibility: z.enum(['public','private','draft']).optional(),
      hidden: z.boolean().optional(),
      preview: z.boolean().optional(),
    }),
  }),
};
