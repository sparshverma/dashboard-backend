'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  CRM_CURRENCY_OPTIONS,
  DEAL_STAGES,
  crmFetchJson,
  formatCurrency,
  formatDate,
} from '../crm-utils';

type DealRecord = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  stage: string;
  expectedCloseDate?: string | null;
  contactId?: string | null;
  companyId?: string | null;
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
  createdAt?: string;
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

const INITIAL_FORM = {
  name: '',
  amount: '',
  currency: 'usd',
  stage: 'Lead',
  expectedCloseDate: '',
  contactId: '',
  companyId: '',
};

export default function DealsPage() {
  const router = useRouter();
  const [deals, setDeals] = useState<DealRecord[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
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

      const [dealResponse, contactResponse, companyResponse] = await Promise.all([
        crmFetchJson<ListResponse<DealRecord>>('/api/crm/deals?page=1&pageSize=100'),
        crmFetchJson<ListResponse<ContactOption>>('/api/crm/contacts?page=1&pageSize=100'),
        crmFetchJson<ListResponse<CompanyOption>>('/api/crm/companies?page=1&pageSize=100'),
      ]);

      setDeals(dealResponse.items || []);
      setContacts(contactResponse.items || []);
      setCompanies(companyResponse.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load deals');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPageData();
  }, [loadPageData]);

  const filteredDeals = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      return deals;
    }

    return deals.filter((deal) => {
      const contactName = `${deal.contact?.firstName || ''} ${deal.contact?.lastName || ''}`.trim();
      const companyName = deal.company?.name || '';
      return [deal.name, deal.stage, contactName, companyName, deal.currency].join(' ').toLowerCase().includes(query);
    });
  }, [deals, search]);

  const pipelineStats = useMemo(() => {
    const value = filteredDeals.reduce((sum, deal) => sum + (Number.isFinite(deal.amount) ? deal.amount : 0), 0);
    const won = filteredDeals.filter((deal) => deal.stage === 'Won');
    const open = filteredDeals.filter((deal) => !['Won', 'Lost'].includes(deal.stage));
    return {
      totalDeals: filteredDeals.length,
      pipelineValue: value,
      wonValue: won.reduce((sum, deal) => sum + deal.amount, 0),
      openDeals: open.length,
    };
  }, [filteredDeals]);

  const dealsByStage = useMemo(
    () =>
      DEAL_STAGES.reduce<Record<string, DealRecord[]>>((acc, stage) => {
        acc[stage] = filteredDeals.filter((deal) => deal.stage === stage);
        return acc;
      }, {}),
    [filteredDeals],
  );

  const recentDeals = useMemo(
    () => [...filteredDeals].sort((left, right) => Number(new Date(right.createdAt || 0)) - Number(new Date(left.createdAt || 0))).slice(0, 5),
    [filteredDeals],
  );

  const handleCreateDeal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    try {
      setSaving(true);
      await crmFetchJson<DealRecord>('/api/crm/deals', {
        method: 'POST',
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

      setFormData(INITIAL_FORM);
      setShowForm(false);
      await loadPageData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create deal');
    } finally {
      setSaving(false);
    }
  };

  const handleStageDrop = async (dealId: string, newStage: string) => {
    try {
      await crmFetchJson<DealRecord>(`/api/crm/deals/${dealId}/stage`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ stage: newStage }),
      });

      await loadPageData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update deal stage');
    }
  };

  return (
    <div className="crm-page">
      <main className="dashboard-main crm-page__main">
        <section className="crm-page__hero">
          <div className="crm-page__title-row">
            <div className="crm-page__title-block">
              <p className="crm-panel__eyebrow">CRM / Deals</p>
              <h1>Pipeline control for every opportunity.</h1>
              <p className="crm-page__subtitle">
                Track deal value, close dates, and stage movement in a board that stays readable on desktop and compact enough for web view.
              </p>
            </div>

            <div className="crm-page__actions">
              <button className="crm-button crm-button--secondary" type="button" onClick={() => setShowForm((current) => !current)}>
                {showForm ? 'Hide form' : 'Add deal'}
              </button>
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
              <span className="crm-panel__eyebrow">Total deals</span>
              <strong>{pipelineStats.totalDeals}</strong>
              <p>Opportunities in the current filtered view.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Pipeline value</span>
              <strong>{formatCurrency(pipelineStats.pipelineValue)}</strong>
              <p>Combined value across every visible stage.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Open deals</span>
              <strong>{pipelineStats.openDeals}</strong>
              <p>Deals still progressing toward close.</p>
            </article>
            <article className="card crm-stat-card">
              <span className="crm-panel__eyebrow">Won value</span>
              <strong>{formatCurrency(pipelineStats.wonValue)}</strong>
              <p>Closed revenue from the filtered pipeline.</p>
            </article>
          </div>
        </section>

        {error && <div className="crm-empty" role="alert">{error}</div>}

        <div className="crm-grid crm-grid--wide">
          <section className="crm-panel card">
            <div className="crm-panel__header">
              <div className="crm-stack crm-stack--tight">
                <p className="crm-panel__eyebrow">Pipeline board</p>
                <h2>Move deals through the funnel.</h2>
                <p className="crm-panel__lead">
                  Drag a card into another stage or open the detail view to review the stored record, related company, and primary contact.
                </p>
              </div>

              <label className="crm-field" style={{ minWidth: '240px' }}>
                <span className="crm-panel__eyebrow">Search</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search deals, contacts, companies"
                />
              </label>
            </div>

            {showForm && (
              <form className="crm-form" onSubmit={handleCreateDeal}>
                <div className="crm-form__grid crm-form__grid--three">
                  <label className="crm-field">
                    <span>Deal name</span>
                    <input
                      type="text"
                      required
                      value={formData.name}
                      onChange={(event) => setFormData({ ...formData, name: event.target.value })}
                      placeholder="Acme expansion"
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
                      placeholder="25000"
                    />
                  </label>
                  <label className="crm-field">
                    <span>Currency</span>
                    <select
                      value={formData.currency}
                      onChange={(event) => setFormData({ ...formData, currency: event.target.value })}
                    >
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
                    <span>Expected close</span>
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
                    {saving ? 'Saving...' : 'Create deal'}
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
              <div className="crm-board">
                {DEAL_STAGES.map((stage) => {
                  const stageDeals = dealsByStage[stage] || [];
                  return (
                    <section
                      key={stage}
                      className="crm-board__column"
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        const dealId = event.dataTransfer.getData('text/plain');
                        if (dealId) {
                          void handleStageDrop(dealId, stage);
                        }
                      }}
                    >
                      <div className="crm-panel__header">
                        <div>
                          <h3>{stage}</h3>
                          <p>{stageDeals.length} deal{stageDeals.length === 1 ? '' : 's'}</p>
                        </div>
                        <span className="crm-badge crm-badge--muted">{stageDeals.length}</span>
                      </div>

                      <div className="crm-board__cards">
                        {stageDeals.map((deal) => (
                          <button
                            key={deal.id}
                            type="button"
                            draggable
                            onDragStart={(event) => event.dataTransfer.setData('text/plain', deal.id)}
                            onClick={() => router.push(`/crm/deals/${deal.id}`)}
                            className="crm-board__card"
                          >
                            <span className="crm-board__card-title">{deal.name}</span>
                            <span className="crm-board__card-subtitle">{formatCurrency(deal.amount, deal.currency)}</span>
                            <span className="crm-board__card-subtitle">Close {formatDate(deal.expectedCloseDate)}</span>
                            {deal.contact && (
                              <span className="crm-board__card-subtitle">
                                {deal.contact.firstName} {deal.contact.lastName || ''}
                              </span>
                            )}
                          </button>
                        ))}

                        {stageDeals.length === 0 && <div className="crm-empty">No deals in this stage.</div>}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </section>

          <aside className="crm-panel card">
            <div className="crm-panel__header">
              <div>
                <p className="crm-panel__eyebrow">Recent deals</p>
                <h2>Structured at a glance.</h2>
              </div>
            </div>

            <div className="crm-list">
              {recentDeals.map((deal) => (
                <article key={deal.id} className="crm-list__item">
                  <div className="crm-list__item-header">
                    <div className="crm-list__meta">
                      <strong>{deal.name}</strong>
                      <span>{formatCurrency(deal.amount, deal.currency)} · {deal.stage}</span>
                    </div>
                    <span className="crm-badge">{deal.stage}</span>
                  </div>

                  <div className="crm-meta-grid">
                    <div className="crm-meta-card">
                      <span>Close date</span>
                      <strong>{formatDate(deal.expectedCloseDate)}</strong>
                    </div>
                    <div className="crm-meta-card">
                      <span>Contact</span>
                      <strong>{deal.contact ? `${deal.contact.firstName} ${deal.contact.lastName || ''}`.trim() : 'Unassigned'}</strong>
                    </div>
                  </div>

                  <Link className="crm-link" href={`/crm/deals/${deal.id}`}>
                    View deal details
                  </Link>
                </article>
              ))}

              {recentDeals.length === 0 && <div className="crm-empty">No deals match the current search.</div>}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
