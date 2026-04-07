'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';

interface DealDetail {
  id: string;
  name: string;
  amount: number;
  currency: string;
  stage: string;
  expectedCloseDate: string | null;
  contact?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    jobTitle: string;
  };
  company?: {
    id: string;
    name: string;
    industry: string;
  };
  activities: Array<{
    id: string;
    type: string;
    content: string;
    createdAt: string;
  }>;
}

export default function DealDetailPage() {
  const { id } = useParams() as { id: string };
  const router = useRouter();
  
  const [deal, setDeal] = useState<DealDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newActivity, setNewActivity] = useState('');
  const [addingActivity, setAddingActivity] = useState(false);

  const fetchDeal = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/crm/deals/${id}`, {
        headers: {
          'x-tenant-id': localStorage.getItem('tenantId') || '',
        },
      });
      if (!res.ok) {
        if (res.status === 404) {
          router.push('/crm/deals');
          return;
        }
        throw new Error('Failed to load deal details');
      }
      const data = await res.json();
      setDeal(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching deal');
    } finally {
      setLoading(false);
    }
  }, [id, router]);

  useEffect(() => {
    void fetchDeal();
  }, [fetchDeal]);

  const handleAddActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActivity.trim()) return;

    try {
      setAddingActivity(true);
      const res = await fetch('/api/crm/activities', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': localStorage.getItem('tenantId') || '',
        },
        body: JSON.stringify({
          dealId: id,
          type: 'note',
          content: newActivity
        }),
      });
      
      if (!res.ok) throw new Error('Failed to add activity');
      
      setNewActivity('');
      await fetchDeal(); // Refresh the feed
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error adding activity');
    } finally {
      setAddingActivity(false);
    }
  };

  const updateStage = async (newStage: string) => {
    try {
      const res = await fetch(`/api/crm/deals/${id}/stage`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': localStorage.getItem('tenantId') || '',
        },
        body: JSON.stringify({ stage: newStage })
      });
      if (!res.ok) throw new Error('Failed to update stage');
      await fetchDeal();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update stage');
    }
  };

  if (loading) return <div className="p-8 text-center">Loading deal details...</div>;
  if (error) return <div className="p-8 text-red-500">{error}</div>;
  if (!deal) return null;

  const getCurrencySymbol = (currency: string) => currency === 'eur' ? '€' : currency === 'gbp' ? '£' : '$';
  
  const stages = ['Lead', 'Proposal', 'Negotiation', 'Won', 'Lost'];

  return (
    <div className="p-6 max-w-5xl mx-auto flex flex-col md:flex-row gap-6">
      
      {/* LEFT COLUMN: Deal Context */}
      <div className="md:w-1/3 flex flex-col gap-6">
        <div className="bg-white p-6 rounded-lg shadow-sm border">
          <Link href="/crm/deals" className="text-gray-500 hover:text-gray-800 text-sm mb-4 inline-block">&larr; Back to Pipeline</Link>
          
          <h1 className="text-2xl font-bold mt-2">{deal.name}</h1>
          <div className="text-3xl font-light text-green-600 my-4">
            {getCurrencySymbol(deal.currency)}{deal.amount.toLocaleString()}
          </div>
          
          <div className="mb-4">
            <label className="block text-xs text-gray-500 mb-1 border-b pb-1">Stage</label>
            <select 
              value={deal.stage}
              onChange={(e) => updateStage(e.target.value)}
              className="w-full p-2 border rounded bg-gray-50 focus:ring-2 mt-1"
            >
              {stages.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          {deal.expectedCloseDate && (
             <div className="mb-4">
               <label className="block text-xs text-gray-500 mb-1 border-b pb-1">Expected Close</label>
               <div className="p-2">{new Date(deal.expectedCloseDate).toLocaleDateString()}</div>
             </div>
          )}
        </div>

        {deal.contact && (
          <div className="bg-white p-6 rounded-lg shadow-sm border">
            <h3 className="font-semibold border-b pb-2 mb-3 text-gray-700">Primary Contact</h3>
            <p className="font-medium text-lg">{deal.contact.firstName} {deal.contact.lastName}</p>
            {deal.contact.jobTitle && <p className="text-sm text-gray-600">{deal.contact.jobTitle}</p>}
            <a href={`mailto:${deal.contact.email}`} className="text-sm text-blue-600 hover:underline block mt-2">{deal.contact.email}</a>
          </div>
        )}

        {deal.company && (
          <div className="bg-white p-6 rounded-lg shadow-sm border">
            <h3 className="font-semibold border-b pb-2 mb-3 text-gray-700">Associated Company</h3>
            <p className="font-medium text-lg">{deal.company.name}</p>
            {deal.company.industry && <p className="text-sm text-gray-600 mt-1">{deal.company.industry}</p>}
          </div>
        )}
      </div>

      {/* RIGHT COLUMN: Activity Feed */}
      <div className="md:w-2/3 flex flex-col gap-4">
        <div className="bg-white p-6 rounded-lg shadow-sm border">
          <h2 className="text-xl font-bold mb-4">Activity Timeline</h2>
          
          <form onSubmit={handleAddActivity} className="mb-8">
            <textarea 
              value={newActivity}
              onChange={(e) => setNewActivity(e.target.value)}
              placeholder="Log a note or call summary..."
              className="w-full p-3 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:outline-none min-h-[100px]"
            />
            <div className="flex justify-end mt-2">
              <button 
                type="submit" 
                disabled={addingActivity || !newActivity.trim()}
                className="bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                {addingActivity ? 'Saving...' : 'Add Note'}
              </button>
            </div>
          </form>

          <div className="space-y-4 relative before:absolute before:inset-0 before:ml-5 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-slate-300 before:to-transparent">
            {deal.activities && deal.activities.length > 0 ? (
              deal.activities.map((activity) => (
                <div key={activity.id} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
                  <div className="flex items-center justify-center w-10 h-10 rounded-full border border-white bg-slate-200 text-slate-500 shadow shrink-0 md:order-1 md:group-odd:-translate-x-1/2 md:group-even:translate-x-1/2">
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 16 16"><path d="M14 0H2c-.6 0-1 .4-1 1v14c0 .6.4 1 1 1h8l5-5V1c0-.6-.4-1-1-1zM3 2h10v8H9v4H3V2z" /></svg>
                  </div>
                  <div className="w-[calc(100%-4rem)] md:w-[calc(50%-2.5rem)] bg-white p-4 rounded border shadow">
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-semibold text-gray-800 capitalize">{activity.type}</span>
                      <time className="text-xs text-gray-500">{new Date(activity.createdAt).toLocaleString()}</time>
                    </div>
                    <div className="text-sm text-gray-600 mt-2 whitespace-pre-wrap">{activity.content}</div>
                  </div>
                </div>
              ))
            ) : (
              <div className="text-center text-gray-400 py-6">No activities logged yet.</div>
            )}
          </div>
        </div>
      </div>

    </div>
  );
}
