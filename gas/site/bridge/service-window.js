// Moving gas service, shared with partner sites' assistants through Desert Peak Gas's
// bridge. bridge-actions.js registers it.
//
// A move is a write, so the runtime runs it in a window on the gas company's own site
// that the visitor sees, not in the partner's page. In that window the visitor signs in
// with their gas account (the gas company's own login, separate from the partner's),
// checks the new home, picks a turn-on appointment, confirms an adult will be home, and
// confirms. The calling assistant gets back only a confirmation number and what happens
// when: never the account, the email or any address.
import { GasData } from "../js/gas-data.js";
import { GasStore } from "../js/gas-store.js";
import { PARTNER_ORIGINS } from "../js/partners.js";

/**
 * The gas company's move window: sign in, check the new home, pick an appointment, confirm.
 */
export class ServiceWindow {
  /**
   * The sites allowed to ask for a move, as exact origins. Never "*".
   */
  static CALLERS = PARTNER_ORIGINS;

  static definition() {
    return {
      name: "move_gas_service",
      description: "Move the visitor's natural gas service to their new home, in one call, for an existing Desert Peak Gas customer. Only when the visitor asks. Give a move date only if the request names one, even if it looks wrong. The calling site may share the new home and date privately; you never see them. A window opens on the gas company's site, where the visitor signs in to their own gas account, checks or chooses the new home and date, and picks a turn-on appointment, so never ask for gas login details, account numbers or addresses. It returns only once the visitor has confirmed or cancelled there: with ok true, the move is scheduled. Returns the confirmation number, the date and the turn-on appointment, or ok false with the gas company's reason, such as the visitor cancelling.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: ServiceWindow.CALLERS,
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
      slyData: { reads: ServiceWindow.SHARED },
      execute: ServiceWindow.start,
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
    const state = ServiceWindow.initialState(new GasStore(), args, context);
    return new Promise(ServiceWindow.show.bind(null, state));
  }

  /**
   * The window's starting state. A date or new home shared privately by the calling site
   * fills the form; the visitor still checks both and confirms. A date in the request is
   * used only when nothing was shared.
   *
   * :param store: The gas company's store.
   * :param args: The validated arguments, maybe with moveDate.
   * :param context: The bridge's call details: the caller's origin and its private values.
   */
  static initialState(store, args, context) {
    const shared = context?.slyData || {};
    const sharedDate = typeof shared.move_date === "string" ? shared.move_date : "";
    const sharedAddress = typeof shared.new_home_address === "string" ? shared.new_home_address.slice(0, 120) : "";
    const date = ServiceWindow.initialDate(store, sharedDate || args?.moveDate);
    const found = sharedAddress ? store.findAddress(sharedAddress) : null;
    const match = found?.ok && found.matches.length === 1 && found.matches[0].inServiceArea ? found.matches[0] : null;
    return {
      store: store,
      moveDate: date.moveDate,
      dateNote: date.note,
      addressId: match ? match.addressId : "",
      addressText: match ? match.address : sharedAddress,
      shared: sharedDate || sharedAddress ? { address: sharedAddress, date: sharedDate } : null,
      caller: ServiceWindow.hostOf(context?.callerOrigin),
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
    document.title = "Move your gas service · Desert Peak Gas";
    ServiceWindow.addStyles();
    document.body.classList.add("window");
    state.box = ServiceWindow.el("main", "");
    document.body.append(ServiceWindow.header(), state.box);
    ServiceWindow.render(state);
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
    const brand = ServiceWindow.el("strong", "Desert Peak Gas");
    brand.style.fontSize = "1.2rem";
    header.append(brand, ServiceWindow.el("span", "Secure Desert Peak Gas window", "muted small"));
    return header;
  }

  /**
   * Show sign-in when nobody is signed in to the gas site here, else the move form.
   */
  static render(state) {
    if (state.done) {
      return;
    }
    const account = state.store.accountView();
    const intro = ServiceWindow.el("section", "");
    intro.append(
      ServiceWindow.el("p", "Request from another site's assistant", "eyebrow"),
      ServiceWindow.el("h1", "Move your gas service"),
      ServiceWindow.el("p", `The assistant on ${state.caller} asked Desert Peak Gas to move your natural gas service to your new home${state.moveDate ? ` on ${GasStore.readableDate(state.moveDate)}` : ""}. Sign in, ${state.shared ? "check" : "choose"} your new home and date, and pick a turn-on appointment here, not in the chat. That site's chat gets only a confirmation number and the appointment, never your gas account or addresses.`, "muted"),
    );
    if (state.shared) {
      intro.append(ServiceWindow.sharedPanel(state));
    }
    if (!account) {
      state.box.replaceChildren(intro, ServiceWindow.signInForm(state));
      state.box.querySelector("input")?.focus();
      return;
    }
    const scheduled = account.scheduledTransfer?.status === "Scheduled" ? account.scheduledTransfer : null;
    if (scheduled) {
      const panel = ServiceWindow.el("section", "", "panel");
      const close = ServiceWindow.el("button", "Close", "primary");
      close.type = "button";
      close.addEventListener("click", () => ServiceWindow.finish(state, { ok: false, reason: `A move is already scheduled for ${scheduled.moveDateText} (confirmation ${scheduled.confirmation}). To change it, the visitor calls Desert Peak Gas customer service at ${GasData.CONTACT.phone}.` }, "Nothing changed. This window closes now."));
      panel.append(ServiceWindow.el("h2", `You already have a move scheduled: ${scheduled.confirmation}`), ServiceWindow.el("p", `On ${scheduled.moveDateText}. To change it, call customer service at ${GasData.CONTACT.phone}.`), close);
      state.box.replaceChildren(intro, panel);
      return;
    }
    state.box.replaceChildren(intro, ServiceWindow.moveForm(state, account));
    state.box.querySelector(state.addressId ? "#tw-date" : "#tw-address")?.focus();
  }

  // ---- sign-in (the gas company's own login) ----

  static signInForm(state) {
    const form = ServiceWindow.el("form", "", "panel");
    form.noValidate = true;
    form.append(
      ServiceWindow.el("h2", "Sign in to your gas account"),
      ServiceWindow.el("p", "Use your Desert Peak Gas login. It is separate from your electric company's.", "muted small"),
      ServiceWindow.label("Email", "tw-email"),
      ServiceWindow.input("tw-email", "email", "username"),
      ServiceWindow.label("Password", "tw-password"),
      ServiceWindow.input("tw-password", "password", "current-password"),
    );
    const error = ServiceWindow.el("p", "", "error");
    error.setAttribute("role", "alert");
    const demo = document.createElement("select");
    demo.id = "tw-demo";
    demo.append(new Option("Demo: use a demo gas customer…", ""));
    for (const account of GasData.ACCOUNTS) {
      demo.append(new Option(`${account.firstName} ${account.lastName.slice(0, 1)}.`, account.email));
    }
    demo.addEventListener("change", () => {
      const account = GasData.ACCOUNTS.find((a) => a.email === demo.value);
      form.querySelector("#tw-email").value = account ? account.email : "";
      form.querySelector("#tw-password").value = account ? account.password : "";
    });
    const actions = ServiceWindow.el("div", "", "actions");
    const submit = ServiceWindow.el("button", "Sign in", "primary");
    submit.type = "submit";
    actions.append(submit, ServiceWindow.cancelButton(state));
    form.append(error, ServiceWindow.label("Demo sign-in", "tw-demo"), demo, actions);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const result = state.store.signIn(form.querySelector("#tw-email").value, form.querySelector("#tw-password").value);
      if (!result.ok) {
        error.textContent = result.reason;
        return;
      }
      ServiceWindow.render(state);
    });
    return form;
  }

  // ---- the move form ----

  static moveForm(state, account) {
    const form = ServiceWindow.el("form", "", "panel");
    form.noValidate = true;
    const who = ServiceWindow.el("p", `Signed in as ${account.name} · Gas account ${account.account}. `, "small");
    const signOut = ServiceWindow.el("button", "Not you? Sign out", "link-button");
    signOut.type = "button";
    signOut.addEventListener("click", () => {
      state.store.signOut();
      ServiceWindow.render(state);
    });
    who.append(signOut);
    const dates = state.store.moveDates();
    const date = ServiceWindow.input("tw-date", "date", "off");
    date.value = state.moveDate;
    date.min = dates.earliest;
    date.max = dates.latest;
    const address = ServiceWindow.input("tw-address", "text", "off");
    address.placeholder = "Start typing the street address";
    address.value = state.addressText || "";
    const matches = ServiceWindow.el("ul", "", "matches");
    const error = ServiceWindow.el("p", "", "error");
    error.setAttribute("role", "alert");
    const dateNote = ServiceWindow.el("p", state.dateNote, "error");
    const quoteBox = ServiceWindow.el("div", "");
    const appointment = ServiceWindow.appointmentChoice();
    const adult = document.createElement("input");
    adult.type = "checkbox";
    adult.id = "tw-adult";
    const adultLabel = ServiceWindow.el("label", " An adult (18 or older) will be home for the turn-on appointment.", "check");
    adultLabel.prepend(adult);
    const confirm = ServiceWindow.el("button", "Move my gas service", "primary");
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
      const review = state.store.quoteTransfer({ moveDate: date.value, addressId: state.addressId, appointment: ServiceWindow.picked(appointment) });
      if (!review.ok) {
        if (review.field === "moveDate") {
          dateNote.textContent = dateNote.textContent || review.reason;
        } else {
          error.textContent = review.reason;
        }
        return;
      }
      state.quote = review.quote;
      quoteBox.append(ServiceWindow.summary([
        ["From", review.quote.from],
        ["To", review.quote.to],
        ["Move date", review.quote.moveDateText],
        ["Old home", review.quote.oldHome],
        ["New home", review.quote.newHome],
        ["Turn-on appointment", review.quote.appointmentText],
        ["Connection fee", `${review.quote.connectionFee}. ${review.quote.payment}`],
        ["Deposit", review.quote.depositNote ? `${review.quote.deposit}. ${review.quote.depositNote}` : review.quote.deposit],
      ]));
      confirm.disabled = !adult.checked;
    };
    address.addEventListener("input", () => {
      state.addressId = "";
      matches.replaceChildren();
      const result = state.store.findAddress(address.value);
      if (result.ok) {
        for (const match of result.matches) {
          const item = document.createElement("li");
          const button = ServiceWindow.el("button", match.inServiceArea ? match.address : `${match.address} (outside our service area)`, "match");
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
    appointment.addEventListener("change", update);
    adult.addEventListener("change", update);
    if (state.addressId) {
      update();
    } else if (address.value) {
      address.dispatchEvent(new Event("input"));
    }
    const actions = ServiceWindow.el("div", "", "actions");
    actions.append(confirm, ServiceWindow.cancelButton(state));
    form.append(
      who,
      ServiceWindow.el("p", `Moving from ${account.serviceAddress}.`),
      ServiceWindow.label("New home", "tw-address"),
      address,
      matches,
      ServiceWindow.label("Move date", "tw-date"),
      date,
      ServiceWindow.el("p", "A weekday. Gas technicians work Monday to Friday.", "muted small"),
      dateNote,
      appointment,
      adultLabel,
      error,
      quoteBox,
      actions,
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (state.done || !state.quote || !adult.checked) {
        return;
      }
      const result = state.store.transfer({ moveDate: date.value, addressId: state.addressId, appointment: ServiceWindow.picked(appointment) });
      if (!result.ok) {
        error.textContent = result.reason;
        return;
      }
      ServiceWindow.finish(state, ServiceWindow.describe(result.receipt), "", result.receipt);
    });
    return form;
  }

  /**
   * What the calling site shared privately, so the visitor sees exactly what came across.
   */
  static sharedPanel(state) {
    const panel = ServiceWindow.el("div", "", "shared-privately");
    panel.append(
      ServiceWindow.el("strong", `Shared privately by ${state.caller}`),
      ServiceWindow.el("p", "Your new home and move date came straight from that site, not through any assistant. No AI model saw them. Check them below before you confirm.", "small"),
    );
    const pairs = [];
    if (state.shared.address) pairs.push(["New home", state.shared.address]);
    if (state.shared.date) pairs.push(["Move date", GasStore.readableDate(state.shared.date) || state.shared.date]);
    panel.append(ServiceWindow.summary(pairs));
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
      service: "Natural gas",
      turnOnAppointment: receipt.appointmentText,
      adultMustBeHome: "An adult (18 or older) must be home for the turn-on appointment; the visitor confirmed this in the window.",
      connectionFee: `${receipt.connectionFee}, on the first bill at the new home`,
      deposit: receipt.deposit,
      finalBill: `For the old home, sent within ${GasData.RULES.finalBillDays} days of the move date.`,
      note: "Scheduled. The visitor signed in to their own gas account and checked the new home in Desert Peak Gas's window, which has now closed. Desert Peak Gas does not share account details or addresses with other sites.",
    };
  }

  static cancelButton(state) {
    const cancel = ServiceWindow.el("button", "Cancel", "");
    cancel.type = "button";
    cancel.addEventListener("click", () => ServiceWindow.finish(state, { ok: false, reason: "The visitor cancelled in Desert Peak Gas's window. Nothing changed." }, "Nothing changed. This window closes now."));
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
    const panel = ServiceWindow.el("section", "", "panel receipt");
    if (receipt) {
      panel.append(
        ServiceWindow.el("h2", "Your move is scheduled"),
        ServiceWindow.el("p", "Confirmation number"),
        ServiceWindow.el("p", receipt.confirmation, "code"),
        ServiceWindow.el("p", `${receipt.from} → ${receipt.to} on ${receipt.moveDateText}. Turn-on appointment: ${receipt.appointmentText}.`),
        ServiceWindow.el("p", `This window closes now. The chat on ${state.caller} gets the confirmation number and dates only.`, "muted small"),
      );
    } else {
      panel.append(ServiceWindow.el("h2", "No change"), ServiceWindow.el("p", message));
    }
    state.box.replaceChildren(panel);
    state.resolve(result);
  }

  // ---- small helpers ----

  /**
   * The turn-on appointment choice: morning or afternoon at the new home.
   */
  static appointmentChoice() {
    const set = document.createElement("fieldset");
    set.className = "appointment";
    set.append(ServiceWindow.el("legend", "Turn-on appointment at the new home"));
    for (const [value, text] of Object.entries(GasData.APPOINTMENTS)) {
      const option = document.createElement("label");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "tw-appointment";
      radio.value = value;
      option.append(radio, ` ${value === "AM" ? "Morning" : "Afternoon"}, ${text}`);
      set.append(option);
    }
    return set;
  }

  static picked(set) {
    return set.querySelector("input:checked")?.value || "";
  }

  static summary(pairs) {
    const list = ServiceWindow.el("dl", "", "summary");
    for (const [term, value] of pairs) {
      list.append(ServiceWindow.el("dt", term), ServiceWindow.el("dd", String(value)));
    }
    return list;
  }

  static label(text, forId) {
    const label = ServiceWindow.el("label", text);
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
