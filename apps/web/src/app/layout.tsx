import "./globals.css";
import { ReactNode } from "react";

export const metadata = {
  title: "Dashboard Platform",
  description: "AI + BI SaaS dashboard",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link">Skip to main content</a>
        {children}
      </body>
    </html>
  );
}
