# Southwest Valley Power — an open agentic utility website

**Southwest Valley Power (SWVP) is a fictional electric utility.** Every customer, address, bill,
meter and outage in this project is synthetic. This project is an entry for the
[Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) and is built on the
[Cognizant AI Lab agentic-web runtime](https://github.com/cognizant-ai-labs/agentic-web).

Customers can self-serve on the page or with an AI assistant that runs in their browser:
explain a bill, pay, enroll in programs, set up a payment arrangement, start/stop/transfer
service, and check or report outages. An Impact panel counts the calls and truck rolls avoided.

## Architecture

```
Browser ──► SWVP Web (static) ──/api/*──► API wrapper ──HTTPS + service key──► Mock TIBCO
            web/site                       web/wrapper                          tibco-mock/
            Netlify site #1                (Netlify Functions, site #1)         Netlify site #2
```

| Tier | Folder | Role |
|---|---|---|
| SWVP Web | `web/site/` | Pages, and later the agent files and browser runtime |
| API wrapper | `web/wrapper/` + `web/netlify/functions/` | Session, masking personal data, quote → commit, refusals, impact. Plain Node modules; the Netlify functions are thin handlers |
| Mock TIBCO | `tibco-mock/` | Stands in for a utility's ESB (CIS, OMS, MDMS, GIS). Answers only callers with the service key |

The browser never calls TIBCO. For a real utility, only `TIBCO_BASE_URL` and `TIBCO_SERVICE_KEY` change.

## Run it on your laptop (Windows, Git Bash)

Needs Node.js 22 or newer. No `npm install` is needed yet.

```bash
cd ~/hackathon/open-utility-agent
node scripts/dev.mjs
```

Open http://127.0.0.1:8888/. The **System check** card should show all three tiers **Up**.
Stop with **Ctrl+C**.

### Try it
- **Sign in** (top right) → **Demo: use a demo customer** → pick one → **Sign in**.
  The demo customers are fictional:

  | Username | Password | Story |
  |---|---|---|
  | `maria.lopez` | `demo-maria` | Smart meter, high winter bill |
  | `james.carter` | `demo-james` | Standard meter, two unpaid bills, disconnection scheduled |
  | `priya.shah` | `demo-priya` | Smart meter, AutoPay and paperless, moving soon |
- **Assistant** (right column): works with no setup when the site's **free demo model** is on
  (see below); the status line says so. To use your own key instead, open
  **⚙ AI model settings**, paste your Otari key, set **Model** to `openai/gpt-oss-120b` under
  Advanced settings if it is not already, then **Save and start**. Try: "What do I owe and when is it due?", "Why is my bill so high
  this month?" (as Maria), "Show me my usage for the last year as a chart", "I want to sign in",
  "Show me the Impact page", "Pay my past-due balance" (as James), "Can I spread my past-due
  balance over a few months?" (as James), "Turn on paperless billing", "I'm moving to 2210
  Willow Bend Ct next month" (as Priya), "My power is out" (as Maria, or signed out).
- **Pay** and **programs**: pay the full balance, the past-due amount or another amount from
  the bank account on file, and turn AutoPay, paperless billing, budget billing or outage
  alerts on or off (on My account). Every change goes **review → confirm → receipt**, on the
  page or through the assistant's confirmation dialog, and the **Impact** page counts calls,
  truck rolls, disconnections and paper bills avoided. Try James: pay the past-due amount
  (the disconnection is cancelled), then turn on budget billing.
- **Payment arrangement** (Pay page, or ask the assistant): a customer with a past-due balance
  pays a down payment today (20% of the past-due amount, rounded up to whole dollars) and
  spreads the rest over 2, 3, 4 or 6 months, added to their next bills. The disconnection is
  cancelled while the arrangement is kept. Try James: arrange his $185.23 over 3 months.
  The policy is fictional and lives in one place, `tibco-mock/services/cis.mjs`
  (`ARRANGEMENT_RULES`); the account summary carries the choices, so the page and the
  assistant always offer what the system would accept.
- **Move** (Move page, or ask the assistant): transfer service to a new address in the
  service area, or stop it. The new address comes from an address search (`/api/addresses`,
  public). A **smart meter** is read and switched remotely at 12:01 am on any day; a
  **standard meter** needs a technician on a business day (a weekend date moves to Monday).
  The review shows both addresses, a final bill estimate, any deposit (waived in good
  standing, otherwise about two months of the average bill) and which programs move with the
  customer. Each smart meter involved counts as a truck roll avoided. Try Priya → 2210 Willow
  Bend Ct (both smart), and James → 731 Quail Run Ave on a Saturday (field visits, deposit).
  Rules: `MOVE_RULES` in `tibco-mock/services/cis.mjs`; addresses: `tibco-mock/data/premises.mjs`.
  Dates follow the utility's local calendar (`tibco-mock/data/clock.mjs`, US Mountain time).
- **Outages** (Outages page, or ask the assistant; no sign-in needed): the current outage
  list, status for any address, and outage reports. A report checks, in order: downed or
  sparking lines (emergency instructions, priority ticket); a known outage (linked to it,
  no duplicate crew); the signed-in customer's **own smart meter** (if it has power: breaker
  steps and no crew, a truck roll avoided; after "I checked my breaker", a crew request with
  a possible service charge); otherwise a new ticket. Meters are checked only for their own
  signed-in customer, never for an anonymous visitor. Try Maria (meter has power), James
  (standard meter → new ticket; planned outage on his street), and signed out → 1105 Sage
  Hill Dr (linked to outage OUT-2041 in Copper Creek). Data: `tibco-mock/data/outages.mjs`;
  services: `tibco-mock/services/oms.mjs` (OMS + MDMS meter ping).
- **Demo sandbox:** there is no database. Each visitor's payments, program changes, arrangements, moves and outage reports live in
  a ledger inside their signed session token; the wrapper sends it to the mock TIBCO with
  every call. Signing out (or a new sign-in) starts fresh.
- **My bill** shows the latest bill, its charges, 13 bills of usage and why the bill changed
  (billing days, weather, daily use, price tier, same time last year). Bills come from a
  fictional tariff (RS-1), fictional weather and synthetic usage, computed relative to today.
  On `127.0.0.1` the runtime keeps the key in a cookie other local sites can read, so use a
  key with a low spending limit and select **Delete setup** when you are done.

### Free demo model (no key for visitors)

Visitors who have not set up their own AI key get the site's free demo model, so judges can
try the assistant without signing up anywhere. The browser never sees the provider key:

```
browser runtime ──no key; session cookie──▶ /api/llm/chat/completions (SWVP wrapper)
                                              ──Bearer OTARI_API_KEY──▶ Otari
```

- `agent-manifest.json` marks `/api/llm` as the site's **publisher-funded** router
  (`llm_router.publisher_funded: true`), the runtime's supported way for a site to pay for
  its default model: it calls `base_url` with no key and never asks the visitor for one.
- On load, when the visitor has no saved key of their own, the page calls
  `GET /api/assistant/token` (`web/site/site.js`, `AssistantMount.freeModel`). It sets a
  signed guest token (6 hours) as an HttpOnly, SameSite=Strict cookie scoped to `/api/llm`:
  the browser's own session with the site, which the proxy checks.
- **Local development:** the page's address is not the published router, so the page
  passes the same token to the runtime's `boot()` as its key for the local `/api/llm`, and
  it arrives as a Bearer header. The proxy accepts either.
- The proxy (`web/wrapper/llm.mjs`) uses one fixed model (`openai/gpt-oss-120b`), caps each
  reply at 2,048 tokens and each request at 300 KB, forwards only the fields the runtime
  needs, and refuses calls whose system prompt is not this site's assistant. Netlify
  rate-limits both functions per visitor IP (`rateLimit` in their config).
- `agent-manifest.json` publishes it as the site's default router (`llm_router.base_url`, the
  live `/api/llm`); `byok_router` stays Otari for visitors who bring their own key (the
  runtime never sends a visitor's key to a publisher-funded router). Partner networks the
  site calls run on the same router. This is the
  spec's "site-provided default router and model with optional BYOK"
  (`docs/worldwide_agentic_web_mvp_spec.md` in the agentic-web repo).
- The real spending cap is the Otari wallet or limit on the key: keep its balance small.
- **Turn it on locally:** create `web/.env.local` (git ignores it) with a line
  `OTARI_API_KEY=` followed by your key, then restart `node scripts/dev.mjs`. It prints
  `Free demo model → on`. Never commit the key or paste it anywhere else.
- **Turn it on for the live site:** in Netlify, SWVP Web → Site configuration → Environment
  variables, add `OTARI_API_KEY` (mark it secret), then redeploy. Optional: `LLM_MODEL`,
  `LLM_MAX_TOKENS`, `OTARI_BASE_URL`; `LLM_FREE_MODEL=off` turns it off.

Run the tests (in a second Git Bash window, from the same folder):

```bash
npm test
```

After changing the agent (`web/site/southwest_valley_power.hocon` or
`web/site/agent-manifest.json`), rebuild the generated agent files. This uses the
`agentic-web` repo cloned next to this folder (`~/hackathon/agentic-web`). Keep it current
(`git -C ../agentic-web pull`): the check needs its runtime to support `publisher_funded`.

```bash
npm run build:agent    # writes the network JSON, agent-mcp.json, .well-known/ and bridge/
npm run check:agent    # validates without changing anything
```

Never edit the generated files or `web/site/runtime/` by hand.

## Put it on GitHub (one time)

1. Sign in at https://github.com (create a free account if needed).
2. Click **+ → New repository**. Name: `open-utility-agent`. Visibility: **Public**.
   Leave "Add a README", ".gitignore" and "license" **unchecked** (this folder has them).
3. In Git Bash:

```bash
cd ~/hackathon/open-utility-agent
git config --global user.name "Your Name"        # once per laptop
git config --global user.email "you@example.com" # once per laptop; use your GitHub email
git init -b main
git add .
git commit -m "Piece 1: project skeleton, API wrapper and mock TIBCO"
git remote add origin https://github.com/<your-github-username>/open-utility-agent.git
git push -u origin main
```

The first push opens a browser window to sign in to GitHub. Approve it.

## Deploy to Netlify (one time, two sites from the same repo)

Generate a service key and keep it handy (it goes into both sites):

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

### Site #2 first: Mock TIBCO
1. Sign in at https://app.netlify.com with **GitHub**.
2. **Add new project → Import an existing project → GitHub →** pick `open-utility-agent`.
3. **Base directory:** `tibco-mock`. Leave the other build fields as they are (they come from `tibco-mock/netlify.toml`).
4. Expand **Environment variables** (or add them after under **Project configuration → Environment variables**):
   `TIBCO_SERVICE_KEY` = the key you generated.
5. **Deploy.** Then rename it under **Project configuration → Change project name**, for example `swvp-tibco-mock`.
6. Check: open `https://swvp-tibco-mock.netlify.app/esb/ping`. You should see a JSON **401** error.
   That is correct: only the wrapper, with the key, may call it.

### Site #1: SWVP Web + API wrapper
1. **Add new project → Import an existing project → GitHub →** `open-utility-agent` again.
2. **Base directory:** `web`.
3. Environment variables:
   - `TIBCO_BASE_URL` = `https://swvp-tibco-mock.netlify.app` (your site #2 address, no trailing slash)
   - `TIBCO_SERVICE_KEY` = the same key
   - `SESSION_SECRET` = a **different** random value (run the key command again). It signs sign-in sessions.
4. **Deploy**, then rename it, for example `southwest-valley-power`.
5. Open `https://southwest-valley-power.netlify.app/`. The **System check** should show all three tiers **Up**.

If you add or change an environment variable after a deploy, go to **Deploys → Trigger deploy → Deploy site**
so the functions pick it up.

## Keep Netlify credits low

The free plan has 300 credits a month, and each production deploy costs about 15.
- Each site's `netlify.toml` skips the build when nothing in its folder changed, so a change to
  `web/` does not rebuild the mock TIBCO. If a site's very first deploy is skipped, use
  **Deploys → Trigger deploy → Deploy site**.
- Work and test locally with `node scripts/dev.mjs` and `npm test`; push to `main` once a piece is finished.
- Plan: free plan while building, then the Personal plan for January so the site cannot be paused during judging.

## Repository layout

```
open-utility-agent/
├─ web/                      Netlify site #1 (base directory: web)
│  ├─ site/                  published folder
│  │  ├─ index.html, styles.css, _headers
│  │  ├─ js/                 app.js (page object), ui.js, api-client.js, impact-model.js, status.js
│  │  ├─ site-actions.js     website_* actions for the agent (thin wrappers over App.page)
│  │  ├─ site.js             mounts the assistant, greeting, confirmation dialogs
│  │  ├─ southwest_valley_power.hocon   agent network source
│  │  ├─ agent-manifest.json, links.json
│  │  ├─ southwest_valley_power.network.json, agent-mcp.json, .well-known/, bridge/  (generated)
│  │  └─ runtime/            Cognizant agentic-web runtime (copied unchanged from
│  │                         skills/agentify-website/runtime at agentic-web 349b090, Dec 8, 2026)
│  ├─ wrapper/               portable API wrapper: tibco-client, session (tokens + quotes), ledger, masking,
│  │                         auth, account, billing, programs, payments, moves, outages, llm, health
│  ├─ netlify/functions/     thin handlers → wrapper (/api/health, /api/auth/login, /api/account/summary,
│  │                         /api/bills, /api/payments[/quote], /api/programs[/quote],
│  │                         /api/arrangements[/quote], /api/addresses, /api/moves[/quote],
│  │                         /api/outages, /api/outages/status, /api/outages/report,
│  │                         /api/assistant/token, /api/llm/chat/completions, /api/llm/models)
│  └─ netlify.toml
├─ tibco-mock/               Netlify site #2 (base directory: tibco-mock)
│  ├─ data/                  synthetic customers, addresses, outages, fictional tariff, weather, usage, clock
│  ├─ services/              mock ESB operations (ping, CIS, GIS, OMS + MDMS) + service-key check
│  ├─ netlify/functions/     thin handlers (/esb/ping, /esb/cis/authenticate, /esb/cis/accounts/:n/summary,
│  │                         …/bills, …/payments[/quote], …/programs[/quote], …/arrangements[/quote],
│  │                         …/moves[/quote], /esb/gis/premises/search, /esb/oms/outages,
│  │                         /esb/oms/status, /esb/oms/outage-reports)
│  ├─ public/                info page
│  └─ netlify.toml
├─ scripts/dev.mjs           local server for both tiers (no installs)
├─ tests/                    node --test suites
└─ LICENSE                   Apache-2.0
```

## License

Apache-2.0. See [LICENSE](LICENSE).
