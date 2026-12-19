import { ModulePageTemplate } from '@/components/shared/module-page';

export default function PaymentsPage() {
  return (
    <ModulePageTemplate
      title="Payment Management"
      description="Monitor payment collections across cash, UPI, and card while tracking settlement reconciliation."
      badge="Collections"
      metrics={[
        { label: 'Cash', value: 'INR 78,200', tone: 'secondary' },
        { label: 'UPI', value: 'INR 38,450', tone: 'default' },
        { label: 'Card', value: 'INR 7,850', tone: 'outline' }
      ]}
      tasks={[
        { title: 'Close pending settlements', detail: 'Reconcile gateway and bank records for today.' },
        { title: 'Review failed payments', detail: 'Retry or follow up with affected customers.' },
        { title: 'Validate cashier handover', detail: 'Ensure shift totals are signed and archived.' }
      ]}
      links={[
        { label: 'Go to Sales', href: '/sales' },
        { label: 'Open Reports', href: '/reports' },
        { label: 'View Expenses', href: '/expenses' }
      ]}
    />
  );
}
