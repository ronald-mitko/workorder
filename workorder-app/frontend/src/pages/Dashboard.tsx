import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Header } from '../components/Header';
import { StatusBadge } from '../components/StatusBadge';
import { getWorkOrders } from '../services/api';
import type { WorkOrder } from '../types';

const statusCards = [
  { key: 'draft', label: 'Drafts', color: 'border-green-4/20' },
  { key: 'pending_internal_approval', label: 'Pending Approval', color: 'border-orange-2' },
  { key: 'internally_approved', label: 'Approved', color: 'border-green-2' },
  { key: 'pending_client_approval', label: 'With Client', color: 'border-purple-2' },
  { key: 'client_approved', label: 'Client Approved', color: 'border-green-3' },
  { key: 'dispatched', label: 'Dispatched', color: 'border-green-4' },
];

const filterTabs = [
  { key: '', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'pending_internal_approval', label: 'Pending' },
  { key: 'revision_requested', label: 'Revision' },
  { key: 'internally_approved', label: 'Approved' },
  { key: 'pending_client_approval', label: 'With Client' },
  { key: 'client_approved', label: 'Client OK' },
  { key: 'client_revision_requested', label: 'Client Rev.' },
  { key: 'dispatched', label: 'Dispatched' },
];

export function Dashboard() {
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [clientSearch, setClientSearch] = useState('');

  const loadOrders = () => {
    setLoading(true);
    getWorkOrders({
      status: statusFilter || undefined,
      client: clientSearch || undefined,
    })
      .then(setWorkOrders)
      .catch(() => setWorkOrders([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadOrders();
  }, [statusFilter]);

  // Debounced client search
  useEffect(() => {
    const timer = setTimeout(loadOrders, 300);
    return () => clearTimeout(timer);
  }, [clientSearch]);

  const countByStatus = (status: string) =>
    workOrders.filter((wo) => wo.status === status).length;

  // For summary cards we need unfiltered counts, so count from current data
  // (in a real app you'd have a separate summary endpoint)

  return (
    <div>
      <Header title="Dashboard" />
      <div className="p-8">
        {/* Status summary cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-8">
          {statusCards.map((card) => (
            <button
              key={card.key}
              onClick={() => setStatusFilter(statusFilter === card.key ? '' : card.key)}
              className={`bg-white rounded-xl p-5 border-l-4 ${card.color} shadow-sm text-left transition-all hover:shadow-md ${
                statusFilter === card.key ? 'ring-2 ring-green-2' : ''
              }`}
            >
              <p className="text-sm text-green-4/60 font-medium">{card.label}</p>
              <p className="text-3xl font-bold mt-1">{countByStatus(card.key)}</p>
            </button>
          ))}
        </div>

        {/* Actions + filters bar */}
        <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
          <Link
            to="/work-orders/new"
            className="inline-flex items-center gap-2 bg-green-2 hover:bg-green-3 text-white px-5 py-2.5 rounded-lg font-medium text-sm transition-colors"
          >
            + New Work Order
          </Link>

          <div className="flex items-center gap-3">
            {/* Status filter tabs */}
            <div className="flex bg-white rounded-lg shadow-sm overflow-hidden border border-green-4/10">
              {filterTabs.map(tab => (
                <button
                  key={tab.key}
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                    statusFilter === tab.key
                      ? 'bg-green-2 text-white'
                      : 'text-green-4/60 hover:text-green-4 hover:bg-cream'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Client search */}
            <input
              type="text"
              placeholder="Search client..."
              value={clientSearch}
              onChange={e => setClientSearch(e.target.value)}
              className="border border-green-4/20 rounded-lg px-3 py-1.5 text-sm w-48 focus:outline-none focus:ring-2 focus:ring-green-2/50"
            />
          </div>
        </div>

        {/* Work orders table */}
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-green-4/10">
            <h2 className="text-lg font-semibold">
              Work Orders
              {!loading && <span className="text-sm font-normal text-green-4/50 ml-2">({workOrders.length})</span>}
            </h2>
          </div>
          {loading ? (
            <div className="p-8 text-center text-green-4/50">Loading...</div>
          ) : workOrders.length === 0 ? (
            <div className="p-8 text-center text-green-4/50">
              {statusFilter || clientSearch
                ? 'No work orders match your filters.'
                : 'No work orders yet. Create your first one to get started.'}
            </div>
          ) : (
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs font-medium text-green-4/50 uppercase tracking-wider">
                  <th className="px-6 py-3">WO #</th>
                  <th className="px-6 py-3">Client</th>
                  <th className="px-6 py-3">Project</th>
                  <th className="px-6 py-3">Stores</th>
                  <th className="px-6 py-3">Total</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-green-4/5">
                {workOrders.map((wo) => (
                  <tr key={wo.id} className="hover:bg-cream/50 transition-colors">
                    <td className="px-6 py-4 text-sm font-medium">
                      <Link to={`/work-orders/${wo.id}`} className="text-green-3 hover:text-green-2">
                        {wo.work_order_number}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-sm">{wo.client_name}</td>
                    <td className="px-6 py-4 text-sm">{wo.project_name}</td>
                    <td className="px-6 py-4 text-sm">{wo.store_count}</td>
                    <td className="px-6 py-4 text-sm font-medium">
                      ${wo.total_cost.toLocaleString()}
                    </td>
                    <td className="px-6 py-4">
                      <StatusBadge status={wo.status} />
                    </td>
                    <td className="px-6 py-4 text-sm text-green-4/50">
                      {new Date(wo.created_at).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
