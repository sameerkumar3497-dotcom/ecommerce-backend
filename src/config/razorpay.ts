import { env } from './env';
import { ServiceUnavailableError } from '../utils/AppError';

const { keyId, keySecret } = env.razorpay;

export const isRazorpayConfigured = Boolean(keyId && keySecret);

// Safety guard: a development machine must never take real money
if (keyId?.startsWith('rzp_live_') && !env.isProduction) {
  throw new Error(
    'Refusing to start: live Razorpay keys (rzp_live_...) are not allowed outside production. Use test keys (rzp_test_...)',
  );
}

export function getRazorpayCredentials() {
  if (!keyId || !keySecret) {
    throw new ServiceUnavailableError('Payments are not configured');
  }
  return { keyId, keySecret };
}
