import { ModulePageTemplate } from '@/components/shared/module-page';

export default function SettingsPage() {
  return (
    <ModulePageTemplate
      title="System Settings"
      description="Configure business details, invoice preferences, tax settings, and security defaults."
      badge="Configuration"
      metrics={[
        { label: 'Business Profile', value: 'Configured', tone: 'default' },
        { label: 'Security Status', value: 'Good', tone: 'secondary' },
        { label: 'Pending Changes', value: '2', tone: 'outline' }
      ]}
      tasks={[
        { title: 'Verify invoice footer data', detail: 'Confirm GSTIN and contact details are current.' },
        { title: 'Review backup policy', detail: 'Ensure periodic backup and recovery process is active.' },
        { title: 'Update alert thresholds', detail: 'Tune low-stock and expiry warning limits.' }
      ]}
      links={[
        { label: 'Open Users', href: '/users' },
        { label: 'Go to Reports', href: '/reports' },
        { label: 'Back to Dashboard', href: '/dashboard' }
      ]}
    />
  );
}
