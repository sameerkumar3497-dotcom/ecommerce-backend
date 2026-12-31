import { createHmac, timingSafeEqual } from 'node:crypto';

// HMAC-SHA256 as a hex string. Used for payments here and for webhooks in Step 4
export function hmacSha256Hex(
  secret: string,
  message: string | Buffer,
): string {
  return createHmac('sha256', secret).update(message).digest('hex');
}

// Compares two hex signatures in constant time, so timing reveals nothing
export function signaturesMatch(
  expectedHex: string,
  receivedHex: string,
): boolean {
  const expected = Buffer.from(expectedHex, 'utf8');
  const received = Buffer.from(receivedHex, 'utf8');
  if (expected.length !== received.length) {
    return false; // timingSafeEqual would throw on different lengths
  }
  return timingSafeEqual(expected, received);
}
