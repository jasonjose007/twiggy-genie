# Twiggy Genie

Twiggy Genie is a profile-aware food-ordering demo built with Next.js, TypeScript, Neon Postgres, and the official MCP TypeScript SDK. It uses the supplied restaurant and dish catalog. Orders are simulated only; no restaurant or delivery service is contacted.

The chat supports optional Groq-powered natural-language food search and deterministic checkout commands. The model is limited to one read-only search tool; the server independently enforces profile constraints and approvals. A free-tier key is supported; no paid billing is required for the configured demo. Users can search, add catalog items, preview a cart, explicitly approve it, and place a simulated order. A chat message by itself never approves or places an order.

## Local setup

Requirements: Node.js 24 and a dedicated Neon database for this app.

```powershell
npm install
Copy-Item .env.example .env.local
```

Set `DATABASE_URL` to the isolated Twiggy Genie Neon database and provide a random `RATE_LIMIT_SECRET` of at least 32 characters in `.env.local`. Never commit or share `.env.local`. Set an optional `GROQ_API_KEY` from your own free Groq account to enable model-assisted search. The evaluator automatically uses the available model for synthetic requests; browser users explicitly opt in.

Apply the schema only to the dedicated `neondb` database. The script refuses other database names and unknown public tables:

```powershell
node --env-file=.env.local scripts/migrate.mjs --apply
```

Start the app:

```powershell
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), create an account, and set your city, diet, allergens, and budget in your profile. There are no shared demo credentials.

## User experience

- `/login` — create an account or sign in.
- `/profile` — manage your saved food preferences and optional location.
- `/chat` — search eligible dishes, add them by trusted catalog ID, and review your cart.
- `/orders` — see simulated parent orders and restaurant suborders.
- `POST /api/eval/token` — create a fresh synthetic user and receive a bearer token for evaluation.
- `/mcp` — authenticated Streamable HTTP MCP endpoint.

The model interprets synthetic food search requests into validated catalog filters, while deterministic commands support `add D0001`, `add first result`, `menu R001`, `cart`, `preview`, `track <order-id>`, and `cancel <order-id>`. Search results can be added with their buttons. Checkout approvals are separate UI actions tied to the current, expiring preview. Orders over ₹2,000 require a second distinct approval.

## MCP client

The endpoint is `http://localhost:3000/mcp` during local development. Use the official MCP TypeScript client with Streamable HTTP and send a Twiggy Genie bearer token obtained from the evaluator endpoint. Browser sessions are HttpOnly cookies and are not exposed as MCP tokens. Tools are `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`. The server validates the bearer token on every request and tools use the same profile-aware business services as the web app.

For remote checkout: call preview_order; show the exact returned totals to the user and obtain their explicit approval using authenticated POST /api/order/confirm with the preview confirmationId. If it requires a second approval, obtain that separately with secondApproval: true. Then call place_order with the same confirmationId. A stale, unapproved, used or expired ID is rejected. This is a simulated checkout only.

To run the standalone MCP integration test, set `MCP_TEST_TOKEN` to a valid token in the process environment. The API smoke script also exercises MCP discovery and tool calls end to end.

## Validation

Run unit tests, type checking, lint, and a production build:

```powershell
node --experimental-strip-types --test tests/*.test.mjs
npx tsc --noEmit
npm run lint
npm run build
```

With the development server running and `.env.local` configured, run the API/database/MCP smoke tests and the organizer-intent evaluation:

```powershell
node --env-file=.env.local scripts/smoke-api.mjs
node --env-file=.env.local scripts/evaluate.mjs
```

The smoke script creates and removes synthetic users. The evaluator runs the supplied intents through the actual API, records measured results (including failures) in `evaluation/results.json`, and removes its temporary users.

Latest Groq-enabled local run: 40/40 supplied criteria passed, 31 model-assisted intents, zero recorded safety violations, 17/40 prompts with recommendations, 13,956 input and 7,697 output tokens on the free tier ($0). See the actual measured results in `evaluation/results.json`. The pass score covers supplied criteria only; empty result sets can pass non-violation checks. Report distinguishes model-assisted and deterministic turns, suggestion coverage, observed token use and latencies. The app caps model calls at 8/minute and 85/rolling day and returns to local search if a valid model plan is unavailable.

## Limitations and deployment

- Catalog ETA is a rough estimate using straight-line distance and a fixed 20 km/h travel speed. Without profile coordinates, it uses an approximate city-centre point.
- The model interprets search only; cart mutations and approval/placement remain deterministic. Search-only AI mode sends synthetic food-request text to Groq after browser opt-in, or in the official evaluation account. Do not enter real private contact details; profiles, saved allergies, sessions, passwords, order data and credentials are not sent. Free quota is shared and model calls fall back safely. No unrestricted natural-language order changes.
- MCP and browser orders are simulated. No live restaurant availability, pricing, payment, or delivery integration exists.
- There is no public deployment or live URL. Deployment, publication, paid AI use, and any real ordering require review and approval first.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the trust boundaries and checkout flow, and [AI_USAGE.md](./AI_USAGE.md) for the assistance record.
