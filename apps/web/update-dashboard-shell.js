const fs = require('fs');
let code = fs.readFileSync('src/components/DashboardShell.tsx', 'utf8');

// Add theme state logic inside DashboardShell
const hookTarget = `export function DashboardShell() {\n  const [salesTrend, setSalesTrend] =`;
const hookReplacement = `export function DashboardShell() {\n  const [theme, setTheme] = useState<"light" | "dark">("light");\n\n  useEffect(() => {\n    const saved = localStorage.getItem("zitboard-theme") as "light" | "dark";\n    if (saved) {\n      setTheme(saved);\n      document.documentElement.setAttribute("data-theme", saved);\n    } else {\n      const isDark = window.matchMedia("(prefers-color-scheme: dark)").matches;\n      setTheme(isDark ? "dark" : "light");\n      document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");\n    }\n  }, []);\n\n  const toggleTheme = () => {\n    const newTheme = theme === "light" ? "dark" : "light";\n    setTheme(newTheme);\n    localStorage.setItem("zitboard-theme", newTheme);\n    document.documentElement.setAttribute("data-theme", newTheme);\n  };\n\n  const [salesTrend, setSalesTrend] =`;

code = code.replace(hookTarget, hookReplacement);

// Replace charts color for now
code = code.replace(/backgroundColor: \["#03624c", "#b64d1a"\]/g, 'backgroundColor: ["var(--accent)", "var(--accent-purple)"]');
code = code.replace(/backgroundColor: \["#03624c", "#87d9c7", "#b64d1a", "#f1b876", "#2f4858", "#8a9a5b"\]/g, 'backgroundColor: ["#14b8a6", "#2dd4bf", "#8b5cf6", "#a855f7", "#0f172a", "#1e293b"]');
code = code.replace(/borderColor: "#03624c"/g, 'borderColor: "var(--accent)"');
code = code.replace(/backgroundColor: "rgba\(3, 98, 76, 0.2\)"/g, 'backgroundColor: "var(--accent-soft)"');
code = code.replace(/borderColor: "#b64d1a"/g, 'borderColor: "var(--accent-purple)"');
code = code.replace(/backgroundColor: "rgba\(182, 77, 26, 0.2\)"/g, 'backgroundColor: "rgba(139, 92, 246, 0.2)"');


// Reconstruct the layout
const layoutTargetStart = `return (\n    <main className="dashboard-root" role="main">`;
const layoutTargetIndex = code.indexOf(layoutTargetStart);
const layoutCode = `return (
    <div className="dashboard-root">
      {/* Sidebar */}
      <aside className="dashboard-sidebar">
        <div className="sidebar-logo">
          <img src="/logo_nobg.jpg" alt="ZitBoard Logo" />
          <span>ZitBoard</span>
        </div>
        
        <nav className="sidebar-nav" aria-label="Dashboard sections">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              className={\`sidebar-link \${activeTab === tab.key ? "active" : ""}\`}
              onClick={() => setActiveTab(tab.key)}
              aria-selected={activeTab === tab.key}
            >
              {tab.label}
            </button>
          ))}
          
          <div style={{ marginTop: "1rem", paddingTop: "1rem", borderTop: "1px solid var(--line)" }}>
            <span style={{ fontSize: "0.8rem", color: "var(--ink)", padding: "0 1rem", opacity: 0.6, marginBottom: "0.5rem", display: "block" }}>
              CRM Modules
            </span>
            {crmLinks.map((link) => (
              <Link key={link.href} href={link.href} className="sidebar-link" style={{ padding: "0.5rem 1rem", opacity: 0.8 }}>
                {link.label}
              </Link>
            ))}
          </div>
        </nav>

        <button className="theme-toggle" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === "light" ? "🌙 Dark Mode" : "☀️ Light Mode"}
        </button>
      </aside>

      {/* Main Content */}
      <main className="dashboard-main" role="main">
        <header className="dashboard-header">
          <h1>{tabs.find(t => t.key === activeTab)?.label}</h1>
          <div style={{ display: "flex", gap: "1rem" }}>
            <Link href={BILLING_ROUTE}>
              <button className="user-profile-btn">Billing</button>
            </Link>
            <button className="user-profile-btn">Profile</button>
          </div>
        </header>

        <div id="main-content">
          {activeTab === "overview" && (
            <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview">
              {loading ? (
                <div className="loading-skeleton" aria-busy="true" aria-label="Loading dashboard data">
                  <div className="skeleton-row">
                    <div className="skeleton-block" style={{ height: "80px" }} />
                    <div className="skeleton-block" style={{ height: "80px" }} />
                    <div className="skeleton-block" style={{ height: "80px" }} />
                  </div>
                  <div className="skeleton-row">
                    <div className="skeleton-block" style={{ height: "200px" }} />
                    <div className="skeleton-block" style={{ height: "200px" }} />
                  </div>
                </div>
              ) : error ? (
                <section className="card error-card" role="alert">
                  <h2>Dashboard Error</h2>
                  <p>{error}</p>
                  <button onClick={() => window.location.reload()}>Retry</button>
                </section>
              ) : (
                <>
                  <section className="metrics-grid" aria-label="Key metrics">
                    <article className="card metric-card">
                      <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", opacity: 0.8 }}>Total Leads</h3>
                      <strong style={{ fontSize: "2rem", color: "var(--accent)" }}>{salesTrend?.totalLeads ?? 0}</strong>
                    </article>
                    <article className="card metric-card">
                      <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", opacity: 0.8 }}>Total Applicants</h3>
                      <strong style={{ fontSize: "2rem", color: "var(--accent-purple)" }}>{hiringFunnel?.totalApplicants ?? 0}</strong>
                    </article>
                    <article className="card metric-card">
                      <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9rem", opacity: 0.8 }}>Top Lead Signals</h3>
                      <strong style={{ fontSize: "2rem" }}>{recommendations?.topLeads?.length ?? 0}</strong>
                    </article>
                  </section>

                  <section className="chart-grid" aria-label="Charts" style={{ marginTop: "1.25rem" }}>
                    <article className="card">
                      <h3 style={{ margin: "0 0 1rem", fontSize: "1rem" }}>Sales Value Trend</h3>
                      {salesTrend?.pipelineValue === 0 && salesTrend?.wonValue === 0 ? (
                        <p className="empty-state">No sales data available yet. Ingest leads to see trends.</p>
                      ) : (
                        <Bar data={salesData} options={{ plugins: { legend: { position: "bottom" as const } } }} />
                      )}
                    </article>
                    <article className="card">
                      <h3 style={{ margin: "0 0 1rem", fontSize: "1rem" }}>Hiring Funnel</h3>
                      {Object.keys(hiringFunnel?.stageCounts ?? {}).length === 0 ? (
                        <p className="empty-state">No applicant data yet. Sync hiring data to see the funnel.</p>
                      ) : (
                        <Doughnut data={funnelData} options={{ plugins: { legend: { position: "bottom" as const } } }} />
                      )}
                    </article>
                    <article className="card">
                      <h3 style={{ margin: "0 0 1rem", fontSize: "1rem" }}>Performance Snapshot</h3>
                      <Line
                        data={{
                          labels: ["W1", "W2", "W3", "W4"],
                          datasets: [
                            {
                              label: "Lead Quality",
                              data: [48, 58, 72, 79],
                              borderColor: "var(--accent)",
                              backgroundColor: "var(--accent-soft)",
                            },
                            {
                              label: "Applicant Fit",
                              data: [42, 51, 60, 74],
                              borderColor: "var(--accent-purple)",
                              backgroundColor: "rgba(139, 92, 246, 0.2)",
                            },
                          ],
                        }}
                      />
                    </article>
                  </section>

                  <section className="insight-grid" aria-label="AI recommendations and tasks" style={{ marginTop: "1.25rem" }}>
                    <article className="card">
                      <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>AI: Top Leads</h3>
                      {recommendations?.models?.leads && (
                        <p style={{ fontSize: "0.8rem", color: "var(--ink)", opacity: 0.6, marginTop: 0 }}>Model: {recommendations.models.leads}</p>
                      )}
                      {(recommendations?.topLeads ?? []).length === 0 ? (
                        <p className="empty-state">No AI recommendations available.</p>
                      ) : (
                        <ul aria-label="Top lead recommendations" style={{ paddingLeft: "1.25rem", color: "var(--ink)", opacity: 0.8 }}>
                          {(recommendations?.topLeads ?? []).map((lead: any) => (
                            <li key={lead.id} style={{ marginBottom: "0.5rem" }}>{lead.id}: {Number(lead.score).toFixed(2)} ({lead.reason})</li>
                          ))}
                        </ul>
                      )}
                    </article>
                    <article className="card">
                      <h3 style={{ margin: "0 0 0.5rem", fontSize: "1rem" }}>AI: Top Applicants</h3>
                      {recommendations?.models?.applicants && (
                        <p style={{ fontSize: "0.8rem", color: "var(--ink)", opacity: 0.6, marginTop: 0 }}>Model: {recommendations.models.applicants}</p>
                      )}
                      {(recommendations?.topApplicants ?? []).length === 0 ? (
                        <p className="empty-state">No applicant recommendations available.</p>
                      ) : (
                        <ul aria-label="Top applicant recommendations" style={{ paddingLeft: "1.25rem", color: "var(--ink)", opacity: 0.8 }}>
                          {(recommendations?.topApplicants ?? []).map((applicant: any) => (
                            <li key={applicant.id} style={{ marginBottom: "0.5rem" }}>{applicant.id}: {Number(applicant.score).toFixed(2)} ({applicant.reason})</li>
                          ))}
                        </ul>
                      )}
                    </article>
                    <TaskList />
                  </section>
                </>
              )}
            </div>
          )}

          {activeTab === "analytics" && (
            <div role="tabpanel" id="panel-analytics" aria-labelledby="tab-analytics">
              <AdvancedAnalytics />
            </div>
          )}

          {activeTab === "plugins" && (
            <div role="tabpanel" id="panel-plugins" aria-labelledby="tab-plugins">
              <PluginSetup />
            </div>
          )}

          {activeTab === "organization" && (
            <div role="tabpanel" id="panel-organization" aria-labelledby="tab-organization">
              <OrganizationManager />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
`;

code = code.substring(0, layoutTargetIndex) + layoutCode;

fs.writeFileSync('src/components/DashboardShell.tsx', code);
console.log('Successfully updated DashboardShell.tsx');
