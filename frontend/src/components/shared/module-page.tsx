import Link from 'next/link';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

type ModuleMetric = {
  label: string;
  value: string;
  tone?: 'default' | 'secondary' | 'outline';
};

type ModuleTask = {
  title: string;
  detail: string;
};

type ModuleLink = {
  label: string;
  href: string;
};

type ModulePageProps = {
  title: string;
  description: string;
  badge?: string;
  metrics: ModuleMetric[];
  tasks: ModuleTask[];
  links?: ModuleLink[];
};

export function ModulePageTemplate({ title, description, badge, metrics, tasks, links = [] }: ModulePageProps) {
  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          {badge ? <Badge variant="secondary">{badge}</Badge> : null}
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
        </div>
        {links.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {links.slice(0, 2).map((link) => (
              <Button key={link.href} asChild variant="outline">
                <Link href={link.href}>{link.label}</Link>
              </Button>
            ))}
          </div>
        ) : null}
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {metrics.map((metric) => (
          <Card key={metric.label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground">{metric.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <Badge variant={metric.tone ?? 'default'} className="text-sm">
                {metric.value}
              </Badge>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Operational Checklist</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {tasks.map((task) => (
              <div
                key={task.title}
                className="flex items-start justify-between gap-3 rounded-lg border border-border/60 bg-muted/30 px-3 py-2"
              >
                <div>
                  <p className="text-sm font-medium">{task.title}</p>
                  <p className="text-xs text-muted-foreground">{task.detail}</p>
                </div>
                <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600" />
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Quick Navigation</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {links.length > 0 ? (
              links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="flex items-center justify-between rounded-md border border-border/60 px-3 py-2 text-sm hover:bg-muted/50"
                >
                  {link.label}
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </Link>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No quick links configured.</p>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
