import { Component, computed, signal } from '@angular/core';
import { FormBuilder, FormGroup, Validators, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AdminService } from '../../services/admin.service';
import { ThemeService } from '../../services/theme.service';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

const REMEMBER_EMAIL_KEY = 'sr_admin_remember_email';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, SafeIconComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss'
})
export class LoginComponent {
  loginForm: FormGroup;
  forgotPasswordForm: FormGroup;

  isForgotPasswordMode = signal(false);
  errorMessage = signal<string | null>(null);
  successMessage = signal<string | null>(null);
  sessionExpired = signal(false);
  isLoading = signal(false);
  showPassword = signal(false);
  capsLockOn = signal(false);
  heroImageError = signal(false);
  isDarkMode = computed(() => this.themeService.isDark());

  constructor(
    private fb: FormBuilder,
    private adminService: AdminService,
    private themeService: ThemeService,
    private route: ActivatedRoute,
    private router: Router
  ) {
    let rememberedEmail = '';
    try {
      rememberedEmail = localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    } catch {
      rememberedEmail = '';
    }

    this.loginForm = this.fb.group({
      email: [rememberedEmail, [Validators.required, Validators.email]],
      password: ['', [Validators.required]],
      rememberEmail: [Boolean(rememberedEmail)]
    });

    this.forgotPasswordForm = this.fb.group({
      email: [rememberedEmail, [Validators.required, Validators.email]]
    });

    if (this.route.snapshot.queryParamMap.get('reason') === 'expired') {
      this.sessionExpired.set(true);
    }

    if (this.adminService.isAuthenticated()) {
      this.router.navigate(['/dashboard']);
    }
  }

  toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  onPasswordKeyState(event: KeyboardEvent): void {
    if (typeof event.getModifierState === 'function') {
      this.capsLockOn.set(event.getModifierState('CapsLock'));
    }
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    this.errorMessage.set(null);
    this.successMessage.set(null);

    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    this.isLoading.set(true);
    const { email, password, rememberEmail } = this.loginForm.value;
    const normalizedEmail = String(email || '').trim();

    this.adminService.login({ email: normalizedEmail, password }).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          try {
            if (rememberEmail) {
              localStorage.setItem(REMEMBER_EMAIL_KEY, normalizedEmail);
            } else {
              localStorage.removeItem(REMEMBER_EMAIL_KEY);
            }
            sessionStorage.setItem('sr_admin_had_session', '1');
          } catch {
            // Storage unavailable in restricted browser contexts
          }
          this.router.navigate(['/dashboard']);
        } else {
          this.errorMessage.set(res.message || 'Sign-in failed. Please verify your credentials and try again.');
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set(err.error?.message || 'Invalid administrative credentials.');
      }
    });
  }

  onForgotPasswordSubmit(event: Event): void {
    event.preventDefault();
    this.errorMessage.set(null);
    this.successMessage.set(null);

    if (this.forgotPasswordForm.invalid) {
      this.forgotPasswordForm.markAllAsTouched();
      return;
    }

    this.isLoading.set(true);
    const email = String(this.forgotPasswordForm.value.email || '').trim();

    this.adminService.forgotPassword(email).subscribe({
      next: (res) => {
        this.isLoading.set(false);
        if (res.success) {
          this.successMessage.set(res.message || 'Recovery instructions dispatched.');
          setTimeout(() => {
            this.isForgotPasswordMode.set(false);
            this.loginForm.patchValue({ password: '' });
            this.forgotPasswordForm.reset({ email });
          }, 3000);
        } else {
          this.errorMessage.set(res.message);
        }
      },
      error: (err) => {
        this.isLoading.set(false);
        this.errorMessage.set(err.error?.message || 'Request failed.');
      }
    });
  }

  toggleMode(): void {
    const currentEmail = String(this.loginForm.get('email')?.value || '').trim();
    this.isForgotPasswordMode.update(val => !val);
    this.errorMessage.set(null);
    this.successMessage.set(null);
    this.sessionExpired.set(false);
    this.capsLockOn.set(false);
    this.showPassword.set(false);
    this.loginForm.patchValue({ password: '' });
    if (this.isForgotPasswordMode() && currentEmail) {
      this.forgotPasswordForm.patchValue({ email: currentEmail });
    }
  }
}

