import { ModulePageTemplate } from '@/components/shared/module-page';

export default function PurchasesPage() {
  return (
    <ModulePageTemplate
      title="Purchase Orders"
      description="Create, track, and close purchase orders to maintain healthy stock levels and batch accuracy."
      badge="Supply Chain"
      metrics={[
        { label: 'Open POs', value: '19', tone: 'outline' },
        { label: 'Received Today', value: '7', tone: 'default' },
        { label: 'Pending Approval', value: '5', tone: 'secondary' }
      ]}
      tasks={[
        { title: 'Approve urgent orders', detail: 'Prioritize life-saving and fast-moving medicines.' },
        { title: 'Confirm partial deliveries', detail: 'Update received quantity and expected remainder.' },
        { title: 'Close completed POs', detail: 'Mark closed after invoice and GRN verification.' }
      ]}
      links={[
        { label: 'Open Suppliers', href: '/suppliers' },
        { label: 'Add Stock', href: '/dashboard/stock/add' },
        { label: 'View Inventory', href: '/inventory' }
      ]}
    />
  );
}
