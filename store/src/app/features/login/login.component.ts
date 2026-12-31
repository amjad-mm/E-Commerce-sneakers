import { Component, OnInit } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { NgIf } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Store } from '@ngrx/store';
import { AuthService } from '../../core/service/auth.service';
import { loginSuccess } from '../../core/store/auth.actions';
import { CartService } from '../../core/service/cart.service';
import { WishlistService } from '../../core/service/wishlist.service';
import { NotificationService } from '../../core/service/notification.service';
import { user } from '../../core/models/user.models';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [NgIf, ReactiveFormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css'
})
export class LoginComponent implements OnInit {
  readonly loginForm: FormGroup;

  submitted = false;
  isLoading = false;
  serverError = '';
  successMessage = '';
  showPassword = false;

  // Banned / Blocked Account State
  isAccountBanned = false;
  bannedAccountEmail = '';

  constructor(
    private readonly formBuilder: FormBuilder,
    private readonly authService: AuthService,
    private readonly router: Router,
    private readonly store: Store,
    private readonly route: ActivatedRoute,
    private readonly cartService: CartService,
    private readonly wishlistService: WishlistService,
    private readonly notificationService: NotificationService
  ) {
    this.loginForm = this.formBuilder.nonNullable.group({
      email: ['', [Validators.required, Validators.email]],
      password: ['', [Validators.required, Validators.minLength(8)]]
    });
  }

  ngOnInit(): void {
    const isBannedQuery =
      this.route.snapshot.queryParamMap.get('banned') === 'true' ||
      this.route.snapshot.queryParamMap.get('blocked') === 'true';

    if (isBannedQuery) {
      this.isAccountBanned = true;
      this.bannedAccountEmail = this.route.snapshot.queryParamMap.get('email') || '';
      this.serverError = 'THIS ACCOUNT / ID HAS BEEN BANNED OR BLOCKED BY ADMINISTRATION. ACCESS TERMINATED.';
      this.notificationService.show(
        'Your account has been banned or blocked by administration. Access denied.',
        'error'
      );
    }
  }

  resetBannedState(): void {
    this.isAccountBanned = false;
    this.serverError = '';
  }

  isInvalid(controlName: 'email' | 'password'): boolean {
    const control = this.loginForm.controls[controlName];
    return control.invalid && (control.touched || this.submitted);
  }

  submit(): void {
    this.submitted = true;
    this.serverError = '';
    this.successMessage = '';
    this.loginForm.markAllAsTouched();

    if (this.loginForm.invalid) {
      return;
    }

    this.isLoading = true;
    const { email, password } = this.loginForm.getRawValue();

    this.authService.login(email.trim(), password).subscribe({
      next: (users) => {
        if (users.length === 0) {
          this.isLoading = false;
          this.isAccountBanned = false;
          this.serverError = 'Invalid email or password.';
          return;
        }

        const foundUser = users[0];
        if (foundUser.isBlocked) {
          this.isLoading = false;
          this.isAccountBanned = true;
          this.bannedAccountEmail = foundUser.email;
          this.serverError = 'THIS ACCOUNT / ID HAS BEEN BANNED OR BLOCKED BY ADMINISTRATION. ACCESS DENIED.';
          this.notificationService.show(
            'This account has been banned or blocked by administration. Access denied.',
            'error'
          );
          return;
        }

        this.isAccountBanned = false;
        this.finishLogin(foundUser);
      },
      error: (error: HttpErrorResponse) => {
        this.isLoading = false;
        const code = error.error?.code;

        if (error.status === 403 && code === 'ACCOUNT_BLOCKED') {
          this.isAccountBanned = true;
          this.bannedAccountEmail = error.error?.email || email.trim();
          this.serverError = 'THIS ACCOUNT / ID HAS BEEN BANNED OR BLOCKED BY ADMINISTRATION. ACCESS DENIED.';
          this.notificationService.show(
            'This account has been banned or blocked by administration. Access denied.',
            'error'
          );
          return;
        }

        if (error.status === 401) {
          this.isAccountBanned = false;
          this.serverError = 'Invalid email or password.';
          return;
        }

        if (error.status === 423) {
          this.isAccountBanned = false;
          this.serverError = 'This account is temporarily locked. Please try again later.';
          return;
        }

        if (error.status === 429) {
          this.isAccountBanned = false;
          this.serverError = 'Too many attempts. Please try again later.';
          return;
        }

        this.serverError = 'Unable to reach the authentication database.';
      }
    });
  }

  private finishLogin(loggedInUser: user): void {
    this.store.dispatch(loginSuccess({ user: loggedInUser }));
    this.authService.persistUser(loggedInUser);
    this.cartService.setUser(loggedInUser.email);
    this.wishlistService.setUser(loggedInUser.email);

    this.isLoading = false;
    this.successMessage = 'Access authorized. Redirecting...';
    this.loginForm.reset();
    this.submitted = false;

    const requestedUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    const returnUrl = requestedUrl && requestedUrl.startsWith('/') ? requestedUrl : '/';
    void this.router.navigateByUrl(returnUrl);
  }

}
