import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Header } from '../../../../shared/components/header/header';

@Component({
  selector: 'app-payments-shell',
  standalone: true,
  imports: [Header],
  templateUrl: './payments-shell.component.html',
  styleUrl: './payments-shell.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaymentsShellComponent {}
