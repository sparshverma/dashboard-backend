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
      <div className="onboarding-fluid-bg" aria-hidden="true">
        <video
          key={theme}
          className="onboarding-background-video"
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
        >
          <source src={theme === "dark" ? "/bga_dark.mp4" : "/bga_light.mp4"} type="video/mp4" />
        </video>
        <div className="onboarding-background-scrim" />
      </div>

      <header className="onboarding-topbar">
        <Link href="/" className="onboarding-brand" aria-label="Go to landing page">
          <img src="/logo_nobg.jpg" alt="ZitBoard logo" />
          <span>ZitBoard</span>
        </Link>

        <button
          type="button"
          className="onboarding-theme-toggle"
          onClick={toggleTheme}
          aria-label="Toggle theme"
        >
          {theme === "light" ? "Dark mode" : "Light mode"}
        </button>
      </header>

      <main className="onboarding-stage" id="main-content">
        {children}
      </main>
    </div>
  );
}
