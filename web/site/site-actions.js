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
    actions.register(SiteActions.findAddressAction());
    actions.register(SiteActions.requestMoveAction());
  }

  /**
   * The read action: who is signed in, their masked account summary, the current
   * section, what the site can and cannot do yet, and contact numbers.
   */
  static readStateAction() {
    return {
      name: "get_portal_state",
      description: "Read the portal's current state: whether the visitor is signed in, their account summary (balance, due date, past-due amount, disconnection notice, meter, rate plan, programs, payment method), the section on screen, what the site offers now and what is coming soon, and contact numbers. Call it before answering about the account or the site, and again in each turn that needs it: the visitor can also use the page. For a bill, usage or budget billing question, call website_get_bill_details instead.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  /** Return a fresh copy of the portal state. */
  static readState() {
    return App.page.getState();
  }

  /**
   * The read action for bills: latest bill, charges, 13 periods of history and the
   * site's own explanation of why the bill changed.
   */
  static billDetailsAction() {
    return {
      name: "get_bill_details",
      description: "Read the signed-in visitor's latest bill (period, days, kWh, amount, due date, charges), the previous bill, 13 bills of usage history and the site's explanation of why the bill changed (drivers with estimated effects, comparison with last year, budget billing estimate, tips). Call it for any question about a bill, usage, budget billing or why a bill went up or down, again in each turn that needs it: the signed-in customer can change. Returns ok false when the visitor is not signed in.",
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
      description: "Show a section of this page, such as the account summary, the bill or the Impact page, when the visitor asks to see it. Returns the section now on screen, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["section"],
        properties: {
          section: {
            type: "string",
            enum: App.page.sectionIds(),
            description: "home, account, bill, pay or impact.",
          },
        },
      },
      execute: SiteActions.goToSection,
    };
  }

  /** Show a section through the page's own navigation. */
  static goToSection(args) {
    return App.page.goTo(args.section);
  }

  /**
   * A reversible write: open the page's sign-in form. It never signs anyone in.
   */
  static openSignInAction() {
    return {
      name: "open_sign_in",
      description: "Open the sign-in form at the top of the page when the visitor wants to sign in or asks about their account while signed out. The visitor types their own username and password there; you never see or ask for them. Returns ok, or ok false if they are already signed in.",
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
   * Irreversible: pay the bill from the bank account on file. The browser shows the
   * visitor a confirmation dialog built from the site's own review first.
   */
  static payBillAction() {
    return {
      name: "pay_bill",
      description: "Pay the signed-in visitor's bill today from the bank account on file. Use the amount the visitor chose: the full balance or the past-due amount from website_get_portal_state, or an amount they named. If they did not say how much, ask once. The browser shows the visitor the amount, account and new balance to confirm. Returns the receipt with a confirmation number, or ok false with the site's reason.",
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
      description: "Turn AutoPay, paperless billing, budget billing or outage alerts on or off for the signed-in visitor, when they ask. The browser shows the visitor the terms (such as the budget amount or the first AutoPay date) to confirm. Returns the confirmation number, or ok false with the site's reason (for example, budget billing needs no past-due balance).",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["program", "enroll"],
        properties: {
          program: {
            type: "string",
            enum: App.page.programIds(),
            description: "autopay, paperless, budget_billing or outage_alerts.",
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
      description: "Set up a payment arrangement for the signed-in visitor's past-due balance: a down payment today from the bank account on file, and the rest in equal installments added to their next bills. Use only when website_get_portal_state shows arrangementOptions.available true, with a number of months from its choices; if the visitor did not say how many months, show the choices and ask once. The browser shows the visitor the down payment and installment schedule to confirm. Returns the confirmation number, or ok false with the site's reason.",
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
            description: "Number of months, one of arrangementOptions.choices.",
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

  /** Read: look up service addresses (public; no account data). */
  static findAddressAction() {
    return {
      name: "find_service_address",
      description: "Look up a service address in Southwest Valley Power's directory. Returns up to 5 matches, each with an addressId, the address, the meter type and whether it is available for a move-in, with a note. Use it before a move to get the addressId of the new address. It needs no sign-in.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 3, maxLength: 80, description: "Street number and name as the visitor gave it, such as 2210 Willow Bend." },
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
   * Irreversible: schedule a move. The browser shows the visitor what happens at each
   * address, the final bill estimate, any deposit and the programs first.
   */
  static requestMoveAction() {
    return {
      name: "request_move",
      description: "Schedule a move for the signed-in visitor: transfer service to a new address in our area (stop at the current address and start at the new one on the same date), or stop service. moveDate must be within customer.moveDates. For a transfer, newAddressId comes from website_find_service_address and must be available for a move-in. The browser shows the visitor the details to confirm. Returns the service order number, or ok false with the site's reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["type", "moveDate"],
        properties: {
          type: { type: "string", enum: ["transfer", "stop"], description: "transfer = moving within our service area; stop = leaving it." },
          moveDate: { type: "string", minLength: 10, maxLength: 10, description: "Date as YYYY-MM-DD." },
          newAddressId: { type: "string", description: "For a transfer: the addressId from website_find_service_address." },
        },
      },
      execute: SiteActions.requestMove,
    };
  }

  /** Schedule the move through the page's own operation. */
  static requestMove(args) {
    return App.page.requestMove(args.type, args.moveDate, args.newAddressId);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
