const fs = require('fs');
let css = fs.readFileSync('src/app/dashboard.css', 'utf8');

// Replace standard variables
css = css.replace(/var\(--card\)/g, 'var(--card-bg)');

// Replace root layout
const oldRoot = `.dashboard-root {
  padding: 2rem;
  max-width: 1200px;
  margin: 0 auto;
  display: grid;
  gap: 1.25rem;
}`;

const newRoot = `.dashboard-root {
  display: flex;
  min-height: 100vh;
  width: 100vw;
  overflow: hidden;
  padding: 0;
  margin: 0;
}

.dashboard-sidebar {
  width: 260px;
  background: var(--sidebar-bg);
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  padding: 1.5rem 1rem;
  transition: background 0.3s ease;
  flex-shrink: 0;
}

.dashboard-main {
  flex: 1;
  overflow-y: auto;
  padding: 2rem;
  background: var(--bg);
  transition: background 0.3s ease;
}

.sidebar-logo {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-weight: 700;
  font-size: 1.25rem;
  color: var(--ink);
  margin-bottom: 2rem;
  padding: 0 0.5rem;
}

.sidebar-logo img {
  width: 32px;
  height: 32px;
  border-radius: 8px;
  object-fit: contain;
}

.sidebar-nav {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  flex: 1;
}

.sidebar-link {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-radius: 10px;
  color: var(--ink);
  font-weight: 500;
  opacity: 0.7;
  transition: all 0.2s ease;
  cursor: pointer;
  background: transparent;
  border: none;
  font-size: 0.95rem;
  text-align: left;
}

.sidebar-link:hover {
  opacity: 1;
  background: var(--line);
}

.sidebar-link.active {
  opacity: 1;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
  border-left: 3px solid var(--accent);
}

.theme-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 0.75rem;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--ink);
  cursor: pointer;
  margin-top: auto;
  transition: all 0.2s ease;
}

.theme-toggle:hover {
  background: var(--line);
}

.dashboard-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 2rem;
  width: 100%;
}

.dashboard-header h1 {
  margin: 0;
  font-size: 1.75rem;
}

.user-profile-btn {
  background: var(--card-bg);
  border: 1px solid var(--line);
  color: var(--ink);
  padding: 0.5rem 1rem;
  border-radius: 12px;
  font-size: 0.9rem;
  cursor: pointer;
}`;

css = css.replace(oldRoot, newRoot);

// Replace generic hero to not interfere (though we won't be using it as heavily)
css = css.replace('background: linear-gradient(135deg, rgba(3, 98, 76, 0.95), rgba(19, 24, 33, 0.95));', 'background: var(--card-bg); border: 1px solid var(--line); backdrop-filter: blur(16px);');

// Add glassmorphism to card
const oldCard = `.card {
  background: var(--card-bg);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 1rem;
  animation: fade-up 420ms ease-out;
}`;

const newCard = `.card {
  background: var(--card-bg);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 1.5rem;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);
  animation: fade-up 420ms ease-out;
  transition: transform 0.2s ease, box-shadow 0.2s ease, background 0.3s ease;
}

[data-theme="dark"] .card {
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.2);
}

.card:hover {
  transform: translateY(-2px);
}`;

css = css.replace(oldCard, newCard);

fs.writeFileSync('src/app/dashboard.css', css);
console.log('Successfully updated dashboard.css');
