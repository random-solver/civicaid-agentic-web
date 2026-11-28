# CivicAid Agentic Hub

**Open Agentic Website (`MVP Profile 0.3`) & Community Spec Conformance Auditor** for disaster relief triage, shelter routing, emergency benefit screening, and consent-gated peer medical depot queries—built for the **Cognizant Open Agentic Web Challenge**.

- **Live Agentic Web Site (GitHub Pages + CORS):** https://random-solver.github.io/civicaid-agentic-web/
- **Public Manifest:** https://random-solver.github.io/civicaid-agentic-web/agent-manifest.json
- **Resolved Network Graph:** https://random-solver.github.io/civicaid-agentic-web/civicaid_hub.network.json
- **Linked Peer Agent Site:** https://random-solver.github.io/civicaid-agentic-web/peers/medsupply/agent-manifest.json
- **License:** [Apache License 2.0](./LICENSE)

---

## Architecture (Open Agentic Web `MVP Profile 0.3`)

```text
Visitor Browser (No Backend Required)
  ├── Static Publications (CORS-Enabled)
  │     ├── agent-manifest.json          (front_man, llm_router, allowed_peers, linking)
  │     ├── civicaid_hub.network.json    (Resolved Neuro SAN JSON graph, max_steps=12)
  │     ├── .well-known/nsdeploy*.json   (Protocol discovery descriptors)
  │     └── peers/medsupply/*            (Allowlisted peer Cold-Chain Medical Depot)
  ├── In-Browser Agent Runtime (runtime/runtime.js)
  │     ├── Front Agent: civicaid_coordinator
  │     ├── Specialists: shelter_logistics_agent | benefit_eligibility_agent | intake_triage_agent
  │     ├── Pluggable Inference: Mozilla Otari / OpenAI-compatible BYOK (localStorage) OR Deterministic Tool Runtime
  │     └── Trust Boundaries:
  │           • Write-action Confirmation Modal before submitting/canceling tickets
  │           • Peer-link Consent Card showing sanitized <=140-char preview
  │           • Strict sly_data deny-by-default isolation (PINs & medical notes stay local)
  └── Community Tool: OAW Conformance Auditor (runtime/validator.js + tools/validate_oaw.mjs)
```

---

## Community Tool Shared Back to Ecosystem

To help other builders test Open Agentic Web conformance before deploying, this repository ships both an in-browser **OAW Auditor** tab (`runtime/validator.js`) and a zero-dependency Node CLI (`tools/validate_oaw.mjs`):

```bash
node tools/validate_oaw.mjs .
node tools/validate_oaw.mjs https://random-solver.github.io/civicaid-agentic-web/agent-manifest.json
```

---

## Local Run & Verification

Serve over HTTP (required for ES modules & relative `fetch`), or run directly with Node 20+:

```bash
# Run full test suite (conformance, filtering, eligibility, consent gates, sly_data isolation)
node --test tests/civicaid_oaw.test.mjs

# Audit local spec artifacts
node tools/validate_oaw.mjs .

# Serve locally with standard static server
npx serve . -p 8080 --cors
```

### Pluggable BYOK Model Setup (Optional)
Open **⚙ BYOK Model / Otari** in the top bar to connect a Mozilla Otari (`https://api.otari.ai/api/v1`) or OpenAI-compatible key stored strictly in `localStorage`. When disabled or unconfigured, the app runs deterministically across all site actions with zero external API keys committed.
