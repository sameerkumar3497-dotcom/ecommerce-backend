-- Development helper: removes the data created by the smoke test and the concurrency test.
-- Orders go first: users and products that have orders cannot be deleted.
DELETE FROM orders WHERE user_id IN (
  SELECT id FROM users WHERE email LIKE 'smoke%@example.com' OR email LIKE '%@concurrency.test'
);
DELETE FROM products WHERE slug LIKE 'smoke-%' OR slug LIKE 'concurrency-test-%';
DELETE FROM categories WHERE slug LIKE 'smoke-%' OR slug LIKE 'concurrency-test-%';
DELETE FROM users WHERE email LIKE 'smoke%@example.com' OR email LIKE '%@concurrency.test';