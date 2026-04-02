'use client';

import { useEffect, useState } from 'react';

interface Company {
  id: string;
  name: string;
  industry?: string;
  website?: string;
  annualRevenue?: number;
}

export default function CompaniesPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    industry: '',
    website: '',
    annualRevenue: '',
  });

  useEffect(() => {
    fetchCompanies();
  }, []);

  const fetchCompanies = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/crm/companies', {
        headers: {
          'x-tenant-id': localStorage.getItem('tenantId') || '',
        },
      });
      if (!response.ok) throw new Error('Failed to fetch companies');
      const data = await response.json();
      setCompanies(data.data || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  const handleAddCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const response = await fetch('/api/crm/companies', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': localStorage.getItem('tenantId') || '',
        },
        body: JSON.stringify({
          ...formData,
          annualRevenue: formData.annualRevenue ? parseFloat(formData.annualRevenue) : undefined,
        }),
      });
      if (!response.ok) throw new Error('Failed to create company');
      setShowForm(false);
      setFormData({ name: '', industry: '', website: '', annualRevenue: '' });
      await fetchCompanies();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create company');
    }
  };

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-3xl font-bold">Companies</h1>
        <button
          onClick={() => setShowForm(!showForm)}
          className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700"
        >
          {showForm ? 'Cancel' : '+ Add Company'}
        </button>
      </div>

      {error && <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">{error}</div>}

      {showForm && (
        <form onSubmit={handleAddCompany} className="mb-6 p-4 bg-gray-50 rounded border">
          <div className="grid grid-cols-2 gap-4">
            <input
              type="text"
              placeholder="Company Name"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className="p-2 border rounded"
            />
            <input
              type="text"
              placeholder="Industry"
              value={formData.industry}
              onChange={(e) => setFormData({ ...formData, industry: e.target.value })}
              className="p-2 border rounded"
            />
            <input
              type="url"
              placeholder="Website"
              value={formData.website}
              onChange={(e) => setFormData({ ...formData, website: e.target.value })}
              className="p-2 border rounded"
            />
            <input
              type="number"
              placeholder="Annual Revenue"
              value={formData.annualRevenue}
              onChange={(e) => setFormData({ ...formData, annualRevenue: e.target.value })}
              className="p-2 border rounded"
            />
          </div>
          <button
            type="submit"
            className="mt-4 bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700"
          >
            Create Company
          </button>
        </form>
      )}

      {loading ? (
        <div className="text-center py-8">Loading companies...</div>
      ) : companies.length === 0 ? (
        <div className="text-center py-8 text-gray-500">No companies yet. Create one to get started.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {companies.map((company) => (
            <div key={company.id} className="border rounded p-4 bg-white shadow hover:shadow-lg">
              <h3 className="font-bold text-lg mb-2">{company.name}</h3>
              {company.industry && <p className="text-sm text-gray-600">Industry: {company.industry}</p>}
              {company.website && (
                <p className="text-sm text-gray-600">
                  Website:{' '}
                  <a href={company.website} target="_blank" rel="noopener noreferrer" className="text-blue-600">
                    {company.website}
                  </a>
                </p>
              )}
              {company.annualRevenue && (
                <p className="text-sm text-gray-600 mt-2">
                  Annual Revenue: ${company.annualRevenue.toLocaleString()}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
