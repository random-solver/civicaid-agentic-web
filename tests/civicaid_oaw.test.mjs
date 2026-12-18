import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createCivicStore } from "../js/civic-engine.js";
import { createSiteActions } from "../site-actions.js";
import { CivicAidRuntime, sanitizePeerQuery } from "../runtime/runtime.js";
import { validateAgentSiteManifest, validateNetworkGraph } from "../runtime/validator.js";
import { checkMedicalInventory } from "../peers/medsupply/site-actions.js";

const rootDir = path.resolve(import.meta.dirname, "..");
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(rootDir, rel), "utf8"));

test("CivicAid and MedSupply manifests and Neuro SAN graphs conform to MVP Profile 0.3", () => {
  const manifest = readJson("agent-manifest.json");
  const network = readJson("civicaid_hub.network.json");
  const mAudit = validateAgentSiteManifest(manifest, "agent-manifest.json");
  assert.equal(mAudit.conformant, true, mAudit.errors.join("; "));
  const nAudit = validateNetworkGraph(network, manifest.networks[0].front_man, manifest);
  assert.equal(nAudit.conformant, true, nAudit.errors.join("; "));

  const peerManifest = readJson("peers/medsupply/agent-manifest.json");
  const peerNet = readJson("peers/medsupply/medsupply_depot.network.json");
  const pmAudit = validateAgentSiteManifest(peerManifest, "peers/medsupply/agent-manifest.json");
  assert.equal(pmAudit.conformant, true, pmAudit.errors.join("; "));
  const pnAudit = validateNetworkGraph(peerNet, peerManifest.networks[0].front_man, peerManifest);
  assert.equal(pnAudit.conformant, true, pnAudit.errors.join("; "));
});

test("shelter filtering and deterministic eligibility calculation return exact grounded results", () => {
  const store = createCivicStore();
  const s = store.searchShelters({ step_free_only: true, pets_allowed: true, generator_required: true });
  assert.equal(s.ok, true);
  assert.equal(s.count, 2);
  assert.deepEqual(
    s.shelters.map((x) => x.id),
    ["SH-HV-1", "SH-NS-3"]
  );

  const elig = store.evaluateEligibility({ household_size: 3, monthly_income_usd: 1950, displaced: true });
  assert.equal(elig.ok, true);
  assert.equal(elig.eligible_count, 3);
  assert.equal(elig.total_potential_usd, 2680);
});

test("write actions enforce explicit consent gate and declining leaves ticket state untouched", async () => {
  const manifest = readJson("agent-manifest.json");
  const network = readJson("civicaid_hub.network.json");
  const store = createCivicStore();
  const actions = createSiteActions(store);

  const decliningRuntime = new CivicAidRuntime({
    manifest,
    network,
    siteActions: actions,
    peerLoader: async () => ({ ok: false }),
    requestConsent: async () => false
  });
  const declined = await decliningRuntime.runTurn("Cancel ticket CA-7K2M with PIN 4819", { case_pin: "4819" });
  assert.match(declined.reply, /did not run|declined/i);
  const verifyStillActive = store.lookupTicket({ ticket_code: "CA-7K2M", pin: "4819" });
  assert.equal(verifyStillActive.ticket.status, "ACTIVE_TRIAGE");

  const approvingRuntime = new CivicAidRuntime({
    manifest,
    network,
    siteActions: actions,
    peerLoader: async () => ({ ok: false }),
    requestConsent: async () => true
  });
  const approved = await approvingRuntime.runTurn("Cancel ticket CA-7K2M with PIN 4819", { case_pin: "4819" });
  assert.match(approved.reply, /CANCELLED/);
  assert.equal(store.lookupTicket({ ticket_code: "CA-7K2M", pin: "4819" }).ticket.status, "CANCELLED");
});

test("peer site calls require consent, cap query preview to <=140 chars, and isolate sly_data", async () => {
  const manifest = readJson("agent-manifest.json");
  const network = readJson("civicaid_hub.network.json");
  const store = createCivicStore();
  const actions = createSiteActions(store);

  const leakedChecks = [];
  let seenConsentPrompt = null;
  const rt = new CivicAidRuntime({
    manifest,
    network,
    siteActions: actions,
    requestConsent: async (c) => {
      seenConsentPrompt = c;
      return true;
    },
    peerLoader: async (_ref, sanitizedQuery, outboundSlyData) => {
      leakedChecks.push({ sanitizedQuery, outboundSlyData });
      return checkMedicalInventory(sanitizedQuery);
    }
  });

  const secretSly = {
    case_pin: "9941",
    medical_notes: "Type1DiabetesSecret",
    phone: "555-0199"
  };
  const preview = sanitizePeerQuery(
    "Check MedSupply depot for insulin cold-pack stock near Harborview for Type1DiabetesSecret contact ana@example.com pin 9941 " +
      "x".repeat(80),
    secretSly,
    140
  );
  assert.ok(preview.length <= 140);
  assert.equal(preview.includes("9941"), false);
  assert.equal(preview.includes("Type1DiabetesSecret"), false);
  assert.equal(preview.includes("ana@example.com"), false);

  const out = await rt.runTurn(
    "Ask MedSupply Depot whether insulin cold-packs and pediatric epinephrine are in stock; private note Type1DiabetesSecret PIN 9941",
    secretSly
  );
  assert.ok(seenConsentPrompt && seenConsentPrompt.kind === "peer_agent_call");
  assert.equal(leakedChecks.length, 1);
  assert.deepEqual(leakedChecks[0].outboundSlyData, {});
  assert.equal(leakedChecks[0].sanitizedQuery.includes("Type1DiabetesSecret"), false);
  assert.equal(leakedChecks[0].sanitizedQuery.includes("9941"), false);
  assert.match(out.reply, /MedSupply Cold-Chain Depot/i);
  assert.match(out.reply, /Insulin/i);
});

test("intake form fill mutates draft without submitting a ticket", async () => {
  const manifest = readJson("agent-manifest.json");
  const network = readJson("civicaid_hub.network.json");
  const store = createCivicStore();
  const rt = new CivicAidRuntime({
    manifest,
    network,
    siteActions: createSiteActions(store),
    peerLoader: async () => ({ ok: false }),
    requestConsent: async () => {
      throw new Error("read-only form fill should not trigger write confirmation");
    }
  });

  const beforeCount = store.listTicketsPublic().length;
  const out = await rt.runTurn(
    "Fill the intake form for Ana Silva in Harborview District needing wheelchair access and insulin storage, do not submit yet."
  );
  assert.equal(store.listTicketsPublic().length, beforeCount);
  assert.equal(store.getDraftForm().applicant_name, "Ana Silva");
  assert.match(out.reply, /not submitted yet/i);
});

test("BYOK tool-calling loop sends OpenAI tools, executes site action, and preserves final model reply", async () => {
  const manifest = readJson("agent-manifest.json");
  const network = readJson("civicaid_hub.network.json");
  const store = createCivicStore();
  const seenRequests = [];

  const rt = new CivicAidRuntime({
    manifest,
    network,
    siteActions: createSiteActions(store),
    peerLoader: async () => ({ ok: false }),
    requestConsent: async () => true,
    byokConfig: {
      enabled: true,
      baseUrl: "https://api.otari.ai/api/v1",
      model: "alibaba/qwen3.8-flash",
      apiKey: "otk_test_fake_key_never_leaked"
    },
    fetchImpl: async function (_url, opts) {
      assert.equal(this, undefined);
      const body = JSON.parse(opts.body);
      seenRequests.push(body);
      if (seenRequests.length === 1) {
        return {
          ok: true,
          json: async () => ({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "call_1",
                      type: "function",
                      function: {
                        name: "website_search_shelters",
                        arguments: JSON.stringify({ step_free_only: true })
                      }
                    }
                  ]
                }
              }
            ]
          })
        };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                role: "assistant",
                content: "Checked step-free shelters. Stage1-marker-ok"
              }
            }
          ]
        })
      };
    }
  });

  const out = await rt.runTurn("Find step-free shelters");
  assert.equal(seenRequests.length, 2);
  assert.match(seenRequests[0].messages[0].content, /CivicAid Agentic Hub/);
  assert.ok(Array.isArray(seenRequests[0].tools) && seenRequests[0].tools.length >= 7);
  const toolMsg = seenRequests[1].messages.find((m) => m.role === "tool");
  assert.ok(toolMsg && JSON.parse(toolMsg.content).ok === true);
  assert.equal(out.reply, "Checked step-free shelters. Stage1-marker-ok");
  assert.equal(JSON.stringify(out.trace).includes("otk_test_fake_key"), false);
});
