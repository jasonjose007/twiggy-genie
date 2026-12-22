# AI assistance log

This log records the work completed with AI assistance. The user explicitly requested the initial `CartItem` type and `groupByRestaurant` function, then asked for all six stages in `BUILD_CHECKLIST.md` to be implemented. The user should review the code and be prepared to explain its behavior and trade-offs.

AI assistance was used to inspect the starter project and organizer-provided dataset; implement and test the cart, catalog, database schema, authentication, profiles, cart/order services and APIs, MCP tools/route, deterministic chat, and browser UI; run the organizer intent evaluation; and write/update project documentation. It also helped run local API/database/MCP smoke tests and browser checks.

Before the optional Groq integration, chat was deterministic and no LLM provider was selected or called. No paid AI usage occurred. Orders are simulated only. At the initial deterministic baseline, no public deployment, repository publication, or real restaurant order was made.

The evaluator output in `evaluation/results.json` is generated from real local API responses. The pre-Groq baseline run executed all 40 intents: the supplied criteria passed, with 17 returning recommendations and 23 returning no suggestions. No model was called in that baseline. Tests, evaluation output, and this disclosure are AI-assisted and should be independently reviewed before submission.
23 Dec independent AI-assisted verification: build, lint, 21 unit tests, live API/MCP smoke and simulated browser checkout passed. All 40 intents re-run with actual measured results; limitations described in ARCHITECTURE.md and evaluation/results.json. No user data, order or payment sent externally.

- 23 Dec: AI assisted with the scoped Groq search adapter, strict read-only tool schema, local constraint merging, model usage tracking, privacy opt-in and global free-quota cap. The existing deterministic order approval/placement logic was kept. Four additional unit tests passed, plus TypeScript, lint, production build and authenticated API/MCP smoke. The free Groq key is stored outside Git and the candidate must review the integration and explain the differences before submission.

- Groq-enabled evaluation: 40 of 40 supplied criteria passed; 31 model-assisted intents; zero recorded diet/allergen safety violations. 13,956 input tokens and 7,697 output tokens, $0 free-tier usage. Intent #1 produced five safe results; #20 correctly yielded no eligible desserts. 17/40 intents returned recommendations; empty results are not proof of successful ordering. At the time of local evaluation, no public deployment or submission had taken place.

- 23 Dec: With Jason's explicit approval, AI helped publish this fresh public repository with disclosure and deploy it to Vercel Hobby. Three production variables are private Vercel Secrets. Public homepage, auth isolation, remote MCP and actual Groq search were verified; the synthetic reviewer login was tested. The application simulates orders only. The competition submission and interview remain Jason's responsibility.
