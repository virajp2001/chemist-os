import { ModulePageTemplate } from '@/components/shared/module-page';

export default function PrescriptionsPage() {
  return (
    <ModulePageTemplate
      title="Prescription Queue"
      description="Validate and process prescription orders with pharmacist-first controls and audit-ready records."
      badge="Compliance"
      metrics={[
        { label: 'Pending Review', value: '26', tone: 'outline' },
        { label: 'Approved Today', value: '94', tone: 'default' },
        { label: 'Rejected', value: '4', tone: 'secondary' }
      ]}
      tasks={[
        { title: 'Verify high-risk medicines', detail: 'Double-check schedule and dosage instructions.' },
        { title: 'Resolve incomplete uploads', detail: 'Ask customer for clearer image or missing details.' },
        { title: 'Close old pending requests', detail: 'Avoid backlog by processing stale requests first.' }
      ]}
      links={[
        { label: 'Open Customers', href: '/customers' },
        { label: 'Go to Alerts', href: '/alerts' },
        { label: 'Open Dashboard', href: '/dashboard' }
      ]}
    />
  );
}
