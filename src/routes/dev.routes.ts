import path from 'node:path';
import { Router } from 'express';

const router = Router();

// Development tool: a page that opens Razorpay Checkout in test mode.
// It is only mounted outside production (see app.ts).
router.get('/checkout', (_req, res) => {
  res.sendFile(path.resolve(process.cwd(), 'public', 'dev-checkout.html'));
});

export default router;
