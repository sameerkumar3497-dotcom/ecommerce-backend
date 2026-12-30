// Business rules for the cart. Step 3 enforces them when items are added.
export const MAX_QUANTITY_PER_ITEM = 10;
export const MAX_CART_LINES = 50;

// Orders
export const ORDER_EXPIRY_MINUTES = 15; // how long an unpaid order holds its stock
export const SHIPPING_FEE_PAISE = 0; // free delivery for now
export const MAX_ORDER_TOTAL_PAISE = 100_000_000; // Rs 10,00,000

// Payments
export const MIN_ONLINE_PAYMENT_PAISE = 100; // Razorpay's minimum is Rs 1
export const MAX_PAYMENT_ATTEMPTS = 5; // per order
