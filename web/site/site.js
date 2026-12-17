// Mounts the assistant inside the existing page. Load it with:
//   <script type="module" src="site.js"></script>
// The page needs the mount markup from assistant-section.html.
// Southwest Valley Power: the page object lives in js/app.js (loaded by js/ui.js from
// the same URL). site.js uses it to start a new chat whenever the signed-in customer
// changes, and Piece 3 uses it in reviewDetails() for payments and orders.
import { App } from "./js/app.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action, it shows its own
 * confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  /** The status pill's two parts: which model is in use, and the account change. */
  static modelNote = "";
  static accountNote = "";

  static GREETING = "Hi! I can explain your bill, show how to lower it with the Time-of-Day rate, take a payment, give you a few more days or spread a past-due balance over a few months, turn programs on or off, move or stop your service, and check or report outages. Moving? I can also ask the City of Sunvale to move your water and Desert Peak Gas to move your gas. You confirm every change.";

  /**
   * The confirmation dialog's words for each irreversible action. Name each button after
   * what it does, so that "Cancel" never has two meanings. With no irreversible action,
   * leave this empty.
   */
  static DIALOGS = {
    pay_bill: {
      title: "Make this payment?",
      sentence: "Southwest Valley Power will take this payment today from your bank account on file.",
      confirm: "Pay now",
      decline: "Don't pay",
    },
    set_program: {
      title: "Change this program?",
      sentence: "Southwest Valley Power will make this change to your account today.",
      confirm: "Make the change",
      decline: "Keep it as it is",
    },
    report_outage: {
      title: "Report this outage?",
      sentence: "Southwest Valley Power will receive the report below.",
      confirm: "Send report",
      decline: "Not now",
    },
    request_move: {
      title: "Schedule this move?",
      sentence: "Southwest Valley Power will schedule the service order below. To change it later, call customer care.",
      confirm: "Schedule it",
      decline: "Not now",
    },
    extend_due_date: {
      title: "Move your due date?",
      sentence: "Southwest Valley Power will move your current bill's due date. One extension is allowed in 12 months.",
      confirm: "Move my due date",
      decline: "Keep the due date",
    },
    set_up_payment_arrangement: {
      title: "Set up this payment arrangement?",
      sentence: "Southwest Valley Power will take the down payment today from your bank account on file and add the installments to your next bills.",
      confirm: "Set up arrangement",
      decline: "Not now",
    },
  };

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
      const { boot } = await import("./runtime/index.js");
      // A visitor with their own AI key keeps it; everyone else gets the site's free
      // demo model through this site's own router (see web/wrapper/llm.mjs).
      const free = await AssistantMount.freeModel(siteBase);
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
        ...(free ?? {}),
      });
      AssistantMount.usingFreeModel = Boolean(free);
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      // Without a key the chat cannot answer yet. This is the same test as the
      // runtime's "API key required" badge in runtime/ui.js.
      AssistantMount.usingFreeModel = AssistantMount.usingFreeModel || booted.engine.publisherFundedLLM === true;
      const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      if (needsKey) {
        AssistantMount.setStatus("Add your AI provider key in ⚙ AI model settings below to start.", "warn");
      } else {
        AssistantMount.modelNote = AssistantMount.usingFreeModel
          ? "✓ Ready · using this site's free AI model (limited use, no key needed)"
          : "✓ Ready · using your own AI key";
        AssistantMount.showStatus();
      }
      if (!needsKey) {
        AssistantMount.greet();
      }
      AssistantMount.addLogButton();
      AssistantMount.watchIdentity();
      AssistantMount.watchTiming(booted.engine.trace);
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      AssistantMount.setStatus("The assistant could not load. You can still use the page directly.", "error");
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * The site's free demo model, for a visitor with no AI key of their own.
   *
   * The token request also sets the session cookie that the publisher-funded router
   * (agent-manifest.json llm_router.base_url) checks. Where this page is served from that
   * router's site, the runtime calls it with no key, so no boot options are needed. Where
   * it is not (local development), the page passes the token as the key for its own
   * /api/llm instead.
   *
   * :param siteBase: This site's base URL.
   * :return: Boot options {byokKey, router, model}, {} for the published router, or null
   *   to use the visitor's own setup.
   */
  static async freeModel(siteBase) {
    try {
      const { getSelectedByokProfile, loadTabByokSetup } = await import("./runtime/byok.js");
      const own = loadTabByokSetup(getSelectedByokProfile());
      if (own.key && own.key !== "demo") {
        return null;
      }
      const response = await fetch(new URL("api/assistant/token", siteBase), { cache: "no-store", credentials: "same-origin" });
      const offer = await response.json();
      if (!offer.ok || !offer.available) {
        return null;
      }
      const router = new URL(offer.router, siteBase).href;
      const manifest = await (await fetch(new URL("agent-manifest.json", siteBase), { cache: "no-store" })).json();
      const published = manifest.llm_router?.publisher_funded === true ? String(manifest.llm_router.base_url || "") : "";
      if (published.replace(/\/$/, "") === router.replace(/\/$/, "")) {
        return {};
      }
      return { byokKey: offer.token, router, model: offer.model };
    } catch {
      return null;
    }
  }

  /**
   * Who the chat is about: the signed-in customer's masked account, or null when signed
   * out. Plain data, so tests can check it.
   *
   * :param page: App.page.
   * :return: A string key, or null.
   */
  static identityOf(page) {
    return page?.customer ? `${page.customer.name}|${page.customer.account}` : null;
  }

  /**
   * Move the way into the execution log from the runtime's "⚙ Developer" button above the
   * chat (hidden in styles.css) to a button right below the chat, where the log opens. The
   * button clicks the runtime's own toggle, so the runtime stays an unchanged copy.
   */
  static addLogButton() {
    const toggle = document.querySelector("#agent-app #ns-devtoggle");
    const chat = document.querySelector('#agent-app [data-ns-slot="chat"]');
    if (!toggle || !chat) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "log-toggle";
    const sync = () => {
      const on = toggle.classList.contains("on");
      button.textContent = on ? "Hide execution log" : "Show execution log (how the agents worked)";
      button.setAttribute("aria-expanded", String(on));
    };
    button.addEventListener("click", () => {
      toggle.click();
      sync();
      if (toggle.classList.contains("on")) {
        document.querySelector("#agent-app .ns-dev")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
    chat.after(button);
    sync();
  }

  /** Short names for the agents in the timing line, by agent name. */
  static AGENT_NAMES = {
    swvp_service_desk: "front desk",
    swvp_billing: "billing",
    swvp_service_orders: "service orders",
    swvp_outages: "outages",
    sunvale_utilities_desk: "City of Sunvale",
    desert_peak_gas_desk: "Desert Peak Gas",
  };

  /**
   * Under each answer, a small line with how long it took, how many model calls it
   * needed and which agents worked on it, such as "Answered in 9.2 s · 4 model calls
   * (6.1 s) · front desk → billing". It reads the runtime's own trace events (the same
   * ones the execution log shows), so the runtime stays an unchanged copy. Total time
   * includes the time the visitor spends on confirmations and partner windows; model
   * time does not.
   *
   * :param trace: The engine's TraceBus.
   */
  static watchTiming(trace) {
    if (!trace?.addEventListener) return;
    let turn = null;
    trace.addEventListener("event", ({ detail: ev }) => {
      if (ev.kind === "run" && !ev.parent && ev.phase === "start") {
        turn = { id: ev.id, startedAt: ev.t, calls: 0, modelMs: 0, agents: [] };
        return;
      }
      if (!turn) return;
      if (ev.kind === "model_call" && ev.phase === "end") {
        turn.calls += 1;
        turn.modelMs += ev.durationMs || 0;
      } else if (ev.kind === "agent" && ev.phase === "start") {
        const name = AssistantMount.AGENT_NAMES[ev.agent];
        if (name && turn.agents.at(-1) !== name) turn.agents.push(name);
      } else if (ev.kind === "run" && ev.id === turn.id && ev.phase === "end") {
        const done = turn;
        turn = null;
        AssistantMount.showTiming(AssistantMount.timingText(done, ev.t, ev.status));
      }
    });
  }

  /**
   * The timing line's words. Plain data in, text out, so tests can check it.
   *
   * :param turn: {startedAt, calls, modelMs, agents} collected for one message.
   * :param endedAt: performance.now() when the message ended.
   * :param status: The run's status: "ok", or "error" when it stopped.
   * :return: The line.
   */
  static timingText(turn, endedAt, status = "ok") {
    const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
    const parts = [
      `${status === "error" ? "Stopped after" : "Answered in"} ${seconds(endedAt - turn.startedAt)}`,
      `${turn.calls} model call${turn.calls === 1 ? "" : "s"} (${seconds(turn.modelMs)})`,
    ];
    if (turn.agents.length) parts.push(turn.agents.join(" → "));
    return parts.join(" · ");
  }

  /**
   * Add the timing line at the end of the chat, once the answer and any widgets are on
   * the page (the runtime removes its "working" line when the message is done).
   *
   * :param text: The line.
   */
  static showTiming(text) {
    const msgs = globalThis.document?.querySelector("#agent-app #ns-msgs");
    if (!msgs) return;
    const startedAt = Date.now();
    const place = () => {
      if (msgs.querySelector(".ns-turn-status") && Date.now() - startedAt < 3000) {
        setTimeout(place, 100);
        return;
      }
      AssistantMount.removeRecordLines(msgs);
      const line = document.createElement("div");
      line.className = "swvp-timing";
      line.textContent = text;
      msgs.appendChild(line);
      msgs.scrollTop = msgs.scrollHeight;
    };
    setTimeout(place, 50);
  }

  /**
   * The runtime keeps a "CRUSE presentation turn: s123" line in the chat history after a
   * widget, and a model sometimes copies it into an answer. It means nothing to the
   * visitor, so the page takes it out of the answers it shows.
   */
  static RECORD_LINE = /^\s*CRUSE presentation turn:\s*\S+\s*$/;

  /**
   * Remove copied record lines from the answers on screen.
   *
   * :param root: The chat's message list.
   */
  static removeRecordLines(root) {
    const lines = new RegExp(AssistantMount.RECORD_LINE.source, "gm");
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) {
      if (walker.currentNode.nodeValue.includes("CRUSE presentation turn:")) found.push(walker.currentNode);
    }
    for (const node of found) {
      const parent = node.parentElement;
      node.nodeValue = node.nodeValue.replace(lines, "").trim() ? node.nodeValue.replace(lines, "") : "";
      if (!node.nodeValue) node.remove();
      // Drop the paragraph too when nothing else is left in it.
      if (parent && parent !== root && !parent.textContent.trim()) parent.remove();
    }
  }

  /**
   * Start a new chat whenever the signed-in customer changes (sign in, sign out, another
   * customer, or an expired session), so one customer's account details never stay in
   * the conversation, or in the model's memory of it, for the next.
   */
  static watchIdentity() {
    let last = AssistantMount.identityOf(App.page);
    App.page.onChange((page) => {
      const now = AssistantMount.identityOf(page);
      if (now === last) {
        return;
      }
      const hadChat = last !== null || document.querySelectorAll("#ns-msgs .ns-msg").length > 1;
      last = now;
      if (!hadChat) {
        // Nothing to clear. Keep the status line truthful if it still talks about sign-in.
        AssistantMount.accountNote = now ? `Signed in as ${AssistantMount.shortName(page)}` : "";
        AssistantMount.showStatus(now ? "account" : "ok");
        return;
      }
      AssistantMount.startNewChat(now
        ? `Signed in as ${AssistantMount.shortName(page)} · new chat started for this account`
        : "Signed out · earlier conversation cleared");
    });
  }

  /**
   * Clear the conversation the same way the runtime's New chat button does, and say so
   * in the status line.
   *
   * :param note: The status line text.
   */
  static startNewChat(note) {
    const button = document.querySelector("#ns-newchat");
    if (button && !button.disabled) {
      button.click();
    } else if (AssistantMount.engine) {
      // A turn is still running: clear the model's memory now; the screen clears on the
      // next New chat.
      AssistantMount.engine.resetHistory();
    }
    AssistantMount.accountNote = note;
    AssistantMount.showStatus("account");
  }

  /**
   * The customer's short name without a trailing period ("Priya S"), so sentences built
   * from it never end in "..".
   */
  static shortName(page) {
    return String(page.customer?.name || "").replace(/\.+$/, "");
  }

  /**
   * Show the model line and the account line together in the status pill.
   *
   * :param state: ok, account, warn or error (the pill's color).
   */
  static showStatus(state = "ok") {
    const parts = [AssistantMount.modelNote, AssistantMount.accountNote].filter(Boolean);
    AssistantMount.setStatus(parts.join("\n"), parts.length > 1 || state !== "ok" ? state : "ok");
  }

  static setStatus(text, state) {
    const status = document.querySelector("#assistant-status");
    if (status) {
      status.textContent = text;
      status.dataset.state = state;
    }
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && items[0].action === "request_move") {
      // SWVP's own move window: the visitor chooses the new home and date here, so the
      // assistant never sees the address (like the City's and Desert Peak Gas's windows).
      const ready = AssistantMount.moveWindowRefusal(items[0].arguments);
      if (ready) throw new Error(ready);
      confirmed = await new Promise((resolve) => AssistantMount.openMoveWindow(items[0].arguments, resolve));
    } else if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = await AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   allows the call when this returns nothing.
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static async dialogContent(item) {
    let details = {};
    try {
      details = (await AssistantMount.reviewDetails(item.action, item.arguments)) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action, such as items, total, name,
   * email and what undoing it would cost, from the page's own read-only operations, so
   * no rule is copied here. When the operation's own check refuses the call, return
   * {refusal: reason}, and review() opens no dialog.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: Details by label, {refusal: reason}, or {} when the action has none.
   */
  /** "2026-12-08" → "Tue, Dec 8, 2026" */
  static readableDate(iso) {
    if (!iso) return "";
    return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  }

  static async reviewDetails(action, args) {
    // Southwest Valley Power: details come from the wrapper's own review (a quote with no
    // side effects), so the dialog shows exactly what will happen, and the commit can
    // only do what was shown.
    if (action === "pay_bill") {
      const review = await App.page.quotePayment(Math.round(args.amount * 100));
      if (!review.ok) {
        return { refusal: review.reason };
      }
      const q = review.quote;
      const details = {
        "Amount": q.amount,
        "From": q.from,
        "Payment date": AssistantMount.readableDate(q.postDate),
        "Balance after payment": q.balanceAfter,
      };
      if (q.pastDueBefore !== "$0.00") {
        details["Past due after payment"] = q.pastDueAfter;
      }
      if (q.clearsDisconnectNotice) {
        details["Disconnection"] = "Cancelled: this clears the past-due balance";
      }
      return details;
    }
    if (action === "set_program") {
      const review = await App.page.quoteProgram(args.program, args.enroll);
      if (!review.ok) {
        return { refusal: review.reason };
      }
      const q = review.quote;
      const details = { "Program": q.program, "Change": q.change, "Effective": AssistantMount.readableDate(q.effectiveDate) };
      q.terms.forEach((term, i) => {
        details[q.terms.length > 1 ? `Terms ${i + 1}` : "Terms"] = term;
      });
      return details;
    }
    if (action === "report_outage") {
      const review = await App.page.reviewOutageReport(args.addressId, Boolean(args.hazard), Boolean(args.breakerChecked));
      if (!review.ok) {
        return { refusal: review.reason };
      }
      const q = review.quote;
      const details = { "Address": q.address, "Status now": q.summary };
      if (q.hazard) {
        details["Hazard"] = "Downed or sparking lines";
      }
      if (q.breakerChecked) {
        details["Breaker"] = "Checked, still no power";
      }
      details["What happens"] = q.whatHappens;
      return details;
    }
    if (action === "request_move") {
      const review = await App.page.quoteMove(args.type, args.moveDate, args.newAddressId);
      if (!review.ok) {
        return { refusal: review.reason };
      }
      return AssistantMount.moveDetails(review.quote);
    }
    if (action === "extend_due_date") {
      const review = await App.page.quoteExtension(args.newDueDate);
      if (!review.ok) {
        return { refusal: review.reason };
      }
      const q = review.quote;
      const details = {
        "Amount due": q.amountDue,
        "Due date now": AssistantMount.readableDate(q.currentDueDate),
        "New due date": AssistantMount.readableDate(q.newDueDate),
        "Late fee": q.lateFee,
      };
      if (q.autopay) {
        details["AutoPay"] = q.autopay;
      }
      details["Terms"] = q.terms;
      return details;
    }
    if (action === "set_up_payment_arrangement") {
      const review = await App.page.quoteArrangement(args.months);
      if (!review.ok) {
        return { refusal: review.reason };
      }
      const q = review.quote;
      const details = {
        "Down payment today": `${q.downPayment} from ${q.from}`,
        "Spread over": `${q.months} months (${q.arranged})`,
      };
      q.installments.forEach((item, i) => {
        details[`Installment ${i + 1}`] = `${item.amount}, added to the bill due ${item.addedToBillDue}`;
      });
      details["Current bill"] = `${q.currentBill.amount}, still due ${AssistantMount.readableDate(q.currentBill.dueDate)}`;
      if (q.clearsDisconnectNotice) {
        details["Disconnection"] = "Cancelled while the arrangement is kept";
      }
      details["Terms"] = q.terms;
      return details;
    }
    return {};
  }

  /**
   * The readable lines of a move review (a quote from the wrapper, with no side effects).
   *
   * :param q: The quote from App.page.quoteMove.
   * :return: Label → text, for the confirmation dialog or the move window.
   */
  static moveDetails(q) {
    const details = {
      "Request": q.type === "Transfer" ? "Move to a new address" : "Stop service",
      "Move date": AssistantMount.readableDate(q.moveDate) + (q.dateNote ? " (the earliest date available)" : ""),
      [`Stop at ${q.stop.address}`]: q.stop.how,
    };
    if (q.start) {
      details[`Start at ${q.start.address}`] = q.start.how;
    }
    details["Final bill (estimate)"] = `${q.finalBill.estimate}. ${q.finalBill.delivery}.`;
    if (q.deposit) {
      details["Deposit"] = q.deposit.required ? `${q.deposit.amount}, added to the first bill at the new address` : "None";
    }
    if (q.programs.carryOver.length) {
      details["Moves with you"] = q.programs.carryOver.join(", ");
    }
    if (q.programs.notes.length) {
      details["Programs"] = q.programs.notes.join(" ");
    }
    return details;
  }

  /**
   * Why the move window cannot open, or null when it can. The runtime then runs nothing
   * and gives the agent this reason.
   *
   * :param args: The request_move arguments.
   */
  static moveWindowRefusal(args) {
    const c = App.page.customer;
    if (!c) return "The visitor is not signed in. Moves need sign-in on the page.";
    if (c.scheduledMove) return `There is already a move scheduled on this account. ${c.scheduledMove.changes ?? "Customer care can change it."}`;
    if (!c.moveDates) return "No move dates are open right now.";
    return null;
  }

  /**
   * Review a move from the window's choices, the same way the page's own Move form does.
   * The commit that follows uses this review, whatever date the assistant sent, so the
   * visitor's choice in the window wins.
   *
   * :param args: The request_move arguments ({type?, moveDate?, newAddressId?}).
   * :param choice: {type?, addressId?, moveDate} chosen in the window.
   * :return: The review ({ok, quote} or {ok: false, reason}).
   */
  static async prepareMove(args, choice) {
    const type = String(choice.type ?? args.type ?? "transfer").toLowerCase();
    if (type === "transfer") {
      if (!choice.addressId) return { ok: false, reason: "Find and choose your new address." };
      App.page.chooseNewHome(choice.addressId);
    }
    if (!choice.moveDate) return { ok: false, reason: "Choose a move date." };
    const review = await App.page.quoteMove(type, choice.moveDate, type === "transfer" ? choice.addressId : undefined);
    if (review.ok) App.page.pending.fromWindow = true;
    return review;
  }

  /**
   * SWVP's move window: the visitor finds and chooses the new home (for a transfer) and the
   * date (the earliest by default), checks the review and schedules it, or cancels. Only
   * the visitor sees the address; the assistant gets the confirmation and "your new home".
   *
   * :param args: The request_move arguments.
   * :param resolve: Receives true when the visitor schedules the move, and false otherwise.
   */
  static openMoveWindow(args, resolve) {
    const page = App.page;
    const c = page.customer;
    let type = String(args.type ?? "transfer").toLowerCase() === "stop" ? "stop" : "transfer";
    const el = (tag, text, className) => {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    const dialog = el("dialog", "", "assistant-review move-window");
    dialog.setAttribute("aria-labelledby", "move-window-title");
    const heading = el("h2");
    heading.id = "move-window-title";
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = el("p");
    dialog.append(heading, sentence);

    // Moving within the area or leaving it: the assistant's guess, which the visitor can change.
    const kinds = el("fieldset", "", "choices");
    kinds.append(el("legend", "What kind of move?"));
    for (const [value, title, note] of [
      ["transfer", "Moving to a new home in our area", "Stop here and start at the new home"],
      ["stop", "Leaving our area", "Stop service here only"],
    ]) {
      const choice = el("label", "", "choice");
      const radio = el("input");
      radio.type = "radio";
      radio.name = "move-window-type";
      radio.value = value;
      radio.checked = value === type;
      radio.addEventListener("change", () => {
        type = value;
        showType();
        hideReview();
      });
      const text = el("span");
      text.append(el("strong", title), ` · ${note}`);
      choice.append(radio, " ", text);
      kinds.append(choice);
    }

    // The new home: search as the visitor types (or with Find), then choose a match.
    let addressId = null;
    const addressPart = el("div");
    const label = el("label", "New address");
    label.htmlFor = "move-window-address";
    const input = el("input");
    input.id = "move-window-address";
    input.type = "search";
    input.autocomplete = "off";
    input.placeholder = "Start typing, such as 2210 Willow";
    const find = el("button", "Find");
    find.type = "button";
    const row = el("div", "", "move-window-row");
    row.append(input, find);
    const matchBox = el("fieldset", "", "choices");
    const status = el("p", "", "muted small");
    status.setAttribute("role", "status");
    const showMatches = (matches) => {
      matchBox.replaceChildren(el("legend", "Choose your new home"));
      const open = matches.filter((m) => m.availableForMoveIn);
      if (!open.some((m) => m.addressId === addressId)) addressId = null;
      for (const m of matches) {
        const choice = el("label", "", m.availableForMoveIn ? "choice" : "choice unavailable");
        const radio = el("input");
        radio.type = "radio";
        radio.name = "move-window-addr";
        radio.value = m.addressId;
        radio.disabled = !m.availableForMoveIn;
        radio.checked = m.availableForMoveIn && (m.addressId === addressId || (!addressId && open.length === 1));
        if (radio.checked) addressId = m.addressId;
        radio.addEventListener("change", () => {
          addressId = m.addressId;
          hideReview();
        });
        const text = el("span");
        text.append(el("strong", m.address), ` · ${[m.meter, m.note].filter(Boolean).join(" · ")}`);
        choice.append(radio, " ", text);
        matchBox.append(choice);
      }
      matchBox.hidden = !matches.length;
    };
    let searchNumber = 0;
    const search = async () => {
      const query = input.value.trim();
      const mine = ++searchNumber;
      if (query.length < 3) {
        status.textContent = query ? "Keep typing: at least 3 characters." : "";
        return;
      }
      status.textContent = "Searching…";
      const r = await page.findAddress(query);
      if (mine !== searchNumber) return; // a newer search is on its way
      status.textContent = r.ok ? (r.matches.length ? "" : r.note) : r.reason;
      if (r.ok) {
        showMatches(r.matches);
        hideReview();
      }
    };
    let typing = null;
    input.addEventListener("input", () => {
      clearTimeout(typing);
      typing = setTimeout(search, 300);
    });
    find.addEventListener("click", () => {
      clearTimeout(typing);
      search();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        clearTimeout(typing);
        search();
      }
    });
    // Start from what is already known: the home chosen on the Move page, or a search.
    const known = page.addressSearch?.matches ?? [];
    addressId = page.newHome?.addressId ?? (known.some((m) => m.addressId === args.newAddressId) ? args.newAddressId : null);
    if (known.length) {
      input.value = page.addressSearch.query ?? "";
      showMatches(known);
    } else {
      matchBox.hidden = true;
    }
    addressPart.append(label, row, matchBox, status);

    const dateLabel = el("label", "Move date");
    dateLabel.htmlFor = "move-window-date";
    const date = el("input");
    date.id = "move-window-date";
    date.type = "date";
    date.min = c.moveDates.earliest;
    date.max = c.moveDates.latest;
    // The assistant's exact date if it is allowed, the earliest when the visitor asked for
    // it, and otherwise empty, so the visitor picks a date instead of accepting tomorrow.
    const asked = args.moveDate && args.moveDate >= c.moveDates.earliest && args.moveDate <= c.moveDates.latest ? args.moveDate : null;
    date.value = asked ?? (args.earliest ? c.moveDates.earliest : "");
    date.addEventListener("change", () => hideReview());
    const dateHelp = el("p", `From ${AssistantMount.readableDate(c.moveDates.earliest)} (the earliest) to ${AssistantMount.readableDate(c.moveDates.latest)}.`, "muted small");

    const error = el("p", "", "error");
    error.setAttribute("role", "alert");
    const review = el("dl");
    review.hidden = true;
    const reviewButton = el("button", "Review move");
    reviewButton.type = "button";
    const confirmButton = el("button");
    confirmButton.type = "button";
    confirmButton.hidden = true;
    const declineButton = el("button", "Cancel", "assistant-decline");
    declineButton.type = "button";
    function showType() {
      const moving = type === "transfer";
      heading.textContent = moving ? "Schedule your move" : "Stop your service";
      sentence.textContent = moving
        ? "Choose your new home and the move date, then check and schedule it. Only you see the address here: the assistant gets the confirmation and calls it \"your new home\"."
        : `Choose the date to stop service at ${c.serviceAddress}, then check and schedule it.`;
      addressPart.hidden = !moving;
      dateLabel.textContent = moving ? "Move date" : "Last day of service";
      confirmButton.textContent = moving ? "Schedule move" : "Schedule stop";
    }
    function hideReview() {
      review.hidden = true;
      confirmButton.hidden = true;
      reviewButton.hidden = false;
      error.textContent = "";
    }
    reviewButton.addEventListener("click", async () => {
      error.textContent = "";
      reviewButton.disabled = true;
      const r = await AssistantMount.prepareMove(args, { type, addressId, moveDate: date.value });
      reviewButton.disabled = false;
      if (!r.ok) {
        error.textContent = r.reason;
        return;
      }
      review.replaceChildren(...Object.entries(AssistantMount.moveDetails(r.quote)).flatMap(([k, v]) => [el("dt", k), el("dd", String(v))]));
      review.hidden = false;
      reviewButton.hidden = true;
      confirmButton.hidden = false;
      confirmButton.focus();
    });
    confirmButton.addEventListener("click", () => dialog.close("confirm"));
    declineButton.addEventListener("click", () => dialog.close("decline"));
    dialog.addEventListener("close", () => {
      clearTimeout(typing);
      if (dialog.returnValue !== "confirm" && page.pending?.fromWindow) page.cancelPending();
      AssistantMount.finishDialog(dialog, resolve);
    });
    showType();
    dialog.append(kinds, addressPart, dateLabel, date, dateHelp, error, review, reviewButton, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}
