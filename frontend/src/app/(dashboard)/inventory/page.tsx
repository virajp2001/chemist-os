import { ModulePageTemplate } from '@/components/shared/module-page';

export default function InventoryPage() {
  return (
    <ModulePageTemplate
      title="Inventory Management"
      description="Monitor medicine stock levels, track stock movement, and avoid stock-outs with proactive replenishment."
      badge="Pharmacy Core"
      metrics={[
        { label: 'Total SKUs', value: '1,284', tone: 'secondary' },
        { label: 'Low Stock', value: '17 items', tone: 'outline' },
        { label: 'Out of Stock', value: '3 items', tone: 'default' }
      ]}
      tasks={[
        { title: 'Review low stock list', detail: 'Prioritize high-turnover medicine categories first.' },
        { title: 'Validate batch quantities', detail: 'Cross-check physical count with system count.' },
        { title: 'Reconcile damaged stock', detail: 'Flag unusable stock for write-off and supplier claim.' }
      ]}
      links={[
        { label: 'Open Stock Dashboard', href: '/dashboard/stock' },
        { label: 'Add New Stock', href: '/dashboard/stock/add' },
        { label: 'Go to Suppliers', href: '/suppliers' }
      ]}
    />
  );
}
