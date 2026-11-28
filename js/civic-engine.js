import { HUB_DISTRICTS, INITIAL_SHELTERS, INITIAL_TICKETS, RELIEF_PROGRAMS } from "./civic-data.js";

export function createCivicStore(seedTickets = INITIAL_TICKETS) {
  const shelters = INITIAL_SHELTERS.map((s) => ({ ...s }));
  const tickets = new Map(seedTickets.map((t) => [t.ticket_code.toUpperCase(), { ...t, needs: [...t.needs] }]));
  let draftForm = {
    applicant_name: "",
    district: "Harborview",
    household_size: 1,
    needs: [],
    shelter_id: ""
  };

  function searchShelters({ district, step_free_only, pets_allowed, generator_required } = {}) {
    const distNorm = district ? String(district).trim().toLowerCase() : "";
    const filtered = shelters.filter((s) => {
      if (s.status !== "open" || s.available_beds <= 0) return false;
      if (distNorm && !s.district.toLowerCase().includes(distNorm)) return false;
      if (step_free_only && !s.step_free) return false;
      if (pets_allowed && !s.pets_allowed) return false;
      if (generator_required && !s.backup_power) return false;
      return true;
    });
    return {
      ok: true,
      count: filtered.length,
      shelters: filtered
    };
  }

  function evaluateEligibility({ household_size, monthly_income_usd, displaced = false } = {}) {
    const size = Number(household_size);
    const income = Number(monthly_income_usd);
    if (!Number.isFinite(size) || size < 1 || !Number.isInteger(size)) {
      return { ok: false, reason: "household_size must be a positive integer." };
    }
    if (!Number.isFinite(income) || income < 0) {
      return { ok: false, reason: "monthly_income_usd must be a non-negative number." };
    }
    const programs = RELIEF_PROGRAMS.map((p) => {
      const cap = p.base_income_limit_usd + (size - 1) * p.per_extra_member_usd;
      const income_ok = income <= cap;
      const displacement_ok = !p.requires_displacement || Boolean(displaced);
      const eligible = income_ok && displacement_ok;
      let reason = "Eligible";
      if (!income_ok) reason = `Household income ($${income}) exceeds $${cap} cap for size ${size}.`;
      else if (!displacement_ok) reason = "Requires verified temporary displacement.";
      return {
        id: p.id,
        name: p.name,
        eligible,
        max_award_usd: eligible ? p.max_award_usd : 0,
        income_threshold_usd: cap,
        processing_hours: p.processing_hours,
        reason
      };
    });
    const eligiblePrograms = programs.filter((p) => p.eligible);
    const totalPotentialUsd = eligiblePrograms.reduce((acc, p) => acc + p.max_award_usd, 0);
    return {
      ok: true,
      household_size: size,
      monthly_income_usd: income,
      displaced: Boolean(displaced),
      eligible_count: eligiblePrograms.length,
      total_potential_usd: totalPotentialUsd,
      programs
    };
  }

  function getDraftForm() {
    return { ...draftForm, needs: [...draftForm.needs] };
  }

  function fillIntakeForm({ applicant_name, district, household_size, needs, shelter_id } = {}) {
    if (applicant_name !== undefined) draftForm.applicant_name = String(applicant_name).trim();
    if (district !== undefined && district !== "") {
      const matchDist = HUB_DISTRICTS.find((d) => d.toLowerCase() === String(district).trim().toLowerCase());
      draftForm.district = matchDist || String(district).trim();
    }
    if (household_size !== undefined && Number(household_size) >= 1) {
      draftForm.household_size = Math.floor(Number(household_size));
    }
    if (Array.isArray(needs)) {
      draftForm.needs = needs.map((n) => String(n).trim()).filter(Boolean);
    }
    if (shelter_id !== undefined) draftForm.shelter_id = String(shelter_id).trim();
    return {
      ok: true,
      draft_only: true,
      message: "Intake form updated on page (not submitted yet).",
      form: getDraftForm()
    };
  }

  function submitCaseTicket({ applicant_name, district, household_size = 1, needs = [], shelter_id = "", pin = "7420" } = {}) {
    const name = String(applicant_name || draftForm.applicant_name || "").trim();
    const dist = String(district || draftForm.district || "").trim();
    if (!name) return { ok: false, reason: "applicant_name is required to submit a case ticket." };
    if (!dist) return { ok: false, reason: "district is required to submit a case ticket." };

    const code = `CA-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const record = {
      ticket_code: code,
      applicant_name: name,
      district: dist,
      household_size: Math.max(1, Math.floor(Number(household_size || draftForm.household_size || 1))),
      needs: Array.isArray(needs) && needs.length ? [...needs] : [...draftForm.needs],
      shelter_id: String(shelter_id || draftForm.shelter_id || "SH-HV-1"),
      status: "SUBMITTED",
      created_at: new Date().toISOString(),
      pin: String(pin || "7420")
    };
    tickets.set(code, record);
    return {
      ok: true,
      ticket_code: record.ticket_code,
      status: record.status,
      district: record.district,
      shelter_id: record.shelter_id,
      applicant_name: record.applicant_name
    };
  }

  function lookupTicket({ ticket_code, pin } = {}) {
    const code = String(ticket_code || "").trim().toUpperCase();
    if (!code) return { ok: false, reason: "ticket_code is required." };
    const found = tickets.get(code);
    if (!found) return { ok: false, reason: `Ticket ${code} was not found.` };
    if (!pin || String(pin).trim() !== found.pin) {
      return { ok: false, reason: "Private case PIN mismatch (supplied via sly_data)." };
    }
    const { pin: _redacted, ...safeView } = found;
    return { ok: true, ticket: safeView };
  }

  function cancelCaseTicket({ ticket_code, pin } = {}) {
    const code = String(ticket_code || "").trim().toUpperCase();
    const found = tickets.get(code);
    if (!found) return { ok: false, reason: `Ticket ${code} was not found.` };
    if (!pin || String(pin).trim() !== found.pin) {
      return { ok: false, reason: "Private case PIN mismatch; cannot cancel." };
    }
    if (found.status === "CANCELLED") {
      return { ok: false, reason: `Ticket ${code} is already cancelled.` };
    }
    found.status = "CANCELLED";
    found.cancelled_at = new Date().toISOString();
    return {
      ok: true,
      ticket_code: found.ticket_code,
      status: found.status,
      cancelled_at: found.cancelled_at
    };
  }

  function listTicketsPublic() {
    return Array.from(tickets.values()).map(({ pin: _pin, ...rest }) => rest);
  }

  function getHubState() {
    return {
      ok: true,
      districts: [...HUB_DISTRICTS],
      open_shelters: shelters.filter((s) => s.status === "open").length,
      total_available_beds: shelters.reduce((acc, s) => acc + s.available_beds, 0),
      programs: RELIEF_PROGRAMS.map((p) => ({ id: p.id, name: p.name, max_award_usd: p.max_award_usd })),
      shelters: shelters.map((s) => ({ ...s }))
    };
  }

  return {
    searchShelters,
    evaluateEligibility,
    getDraftForm,
    fillIntakeForm,
    submitCaseTicket,
    lookupTicket,
    cancelCaseTicket,
    listTicketsPublic,
    getHubState
  };
}
