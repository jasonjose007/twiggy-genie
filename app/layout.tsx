import type { Metadata } from "next";
import SiteNav from "@/components/SiteNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — thoughtful food ordering",
  description: "A profile-aware, simulated multi-restaurant food ordering demo.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <SiteNav />
        <main className="site-main">{children}</main>
        <footer className="site-footer">
          <div className="content-width">
            <p>Demo only. Orders are simulated; no restaurant or delivery service is contacted.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
