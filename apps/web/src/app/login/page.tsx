"use client";

import { useEffect } from "react";

export default function LoginPageRedirect() {
  useEffect(() => {
    const landingUrl = process.env.NEXT_PUBLIC_LANDING_URL || "https://www.zitboard.dev";
    const searchParams = typeof window !== "undefined" ? window.location.search : "";
    window.location.replace(`${landingUrl}/login.html${searchParams}`);
  }, []);

  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      minHeight: "100vh",
      fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      backgroundColor: "#0d0e12",
      color: "#94a3b8"
    }}>
      <p>Redirecting to login...</p>
    </div>
  );
}
