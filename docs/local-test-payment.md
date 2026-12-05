# Local Test Payment checkout

Use an existing local PostgreSQL database with the repository migrations applied. Sign in as a buyer and create an order through the normal checkout flow. The Test Payment page is only available when the API starts with both settings below.

In PowerShell terminal 1, from the repository root:

```powershell
Set-Location .\backend
$env:APP_ENV = 'development'
$env:PAYMENT_GATEWAY_MODE = 'mock'
go run ./cmd/api
```

In PowerShell terminal 2, from the repository root:

```powershell
Set-Location .\frontend
npm start
```

Open `http://localhost:4200`, sign in as a buyer, and complete the normal checkout. The payment step opens `/payments/test/<attempt-id>`. Choose **Simulate success** or **Simulate failure**. The API uses the order's stored amount and currency. No PayHere checkout request is made in mock mode.

The API also accepts `APP_ENV=test`. It refuses to start with `PAYMENT_GATEWAY_MODE=mock` in other environments. With `PAYMENT_GATEWAY_MODE` unset, PayHere remains the default. `REFUND_GATEWAY_MODE` is independent.
