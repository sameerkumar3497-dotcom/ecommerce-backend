import type { ProductWithRelations } from '../repositories/product.repository';

export function toProductResponse(product: ProductWithRelations) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    pricePaise: product.pricePaise,
    imageUrl: product.imageUrl,
    isActive: product.isActive,
    category: product.category,
    stock: product.inventory?.quantity ?? 0,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}
