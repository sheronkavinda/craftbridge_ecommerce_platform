# Member 06: administration, reporting, and integration

This handover describes the checked-in routes and schema. Register calls are in `backend/cmd/api/main.go`; module route and handler files are the API source of truth.

## Routes and authorization

All paths below start with `/api/v1`. `RequireAdminRole()` protects the admin, report, and audit groups and validates the caller's authenticated role. The Angular `/admin` route also uses `adminGuard`; backend RBAC remains authoritative. `/payments` uses `authGuard`, and its seller earnings child retains `roleGuard('seller')`.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/admin/dashboard` | Counts, revenue summary, recent audit activity |
| GET | `/admin/orders` | Read-only parent order list with filtered pagination |
| GET | `/admin/orders/:id` | Read-only order, seller items, shipments, payment, and refund history |
| GET | `/admin/products/pending` | Pending product moderation queue, `limit` 1–100 (default 20), `offset` non-negative |
| POST | `/admin/products/:id/decision` | Approve, reject with reason, or archive an eligible listing |
| GET | `/admin/users` | List and filter users |
| PATCH, PUT | `/admin/users/:id/status`, `/admin/users/:id/roles` | Change user status or role |
| GET | `/admin/sellers`, `/admin/sellers/applications` | List seller applications |
| PATCH, PUT | `/admin/sellers/:id/status` | Legacy M06 handler delegates approve/reject to M02; shop suspension returns 400 |
| GET | `/admin/refunds` | List refund requests |
| PATCH, PUT | `/admin/refunds/:id/status` | Reject a pending refund only; approval or processing here returns 400 |
| POST | `/admin/refunds/:id/approve` | M05 provider-backed approval, including retry of an approved request |
| GET | `/admin/categories` | List categories |
| POST | `/admin/categories` | Create category |
| PUT | `/admin/categories/:id` | Update category |
| DELETE | `/admin/categories/:id` | Delete category |
| GET | `/reports/revenue` | Platform revenue summary |
| GET | `/reports/revenue/daily` | Daily revenue, default limit 30, maximum 365 |
| GET | `/reports/sellers`, `/reports/seller-revenue` | Seller revenue, default limit 50, maximum 200 |
| GET | `/audit/logs`, `/admin/audit-logs` | List audit entries |
| POST | `/audit/logs` | Create an entry with actor and request ID bound to the verified admin context |
| POST | `/admin/payments/reconcile` | M05 payment reconciliation, admin only |

M02 also exposes `POST /admin/seller-applications/:id/decision`. The Angular seller approval action uses that route for approve and reject. Review moderation and Reported Products remain out of scope.

### Product submission and moderation

Migration `052_product_moderation.up.sql` adds `pending_review` and `rejected`, submission and review timestamps, and a rejection reason. Existing `published` rows remain published and visible. Sellers create drafts, edit drafts or rejected listings, and submit through `POST /seller/products/:id/submit`. A rejected listing must have an actual detail revision before resubmission. Seller PATCH cannot change status or edit pending and published content. Images can be changed only while draft or rejected. The seller detail view shows review status and rejection reason.

The admin page `/admin/product-moderation` lists pending products with shop, category, submission time, and preview. The queue returns `{data:{items,total,limit,offset}}` in stable `submitted_at DESC, id DESC` order. `POST /admin/products/:id/decision` accepts `{decision:"approve"|"reject"|"archive",reason?:string}`. Reject requires a 3–1000 character reason. Approve and reject require `pending_review`; archive accepts `pending_review` or `published`. Repeated or stale decisions return 409. The M02 catalog service and repository own these transitions. Each successful submission or admin decision writes `PRODUCT_SUBMITTED`, `PRODUCT_APPROVED`, `PRODUCT_REJECTED`, or `PRODUCT_ARCHIVED` in the existing `audit_logs` table in the same transaction as the status change. Rejected retries write no second success record. Public browse, search, detail, and images continue to require `published`.

### Admin Orders list

`GET /admin/orders` is admin-only and delegates to the order module's read-only service and repository. Optional query parameters are `status` (`pending_payment`, `processing`, `completed`, `cancelled`, `expired`), `payment_status` (`pending`, `paid`, `failed`), `limit` (1–200, default 50), and `offset` (non-negative, default 0). Status filters are case-insensitive. Invalid values return HTTP 400. Results sort by `created_at DESC, id DESC`. The response is `{ "data": { "items": [...], "total": 0, "limit": 50, "offset": 0 } }`; each item has `id`, `status`, `payment_status`, `grand_total_cents`, `currency`, `created_at`, and `seller_order_count`. `total` uses the same filters as `items`. The list omits addresses and contact details. Each row represents one parent order, regardless of how many seller suborders it contains. The Angular page is `/admin/orders` under `adminGuard`.

## Report accounting

### Admin Order Details

`GET /admin/orders/:id` returns HTTP 400 for a non-positive or non-numeric ID and 404 for a missing order. It is protected by the existing admin role middleware. The response is `{data:{id,status,payment_status,subtotal_cents,shipping_total_cents,grand_total_cents,currency,created_at,seller_orders,payment}}`. Each seller order includes shop name, fulfilment status, merchandise and shipping cents, optional shipment status, carrier and tracking reference, and items with stored title and price snapshots. `payment` includes provider reference when present, captured amount, completed refund total, net captured amount, remaining refundable amount, and refund history (`id`, amount cents, status, reason, date). Addresses, contacts, and gateway payloads are excluded. The Angular page is `/admin/orders/:id`; the list carries status, payment status, and offset query parameters through the details link and Back to Orders link.

The latest successful payment attempt supplies captured cents and reference. Only `COMPLETED` refunds reduce net captured cents. Remaining refundable cents reserve every non-`REJECTED` request, matching M05 eligibility, and become zero outside the configured refund window or for `local_mock` payments. Amounts use integer cents and support legacy decimal refund rows.

`payment_attempts` with `status = 'SUCCESS'` provide platform gross payments. Capture date is `completed_at`, then `updated_at`, then `created_at`. Only `refunds.status = 'COMPLETED'` reduces revenue; refund date is `completed_at`, then `updated_at`, then `created_at`. All sums use integer cents, with `refunds.amount` converted to cents only when a legacy row has zero `amount_cents`. Existing JSON money fields remain major currency units (USD in the current migrations). `start_date` and `end_date` are inclusive UTC calendar days.

Platform net revenue is gross successful payments minus completed refunds. The seller report counts each paid `seller_orders` row once, using its `subtotal_cents + shipping_cents` before commission. A seller is identified by `shops.owner_user_id`; completed refunds with that `seller_id` apply to that shop. A blank seller ID applies only when the order has exactly one seller order. The seller report uses the first successful capture date for each order so repeated payment attempts cannot multiply suborder sales. Seller totals can differ from platform gross if an order has multiple successful charges or a refund cannot be attributed to a shop.

## Audit and local checks

`database/migrations/050_admin_audit.up.sql` creates append-only `audit_logs`. M06 service actions are `USER_STATUS_UPDATE`, `USER_ROLE_UPDATE`, `SELLER_STATUS_UPDATE`, `REFUND_STATUS_UPDATE`, `CATEGORY_CREATE`, `CATEGORY_UPDATE`, and `CATEGORY_DELETE`, with success or failure outcomes where called. M05 records `REFUND_APPROVED` and payment reconciliation actions. The audit viewer reads these records. Audit persistence errors are currently ignored by M06 mutation methods.

From `backend`, run `go build ./...`, `go vet ./...`, and `go test ./...`. From `frontend`, run `npm run build` and `npm test -- --watch=false --browsers=ChromeHeadless` when Chrome is available. From the repository root, run `git diff --check`. SQL integration checks must use a disposable migrated database and never `craftbridge_int`.

From the repository root, run the Admin browser journeys with `npx playwright test tests/e2e/admin.spec.ts`. These tests use deterministic Playwright route responses for the admin and session APIs; they exercise the Angular navigation, filters, rendered amounts, CSV export actions, and buyer guard without a database.

## Remaining work

- Add Admin Order detail, Reported Products, and review moderation in later PRs.
- Make audit writes reliable and cover seller, catalog, and fulfilment mutations.
- Add CI, Docker, a complete OpenAPI description, and an admin seed if the team requires one. The older `06_admin_reporting_audit.md` refers to a seed file that is not present.
