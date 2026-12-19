import { ModulePageTemplate } from '@/components/shared/module-page';

export default function ReportsPage() {
  return (
    <ModulePageTemplate
      title="Business Reports"
      description="Get performance insights for sales, inventory turnover, cash flow, and operational efficiency."
      badge="Analytics"
      metrics={[
        { label: 'Monthly Revenue', value: 'INR 28.4L', tone: 'default' },
        { label: 'Gross Margin', value: '22.8%', tone: 'secondary' },
        { label: 'Top Category', value: 'Antibiotics', tone: 'outline' }
      ]}
      tasks={[
        { title: 'Generate weekly sales report', detail: 'Share summary with owner and lead pharmacist.' },
        { title: 'Compare category performance', detail: 'Spot underperforming categories quickly.' },
        { title: 'Audit return rates', detail: 'Investigate excessive returns by product type.' }
      ]}
      links={[
        { label: 'Open Dashboard', href: '/dashboard' },
        { label: 'Go to Sales', href: '/sales' },
        { label: 'Check Alerts', href: '/alerts' }
      ]}
    />
  );
}
