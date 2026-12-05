package config

import "testing"

func TestValidatePaymentGateway(t *testing.T) {
	for _, tc := range []struct {
		name, mode, env string
		explicit        bool
		wantError       bool
	}{
		{"default payhere", "payhere", "production", false, false},
		{"empty defaults to payhere", "", "production", false, false},
		{"development mock", "mock", "development", true, false},
		{"test mock", "mock", "test", true, false},
		{"implicit development", "mock", "development", false, true},
		{"production mock", "mock", "production", true, true},
		{"staging mock", "mock", "staging", true, true},
		{"unknown mode", "other", "development", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := (&Config{PaymentGatewayMode: tc.mode, AppEnv: tc.env, AppEnvExplicit: tc.explicit}).ValidatePaymentGateway()
			if (err != nil) != tc.wantError {
				t.Fatalf("ValidatePaymentGateway() error = %v, wantError %t", err, tc.wantError)
			}
		})
	}
}
