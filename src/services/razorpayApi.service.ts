import { env } from '../config/env';
import { logger } from '../config/logger';
import { getRazorpayCredentials } from '../config/razorpay';
import { BadGatewayError } from '../utils/AppError';

const TIMEOUT_MS = 10_000;

type RazorpayErrorBody = {
  error?: { code?: string; description?: string; field?: string };
};

// One place that talks to Razorpay: Basic auth, a timeout, and clean errors.
// The secret is only used here and is never logged.
async function request(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<unknown> {
  const { keyId, keySecret } = getRazorpayCredentials();
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  let response: Response;
  try {
    response = await fetch(`${env.razorpay.apiUrl}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    logger.error({ err, path }, 'Could not reach Razorpay');
    throw new BadGatewayError(
      'The payment service is unreachable, please try again',
    );
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // The answer was not JSON: handled below
  }

  if (!response.ok) {
    const error = (data as RazorpayErrorBody | null)?.error;
    logger.error(
      {
        path,
        status: response.status,
        code: error?.code,
        description: error?.description,
        field: error?.field,
      },
      'Razorpay rejected the request',
    );
    throw new BadGatewayError(
      'The payment service could not process the request',
    );
  }

  return data;
}

export const razorpayApi = {
  // Creates a Razorpay order for exactly this amount (in paise)
  async createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<{ id: string }> {
    const data = (await request('POST', '/orders', {
      amount: input.amountPaise,
      currency: 'INR',
      receipt: input.receipt,
      notes: input.notes,
    })) as { id?: unknown; amount?: unknown; currency?: unknown } | null;

    if (
      !data ||
      typeof data.id !== 'string' ||
      data.amount !== input.amountPaise ||
      data.currency !== 'INR'
    ) {
      logger.error('Razorpay returned an unexpected order');
      throw new BadGatewayError(
        'The payment service returned an unexpected answer',
      );
    }

    return { id: data.id };
  },
};
