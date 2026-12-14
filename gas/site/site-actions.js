// Registers the Desert Peak Gas page operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps an App.page method the page's own controls also use, so the
// assistant and the page share one set of rules (js/gas-store.js). Imports use the same
// URL as index.html, so there is one copy of the page state.
import { App } from "./js/app.js";
import { GasStore } from "./js/gas-store.js";

/**
 * Describes the gas page's operations as actions the agents can call.
 */
class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.stateAction());
    actions.register(SiteActions.servicesAction());
    actions.register(SiteActions.findAddressAction());
    actions.register(SiteActions.goToSectionAction());
    actions.register(SiteActions.openSignInAction());
    actions.register(SiteActions.transferAction());
  }

  static stateAction() {
    return {
      name: "get_gas_state",
      description: "Read this page's state: sign-in, the signed-in visitor's masked gas account (address, balance, any scheduled move), the section on screen, what the site offers, move dates with today's date, appointment windows, and contacts. Call it in each turn that needs account facts.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  /**
   * Same name and input as the bridge's shared read (bridge/bridge-actions.js).
   */
  static servicesAction() {
    return {
      name: "get_gas_services",
      description: "Read Desert Peak Gas's public facts about moving gas service: service area, connection fee, deposit rule, allowed move dates with today's date, turn-on appointment windows, what happens on moving day, the final bill, gas leak safety and contacts. Nothing about any one customer. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.publicInfo(),
    };
  }

  static findAddressAction() {
    return {
      name: "find_gas_address",
      description: "Look up a street address: whether it is in our gas service area and whether it is ready for a move-in. Returns up to 5 matches with addressId. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["query"],
        properties: {
          query: { type: "string", minLength: 2, maxLength: 80, description: "Part of the street address, as the visitor wrote it." },
        },
      },
      execute: (args) => App.page.findAddress(args.query),
    };
  }

  static goToSectionAction() {
    return {
      name: "go_to_section",
      description: "Show a section of this page: home, account, move, lookup or fees.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["section"],
        properties: {
          section: { type: "string", enum: ["home", "account", "move", "lookup", "fees"], description: "The section to show." },
        },
      },
      execute: (args) => App.page.goTo(args.section),
    };
  }

  static openSignInAction() {
    return {
      name: "open_sign_in",
      description: "Open the gas account sign-in form at the top of the page for the visitor. It never signs anyone in.",
      effect: "write",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.openSignIn(),
    };
  }

  static transferAction() {
    return {
      name: "transfer_gas_service",
      description: "Call it only when the visitor asks. Move the signed-in visitor's gas service to a new home on a date, with a turn-on appointment there. Find the address with website_find_gas_address first and use its addressId. Ask morning or afternoon if not said. The browser shows the visitor the details, including that an adult must be home, to confirm. Returns the confirmation number and appointment, or ok false with the gas company's reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["moveDate", "addressId", "appointment"],
        properties: {
          moveDate: { type: "string", format: "date", minLength: 10, maxLength: 10, description: "Move date as YYYY-MM-DD: a weekday within moveDates." },
          addressId: { type: "string", enum: GasStore.addressIds(), description: "The new home's addressId from website_find_gas_address." },
          appointment: { type: "string", enum: ["AM", "PM"], description: "Turn-on appointment: AM (8 am to 12 pm) or PM (12 pm to 4 pm)." },
        },
      },
      execute: (args) => App.page.transfer(args.moveDate, args.addressId, args.appointment),
    };
  }
}

export const registerActions = SiteActions.registerActions;
