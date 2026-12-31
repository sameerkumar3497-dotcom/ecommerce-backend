import { z } from 'zod';

const razorpayId = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .regex(/^[A-Za-z0-9_]{5,64}$/, { error: `${label} is invalid` });

// The browser sends these names exactly as Razorpay's Checkout returns them.
// After validation we continue with camelCase names.
export const verifyPaymentSchema = z
  .object({
    razorpay_order_id: razorpayId('razorpay_order_id'),
    razorpay_payment_id: razorpayId('razorpay_payment_id'),
    razorpay_signature: z
      .string({ error: 'razorpay_signature is required' })
      .regex(/^[a-f0-9]{64}$/, { error: 'razorpay_signature is invalid' }),
  })
  .transform((value) => ({
    razorpayOrderId: value.razorpay_order_id,
    razorpayPaymentId: value.razorpay_payment_id,
    razorpaySignature: value.razorpay_signature,
  }));

export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
