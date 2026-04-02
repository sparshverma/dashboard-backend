'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

interface Deal {
  id: string;
  name: string;
  amount: number;
  currency: string;
  stage: string;
  contactId?: string;
  expectedCloseDate?: string;
}

const DEAL_STAGES = ['Lead', 'Contacted', 'Proposal', 'Negotiation', 'Won', 'Lost'];

export default function DealsPage() {
  const router = useRouter();
  const [deals, setDeals] = useState<Deal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    amount: '',
    currency: 'usd',
    stage: 'Lead',
    expectedCloseDate: '',
  });

  useEffect(() => {
    fetchDeals();
  }, []);

  const fetchDeals = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/crm/deals', {
        headers: {
          'x-tenant-id': localStorage.getItem('tenantId') || '',
        },
      });
      if (!response.ok) throw new Error('Failed to fetch deals');
      const data = await response.json();
      setDeals(data.data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  const handleAddDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const response = await fetch('/api/crm/deals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': localStorage.getItem('tenantId') || '',
        },
        body: JSON.stringify({
          ...formData,
          amount: parseFloat(formData.amount),
        }),
      });
      if (!response.ok) throw new Error('Failed to create deal');
      setShowForm(false);
      setFormData({ name: '', amount: '', currency: 'usd', stage: 'Lead', expectedCloseDate: '' });
      await fetchDeals();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create deal');
    }
  };

  const handleStageDrop = async (dealId: string, newStage: string) => {
    try {
      const response = await fetch(`/api/crm/deals/${dealId}/stage`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': localStorage.getItem('tenantId') || '',
        },
        body: JSON.stringify({ stage: newStage }),
      });
      if (!response.ok) throw new Error('Failed to update deal stage');
      await fetchDeals();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update deal');
    }
  };

  const dealsByStage = DEAL_STAGES.reduce((acc, stage) => {
    acc[stage] = deals.filter((deal) => deal.stage === stage);
    return acc;
  }, {} as Record<string, Deal[]>);

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-3xl font-bold">Sales Pipeline</h1>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700"
        >
          {showForm ? 'Cancel' : '+ Add Deal'}
        </button>
      </div>

      {error && <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">{error}</div>}

      {showForm && (
        <form onSubmit={handleAddDeal} className="mb-6 p-4 bg-gray-50 rounded border">
          <div className="grid grid-cols-3 gap-4">
            <input
              type="text"
              placeholder="Deal Name"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="p-2 border rounded"
            />
            <input
              type="number"
              placeholder="Amount"
              required
              value={formData.amount}
              onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
              className="p-2 border rounded"
            />
            <select
              value={formData.stage}
              onChange={(e) => setFormData({ ...formData, stage: e.target.value })}
              className="p-2 border rounded"
            >
              {DEAL_STAGES.map((stage) => (
                <option key={stage} value={stage}>
                  {stage}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="mt-4 bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700"
          >
            Create Deal
          </button>
        </form>
      )}

      {loading ? (
        <div className="text-center py-8">Loading pipeline...</div>
      ) : (
        <div className="grid grid-cols-6 gap-4 overflow-x-auto">
          {DEAL_STAGES.map((stage) => (
            <div
              key={stage}
              className="bg-gray-100 rounded p-4 min-w-max"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dealId = e.dataTransfer.getData('dealId');
                if (dealId) handleStageDrop(dealId, stage);
              }}
            >
              <h3 className="font-bold mb-4 text-lg">{stage}</h3>
              <div className="space-y-3">
                {dealsByStage[stage]?.map((deal) => (
                  <div
                    key={deal.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('dealId', deal.id)}
                    onClick={() => router.push(`/crm/deals/${deal.id}` as any)}
                    className="bg-white p-3 rounded shadow cursor-pointer hover:shadow-lg transition-shadow border border-transparent hover:border-blue-300"
                  >
                    <p className="font-semibold text-sm">{deal.name}</p>
                    <p className="text-gray-600 text-xs">
                      {deal.currency.toUpperCase()} {deal.amount.toLocaleString()}
                    </p>
                    {deal.expectedCloseDate && (
                      <p className="text-gray-500 text-xs mt-1">
                        Close: {new Date(deal.expectedCloseDate).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                ))}
              </div>
              {dealsByStage[stage]?.length === 0 && (
                <p className="text-gray-400 text-sm italic">No deals</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
