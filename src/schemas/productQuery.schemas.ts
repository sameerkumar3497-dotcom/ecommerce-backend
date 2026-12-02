import { z } from 'zod';

export const PRODUCT_SORTS = [
  'newest',
  'price_asc',
  'price_desc',
  'name_asc',
] as const;
export type ProductSort = (typeof PRODUCT_SORTS)[number];

const MAX_PRICE_PAISE = 100_000_000; // same limit as product prices

// Query values arrive as text, so convert to a number first, then check it
const intParam = (name: string) =>
  z.coerce
    .number({ error: `${name} must be a number` })
    .int({ error: `${name} must be a whole number` });

// An empty value (?search=) counts as "not provided"
const optionalText = (name: string) =>
  z
    .string({ error: `${name} must be a single text value` })
    .trim()
    .max(100, { error: `${name} must be at most 100 characters` })
    .transform((value) => (value === '' ? undefined : value))
    .optional();

export const listProductsQuerySchema = z
  .object({
    page: intParam('page')
      .min(1, { error: 'page must be at least 1' })
      .max(10_000, { error: 'page must be at most 10000' })
      .default(1),
    limit: intParam('limit')
      .min(1, { error: 'limit must be at least 1' })
      .max(50, { error: 'limit must be at most 50' })
      .default(20),
    sort: z
      .enum(PRODUCT_SORTS, {
        error: `sort must be one of: ${PRODUCT_SORTS.join(', ')}`,
      })
      .default('newest'),
    category: optionalText('category'),
    search: optionalText('search'),
    minPrice: intParam('minPrice')
      .min(0, { error: 'minPrice cannot be negative' })
      .max(MAX_PRICE_PAISE, { error: 'minPrice is too large' })
      .optional(),
    maxPrice: intParam('maxPrice')
      .min(0, { error: 'maxPrice cannot be negative' })
      .max(MAX_PRICE_PAISE, { error: 'maxPrice is too large' })
      .optional(),
    // z.coerce.boolean() would turn "false" into true, so we convert it ourselves
    inStock: z
      .enum(['true', 'false'], { error: 'inStock must be true or false' })
      .transform((value) => value === 'true')
      .optional(),
  })
  .refine(
    (data) =>
      data.minPrice === undefined ||
      data.maxPrice === undefined ||
      data.minPrice <= data.maxPrice,
    { error: 'minPrice cannot be greater than maxPrice', path: ['minPrice'] },
  );

export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
