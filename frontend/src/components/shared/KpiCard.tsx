import { ArrowUpRight } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';

type KpiCardProps = {
  title: string;
  value: string;
  delta: string;
  tone?: 'primary' | 'warning' | 'success' | 'neutral';
};

export function KpiCard({ title, value, delta, tone = 'primary' }: KpiCardProps) {
  return (
    <Card
      className={cn(
        'relative overflow-hidden border-border/60 bg-card/90 shadow-sm',
        tone === 'warning' && 'border-amber-200/70',
        tone === 'success' && 'border-emerald-200/70'
      )}
    >
      <div className="absolute right-0 top-0 h-20 w-20 -translate-y-6 translate-x-6 rounded-full bg-emerald-500/10 blur-2xl" />
      <CardHeader className="space-y-2">
        <div className="text-xs uppercase tracking-[0.2em] text-muted-foreground">{title}</div>
        <div className="text-2xl font-semibold text-foreground">{value}</div>
      </CardHeader>
      <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{delta}</span>
        <ArrowUpRight className="h-3.5 w-3.5" />
      </CardContent>
    </Card>
  );
}
