import { z } from 'zod';

export const idParamSchema = z.object({
  id: z.uuid({ error: 'Invalid id' }),
});

export const slugParamSchema = z.object({
  slug: z
    .string()
    .max(200, { error: 'Invalid slug' })
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: 'Invalid slug' }),
});
