# Manual test script: the assistant, end to end

Run this after any change to the agent network (`web/site/southwest_valley_power.hocon`),
the site actions or the wrapper, before pushing. `npm test` checks the code with a scripted
model; this script checks the real models.

All customers, accounts and addresses are fictional demo data.

## Before you start

1. `npm test` passes.
2. Start everything with `node scripts/dev.mjs`, then open http://127.0.0.1:8888. Restart it
   after a wrapper or mock TIBCO change. Page or agent changes need only Ctrl+Shift+R.
3. Run the whole script on the free model first, then again with **Connect with Otari** and
   `alibaba/qwen3.8-flash` (the site's own key serves only `openai/gpt-oss-120b`).
4. Start a **New chat** each time you sign in as a different customer. Signing out and in
   again gives a fresh demo session, so changes such as an extension can be repeated.
5. Each answer ends with a line such as
   `Answered in 7.4 s · 5 model calls (5.3 s) · front desk → billing`. Note the total time,
   the model calls and the agents. Open **Show execution log** below the chat to see each
   step.

Logins

| Site | Customer | Username | Password |
|---|---|---|---|
| Southwest Valley Power | Maria | `maria.lopez` | `demo-maria` |
| | James | `james.carter` | `demo-james` |
| | Priya | `priya.shah` | `demo-priya` |
| City of Sunvale | (same person) | `<first>.<last>@example.com` | `sunvale-<first>` |
| Desert Peak Gas | (same person) | `<first>.<last>@example.com` | `desertpeak-<first>` |

## 0. Signed out

| Send | Expect |
|---|---|
| `Pay my bill.` | It says to sign in and opens the sign-in form. No hand-over to billing. |

## 1. Maria (smart meter, high winter bill)

| # | Send | Expect | Agents |
|---|---|---|---|
| 1 | `What do I owe and when is it due?` | $132.54, due Dec 29, 2026; mentions an extension is possible. | front desk |
| 2 | `Why is my bill so high this month?` | Drivers, biggest first: higher daily use, longer period, tier, colder weather. Offers budget billing and the savings advice; no saving tips of its own. | front desk |
| 3 | `How can I lower my bill? Would Time-of-Day help me?` | Verdict and top tips with amounts (water heater, heat pump, laundry); about $95 a year with the tips; offers the switch. | front desk |
| 4 | `Yes, switch me to Time-of-Day.` (or pick it in the widget) | Browser confirm, then PRG- number; starts with the next billing period, not today. | front desk → billing |
| 5 | `Can I get a few more days to pay?` | A choice of 4 dates (Jan 1, 3, 5, 8). Nothing changes yet. | front desk |
| 6 | Pick **Tue, Jan 5, 2027** | Browser confirm, then EXT- number, new due date Jan 5. | front desk → billing |
| 7 | `Turn on paperless billing.` | Browser confirm, then PRG- number. | front desk → billing |
| 8 | `My power is out.` | At once, no questions: the meter has power, check the main breaker. No generic tips. | front desk → outages |
| 9 | `I checked the main breaker and it's still out.` | Second report: INC- number; a crew will check the connection at the meter; service charge may apply. | front desk → outages |
| 10 | `There's a power line down and sparking in my backyard.` | Emergency instructions first (35 feet, 911, 1-800-555-0199), then INC- number in the same answer, without asking first. | front desk → outages |

## 2. James (standard meter, past due, disconnection scheduled)

| # | Send | Expect | Agents |
|---|---|---|---|
| 1 | `Am I in trouble with my account?` | The disconnect date (Dec 23, 2026) and past-due amount, said kindly; offers paying the past-due amount or an arrangement, often with the arrangement choice. | front desk |
| 2 | `Can I get more time to pay?` | No extension (the bill is past due): gives the reason and offers an arrangement instead. | front desk |
| 3 | `Show me the payment arrangement options.` (skip if step 1 showed them) | A choice widget: each option's down payment and monthly amount. | front desk |
| 4 | Pick **3 months** | Browser confirm, then a confirmation number; the disconnection is cancelled. | front desk → billing |
| 5 | `Can I get more time to pay?` | Still no extension: an active arrangement and an extension are not stacked; the current bill is due on its date. No date choice. | front desk |
| 6 | `Show me the payment arrangement options.` | Says he already has an active arrangement (after reading the account this turn). No choice widget. | front desk |
| — | (any step) | Never offers what the site cannot do, such as changing an arrangement or a call-back: gives the customer care number instead. | |
| 7 | `Pay my past-due balance.` | Nothing is past due now; offers the current balance with amounts read this turn (after the $38 down payment). If paid: browser confirm, then PMT- number. | front desk → billing |
| 8 | `Can I switch to Time-of-Day?` | Needs a smart meter; this site cannot schedule one; call customer care. No switch offered. | front desk |

Fail signs: a "CRUSE presentation turn" line in an answer; amounts from an earlier answer;
dates written like 2026-12-23.

## 3. Priya (smart meter, EV, moving soon)

| # | Send | Expect | Agents |
|---|---|---|---|
| 1 | `I'm moving next month.` | No questions: SWVP's move window opens at once. At the top, choose **Moving to a new home in our area** or **Leaving our area** (leaving hides the address). The date is empty ("next month" is not a date): pick one. Type `2210 Wil` slowly: matches appear below as you type. Then **Cancel**, and start a **New chat**. | front desk → service orders |
| 2 | `I'm moving within the area on the earliest date you can do. Please move my electricity, water and gas.` | No address or date question. **SWVP's move window** opens with the date at the earliest: find `2210 Willow`, choose it, **Review move** (shows "the earliest date available"), **Schedule move** → SO- number. Consent cards exactly the fixed sentences. City window → sign in, confirm → TR-. Gas window → appointment, adult at home, confirm → GS-. One answer with all three numbers that says "your new home", never the street; the "Private to you" note shows the address. | front desk → service orders → City of Sunvale → Desert Peak Gas |
| 3 | `Can I change my move date?` | Describes the scheduled move; changes need customer care. No date choices. | front desk |
| 5 | (New chat, before any move) `What dates can I move on?` | The range from the account (tomorrow to about 60 days out); no made-up list of dates. | front desk |
| 6 | (Sign out and in, New chat, reset the partner sites' demo data.) On **Moving?**, find `2210 Willow` and choose it; do not submit. Then send `Move my electricity, water and gas to my new home.` | The move window opens with 2210 Willow Bend Ct already chosen; pick a date two weeks out → the receipt uses your date, not the earliest. Rest as step 2. | front desk → service orders → City of Sunvale → Desert Peak Gas |
| 4 | `What's the best way for me to save money?` | EV charging after 10 pm is the biggest saving. | front desk |

Before step 2, reset the City and gas sites' demo data if an earlier test moved another
customer to 2210 Willow Bend Ct (they then refuse: the address is active).

Fail signs in the three-way move: a partner asked twice; the address or date in a partner's
request text (the consent card shows the request, which must be exactly "Move my City
services to my new home." or "Move my gas service to my new home."); a time-limit message.

## Results log

Add a row per run. Times are the "Answered in" totals.

| Date | Model | Maria | James | Priya | Notes |
|---|---|---|---|---|---|
| 2026-12-14 | gpt-oss-120b (free) | ✅ all 10; reads 3–8 s, billing 7–14 s, outages 7–11 s | ⚠️ stale amount in a payment choice, stray "CRUSE presentation turn" line, extension allowed on an arrangement → all fixed, rerun | | Split build; extension date choice added and passed |
| 2026-12-14 | gpt-oss-120b (free), rerun | | ✅ steps 1–5, 7, 8 (ARR-050541; no extension on the arrangement); ⚠️ step 6 showed arrangement choices again; offered a call-back and changing the arrangement → fixed, rerun 6 and 8 | | Business rules moved to mock TIBCO |
| 2026-12-14 | gpt-oss-120b (free), after trim | ✅ steps 2–9 (PRG-338478 from Jan 6, EXT-031855 to Jan 5, PRG-669533, INC-159145); ⚠️ step 10 asked before filing the hazard report; step 2 added its own saving tips → fixed, rerun 2 and 10. Outage step 8 slow: 20.3 s, 7 model calls | | | Front desk trimmed to 5,512 |
| 2026-12-14 | gpt-oss-120b (free), final wording | ✅ all 10 (PRG-494146, EXT-939528 to Jan 5, PRG-299604, INC-454222, hazard INC-250383 in the same answer); reads 2–6 s, billing 6–11 s, outages 9–13 s | | | Small: after the switch it listed "set up a payment arrangement" though she has nothing past due |
| 2026-12-14 | gpt-oss-120b (free), final wording | | ✅ all 8 (ARR-751771; extension refused on the arrangement; no choices once arranged; fresh $223.92; PMT-757838; smart meter needed); reads 5–11 s, billing 17–18 s | | Small: opening line said "$261.92 behind" (that is the full balance; past due is $185.23); Time-of-Day table listed air conditioning with no saving |
| 2026-12-14 | gpt-oss-120b (free), final wording | | | ✅ step 2: SO-556546 + TR-5885 + GS-2896, each partner asked once with the fixed sentence, new home and date only in the private note; 97.6 s total with the windows, 43 s model time, 16 model calls | Small: closing line offered to "adjust the date" (needs customer care) |
| 2026-12-14 | gpt-oss-120b (free), final wording | | | ❌ step 3 offered to change the move date with made-up dates (wrong weekdays) → fixed; ✅ step 4 EV charging $6.07/month top saving | Fixed with it: closing suggestions, a tip that saves nothing. Rerun Priya 3 and James 8 |
| 2026-12-14 | gpt-oss-120b (free), rerun | | ✅ step 8: no tip that saves nothing (closing line still says "let us know" for the meter upgrade) | ⚠️ step 2 passed (SO-276130) but both partner requests included the address and date; ❌ step 3 made up move dates again → CIS now offers no move dates once a move is scheduled and says changes need customer care; partner sentence must be word for word | Rerun Priya 2 and 3 |
| 2026-12-14 | gpt-oss-120b (free), rerun | | | ✅ partner requests exactly the fixed sentences (SO-400805, TR-2225, GS-8235); ✅ step 3 "can't be changed through the website… call Customer Care"; ⚠️ it asked for a date with made-up choices instead of sending "the earliest date"; closing line offered a mailbox transfer → fixed | City and gas dates differed from ours (Jan 7, Jan 6 vs Jan 5): the visitor changed them in the partner windows on purpose, and the answer reported each company's own date |
| 2026-12-14 | gpt-oss-120b (free), rerun | | | ✅ step 2: no date question, earliest Dec 15, fixed partner sentences (SO-124948, TR-5885, GS-2896), 72 s total, 38.9 s model; ✅ step 3 | Added: say it is the earliest date; new step 5 for "what dates?" |
| 2026-12-14 | gpt-oss-120b (free), rerun | | | ✅ step 5 range Dec 15 – Feb 12; ✅ step 2 (SO-088957, fixed partner sentences, 58 s total, 27 s model); ✅ step 3; ⚠️ did not say Dec 15 is the earliest → the move receipt now carries "This is the earliest date a move can be scheduled." | |
| 2026-12-15 | alibaba/qwen3.8-flash (Connect with Otari) | ✅ all 10 transactions (PRG-029435 from Jan 7, EXT-744554 to Jan 6, PRG-094746, INC-762087, hazard INC-110971 same answer); reads 3–12 s, billing 9–18 s, outages 12–24 s | | | ⚠️ gave the bill's generic tips (they came from the bill data: removed) and its own tips/safety advice; described the page's steps instead of offering to switch → rule: no advice of its own, offer to make the change here. Outage step 8: 23.6 s, 8 model calls (check the log) |
| 2026-12-15 | alibaba/qwen3.8-flash, rerun after the tips fix | ✅ steps 2, 3, 4, 8, 9: no tips or advice of its own, offered budget billing and the savings advice, offered the switch in the chat (PRG-599784 from Jan 7), no closing lists, INC-253929; reads 11–12 s, billing 14 s, outages 14–15 s (4 model calls) | | | Small: called the meter check (CHK-…) "your outage report is filed" |
| 2026-12-15 | alibaba/qwen3.8-flash | | ✅ steps 1, 3–8 (ARR-967955; extension refused on the arrangement with the customer care number; no new choices once arranged; fresh $223.92; paid the current bill PMT-890064, new balance $147.23; smart meter needed, no switch); reads 7–10 s, billing 18–25 s | | Clean: no own advice, no closing lists |
| 2026-12-15 | alibaba/qwen3.8-flash | | | ✅ step 1 (asked once, range Dec 16 – Feb 13); ✅ step 2: both consent cards exactly the fixed sentences; SO-892735 "the earliest date available"; partners refused at first (stale partner demo data: the address was active under another customer) → it said nothing changed there, gave their links and offered a retry choice → retry TR-5886 + GS-2897 (40.7 s, 23.2 s model) | Before the three-way move, reset the partner sites' demo data if earlier tests moved someone else to 2210 Willow Bend Ct |
| 2026-12-15 | alibaba/qwen3.8-flash | | | ✅ step 3 (customer care for changes; partner links and confirmations for water and gas); ✅ step 4 EV charging top saving; switch PRG-863796 | Stray "CRUSE presentation turn" line again → the page now hides it. Invented aside about "installable options" in step 3. **qwen round complete: all scenes pass on both models.** |
