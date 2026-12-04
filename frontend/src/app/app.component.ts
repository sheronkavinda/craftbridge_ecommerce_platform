import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent {
  private readonly router = inject(Router);
  showFinalFooter(): boolean {
    const path = this.router.url.split(/[?#]/)[0];
    return /^(\/orders(?:\/|$)|\/account(?:\/|$)|\/seller(?:\/|$)|\/(?:login|register|forgot-password|reset-password)$|\/payments\/(?:history|receipt|refunds)(?:\/|$))/.test(path);
  }
}

