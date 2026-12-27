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

// Query values arrive as text, so convert to a number first, then check it
export const intParam = (name: string) =>
  z.coerce
    .number({ error: `${name} must be a number` })
    .int({ error: `${name} must be a whole number` });
