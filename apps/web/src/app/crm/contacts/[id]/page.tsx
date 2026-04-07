'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { buildCrmHeaders, crmFetchJson, formatDateTime, formatCurrency } from '../../crm-utils';

type CompanyOption = {
  id: string;
  name: string;
  industry?: string | null;
};

type ContactDetail = {
  id: string;
  firstName: string;
  lastName?: string | null;
  email: string;
  phone?: string | null;
  jobTitle?: string | null;
  companyId?: string | null;
  createdAt?: string;
  updatedAt?: string;
  company?: {
    id: string;
    name: string;
    industry?: string | null;
    website?: string | null;
    annualRevenue?: number | null;
  } | null;
  activities?: Array<{
    id: string;
    type: string;
    content: string;
    createdAt: string;
  }>;
  deals?: Array<{
    id: string;
    name: string;
    amount: number;
    currency: string;
    stage: string;
    expectedCloseDate?: string | null;
    company?: {
      id: string;
      name: string;
    } | null;
  }>;
};

type ListResponse<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

export default function ContactDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const contactId = params.id;

  const [contact, setContact] = useState<ContactDetail | null>(null);
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    jobTitle: '',
    companyId: '',
  });

  const loadContact = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [contactResponse, companyResponse] = await Promise.all([
        fetch(`/api/crm/contacts/${contactId}`, {
          headers: buildCrmHeaders(),
        }),
        crmFetchJson<ListResponse<CompanyOption>>('/api/crm/companies?page=1&pageSize=100'),
      ]);

      if (contactResponse.status === 404) {
        router.push('/crm/contacts');
        return;
      }

      if (!contactResponse.ok) {
        throw new Error('Failed to load contact');
      }

      const data = (await contactResponse.json()) as ContactDetail;
      setContact(data);
      setCompanies(companyResponse.items || []);
      setFormData({
        firstName: data.firstName || '',
        lastName: data.lastName || '',
        email: data.email || '',
        phone: data.phone || '',
        jobTitle: data.jobTitle || '',
        companyId: data.companyId || '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load contact');
    } finally {
      setLoading(false);
    }
  }, [contactId, router]);

  useEffect(() => {
    void loadContact();
  }, [loadContact]);

  const contactName = useMemo(() => {
    if (!contact) {
      return 'Contact';
    }

    return `${contact.firstName} ${contact.lastName || ''}`.trim();
  }, [contact]);

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setSaving(true);
      await crmFetchJson<ContactDetail>(`/api/crm/contacts/${contactId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          firstName: formData.firstName.trim(),
          lastName: formData.lastName.trim() || undefined,
          email: formData.email.trim(),
          phone: formData.phone.trim() || undefined,
          jobTitle: formData.jobTitle.trim() || undefined,
          companyId: formData.companyId || undefined,
        }),
      });

      await loadContact();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update contact');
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

  if (!contact) {
    return null;
  }

  return (
    <div className="crm-page">
      <main className="dashboard-main crm-page__main">
        <section className="crm-page__hero">
          <div className="crm-page__title-row">
            <div className="crm-page__title-block">
              <p className="crm-panel__eyebrow">CRM / Contacts</p>
              <h1>{contactName}</h1>
              <p className="crm-page__subtitle">
                Edit the stored contact record, review the linked company, and inspect any deals or timeline activity associated with this person.
              </p>
            </div>

            <div className="crm-page__actions">
              <Link className="crm-button crm-button--ghost" href="/crm/contacts">
                Back to contacts
              </Link>
              <Link className="crm-button crm-button--ghost" href="/crm/deals">
                Deals
              </Link>
            </div>
          </div>

          <div className="crm-stat-grid">
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Company</span>
              <strong>{contact.company?.name || 'Unassigned'}</strong>
              <p>{contact.company?.industry || 'No company link on the record.'}</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Deals</span>
              <strong>{contact.deals?.length || 0}</strong>
              <p>Associated opportunities captured in the CRM.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Activities</span>
              <strong>{contact.activities?.length || 0}</strong>
              <p>Logged interactions and timeline notes.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Updated</span>
              <strong>{formatDateTime(contact.updatedAt)}</strong>
              <p>Latest stored change for this record.</p>
            </article>
          </div>
        </section>

        <div className="crm-grid crm-grid--wide">
          <section className="crm-panel card">
            <div className="crm-panel__header">
              <div className="crm-stack crm-stack--tight">
                <p className="crm-panel__eyebrow">Contact profile</p>
                <h2>Structured fields</h2>
                <p className="crm-panel__lead">Keep every captured attribute in one place so the record stays easy to scan and easy to update.</p>
              </div>
            </div>

            <form className="crm-form" onSubmit={handleSave}>
              <div className="crm-form__grid crm-form__grid--three">
                <label className="crm-field">
                  <span>First name</span>
                  <input
                    type="text"
                    required
                    value={formData.firstName}
                    onChange={(event) => setFormData({ ...formData, firstName: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Last name</span>
                  <input
                    type="text"
                    value={formData.lastName}
                    onChange={(event) => setFormData({ ...formData, lastName: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Email</span>
                  <input
                    type="email"
                    required
                    value={formData.email}
                    onChange={(event) => setFormData({ ...formData, email: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Phone</span>
                  <input
                    type="tel"
                    value={formData.phone}
                    onChange={(event) => setFormData({ ...formData, phone: event.target.value })}
                  />
                </label>
                <label className="crm-field">
                  <span>Job title</span>
                  <input
                    type="text"
                    value={formData.jobTitle}
                    onChange={(event) => setFormData({ ...formData, jobTitle: event.target.value })}
                  />
                </label>
                <label className="crm-field">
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
                <Link className="crm-button crm-button--secondary" href="/crm/contacts">
                  Cancel
                </Link>
              </div>
            </form>
          </section>

          <aside className="crm-activity-panel">
            <article className="crm-panel card">
              <div className="crm-panel__header">
                <div>
                  <p className="crm-panel__eyebrow">Account context</p>
                  <h2>Related company</h2>
                </div>
              </div>

              {contact.company ? (
                <div className="crm-meta-grid">
                  <div className="crm-meta-card">
                    <span>Name</span>
                    <strong>{contact.company.name}</strong>
                  </div>
                  <div className="crm-meta-card">
                    <span>Industry</span>
                    <strong>{contact.company.industry || '—'}</strong>
                  </div>
                  <div className="crm-meta-card">
                    <span>Revenue</span>
                    <strong>{contact.company.annualRevenue ? formatCurrency(contact.company.annualRevenue) : '—'}</strong>
                  </div>
                </div>
              ) : (
                <div className="crm-empty">No company is linked to this contact.</div>
              )}
            </article>

            <article className="crm-panel card">
              <div className="crm-panel__header">
                <div>
                  <p className="crm-panel__eyebrow">Timeline</p>
                  <h2>Recent activities</h2>
                </div>
              </div>

              <div className="crm-activity-list">
                {(contact.activities || []).map((activity) => (
                  <div key={activity.id} className="crm-activity-item">
                    <div className="crm-activity-item__header">
                      <strong>{activity.type}</strong>
                      <span className="crm-panel__eyebrow">{formatDateTime(activity.createdAt)}</span>
                    </div>
                    <p>{activity.content}</p>
                  </div>
                ))}

                {(contact.activities || []).length === 0 && <div className="crm-empty">No activity has been logged for this contact yet.</div>}
              </div>
            </article>

            <article className="crm-panel card">
              <div className="crm-panel__header">
                <div>
                  <p className="crm-panel__eyebrow">Deals</p>
                  <h2>Linked opportunities</h2>
                </div>
              </div>

              <div className="crm-list">
                {(contact.deals || []).map((deal) => (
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

                {(contact.deals || []).length === 0 && <div className="crm-empty">No linked deals found.</div>}
              </div>
            </article>
          </aside>
        </div>
      </main>
    </div>
  );
}
