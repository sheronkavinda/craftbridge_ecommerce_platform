import { Pipe, PipeTransform } from '@angular/core';

/** Formats major-unit USD values returned by the admin dashboard and reports APIs. */
export function formatCurrencyUsd(value: number | null | undefined): string {
  const numeric = Number(value);
  const safeAmount = Number.isFinite(numeric) ? numeric : 0;
  const sign = safeAmount < 0 ? '\u2212' : '';
  return (
    sign +
    '$' +
    Math.abs(safeAmount).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) +
    ' USD'
  );
}

@Pipe({
  name: 'currencyUsd',
  standalone: true,
})
export class CurrencyUsdPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return formatCurrencyUsd(value);
  }
}
