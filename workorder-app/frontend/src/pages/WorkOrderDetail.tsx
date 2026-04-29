import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Header } from '../components/Header';
import { StatusBadge } from '../components/StatusBadge';
import {
  getWorkOrder, getApprovers, submitForApproval, approveWorkOrder, requestRevision,
  sendToClient, markClientApproved, markClientRevision,
  getComments, addComment, getDownloadUrl, getStoreListCsvUrl,
  getDispatchPreview, dispatchWorkOrder, getDispatchDownloadUrl,
  getRefClients, publishToWarehouse,
  type Comment, type DispatchRegionPreview, type RefClient,
} from '../services/api';
import type { WorkOrderDetail as WODetail } from '../types';

const commentTypeStyle: Record<string, string> = {
  internal_revision: 'border-l-orange-3 bg-orange-1/20',
  client_revision: 'border-l-purple-3 bg-purple-1/20',
  general: 'border-l-green-2 bg-green-1/20',
};

export function WorkOrderDetail() {
  const { id } = useParams<{ id: string }>();
  const [wo, setWo] = useState<WODetail | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  // Modal state
  const [showModal, setShowModal] = useState<string | null>(null);
  const [modalInput, setModalInput] = useState('');

  const [newComment, setNewComment] = useState('');

  const [approvers, setApprovers] = useState<string[]>([]);

  // Publish to Warehouse state
  const [refClients, setRefClients] = useState<RefClient[]>([]);
  const [publishOpts, setPublishOpts] = useState({
    team: 'Syndicated Grocery',
    revenue_type: 'Billable',
    coverage_type: 'Project',
    master_client_id: '',
  });
  const [publishResult, setPublishResult] = useState<string | null>(null);

  // Dispatch state
  const [dispatchPreview, setDispatchPreview] = useState<Record<string, DispatchRegionPreview> | null>(null);
  const [showDispatch, setShowDispatch] = useState(false);
  const [dispatchLoading, setDispatchLoading] = useState(false);

  const reload = () => {
    if (!id) return;
    const woId = parseInt(id);
    Promise.all([getWorkOrder(woId), getComments(woId)])
      .then(([woData, commentsData]) => {
        setWo(woData);
        setComments(commentsData);
      })
      .catch(() => setError('Work order not found'))
      .finally(() => setLoading(false));
  };

  useEffect(reload, [id]);
  useEffect(() => { getApprovers().then(setApprovers).catch(() => {}); }, []);

  const doAction = async (action: () => Promise<WODetail>) => {
    setActionLoading(true);
    setError(null);
    try {
      const updated = await action();
      setWo(updated);
      setShowModal(null);
      setModalInput('');
      // Reload comments
      if (id) getComments(parseInt(id)).then(setComments);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleLoadDispatchPreview = async () => {
    if (!id) return;
    setDispatchLoading(true);
    try {
      const preview = await getDispatchPreview(parseInt(id));
      setDispatchPreview(preview);
      setShowDispatch(true);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to load dispatch preview');
    } finally {
      setDispatchLoading(false);
    }
  };

  const handleDispatch = async () => {
    if (!id) return;
    setDispatchLoading(true);
    setError(null);
    try {
      const updated = await dispatchWorkOrder(parseInt(id));
      setWo(updated);
      setShowDispatch(false);
      if (id) getComments(parseInt(id)).then(setComments);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Dispatch failed');
    } finally {
      setDispatchLoading(false);
    }
  };

  const handleAddComment = async () => {
    if (!newComment.trim() || !id) return;
    await addComment(parseInt(id), newComment);
    setNewComment('');
    getComments(parseInt(id)).then(setComments);
  };

  if (loading) {
    return (
      <div>
        <Header title="Work Order" />
        <div className="p-8 text-green-4/50">Loading...</div>
      </div>
    );
  }

  if (!wo) {
    return (
      <div>
        <Header title="Work Order" />
        <div className="p-8">
          <div className="bg-orange-1/30 border border-orange-2/50 rounded-xl p-5">
            <p className="text-orange-3">{error || 'Not found'}</p>
            <Link to="/" className="text-sm text-green-3 hover:text-green-2 mt-2 inline-block">
              Back to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <Header title={wo.work_order_number} />
      <div className="p-8 max-w-5xl space-y-6">
        {/* Logo + top bar */}
        <div className="flex items-center gap-4 mb-2">
          <img src="/logo.png" alt="Advantage Solutions" className="h-8" />
        </div>
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-4">
            <Link to="/" className="text-sm text-green-3 hover:text-green-2">&larr; Dashboard</Link>
            <StatusBadge status={wo.status} />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {/* Download buttons */}
            <a href={getDownloadUrl(wo.id, 'internal')}
              className="px-3 py-1.5 text-xs font-medium border border-green-4/20 rounded-lg hover:bg-cream transition-colors">
              Download Word
            </a>
            <a href={getDownloadUrl(wo.id, 'client')}
              className="px-3 py-1.5 text-xs font-medium border border-green-4/20 rounded-lg hover:bg-cream transition-colors">
              Download Client PDF
            </a>
            <a href={getStoreListCsvUrl(wo.id)}
              className="px-3 py-1.5 text-xs font-medium border border-green-4/20 rounded-lg hover:bg-cream transition-colors">
              Download Store List
            </a>
          </div>
        </div>

        {/* Action buttons based on status */}
        <div className="bg-white rounded-xl shadow-sm p-4 flex items-center gap-3 flex-wrap">
          <Link to={`/work-orders/${wo.id}/edit`}
            className="border border-green-4/20 hover:bg-cream text-green-4 px-4 py-2 rounded-lg text-sm font-medium transition-colors">
            Edit
          </Link>
          {wo.status === 'draft' && (
            <button onClick={() => setShowModal('submit')}
              className="bg-green-2 hover:bg-green-3 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors">
              Submit for Approval
            </button>
          )}
          {wo.status === 'revision_requested' && (
            <button onClick={() => setShowModal('submit')}
              className="bg-green-2 hover:bg-green-3 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors">
              Resubmit for Approval
            </button>
          )}
          {wo.status === 'pending_internal_approval' && (
            <>
              <button onClick={() => doAction(() => approveWorkOrder(wo.id))}
                disabled={actionLoading}
                className="bg-green-3 hover:bg-green-4 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
                Approve
              </button>
              <button onClick={() => setShowModal('revision')}
                className="bg-orange-2 hover:bg-orange-3 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors">
                Request Revision
              </button>
            </>
          )}
          {wo.status === 'internally_approved' && (
            <button onClick={() => doAction(() => sendToClient(wo.id))}
              disabled={actionLoading || !wo.client_email}
              className="bg-purple-3 hover:bg-purple-3/80 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
              {wo.client_email ? 'Send to Client' : 'No client email set'}
            </button>
          )}
          {wo.status === 'pending_client_approval' && (
            <>
              <button onClick={() => doAction(() => markClientApproved(wo.id))}
                disabled={actionLoading}
                className="bg-green-3 hover:bg-green-4 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
                Mark Client Approved
              </button>
              <button onClick={() => setShowModal('client_revision')}
                className="bg-orange-2 hover:bg-orange-3 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors">
                Client Revision Requested
              </button>
            </>
          )}
          {wo.status === 'client_approved' && (
            <button onClick={handleLoadDispatchPreview}
              disabled={dispatchLoading}
              className="bg-green-3 hover:bg-green-4 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50">
              {dispatchLoading ? 'Loading...' : 'Dispatch to Field Teams'}
            </button>
          )}
          {wo.status === 'dispatched' && (
            <span className="text-sm text-green-3 font-medium">Dispatched to field teams</span>
          )}
          {['client_approved', 'dispatched'].includes(wo.status) && (
            <button onClick={() => { setShowModal('publish'); setPublishResult(null); getRefClients().then(setRefClients).catch(() => {}); }}
              className="bg-purple-3 hover:bg-purple-4 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors">
              Publish to Warehouse
            </button>
          )}
          {actionLoading && <span className="text-sm text-green-4/50">Processing...</span>}
        </div>

        {error && (
          <div className="bg-orange-1/30 border border-orange-2/50 rounded-lg p-3">
            <p className="text-sm text-orange-3">{error}</p>
          </div>
        )}

        {/* Client & Project */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">Client</h3>
            <p className="text-base font-medium">{wo.client_name}</p>
            {wo.client_contact_name && <p className="text-sm text-green-4/60">{wo.client_contact_name}</p>}
            {wo.client_email && <p className="text-sm text-green-4/60">{wo.client_email}</p>}
          </div>

          <div className="bg-white rounded-xl shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">Project</h3>
            <p className="text-base font-medium">{wo.project_name}</p>
            <p className="text-sm text-green-4/60">{wo.project_type}</p>
            {wo.project_description && <p className="text-sm text-green-4/60">{wo.project_description}</p>}
            {wo.service_level_tiers && wo.service_level_tiers.length > 0 && (
              <div className="text-sm text-green-4/60">
                {wo.service_level_tiers.length} service level{wo.service_level_tiers.length > 1 ? 's' : ''}
              </div>
            )}
            {(wo.project_start_date || wo.project_end_date) && (
              <div className="text-sm text-green-4/60">
                {wo.project_start_date && <span>Start: {wo.project_start_date}</span>}
                {wo.project_start_date && wo.project_end_date && <span> &mdash; </span>}
                {wo.project_end_date && <span>End: {wo.project_end_date}</span>}
              </div>
            )}
          </div>
        </div>

        {/* Service Levels */}
        {wo.service_level_tiers && wo.service_level_tiers.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-5">
            <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider mb-4">
              Service Levels
            </h3>
            <div className={`grid gap-3 ${wo.service_level_tiers.length > 1 ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 max-w-sm'}`}>
              {wo.service_level_tiers.map((tier, i) => (
                <div key={i} className="border border-green-4/10 rounded-lg p-4 space-y-2">
                  <div className="font-medium text-sm">{tier.name}</div>
                  <div className="flex gap-4 text-xs text-green-4/60">
                    <span>{tier.project_time_minutes} min ({(tier.project_time_minutes / 60).toFixed(2)} hrs)</span>
                    <span>{tier.number_of_visits} visit{tier.number_of_visits !== 1 ? 's' : ''}</span>
                    {tier.store_count != null && (
                      <span>{tier.store_count} store{tier.store_count !== 1 ? 's' : ''}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pricing */}
        <div className="bg-white rounded-xl shadow-sm p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">Pricing</h3>
            {wo.rate_name && <span className="text-xs text-green-4/50 bg-green-4/5 px-2 py-1 rounded">{wo.rate_name}</span>}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-green-4/50 uppercase border-b border-green-4/10">
                <th className="pb-2">Line Item</th>
                <th className="pb-2">Details</th>
                <th className="pb-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {wo.service_level_tiers && wo.service_level_tiers.length > 1 ? (
                <>
                  {wo.service_level_tiers.map((tier, i) => {
                    const hours = tier.project_time_minutes / 60;
                    const tierStores = tier.store_count || 0;
                    const tierBase = wo.hourly_rate * hours * tierStores * tier.number_of_visits;
                    return (
                      <tr key={i} className="border-b border-green-4/5">
                        <td className="py-3">Base Labor — {tier.name}</td>
                        <td className="py-3 text-green-4/60">
                          {hours.toFixed(2)} hrs &times; ${wo.hourly_rate.toFixed(2)}/hr &times; {tierStores} stores &times; {tier.number_of_visits} visit(s)
                        </td>
                        <td className="py-3 text-right font-medium">${tierBase.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      </tr>
                    );
                  })}
                  {wo.drive_time_enabled && wo.drive_time_charges > 0 && (
                    <tr className="border-b border-green-4/5">
                      <td className="py-3">Drive Time</td>
                      <td className="py-3 text-green-4/60">
                        ${wo.drive_time_rate.toFixed(2)} &times; applicable stores
                      </td>
                      <td className="py-3 text-right font-medium">${wo.drive_time_charges.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    </tr>
                  )}
                </>
              ) : (
                <>
                  <tr className="border-b border-green-4/5">
                    <td className="py-3">Base Labor</td>
                    <td className="py-3 text-green-4/60">
                      {(wo.project_time_minutes / 60).toFixed(2)} hrs &times; ${wo.hourly_rate.toFixed(2)}/hr &times; {wo.store_count} stores &times; {wo.number_of_visits} visit(s)
                    </td>
                    <td className="py-3 text-right font-medium">${wo.base_labor_cost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  </tr>
                  {wo.drive_time_enabled && wo.drive_time_charges > 0 && (
                    <tr className="border-b border-green-4/5">
                      <td className="py-3">Drive Time</td>
                      <td className="py-3 text-green-4/60">
                        ${wo.drive_time_rate.toFixed(2)} &times; {wo.drive_time_scope === 'zero_priority' ? 'zero priority' : 'all'} stores &times; {wo.number_of_visits} visit(s)
                      </td>
                      <td className="py-3 text-right font-medium">${wo.drive_time_charges.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    </tr>
                  )}
                </>
              )}
              <tr className="border-t-2 border-green-2">
                <td className="py-3 font-bold">Total</td>
                <td></td>
                <td className="py-3 text-right font-bold text-lg text-green-3">${wo.total_cost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Store list */}
        <div className="bg-white rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-green-4/10">
            <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">
              Stores ({wo.stores.length})
            </h3>
          </div>
          <div className="max-h-[400px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="text-left text-xs text-green-4/50 uppercase tracking-wider">
                  <th className="px-5 py-2">Store #</th>
                  <th className="px-5 py-2">Name</th>
                  {wo.service_level_tiers && wo.service_level_tiers.length > 1 && (
                    <th className="px-5 py-2">Service Level</th>
                  )}
                  <th className="px-5 py-2">Address</th>
                  <th className="px-5 py-2">City</th>
                  <th className="px-5 py-2">State</th>
                  <th className="px-5 py-2">Region</th>
                  <th className="px-5 py-2">District</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-green-4/5">
                {wo.stores.map(s => (
                  <tr key={s.id} className="hover:bg-cream/50">
                    <td className="px-5 py-2 font-medium">{s.store_number}</td>
                    <td className="px-5 py-2">{s.store_name}</td>
                    {wo.service_level_tiers && wo.service_level_tiers.length > 1 && (
                      <td className="px-5 py-2">
                        <span className="inline-block bg-green-4/5 text-green-4/70 text-xs px-2 py-0.5 rounded">
                          {s.service_level_tier_name || '—'}
                        </span>
                      </td>
                    )}
                    <td className="px-5 py-2">{s.address}</td>
                    <td className="px-5 py-2">{s.city}</td>
                    <td className="px-5 py-2">{s.state}</td>
                    <td className="px-5 py-2">{s.region}</td>
                    <td className="px-5 py-2">{s.district}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Dispatch preview panel */}
        {showDispatch && dispatchPreview && (
          <div className="bg-white rounded-xl shadow-sm overflow-hidden border-2 border-green-2">
            <div className="px-5 py-4 bg-green-4 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-cream uppercase tracking-wider">
                Field Dispatch Preview
              </h3>
              <button onClick={() => setShowDispatch(false)}
                className="text-cream/70 hover:text-cream text-sm">
                Close
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-green-4/70">
                Stores will be split into {Object.keys(dispatchPreview).length} region packet(s).
                Each field team receives an Excel workbook with their assigned stores.
              </p>
              <div className="space-y-3">
                {Object.entries(dispatchPreview).map(([region, info]) => (
                  <div key={region} className="flex items-center justify-between border border-green-4/10 rounded-lg p-4">
                    <div>
                      <p className="font-medium">{region}</p>
                      <p className="text-sm text-green-4/60">{info.store_count} stores</p>
                    </div>
                    <a href={getDispatchDownloadUrl(wo.id, region)}
                      className="px-3 py-1.5 text-xs font-medium bg-green-2 text-white rounded-lg hover:bg-green-3 transition-colors">
                      Download Packet
                    </a>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between pt-4 border-t border-green-4/10">
                <p className="text-sm text-green-4/60">
                  Total: {Object.values(dispatchPreview).reduce((sum, r) => sum + r.store_count, 0)} stores across {Object.keys(dispatchPreview).length} regions
                </p>
                <button onClick={handleDispatch}
                  disabled={dispatchLoading}
                  className="bg-green-3 hover:bg-green-4 disabled:opacity-50 text-white px-5 py-2 rounded-lg text-sm font-medium transition-colors">
                  {dispatchLoading ? 'Dispatching...' : 'Confirm & Dispatch'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Status timeline / audit trail */}
        <div className="bg-white rounded-xl shadow-sm p-5">
          <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider mb-4">Status History</h3>
          <div className="space-y-3">
            {[
              { label: 'Created', date: wo.created_at, by: wo.created_by, show: true },
              { label: 'Submitted for Approval', date: null, by: wo.internal_approver_email ? `to ${wo.internal_approver_email}` : null, show: wo.status !== 'draft' },
              { label: 'Internally Approved', date: wo.internal_approved_at, by: wo.internal_approved_by, show: !!wo.internal_approved_at },
              { label: 'Sent to Client', date: null, by: wo.client_email, show: ['pending_client_approval', 'client_approved', 'client_revision_requested', 'dispatched'].includes(wo.status) },
              { label: 'Client Approved', date: wo.client_approved_at, by: null, show: !!wo.client_approved_at },
              { label: 'Dispatched', date: null, by: null, show: wo.status === 'dispatched' },
            ].filter(e => e.show).map((event, i, arr) => (
              <div key={event.label} className="flex items-start gap-3">
                <div className="flex flex-col items-center">
                  <div className={`w-3 h-3 rounded-full ${i === arr.length - 1 ? 'bg-green-2' : 'bg-green-2/40'}`} />
                  {i < arr.length - 1 && <div className="w-0.5 h-6 bg-green-4/10" />}
                </div>
                <div className="-mt-0.5">
                  <p className={`text-sm font-medium ${i === arr.length - 1 ? 'text-green-3' : 'text-green-4/70'}`}>{event.label}</p>
                  <p className="text-xs text-green-4/40">
                    {event.date && new Date(event.date).toLocaleString()}
                    {event.date && event.by && ' · '}
                    {event.by}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Comment thread */}
        <div className="bg-white rounded-xl shadow-sm p-5 space-y-4">
          <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">
            Activity ({comments.length})
          </h3>

          {comments.length === 0 ? (
            <p className="text-sm text-green-4/40">No activity yet.</p>
          ) : (
            <div className="space-y-3">
              {comments.map(c => (
                <div key={c.id} className={`border-l-4 rounded-lg p-3 ${commentTypeStyle[c.comment_type] || commentTypeStyle.general}`}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium">{c.author}</span>
                    <span className="text-xs text-green-4/40">{new Date(c.created_at).toLocaleString()}</span>
                  </div>
                  <p className="text-sm">{c.comment}</p>
                </div>
              ))}
            </div>
          )}

          {/* Add comment */}
          <div className="flex gap-2 pt-2 border-t border-green-4/10">
            <input
              type="text"
              placeholder="Add a comment..."
              value={newComment}
              onChange={e => setNewComment(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddComment()}
              className="flex-1 border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50"
            />
            <button
              onClick={handleAddComment}
              disabled={!newComment.trim()}
              className="bg-green-2 hover:bg-green-3 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
            >
              Post
            </button>
          </div>
        </div>

        {/* Created info */}
        <p className="text-xs text-green-4/40 text-right">
          Created {new Date(wo.created_at!).toLocaleString()} by {wo.created_by}
          {wo.updated_at && <> · Updated {new Date(wo.updated_at).toLocaleString()}</>}
        </p>
      </div>

      {/* Modals */}
      {showModal === 'submit' && (
        <div className="fixed inset-0 bg-green-4/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h3 className="text-lg font-semibold mb-4">Submit for Approval</h3>
            <p className="text-sm text-green-4/70 mb-2">This will send for approval to:</p>
            <div className="bg-green-1/30 border border-green-4/10 rounded-lg p-3 mb-4 space-y-1">
              {approvers.length > 0 ? approvers.map(email => (
                <p key={email} className="text-sm font-medium text-green-3">{email}</p>
              )) : (
                <p className="text-sm text-orange-3">No approvers configured. Contact admin.</p>
              )}
            </div>
            <div className="flex justify-end gap-3">
              <button onClick={() => { setShowModal(null); setModalInput(''); }}
                className="px-4 py-2 text-sm text-green-4/70">Cancel</button>
              <button onClick={() => doAction(() => submitForApproval(wo.id))}
                disabled={approvers.length === 0 || actionLoading}
                className="bg-green-2 hover:bg-green-3 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium">
                {actionLoading ? 'Submitting...' : 'Submit for Approval'}
              </button>
            </div>
          </div>
        </div>
      )}

      {(showModal === 'revision' || showModal === 'client_revision') && (
        <div className="fixed inset-0 bg-green-4/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h3 className="text-lg font-semibold mb-4">
              {showModal === 'revision' ? 'Request Revision' : 'Client Revision'}
            </h3>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Comments *</label>
            <textarea value={modalInput} onChange={e => setModalInput(e.target.value)} rows={4}
              placeholder="Describe what needs to be changed..."
              className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-green-2/50" />
            <div className="flex justify-end gap-3">
              <button onClick={() => { setShowModal(null); setModalInput(''); }}
                className="px-4 py-2 text-sm text-green-4/70">Cancel</button>
              <button
                onClick={() => doAction(() =>
                  showModal === 'revision'
                    ? requestRevision(wo.id, modalInput)
                    : markClientRevision(wo.id, modalInput)
                )}
                disabled={!modalInput || actionLoading}
                className="bg-orange-2 hover:bg-orange-3 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium">
                {actionLoading ? 'Sending...' : 'Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Publish to Warehouse Modal */}
      {showModal === 'publish' && wo && (
        <div className="fixed inset-0 bg-green-4/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg p-6">
            <h3 className="text-lg font-semibold mb-4">Publish to Warehouse</h3>
            <p className="text-sm text-green-4/70 mb-4">
              This will generate store list rows for <strong>{wo.client_name}</strong> and insert them into the warehouse.
            </p>

            <div className="space-y-3 mb-4">
              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Master Client ID</label>
                <select value={publishOpts.master_client_id}
                  onChange={e => setPublishOpts(p => ({ ...p, master_client_id: e.target.value }))}
                  className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50">
                  <option value="">— Select Client —</option>
                  {refClients.map(c => (
                    <option key={c.ClientID} value={c.ClientID}>{c.ClientName} ({c.ClientID})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Team</label>
                <select value={publishOpts.team}
                  onChange={e => setPublishOpts(p => ({ ...p, team: e.target.value }))}
                  className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50">
                  <option value="Syndicated Grocery">Syndicated Grocery</option>
                  <option value="Ethnic Sales">Ethnic Sales</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Revenue Type</label>
                <select value={publishOpts.revenue_type}
                  onChange={e => setPublishOpts(p => ({ ...p, revenue_type: e.target.value }))}
                  className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50">
                  <option value="Billable">Billable</option>
                  <option value="Commission">Commission</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Coverage Type</label>
                <select value={publishOpts.coverage_type}
                  onChange={e => setPublishOpts(p => ({ ...p, coverage_type: e.target.value }))}
                  className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50">
                  <option value="Project">Project</option>
                  <option value="Continuity">Continuity</option>
                </select>
              </div>
            </div>

            {publishResult && (
              <div className="bg-green-1/30 border border-green-2/50 rounded-lg p-3 mb-4">
                <p className="text-sm text-green-3 font-medium">{publishResult}</p>
              </div>
            )}

            <div className="flex justify-end gap-3">
              <button onClick={() => { setShowModal(null); setPublishResult(null); }}
                className="px-4 py-2 text-sm text-green-4/70">
                {publishResult ? 'Close' : 'Cancel'}
              </button>
              {!publishResult && (
                <button
                  onClick={async () => {
                    setActionLoading(true);
                    try {
                      const result = await publishToWarehouse(wo.id, publishOpts);
                      setPublishResult(result.message);
                    } catch (err: any) {
                      setError(err.response?.data?.detail || 'Publish failed');
                    } finally {
                      setActionLoading(false);
                    }
                  }}
                  disabled={actionLoading}
                  className="bg-purple-3 hover:bg-purple-4 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium">
                  {actionLoading ? 'Publishing...' : 'Publish'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
