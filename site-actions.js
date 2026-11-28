import { createCivicStore } from "./js/civic-engine.js";

export function createSiteActions(store = createCivicStore(), onUiSync = null) {
  const sync = (eventType, payload) => {
    if (typeof onUiSync === "function") onUiSync(eventType, payload);
  };

  return {
    website_get_hub_state: {
      effect: "read",
      requiresConfirmation: false,
      run: async () => store.getHubState()
    },
    website_search_shelters: {
      effect: "read",
      requiresConfirmation: false,
      run: async (args) => store.searchShelters(args)
    },
    website_evaluate_eligibility: {
      effect: "read",
      requiresConfirmation: false,
      run: async (args) => {
        const res = store.evaluateEligibility(args);
        sync("eligibility_evaluated", res);
        return res;
      }
    },
    website_fill_intake_form: {
      effect: "read",
      requiresConfirmation: false,
      run: async (args) => {
        const res = store.fillIntakeForm(args);
        sync("intake_form_filled", res.form);
        return res;
      }
    },
    website_submit_case_ticket: {
      effect: "write",
      requiresConfirmation: true,
      describeAction: (args) =>
        `Submit intake ticket for "${args.applicant_name || store.getDraftForm().applicant_name}" in ${
          args.district || store.getDraftForm().district
        } (shelter ${args.shelter_id || store.getDraftForm().shelter_id || "SH-HV-1"})`,
      run: async (args, slyData) => {
        const res = store.submitCaseTicket({ ...args, pin: slyData?.case_pin });
        if (res.ok) sync("ticket_changed", res);
        return res;
      }
    },
    website_lookup_ticket: {
      effect: "read",
      requiresConfirmation: false,
      run: async (args, slyData) =>
        store.lookupTicket({
          ticket_code: args?.ticket_code,
          pin: args?.pin || slyData?.case_pin
        })
    },
    website_cancel_case_ticket: {
      effect: "write",
      requiresConfirmation: true,
      describeAction: (args) => `Cancel open civic case ticket ${String(args.ticket_code || "").toUpperCase()}`,
      run: async (args, slyData) => {
        const res = store.cancelCaseTicket({
          ticket_code: args?.ticket_code,
          pin: args?.pin || slyData?.case_pin
        });
        if (res.ok) sync("ticket_changed", res);
        return res;
      }
    }
  };
}
