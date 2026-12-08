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
            description: "home, account, bill or impact.",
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
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
