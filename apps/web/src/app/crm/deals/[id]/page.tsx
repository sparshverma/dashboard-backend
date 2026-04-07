'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { buildCrmHeaders, crmFetchJson, CRM_CURRENCY_OPTIONS, DEAL_STAGES, formatCurrency, formatDateTime } from '../../crm-utils';

type DealDetail = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  stage: string;
  expectedCloseDate?: string | null;
  contactId?: string | null;
  companyId?: string | null;
  createdAt?: string;
  updatedAt?: string;
  contact?: {
    id: string;
    firstName: string;
    lastName?: string | null;
    email: string;
    jobTitle?: string | null;
  } | null;
  company?: {
    id: string;
    name: string;
    industry?: string | null;
  } | null;
  activities?: Array<{
    id: string;
    type: string;
    content: string;
    createdAt: string;
  }>;
};

type ContactOption = {
  id: string;
  firstName: string;
  lastName?: string | null;
  email: string;
};

type CompanyOption = {
  id: string;
  name: string;
  industry?: string | null;
};

type ListResponse<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export default function DealDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const dealId = params.id;

  const [deal, setDeal] = useState<DealDetail | null>(null);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addingActivity, setAddingActivity] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newActivity, setNewActivity] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    amount: '',
    currency: 'usd',
    stage: 'Lead',
    expectedCloseDate: '',
    contactId: '',
    companyId: '',
  });

  const loadDeal = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [dealResponse, contactResponse, companyResponse] = await Promise.all([
        fetch(`/api/crm/deals/${dealId}`, {
          headers: buildCrmHeaders(),
        }),
        crmFetchJson<ListResponse<ContactOption>>('/api/crm/contacts?page=1&pageSize=100'),
        crmFetchJson<ListResponse<CompanyOption>>('/api/crm/companies?page=1&pageSize=100'),
      ]);

      if (dealResponse.status === 404) {
        router.push('/crm/deals');
        return;
      }

      if (!dealResponse.ok) {
        throw new Error('Failed to load deal details');
      }

      const data = (await dealResponse.json()) as DealDetail;
      setDeal(data);
      setContacts(contactResponse.items || []);
      setCompanies(companyResponse.items || []);
      setFormData({
        name: data.name || '',
        amount: data.amount ? String(data.amount) : '',
        currency: data.currency || 'usd',
        stage: data.stage || 'Lead',
        expectedCloseDate: data.expectedCloseDate ? String(data.expectedCloseDate).slice(0, 10) : '',
        contactId: data.contactId || '',
        companyId: data.companyId || '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load deal');
    } finally {
      setLoading(false);
    }
  }, [dealId, router]);

  useEffect(() => {
    void loadDeal();
  }, [loadDeal]);

  const summary = useMemo(() => {
    const activities = deal?.activities || [];
    return {
      activities: activities.length,
      contactLabel: deal?.contact ? `${deal.contact.firstName} ${deal.contact.lastName || ''}`.trim() : 'Unassigned',
      companyLabel: deal?.company?.name || 'Unassigned',
    };
  }, [deal]);

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setSaving(true);
      await crmFetchJson<DealDetail>(`/api/crm/deals/${dealId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: formData.name.trim(),
          amount: Number(formData.amount),
          currency: formData.currency,
          stage: formData.stage,
          expectedCloseDate: formData.expectedCloseDate || undefined,
          contactId: formData.contactId || undefined,
          companyId: formData.companyId || undefined,
        }),
      });

      await loadDeal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update deal');
    } finally {
      setSaving(false);
    }
  };

  const handleAddActivity = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!newActivity.trim()) {
      return;
    }

    try {
      setAddingActivity(true);
      await crmFetchJson('/api/crm/activities', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          dealId,
          type: 'note',
          content: newActivity.trim(),
        }),
      });

      setNewActivity('');
      await loadDeal();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add activity');
    } finally {
      setAddingActivity(false);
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

  if (!deal) {
    return null;
  }

  return (
    <div className="crm-page">
      <main className="dashboard-main crm-page__main">
        <section className="crm-page__hero">
          <div className="crm-page__title-row">
            <div className="crm-page__title-block">
              <p className="crm-panel__eyebrow">CRM / Deals</p>
              <h1>{deal.name}</h1>
              <p className="crm-page__subtitle">
                Edit the stored opportunity, update relationships, and log activity against the same record.
              </p>
            </div>

            <div className="crm-page__actions">
              <Link className="crm-button crm-button--ghost" href="/crm/deals">
                Back to pipeline
              </Link>
              <Link className="crm-button crm-button--ghost" href="/crm/contacts">
                Contacts
              </Link>
              <Link className="crm-button crm-button--ghost" href="/crm/companies">
                Companies
              </Link>
            </div>
          </div>

          <div className="crm-stat-grid">
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Value</span>
              <strong>{formatCurrency(deal.amount, deal.currency)}</strong>
              <p>Current stored deal amount.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Stage</span>
              <strong>{deal.stage}</strong>
              <p>Pipeline status stored for this deal.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Activities</span>
              <strong>{summary.activities}</strong>
              <p>Timeline notes attached to this opportunity.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Close date</span>
              <strong>{deal.expectedCloseDate ? new Date(deal.expectedCloseDate).toLocaleDateString() : '—'}</strong>
              <p>Expected date to close the opportunity.</p>
            </article>
          </div>
        </section>

        <div className="crm-grid crm-grid--wide">
          <section className="crm-panel card">
            <div className="crm-panel__header">
              <div className="crm-stack crm-stack--tight">
                <p className="crm-panel__eyebrow">Deal profile</p>
                <h2>Structured edit form</h2>
                <p className="crm-panel__lead">
                  Keep the opportunity record complete with values, close date, owner relationships, and stage movement in one place.
                </p>
              </div>
            </div>

            <form className="crm-form" onSubmit={handleSave}>
              <div className="crm-form__grid crm-form__grid--three">
                <label className="crm-field">
                  <span>Deal name</span>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(event) => setFormData({ ...formData, name: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Amount</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={formData.amount}
                    onChange={(event) => setFormData({ ...formData, amount: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Currency</span>
                  <select value={formData.currency} onChange={(event) => setFormData({ ...formData, currency: event.target.value })}>
                    {CRM_CURRENCY_OPTIONS.map((currency) => (
                      <option key={currency} value={currency}>
                        {currency.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="crm-field">
                  <span>Stage</span>
                  <select value={formData.stage} onChange={(event) => setFormData({ ...formData, stage: event.target.value })}>
                    {DEAL_STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        {stage}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="crm-field">
                  <span>Expected close date</span>
                  <input
                    type="date"
                    value={formData.expectedCloseDate}
                    onChange={(event) => setFormData({ ...formData, expectedCloseDate: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Contact</span>
                  <select value={formData.contactId} onChange={(event) => setFormData({ ...formData, contactId: event.target.value })}>
                    <option value="">No contact</option>
                    {contacts.map((contact) => (
                      <option key={contact.id} value={contact.id}>
                        {contact.firstName} {contact.lastName || ''} - {contact.email}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="crm-field" style={{ gridColumn: '1 / -1' }}>
                  <span>Company</span>
                  <select value={formData.companyId} onChange={(event) => setFormData({ ...formData, companyId: event.target.value })}>
                    <option value="">No company</option>
                    {companies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}{company.industry ? ` - ${company.industry}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="crm-form__actions">
                <button className="crm-button crm-button--primary" type="submit" disabled={saving}>
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
                <Link className="crm-button crm-button--secondary" href="/crm/deals">
                  Cancel
                </Link>
              </div>
            </form>
          </section>

          <aside className="crm-activity-panel">
            <article className="crm-panel card">
              <div className="crm-panel__header">
                <div>
                  <p className="crm-panel__eyebrow">Linked records</p>
                  <h2>Account context</h2>
                </div>
              </div>

              <div className="crm-meta-grid">
                <div className="crm-meta-card">
                  <span>Contact</span>
                  <strong>{summary.contactLabel}</strong>
                </div>
                <div className="crm-meta-card">
                  <span>Company</span>
                  <strong>{summary.companyLabel}</strong>
                </div>
                <div className="crm-meta-card">
                  <span>Updated</span>
                  <strong>{formatDateTime(deal.updatedAt)}</strong>
                </div>
              </div>

              <div className="crm-form__actions">
                {deal.contact && (
                  <Link className="crm-link" href={`/crm/contacts/${deal.contact.id}`}>
                    Open contact
                  </Link>
                )}
                {deal.company && (
                  <Link className="crm-link" href={`/crm/companies/${deal.company.id}`}>
                    Open company
                  </Link>
                )}
              </div>
            </article>

            <article className="crm-panel card">
              <div className="crm-panel__header">
                <div>
                  <p className="crm-panel__eyebrow">Activity</p>
                  <h2>Timeline notes</h2>
                </div>
              </div>

              <form className="crm-form" onSubmit={handleAddActivity}>
                <label className="crm-field">
                  <span>Add a note</span>
                  <textarea
                    value={newActivity}
                    onChange={(event) => setNewActivity(event.target.value)}
                    placeholder="Capture a call summary, follow-up, or next step..."
                  />
                </label>
                <div className="crm-form__actions">
                  <button className="crm-button crm-button--primary" type="submit" disabled={addingActivity || !newActivity.trim()}>
                    {addingActivity ? 'Saving...' : 'Add note'}
                  </button>
                </div>
              </form>

              <div className="crm-activity-list">
                {(deal.activities || []).map((activity) => (
                  <div key={activity.id} className="crm-activity-item">
                    <div className="crm-activity-item__header">
                      <strong>{activity.type}</strong>
                      <span className="crm-panel__eyebrow">{formatDateTime(activity.createdAt)}</span>
                    </div>
                    <p>{activity.content}</p>
                  </div>
                ))}

                {(deal.activities || []).length === 0 && <div className="crm-empty">No activities logged yet.</div>}
              </div>
            </article>
          </aside>
        </div>
      </main>
    </div>
  );
}
