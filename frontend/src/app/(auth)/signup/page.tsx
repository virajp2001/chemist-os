import Link from 'next/link';
import { ArrowLeft, ShieldCheck, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function SignupPage() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-[radial-gradient(circle_at_20%_0%,_rgba(13,148,136,0.2),_transparent_40%),_linear-gradient(180deg,_#f8fafc,_#f1f5f9)]">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute left-[-5rem] top-20 h-72 w-72 rounded-full bg-emerald-300/25 blur-3xl" />
        <div className="absolute bottom-[-4rem] right-[-3rem] h-72 w-72 rounded-full bg-cyan-300/20 blur-3xl" />
      </div>

      <section className="relative mx-auto flex min-h-screen max-w-6xl items-center justify-center px-6 py-10">
        <div className="grid w-full items-center gap-8 lg:grid-cols-[1fr_420px]">
          <div className="space-y-6">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-600/20 bg-emerald-600/10 px-3 py-1 text-xs font-semibold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Secure Onboarding
            </span>

            <h1 className="max-w-xl text-4xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-5xl">
              Create your account and start managing your pharmacy smarter.
            </h1>
            <p className="max-w-lg text-slate-600">
              Add your business profile and team details, then continue to login and start daily operations.
            </p>

            <Button asChild variant="ghost" className="h-auto rounded-full px-0 text-slate-700 hover:bg-transparent">
              <Link href="/login" className="inline-flex items-center gap-2">
                <ArrowLeft className="h-4 w-4" />
                Back to Login
              </Link>
            </Button>
          </div>

          <Card className="border-slate-200/80 bg-white/90 shadow-xl backdrop-blur-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <UserPlus className="h-5 w-5 text-emerald-600" />
                Signup
              </CardTitle>
              <CardDescription>
                Registration UI is ready. Connect this form to your backend register API when available.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">Full Name</Label>
                <Input id="name" placeholder="Enter your full name" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" placeholder="you@medicalshop.com" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="username">Username</Label>
                <Input id="username" placeholder="Choose a username" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input id="password" type="password" placeholder="Create a strong password" />
              </div>
              <Button className="mt-2 h-11 w-full rounded-xl bg-emerald-600 text-white hover:bg-emerald-700">
                Create Account
              </Button>
              <p className="text-center text-xs text-slate-500">
                Already registered?{' '}
                <Link href="/login" className="font-medium text-emerald-700 hover:underline">
                  Login here
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
