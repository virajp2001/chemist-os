import { ModulePageTemplate } from '@/components/shared/module-page';

export default function ExpensesPage() {
  return (
    <ModulePageTemplate
      title="Expense Tracking"
      description="Track operational expenses and maintain clean cashflow records for accounting and compliance."
      badge="Finance"
      metrics={[
        { label: 'Today Expense', value: 'INR 8,450', tone: 'outline' },
        { label: 'This Month', value: 'INR 2.1L', tone: 'default' },
        { label: 'Pending Reimbursements', value: '6', tone: 'secondary' }
      ]}
      tasks={[
        { title: 'Upload expense bills', detail: 'Attach proof for utility and maintenance expenses.' },
        { title: 'Tag expenses by category', detail: 'Improve monthly P&L report readability.' },
        { title: 'Verify petty cash entries', detail: 'Match voucher totals with ledger data.' }
      ]}
      links={[
        { label: 'Open Payments', href: '/payments' },
        { label: 'View Reports', href: '/reports' },
        { label: 'Go to Dashboard', href: '/dashboard' }
      ]}
    />
  );
}
