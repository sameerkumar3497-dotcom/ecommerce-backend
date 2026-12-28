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

# Like request, but also sends an Idempotency-Key header.
# Usage: request_key METHOD PATH BODY ACCESS_TOKEN KEY
request_key() {
  local method="$1" path="$2" body="$3" token="$4" key="$5"
  local out
  out=$(curl -s -X "$method" "$BASE_URL$path" -H "Content-Type: application/json" \
    -H "Authorization: Bearer $token" -H "Idempotency-Key: $key" -d "$body" -w $'\n%{http_code}')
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

# --- Orders (needs the admin account to create test products) ---
if [ -n "$ADMIN_ACCESS" ]; then
  OSTAMP=$(date +%s)
  NO_SUCH_ID="00000000-0000-4000-8000-000000000000"
  SHIPPING='{"name":"Smoke Buyer","phone":"9876543210","line1":"12 Test Street","city":"Test City","state":"Test State","postalCode":"110001"}'
  ORDER_BODY="{\"shipping\":$SHIPPING}"
  ORDER_BODY2='{"shipping":{"name":"Smoke Buyer","phone":"9876543210","line1":"99 Other Road","city":"Test City","state":"Test State","postalCode":"110001"}}'

  # Test data: a category and four products (A: 5 in stock, B: 3, C: 1, D: 50)
  request POST /admin/categories "{\"name\":\"Smoke Order Cat $OSTAMP\"}" "$ADMIN_ACCESS"
  check "orders setup: category" 201
  OCAT_ID=$(echo "$RESPONSE" | get_field category.id)
  request POST /admin/products "$(product_json "Smoke Order A $OSTAMP" 50000 "$OCAT_ID" 5)" "$ADMIN_ACCESS"
  check "orders setup: product A" 201
  OA=$(echo "$RESPONSE" | get_field product.id)
  request POST /admin/products "$(product_json "Smoke Order B $OSTAMP" 30000 "$OCAT_ID" 3)" "$ADMIN_ACCESS"
  check "orders setup: product B" 201
  OB=$(echo "$RESPONSE" | get_field product.id)
  request POST /admin/products "$(product_json "Smoke Order C $OSTAMP" 10000 "$OCAT_ID" 1)" "$ADMIN_ACCESS"
  check "orders setup: product C (the last item)" 201
  OC=$(echo "$RESPONSE" | get_field product.id)
  request POST /admin/products "$(product_json "Smoke Order D $OSTAMP" 20000 "$OCAT_ID" 50)" "$ADMIN_ACCESS"
  check "orders setup: product D (plenty of stock)" 201
  OD=$(echo "$RESPONSE" | get_field product.id)
  request DELETE /cart "" "$ACCESS"
  check "orders setup: empty customer 1's cart" 200
  request DELETE /cart "" "$ACCESS2"
  check "orders setup: empty customer 2's cart" 200

  # Access rules
  request POST /orders "$ORDER_BODY"
  check "orders: checkout without a token" 401
  request GET /orders
  check "orders: list without a token" 401
  request POST "/orders/$NO_SUCH_ID/cancel"
  check "orders: cancel without a token" 401
  request GET /admin/orders "" "$ACCESS"
  check "orders: a customer cannot list all orders" 403
  request PATCH "/admin/orders/$NO_SUCH_ID/status" '{"status":"SHIPPED"}' "$ACCESS"
  check "orders: a customer cannot change a status" 403

  # Validation
  request POST /orders "$ORDER_BODY" "$ACCESS"
  check "checkout: an empty cart is refused" 409
  request POST /orders '{}' "$ACCESS"
  check "checkout: a missing address is rejected" 400
  request POST /orders '{"shipping":{"name":"X","phone":"12345","line1":"A","city":"B","state":"C","postalCode":"110001"}}' "$ACCESS"
  check "checkout: a bad phone number is rejected" 400
  request_key POST /orders "$ORDER_BODY" "$ACCESS" "short"
  check "checkout: a too-short Idempotency-Key is rejected" 400

  # The happy path: A x2 and B x1 = 2 x 50000 + 30000
  request POST /cart/items "$(cart_item_json "$OA" 2)" "$ACCESS"
  check "checkout setup: add product A x2" 200
  request POST /cart/items "$(cart_item_json "$OB" 1)" "$ACCESS"
  check "checkout setup: add product B x1" 200
  KEY1="smoke-key-$OSTAMP-one"
  request_key POST /orders "$ORDER_BODY" "$ACCESS" "$KEY1"
  check "checkout: place an order" 201
  check_contains "checkout: the order starts as PENDING" '"status":"PENDING"'
  check_contains "checkout: the subtotal is the sum of the lines" '"subtotalPaise":130000'
  check_contains "checkout: the total includes shipping" '"totalPaise":130000'
  check_not_contains "checkout: hides the idempotency key" 'idempotencyKey'
  check_not_contains "checkout: hides the user id" '"userId"'
  ORDER1=$(echo "$RESPONSE" | get_field order.id)
  request GET "/admin/products/$OA" "" "$ADMIN_ACCESS"
  check_contains "checkout: the stock of A went down (5 - 2)" '"stock":3'
  request GET "/admin/products/$OB" "" "$ADMIN_ACCESS"
  check_contains "checkout: the stock of B went down (3 - 1)" '"stock":2'
  request GET /cart "" "$ACCESS"
  check_contains "checkout: the cart is empty afterwards" '"items":\[\]'

  # Idempotency: a retry returns the original order
  request_key POST /orders "$ORDER_BODY" "$ACCESS" "$KEY1"
  check "idempotency: repeating the request returns the original order" 200
  REPLAY_ID=$(echo "$RESPONSE" | get_field order.id)
  check_equals "idempotency: it is the same order" "$ORDER1" "$REPLAY_ID"
  request GET "/admin/products/$OA" "" "$ADMIN_ACCESS"
  check_contains "idempotency: the stock was not taken twice" '"stock":3'
  request_key POST /orders "$ORDER_BODY2" "$ACCESS" "$KEY1"
  check "idempotency: the same key with another address is refused" 409

  # The price snapshot
  request PATCH "/admin/products/$OA" '{"pricePaise":99900}' "$ADMIN_ACCESS"
  check "snapshot: the admin changes a price afterwards" 200
  request GET "/orders/$ORDER1" "" "$ACCESS"
  check "orders: the owner can read the order" 200
  check_contains "snapshot: the order keeps the price from checkout" '"unitPricePaise":50000'
  check_contains "orders: the detail includes the address" '"line1":"12 Test Street"'

  # Ownership: someone else's order looks like it does not exist
  request GET "/orders/$ORDER1" "" "$ACCESS2"
  check "ownership: another customer cannot read the order" 404
  request GET "/orders/$NO_SUCH_ID" "" "$ACCESS2"
  check "ownership: an unknown order gives the same answer" 404
  request POST "/orders/$ORDER1/cancel" "" "$ACCESS2"
  check "ownership: another customer cannot cancel it" 404
  request GET /orders "" "$ACCESS2"
  check_contains "ownership: the other customer's list is empty" '"orders":\[\]'
  request GET "/orders/abc" "" "$ACCESS"
  check "orders: an invalid id is rejected" 400

  # Listing and filters
  request GET /orders "" "$ACCESS"
  check "orders: list my orders" 200
  check_contains "orders: there is one order so far" '"total":1'
  check_contains "orders: a list item counts the lines" '"lineCount":2'
  check_contains "orders: a list item counts the units" '"itemCount":3'
  check_not_contains "orders: lists do not carry the address" '"line1"'
  request GET "/orders?status=PENDING" "" "$ACCESS"
  check_contains "orders: filter by status" '"total":1'
  request GET "/orders?status=SHIPPED" "" "$ACCESS"
  check_contains "orders: a filter can find nothing" '"orders":\[\]'
  request GET "/orders?status=BOGUS" "" "$ACCESS"
  check "orders: an unknown status is rejected" 400
  request GET "/orders?page=0" "" "$ACCESS"
  check "orders: page=0 is rejected" 400

  # Problems at checkout are reported, and nothing changes
  request POST /cart/items "$(cart_item_json "$OB" 2)" "$ACCESS2"
  check "problems setup: customer 2 adds B x2 (2 in stock)" 200
  request PATCH "/admin/products/$OB/stock" '{"quantity":1}' "$ADMIN_ACCESS"
  check "problems setup: the stock drops to 1" 200
  request POST /orders "$ORDER_BODY" "$ACCESS2"
  check "problems: checkout is refused when the stock is short" 409
  check_contains "problems: the problem is reported" 'NOT_ENOUGH_STOCK'
  request GET "/admin/products/$OB" "" "$ADMIN_ACCESS"
  check_contains "problems: a refused checkout takes no stock" '"stock":1'
  request GET /cart "" "$ACCESS2"
  check_contains "problems: a refused checkout keeps the cart" '"quantity":2'
  request PATCH "/cart/items/$OB" '{"quantity":1}' "$ACCESS2"
  check "problems: lowering the quantity fixes it" 200
  request POST /orders "$ORDER_BODY" "$ACCESS2"
  check "problems: checkout now works" 201
  request GET "/admin/products/$OB" "" "$ADMIN_ACCESS"
  check_contains "problems: the last unit of B is gone" '"stock":0'

  # The last item, two buyers at the same moment: exactly one may win
  request POST /cart/items "$(cart_item_json "$OC" 1)" "$ACCESS"
  check "last item: customer 1 adds the only unit" 200
  request POST /cart/items "$(cart_item_json "$OC" 1)" "$ACCESS2"
  check "last item: customer 2 adds the same unit" 200
  LAST=$( ( for TOKEN_UNDER_TEST in "$ACCESS" "$ACCESS2"; do
      curl -s -o /dev/null -w "%{http_code}\n" -X POST "$BASE_URL/orders" \
        -H "Authorization: Bearer $TOKEN_UNDER_TEST" -H "Content-Type: application/json" \
        -d "$ORDER_BODY" &
    done; wait ) | sort | tr '\n' ' ' | sed 's/ $//' )
  check_equals "last item: exactly one of two simultaneous buyers wins" "201 409" "$LAST"
  request GET "/admin/products/$OC" "" "$ADMIN_ACCESS"
  check_contains "last item: the stock is 0 (never negative)" '"stock":0'
  request DELETE /cart "" "$ACCESS"
  check "last item: empty customer 1's cart" 200
  request DELETE /cart "" "$ACCESS2"
  check "last item: empty customer 2's cart" 200

  # A double click: ten simultaneous checkouts of ONE cart create ONE order
  request POST /cart/items "$(cart_item_json "$OD" 2)" "$ACCESS"
  check "double click setup: add product D x2" 200
  DBL=$( for i in $(seq 1 10); do
      curl -s -o /dev/null -w "%{http_code}\n" -X POST "$BASE_URL/orders" \
        -H "Authorization: Bearer $ACCESS" -H "Content-Type: application/json" -d "$ORDER_BODY" &
    done; wait )
  check_equals "double click: one order is created" 1 "$(echo "$DBL" | grep -c '^201$')"
  check_equals "double click: the other nine are refused" 9 "$(echo "$DBL" | grep -c '^409$')"
  request GET "/admin/products/$OD" "" "$ADMIN_ACCESS"
  check_contains "double click: the stock was taken once (50 - 2)" '"stock":48'
  request GET "/orders?limit=1" "" "$ACCESS"
  DBL_ORDER=$(echo "$RESPONSE" | get_field orders.0.id)

  # Same Idempotency-Key, ten parallel requests: one order, nine replays
  request POST /cart/items "$(cart_item_json "$OD" 1)" "$ACCESS"
  check "same-key setup: add product D x1" 200
  PKEY="smoke-parallel-$OSTAMP"
  PAR=$( for i in $(seq 1 10); do
      curl -s -o /dev/null -w "%{http_code}\n" -X POST "$BASE_URL/orders" \
        -H "Authorization: Bearer $ACCESS" -H "Content-Type: application/json" \
        -H "Idempotency-Key: $PKEY" -d "$ORDER_BODY" &
    done; wait )
  check_equals "same key: one order is created" 1 "$(echo "$PAR" | grep -c '^201$')"
  check_equals "same key: the other nine get the original order" 9 "$(echo "$PAR" | grep -c '^200$')"
  request GET "/admin/products/$OD" "" "$ADMIN_ACCESS"
  check_contains "same key: the stock was taken once (48 - 1)" '"stock":47'

  # Cancelling: ten simultaneous cancels give the stock back exactly once
  CAN=$( for i in $(seq 1 10); do
      curl -s -o /dev/null -w "%{http_code}\n" -X POST "$BASE_URL/orders/$DBL_ORDER/cancel" \
        -H "Authorization: Bearer $ACCESS" &
    done; wait )
  check_equals "cancel: ten simultaneous cancels all succeed" 10 "$(echo "$CAN" | grep -c '^200$')"
  request GET "/admin/products/$OD" "" "$ADMIN_ACCESS"
  check_contains "cancel: the stock came back exactly once (47 + 2)" '"stock":49'
  request POST "/orders/$DBL_ORDER/cancel" "" "$ACCESS"
  check "cancel: cancelling again is harmless" 200
  check_contains "cancel: the order is CANCELLED" '"status":"CANCELLED"'
  request GET "/admin/products/$OD" "" "$ADMIN_ACCESS"
  check_contains "cancel: the repeat did not change the stock" '"stock":49'
  request PATCH "/admin/orders/$DBL_ORDER/status" '{"status":"SHIPPED"}' "$ADMIN_ACCESS"
  check "cancel: a cancelled order cannot be shipped" 409

  # The status flow: PENDING -> PAID (dev script) -> SHIPPED -> DELIVERED
  request POST /cart/items "$(cart_item_json "$OD" 1)" "$ACCESS"
  check "status flow setup: add product D x1" 200
  request POST /orders "$ORDER_BODY" "$ACCESS"
  check "status flow setup: place an order" 201
  FLOW=$(echo "$RESPONSE" | get_field order.id)
  FLOW_NO=$(echo "$RESPONSE" | get_field order.orderNumber)
  request PATCH "/admin/orders/$FLOW/status" '{"status":"SHIPPED"}' "$ADMIN_ACCESS"
  check "status flow: an unpaid order cannot be shipped" 409
  npm run --silent dev:mark-paid -- "$FLOW" > /dev/null 2>&1
  request GET "/orders/$FLOW" "" "$ACCESS"
  check_contains "status flow: the order is now PAID (dev script)" '"status":"PAID"'
  request POST "/orders/$FLOW/cancel" "" "$ACCESS"
  check "status flow: a paid order cannot be cancelled by the customer" 409
  request PATCH "/admin/orders/$FLOW/status" '{"status":"DELIVERED"}' "$ADMIN_ACCESS"
  check "status flow: an order cannot skip shipping" 409
  request PATCH "/admin/orders/$FLOW/status" '{"status":"PAID"}' "$ADMIN_ACCESS"
  check "status flow: an admin cannot set PAID" 400
  request PATCH "/admin/orders/$FLOW/status" '{"status":"CANCELLED"}' "$ADMIN_ACCESS"
  check "status flow: an admin cannot cancel through this endpoint" 400
  request PATCH "/admin/orders/$FLOW/status" '{"status":"SHIPPED"}' "$ADMIN_ACCESS"
  check "status flow: ship the order" 200
  check_contains "status flow: it is SHIPPED" '"status":"SHIPPED"'
  request PATCH "/admin/orders/$FLOW/status" '{"status":"SHIPPED"}' "$ADMIN_ACCESS"
  check "status flow: shipping again is harmless" 200
  request PATCH "/admin/orders/$FLOW/status" '{"status":"DELIVERED"}' "$ADMIN_ACCESS"
  check "status flow: deliver the order" 200
  check_contains "status flow: it is DELIVERED" '"status":"DELIVERED"'
  request PATCH "/admin/orders/$FLOW/status" '{"status":"DELIVERED"}' "$ADMIN_ACCESS"
  check "status flow: delivering again is harmless" 200
  request PATCH "/admin/orders/$FLOW/status" '{"status":"SHIPPED"}' "$ADMIN_ACCESS"
  check "status flow: a delivered order cannot go back" 409
  request POST "/orders/$FLOW/cancel" "" "$ACCESS"
  check "status flow: a delivered order cannot be cancelled" 409
  request PATCH "/admin/orders/$NO_SUCH_ID/status" '{"status":"SHIPPED"}' "$ADMIN_ACCESS"
  check "status flow: an unknown order" 404
  request PATCH "/admin/orders/abc/status" '{"status":"SHIPPED"}' "$ADMIN_ACCESS"
  check "status flow: an invalid id" 400

  # The admin's view
  request GET "/admin/orders?orderNumber=$FLOW_NO" "" "$ADMIN_ACCESS"
  check "admin: find an order by its number" 200
  check_contains "admin: exactly one match" '"total":1'
  check_contains "admin: the list shows the customer" '"customer"'
  request GET "/admin/orders?status=DELIVERED" "" "$ADMIN_ACCESS"
  check "admin: filter by status" 200
  request GET "/admin/orders/$FLOW" "" "$ADMIN_ACCESS"
  check "admin: open any order" 200
  check_contains "admin: the detail shows who placed it" '"email":"smoke'
  request GET "/admin/orders/$NO_SUCH_ID" "" "$ADMIN_ACCESS"
  check "admin: an unknown order" 404
  request GET "/admin/orders?status=BOGUS" "" "$ADMIN_ACCESS"
  check "admin: an unknown status is rejected" 400

  # Private data must not be cached
  CACHE_ORDERS=$(curl -s -D - -o /dev/null "$BASE_URL/orders" -H "Authorization: Bearer $ACCESS" | grep -ci "cache-control: private, no-store")
  check_equals "orders: responses are private and not cacheable" 1 "$CACHE_ORDERS"
  CACHE_ADMIN=$(curl -s -D - -o /dev/null "$BASE_URL/admin/orders" -H "Authorization: Bearer $ADMIN_ACCESS" | grep -ci "cache-control: private, no-store")
  check_equals "admin: responses are private and not cacheable" 1 "$CACHE_ADMIN"

  # Hide the test products from the shop
  for TEST_PRODUCT in "$OA" "$OB" "$OC" "$OD"; do
    request DELETE "/admin/products/$TEST_PRODUCT" "" "$ADMIN_ACCESS"
    check "orders cleanup: hide a test product" 204
  done
else
  echo "SKIP  order tests (they need the admin account, run: npm run seed:admin)"
fi

# --- The 50-buyer race: the same test as `npm run test:concurrency` ---
if [ "${SKIP_CONCURRENCY:-0}" = "1" ]; then
  echo "SKIP  50-buyer race test (SKIP_CONCURRENCY=1)"
elif BASE_URL="$BASE_URL" npm run --silent test:concurrency > /tmp/smoke-concurrency.log 2>&1; then
  echo "PASS  50 buyers, one last item: exactly one wins and the books balance"
  PASS=$((PASS + 1))
else
  echo "FAIL  50-buyer race test (last lines of its log:)"
  tail -n 15 /tmp/smoke-concurrency.log | sed 's/^/      /'
  FAIL=$((FAIL + 1))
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