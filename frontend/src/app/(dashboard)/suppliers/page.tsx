import { ModulePageTemplate } from '@/components/shared/module-page';

export default function SuppliersPage() {
  return (
    <ModulePageTemplate
      title="Supplier Directory"
      description="Manage supplier relationships, lead times, and reliability to keep procurement stable."
      badge="Procurement"
      metrics={[
        { label: 'Active Suppliers', value: '34', tone: 'default' },
        { label: 'Late Deliveries', value: '3 this week', tone: 'outline' },
        { label: 'Avg Lead Time', value: '2.8 days', tone: 'secondary' }
      ]}
      tasks={[
        { title: 'Follow up delayed purchase orders', detail: 'Escalate delays impacting critical medicines.' },
        { title: 'Update supplier contacts', detail: 'Keep procurement phone and email list current.' },
        { title: 'Compare supplier pricing', detail: 'Review top categories for margin optimization.' }
      ]}
      links={[
        { label: 'Open Purchases', href: '/purchases' },
        { label: 'Go to Inventory', href: '/inventory' },
        { label: 'View Alerts', href: '/alerts' }
      ]}
    />
  );
}
