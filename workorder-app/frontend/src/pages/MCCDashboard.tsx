import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Header } from '../components/Header';
import axios from 'axios';

interface MCCSubmission {
  id: number;
  client_name: string;
  master_client_id: string;
  team: string;
  revenue_type: string;
  coverage_type: string;
  comment: string;
  tier_count: number;
  tier_names: string[];
  start_date: string;
  end_date: string;
  store_count: number;
  rows_published: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export function MCCDashboard() {
  const [submissions, setSubmissions] = useState<MCCSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = () => {
    setLoading(true);
    axios.get('/api/mcc').then(r => setSubmissions(r.data)).finally(() => setLoading(false));
  };

  useEffect(load, []);

  const handleDelete = async (id: number) => {
    setDeleting(true);
    try {
      await axios.delete(`/api/mcc/${id}`);
      setSubmissions(prev => prev.filter(s => s.id !== id));
      setDeleteId(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Header
        title="MCC Store Lists"
        subtitle="Manage client store lists published to the warehouse"
      />

      <div className="flex justify-end">
        <Link to="/mcc/new"
          className="bg-green-2 hover:bg-green-3 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors">
          + New Store List
        </Link>
      </div>

      {loading ? (
        <div className="text-center py-12 text-green-4/50">Loading...</div>
      ) : submissions.length === 0 ? (
        <div className="bg-white rounded-xl border border-green-4/10 p-12 text-center">
          <p className="text-green-4/50 mb-4">No store lists published yet</p>
          <Link to="/mcc/new" className="text-green-2 hover:text-green-3 font-medium">
            Create your first store list
          </Link>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-green-4/10 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-green-1/30">
              <tr>
                <th className="text-left px-4 py-3 text-green-4/70 font-medium">Client</th>
                <th className="text-left px-4 py-3 text-green-4/70 font-medium">Team</th>
                <th className="text-left px-4 py-3 text-green-4/70 font-medium">Type</th>
                <th className="text-left px-4 py-3 text-green-4/70 font-medium">Tiers</th>
                <th className="text-left px-4 py-3 text-green-4/70 font-medium">Dates</th>
                <th className="text-right px-4 py-3 text-green-4/70 font-medium">Stores</th>
                <th className="text-right px-4 py-3 text-green-4/70 font-medium">Rows</th>
                <th className="text-left px-4 py-3 text-green-4/70 font-medium">Updated</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-green-4/5">
              {submissions.map(sub => (
                <tr key={sub.id} className="hover:bg-green-1/10">
                  <td className="px-4 py-3">
                    <div className="font-medium text-green-4">{sub.client_name}</div>
                    {sub.master_client_id && (
                      <div className="text-xs text-green-4/50">{sub.master_client_id}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-green-4/70">{sub.team}</td>
                  <td className="px-4 py-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      sub.coverage_type === 'Continuity' ? 'bg-green-2/10 text-green-3' : 'bg-purple-2/10 text-purple-3'
                    }`}>
                      {sub.coverage_type}
                    </span>
                    <span className={`ml-1 text-xs px-2 py-0.5 rounded-full ${
                      sub.revenue_type === 'Billable' ? 'bg-blue-100 text-blue-700' : 'bg-orange-1/30 text-orange-3'
                    }`}>
                      {sub.revenue_type}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-green-4/70 text-xs">
                    {sub.tier_names.join(', ')}
                  </td>
                  <td className="px-4 py-3 text-green-4/70 text-xs">
                    {sub.start_date} — {sub.end_date}
                  </td>
                  <td className="px-4 py-3 text-right font-medium">{sub.store_count.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right text-green-4/50">{sub.rows_published.toLocaleString()}</td>
                  <td className="px-4 py-3 text-green-4/50 text-xs">
                    {new Date(sub.updated_at).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2 justify-end">
                      <Link to={`/mcc/${sub.id}/edit`}
                        className="text-green-2 hover:text-green-3 text-xs font-medium">Edit</Link>
                      <button onClick={() => setDeleteId(sub.id)}
                        className="text-orange-3 hover:text-orange-4 text-xs font-medium">Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Delete confirm modal */}
      {deleteId && (
        <div className="fixed inset-0 bg-green-4/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6">
            <h3 className="text-lg font-semibold mb-2">Delete Store List?</h3>
            <p className="text-sm text-green-4/70 mb-4">
              This will remove the submission and delete all associated rows from the warehouse. This cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setDeleteId(null)} className="px-4 py-2 text-sm text-green-4/70">Cancel</button>
              <button onClick={() => handleDelete(deleteId)} disabled={deleting}
                className="bg-orange-3 hover:bg-orange-4 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium">
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
