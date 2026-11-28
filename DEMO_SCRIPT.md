# CivicAid Agentic Hub — Spoken `< 2 Minute` YouTube Demo Script

> **Cognizant Open Agentic Web Challenge Rule:** The demo video **must be under 2 minutes**, **show the live site running in a real browser**, **include your own human voice** (not AI-generated TTS), and be uploaded publicly to YouTube before submitting on Devpost (`https://cognizant-agenticweb.devpost.com/`).

### Shot List (~95 seconds total)
1. **0:00–0:20 — Open Live Site & Spec Artifacts:**
   - Open `https://random-solver.github.io/civicaid-agentic-web/`.
   - Say: *"Hi, I'm Sohardh, and this is CivicAid Agentic Hub, built for the Open Agentic Web Challenge. Everything runs statically in the visitor's browser using open web standards—publishing `agent-manifest.json`, a resolved Neuro SAN `civicaid_hub.network.json`, and an allowlisted peer site `MedSupply Depot` over CORS."*
   - Briefly click the `agent-manifest.json` pill in the top bar to show the live JSON manifest, then return to the main app.
2. **0:20–0:45 — Multi-Agent Routing & Live DOM Pre-Fill:**
   - Click sample chip #1 (*step-free, pet-friendly shelters with backup generator*). Point out the grounded results and execution trace (`civicaid_coordinator -> shelter_logistics_agent -> website_search_shelters`).
   - Click sample chip #3 (*Fill intake form for Ana Silva... do not submit yet*). Switch to the **Intake & Ticket** tab to show the form fields filled cleanly without creating a ticket yet.
3. **0:45–1:15 — Trust Boundary, Write Confirmation & Cross-Site Peer `sly_data` Isolation:**
   - Click sample chip #4 (*Ask MedSupply Depot peer site...*). Show the **Trust Boundary Consent Modal** previewing the sanitized `<= 140`-character query with zero `sly_data` keys shared. Click **Approve** and point out `Outbound sly_data keys=[]` in the Execution Trace.
   - Open **⚙ BYOK Model / Otari** briefly to show Mozilla Otari / OpenAI-compatible BYOK configuration stored only in browser `localStorage`.
4. **1:15–1:35 — Community Conformance Auditor:**
   - Open the **OAW Auditor** tab and click **Run Spec Audit** on `./agent-manifest.json` to show all `MVP Profile 0.3` checks passing (`CONFORMANT (0 errors)`).
   - Say: *"We also packaged the pure ES-module OAW Conformance Auditor and CLI so any developer can validate their agentic site before publishing. Thanks!"*
