import type { WorkOrderStatus } from '../types';

const statusConfig: Record<WorkOrderStatus, { label: string; className: string }> = {
  draft: { label: 'Draft', className: 'bg-green-4/10 text-green-4' },
  pending_internal_approval: { label: 'Pending Approval', className: 'bg-orange-2/20 text-orange-3' },
  internally_approved: { label: 'Approved', className: 'bg-green-2/20 text-green-3' },
  revision_requested: { label: 'Revision Requested', className: 'bg-orange-3/20 text-orange-3' },
  pending_client_approval: { label: 'Pending Client', className: 'bg-purple-2/20 text-purple-3' },
  client_approved: { label: 'Client Approved', className: 'bg-green-2/20 text-green-3' },
  client_revision_requested: { label: 'Client Revision', className: 'bg-orange-3/20 text-orange-3' },
  dispatched: { label: 'Dispatched', className: 'bg-green-3/20 text-green-3' },
};

interface StatusBadgeProps {
  status: string;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const config = statusConfig[status as WorkOrderStatus] ?? {
    label: status,
    className: 'bg-green-4/10 text-green-4',
  };

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${config.className}`}>
      {config.label}
    </span>
  );
}
