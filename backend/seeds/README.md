# CraftBridge demo catalog (local development only)

This snapshot includes 33 products (32 published, 1 archived), six categories,
three shops, 32 product-image references, two shop branding images, inventory
with 488 available units, and one US shipping rate. No orders, personal addresses,
sessions, payments or database connection credentials are exported.

## Prerequisites

- Latest `develop` branch after the seed PR is merged; existing local backend and database setup.
- A private, disposable local PostgreSQL database with the project migrations already applied
  (including identity, seller/catalog and seller shipping rates). The name must contain
  `test`, `dev`, `demo` or `local` as a separate underscore/hyphen-delimited component,
  e.g. `craftbridge_login_test`. This name check is not proof a database is private.
- For Docker media installation, a running local API container. The defaults are
  `craftbridge-login-api` and `/appdata/uploads/catalog`; check your own configured upload path.
- Do not run on production, staging, shared or remotely accessible databases. Do not expose the demo admin account publicly.

## Setup (pgAdmin, no psql needed)

From repository root:

```powershell
git switch develop
git pull --ff-only origin develop
powershell -NoProfile -ExecutionPolicy Bypass -File .\backend\seeds\setup_demo.ps1
```

The script copies missing catalog images into the local Docker container, preserving identical existing files and stopping on conflicts. For a different container/path, add `-Container YOUR_CONTAINER -UploadDir /your/catalog/path`. For a non-Docker backend, add `-LocalUploadDir 'C:\path\to\actual\catalog\upload\directory'` instead. Use the actual configured catalog directory, not the repository seed directory. No backend configuration is modified.

Then open pgAdmin, select **the same local database used by the backend**, and open Query Tool. Open `backend/seeds/demo_accounts.sql` and execute the entire file (F5). Open a fresh Query Tool tab and execute `backend/seeds/demo_catalog.sql` in full. If an error occurs, stop, run `ROLLBACK;` in that tab if necessary, and read the error. Do not change existing shop ownership or delete records to force import.

Optional one-command setup if `psql` is installed and on PATH (adjust database, user, port):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\backend\seeds\setup_demo.ps1 -Database craftbridge_login_test -DbUser postgres -DbPort 5432
```

The optional SQL execution connects only to 127.0.0.1 and prompts for your own local PostgreSQL password. The two SQL files commit separately. No password is passed in command arguments.

## Demo logins

Use the previously shared temporary demo password. These accounts are reserved for isolated local tests. The accounts script resets only the four named demo accounts' passwords/status and adds the required roles. Existing extra roles remain. The catalog additionally assigns seller to the buyer demo account because it owns one exported shop. Never use these accounts or the shared demo password in a deployed environment.

| Email | Required role(s) after catalog setup |
|---|---|
| seller-demo@example.test | seller |
| kanishka.buyer01@example.test | buyer, seller |
| kanishka.admin01@example.test | admin |
| kanishka.sellercheck02@example.test | buyer, seller |

Run your existing backend and `npm --prefix frontend start` if not already running. Open http://localhost:4200/shop and sign in again. The 32 published items should appear on a fresh compatible demo database; existing statuses and records are preserved, so the count may differ. Seller shop ownership, statuses, product prices, inventory and shipping fees already in the destination are not overwritten. Missing image references and inventory rows may be added. Conflicting shop slugs/ownership, non-approved existing seller applications and ambiguous duplicate product matches cause the catalog transaction to stop. Existing shop branding fields are not overwritten. Original numeric IDs are not reused. The source available inventory is copied only for missing inventory records; reserved stock is zero for newly created records, as source orders are not imported.

No real PayHere payments are enabled by this seed. Review the local image files before publishing them and ensure you have permission to distribute them. Do not commit `.env`, database dumps or user credentials other than the explicitly designated local demo fixtures. Prefer keeping demo admin setup outside production deployment procedures.
