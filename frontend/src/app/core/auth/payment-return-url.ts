/** Only the internal PayHere result route may be resumed after sign-in. */
export function safePaymentReturnUrl(value: string | null): string | null {
  if (!value || value.length > 2048 || /[\\\u0000-\u001f\u007f#]/.test(value)) {
    return null;
  }
  return value === '/payments/result' || value.startsWith('/payments/result?')
    ? value
    : null;
}
