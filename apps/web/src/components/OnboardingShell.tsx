"use client";

import { ReactNode, useEffect, useState } from "react";
import Link from "next/link";

const THEME_KEY = "zitboard-theme";

type Theme = "light" | "dark";

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
}

export function OnboardingShell({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    const saved = localStorage.getItem(THEME_KEY) as Theme | null;
    const initial = saved || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    setTheme(initial);
    applyTheme(initial);
  }, []);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  }

  return (
    <div className="onboarding-shell-root">
      <div className="onboarding-bg" aria-hidden="true">
        <div className="onboarding-corner onboarding-corner--teal" />
        <div className="onboarding-corner onboarding-corner--purple" />
        <div className="onboarding-ring onboarding-ring--one" />
        <div className="onboarding-ring onboarding-ring--two" />
        <div className="onboarding-ring onboarding-ring--three" />
      </div>

      <header className="onboarding-topbar">
        <Link href="/" className="onboarding-brand" aria-label="Go to landing page">
          <img src="/logo_nobg.jpg" alt="ZitBoard logo" />
          <span>ZitBoard</span>
        </Link>

        <button type="button" className="onboarding-theme-toggle" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === "light" ? "Dark mode" : "Light mode"}
        </button>
      </header>

      <main className="onboarding-stage" id="main-content">
        {children}
      </main>
    </div>
  );
}
