import { DOCUMENT } from '@angular/common';
import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { CartCountService } from '../cart/cart-count.service';

export const cartCountInterceptor: HttpInterceptorFn = (req, next) => {
  const document = inject(DOCUMENT);
  const base = new URL(environment.apiBaseUrl, document.baseURI);
  const url = new URL(req.url, document.baseURI);
  const root = base.pathname.replace(/\/+$/, '');
  if (url.origin !== base.origin || !url.pathname.startsWith(root + '/')) return next(req);
  const path = url.pathname.slice(root.length);
  const mutation = (req.method === 'POST' && (path === '/me/cart/items' || path === '/checkout')) ||
    ((req.method === 'PATCH' || req.method === 'DELETE') && /^\/me\/cart\/items\/[^/]+$/.test(path));
  const logout = req.method === 'POST' && path === '/auth/logout';
  if (!mutation && !logout) return next(req);
  const counter = inject(CartCountService);
  return next(req).pipe(tap({
    next: event => {
      if (!(event instanceof HttpResponse)) return;
      if (logout) counter.clear();
      else counter.refresh();
    },
    error: () => { if (logout) counter.clear(); },
  }));
};
