// The actions Desert Peak Gas shares with partner sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When a partner's assistant
// calls the gas company's network, the bridge loads this module in a hidden frame on the
// gas company's origin, which has no page. Only names in the manifest's "actions.agentTools" reach the
// partner's agents.
//
// Shared: one public read (fees and rules for moving) and one write, moving gas service,
// which opens the gas company's own window (service-window.js). Nothing here returns anything
// about one customer.
import { GasStore } from "../js/gas-store.js";
import { PARTNER_ORIGINS } from "../js/partners.js";
import { ServiceWindow } from "./service-window.js";

/**
 * Registers the gas company's shared read and its shared write.
 */
class BridgeActions {
  /**
   * The sites allowed to call the read: the partner sites, as exact origins. The read
   * returns only public facts, but it is shared with the gas company's partners only.
   */
  static CALLERS = PARTNER_ORIGINS;

  static registerActions(actions) {
    actions.register(BridgeActions.servicesAction());
    actions.register(ServiceWindow.definition());
  }

  /**
   * The shared read. Same name and input as the page's own action (site-actions.js).
   */
  static servicesAction() {
    return {
      name: "get_gas_services",
      description: "Read Desert Peak Gas's public facts about moving gas service: service area, connection fee, deposit rule, allowed move dates with today's date, turn-on appointment windows, what happens on moving day, the final bill, gas leak safety and contacts. Nothing about any one customer. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: BridgeActions.readServices,
    };
  }

  /**
   * Public facts from a fresh store, with the gas company's home page link.
   */
  static readServices() {
    const info = new GasStore().publicInfo();
    return { ...info, homePage: new URL("../", import.meta.url).href };
  }
}

export const registerActions = BridgeActions.registerActions;
