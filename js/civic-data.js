export const HUB_DISTRICTS = ["Harborview", "Oakridge", "Northside", "Riverbend"];

export const INITIAL_SHELTERS = [
  {
    id: "SH-HV-1",
    name: "Harborview Civic Resilience Center",
    district: "Harborview",
    address: "410 Maritime Blvd, Harborview",
    status: "open",
    available_beds: 28,
    total_beds: 80,
    step_free: true,
    pets_allowed: true,
    backup_power: true,
    cold_storage: true,
    hours: "24/7 staffed",
    notes: "Wheelchair ramps, pet kennels, solar + diesel generator, and pharmacy cold-box."
  },
  {
    id: "SH-OR-2",
    name: "Oakridge High Gymnasium Shelter",
    district: "Oakridge",
    address: "88 Cedarcrest Ave, Oakridge",
    status: "open",
    available_beds: 42,
    total_beds: 120,
    step_free: true,
    pets_allowed: false,
    backup_power: true,
    cold_storage: false,
    hours: "24/7 staffed",
    notes: "Accessible ground-floor showers, hot meals, charging bay, no animal wing."
  },
  {
    id: "SH-NS-3",
    name: "Northside Family Annex & Animal Haven",
    district: "Northside",
    address: "1920 Pinehurst Rd, Northside",
    status: "open",
    available_beds: 14,
    total_beds: 45,
    step_free: true,
    pets_allowed: true,
    backup_power: true,
    cold_storage: true,
    hours: "06:00–23:00 intake",
    notes: "Family suites, pet crates, infant formula station, nurse triage desk."
  },
  {
    id: "SH-RB-4",
    name: "Riverbend Community Library Warming Hall",
    district: "Riverbend",
    address: "15 Canal St, Riverbend",
    status: "open",
    available_beds: 19,
    total_beds: 40,
    step_free: false,
    pets_allowed: false,
    backup_power: false,
    cold_storage: false,
    hours: "08:00–22:00 day center",
    notes: "Upper hall via stairs; daytime warming, charging, and legal aid clinic."
  }
];

export const RELIEF_PROGRAMS = [
  {
    id: "PRG-RENTAL",
    name: "Emergency Housing & Hotel Voucher Grant",
    max_award_usd: 1850,
    base_income_limit_usd: 2200,
    per_extra_member_usd: 450,
    requires_displacement: true,
    processing_hours: 24,
    summary: "Short-term motel/rental bridge for households displaced by outage, flood, or structural hazard."
  },
  {
    id: "PRG-UTILITY",
    name: "Critical Power & Utility Continuity Stipend",
    max_award_usd: 480,
    base_income_limit_usd: 2600,
    per_extra_member_usd: 500,
    requires_displacement: false,
    processing_hours: 12,
    summary: "Immediate utility bill / medical power backup reimbursement for low-to-moderate income households."
  },
  {
    id: "PRG-NUTRITION",
    name: "Emergency Food & Infant Care Card",
    max_award_usd: 350,
    base_income_limit_usd: 2400,
    per_extra_member_usd: 420,
    requires_displacement: false,
    processing_hours: 6,
    summary: "Prepaid grocery/infant supply card issued on verification of household size."
  }
];

export const INITIAL_TICKETS = [
  {
    ticket_code: "CA-7K2M",
    applicant_name: "Mateo Pell",
    district: "Harborview",
    household_size: 2,
    needs: ["temporary housing", "utility stipend"],
    shelter_id: "SH-HV-1",
    status: "ACTIVE_TRIAGE",
    created_at: "2026-11-27T18:10:00Z",
    pin: "4819"
  }
];
