"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiRequest } from "./api";

export default function SiteNav() {
  const [signedIn, setSignedIn] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [navError, setNavError] = useState("");
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth/session", { credentials: "same-origin", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`Session check failed (HTTP ${response.status})`);
        const result: unknown = await response.json();
        if (typeof result !== "object" || result === null || !("authenticated" in result)
          || typeof result.authenticated !== "boolean") {
          throw new Error("Session check returned an invalid response");
        }
        setSignedIn(result.authenticated);
      })
      .catch(error => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setNavError(error instanceof Error ? error.message : "Could not check sign-in status");
      });
    return () => controller.abort();
  }, [pathname]);

  async function signOut() {
    setLoggingOut(true);
    try {
      await apiRequest("/api/auth/logout", { method: "POST" });
      setSignedIn(false);
      router.push("/");
      router.refresh();
    } catch (error) {
      setNavError(error instanceof Error ? error.message : "Could not sign out");
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <header className="site-header">
      <div className="nav-wrap">
        <Link className="brand" href="/" aria-label="Twiggy Genie home">
          <span className="brand-mark" aria-hidden="true">T</span>
          <span>Twiggy Genie</span>
        </Link>
        <nav className="site-nav" aria-label="Main navigation">
          {signedIn ? (
            <>
              <Link className={pathname === "/chat" ? "nav-link active" : "nav-link"} href="/chat">Order chat</Link>
              <Link className={pathname === "/profile" ? "nav-link active" : "nav-link"} href="/profile">Profile</Link>
              <Link className={pathname === "/orders" ? "nav-link active" : "nav-link"} href="/orders">Orders</Link>
              <button className="nav-link nav-button" type="button" onClick={signOut} disabled={loggingOut}>
                {loggingOut ? "Signing out…" : "Sign out"}
              </button>
            </>
          ) : (
            <Link className="button button-small" href="/login">Sign in</Link>
          )}
        </nav>
      </div>
      {navError && <p className="nav-error" role="status">{navError}</p>}
    </header>
  );
}
