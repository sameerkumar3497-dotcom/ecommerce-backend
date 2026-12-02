import type {
  ProductListRow,
  ProductWithRelations,
} from '../repositories/product.repository';

// Admin view: everything, including the exact stock and the active flag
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

// Public product card (lists): no description, no exact stock
export function toPublicListItem(product: ProductListRow) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    pricePaise: product.pricePaise,
    imageUrl: product.imageUrl,
    category: product.category,
    inStock: (product.inventory?.quantity ?? 0) > 0,
  };
}

// Public product page: adds the description
export function toPublicDetail(product: ProductWithRelations) {
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    pricePaise: product.pricePaise,
    imageUrl: product.imageUrl,
    category: product.category,
    inStock: (product.inventory?.quantity ?? 0) > 0,
    createdAt: product.createdAt,
  };
}
