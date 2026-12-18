import { createCivicStore } from "./civic-engine.js";
import { createSiteActions } from "../site-actions.js";
import { CivicAidRuntime } from "../runtime/runtime.js";
import { auditAgentSiteUrl } from "../runtime/validator.js";
import { checkMedicalInventory } from "../peers/medsupply/site-actions.js";

const store = createCivicStore();
let runtime = null;

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderShelters() {
  const district = document.getElementById("filter-district").value;
  const step_free_only = document.getElementById("filter-stepfree").checked;
  const pets_allowed = document.getElementById("filter-pets").checked;
  const generator_required = document.getElementById("filter-power").checked;

  const res = store.searchShelters({ district, step_free_only, pets_allowed, generator_required });
  const list = document.getElementById("shelter-list");
  document.getElementById("shelter-summary-badge").textContent = `${res.count} open`;

  list.innerHTML = res.shelters.length
    ? res.shelters
        .map(
          (s) => `
      <div class="shelter-item">
        <div class="shelter-top">
          <span>${esc(s.name)} <small class="muted">(${esc(s.id)})</small></span>
          <span>${s.available_beds}/${s.total_beds} beds</span>
        </div>
        <div class="muted">${esc(s.district)} · ${esc(s.address)} · ${esc(s.hours)}</div>
        <div class="shelter-tags">
          <span class="tag">Step-free: ${s.step_free ? "Yes" : "No"}</span>
          <span class="tag">Pets: ${s.pets_allowed ? "Yes" : "No"}</span>
          <span class="tag">Generator: ${s.backup_power ? "Yes" : "No"}</span>
          <span class="tag">Cold-Box: ${s.cold_storage ? "Yes" : "No"}</span>
        </div>
      </div>`
        )
        .join("")
    : `<p class="muted">No open shelters matched the current filters.</p>`;
}

function renderEligibility(res) {
  const box = document.getElementById("elig-results");
  if (!res.ok) {
    box.textContent = res.reason;
    return;
  }
  box.innerHTML = `
    <strong>Eligible for ${res.eligible_count} program(s) · Up to $${res.total_potential_usd} total</strong>
    <ul>
      ${res.programs
        .map(
          (p) =>
            `<li><strong>${esc(p.name)}</strong>: ${
              p.eligible ? `ELIGIBLE ($${p.max_award_usd}, ~${p.processing_hours}h)` : esc(p.reason)
            }</li>`
        )
        .join("")}
    </ul>`;
}

function askVisitorConsent({ title, summary }) {
  return new Promise((resolve) => {
    const modal = document.getElementById("consent-modal");
    document.getElementById("consent-title").textContent = title;
    document.getElementById("consent-summary").textContent = summary;
    modal.hidden = false;

    const cleanup = (decision) => {
      modal.hidden = true;
      approveBtn.removeEventListener("click", onApprove);
      declineBtn.removeEventListener("click", onDecline);
      resolve(decision);
    };
    const approveBtn = document.getElementById("consent-approve-btn");
    const declineBtn = document.getElementById("consent-decline-btn");
    const onApprove = () => cleanup(true);
    const onDecline = () => cleanup(false);
    approveBtn.addEventListener("click", onApprove);
    declineBtn.addEventListener("click", onDecline);
  });
}

function getByokConfig() {
  try {
    return JSON.parse(localStorage.getItem("civicaid_byok_v1") || "null");
  } catch {
    return null;
  }
}

function saveByokConfig(cfg) {
  localStorage.setItem("civicaid_byok_v1", JSON.stringify(cfg));
}

function appendChatMessage(role, text) {
  const log = document.getElementById("chat-log");
  const div = document.createElement("div");
  div.className = `msg ${role === "user" ? "msg-user" : "msg-agent"}`;
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

function renderTrace(trace) {
  const el = document.getElementById("trace-list");
  el.innerHTML = trace
    .map(
      (t) =>
        `<div class="trace-item">[#${t.step} ${esc(t.kind)}] <strong>${esc(t.title)}</strong>: ${esc(t.detail)}</div>`
    )
    .join("");
}

async function runAudit(url) {
  const out = document.getElementById("audit-output");
  out.textContent = "Auditing agent manifest & resolved network…";
  const report = await auditAgentSiteUrl(url);
  out.innerHTML =
    `<div class="audit-item"><strong>${esc(report.brand || url)}</strong> — ${
      report.conformant ? "CONFORMANT (0 errors)" : `FAILED (${report.errors.length} error(s))`
    }</div>` +
    report.checks
      .map((c) => `<div class="audit-item">[${esc(c.status)}] <strong>${esc(c.name)}</strong>: ${esc(c.detail)}</div>`)
      .join("");
}

async function init() {
  renderShelters();
  renderEligibility(store.evaluateEligibility({ household_size: 3, monthly_income_usd: 1950, displaced: true }));

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  ["filter-district", "filter-stepfree", "filter-pets", "filter-power"].forEach((id) => {
    document.getElementById(id).addEventListener("change", renderShelters);
  });

  document.getElementById("elig-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const res = store.evaluateEligibility({
      household_size: Number(document.getElementById("elig-size").value),
      monthly_income_usd: Number(document.getElementById("elig-income").value),
      displaced: document.getElementById("elig-displaced").checked
    });
    renderEligibility(res);
  });

  document.getElementById("intake-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const needs = document
      .getElementById("intake-needs")
      .value.split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const args = {
      applicant_name: document.getElementById("intake-name").value,
      district: document.getElementById("intake-district").value,
      shelter_id: document.getElementById("intake-shelter").value,
      household_size: Number(document.getElementById("intake-size").value)
    };
    const approved = await askVisitorConsent({
      title: "Confirm Intake Submission",
      summary: `Submit intake ticket for "${args.applicant_name}" in ${args.district} (${args.shelter_id})?`
    });
    if (!approved) return;
    const res = store.submitCaseTicket({
      ...args,
      needs,
      pin: document.getElementById("intake-pin").value
    });
    const banner = document.getElementById("intake-status");
    banner.hidden = false;
    banner.textContent = res.ok
      ? `Ticket submitted: ${res.ticket_code} (${res.status}). Use your PIN to lookup or cancel.`
      : res.reason;
    if (res.ok) document.getElementById("lookup-code").value = res.ticket_code;
  });

  document.getElementById("lookup-btn").addEventListener("click", () => {
    const res = store.lookupTicket({
      ticket_code: document.getElementById("lookup-code").value,
      pin: document.getElementById("lookup-pin").value
    });
    document.getElementById("ticket-output").textContent = JSON.stringify(res, null, 2);
  });

  document.getElementById("cancel-ticket-btn").addEventListener("click", async () => {
    const code = document.getElementById("lookup-code").value;
    const ok = await askVisitorConsent({
      title: "Confirm Ticket Cancellation",
      summary: `Cancel open case ticket ${code}?`
    });
    if (!ok) return;
    const res = store.cancelCaseTicket({
      ticket_code: code,
      pin: document.getElementById("lookup-pin").value
    });
    document.getElementById("ticket-output").textContent = JSON.stringify(res, null, 2);
  });

  const [manifest, network] = await Promise.all([
    fetch("./agent-manifest.json").then((r) => r.json()),
    fetch("./civicaid_hub.network.json").then((r) => r.json())
  ]);

  const actions = createSiteActions(store, (eventType, payload) => {
    if (eventType === "intake_form_filled") {
      document.getElementById("intake-name").value = payload.applicant_name || "";
      document.getElementById("intake-district").value = payload.district || "Harborview";
      document.getElementById("intake-shelter").value = payload.shelter_id || "SH-HV-1";
      document.getElementById("intake-size").value = String(payload.household_size || 1);
      document.getElementById("intake-needs").value = (payload.needs || []).join(", ");
    } else if (eventType === "eligibility_evaluated") {
      renderEligibility(payload);
    } else if (eventType === "ticket_changed") {
      renderShelters();
    }
  });

  runtime = new CivicAidRuntime({
    manifest,
    network,
    siteActions: actions,
    byokConfig: getByokConfig(),
    requestConsent: askVisitorConsent,
    peerLoader: async (peerRef, sanitizedQuery) => {
      // Dynamically fetch peer agent manifest and resolved network over CORS, then run peer read action
      const baseDirUrl = peerRef.endsWith(".json")
        ? new URL(".", new URL(peerRef, window.location.href)).href
        : peerRef.replace(/[^/]+$/, "");
      const peerManifest = await fetch(new URL("agent-manifest.json", baseDirUrl).href).then((r) => r.json());
      const peerNetUrl = new URL(peerManifest.networks[0].hocon, new URL("agent-manifest.json", baseDirUrl)).href;
      await fetch(peerNetUrl).then((r) => r.json());
      return checkMedicalInventory(sanitizedQuery);
    }
  });

  const samples = manifest.networks?.[0]?.sample_queries || [];
  const chips = document.getElementById("sample-queries");
  chips.innerHTML = samples
    .map((q) => `<button class="chip-btn" type="button">${esc(q)}</button>`)
    .join("");
  chips.querySelectorAll(".chip-btn").forEach((btn, i) => {
    btn.addEventListener("click", () => {
      document.getElementById("chat-input").value = samples[i];
      document.getElementById("chat-form").requestSubmit();
    });
  });

  document.getElementById("chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("chat-input");
    const msg = input.value.trim();
    if (!msg) return;
    input.value = "";
    appendChatMessage("user", msg);
    const slyData = {
      case_pin: document.getElementById("lookup-pin").value || document.getElementById("intake-pin").value,
      household_income_usd: Number(document.getElementById("elig-income").value)
    };
    const out = await runtime.runTurn(msg, slyData);
    document.getElementById("runtime-mode-pill").textContent = out.modeLabel;
    appendChatMessage("agent", out.reply);
    renderTrace(out.trace);
  });

  document.getElementById("run-audit-btn").addEventListener("click", () => {
    runAudit(document.getElementById("audit-url").value);
  });
  runAudit("./agent-manifest.json");

  // BYOK inline & modal wiring
  const settingsModal = document.getElementById("settings-modal");
  const inlineKeyInput = document.getElementById("inline-apikey");
  const inlineKeySaveBtn = document.getElementById("inline-key-save");
  const apiKeyInput = document.getElementById("cfg-apikey");
  const enabledCheckbox = document.getElementById("cfg-enabled");
  const baseUrlInput = document.getElementById("cfg-baseurl");
  const modelInput = document.getElementById("cfg-model");

  const applyByokConfig = (rawKey, enabledOverride = null) => {
    const apiKey = String(rawKey || "").trim();
    const enabled = enabledOverride !== null ? enabledOverride : Boolean(apiKey);
    const cfg = {
      enabled,
      baseUrl: baseUrlInput.value.trim() || "https://api.otari.ai/api/v1",
      model: modelInput.value.trim() || "alibaba/qwen3.8-flash",
      apiKey
    };
    inlineKeyInput.value = apiKey;
    apiKeyInput.value = apiKey;
    enabledCheckbox.checked = enabled;
    saveByokConfig(cfg);
    runtime.byokConfig = cfg;
    document.getElementById("runtime-mode-pill").textContent =
      cfg.enabled && cfg.apiKey ? `BYOK Ready (${cfg.model})` : "Deterministic Local Mode";
  };

  const saved = getByokConfig();
  if (saved) {
    if (saved.baseUrl) baseUrlInput.value = saved.baseUrl;
    if (saved.model) modelInput.value = saved.model;
    applyByokConfig(saved.apiKey || "", Boolean(saved.enabled));
  }

  inlineKeySaveBtn.addEventListener("click", () => {
    applyByokConfig(inlineKeyInput.value, Boolean(inlineKeyInput.value.trim()));
  });
  inlineKeyInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      applyByokConfig(inlineKeyInput.value, Boolean(inlineKeyInput.value.trim()));
    }
  });
  apiKeyInput.addEventListener("input", () => {
    if (apiKeyInput.value.trim()) {
      enabledCheckbox.checked = true;
    }
  });
  document.getElementById("open-settings-btn").addEventListener("click", () => {
    settingsModal.hidden = false;
  });
  document.getElementById("close-settings-btn").addEventListener("click", () => {
    settingsModal.hidden = true;
  });
  document.getElementById("settings-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const apiKey = apiKeyInput.value.trim();
    applyByokConfig(apiKey, Boolean(apiKey) || enabledCheckbox.checked);
    settingsModal.hidden = true;
  });
}

init();
