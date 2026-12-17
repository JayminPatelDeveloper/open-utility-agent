# Southwest Valley Power — an open agentic utility website

**Southwest Valley Power (SWVP) is a fictional electric utility.** Every customer, address, bill,
meter and outage in this project is synthetic. This project is an entry for the
[Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) and is built on the
[Cognizant AI Lab agentic-web runtime](https://github.com/cognizant-ai-labs/agentic-web).

Customers can self-serve on the page or with an AI assistant that runs in their browser:
explain a bill, pay, enroll in programs, set up a payment arrangement, start/stop/transfer
service, and check or report outages. An Impact panel counts the calls and truck rolls avoided.

Two more fictional sites are SWVP's partners: **City of Sunvale Utilities** (water, sewer,
trash, recycling) and **Desert Peak Gas** (natural gas). Each has its own page, its own sign-in
and its own assistant. When a moving customer asks SWVP's assistant to "move my electricity,
water and gas", SWVP schedules its own move, then its agent asks the City's agent and the gas
company's agent, each after the customer agrees on a consent card. The customer signs in to
each company's account in that **company's own window**. The new home's address and the move
date travel to each partner as **private context (`sly_data`)**, which no AI model reads; the
partner's window shows them for the customer to check. The customer chooses the new home and
date in **SWVP's own move window**, which the assistant opens on the page, so **no AI model
ever sees the address**: the assistant reads only "your new home". SWVP's chat gets back only
confirmation numbers, dates and fees.

## Why build this, when the website already has self-service?

Most of what a utility customer needs is already online: pay, move, report an outage, read a
meter. Customers still call, because:

- **They can't find it, or don't know what to ask for.** A large share of contact-center calls
  are about tasks the website already offers. The assistant turns "my bill is too high and I'm
  short this month" into the right actions, with no menus to search.
- **Forms do transactions; they don't explain or advise.** A form takes a payment. It can't say
  *why* the bill went up (weather, usage, rate), or whether a payment arrangement, budget billing
  or a due date extension fits this customer. The assistant explains with the customer's own
  data, then acts.
- **Real tasks cross forms and companies.** Moving means three websites, three logins and three
  forms. Here it is one sentence: SWVP's agent asks the City's and the gas company's agents,
  and each company still checks its own login in its own window.

How this differs from a typical website chatbot:

- **It does the work, safely.** Scripted chatbots answer FAQs and hand anything transactional
  to a person. This assistant calls the page's own operations, through the same API wrapper and
  utility systems (TIBCO) the website uses, and the page asks the customer before anything
  irreversible. There is no separate chatbot back end to build or keep in sync.
- **Other agents can reach the utility.** The site publishes its agent network (the open
  agentic web), so other organizations' agents, and in time people's own assistants, can call
  it with the customer's consent. The utility becomes reachable by agents, not only by people
  on its pages.
- **Personal data stays out of AI models.** Agents share intent; personal details such as a new
  home address travel between companies as private context (`sly_data`) that no model reads,
  and logins stay with each company.
- **It runs in the customer's browser, on the model they choose** (or the site's free model),
  so the utility pays nothing per conversation when customers bring their own key.

What it means for a contact center: fewer calls for tasks the website already supports, shorter
calls for the rest, and fewer truck rolls (remote meter switching, meter pings before a crew is
sent). The **Impact** page counts these from real actions in the demo.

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

### Where the business rules live

Every business rule is in the systems of record (here, the mock TIBCO services), never in
the API wrapper or the assistant:

| Layer | Holds | Example |
|---|---|---|
| Mock TIBCO (`tibco-mock/services/cis.mjs`) | The rules: each change is checked and refused with a code | `EXTENSION_RULES` (10 days, once in 12 months, none when past due or on an arrangement), `ARRANGEMENT_RULES`, `MOVE_RULES`, `BUDGET_RULES`, `TIME_OF_DAY_RULES` (when the rate is worth recommending) |
| API wrapper (`web/wrapper/`) | Session, masking, review then confirm, customer wording | `••7310`; "Tue, Jan 5, 2027" |
| Page actions (`web/site/site-actions.js`) | Input shape and the browser's confirmation | a date must be YYYY-MM-DD |
| Agent instructions | How to hold the conversation: what to read, what to ask, when to offer | "offer the dates in dueDateExtension.dateChoices" |

The assistant only reads the decisions the systems made (`eligible`, `available`,
`recommendSwitch`, `dateChoices`). A wrong or careless model can make a bad offer, but the
systems still refuse a bad change. The partner sites are static demo sites, so their rules
run in the browser (`city/site/js/city-data.js`, `gas/site/js/gas-data.js`).

### The assistant: a front desk and three specialists

```
Visitor ──► swvp_service_desk (front desk)
              reads: account, bill, savings advice, address lookup, outage status
              page: navigation, sign-in form        partners: City, Desert Peak Gas
              ├─► swvp_billing          pay, programs (incl. Time-of-Day), arrangement, due date extension
              ├─► swvp_service_orders   move: transfer or stop
              └─► swvp_outages          outage report, after the smart meter check
```

The network is split by **permission**, not by department, as the starter kit's
`network_design.md` advises:

- **The agent that talks to the visitor cannot change the account.** Every action that cannot be
  undone belongs to exactly one specialist (`tests/agent.test.mjs` checks this), and the browser
  still asks the visitor to confirm it. In production, each specialist maps to one back-office
  scope: CIS billing, CIS service orders with GIS, and the outage management system.
- **Specialists cannot see the chat.** The front desk asks the visitor for anything missing,
  then sends every detail in one request. A specialist that lacks a detail changes nothing and
  says what is missing.
- **Reads and partner calls stay on the front desk,** because each hand-off costs model calls.
  Questions that only read take the same time as with one agent; changes take one or two
  more model calls.
- **Private data still flows.** The move's new home and date, written by the service orders
  specialist's action, come back to the front desk, which sends them to partners as sly_data.
- **Room to grow.** Each model call is smaller (front desk about 13,300 characters of prompt
  and tools, specialists about 6,300–7,300, against the template test's 16,000 guideline), so
  new features go to the specialist that owns them: start service for a new customer to
  service orders, photo hazard reports to outages, refunds or payment methods to billing. A
  new specialist is added only when it passes one of the starter kit's tests (separate
  permissions, workflow, knowledge or system), such as a knowledge agent for the tariff
  book or a hand-off to a person with a case summary.

### Partner sites: City of Sunvale Utilities (`city/`, site #3) and Desert Peak Gas (`gas/`, site #4)

```
Visitor's browser, on SWVP's page
  SWVP: request_move ──► service order SO-…; new home + date saved as sly_data (no model sees it)
  SWVP agent ──consent card──► City agent (the City's published network, run in this browser)
                                 ├─ get_city_services: public fees and rules (hidden frame on the City's origin)
                                 └─ move_city_services: City's own window ◄── sly_data: new home + date
                                      City sign-in → check new home and date → confirm → TR-…
  SWVP agent ──consent card──► Desert Peak Gas agent
                                 └─ move_gas_service: gas company's own window ◄── sly_data: new home + date
                                      gas sign-in → check → pick turn-on appointment, adult at home → GS-…
  SWVP chat ◄── confirmation numbers, dates, appointment, fees (no account, email or address)
```

- **One layer.** The City is a static site: page, assistant and rules share one module,
  `city/site/js/city-store.js`. Its fictional accounts ship with the site; a sign-in and any
  move are kept in the browser's storage for the City's origin only, which the City's page and
  its window share and SWVP's page cannot read. A real city would check passwords on its own
  server; for a demo with synthetic data this is the honest simplification.
- **What crosses between agents.** The request text the visitor sees on the card (a fixed
  sentence, with no names, dates, addresses or account numbers), each partner's public facts,
  and the result (confirmation number, dates, fees). The new home's address and the move date
  go as **private context (`sly_data`)**: SWVP's `request_move` and `get_portal_state` actions
  write them, SWVP's network file sends them to partners (`allow.to_downstream`) and shows them
  in the chat's "Private to you" note (`allow.to_upstream`), and each partner's move action
  reads them (`slyData.reads`) to fill in its window. The runtime keeps them out of every model
  request. Logins and account details stay in each partner's own window.
- **Keeping the address out of the chat.** If the visitor types the address in the chat, the
  model has seen it, and a model could repeat it in a partner request despite the fixed
  sentence. So, as the organizers recommend, the address stays out of the chat entirely:
  asked to move, the assistant never asks for the address or date. The service orders
  specialist calls `request_move` with only the type, and SWVP's **move window** opens on the
  page (`AssistantMount.openMoveWindow` in `site.js`, in place of the plain confirmation): the
  visitor finds and chooses the new home, picks the date (the earliest by default), checks the
  review and selects **Schedule move**. The commit uses that review, so the visitor's choice
  wins over anything the model sent. Every result the model reads (the move receipt, the
  scheduled move) says "your new home" instead of the street (`SiteActions.hideAddresses`), and
  the specialist has no address search at all. A home already chosen on the Move page starts
  the window there. The window, the "Private to you" note and the partner windows show the
  address to the visitor only. `tests/agent.test.mjs` checks that no model message contains it.
- **Who may call.** Each partner's `js/partners.js` lists SWVP's live origin; its bridge
  shares its read and its move window with that origin only (never `*`).
- **Desert Peak Gas** works like the City, with one real-world difference: turning gas on
  needs a technician visit (leak check, pilot lights), so its window asks for a morning or
  afternoon appointment and confirms an adult (18 or older) will be home. It serves Sunvale and
  Copper Creek; Alta Pines has no gas main.
- **Model.** Called from SWVP, a partner's network runs on SWVP's model (the free demo model or
  the visitor's own key); SWVP's proxy also accepts the partners' prompts. On a partner's own
  site, the assistant uses the visitor's own key.

## Run it on your laptop (Windows, Git Bash)

Needs Node.js 22 or newer. No `npm install` is needed yet.

```bash
cd ~/hackathon/open-utility-agent
node scripts/dev.mjs
```

Open http://127.0.0.1:8888/. The **System check** card should show all three tiers **Up**.
The City partner site runs at the same time on **http://localhost:8890/** and Desert Peak Gas
on **http://localhost:8891/**: another host name and port, so the browser treats each as
another site, as on the web. The repository's files name the live
sites; the dev server swaps in the local addresses as it serves them.
Stop with **Ctrl+C**.

### Try it

The full step-by-step test of the assistant, with the expected answers, is in [TESTING.md](TESTING.md).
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
- **Save money** (Save money page, or ask the assistant "How can I lower my bill?"): compares
  the fictional **Time-of-Day rate (TOD-1)** with the customer's current rate over their last 12
  bills, and splits the latest bill by appliance: what laundry, the water heater or an electric
  car cost now, and what they would cost on Time-of-Day if run after 10 pm. It says plainly when
  Time-of-Day would cost more without changes, and offers the switch (a confirmed program change)
  only when it saves money. Try Maria (water heater, heat pump, laundry), Priya (electric car)
  and James (standard meter: needs a smart meter first). Rates and appliance profiles:
  `tibco-mock/data/usage.mjs` (the mock MDMS's usage insights).
- **Due date extension** (Pay page, or ask "Can I pay a few days late?"): moves a bill that is not
  yet past due up to 10 days later, once in 12 months, with no late fee. A customer with a
  past-due balance is offered a payment arrangement instead. Rules: `EXTENSION_RULES` in
  `tibco-mock/services/cis.mjs`. Try Maria (eligible) and James (past due).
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
- **Move electricity, water and gas in one request** (as Priya): ask SWVP's assistant "I'm
  moving within the area. Please move my electricity, water and gas." SWVP's **move window**
  opens: find and choose 2210 Willow Bend Ct, keep the earliest date (or pick another), check
  the review and select **Schedule move**. A **"Private to you"** note in the chat shows the
  new home and date, kept as private context; the assistant itself says only "your new home".
  Then allow the **City of Sunvale Utilities** card:
  the City's window shows **"Shared privately by …"** with the new home and date already filled
  in. Sign in with the demo City customer **Priya S.** (a different login from SWVP's), check
  the details and select **Move my City services**. Then allow the **Desert Peak Gas** card:
  sign in as Priya there too, pick a morning or afternoon turn-on appointment, tick that an
  adult will be home, and select **Move my gas service**. The chat ends with three confirmation
  numbers (SO-…, TR-…, GS-…). Use **Reset demo data** on each partner site to start again.
  City logins: `priya.shah@example.com` / `sunvale-priya`, `james.carter@example.com` /
  `sunvale-james` (past due: $75 deposit), `maria.lopez@example.com` / `sunvale-maria`. Gas
  logins: the same emails with `desertpeak-priya`, `desertpeak-james` (past due: $100 deposit),
  `desertpeak-maria`.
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
npm run build:city     # the same for the City site (city/site/city_of_sunvale_utilities.hocon)
npm run check:city
npm run build:gas      # the same for Desert Peak Gas (gas/site/desert_peak_gas.hocon)
npm run check:gas
```

Never edit the generated files or the `runtime/` folders by hand. Both sites carry the same
runtime copy.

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

## Deploy to Netlify (one time, three sites from the same repo)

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

### Site #3: City of Sunvale Utilities (static partner site)
1. **Add new project → Import an existing project → GitHub →** `open-utility-agent` again.
2. **Base directory:** `city`. No environment variables and no functions.
3. **Deploy**, then rename it to `city-of-sunvale`, so its address is
   `https://city-of-sunvale.netlify.app` (SWVP's agent names that address). If the name is
   taken, pick another and replace `https://city-of-sunvale.netlify.app` everywhere in the
   repository, then rebuild both networks (`npm run build:agent`, `npm run build:city`).
4. Check: open `https://city-of-sunvale.netlify.app/`, then ask SWVP's live assistant to move
   Priya's City water.

### Site #4: Desert Peak Gas (static partner site)
1. **Add new project → Import an existing project → GitHub →** `open-utility-agent` again.
2. **Base directory:** `gas`. No environment variables and no functions.
3. **Deploy**, then rename it to `desert-peak-gas`, so its address is
   `https://desert-peak-gas.netlify.app`. If the name is taken, pick another and replace
   `https://desert-peak-gas.netlify.app` everywhere in the repository, then rebuild
   (`npm run build:agent`, `npm run build:gas`).
4. Make it **public** (new projects start private), then ask SWVP's live assistant to move
   Priya's gas.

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
│  │  ├─ southwest_valley_power.hocon   agent network source (front desk + 3 specialists)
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
├─ city/                    Netlify site #3 (base directory: city): City of Sunvale Utilities, static
│  └─ site/                  index.html, styles.css, _headers, js/ (city-data, city-store, app, partners),
│                            site-actions.js, site.js, city_of_sunvale_utilities.hocon, agent-manifest.json,
│                            bridge/bridge-actions.js + transfer-window.js (shared with SWVP), runtime/ (same copy)
├─ scripts/dev.mjs           local server for all three sites (no installs)
├─ tests/                    node --test suites
└─ LICENSE                   Apache-2.0
```

## License

Apache-2.0. See [LICENSE](LICENSE).
