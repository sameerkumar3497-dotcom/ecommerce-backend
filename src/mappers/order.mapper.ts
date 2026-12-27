import type {
  AdminOrderListRow,
  AdminOrderWithItems,
  OrderListRow,
  OrderWithItems,
} from '../repositories/order.repository';

// The full order: used by checkout, "my order" and the admin detail
export function toOrderResponse(order: OrderWithItems) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    items: order.items.map((item) => ({
      productId: item.productId,
      name: item.productName,
      unitPricePaise: item.unitPricePaise,
      quantity: item.quantity,
      lineTotalPaise: item.lineTotalPaise,
    })),
    subtotalPaise: order.subtotalPaise,
    shippingFeePaise: order.shippingFeePaise,
    totalPaise: order.totalPaise,
    shipping: {
      name: order.shippingName,
      phone: order.shippingPhone,
      line1: order.shippingLine1,
      line2: order.shippingLine2,
      city: order.shippingCity,
      state: order.shippingState,
      postalCode: order.shippingPostalCode,
      country: order.shippingCountry,
    },
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
    paidAt: order.paidAt,
    shippedAt: order.shippedAt,
    deliveredAt: order.deliveredAt,
    cancelledAt: order.cancelledAt,
  };
}

// One row of an order list: no address, no item details
export function toOrderListItem(order: OrderListRow) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    totalPaise: order.totalPaise,
    lineCount: order.items.length,
    itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    createdAt: order.createdAt,
    expiresAt: order.expiresAt,
  };
}

export function toAdminOrderListItem(order: AdminOrderListRow) {
  return { ...toOrderListItem(order), customer: order.user };
}

export function toAdminOrderDetail(order: AdminOrderWithItems) {
  return { ...toOrderResponse(order), customer: order.user };
}
