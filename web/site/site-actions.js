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
      description: "Read the portal's current state: whether the visitor is signed in, their account summary (balance, due date, past-due amount, disconnection notice, meter, rate plan, programs, payment method), the section on screen, what the site offers now and what is coming soon, and contact numbers. Call it before answering about the account or the site, and again in each turn that needs it: the visitor can also use the page.",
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
   * A reversible write: show a section of the page.
   */
  static goToSectionAction() {
    return {
      name: "go_to_section",
      description: "Show a section of this page, such as the account summary or the Impact page, when the visitor asks to see it. Returns the section now on screen, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["section"],
        properties: {
          section: {
            type: "string",
            enum: App.page.sectionIds(),
            description: "home, account or impact.",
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
