# SOLE//RAW Authentication Security

## JWT access token storage

The Angular client stores the JWT access token in `localStorage` under the `accessToken` key so the existing bearer-token interceptor and persistent login flow continue to work without changing the authentication UI.

**Security limitation:** `localStorage` is accessible to JavaScript running on the same origin. If the application has an XSS vulnerability, an attacker could read and exfiltrate the access token, or read cached profile data stored under `currentUser`. `localStorage` tokens are therefore less protected than `HttpOnly`, `Secure`, `SameSite` cookies.

Phase 2 mitigations:

- Access tokens are short-lived (60 minutes by default, configurable through `Jwt:AccessTokenMinutes`).
- The API validates signature, issuer, audience, expiry, account existence, account block status and the Identity security stamp on every authenticated request.
- Blocking an account or changing security-sensitive identity state invalidates existing tokens immediately.
- The bearer interceptor attaches the token only to requests whose origin matches the configured SOLE//RAW API URL. Tokens are never sent to third-party origins.
- Passwords and password hashes are never returned by the API or persisted by Angular. Legacy cached `password` fields are stripped during session restore.
- Logout and session invalidation remove both `accessToken` and `currentUser`.

Recommended future hardening:

- Migrate long-lived session refresh to `HttpOnly`, `Secure`, `SameSite` cookies with CSRF protection, keeping access tokens short-lived or memory-only.
- Add or maintain a strict Content Security Policy and avoid untrusted script injection.
- Add refresh-token rotation and server-side revocation when the session flow is expanded.
- Add email verification and password reset before production deployment.

## Shopping cart data

- The authenticated backend cart is the source of truth for cart contents, quantities and merchandise totals. Angular no longer reads or writes `sole-raw-cart:*` localStorage records.
- Cart APIs derive ownership exclusively from validated JWT claims and never accept a client-supplied customer ID or price.
- Backend cart mutations serialize per user with a SQL Server transaction-scoped application lock, update the parent `Cart` row (including its row-version token), and retry concurrency conflicts.
- Logout and account switching reset the local cart state immediately and ignore late responses from the previous session. Logging out does not delete the server-side cart, so the same customer can resume it after signing in again.

## Wishlist data

- The authenticated backend wishlist is the source of truth for saved products and the navbar count. Angular no longer reads or writes legacy `sole-raw-wishlist:*` localStorage records.
- Wishlist APIs derive ownership exclusively from validated JWT claims and never accept a client-supplied customer ID.
- The database enforces one wishlist per user and one row per wishlist/product through unique indexes.
- Wishlist mutations serialize per user with a SQL Server transaction-scoped application lock, touch the parent `Wishlist.UpdatedAt`, and retry concurrency conflicts.
- Logout and account switching reset the local wishlist state immediately and ignore late responses from the previous session. Logging out does not delete the server-side wishlist, so the same customer can resume it after signing in again.
- Move to Cart uses the existing cart service and removes the wishlist item only after the backend confirms the cart addition; if cart addition fails, the wishlist item remains.

## Customer profile data

- Profile APIs (`GET /api/profile`, `PUT /api/profile`, `POST /api/profile/change-password`) require a validated JWT and derive the customer identity exclusively from JWT claims; client-supplied user IDs are ignored.
- Profile responses are allow-listed DTOs containing only `id`, `name`, `email`, `phoneNumber` and `createdAt`. Password hashes, security stamps and other Identity internals are never returned.
- Profile updates accept only `name` and optional `phoneNumber`. Email remains read-only because there is no verified email-change workflow; unknown client fields such as `email`, `id` or `userId` are ignored.
- Phone numbers are validated syntactically and are not claimed to be verified.
- Password changes use ASP.NET Core Identity `ChangePasswordAsync`, preserving the existing password policy and security-stamp behavior. A successful change rotates the security stamp, invalidating existing JWTs and old passwords. Angular clears the local session and asks the customer to sign in again with the new password.
- Angular treats the profile API as the source of truth, shows no cached fallback when loading fails, clears profile state on logout, and ignores late responses from a previous session or account.

## Configuration secrets

- Local development secrets are stored with .NET User Secrets for `SoleRaw.Api`:
  - `Jwt:SigningKey`
  - `AdminSeed:Email`
  - `AdminSeed:Name`
  - `AdminSeed:Password`
- No JWT signing key or admin password is committed to `appsettings*.json`.
- Production deployments must supply these values through environment variables or a managed secret store.
- Retrieve local development values with:

```bash
dotnet user-secrets list --project store/server/SoleRaw.Api/SoleRaw.Api.csproj
```

## Persistent orders (Phase 7)

- `POST /api/orders`, `GET /api/orders` and `GET /api/orders/{id}` require a validated JWT. Customer identity and ownership come only from authenticated claims; client-supplied `userId`, prices, line totals, shipping and order totals are ignored or rejected.
- Checkout recalculates item prices, shipping and totals from the database inside a transaction. Cart mutations and checkout serialize per customer with a SQL Server transaction-scoped application lock; the order insert and cart clear commit atomically.
- The delivery address and each item's name, brand, SKU, image, unit price, quantity and line total are snapshotted on the order. Later address edits/deletions or product edits/deletions do not alter historical orders; deleting a product sets the order item's product reference to `NULL` while retaining the snapshot.
- Saved delivery addresses are verified against the authenticated customer. Manual addresses are validated without being added to the address book.
- Optional idempotency keys (header `Idempotency-Key` or body `idempotencyKey`) plus a filtered unique database index prevent duplicate orders from repeated submissions or retries. Concurrent replays return the same persisted order.
- Order history is customer-scoped and paginated on the server (newest first, default page size 20, maximum 50). Angular no longer caches orders in shared localStorage and clears order state on logout/session invalidation to prevent cross-account data exposure.
- Payment status starts as `pending`. The application records the selected payment method only; it does not process online payments or claim that a transaction was charged.
- Product create/update/delete endpoints require the `Admin` role; product and category reads remain public.
- Container deployment uses environment variables for database credentials, JWT signing key and CORS origins. `.env` is git-ignored; `.env.example` contains placeholders only. Deployment configuration is prepared but not publicly deployed.
