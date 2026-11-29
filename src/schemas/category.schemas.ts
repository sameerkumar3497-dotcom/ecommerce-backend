import { z } from 'zod';
import { slugify } from '../utils/slug';

const nameField = z
  .string({ error: 'Name is required' })
  .trim()
  .min(1, { error: 'Name is required' })
  .max(100, { error: 'Name must be at most 100 characters' })
  .refine((value) => slugify(value).length > 0, {
    error: 'Name must contain at least one English letter or number',
  });

const descriptionField = z
  .string({ error: 'Description must be text' })
  .trim()
  .min(1, { error: 'Description cannot be empty (send null to remove it)' })
  .max(500, { error: 'Description must be at most 500 characters' });

export const createCategorySchema = z.object({
  name: nameField,
  description: descriptionField.optional(),
});

export const updateCategorySchema = z
  .object({
    name: nameField.optional(),
    description: descriptionField.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    error: 'Provide at least one field to update',
  });

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
