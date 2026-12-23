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

# Compares two values (used by the race test).
check_equals() {
  if [ "$2" = "$3" ]; then
    echo "PASS  $1"
    PASS=$((PASS + 1))
  else
    echo "FAIL  $1 (expected $2, got $3)"
    FAIL=$((FAIL + 1))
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

cart_item_json() {
  echo "{\"productId\":\"$1\",\"quantity\":$2}"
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

# --- Cart (needs the admin account to create test products) ---
if [ -n "$ADMIN_ACCESS" ]; then
  CSTAMP=$(date +%s)
  NO_SUCH_ID="00000000-0000-4000-8000-000000000000"

  # Test data: a category, four products, and a second customer
  request POST /admin/categories "{\"name\":\"Smoke Cart Cat $CSTAMP\"}" "$ADMIN_ACCESS"
  check "cart setup: category" 201
  CCAT_ID=$(echo "$RESPONSE" | get_field category.id)
  request POST /admin/products "$(product_json "Smoke Cart A $CSTAMP" 50000 "$CCAT_ID" 5)" "$ADMIN_ACCESS"
  check "cart setup: product A (stock 5)" 201
  PA=$(echo "$RESPONSE" | get_field product.id)
  request POST /admin/products "$(product_json "Smoke Cart B $CSTAMP" 30000 "$CCAT_ID" 20)" "$ADMIN_ACCESS"
  check "cart setup: product B (stock 20)" 201
  PB=$(echo "$RESPONSE" | get_field product.id)
  request POST /admin/products "$(product_json "Smoke Cart C $CSTAMP" 20000 "$CCAT_ID" 0)" "$ADMIN_ACCESS"
  check "cart setup: product C (no stock)" 201
  PC=$(echo "$RESPONSE" | get_field product.id)
  request POST /admin/products "$(product_json "Smoke Cart D $CSTAMP" 10000 "$CCAT_ID" 20)" "$ADMIN_ACCESS"
  check "cart setup: product D (stock 20)" 201
  PD=$(echo "$RESPONSE" | get_field product.id)
  request POST /auth/login "$(creds "$ROLE_EMAIL" "$PASSWORD")"
  check "cart setup: second customer logs in" 200
  ACCESS2=$(echo "$RESPONSE" | get_field accessToken)

  # Access rules
  request GET /cart
  check "cart: no token" 401
  request POST /cart/items "$(cart_item_json "$PA" 1)"
  check "cart: add without a token" 401
  request DELETE /cart
  check "cart: clear without a token" 401

  # A new user starts with an empty cart (and a GET creates nothing)
  request GET /cart "" "$ACCESS"
  check "cart: view a new user's cart" 200
  check_contains "cart: it starts empty" '"items":\[\]'

  # Adding
  request POST /cart/items "$(cart_item_json "$PA" 2)" "$ACCESS"
  check "cart: add a product" 200
  check_contains "cart: line total is price x quantity" '"lineTotalPaise":100000'
  request POST /cart/items "$(cart_item_json "$PA" 1)" "$ACCESS"
  check "cart: add the same product again" 200
  check_contains "cart: quantities add up" '"quantity":3'
  request POST /cart/items "$(cart_item_json "$PA" 3)" "$ACCESS"
  check "cart: adding past the stock is refused" 409
  request POST /cart/items "$(cart_item_json "$PA" 0)" "$ACCESS"
  check "cart: quantity 0 is rejected" 400
  request POST /cart/items "$(cart_item_json "$PA" 11)" "$ACCESS"
  check "cart: quantity 11 is rejected" 400
  request POST /cart/items "$(cart_item_json "$NO_SUCH_ID" 1)" "$ACCESS"
  check "cart: unknown product" 404
  request POST /cart/items "$(cart_item_json "$PC" 1)" "$ACCESS"
  check "cart: out-of-stock product is refused" 409
  request POST /cart/items "$(cart_item_json "$PB" 10)" "$ACCESS"
  check "cart: add a second product (10 units)" 200
  request POST /cart/items "$(cart_item_json "$PB" 1)" "$ACCESS"
  check "cart: the limit of 10 per product" 409

  # Totals (A: 3 x 50000, B: 10 x 30000)
  request GET /cart "" "$ACCESS"
  check_contains "cart: subtotal adds the lines" '"subtotalPaise":450000'
  check_contains "cart: counts the lines" '"lineCount":2'
  check_contains "cart: counts the units" '"itemCount":13'
  check_not_contains "cart: hides imagePublicId" '"imagePublicId"'

  # The cart always uses the current price
  request PATCH "/admin/products/$PA" '{"pricePaise":60000}' "$ADMIN_ACCESS"
  check "cart: admin changes a price" 200
  request GET /cart "" "$ACCESS"
  check_contains "cart: shows the new price" '"subtotalPaise":480000'

  # Changing quantities
  request PATCH "/cart/items/$PA" '{"quantity":4}' "$ACCESS"
  check "cart: set an exact quantity" 200
  check_contains "cart: new subtotal" '"subtotalPaise":540000'
  request PATCH "/cart/items/$PA" '{"quantity":6}' "$ACCESS"
  check "cart: quantity above the stock is refused" 409
  request PATCH "/cart/items/$PA" '{"quantity":0}' "$ACCESS"
  check "cart: quantity 0 is rejected (use DELETE)" 400
  request PATCH "/cart/items/$PC" '{"quantity":1}' "$ACCESS"
  check "cart: changing an item that is not in the cart" 404
  request PATCH "/cart/items/abc" '{"quantity":1}' "$ACCESS"
  check "cart: invalid product id" 400

  # Stock drops after the product was added
  request PATCH "/admin/products/$PA/stock" '{"quantity":2}' "$ADMIN_ACCESS"
  check "cart: admin lowers the stock" 200
  request GET /cart "" "$ACCESS"
  check_contains "cart: flags not enough stock" '"issue":"NOT_ENOUGH_STOCK"'
  check_contains "cart: reports the problem" '"hasIssues":true'
  check_contains "cart: subtotal skips the problem line" '"subtotalPaise":300000'
  request PATCH "/cart/items/$PA" '{"quantity":2}' "$ACCESS"
  check "cart: lowering a quantity fixes the warning" 200
  check_contains "cart: no problems left" '"hasIssues":false'

  # A product becomes unavailable
  request POST /cart/items "$(cart_item_json "$PD" 1)" "$ACCESS"
  check "cart: add product D" 200
  request DELETE "/admin/products/$PD" "" "$ADMIN_ACCESS"
  check "cart: admin deactivates D" 204
  request GET /cart "" "$ACCESS"
  check_contains "cart: flags the unavailable product" '"issue":"PRODUCT_UNAVAILABLE"'
  request PATCH "/cart/items/$PD" '{"quantity":2}' "$ACCESS"
  check "cart: an unavailable product cannot be changed" 409
  request DELETE "/cart/items/$PD" "" "$ACCESS"
  check "cart: remove the unavailable product" 200
  check_not_contains "cart: it is gone" 'PRODUCT_UNAVAILABLE'

  # Removing
  request DELETE "/cart/items/$PB" "" "$ACCESS"
  check "cart: remove an item" 200
  request DELETE "/cart/items/$PB" "" "$ACCESS"
  check "cart: removing it again is harmless" 200

  # Race test: 15 parallel adds of 1 unit. The limit is 10, so exactly 10 must succeed
  RACE_OK=$( ( for i in $(seq 1 15); do
      curl -s -o /dev/null -w "%{http_code}\n" -X POST "$BASE_URL/cart/items" \
        -H "Authorization: Bearer $ACCESS" -H "Content-Type: application/json" \
        -d "$(cart_item_json "$PB" 1)" &
    done; wait ) | grep -c '^200$' )
  check_equals "cart: 15 parallel adds fill exactly 10 units (race test)" 10 "$RACE_OK"
  request GET /cart "" "$ACCESS"
  check_contains "cart: quantity after the race is 10" '"quantity":10'

  # Private data must not be cached
  CACHE_HEADER=$(curl -s -D - -o /dev/null "$BASE_URL/cart" -H "Authorization: Bearer $ACCESS" | grep -ci "cache-control: private, no-store")
  check_equals "cart: response is private and not cacheable" 1 "$CACHE_HEADER"

  # Another user has a separate cart
  request GET /cart "" "$ACCESS2"
  check_contains "cart: another user's cart is empty" '"items":\[\]'

  # Guest cart merge (product A has stock 2, B has stock 20, C has none)
  request POST /cart/merge '{}' "$ACCESS2"
  check "merge: a missing list is rejected" 400
  MERGE_BODY="{\"items\":[$(cart_item_json "$PA" 2),$(cart_item_json "$PB" 50),$(cart_item_json "$PC" 1),$(cart_item_json "$NO_SUCH_ID" 1)]}"
  request POST /cart/merge "$MERGE_BODY" "$ACCESS2"
  check "merge: guest cart is merged" 200
  check_contains "merge: two items were merged" '"merged":2'
  check_contains "merge: quantity is capped at the limit" '"applied":10'
  check_contains "merge: out-of-stock item is skipped" 'OUT_OF_STOCK'
  check_contains "merge: unknown item is skipped" 'NOT_FOUND'
  request POST /cart/merge "$MERGE_BODY" "$ACCESS2"
  check "merge: repeating it is safe" 200
  check_contains "merge: repeating does not add up (12 units)" '"itemCount":12'
  request POST /cart/merge '{"items":[]}' "$ACCESS2"
  check "merge: an empty list is fine" 200

  # Clearing
  request DELETE /cart "" "$ACCESS2"
  check "cart: clear the cart" 200
  check_contains "cart: it is empty again" '"items":\[\]'

  # Hide the test products from the shop
  for TEST_PRODUCT in "$PA" "$PB" "$PC"; do
    request DELETE "/admin/products/$TEST_PRODUCT" "" "$ADMIN_ACCESS"
    check "cart cleanup: hide a test product" 204
  done
else
  echo "SKIP  cart tests (they need the admin account, run: npm run seed:admin)"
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