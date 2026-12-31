import { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '../../../environments/environment';

function isSoleRawApiRequest(requestUrl: string): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  try {
    const apiOrigin = new URL(environment.apiUrl, window.location.origin).origin;
    const requestOrigin = new URL(requestUrl, window.location.origin).origin;
    return requestOrigin === apiOrigin;
  } catch {
    return false;
  }
}

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (typeof localStorage === 'undefined' || !isSoleRawApiRequest(request.url)) {
    return next(request);
  }

  const accessToken = localStorage.getItem('accessToken');

  if (!accessToken) {
    return next(request);
  }

  const authenticatedRequest = request.clone({
    setHeaders: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  return next(authenticatedRequest);
};
