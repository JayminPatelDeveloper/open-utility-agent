// Moving City services, shared with partner sites' assistants through the City's bridge.
// bridge-actions.js registers it.
//
// A move is a write, so the runtime runs it in a window on the City's own site that the
// visitor sees, not in the partner's page. In that window the visitor signs in with
// their City account (the City's own login, separate from the partner's), picks the new
// home from the City's address list and confirms. The calling assistant gets back only
// a confirmation number and what happens when: never the account, the email or any
// address.
import { CityData } from "../js/city-data.js";
import { CityStore } from "../js/city-store.js";
import { PARTNER_ORIGINS } from "../js/partners.js";

/**
 * The City's move window: sign in, choose the new home, confirm.
 */
export class TransferWindow {
  /**
   * The sites allowed to ask for a move, as exact origins. Never "*".
   */
  static CALLERS = PARTNER_ORIGINS;

  static definition() {
    return {
      name: "move_city_services",
      description: "Move the visitor's City water, sewer, trash and recycling to their new home in Sunvale, in one call, for an existing City customer. Only when the visitor asks. Give a move date only if the request names one, even if it looks wrong. The calling site may share the new home and date privately; you never see them. A window opens on the City's site, where the visitor signs in to their own City account and checks or chooses the new home and date, so never ask for City login details, account numbers or addresses. It returns only once the visitor has confirmed or cancelled there: with ok true, the move is scheduled. Returns the confirmation number, the date and the new trash day, or ok false with the City's reason, such as the visitor cancelling.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: TransferWindow.CALLERS,
      // The window shows the move and asks the visitor to confirm or cancel, so the
      // bridge's generic dialog of the raw arguments is not needed.
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          moveDate: {
            type: "string",
            format: "date",
            minLength: 10,
            maxLength: 10,
            description: "Only if the request names a date: that date as YYYY-MM-DD. If it is not allowed, the visitor picks another date in the window.",
          },
        },
      },
      // Private context (sly_data) from the calling site, such as Southwest Valley Power's
      // scheduled move: the new home and the date. The runtime passes them outside the
      // model's arguments, so no assistant reads them. They only fill in the form, which
      // the visitor checks before confirming.
      slyData: { reads: TransferWindow.SHARED },
      execute: TransferWindow.start,
    };
  }

  /** The private fields this window accepts from the calling site. */
  static SHARED = Object.freeze(["new_home_address", "move_date"]);

  /**
   * Show the window. The date is only a suggestion: the visitor sees any problem with it
   * next to the date field and picks another date there, so a wrong year or a weekend from
   * the calling assistant never stops the move.
   *
   * :param args: The validated move date.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A promise of the result or the visitor's cancel.
   */
  static start(args, context) {
    const state = TransferWindow.initialState(new CityStore(), args, context);
    return new Promise(TransferWindow.show.bind(null, state));
  }

  /**
   * The window's starting state. A date or new home shared privately by the calling site
   * fills the form; the visitor still checks both and confirms. A date in the request is
   * used only when nothing was shared.
   *
   * :param store: The City's store.
   * :param args: The validated arguments, maybe with moveDate.
   * :param context: The bridge's call details: the caller's origin and its private values.
   */
  static initialState(store, args, context) {
    const shared = context?.slyData || {};
    const sharedDate = typeof shared.move_date === "string" ? shared.move_date : "";
    const sharedAddress = typeof shared.new_home_address === "string" ? shared.new_home_address.slice(0, 120) : "";
    const date = TransferWindow.initialDate(store, sharedDate || args?.moveDate);
    const found = sharedAddress ? store.findAddress(sharedAddress) : null;
    const match = found?.ok && found.matches.length === 1 && found.matches[0].insideCityLimits ? found.matches[0] : null;
    return {
      store: store,
      moveDate: date.moveDate,
      dateNote: date.note,
      addressId: match ? match.addressId : "",
      addressText: match ? match.address : sharedAddress,
      shared: sharedDate || sharedAddress ? { address: sharedAddress, date: sharedDate } : null,
      caller: TransferWindow.hostOf(context?.callerOrigin),
      done: false,
    };
  }

  /**
   * The date to fill in, and what is wrong with the requested one ("" when nothing).
   */
  static initialDate(store, requested) {
    const text = String(requested || "");
    const wellFormed = /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T12:00:00Z`));
    const problem = store.dateProblem(text);
    return {
      moveDate: wellFormed ? text : "",
      note: problem ? `The requested date needs a change: ${problem}` : "",
    };
  }

  static show(state, resolve) {
    state.resolve = resolve;
    document.title = "Move your City services · City of Sunvale Utilities";
    TransferWindow.addStyles();
    document.body.classList.add("window");
    state.box = TransferWindow.el("main", "");
    document.body.append(TransferWindow.header(), state.box);
    TransferWindow.render(state);
  }

  static addStyles() {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/svg+xml";
    icon.href = new URL("../favicon.svg", import.meta.url).href;
    document.head.append(sheet, icon);
  }

  static header() {
    const header = document.createElement("header");
    const brand = TransferWindow.el("strong", "City of Sunvale Utilities");
    brand.style.fontFamily = "Georgia, serif";
    brand.style.fontSize = "1.2rem";
    header.append(brand, TransferWindow.el("span", "Secure City window", "muted small"));
    return header;
  }

  /**
   * Show sign-in when nobody is signed in to the City here, else the move form.
   */
  static render(state) {
    if (state.done) {
      return;
    }
    const account = state.store.accountView();
    const intro = TransferWindow.el("section", "");
    intro.append(
      TransferWindow.el("p", "Request from another site's assistant", "eyebrow"),
      TransferWindow.el("h1", "Move your City services"),
      TransferWindow.el("p", `The assistant on ${state.caller} asked the City to move your water, sewer, trash and recycling to your new home${state.moveDate ? ` on ${CityStore.readableDate(state.moveDate)}` : ""}. Sign in and ${state.shared ? "check" : "choose"} your new home and date here, not in the chat. That site's chat gets only a confirmation number and dates, never your City account or addresses.`, "muted"),
    );
    if (state.shared) {
      intro.append(TransferWindow.sharedPanel(state));
    }
    if (!account) {
      state.box.replaceChildren(intro, TransferWindow.signInForm(state));
      state.box.querySelector("input")?.focus();
      return;
    }
    const scheduled = account.scheduledTransfer?.status === "Scheduled" ? account.scheduledTransfer : null;
    if (scheduled) {
      const panel = TransferWindow.el("section", "", "panel");
      const close = TransferWindow.el("button", "Close", "primary");
      close.type = "button";
      close.addEventListener("click", () => TransferWindow.finish(state, { ok: false, reason: `A move is already scheduled for ${scheduled.moveDateText} (confirmation ${scheduled.confirmation}). To change it, the visitor calls City customer service at ${CityData.CONTACT.phone}.` }, "Nothing changed. This window closes now."));
      panel.append(TransferWindow.el("h2", `You already have a move scheduled: ${scheduled.confirmation}`), TransferWindow.el("p", `On ${scheduled.moveDateText}. To change it, call customer service at ${CityData.CONTACT.phone}.`), close);
      state.box.replaceChildren(intro, panel);
      return;
    }
    state.box.replaceChildren(intro, TransferWindow.moveForm(state, account));
    state.box.querySelector(state.addressId ? "#tw-date" : "#tw-address")?.focus();
  }

  // ---- sign-in (the City's own login) ----

  static signInForm(state) {
    const form = TransferWindow.el("form", "", "panel");
    form.noValidate = true;
    form.append(
      TransferWindow.el("h2", "Sign in to your City account"),
      TransferWindow.el("p", "Use your City of Sunvale login. It is separate from your electric company's.", "muted small"),
      TransferWindow.label("Email", "tw-email"),
      TransferWindow.input("tw-email", "email", "username"),
      TransferWindow.label("Password", "tw-password"),
      TransferWindow.input("tw-password", "password", "current-password"),
    );
    const error = TransferWindow.el("p", "", "error");
    error.setAttribute("role", "alert");
    const demo = document.createElement("select");
    demo.id = "tw-demo";
    demo.append(new Option("Demo: use a demo City customer…", ""));
    for (const account of CityData.ACCOUNTS) {
      demo.append(new Option(`${account.firstName} ${account.lastName.slice(0, 1)}.`, account.email));
    }
    demo.addEventListener("change", () => {
      const account = CityData.ACCOUNTS.find((a) => a.email === demo.value);
      form.querySelector("#tw-email").value = account ? account.email : "";
      form.querySelector("#tw-password").value = account ? account.password : "";
    });
    const actions = TransferWindow.el("div", "", "actions");
    const submit = TransferWindow.el("button", "Sign in", "primary");
    submit.type = "submit";
    actions.append(submit, TransferWindow.cancelButton(state));
    form.append(error, TransferWindow.label("Demo sign-in", "tw-demo"), demo, actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const result = state.store.signIn(form.querySelector("#tw-email").value, form.querySelector("#tw-password").value);
      if (!result.ok) {
        error.textContent = result.reason;
        return;
      }
      TransferWindow.render(state);
    });
    return form;
  }

  // ---- the move form ----

  static moveForm(state, account) {
    const form = TransferWindow.el("form", "", "panel");
    form.noValidate = true;
    const who = TransferWindow.el("p", `Signed in as ${account.name} · City account ${account.account}. `, "small");
    const signOut = TransferWindow.el("button", "Not you? Sign out", "link-button");
    signOut.type = "button";
    signOut.addEventListener("click", () => {
      state.store.signOut();
      TransferWindow.render(state);
    });
    who.append(signOut);
    const dates = state.store.moveDates();
    const date = TransferWindow.input("tw-date", "date", "off");
    date.value = state.moveDate;
    date.min = dates.earliest;
    date.max = dates.latest;
    const address = TransferWindow.input("tw-address", "text", "off");
    address.placeholder = "Start typing the street address";
    address.value = state.addressText || "";
    const matches = TransferWindow.el("ul", "", "matches");
    const error = TransferWindow.el("p", "", "error");
    error.setAttribute("role", "alert");
    const dateNote = TransferWindow.el("p", state.dateNote, "error");
    const quoteBox = TransferWindow.el("div", "");
    const confirm = TransferWindow.el("button", "Move my City services", "primary");
    confirm.type = "submit";
    confirm.disabled = true;
    const update = () => {
      error.textContent = "";
      const problem = state.store.dateProblem(date.value);
      dateNote.textContent = problem && date.value === state.moveDate ? state.dateNote : (problem && date.value ? problem : "");
      quoteBox.replaceChildren();
      confirm.disabled = true;
      state.quote = null;
      if (!state.addressId) {
        return;
      }
      const review = state.store.quoteTransfer({ moveDate: date.value, addressId: state.addressId });
      if (!review.ok) {
        if (review.field === "moveDate") {
          dateNote.textContent = dateNote.textContent || review.reason;
        } else {
          error.textContent = review.reason;
        }
        return;
      }
      state.quote = review.quote;
      quoteBox.append(TransferWindow.summary([
        ["From", review.quote.from],
        ["To", review.quote.to],
        ["Move date", review.quote.moveDateText],
        ["Old home", review.quote.oldHome],
        ["New home", review.quote.newHome],
        ["Trash day", `${review.quote.trashDay}; first pickup ${review.quote.firstPickup}`],
        ["Recycling", review.quote.recycling],
        ["Transfer fee", `${review.quote.transferFee}. ${review.quote.payment}`],
        ["Deposit", review.quote.depositNote ? `${review.quote.deposit}. ${review.quote.depositNote}` : review.quote.deposit],
      ]));
      confirm.disabled = false;
    };
    address.addEventListener("input", () => {
      state.addressId = "";
      matches.replaceChildren();
      const result = state.store.findAddress(address.value);
      if (result.ok) {
        for (const match of result.matches) {
          const item = document.createElement("li");
          const button = TransferWindow.el("button", match.insideCityLimits ? match.address : `${match.address} (outside City limits)`, "match");
          button.type = "button";
          button.addEventListener("click", () => {
            state.addressId = match.addressId;
            address.value = match.address;
            matches.replaceChildren();
            update();
            confirm.focus();
          });
          item.append(button);
          matches.append(item);
        }
      }
      update();
    });
    date.addEventListener("change", update);
    if (state.addressId) {
      update();
    } else if (address.value) {
      address.dispatchEvent(new Event("input"));
    }
    const actions = TransferWindow.el("div", "", "actions");
    actions.append(confirm, TransferWindow.cancelButton(state));
    form.append(
      who,
      TransferWindow.el("p", `Moving from ${account.serviceAddress}.`),
      TransferWindow.label("New home in Sunvale", "tw-address"),
      address,
      matches,
      TransferWindow.label("Move date", "tw-date"),
      date,
      TransferWindow.el("p", "A weekday. City crews read water meters Monday to Friday.", "muted small"),
      dateNote,
      error,
      quoteBox,
      actions,
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (state.done || !state.quote) {
        return;
      }
      const result = state.store.transfer({ moveDate: date.value, addressId: state.addressId });
      if (!result.ok) {
        error.textContent = result.reason;
        return;
      }
      TransferWindow.finish(state, TransferWindow.describe(result.receipt), "", result.receipt);
    });
    return form;
  }

  /**
   * What the calling site shared privately, so the visitor sees exactly what came across.
   */
  static sharedPanel(state) {
    const panel = TransferWindow.el("div", "", "shared-privately");
    panel.append(
      TransferWindow.el("strong", `Shared privately by ${state.caller}`),
      TransferWindow.el("p", "Your new home and move date came straight from that site, not through any assistant. No AI model saw them. Check them below before you confirm.", "small"),
    );
    const pairs = [];
    if (state.shared.address) pairs.push(["New home", state.shared.address]);
    if (state.shared.date) pairs.push(["Move date", CityStore.readableDate(state.shared.date) || state.shared.date]);
    panel.append(TransferWindow.summary(pairs));
    return panel;
  }

  /**
   * What the calling assistant gets: no account, email or address.
   */
  static describe(receipt) {
    return {
      ok: true,
      confirmation: receipt.confirmation,
      moveDate: receipt.moveDate,
      moveDateText: receipt.moveDateText,
      services: receipt.services,
      newHomeTrashDay: receipt.trashDay,
      firstPickup: receipt.firstPickup,
      recycling: receipt.recycling,
      transferFee: `${receipt.transferFee}, on the first bill at the new home`,
      deposit: receipt.deposit,
      finalBill: `For the old home, sent within ${CityData.RULES.finalBillDays} days of the move date.`,
      note: "Scheduled. The visitor signed in to their own City account and chose the new home in the City's window, which has now closed. The City does not share account details or addresses with other sites.",
    };
  }

  static cancelButton(state) {
    const cancel = TransferWindow.el("button", "Cancel", "");
    cancel.type = "button";
    cancel.addEventListener("click", () => TransferWindow.finish(state, { ok: false, reason: "The visitor cancelled in the City's window. Nothing changed." }, "Nothing changed. This window closes now."));
    return cancel;
  }

  /**
   * End the action once: show the outcome in this window and return the result.
   */
  static finish(state, result, message, receipt = null) {
    if (state.done) {
      return;
    }
    state.done = true;
    const panel = TransferWindow.el("section", "", "panel receipt");
    if (receipt) {
      panel.append(
        TransferWindow.el("h2", "Your move is scheduled"),
        TransferWindow.el("p", "Confirmation number"),
        TransferWindow.el("p", receipt.confirmation, "code"),
        TransferWindow.el("p", `${receipt.from} → ${receipt.to} on ${receipt.moveDateText}. Trash day at the new home: ${receipt.trashDay}.`),
        TransferWindow.el("p", `This window closes now. The chat on ${state.caller} gets the confirmation number and dates only.`, "muted small"),
      );
    } else {
      panel.append(TransferWindow.el("h2", "No change"), TransferWindow.el("p", message));
    }
    state.box.replaceChildren(panel);
    state.resolve(result);
  }

  // ---- small helpers ----

  static summary(pairs) {
    const list = TransferWindow.el("dl", "", "summary");
    for (const [term, value] of pairs) {
      list.append(TransferWindow.el("dt", term), TransferWindow.el("dd", String(value)));
    }
    return list;
  }

  static label(text, forId) {
    const label = TransferWindow.el("label", text);
    label.htmlFor = forId;
    return label;
  }

  static input(id, type, autocomplete) {
    const input = document.createElement("input");
    input.id = id;
    input.type = type;
    input.autocomplete = autocomplete;
    input.maxLength = 120;
    return input;
  }

  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  static el(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }
}
