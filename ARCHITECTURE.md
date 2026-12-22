# Architecture

## Request flow

```text
Browser ── cookie-authenticated API ──┐
                                     ├── cart/order/profile services ── Neon Postgres
MCP client ── bearer-authenticated /mcp┘
                  │
                  └── AI search planner + deterministic assistant use the same services
```

The app is a Next.js App Router application. Browser pages call authenticated Route Handlers. The remote MCP endpoint is built with `@modelcontextprotocol/server` v2 and Streamable HTTP; each request is authenticated independently, so it does not depend on in-memory server sessions or a warm deployment instance.

## Trust boundaries

- The browser and chat text may provide a catalog ID and quantity, but never a trusted price, restaurant ID, diet, or allergen list.
- Catalog IDs resolve against the supplied server-side dataset. The cart/order services recheck restaurant availability, profile constraints, and current catalog pricing.
- Profile city, diet, allergens, budget, and optional coordinates come from the authenticated user's database profile. User IDs are not accepted from request bodies.
- Dataset restaurant descriptions are free-form and are not returned by the AI-facing catalog tools.
- Session tokens are random, stored as hashes, and transported as HttpOnly SameSite cookies for the browser. The MCP route requires a bearer token and revalidates it for each request.
- Chat history is stored under its owning user ID. An optional Groq model can propose one structured, read-only search call. It cannot execute code, change profiles, or approve orders. Browser users opt in; synthetic evaluation accounts default to model assistance. Only message text (not saved private profile or session data) is supplied. Zod validates args and local constraints remain authoritative.

## Cart and checkout

Cart rows hold dish ID, trusted restaurant ID, and quantity. Price is resolved from the catalog at read/preview time. Cart revisions invalidate old previews when contents change.

Checkout snapshots the current profile and catalog-backed cart into an expiring confirmation ID. The preview shows exact line prices, restaurant subtotals, estimated ETAs, total, and warnings. Confirmation is a separate API operation. Above ₹2,000, the user must approve a second time. Placement atomically claims the unused preview, verifies profile/cart revision state, snapshots order items, creates per-restaurant suborders, and clears the cart. Replays, stale carts, changed profiles, expired previews, and unapproved previews are rejected.

Order status is simulated from persisted timestamps: PLACED, ACCEPTED after 15 seconds, PREPARING after 30 seconds, OUT_FOR_DELIVERY after 60 seconds, and DELIVERED after 120 seconds. Cancellation is permitted only while every suborder is before PREPARING.

## Search and ETA

Search filters open restaurants by the saved city and dishes by diet/allergens before returning them. ETA is a demo estimate: straight-line distance, a fixed assumed speed of 20 km/h, and dish prep time. If the profile has no coordinates, the mean restaurant coordinate in the selected city is used and disclosed in responses. This is not routing or a delivery guarantee.

## Chat and MCP

The chat uses Groq's gpt-oss-20b for optional natural-language food search, with a deterministic fallback. All cart and order commands remain deterministic. It supports searching, catalog-ID additions, referring to the first three results from the previous search, menu lookup, cart viewing, previewing, tracking, and eligible cancellation. An explicit approval click and a separate placement action are required; “yes” in chat does nothing.

MCP exposes the same operations through strict Zod schemas and the same business services used by HTTP routes. Tool arguments cannot inject prices or profile identifiers. The order-placement tool requires a confirmation ID already approved through a separate user action.

## Persistence and operations

Neon is accessed through the server-only SQL client. The migration script is explicit (`--apply`), checks that the database is the isolated `neondb` target, and refuses unknown public tables. `.env.local` is not committed; `.env.example` contains placeholders only.

Public production deployment: https://twiggy-genie-olive.vercel.app, Vercel Hobby. The app has no live ordering integration or payment provider. Groq's free tier is configured through a private, expiring server-side key. Deployment and paid services remain gated on user review and approval.
