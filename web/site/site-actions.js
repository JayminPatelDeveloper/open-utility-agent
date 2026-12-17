// Registers Southwest Valley Power's page operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps an App.page method the page's own controls also use, so the
// assistant and the page share one set of rules. Business rules live in the API wrapper
// and App.page, never here. Imports use the same URL as index.html, so there is one
// copy of the page state.
import { App } from "./js/app.js";

/**
 * Describes the site's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.billDetailsAction());
    actions.register(SiteActions.goToSectionAction());
    actions.register(SiteActions.openSignInAction());
    actions.register(SiteActions.payBillAction());
    actions.register(SiteActions.setProgramAction());
    actions.register(SiteActions.setUpArrangementAction());
    actions.register(SiteActions.savingsAction());
    actions.register(SiteActions.extendDueDateAction());
    actions.register(SiteActions.findAddressAction());
    actions.register(SiteActions.requestMoveAction());
    actions.register(SiteActions.outageStatusAction());
    actions.register(SiteActions.reportOutageAction());
  }

  /**
   * The read action: who is signed in, their masked account summary, the current
   * section, what the site can and cannot do yet, and contact numbers.
   */
  static readStateAction() {
    return {
      name: "get_portal_state",
      description: "Read the portal state: sign-in, the masked account summary (balance, due date, past due, disconnection, meter, programs, extension and arrangement options, scheduled move, move dates), the section on screen, what the site offers and contacts. Call it in each turn that needs account facts.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      slyData: { writes: SiteActions.PRIVATE_MOVE },
      execute: SiteActions.readState,
    };
  }

  /**
   * Return a fresh copy of the portal state. A scheduled move's new home goes out only as
   * sly_data (for partners and the visitor's private note); the model reads "your new home".
   */
  static async readState() {
    const state = await App.page.getState();
    const move = App.page.customer?.scheduledMove;
    const privateMove = SiteActions.privateMove(move);
    const shown = SiteActions.hideAddresses(state, [move?.start?.address, App.page.newHome?.address]);
    return privateMove ? { ...shown, sly_data: privateMove } : shown;
  }

  /** What the model reads in place of a new home's address. */
  static NEW_HOME = "your new home (address kept private)";

  /**
   * Replace each given address, and its street part, everywhere in a result, so no model
   * reads the new home's address. The page and the browser's confirmation still show it.
   * @param {object} value A tool result.
   * @param {(string|undefined)[]} addresses Addresses to hide, such as "2210 Willow Bend Ct, Sunvale".
   * @returns {object} A copy without them.
   */
  static hideAddresses(value, addresses) {
    const hide = [...new Set(addresses.filter((a) => typeof a === "string" && a.length >= 5)
      .flatMap((a) => [a, a.split(",")[0].trim()]))].sort((x, y) => y.length - x.length);
    if (!hide.length) return value;
    let text = JSON.stringify(value);
    for (const a of hide) text = text.split(JSON.stringify(a).slice(1, -1)).join(SiteActions.NEW_HOME);
    return JSON.parse(text);
  }

  /**
   * The private values a scheduled transfer gives partner sites: the new home's address
   * and the move date. They travel as sly_data, which no model reads. The network file's
   * allow rules send them to partners such as the City and show them to the visitor in
   * the chat's "Private to you" note.
   */
  static PRIVATE_MOVE = Object.freeze(["new_home_address", "move_date"]);

  static privateMove(move) {
    if (!move?.start?.address || !move.moveDate) return null;
    return { new_home_address: move.start.address, move_date: move.moveDate };
  }

  /**
   * The read action for bills: latest bill, charges, 13 periods of history and the
   * site's own explanation of why the bill changed.
   */
  static billDetailsAction() {
    return {
      name: "get_bill_details",
      description: "Read the signed-in visitor's latest and previous bill, 13 bills of usage and why the bill changed (drivers, last year, budget billing estimate). Call it in each turn with a bill or usage question.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.billDetails,
    };
  }

  /** Read the bills through the page's own loader. */
  static billDetails() {
    return App.page.getBillDetails();
  }

  /**
   * A reversible write: show a section of the page.
   */
  static goToSectionAction() {
    return {
      name: "go_to_section",
      description: "Show a section of this page when the visitor asks to see it. Returns the section on screen. Never use it to move service: that is the service orders specialist's job.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["section"],
        properties: {
          section: {
            type: "string",
            enum: App.page.sectionIds(),
            description: "The section to show.",
          },
        },
      },
      execute: SiteActions.goToSection,
    };
  }

  /**
   * Show a section through the page's own navigation. Showing the Move section moves
   * nothing, so the result says how a move is really made.
   */
  static goToSection(args) {
    const result = App.page.goTo(args.section);
    if (result?.ok !== false && String(args.section).toLowerCase() === "move") {
      return { ...result, note: "This only shows the Move page; nothing is scheduled and no move window is open. To move or stop service, the service orders specialist must schedule it: that opens the move window." };
    }
    return result;
  }

  /**
   * A reversible write: open the page's sign-in form. It never signs anyone in.
   */
  static openSignInAction() {
    return {
      name: "open_sign_in",
      description: "Open the page's sign-in form, where only the visitor types their login.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.openSignIn,
    };
  }

  /** Open the sign-in form through the page's own control. */
  static openSignIn() {
    return App.page.openSignIn();
  }

  /**
   * Irreversible: pay the bill from the bank account on file.
   */
  static payBillAction() {
    return {
      name: "pay_bill",
      description: "Pay the signed-in visitor's bill today from the bank account on file. Returns the receipt.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["amount"],
        properties: {
          amount: {
            type: "number",
            minimum: 1,
            maximum: 100000,
            description: "Amount in US dollars, such as 132.54.",
          },
        },
      },
      execute: SiteActions.payBill,
    };
  }

  /** Pay through the page's own payment operation. */
  static payBill(args) {
    return App.page.payBill(Math.round(args.amount * 100));
  }

  /**
   * Irreversible: turn a program on or off after the visitor confirms its terms.
   */
  static setProgramAction() {
    return {
      name: "set_program",
      description: "Turn AutoPay, paperless billing, budget billing, outage alerts or the Time-of-Day rate on or off. Returns the confirmation.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["program", "enroll"],
        properties: {
          program: {
            type: "string",
            enum: App.page.programIds(),
            description: "The program.",
          },
          enroll: {
            type: "boolean",
            description: "true to turn it on, false to turn it off.",
          },
        },
      },
      execute: SiteActions.setProgram,
    };
  }

  /** Change the program through the page's own operation. */
  static setProgram(args) {
    return App.page.setProgram(args.program, args.enroll);
  }

  /**
   * Irreversible: set up a payment arrangement for a past-due balance. The browser shows
   * the visitor the down payment and installment schedule from the site's review first.
   */
  static setUpArrangementAction() {
    return {
      name: "set_up_payment_arrangement",
      description: "Spread the past-due balance: a down payment today and equal installments on the next bills. Returns the confirmation.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["months"],
        properties: {
          months: {
            type: "integer",
            minimum: 1,
            maximum: 12,
            description: "One of arrangementOptions.choices.",
          },
        },
      },
      execute: SiteActions.setUpArrangement,
    };
  }

  /** Set up the arrangement through the page's own operation. */
  static setUpArrangement(args) {
    return App.page.setUpArrangement(args.months);
  }

  /** Read: the savings advisor (Time-of-Day rate compared, by appliance). */
  static savingsAction() {
    return {
      name: "get_savings_advice",
      description: "Savings advice from the signed-in visitor's own usage: Time-of-Day compared with their rate, each appliance's cost and saving at cheaper hours, top tips.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getSavings(),
    };
  }

  /** Irreversible: move the current bill's due date (once in 12 months). */
  static extendDueDateAction() {
    return {
      name: "extend_due_date",
      description: "Move the current bill's due date later, when the visitor asks for more time and dueDateExtension.available is true. Returns the confirmation.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["newDueDate"],
        properties: {
          newDueDate: { type: "string", format: "date", minLength: 10, maxLength: 10, description: "YYYY-MM-DD, up to dueDateExtension.latestNewDueDate." },
        },
      },
      execute: (args) => App.page.extendDueDate(args.newDueDate),
    };
  }

  /** Read: look up service addresses (public; no account data). */
  static findAddressAction() {
    return {
      name: "find_service_address",
      description: "Look up a service address (no sign-in needed): up to 5 matches with addressId, meter type and whether it is free for a move-in.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 3, maxLength: 80, description: "Street number and name, such as 2210 Willow Bend." },
        },
      },
      execute: SiteActions.findAddress,
    };
  }

  /** Look up addresses through the page's own operation. */
  static findAddress(args) {
    return App.page.findAddress(args.query);
  }

  /**
   * Irreversible: schedule a move.
   */
  static requestMoveAction() {
    return {
      name: "request_move",
      description: "Schedule a move: transfer (stop here, start at the new home) or stop. A move window opens on the page, where the visitor chooses the kind of move, the new home and the date and schedules it; you never see the new address. Returns the service order number.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["type"],
        properties: {
          type: { type: "string", enum: ["transfer", "stop"], description: "transfer: moving within our area; stop: leaving it. If unsure, transfer: the visitor can change it in the window." },
          moveDate: { type: "string", minLength: 10, maxLength: 10, description: "Only if the visitor named an exact date: YYYY-MM-DD within moveDates. Otherwise leave it out and the visitor picks the date in the window." },
          earliest: { type: "boolean", description: "true when the visitor asked for the earliest date (or as soon as possible): the window starts there." },
          newAddressId: { type: "string", description: "Leave it out: the visitor chooses the new home in the window. Only an addressId from website_find_service_address, to start the window there." },
        },
      },
      slyData: { writes: SiteActions.PRIVATE_MOVE },
      execute: SiteActions.requestMove,
    };
  }

  /** Schedule the move through the page's own operation; keep the new home private for partners. */
  static async requestMove(args) {
    const chosen = App.page.newHome?.address;
    const result = await App.page.requestMove(args.type, args.moveDate, args.newAddressId);
    const privateMove = result.ok ? SiteActions.privateMove(result.receipt) : null;
    const shown = SiteActions.hideAddresses(result, [result.receipt?.start?.address, chosen]);
    return privateMove ? { ...shown, sly_data: privateMove } : shown;
  }

  /** Read: outage status for an address, plus the current outage list. No sign-in needed. */
  static outageStatusAction() {
    return {
      name: "get_outage_status",
      description: "Outage status for an address (or the signed-in visitor's home if addressId is left out): known outage, crew, restoration time, planned outages, an earlier report, and all current outages. No sign-in needed with an address.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          addressId: { type: "string", description: "From website_find_service_address; leave out for the visitor's home." },
        },
      },
      execute: SiteActions.outageStatus,
    };
  }

  /** Check outage status through the page's own operations, and show the Outages section. */
  static async outageStatus(args) {
    App.page.goTo("outages");
    const status = await App.page.getOutageStatus(args.addressId);
    if (!status.ok) return status;
    const list = App.page.outages ?? {};
    const result = { ...status, allActiveOutages: list.active ?? [], allPlannedOutages: list.planned ?? [] };
    if (status.yourReport?.outcome === "meter_has_power") {
      result.nextForAssistant = SiteActions.outageGuidance("meter_has_power");
    }
    return result;
  }

  /**
   * Irreversible: report an outage.
   */
  static reportOutageAction() {
    return {
      name: "report_outage",
      description: "Report an outage at an address with service; leave addressId out for the signed-in visitor's home, whose smart meter is checked first. Call it with breakerChecked true when the visitor says they checked their breaker and still have no power. Returns the reference and next steps.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          addressId: { type: "string", description: "From website_find_service_address; leave out for the visitor's home." },
          hazard: { type: "boolean", description: "True for downed, sparking or damaged lines." },
          breakerChecked: { type: "boolean", description: "True only after the visitor checked their main breaker following a meter-has-power result." },
        },
      },
      execute: SiteActions.reportOutage,
    };
  }

  /** Send the report through the page's own operation. */
  static async reportOutage(args) {
    const result = await App.page.reportOutage(App.page.pending?.addressId ?? args.addressId, Boolean(args.hazard), Boolean(args.breakerChecked));
    if (result.ok) result.nextForAssistant = SiteActions.outageGuidance(result.report.outcome);
    return result;
  }

  /**
   * What the assistant does after an outage result. This model follows a tool result more
   * reliably than its instructions, so the next step travels with the result.
   */
  static outageGuidance(outcome) {
    const common = " Do not add advice of your own, and do not mention downed lines unless the visitor did.";
    const byOutcome = {
      meter_has_power: "Tell the visitor their meter has power and give report.nextSteps as written." + common + " When the visitor says they checked the main breaker and the power is still out, call website_report_outage again right away with breakerChecked true; do not ask first, the browser asks them to confirm.",
      customer_side: "Give the reference and report.message: a crew will check the connection at the meter, and a service charge may apply if the problem is inside the home." + common,
      merged: "Give the known outage's cause, crew status and estimated restoration from report.linkedOutage, and say no separate crew is needed." + common,
      new: "Give the reference and report.message." + common,
      hazard: "Repeat report.message, starting with the emergency instructions, and give the reference.",
    };
    return byOutcome[outcome] ?? "Give the reference and report.message.";
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
