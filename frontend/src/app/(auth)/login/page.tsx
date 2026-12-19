'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { signIn } from 'next-auth/react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Moon, Pill, Shield, Sun, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const formSchema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  role: z.enum(['admin', 'pharmacist', 'cashier'])
});

type FormValues = z.infer<typeof formSchema>;

type RoleOption = {
  label: string;
  value: FormValues['role'];
  hint: string;
};

const roles: RoleOption[] = [
  { label: 'Admin', value: 'admin', hint: 'Full access' },
  { label: 'Pharmacist', value: 'pharmacist', hint: 'Inventory + sales' },
  { label: 'Cashier', value: 'cashier', hint: 'Billing + payments' }
];

export default function LoginPage() {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [activeRole, setActiveRole] = useState<FormValues['role']>('admin');

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting }
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      username: '',
      password: '',
      role: 'admin'
    }
  });

  const currentTheme = useMemo(() => theme ?? 'light', [theme]);

  const onSubmit = handleSubmit(async (values) => {
    setAuthError('');
    const res = await signIn('credentials', {
      username: values.username,
      password: values.password,
      role: values.role,
      redirect: false
    });

    if (res?.error) {
      setAuthError(res.error);
      return;
    }

    router.push('/dashboard');
  });

  const toggleTheme = () => {
    setTheme(currentTheme === 'dark' ? 'light' : 'dark');
  };

  return (
    <main className="min-h-screen bg-background">
      <div className="grid min-h-screen lg:grid-cols-[1.15fr_0.85fr]">
        <section className="relative hidden overflow-hidden bg-gradient-to-br from-[#0f1729] via-[#0b2a3d] to-[#071224] text-white lg:flex">
          <div className="absolute inset-0">
            <div
              className="absolute inset-0 opacity-30"
              style={{
                backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.12) 1px, transparent 0)',
                backgroundSize: '36px 36px'
              }}
            />
            <div className="absolute -top-20 left-24 h-80 w-80 rounded-full bg-emerald-500/15 blur-3xl" />
            <div className="absolute bottom-[-120px] right-12 h-96 w-96 rounded-full bg-cyan-500/10 blur-3xl" />
          </div>

          <div className="relative flex h-full w-full flex-col justify-between p-12">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-200">
                <Pill className="h-6 w-6" />
              </div>
              <div>
                <div className="text-xl font-semibold">MediDukan</div>
                <div className="text-xs text-white/60">Medical Shop Management</div>
              </div>
            </div>

            <div className="max-w-xl space-y-6">
              <div className="space-y-2">
                <div className="text-xs uppercase tracking-[0.3em] text-white/60">Control Center</div>
                <h1 className="text-4xl font-semibold leading-tight">
                  Operate your pharmacy with clarity, speed, and compliance.
                </h1>
                <p className="text-sm text-white/70">
                  Real-time inventory, expiry alerts, and billing workflows built for busy counters.
                </p>
              </div>

              <div className="relative">
                <div className="absolute -inset-12 -z-10 rounded-full bg-emerald-500/10 blur-3xl" />
                <div className="rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur">
                  <div className="flex items-center justify-between text-xs uppercase tracking-[0.2em] text-white/60">
                    <span>Today&#39;s Overview</span>
                    <span className="flex items-center gap-1 text-emerald-200">
                      <Shield className="h-3.5 w-3.5" />
                      Secure
                    </span>
                  </div>
                  <div className="mt-4 text-3xl font-semibold">{'\u20B9'}1,24,500</div>
                  <div className="mt-1 text-xs text-white/60">Total sales collected</div>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <span className="inline-flex items-center gap-2 rounded-full bg-emerald-400/15 px-3 py-1 text-xs text-emerald-200">
                      <span className="h-2 w-2 rounded-full bg-emerald-300" />
                      247 Bills
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-full bg-amber-400/15 px-3 py-1 text-xs text-amber-200">
                      <span className="h-2 w-2 rounded-full bg-amber-300" />
                      17 Low Stock
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-full bg-rose-400/15 px-3 py-1 text-xs text-rose-200">
                      <span className="h-2 w-2 rounded-full bg-rose-300" />6 Expiring
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="text-sm italic text-white/60">
              &quot;Clarity. Speed. Compliance. Built for pharmacies.&quot;
            </div>
          </div>
        </section>

        <section className="relative flex items-center justify-center bg-background p-6">
          <button
            type="button"
            onClick={toggleTheme}
            className="absolute right-6 top-6 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm"
            aria-label="Toggle theme"
          >
            {currentTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <div className="w-full max-w-[420px]">
            <Card className="border-border/60 bg-card/95 shadow-2xl">
              <CardHeader className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                    <Pill className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold">MediDukan</div>
                    <div className="text-xs text-muted-foreground">Medical Shop Management</div>
                  </div>
                </div>
                <div>
                  <h1 className="text-3xl font-bold tracking-tight">Welcome back</h1>
                  <p className="text-sm text-muted-foreground">Sign in with your staff credentials to continue.</p>
                </div>
              </CardHeader>
              <CardContent>
                <form onSubmit={onSubmit} className="space-y-5">
                  <div className="grid gap-3 sm:grid-cols-3">
                    {roles.map((role) => {
                      const active = activeRole === role.value;
                      return (
                        <button
                          key={role.value}
                          type="button"
                          onClick={() => {
                            setActiveRole(role.value);
                            setValue('role', role.value, { shouldValidate: true });
                          }}
                          className={cn(
                            'rounded-2xl border px-3 py-2 text-left text-xs font-semibold transition',
                            active
                              ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                              : 'border-border text-muted-foreground hover:border-primary/40'
                          )}
                        >
                          <div className="text-sm font-semibold">{role.label}</div>
                          <div className="text-[11px] font-normal opacity-70">{role.hint}</div>
                        </button>
                      );
                    })}
                  </div>
                  <input type="hidden" {...register('role')} />

                  <div className="space-y-2">
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        {...register('username')}
                        placeholder="Enter your username"
                        className="h-11 rounded-xl pl-10"
                        autoComplete="username"
                      />
                    </div>
                    {errors.username ? <p className="text-xs text-destructive">{errors.username.message}</p> : null}
                  </div>

                  <div className="space-y-2">
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        {...register('password')}
                        placeholder="Enter your password"
                        type={showPassword ? 'text' : 'password'}
                        className="h-11 rounded-xl pl-10 pr-10"
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {errors.password ? <p className="text-xs text-destructive">{errors.password.message}</p> : null}
                  </div>

                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Need help?</span>
                    <a className="text-primary hover:underline" href="#">
                      Forgot password
                    </a>
                  </div>

                  {authError ? (
                    <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                      <AlertCircle className="mt-0.5 h-4 w-4" />
                      <div>{authError}</div>
                    </div>
                  ) : null}

                  <Button
                    type="submit"
                    className="h-11 w-full rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Signing in...
                      </span>
                    ) : (
                      'Sign in'
                    )}
                  </Button>
                </form>

                <p className="mt-6 text-center text-xs text-muted-foreground">
                  Having trouble? Contact your administrator.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>
      </div>
    </main>
  );
}
