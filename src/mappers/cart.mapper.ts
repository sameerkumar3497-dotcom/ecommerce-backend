import { MAX_QUANTITY_PER_ITEM } from '../config/limits';
import type { CartWithItems } from '../repositories/cart.repository';

export type CartIssue =
  'PRODUCT_UNAVAILABLE' | 'OUT_OF_STOCK' | 'NOT_ENOUGH_STOCK';

function findIssue(
  isActive: boolean,
  stock: number,
  quantity: number,
): CartIssue | null {
  if (!isActive) return 'PRODUCT_UNAVAILABLE';
  if (stock <= 0) return 'OUT_OF_STOCK';
  if (stock < quantity) return 'NOT_ENOUGH_STOCK';
  return null;
}

export function toCartResponse(cart: CartWithItems | null) {
  const items = (cart?.items ?? []).map(({ quantity, product }) => {
    const stock = product.inventory?.quantity ?? 0;

    return {
      productId: product.id,
      name: product.name,
      slug: product.slug,
      imageUrl: product.imageUrl,
      unitPricePaise: product.pricePaise,
      quantity,
      lineTotalPaise: product.pricePaise * quantity,
      maxQuantity: product.isActive
        ? Math.min(stock, MAX_QUANTITY_PER_ITEM)
        : 0,
      issue: findIssue(product.isActive, stock, quantity),
    };
  });

  // Only lines that can be bought right now count towards the totals
  const buyable = items.filter((item) => item.issue === null);

  return {
    items,
    summary: {
      lineCount: items.length,
      itemCount: buyable.reduce((sum, item) => sum + item.quantity, 0),
      subtotalPaise: buyable.reduce(
        (sum, item) => sum + item.lineTotalPaise,
        0,
      ),
      hasIssues: buyable.length !== items.length,
    },
  };
}
