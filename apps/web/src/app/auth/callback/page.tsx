"use client";

import { useEffect } from "react";
import { saveTokens } from "../../../lib/auth";

export default function AuthCallbackPage() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const accessToken = params.get("accessToken");
    const refreshToken = params.get("refreshToken");
    const returnTo = params.get("returnTo") || "/";

    if (accessToken && refreshToken) {
      saveTokens(accessToken, refreshToken);
      window.location.replace(returnTo);
      return;
    }

    window.location.replace("/");
  }, []);

  return <p style={{ padding: "2rem" }}>Completing sign-in...</p>;
}
