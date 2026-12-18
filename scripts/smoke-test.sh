#!/usr/bin/env bash
# End-to-end smoke test for the API.
# 1. Start the server:               npm run dev
# 2. In another terminal, run:       npm run smoke

BASE_URL="${BASE_URL:-http://localhost:3000}"
EMAIL="smoke$(date +%s)@example.com"
ROLE_EMAIL="smokerole$(date +%s)@example.com"
PASSWORD="SmokeTest123"
ADMIN_EMAIL="${SMOKE_ADMIN_EMAIL:-admin@example.com}"
ADMIN_PASSWORD="${SMOKE_ADMIN_PASSWORD:-AdminPass123}"

PASS=0
FAIL=0
STATUS=""
RESPONSE=""

# Sends a request and sets STATUS and RESPONSE.
# Usage: request METHOD PATH [JSON_BODY] [ACCESS_TOKEN]
request() {
  local method="$1" path="$2" body="${3:-}" token="${4:-}"
  local args=(-s -X "$method" "$BASE_URL$path" -H "Content-Type: application/json" -w $'\n%{http_code}')
  if [ -n "$token" ]; then args+=(-H "Authorization: Bearer $token"); fi
  if [ -n "$body" ]; then args+=(-d "$body"); fi
  local out
  out=$(curl "${args[@]}")
  STATUS="${out##*$'\n'}"
  RESPONSE="${out%$'\n'*}"
}

# Compares the last STATUS with what we expect.
check() {
  if [ "$STATUS" = "$2" ]; then
    echo "PASS  $1 ($STATUS)"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $1 (expected $2, got $STATUS)"
    echo "      $RESPONSE"
    FAIL=$((FAIL + 1))
  fi
}

# Checks that the last RESPONSE contains some text.
check_contains() {
  if echo "$RESPONSE" | grep -q "$2"; then
    echo "PASS  $1"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $1"
    echo "      $RESPONSE"
    FAIL=$((FAIL + 1))
  fi
}

# Checks that the last RESPONSE does NOT contain some text.
check_not_contains() {
  if echo "$RESPONSE" | grep -q "$2"; then
    echo "FAIL  $1"
    echo "      $RESPONSE"
    FAIL=$((FAIL + 1))
  else
    echo "PASS  $1"
    PASS=$((PASS + 1))
  fi
}

# Reads one field from JSON piped into it. Nested fields work: category.id
get_field() {
  node -e "
    let s = '';
    process.stdin.on('data', c => s += c).on('end', () => {
      try {
        let v = JSON.parse(s);
        for (const k of '$1'.split('.')) v = v?.[k];
        console.log(v === undefined || v === null ? '' : v);
      } catch (e) {
        console.log('');
      }
    });
  "
}

creds() { echo "{\"email\":\"$1\",\"password\":\"$2\"}"; }
token_body() { echo "{\"refreshToken\":\"$1\"}"; }
product_json() {
  echo "{\"name\":\"$1\",\"description\":\"Smoke test product\",\"pricePaise\":$2,\"categoryId\":\"$3\",\"stock\":$4}"
}

# Make sure the server is up before testing
if ! curl -s -o /dev/null "$BASE_URL/health"; then
  echo "Server is not running at $BASE_URL. Start it with: npm run dev"
  exit 1
fi

echo "Smoke test against $BASE_URL"
echo

# --- Basics ---
request GET /health;  check "health check" 200
request GET /nope;    check "unknown route returns JSON 404" 404

# --- Register ---
request POST /auth/register '{}'
check "register: empty body is rejected" 400
request POST /auth/register "{\"name\":\"Smoke Test\",\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}"
check "register: valid user" 201
request POST /auth/register "{\"name\":\"Smoke Test\",\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}"
check "register: duplicate email" 409
request POST /auth/register "{\"name\":\"Role Test\",\"email\":\"$ROLE_EMAIL\",\"password\":\"$PASSWORD\",\"role\":\"ADMIN\"}"
check "register: extra role field is ignored" 201
check_contains "register: new user is a CUSTOMER" '"role":"CUSTOMER"'

# --- Login ---
request POST /auth/login '{}'
check "login: empty body is rejected" 400
request POST /auth/login "$(creds "$EMAIL" "WrongPass123")"
check "login: wrong password" 401
request POST /auth/login "$(creds "nobody$EMAIL" "$PASSWORD")"
check "login: unknown email" 401
request POST /auth/login "$(creds "$EMAIL" "$PASSWORD")"
check "login: valid credentials" 200
ACCESS=$(echo "$RESPONSE" | get_field accessToken)
REFRESH=$(echo "$RESPONSE" | get_field refreshToken)

# --- Protected routes ---
request GET /auth/me;                         check "me: no token" 401
request GET /auth/me "" "not-a-real-token";   check "me: invalid token" 401
request GET /auth/me "" "$ACCESS";            check "me: valid token" 200
request GET /admin/ping;                      check "admin route: no token" 401
request GET /admin/ping "" "$ACCESS";         check "admin route: customer is forbidden" 403

# --- Admin (needs: npm run seed:admin) ---
request POST /auth/login "$(creds "$ADMIN_EMAIL" "$ADMIN_PASSWORD")"
if [ "$STATUS" = "200" ]; then
  check "admin: login" 200
  ADMIN_ACCESS=$(echo "$RESPONSE" | get_field accessToken)
  request GET /admin/ping "" "$ADMIN_ACCESS"
  check "admin route: admin is allowed" 200
else
  echo "SKIP  admin tests (could not log in as $ADMIN_EMAIL, run: npm run seed:admin)"
fi

# --- Catalog (needs the admin account) ---
if [ -n "$ADMIN_ACCESS" ]; then
  STAMP=$(date +%s)
  NO_SUCH_ID="00000000-0000-4000-8000-000000000000"

  # Categories
  request POST /admin/categories "{\"name\":\"Smoke Cat $STAMP\"}" "$ADMIN_ACCESS"
  check "category: create" 201
  CAT_ID=$(echo "$RESPONSE" | get_field category.id)
  CAT_SLUG=$(echo "$RESPONSE" | get_field category.slug)
  request POST /admin/categories "{\"name\":\"Smoke Cat $STAMP\"}" "$ADMIN_ACCESS"
  check "category: duplicate name" 409
  request POST /admin/categories "{\"name\":\"Smoke Blocked $STAMP\"}" "$ACCESS"
  check "category: customer is forbidden" 403
  request PATCH "/admin/categories/$CAT_ID" '{"description":"Created by the smoke test"}' "$ADMIN_ACCESS"
  check "category: update" 200
  request GET /categories
  check_contains "category: appears in the public list" "$CAT_SLUG"

  # Products (admin)
  request POST /admin/products "$(product_json "Smoke Item $STAMP" 50000 "$CAT_ID" 5)" "$ADMIN_ACCESS"
  check "product: create" 201
  check_contains "product: starting stock is saved" '"stock":5'
  P1_ID=$(echo "$RESPONSE" | get_field product.id)
  P1_SLUG=$(echo "$RESPONSE" | get_field product.slug)
  request POST /admin/products "$(product_json "Smoke Item B $STAMP" 30000 "$CAT_ID" 0)" "$ADMIN_ACCESS"
  check "product: create a second one (no stock)" 201
  P2_ID=$(echo "$RESPONSE" | get_field product.id)

  request POST /admin/products '{}' "$ADMIN_ACCESS"
  check "product: empty body is rejected" 400
  request POST /admin/products "$(product_json "Smoke Bad $STAMP" 499.5 "$CAT_ID" 1)" "$ADMIN_ACCESS"
  check "product: decimal price is rejected" 400
  request POST /admin/products "$(product_json "Smoke Bad $STAMP" 50000 "$NO_SUCH_ID" 1)" "$ADMIN_ACCESS"
  check "product: unknown category is rejected" 400
  request POST /admin/products "$(product_json "Smoke Blocked $STAMP" 50000 "$CAT_ID" 1)" "$ACCESS"
  check "product: customer is forbidden" 403

  request GET "/admin/products/$P1_ID" "" "$ADMIN_ACCESS"
  check "product: admin can read it" 200
  request GET "/admin/products/$NO_SUCH_ID" "" "$ADMIN_ACCESS"
  check "product: unknown id" 404
  request PATCH "/admin/products/$P1_ID" '{"pricePaise":45000}' "$ADMIN_ACCESS"
  check "product: update price" 200
  check_contains "product: new price is saved" '"pricePaise":45000'
  request PATCH "/admin/products/$P1_ID/stock" '{"quantity":-1}' "$ADMIN_ACCESS"
  check "product: negative stock is rejected" 400
  request PATCH "/admin/products/$P1_ID/stock" '{"quantity":7}' "$ADMIN_ACCESS"
  check "product: set stock" 200
  check_contains "product: new stock is saved" '"stock":7'

  # Public browsing
  request GET "/products?category=$CAT_SLUG"
  check "public list: filter by category" 200
  check_contains "public list: 2 active products" '"total":2'
  check_not_contains "public list: hides isActive" '"isActive"'
  check_not_contains "public list: hides the exact stock" '"stock"'
  check_not_contains "public list: hides imagePublicId" '"imagePublicId"'
  request GET "/products?category=$CAT_SLUG&inStock=true"
  check_contains "public list: inStock filter" '"total":1'
  request GET "/products?category=$CAT_SLUG&maxPrice=40000"
  check_contains "public list: maxPrice filter" '"total":1'
  request GET "/products?category=$CAT_SLUG&sort=price_asc&limit=1"
  check_contains "public list: cheapest first" "Smoke Item B"
  check_contains "public list: says there is a next page" '"hasNext":true'
  request GET "/products?page=0"
  check "public list: page=0 is rejected" 400
  request GET "/products?limit=1000"
  check "public list: limit=1000 is rejected" 400
  request GET "/products?sort=hack"
  check "public list: unknown sort is rejected" 400

  request GET "/products/$P1_SLUG"
  check "public detail: by slug" 200
  check_contains "public detail: includes the description" '"description"'
  request GET "/products/no-such-product-$STAMP"
  check "public detail: unknown slug" 404
  request GET "/products/BAD_SLUG"
  check "public detail: invalid slug" 400

  # Image endpoint (these checks need no Cloudinary account)
  request PUT "/admin/products/$P2_ID/image"
  check "image: no token" 401
  request PUT "/admin/products/$P2_ID/image" "" "$ACCESS"
  check "image: customer is forbidden" 403
  request PUT "/admin/products/$P2_ID/image" "" "$ADMIN_ACCESS"
  check "image: missing file is rejected" 400

  # Soft delete
  request DELETE "/admin/products/$P1_ID" "" "$ADMIN_ACCESS"
  check "product: deactivate" 204
  request GET "/products/$P1_SLUG"
  check "product: inactive product is hidden from customers" 404
  request GET "/admin/products/$P1_ID" "" "$ADMIN_ACCESS"
  check_contains "product: admin still sees it as inactive" '"isActive":false'
  request GET "/products?category=$CAT_SLUG"
  check_contains "product: public list no longer shows it" '"total":1'
  request DELETE "/admin/products/$P2_ID" "" "$ADMIN_ACCESS"
  check "product: deactivate the second one" 204
  request DELETE "/admin/categories/$CAT_ID" "" "$ADMIN_ACCESS"
  check "category: cannot be deleted while it has products" 409
else
  echo "SKIP  catalog tests (they need the admin account, run: npm run seed:admin)"
fi

# --- Refresh token rotation ---
request POST /auth/refresh '{}'
check "refresh: empty body is rejected" 400
request POST /auth/refresh "$(token_body "$REFRESH")"
check "refresh: valid token rotates" 200
NEW_REFRESH=$(echo "$RESPONSE" | get_field refreshToken)
request POST /auth/refresh "$(token_body "$REFRESH")"
check "refresh: reusing the old token is rejected" 401
request POST /auth/refresh "$(token_body "$NEW_REFRESH")"
check "refresh: reuse revoked the whole session family" 401

# --- Logout ---
request POST /auth/login "$(creds "$EMAIL" "$PASSWORD")"
check "login again" 200
REFRESH=$(echo "$RESPONSE" | get_field refreshToken)
request POST /auth/logout "$(token_body "$REFRESH")"
check "logout" 200
request POST /auth/refresh "$(token_body "$REFRESH")"
check "refresh after logout is rejected" 401

# --- Logout from all devices ---
request POST /auth/login "$(creds "$EMAIL" "$PASSWORD")"
check "login again (second time)" 200
ACCESS=$(echo "$RESPONSE" | get_field accessToken)
REFRESH=$(echo "$RESPONSE" | get_field refreshToken)
request POST /auth/logout-all "" "$ACCESS"
check "logout-all" 200
request POST /auth/refresh "$(token_body "$REFRESH")"
check "refresh after logout-all is rejected" 401

echo
echo "Passed: $PASS   Failed: $FAIL"
[ "$FAIL" -eq 0 ]
echo "Tip: remove the test data with: npm run smoke:clean"