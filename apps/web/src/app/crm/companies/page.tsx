'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { crmFetchJson, formatCurrency, formatDate } from '../crm-utils';

type CompanyRecord = {
  id: string;
  name: string;
  industry?: string | null;
  website?: string | null;
  annualRevenue?: number | null;
  createdAt?: string;
};

type ListResponse<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

const INITIAL_FORM = {
  name: '',
  industry: '',
  website: '',
  annualRevenue: '',
};

export default function CompaniesPage() {
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState(INITIAL_FORM);

  const loadPageData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const companyResponse = await crmFetchJson<ListResponse<CompanyRecord>>('/api/crm/companies?page=1&pageSize=100');
      setCompanies(companyResponse.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load companies');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPageData();
  }, [loadPageData]);

  const filteredCompanies = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return companies;
    }

    return companies.filter((company) => {
      return [company.name, company.industry || '', company.website || ''].join(' ').toLowerCase().includes(query);
    });
  }, [companies, search]);

  const summary = useMemo(() => {
    const withWebsite = filteredCompanies.filter((company) => Boolean(company.website)).length;
    const revenueTotal = filteredCompanies.reduce((sum, company) => sum + (company.annualRevenue || 0), 0);

    return {
      total: filteredCompanies.length,
      withWebsite,
      revenueTotal,
    };
  }, [filteredCompanies]);

  const recentCompanies = useMemo(
    () => [...filteredCompanies].sort((left, right) => Number(new Date(right.createdAt || 0)) - Number(new Date(left.createdAt || 0))).slice(0, 4),
    [filteredCompanies],
  );

  const handleCreateCompany = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setSaving(true);
      await crmFetchJson<CompanyRecord>('/api/crm/companies', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: formData.name.trim(),
          industry: formData.industry.trim() || undefined,
          website: formData.website.trim() || undefined,
          annualRevenue: formData.annualRevenue ? Number(formData.annualRevenue) : undefined,
        }),
      });

      setFormData(INITIAL_FORM);
      setShowForm(false);
      await loadPageData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create company');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="crm-page">
      <main className="dashboard-main crm-page__main">
        <section className="crm-page__hero">
          <div className="crm-page__title-row">
            <div className="crm-page__title-block">
              <p className="crm-panel__eyebrow">CRM / Companies</p>
              <h1>Company records with account context.</h1>
              <p className="crm-page__subtitle">
                Capture the business behind each contact and deal, then open a dedicated page for the stored account record when you need the full picture.
              </p>
            </div>

            <div className="crm-page__actions">
              <button className="crm-button crm-button--secondary" type="button" onClick={() => setShowForm((current) => !current)}>
                {showForm ? 'Hide form' : 'Add company'}
              </button>
              <Link className="crm-button crm-button--ghost" href="/crm/deals">
                Deals
              </Link>
              <Link className="crm-button crm-button--ghost" href="/crm/contacts">
                Contacts
              </Link>
            </div>
          </div>

          <div className="crm-stat-grid">
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Total companies</span>
              <strong>{summary.total}</strong>
              <p>Visible records in the filtered list.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">With website</span>
              <strong>{summary.withWebsite}</strong>
              <p>Companies that already include a URL.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Annual revenue</span>
              <strong>{formatCurrency(summary.revenueTotal)}</strong>
              <p>Sum of the revenue values in view.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Recent records</span>
              <strong>{recentCompanies.length}</strong>
              <p>Cards shown in the detail preview panel.</p>
            </article>
          </div>
        </section>

        {error && <div className="crm-empty" role="alert">{error}</div>}

        <div className="crm-grid">
          <section className="crm-panel card">
            <div className="crm-panel__header">
              <div className="crm-stack crm-stack--tight">
                <p className="crm-panel__eyebrow">Company list</p>
                <h2>Structured fields ready for web view.</h2>
                <p className="crm-panel__lead">
                  Store industries, sites, and revenue data in a layout that stays tidy whether the page is open on a widescreen monitor or a smaller browser window.
                </p>
              </div>

              <label className="crm-field" style={{ minWidth: '240px' }}>
                <span className="crm-panel__eyebrow">Search</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search companies, industry, or website"
                />
              </label>
            </div>

            {showForm && (
              <form className="crm-form" onSubmit={handleCreateCompany}>
                <div className="crm-form__grid crm-form__grid--three">
                  <label className="crm-field">
                    <span>Company name</span>
                    <input
                      type="text"
                      required
                      value={formData.name}
                      onChange={(event) => setFormData({ ...formData, name: event.target.value })}
                      placeholder="Northstar Systems"
                    />
                  </label>
                  <label className="crm-field">
                    <span>Industry</span>
                    <input
                      type="text"
                      value={formData.industry}
                      onChange={(event) => setFormData({ ...formData, industry: event.target.value })}
                      placeholder="SaaS"
                    />
                  </label>
                  <label className="crm-field">
                    <span>Website</span>
                    <input
                      type="url"
                      value={formData.website}
                      onChange={(event) => setFormData({ ...formData, website: event.target.value })}
                      placeholder="https://example.com"
                    />
                  </label>
                  <label className="crm-field" style={{ gridColumn: '1 / -1' }}>
                    <span>Annual revenue</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={formData.annualRevenue}
                      onChange={(event) => setFormData({ ...formData, annualRevenue: event.target.value })}
                      placeholder="1500000"
                    />
                  </label>
                </div>

                <div className="crm-form__actions">
                  <button className="crm-button crm-button--primary" type="submit" disabled={saving}>
                    {saving ? 'Saving...' : 'Create company'}
                  </button>
                  <button
                    className="crm-button crm-button--secondary"
                    type="button"
                    onClick={() => {
                      setFormData(INITIAL_FORM);
                      setShowForm(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {loading ? (
              <div className="loading-skeleton" aria-busy="true">
                <div className="skeleton-block skeleton-block--tall" />
              </div>
            ) : (
              <div className="crm-table-wrap">
                <table className="crm-table">
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>Industry</th>
                      <th>Website</th>
                      <th>Annual revenue</th>
                      <th>Created</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCompanies.map((company) => (
                      <tr key={company.id}>
                        <td>
                          <strong>{company.name}</strong>
                        </td>
                        <td>{company.industry || '—'}</td>
                        <td>
                          {company.website ? (
                            <a className="crm-link" href={company.website} target="_blank" rel="noreferrer">
                              {company.website}
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>{company.annualRevenue ? formatCurrency(company.annualRevenue) : '—'}</td>
                        <td>{formatDate(company.createdAt)}</td>
                        <td>
                          <Link className="crm-link" href={`/crm/companies/${company.id}`}>
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                    {filteredCompanies.length === 0 && (
                      <tr>
                        <td colSpan={6}>
                          <div className="crm-empty">No companies match the current search.</div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <aside className="crm-panel card">
            <div className="crm-panel__header">
              <div>
                <p className="crm-panel__eyebrow">Recent accounts</p>
                <h2>Ready for the detail view.</h2>
              </div>
            </div>

            <div className="crm-list">
              {recentCompanies.map((company) => (
                <article key={company.id} className="crm-list__item">
                  <div className="crm-list__item-header">
                    <div className="crm-list__meta">
                      <strong>{company.name}</strong>
                      <span>{company.industry || 'No industry set'}</span>
                    </div>
                    <span className="crm-badge crm-badge--violet">{company.website ? 'Web presence' : 'No site'}</span>
                  </div>

                  <div className="crm-meta-grid">
                    <div className="crm-meta-card">
                      <span>Revenue</span>
                      <strong>{company.annualRevenue ? formatCurrency(company.annualRevenue) : 'Not captured'}</strong>
                    </div>
                    <div className="crm-meta-card">
                      <span>Created</span>
                      <strong>{formatDate(company.createdAt)}</strong>
                    </div>
                  </div>

                  <Link className="crm-link" href={`/crm/companies/${company.id}`}>
                    View company details
                  </Link>
                </article>
              ))}

              {recentCompanies.length === 0 && <div className="crm-empty">No companies available yet.</div>}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
