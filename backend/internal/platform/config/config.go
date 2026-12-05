package config

import (
	"bufio"
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Config holds the application configuration loaded from environment variables.
type Config struct {
	CatalogUploadDir                string
	Port                            string
	AppEnv                          string
	AppEnvExplicit                  bool
	PaymentGatewayMode              string
	DBURL                           string
	JWTSecret                       string
	JWTExpiryHours                  int
	CORSOrigins                     []string
	SMTPHost                        string
	SMTPPort                        int
	SMTPUsername                    string
	SMTPPassword                    string
	SMTPFrom                        string
	FrontendBaseURL                 string
	PayHereMerchantID               string
	PayHereMerchantSecret           string
	PayHereCheckoutURL              string
	PayHereAppID                    string
	PayHereAppSecret                string
	PayHereAPIBaseURL               string
	PaymentReturnURL                string
	PaymentCancelURL                string
	PaymentNotifyURL                string
	PaymentReconcileAfterMinutes    int
	PaymentAttemptTTLHours          int
	PaymentReconcileIntervalSeconds int
	RefundWindowDays                int
	RefundGatewayMode               string
	PlatformCommissionPercent       int
	PayoutHoldDays                  int
}

// Load reads configuration from .env files (if present) and environment variables.
func Load() *Config {
	loadDotEnv(".env", "backend/.env", "../.env")
	_, appEnvExplicit := os.LookupEnv("APP_ENV")

	expiryHours := getPositiveIntEnv("JWT_EXPIRY_HOURS", 24)
	smtpPort := getPositiveIntEnv("SMTP_PORT", 587)
	reconcileAfterMinutes := getPositiveIntEnv("PAYMENT_RECONCILE_AFTER_MINUTES", 30)
	attemptTTLHours := getPositiveIntEnv("PAYMENT_ATTEMPT_TTL_HOURS", 24)
	reconcileIntervalSeconds := getNonNegativeIntEnv("PAYMENT_RECONCILE_INTERVAL_SECONDS", 300)
	refundWindowDays := getPositiveIntEnv("REFUND_WINDOW_DAYS", 30)
	commissionPercent := getNonNegativeIntEnv("PLATFORM_COMMISSION_PERCENT", 10)
	payoutHoldDays := getNonNegativeIntEnv("PAYOUT_HOLD_DAYS", 7)

	rawOrigins := getEnv("CORS_ORIGINS", "http://localhost:4200")
	var origins []string
	for _, o := range strings.Split(rawOrigins, ",") {
		if trimmed := strings.TrimSpace(o); trimmed != "" {
			origins = append(origins, trimmed)
		}
	}

	return &Config{
		CatalogUploadDir:                getEnv("CATALOG_UPLOAD_DIR", "uploads/catalog"),
		Port:                            getEnv("PORT", "8080"),
		AppEnv:                          getEnv("APP_ENV", "development"),
		AppEnvExplicit:                  appEnvExplicit,
		PaymentGatewayMode:              getEnv("PAYMENT_GATEWAY_MODE", "payhere"),
		DBURL:                           getEnv("DB_URL", "postgres://postgres:postgres@localhost:5432/craftbridge?sslmode=disable"),
		JWTSecret:                       getEnv("JWT_SECRET", "your-super-secret-jwt-key-change-in-production"),
		JWTExpiryHours:                  expiryHours,
		CORSOrigins:                     origins,
		SMTPHost:                        getEnv("SMTP_HOST", ""),
		SMTPPort:                        smtpPort,
		SMTPUsername:                    getEnv("SMTP_USERNAME", ""),
		SMTPPassword:                    getEnv("SMTP_PASSWORD", ""),
		SMTPFrom:                        getEnv("SMTP_FROM", ""),
		FrontendBaseURL:                 getEnv("FRONTEND_BASE_URL", "http://localhost:4200"),
		PayHereMerchantID:               getEnv("PAYHERE_MERCHANT_ID", ""),
		PayHereMerchantSecret:           getEnv("PAYHERE_MERCHANT_SECRET", ""),
		PayHereCheckoutURL:              getEnv("PAYHERE_CHECKOUT_URL", "https://sandbox.payhere.lk/pay/checkout"),
		PayHereAppID:                    getEnv("PAYHERE_APP_ID", ""),
		PayHereAppSecret:                getEnv("PAYHERE_APP_SECRET", ""),
		PayHereAPIBaseURL:               getEnv("PAYHERE_API_BASE_URL", "https://sandbox.payhere.lk"),
		PaymentReturnURL:                getEnv("PAYMENT_RETURN_URL", ""),
		PaymentCancelURL:                getEnv("PAYMENT_CANCEL_URL", ""),
		PaymentNotifyURL:                getEnv("PAYMENT_NOTIFY_URL", ""),
		PaymentReconcileAfterMinutes:    reconcileAfterMinutes,
		PaymentAttemptTTLHours:          attemptTTLHours,
		PaymentReconcileIntervalSeconds: reconcileIntervalSeconds,
		RefundWindowDays:                refundWindowDays,
		RefundGatewayMode:               getEnv("REFUND_GATEWAY_MODE", ""),
		PlatformCommissionPercent:       commissionPercent,
		PayoutHoldDays:                  payoutHoldDays,
	}
}

func loadDotEnv(paths ...string) {
	for _, path := range paths {
		file, err := os.Open(path)
		if err != nil {
			continue
		}
		scanner := bufio.NewScanner(file)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			if key, val, ok := strings.Cut(line, "="); ok {
				k := strings.TrimSpace(key)
				v := strings.Trim(strings.TrimSpace(val), `"'`)
				if k != "" && os.Getenv(k) == "" {
					_ = os.Setenv(k, v)
				}
			}
		}
		_ = file.Close()
		break
	}
}

func getEnv(key, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(key)); value != "" {
		return value
	}
	return fallback
}

func getPositiveIntEnv(key string, fallback int) int {
	if raw := strings.TrimSpace(os.Getenv(key)); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			return parsed
		}
	}
	return fallback
}

func getNonNegativeIntEnv(key string, fallback int) int {
	if raw := strings.TrimSpace(os.Getenv(key)); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed >= 0 {
			return parsed
		}
	}
	return fallback
}

// ValidatePaymentGateway rejects unknown gateway modes and limits mock checkout to
// an explicitly configured development or test environment.
func (c *Config) ValidatePaymentGateway() error {
	if c == nil {
		return fmt.Errorf("payment gateway configuration is missing")
	}
	mode := strings.ToLower(strings.TrimSpace(c.PaymentGatewayMode))
	switch mode {
	case "", "payhere":
		return nil
	case "mock":
		env := strings.ToLower(strings.TrimSpace(c.AppEnv))
		if !c.AppEnvExplicit || (env != "development" && env != "test") {
			return fmt.Errorf("PAYMENT_GATEWAY_MODE=mock requires explicit APP_ENV=development or APP_ENV=test")
		}
		return nil
	default:
		return fmt.Errorf("unsupported PAYMENT_GATEWAY_MODE %q", c.PaymentGatewayMode)
	}
}
