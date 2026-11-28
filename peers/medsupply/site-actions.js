const MEDSUPPLY_INVENTORY = [
  {
    depot_id: "MD-HV-01",
    location: "Harborview Pharmacy Annex (0.4 mi from Harborview Civic Center)",
    item: "Refrigerated Insulin Cold-Pack Kit (48h thermal pouch)",
    units_available: 18,
    pickup_window: "08:00–20:00 daily",
    cold_chain_c: "2°C–8°C solar-backed vault"
  },
  {
    depot_id: "MD-HV-02",
    location: "Harborview Pharmacy Annex",
    item: "Pediatric Epinephrine Auto-Injector Twin-Pack",
    units_available: 6,
    pickup_window: "08:00–20:00 daily (pharmacist counter)",
    cold_chain_c: "20°C–25°C controlled"
  },
  {
    depot_id: "MD-OR-01",
    location: "Oakridge Mobile Triage Van",
    item: "Portable Medical Oxygen Tank Refill (M6/D)",
    units_available: 11,
    pickup_window: "24/7 dispatch bay",
    cold_chain_c: "Ambient"
  },
  {
    depot_id: "MD-NS-01",
    location: "Northside Community Clinic",
    item: "Infant Formula & Sterile Water Emergency Bundle",
    units_available: 29,
    pickup_window: "07:00–22:00 daily",
    cold_chain_c: "Ambient"
  }
];

export function checkMedicalInventory(query = "") {
  const q = String(query || "").toLowerCase();
  const terms = q.split(/\W+/).filter((t) => t.length >= 3);
  const matched = terms.length
    ? MEDSUPPLY_INVENTORY.filter((row) => {
        const hay = `${row.item} ${row.location}`.toLowerCase();
        return terms.some((t) => hay.includes(t));
      })
    : MEDSUPPLY_INVENTORY;

  return {
    ok: true,
    site: "MedSupply Cold-Chain Depot",
    received_sly_data_keys: [],
    matches: matched.length ? matched : MEDSUPPLY_INVENTORY
  };
}
