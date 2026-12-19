import Link from 'next/link';
import { Activity, ArrowRight, BadgeCheck, Clock3, ShieldCheck, Sparkles, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';

const highlights = [
  {
    title: 'Faster Counter Billing',
    description: 'Reduce queue time with optimized billing workflow and quick medicine search.',
    icon: Clock3
  },
  {
    title: 'Inventory With Alerts',
    description: 'Track stock, batches, and near-expiry products in one clean control panel.',
    icon: Activity
  },
  {
    title: 'Compliance Ready',
    description: 'Prescription-safe operations with role-based access and secure records.',
    icon: ShieldCheck
  }
];

const stats = [
  { value: '99.9%', label: 'Uptime for operations' },
  { value: '3x', label: 'Faster daily reconciliation' },
  { value: '24/7', label: 'Real-time visibility' }
];

export default function Home() {
  return (
    <main className="relative overflow-hidden bg-[radial-gradient(circle_at_top_right,_rgba(15,118,110,0.18),_transparent_40%),_radial-gradient(circle_at_15%_10%,_rgba(15,23,42,0.09),_transparent_45%)]">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-[8%] top-24 h-44 w-44 rounded-full bg-cyan-300/30 blur-3xl animate-[pulse_8s_ease-in-out_infinite]" />
        <div className="absolute right-[10%] top-12 h-64 w-64 rounded-full bg-teal-300/25 blur-3xl animate-[pulse_10s_ease-in-out_infinite]" />
        <div className="absolute bottom-[-80px] left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-emerald-300/20 blur-3xl animate-[pulse_12s_ease-in-out_infinite]" />
      </div>

      <section className="relative mx-auto flex min-h-screen w-full max-w-7xl flex-col px-6 pb-14 pt-6 sm:px-10 lg:px-14">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-lg shadow-emerald-700/20">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Medical Shop Management</p>
              <h1 className="text-lg font-semibold tracking-tight">MediDukan Pro</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" className="rounded-full px-5">
              <Link href="/login">Login</Link>
            </Button>
            <Button asChild className="rounded-full bg-emerald-600 px-5 text-white hover:bg-emerald-700">
              <Link href="/signup">Signup</Link>
            </Button>
          </div>
        </header>

        <div className="grid flex-1 items-center gap-12 py-10 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-600/20 bg-emerald-600/10 px-3 py-1 text-xs font-semibold text-emerald-700">
              <BadgeCheck className="h-3.5 w-3.5" />
              Trusted by modern pharmacy teams
            </div>

            <div className="space-y-5">
              <h2 className="max-w-2xl text-4xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-5xl">
                A smoother pharmacy workflow from counter to stockroom.
              </h2>
              <p className="max-w-xl text-base text-slate-600 sm:text-lg">
                Manage inventory, billing, reports, and staff roles from one professional interface built for high-speed
                medical shops.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                asChild
                size="lg"
                className="h-11 rounded-full bg-emerald-600 px-6 text-white hover:bg-emerald-700"
              >
                <Link href="/login">
                  Go to Login
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg" className="h-11 rounded-full px-6">
                <Link href="/signup">Create Account</Link>
              </Button>
            </div>

            <div className="grid gap-4 pt-2 sm:grid-cols-3">
              {stats.map((item) => (
                <div
                  key={item.label}
                  className="rounded-2xl border border-slate-200/70 bg-white/70 p-4 shadow-sm backdrop-blur"
                >
                  <p className="text-xl font-semibold text-slate-900">{item.value}</p>
                  <p className="text-xs text-slate-500">{item.label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="relative">
            <div className="absolute -inset-2 -z-10 rounded-[2rem] bg-gradient-to-br from-teal-300/30 via-cyan-300/10 to-emerald-300/25 blur-2xl" />
            <div className="space-y-4 rounded-[2rem] border border-slate-200/70 bg-white/90 p-6 shadow-xl backdrop-blur-sm">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-slate-900">Live Operations</p>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700">
                  <TrendingUp className="h-3.5 w-3.5" />
                  Stable
                </span>
              </div>

              <div className="space-y-3">
                {highlights.map(({ title, description, icon: Icon }) => (
                  <div
                    key={title}
                    className="rounded-2xl border border-slate-200/70 bg-white p-4 transition-transform duration-300 hover:-translate-y-1"
                  >
                    <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                      <Icon className="h-4 w-4" />
                    </div>
                    <p className="font-medium text-slate-900">{title}</p>
                    <p className="mt-1 text-sm text-slate-600">{description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
