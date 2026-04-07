'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { crmFetchJson, formatDate } from '../crm-utils';

type ContactRecord = {
  id: string;
  firstName: string;
  lastName?: string | null;
  email: string;
  phone?: string | null;
  jobTitle?: string | null;
  companyId?: string | null;
  createdAt?: string;
  company?: {
    id: string;
    name: string;
    industry?: string | null;
  } | null;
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

const INITIAL_FORM = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  jobTitle: '',
  companyId: '',
};

export default function ContactsPage() {
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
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

      const [contactResponse, companyResponse] = await Promise.all([
        crmFetchJson<ListResponse<ContactRecord>>('/api/crm/contacts?page=1&pageSize=100'),
        crmFetchJson<ListResponse<CompanyOption>>('/api/crm/companies?page=1&pageSize=100'),
      ]);

      setContacts(contactResponse.items || []);
      setCompanies(companyResponse.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load contacts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPageData();
  }, [loadPageData]);

  const filteredContacts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return contacts;
    }

    return contacts.filter((contact) => {
      const companyName = contact.company?.name || '';
      return [contact.firstName, contact.lastName || '', contact.email, contact.phone || '', contact.jobTitle || '', companyName]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [contacts, search]);

  const summary = useMemo(() => {
    const withCompany = filteredContacts.filter((contact) => Boolean(contact.companyId)).length;
    return {
      total: filteredContacts.length,
      withCompany,
      withoutCompany: filteredContacts.length - withCompany,
    };
  }, [filteredContacts]);

  const recentContacts = useMemo(
    () => [...filteredContacts].sort((left, right) => Number(new Date(right.createdAt || 0)) - Number(new Date(left.createdAt || 0))).slice(0, 4),
    [filteredContacts],
  );

  const handleCreateContact = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setSaving(true);
      await crmFetchJson<ContactRecord>('/api/crm/contacts', {
        method: 'POST',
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

      setFormData(INITIAL_FORM);
      setShowForm(false);
      await loadPageData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create contact');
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
              <p className="crm-panel__eyebrow">CRM / Contacts</p>
              <h1>People records with structured context.</h1>
              <p className="crm-page__subtitle">
                Store names, jobs, contact methods, and account links in a layout that stays clear on larger screens and readable in web view.
              </p>
            </div>

            <div className="crm-page__actions">
              <button className="crm-button crm-button--secondary" type="button" onClick={() => setShowForm((current) => !current)}>
                {showForm ? 'Hide form' : 'Add contact'}
              </button>
              <Link className="crm-button crm-button--ghost" href="/crm/deals">
                Deals
              </Link>
              <Link className="crm-button crm-button--ghost" href="/crm/companies">
                Companies
              </Link>
            </div>
          </div>

          <div className="crm-stat-grid">
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Total contacts</span>
              <strong>{summary.total}</strong>
              <p>Visible records in the current filter set.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Linked contacts</span>
              <strong>{summary.withCompany}</strong>
              <p>Contacts associated with a company record.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Unassigned</span>
              <strong>{summary.withoutCompany}</strong>
              <p>Contacts that still need a company link.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Available companies</span>
              <strong>{companies.length}</strong>
              <p>Companies ready to attach during capture.</p>
            </article>
          </div>
        </section>

        {error && <div className="crm-empty" role="alert">{error}</div>}

        <div className="crm-grid">
          <section className="crm-panel card">
            <div className="crm-panel__header">
              <div className="crm-stack crm-stack--tight">
                <p className="crm-panel__eyebrow">Contact list</p>
                <h2>Search and open stored records.</h2>
                <p className="crm-panel__lead">
                  Each contact card links to the dedicated detail route so you can inspect history, company membership, and deal associations.
                </p>
              </div>

              <label className="crm-field" style={{ minWidth: '240px' }}>
                <span className="crm-panel__eyebrow">Search</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search names, email, or company"
                />
              </label>
            </div>

            {showForm && (
              <form className="crm-form" onSubmit={handleCreateContact}>
                <div className="crm-form__grid crm-form__grid--three">
                  <label className="crm-field">
                    <span>First name</span>
                    <input
                      type="text"
                      required
                      value={formData.firstName}
                      onChange={(event) => setFormData({ ...formData, firstName: event.target.value })}
                      placeholder="Jane"
                    />
                  </label>
                  <label className="crm-field">
                    <span>Last name</span>
                    <input
                      type="text"
                      value={formData.lastName}
                      onChange={(event) => setFormData({ ...formData, lastName: event.target.value })}
                      placeholder="Doe"
                    />
                  </label>
                  <label className="crm-field">
                    <span>Email</span>
                    <input
                      type="email"
                      required
                      value={formData.email}
                      onChange={(event) => setFormData({ ...formData, email: event.target.value })}
                      placeholder="jane@company.com"
                    />
                  </label>
                  <label className="crm-field">
                    <span>Phone</span>
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={(event) => setFormData({ ...formData, phone: event.target.value })}
                      placeholder="(555) 123-4567"
                    />
                  </label>
                  <label className="crm-field">
                    <span>Job title</span>
                    <input
                      type="text"
                      value={formData.jobTitle}
                      onChange={(event) => setFormData({ ...formData, jobTitle: event.target.value })}
                      placeholder="Head of Growth"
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
                    {saving ? 'Saving...' : 'Create contact'}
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
                      <th>Name</th>
                      <th>Company</th>
                      <th>Email</th>
                      <th>Phone</th>
                      <th>Job title</th>
                      <th>Created</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredContacts.map((contact) => (
                      <tr key={contact.id}>
                        <td>
                          <strong>{contact.firstName} {contact.lastName || ''}</strong>
                        </td>
                        <td>
                          <div className="crm-stack crm-stack--tight">
                            <span>{contact.company?.name || 'Unassigned'}</span>
                            {contact.company?.industry && <span className="crm-panel__eyebrow">{contact.company.industry}</span>}
                          </div>
                        </td>
                        <td>{contact.email}</td>
                        <td>{contact.phone || '—'}</td>
                        <td>{contact.jobTitle || '—'}</td>
                        <td>{formatDate(contact.createdAt)}</td>
                        <td>
                          <Link className="crm-link" href={`/crm/contacts/${contact.id}`}>
                            View
                          </Link>
                        </td>
                      </tr>
                    ))}
                    {filteredContacts.length === 0 && (
                      <tr>
                        <td colSpan={7}>
                          <div className="crm-empty">No contacts match the current search.</div>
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
                <p className="crm-panel__eyebrow">Recent captures</p>
                <h2>Structured entries ready to open.</h2>
              </div>
            </div>

            <div className="crm-list">
              {recentContacts.map((contact) => (
                <article key={contact.id} className="crm-list__item">
                  <div className="crm-list__item-header">
                    <div className="crm-list__meta">
                      <strong>{contact.firstName} {contact.lastName || ''}</strong>
                      <span>{contact.email}</span>
                    </div>
                    <span className="crm-badge crm-badge--violet">{contact.company?.name || 'No company'}</span>
                  </div>

                  <div className="crm-meta-grid">
                    <div className="crm-meta-card">
                      <span>Job title</span>
                      <strong>{contact.jobTitle || 'Not captured'}</strong>
                    </div>
                    <div className="crm-meta-card">
                      <span>Phone</span>
                      <strong>{contact.phone || 'Not captured'}</strong>
                    </div>
                  </div>

                  <Link className="crm-link" href={`/crm/contacts/${contact.id}`}>
                    View contact details
                  </Link>
                </article>
              ))}

              {recentContacts.length === 0 && <div className="crm-empty">No contacts available yet.</div>}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
