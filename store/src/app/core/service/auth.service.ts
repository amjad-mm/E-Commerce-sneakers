import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map, tap, throwError } from 'rxjs';
import { user } from '../models/user.models';
import { AuthResponse, CreateUserRequest, RegisterRequest } from '../models/auth.models';
import {
  ChangePasswordRequest,
  CustomerProfile,
  UpdateProfileRequest
} from '../models/profile.model';
import { environment } from '../../../environments/environment';

const ACCESS_TOKEN_KEY = 'accessToken';
const CURRENT_USER_KEY = 'currentUser';

@Injectable({
  providedIn: 'root'
})
export class AuthService {

  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = environment.apiUrl;
  private readonly authUrl = `${this.apiBaseUrl}/auth`;
  private readonly profileUrl = `${this.apiBaseUrl}/profile`;
  private readonly adminUsersUrl = `${this.apiBaseUrl}/admin/users`;

  register(userData: RegisterRequest): Observable<user> {
    return this.http.post<user>(`${this.authUrl}/register`, {
      name: userData.name.trim(),
      email: userData.email.trim(),
      password: userData.password
    }).pipe(
      map((createdUser) => this.sanitizeUser(createdUser))
    );
  }

  login(email: string, password: string): Observable<user[]> {
    return this.http.post<AuthResponse>(`${this.authUrl}/login`, {
      email: email.trim(),
      password
    }).pipe(
      tap((response) => {
        this.storeAccessToken(response.accessToken);
        this.persistUser(response.user);
      }),
      map((response) => [this.sanitizeUser(response.user)])
    );
  }

  getCurrentUser(): Observable<user> {
    if (!this.hasAccessToken()) {
      return throwError(() => ({ status: 401, error: { code: 'NO_SESSION' } }));
    }

    return this.http.get<user>(`${this.authUrl}/me`).pipe(
      map((currentUser) => this.sanitizeUser(currentUser)),
      tap((currentUser) => this.persistUser(currentUser))
    );
  }

  hasAccessToken(): boolean {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem(ACCESS_TOKEN_KEY));
  }

  getAccessToken(): string | null {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(ACCESS_TOKEN_KEY) : null;
  }

  persistUser(userData: user): void {
    if (typeof localStorage === 'undefined') {
      return;
    }

    localStorage.setItem(CURRENT_USER_KEY, JSON.stringify(this.sanitizeUser(userData)));
  }

  clearSession(): void {
    if (typeof localStorage === 'undefined') {
      return;
    }

    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(CURRENT_USER_KEY);
  }

  getProfile(): Observable<CustomerProfile> {
    return this.http.get<CustomerProfile>(this.profileUrl).pipe(
      map((profile) => this.sanitizeProfile(profile))
    );
  }

  updateProfile(update: UpdateProfileRequest): Observable<CustomerProfile> {
    return this.http.put<CustomerProfile>(this.profileUrl, {
      name: update.name.trim(),
      phoneNumber: update.phoneNumber?.trim() || null
    }).pipe(
      map((profile) => this.sanitizeProfile(profile))
    );
  }

  changePassword(request: ChangePasswordRequest): Observable<void> {
    return this.http.post<void>(`${this.profileUrl}/change-password`, {
      currentPassword: request.currentPassword,
      newPassword: request.newPassword
    }).pipe(
      map(() => undefined)
    );
  }

  getAllUsers(): Observable<user[]> {
    return this.http.get<user[]>(this.adminUsersUrl).pipe(
      map((users) => users.map((currentUser) => this.sanitizeUser(currentUser)))
    );
  }

  createUser(userData: CreateUserRequest): Observable<user> {
    return this.http.post<user>(this.adminUsersUrl, {
      name: userData.name.trim(),
      email: userData.email.trim().toLowerCase(),
      phone: userData.phone?.trim() || undefined,
      role: userData.role,
      password: userData.password
    }).pipe(
      map((createdUser) => this.sanitizeUser(createdUser))
    );
  }

  setUserBlocked(id: string | number, isBlocked: boolean): Observable<user> {
    return this.http.patch<user>(`${this.adminUsersUrl}/${id}/block`, { isBlocked }).pipe(
      map((updatedUser) => this.sanitizeUser(updatedUser))
    );
  }

  deleteUser(id: string | number): Observable<void> {
    return this.http.delete<void>(`${this.adminUsersUrl}/${id}`);
  }

  private storeAccessToken(accessToken: string): void {
    if (typeof localStorage === 'undefined') {
      return;
    }

    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
  }

  private sanitizeUser(value: user): user {
    const { password: _password, ...safeUser } = value as user & { password?: unknown };
    return safeUser;
  }

  private sanitizeProfile(value: CustomerProfile): CustomerProfile {
    return {
      id: value.id,
      name: value.name,
      email: value.email,
      phoneNumber: value.phoneNumber ?? null,
      createdAt: value.createdAt
    };
  }
}
