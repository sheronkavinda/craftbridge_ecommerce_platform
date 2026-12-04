# Member 06: administration, reporting, and integration

This handover describes the checked-in routes and schema. Register calls are in `backend/cmd/api/main.go`; module route and handler files are the API source of truth.

## Routes and authorization

All paths below start with `/api/v1`. `RequireAdminRole()` protects the admin, report, and audit groups and validates the caller's authenticated role. The Angular `/admin` route also uses `adminGuard`; backend RBAC remains authoritative. `/payments` uses `authGuard`, and its seller earnings child retains `roleGuard('seller')`.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/admin/dashboard` | Counts, revenue summary, recent audit activity |
| GET | `/admin/users` | List and filter users |
| PATCH, PUT | `/admin/users/:id/status`, `/admin/users/:id/roles` | Change user status or role |
| GET | `/admin/sellers`, `/admin/sellers/applications` | List seller applications |
| PATCH, PUT | `/admin/sellers/:id/status` | Legacy M06 seller status handler; schema alignment remains open |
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

M02 also exposes `POST /admin/seller-applications/:id/decision`. The Angular seller approval action uses that route for approve and reject. There are no M06 Admin Orders or product/review moderation routes yet.

## Report accounting

`payment_attempts` with `status = 'SUCCESS'` provide platform gross payments. Capture date is `completed_at`, then `updated_at`, then `created_at`. Only `refunds.status = 'COMPLETED'` reduces revenue; refund date is `completed_at`, then `updated_at`, then `created_at`. All sums use integer cents, with `refunds.amount` converted to cents only when a legacy row has zero `amount_cents`. Existing JSON money fields remain major currency units (USD in the current migrations). `start_date` and `end_date` are inclusive UTC calendar days.

Platform net revenue is gross successful payments minus completed refunds. The seller report counts each paid `seller_orders` row once, using its `subtotal_cents + shipping_cents` before commission. A seller is identified by `shops.owner_user_id`; completed refunds with that `seller_id` apply to that shop. A blank seller ID applies only when the order has exactly one seller order. The seller report uses the first successful capture date for each order so repeated payment attempts cannot multiply suborder sales. Seller totals can differ from platform gross if an order has multiple successful charges or a refund cannot be attributed to a shop.

## Audit and local checks

`database/migrations/050_admin_audit.up.sql` creates append-only `audit_logs`. M06 service actions are `USER_STATUS_UPDATE`, `USER_ROLE_UPDATE`, `SELLER_STATUS_UPDATE`, `REFUND_STATUS_UPDATE`, `CATEGORY_CREATE`, `CATEGORY_UPDATE`, and `CATEGORY_DELETE`, with success or failure outcomes where called. M05 records `REFUND_APPROVED` and payment reconciliation actions. The audit viewer reads these records. Audit persistence errors are currently ignored by M06 mutation methods.

From `backend`, run `go build ./...`, `go vet ./...`, and `go test ./...`. From `frontend`, run `npm run build` and `npm test -- --watch=false --browsers=ChromeHeadless` when Chrome is available. From the repository root, run `git diff --check`. SQL integration checks must use a disposable migrated database and never `craftbridge_int`.

## Remaining work

- Align M06 admin user, seller, category, and dashboard SQL with migrations `001` and `010` in a separate PR.
- Add Admin Orders and product/review moderation after their owning modules define the APIs.
- Make audit writes reliable and cover seller, catalog, and fulfilment mutations.
- Add admin E2E coverage, CI, Docker, a complete OpenAPI description, and an admin seed if the team requires one. The older `06_admin_reporting_audit.md` refers to a seed file that is not present.
