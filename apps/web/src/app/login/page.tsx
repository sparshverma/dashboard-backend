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
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      minHeight: "100vh",
      fontFamily: "'Space Grotesk', -apple-system, BlinkMacSystemFont, sans-serif",
      backgroundColor: "#0d0e12",
      color: "#f8fafc",
      padding: "2rem"
    }}>
      <div style={{
        padding: "3rem",
        borderRadius: "24px",
        background: "rgba(30, 41, 59, 0.4)",
        border: "1px solid rgba(248, 250, 252, 0.05)",
        boxShadow: "0 20px 40px rgba(0, 0, 0, 0.4)",
        backdropFilter: "blur(12px)",
        textAlign: "center",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        maxWidth: "400px",
        width: "100%"
      }}>
        {/* Animated Spin Loader */}
        <div className="spin" style={{
          width: "48px",
          height: "48px",
          border: "4px solid rgba(45, 212, 191, 0.1)",
          borderTop: "4px solid #2dd4bf",
          borderRadius: "50%",
          marginBottom: "1.5rem"
        }} />
        <h2 style={{ fontSize: "1.5rem", fontWeight: "600", marginBottom: "0.5rem", color: "#f8fafc" }}>
          Redirecting to ZitBoard
        </h2>
        <p style={{ color: "#94a3b8", fontSize: "0.95rem" }}>
          Taking you to the login page...
        </p>
      </div>
    </div>
  );
}
