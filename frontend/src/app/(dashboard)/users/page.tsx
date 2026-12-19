import { ModulePageTemplate } from '@/components/shared/module-page';

export default function UsersPage() {
  return (
    <ModulePageTemplate
      title="User & Staff Management"
      description="Manage admin, pharmacist, and cashier accounts with role-based access and activity awareness."
      badge="Administration"
      metrics={[
        { label: 'Active Users', value: '14', tone: 'default' },
        { label: 'Admins', value: '2', tone: 'secondary' },
        { label: 'Pending Invites', value: '3', tone: 'outline' }
      ]}
      tasks={[
        { title: 'Review role assignments', detail: 'Ensure least-privilege access for each user.' },
        { title: 'Disable inactive accounts', detail: 'Remove access for former staff members.' },
        { title: 'Reset flagged passwords', detail: 'Resolve login failures and suspicious attempts.' }
      ]}
      links={[
        { label: 'Go to Settings', href: '/settings' },
        { label: 'View Dashboard', href: '/dashboard' },
        { label: 'Open Alerts', href: '/alerts' }
      ]}
    />
  );
}
