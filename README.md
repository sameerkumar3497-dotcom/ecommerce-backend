# E-commerce Backend

A backend API for an e-commerce application, built step by step as a 14-week project.
Built with Node.js, Express, TypeScript, PostgreSQL, Prisma and Redis.

## Features so far

- User registration and login with bcrypt password hashing
- JWT access tokens (15 minutes) and refresh tokens (7 days), with rotation and reuse detection
- Logout from one device or from all devices
- Role-based access control (`CUSTOMER`, `ADMIN`)
- Categories and products with admin management
- Public product browsing with pagination, filters, sorting and search
- Product images stored on Cloudinary (type, size and content checks)
- Shopping cart per user, with stock and quantity limits checked on every change
- The cart always shows current prices and flags items that are no longer available
- Guest cart merge after login (idempotent, quantities capped, unavailable items skipped)
- Stock tracked in a separate inventory table
- Request validation with Zod
- Centralized error handling with custom error classes
- Structured JSON logging with Pino and request IDs

## Tech stack

Node.js, Express, TypeScript, PostgreSQL, Prisma 6, Redis, Zod, Pino, Multer, Cloudinary, Docker

## Getting started

1. Clone the repo and install packages:

   ```bash
   git clone https://github.com/YOUR-USERNAME/ecommerce-backend.git
   cd ecommerce-backend
   npm install
   ```

2. Create your environment file and fill in the values:

   ```bash
   cp .env.example .env
   ```

   Generate a secret for `JWT_ACCESS_SECRET` with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
   ```

   Image uploads need a free [Cloudinary](https://cloudinary.com) account. Without the
   `CLOUDINARY_*` values everything else still works, and the upload endpoint answers `503`.

3. Start PostgreSQL and Redis:

   ```bash
   docker compose up -d
   ```

4. Create the tables, an admin user, and sample products:

   ```bash
   npx prisma migrate dev
   npm run seed:admin
   npm run seed:sample
   ```

5. Start the server:

   ```bash
   npm run dev
   ```

The API runs at `http://localhost:3000`. Check `http://localhost:3000/health`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the server with auto-reload |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled build |
| `npm run lint` | Check code with ESLint |
| `npm run format` | Format code with Prettier |
| `npm run seed:admin` | Create (or promote) the admin from `.env` |
| `npm run seed:sample` | Create 3 categories and 24 sample products (safe to repeat) |
| `npm run smoke` | Run the end-to-end smoke test (server must be running) |
| `npm run smoke:clean` | Delete the data created by the smoke test |

## Environment variables

| Variable | Description |
|---|---|
| `PORT` | Server port (default 3000) |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `JWT_ACCESS_SECRET` | Long random secret used to sign access tokens |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Credentials used by `npm run seed:admin` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Image hosting (optional) |
| `NODE_ENV` | `development` or `production` |
| `LOG_LEVEL` | `debug`, `info`, `warn` or `error` |

## API

### Public

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Checks the API, PostgreSQL and Redis |
| POST | `/auth/register` | Create an account |
| POST | `/auth/login` | Get an access token and a refresh token |
| POST | `/auth/refresh` | Exchange a refresh token for a new pair |
| POST | `/auth/logout` | Revoke one refresh token |
| GET | `/categories` | List categories |
| GET | `/products` | List active products (pagination, filters, sorting, search) |
| GET | `/products/:slug` | Product details |

### Logged in

| Method | Endpoint | Description |
|---|---|---|
| GET | `/auth/me` | Current user |
| POST | `/auth/logout-all` | Revoke all refresh tokens of the user |
| GET | `/cart` | Your cart with current prices, line totals and availability flags |
| POST | `/cart/items` | Add a product (`productId`, `quantity`). Adds to an existing line |
| PATCH | `/cart/items/:productId` | Set an exact quantity |
| DELETE | `/cart/items/:productId` | Remove a product from the cart |
| DELETE | `/cart` | Empty the cart |
| POST | `/cart/merge` | Merge a guest cart after login |

### Admin only

| Method | Endpoint | Description |
|---|---|---|
| GET | `/admin/ping` | Test route for role-based access |
| POST | `/admin/categories` | Create a category |
| PATCH | `/admin/categories/:id` | Rename or describe a category |
| DELETE | `/admin/categories/:id` | Delete a category (only if it has no products) |
| POST | `/admin/products` | Create a product with its starting stock |
| GET | `/admin/products/:id` | Get a product, including inactive ones and exact stock |
| PATCH | `/admin/products/:id` | Edit a product (or set `isActive`) |
| PATCH | `/admin/products/:id/stock` | Set the exact stock |
| DELETE | `/admin/products/:id` | Deactivate a product (soft delete) |
| PUT | `/admin/products/:id/image` | Upload or replace the image (form field `image`) |
| DELETE | `/admin/products/:id/image` | Remove the image |

Protected routes need this header:

```
Authorization: Bearer <access token>
```

### Browsing products

`GET /products` accepts these query parameters:

| Parameter | Example | Meaning | Default |
|---|---|---|---|
| `page` | `page=2` | Page number | `1` |
| `limit` | `limit=10` | Items per page (1 to 50) | `20` |
| `sort` | `sort=price_asc` | `newest`, `price_asc`, `price_desc`, `name_asc` | `newest` |
| `category` | `category=shoes` | Category slug | all |
| `minPrice`, `maxPrice` | `maxPrice=300000` | Price range **in paise** | none |
| `inStock` | `inStock=true` | Only products with stock | all |
| `search` | `search=running` | Text in the name or description | none |

```bash
curl "http://localhost:3000/products?category=shoes&maxPrice=300000&sort=price_asc&limit=2"
```

```json
{
  "products": [
    {
      "id": "...",
      "name": "Sports Sandals",
      "slug": "sports-sandals",
      "pricePaise": 79900,
      "imageUrl": null,
      "category": { "id": "...", "name": "Shoes", "slug": "shoes" },
      "inStock": true
    }
  ],
  "pagination": { "page": 1, "limit": 2, "total": 6, "totalPages": 3, "hasNext": true, "hasPrev": false }
}
```

**Prices are whole paise:** `79900` means Rs 799.00.

### Uploading an image

```bash
curl -X PUT http://localhost:3000/admin/products/<id>/image \
  -H "Authorization: Bearer <admin token>" \
  -F "image=@photo.jpg"
```

Only JPEG, PNG and WebP up to 5 MB are accepted. The file type is checked from the file's
content, not its name.

### Using the cart

All cart routes need a logged-in user, and the cart is chosen from the access token (there is
no user id in any URL).

```bash
curl -X POST http://localhost:3000/cart/items \
  -H "Authorization: Bearer <access token>" \
  -H "Content-Type: application/json" \
  -d '{"productId":"<product id>","quantity":2}'
```

Every cart route returns the whole updated cart:

```json
{
  "cart": {
    "items": [
      {
        "productId": "...",
        "name": "Running Shoe X",
        "slug": "running-shoe-x",
        "imageUrl": null,
        "unitPricePaise": 249900,
        "quantity": 2,
        "lineTotalPaise": 499800,
        "maxQuantity": 10,
        "issue": null
      }
    ],
    "summary": { "lineCount": 1, "itemCount": 2, "subtotalPaise": 499800, "hasIssues": false }
  }
}
```

`issue` is `null`, `PRODUCT_UNAVAILABLE`, `OUT_OF_STOCK` or `NOT_ENOUGH_STOCK`. The summary only
counts lines with no issue. At most 10 units of one product and 50 different products fit in a cart.

### Merging a guest cart

A visitor's cart lives in the browser. After login, send it once:

```bash
curl -X POST http://localhost:3000/cart/merge \
  -H "Authorization: Bearer <access token>" \
  -H "Content-Type: application/json" \
  -d '{"items":[{"productId":"<product id>","quantity":2}]}'
```

The response has the updated `cart` and a `merge` report with `merged`, `adjusted` (quantities that
were capped) and `skipped` (products that are unknown, out of stock, or did not fit). Merging
keeps the **larger** quantity, so repeating the request is safe.

### Errors

Every error has the same shape:

```json
{ "error": "Validation failed", "details": [{ "field": "email", "message": "A valid email is required" }] }
```

`details` appears only for validation errors.

| Status | Meaning |
|---|---|
| 400 | Invalid input |
| 401 | Not logged in, bad credentials or expired token |
| 403 | Logged in but not allowed |
| 404 | Route or record not found |
| 409 | Already exists, or still in use (for example a category with products) |
| 413 | Uploaded file too large |
| 415 | Unsupported file type |
| 500 | Unexpected server error (details are only in the server logs) |
| 502, 503 | Image storage failed, or is not configured |

## Project structure

```
src/
  config/        environment, database, Redis, Cloudinary, logger
  controllers/   read the request, call a service, send the response
  mappers/       turn database rows into API responses
  middlewares/   authenticate, authorize, validate, upload, error handling
  repositories/  database queries only
  routes/        URL definitions
  schemas/       Zod validation schemas
  scripts/       command-line scripts (admin, sample data)
  services/      business logic
  utils/         helpers: passwords, tokens, slugs, image checks, error classes
prisma/          schema and migrations
scripts/         smoke test
```

## Design decisions

- **Layered architecture:** controllers handle HTTP, services hold business logic, repositories talk to the database.
- **Refresh tokens are stored as SHA-256 hashes**, with rotation and reuse detection.
- **Validation at the edge:** Zod schemas clean and check input before it reaches the logic.
- **Prices are integers in paise**, which avoids floating point errors and matches payment gateways.
- **Stock lives in its own `inventory` table**, so busy product reads never compete with stock updates.
- **Soft delete for products:** deactivating keeps order history safe in later weeks.
- **Database safety nets:** `CHECK` constraints stop negative prices and negative stock, and `Restrict` stops deleting categories that still have products.
- **Race-safe uniqueness:** slugs and emails are guarded by unique constraints, not by check-then-insert.
- **Stable pagination:** every sort ends with a tie-breaker on `id`, and sort values are whitelisted.
- **Safe uploads:** file content is checked (not the name), only admins can upload, and files are stored outside the server.
- **Safe errors and logs:** unexpected errors return a generic message and are logged with a request ID. Logs never contain bodies or tokens.
- **The cart stores no prices:** it shows current prices, and the price is only frozen when an order is placed.
- **A cart does not reserve stock:** it warns about problems, and checkout is the place that enforces availability.
- **Race-safe limits:** the per-product limit is part of a single atomic `UPDATE`, so parallel requests cannot exceed it.
- **Idempotent operations:** removing, setting a quantity and merging can be repeated safely, which makes retries harmless.
- **No IDs for other users:** the cart is found from the access token, so there is nothing to tamper with in the URL.
- **Private responses:** cart responses are sent with `Cache-Control: private, no-store`.

## Roadmap

- [x] Week 1: project setup, Docker, PostgreSQL, Redis
- [x] Week 2: database schema, authentication
- [x] Week 3: roles, validation, error handling, logging
- [x] Week 4: products, categories, browsing, images
- [x] Week 5: shopping cart
- [ ] Week 6: orders and concurrency
- [ ] Week 7: payments
- [ ] Week 8: Redis caching and rate limiting
- [ ] Week 9: background jobs