// The actions the City of Sunvale shares with partner sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When a partner's assistant
// calls the City's network, the bridge loads this module in a hidden frame on the City's
// origin, which has no page. Only names in the manifest's "actions.agentTools" reach the
// partner's agents.
//
// Shared: one public read (fees and rules for moving) and one write, moving City services,
// which opens the City's own window (transfer-window.js). Nothing here returns anything
// about one customer.
import { CityStore } from "../js/city-store.js";
import { PARTNER_ORIGINS } from "../js/partners.js";
import { TransferWindow } from "./transfer-window.js";

/**
 * Registers the City's shared read and its shared write.
 */
class BridgeActions {
  /**
   * The sites allowed to call the read: the partner sites, as exact origins. The read
   * returns only public facts, but it is shared with the City's partners only.
   */
  static CALLERS = PARTNER_ORIGINS;

  static registerActions(actions) {
    actions.register(BridgeActions.servicesAction());
    actions.register(TransferWindow.definition());
  }

  /**
   * The shared read. Same name and input as the page's own action (site-actions.js).
   */
  static servicesAction() {
    return {
      name: "get_city_services",
      description: "Read the City's public facts about moving City services: services, service area, transfer fee, deposit rule, allowed move dates with today's date, what happens on moving day, the final bill and contacts. Nothing about any one customer. Changes nothing.",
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
   * Public facts from a fresh store, with the City's home page link.
   */
  static readServices() {
    const info = new CityStore().publicInfo();
    return { ...info, homePage: new URL("../", import.meta.url).href };
  }
}

export const registerActions = BridgeActions.registerActions;
