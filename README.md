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

## Roadmap

- [x] Week 1: project setup, Docker, PostgreSQL, Redis
- [x] Week 2: database schema, authentication
- [x] Week 3: roles, validation, error handling, logging
- [x] Week 4: products, categories, browsing, images
- [ ] Week 5: cart
- [ ] Week 6: orders and concurrency
- [ ] Week 7: payments
- [ ] Week 8: Redis caching and rate limiting
- [ ] Week 9: background jobs