'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { buildCrmHeaders, crmFetchJson, formatCurrency, formatDateTime } from '../../crm-utils';

type CompanyDetail = {
  id: string;
  name: string;
  industry?: string | null;
  website?: string | null;
  annualRevenue?: number | null;
  createdAt?: string;
  updatedAt?: string;
  contacts?: Array<{
    id: string;
    firstName: string;
    lastName?: string | null;
    email: string;
    jobTitle?: string | null;
  }>;
  deals?: Array<{
    id: string;
    name: string;
    amount: number;
    currency: string;
    stage: string;
    expectedCloseDate?: string | null;
    contact?: {
      id: string;
      firstName: string;
      lastName?: string | null;
    } | null;
  }>;
};

type ListResponse<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export default function CompanyDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const companyId = params.id;

  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    industry: '',
    website: '',
    annualRevenue: '',
  });

  const loadCompany = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [companyResponse] = await Promise.all([
        fetch(`/api/crm/companies/${companyId}`, {
          headers: buildCrmHeaders(),
        }),
      ]);

      if (companyResponse.status === 404) {
        router.push('/crm/companies');
        return;
      }

      if (!companyResponse.ok) {
        throw new Error('Failed to load company');
      }

      const data = (await companyResponse.json()) as CompanyDetail;
      setCompany(data);
      setFormData({
        name: data.name || '',
        industry: data.industry || '',
        website: data.website || '',
        annualRevenue: data.annualRevenue ? String(data.annualRevenue) : '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load company');
    } finally {
      setLoading(false);
    }
  }, [companyId, router]);

  useEffect(() => {
    void loadCompany();
  }, [loadCompany]);

  const summary = useMemo(() => {
    const contacts = company?.contacts || [];
    const deals = company?.deals || [];
    const dealValue = deals.reduce((sum, deal) => sum + (deal.amount || 0), 0);
    return {
      contacts: contacts.length,
      deals: deals.length,
      dealValue,
    };
  }, [company]);

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setSaving(true);
      await crmFetchJson<CompanyDetail>(`/api/crm/companies/${companyId}`, {
        method: 'PATCH',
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

      await loadCompany();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update company');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="crm-page">
        <main className="dashboard-main crm-page__main">
          <div className="loading-skeleton" aria-busy="true">
            <div className="skeleton-block skeleton-block--tall" />
          </div>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className="crm-page">
        <main className="dashboard-main crm-page__main">
          <div className="crm-empty" role="alert">{error}</div>
        </main>
      </div>
    );
  }

  if (!company) {
    return null;
  }

  return (
    <div className="crm-page">
      <main className="dashboard-main crm-page__main">
        <section className="crm-page__hero">
          <div className="crm-page__title-row">
            <div className="crm-page__title-block">
              <p className="crm-panel__eyebrow">CRM / Companies</p>
              <h1>{company.name}</h1>
              <p className="crm-page__subtitle">
                Review the stored company record, update the account profile, and scan linked people and opportunities from a single responsive page.
              </p>
            </div>

            <div className="crm-page__actions">
              <Link className="crm-button crm-button--ghost" href="/crm/companies">
                Back to companies
              </Link>
              <Link className="crm-button crm-button--ghost" href="/crm/contacts">
                Contacts
              </Link>
            </div>
          </div>

          <div className="crm-stat-grid">
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Contacts</span>
              <strong>{summary.contacts}</strong>
              <p>People tied to this account.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Deals</span>
              <strong>{summary.deals}</strong>
              <p>Opportunities connected to the company.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Deal value</span>
              <strong>{formatCurrency(summary.dealValue)}</strong>
              <p>Combined value of linked deals.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Updated</span>
              <strong>{formatDateTime(company.updatedAt)}</strong>
              <p>Latest stored change for the record.</p>
            </article>
          </div>
        </section>

        <div className="crm-grid crm-grid--wide">
          <section className="crm-panel card">
            <div className="crm-panel__header">
              <div className="crm-stack crm-stack--tight">
                <p className="crm-panel__eyebrow">Company profile</p>
                <h2>Structured fields</h2>
                <p className="crm-panel__lead">
                  Keep the account record clean and easy to scan with the same theme used across the dashboard.
                </p>
              </div>
            </div>

            <form className="crm-form" onSubmit={handleSave}>
              <div className="crm-form__grid crm-form__grid--three">
                <label className="crm-field">
                  <span>Company name</span>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(event) => setFormData({ ...formData, name: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Industry</span>
                  <input
                    type="text"
                    value={formData.industry}
                    onChange={(event) => setFormData({ ...formData, industry: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Website</span>
                  <input
                    type="url"
                    value={formData.website}
                    onChange={(event) => setFormData({ ...formData, website: event.target.value })}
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
                  />
                </label>
              </div>

              <div className="crm-form__actions">
                <button className="crm-button crm-button--primary" type="submit" disabled={saving}>
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
                <Link className="crm-button crm-button--secondary" href="/crm/companies">
                  Cancel
                </Link>
              </div>
            </form>
          </section>

          <aside className="crm-activity-panel">
            <article className="crm-panel card">
              <div className="crm-panel__header">
                <div>
                  <p className="crm-panel__eyebrow">Company details</p>
                  <h2>Account metadata</h2>
                </div>
              </div>

              <div className="crm-meta-grid">
                <div className="crm-meta-card">
                  <span>Industry</span>
                  <strong>{company.industry || '—'}</strong>
                </div>
                <div className="crm-meta-card">
                  <span>Website</span>
                  <strong>{company.website || '—'}</strong>
                </div>
                <div className="crm-meta-card">
                  <span>Annual revenue</span>
                  <strong>{company.annualRevenue ? formatCurrency(company.annualRevenue) : '—'}</strong>
                </div>
              </div>
            </article>

            <article className="crm-panel card">
              <div className="crm-panel__header">
                <div>
                  <p className="crm-panel__eyebrow">People</p>
                  <h2>Linked contacts</h2>
                </div>
              </div>

              <div className="crm-list">
                {(company.contacts || []).map((contact) => (
                  <div key={contact.id} className="crm-list__item">
                    <div className="crm-list__item-header">
                      <div className="crm-list__meta">
                        <strong>{contact.firstName} {contact.lastName || ''}</strong>
                        <span>{contact.email}</span>
                      </div>
                      <span className="crm-badge crm-badge--violet">{contact.jobTitle || 'No title'}</span>
                    </div>
                    <Link className="crm-link" href={`/crm/contacts/${contact.id}`}>
                      View contact
                    </Link>
                  </div>
                ))}

                {(company.contacts || []).length === 0 && <div className="crm-empty">No contacts are linked to this account.</div>}
              </div>
            </article>

            <article className="crm-panel card">
              <div className="crm-panel__header">
                <div>
                  <p className="crm-panel__eyebrow">Deals</p>
                  <h2>Related opportunities</h2>
                </div>
              </div>

              <div className="crm-list">
                {(company.deals || []).map((deal) => (
                  <div key={deal.id} className="crm-list__item">
                    <div className="crm-list__item-header">
                      <div className="crm-list__meta">
                        <strong>{deal.name}</strong>
                        <span>{formatCurrency(deal.amount, deal.currency)} · {deal.stage}</span>
                      </div>
                      <span className="crm-badge">{deal.stage}</span>
                    </div>
                    <Link className="crm-link" href={`/crm/deals/${deal.id}`}>
                      View deal
                    </Link>
                  </div>
                ))}

                {(company.deals || []).length === 0 && <div className="crm-empty">No deals are linked to this account.</div>}
              </div>
            </article>
          </aside>
        </div>
      </main>
    </div>
  );
}
