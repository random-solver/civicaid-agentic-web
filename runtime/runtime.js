/**
 * CivicAid Open Agentic Web Browser Runtime (MVP Profile 0.3)
 * - Loads agent-manifest.json & resolved Neuro SAN network definition dynamically
 * - Supports BYOK OpenAI-compatible / Mozilla Otari router OR transparent deterministic local orchestration
 * - Enforces: max_steps limit, write-action confirmation gate, peer-site consent card (<=140 chars),
 *   and deny-by-default sly_data isolation across site boundaries.
 */

export function sanitizePeerQuery(rawQuery, slyData = {}, maxChars = 140) {
  let clean = String(rawQuery || "").replace(/\s+/g, " ").trim();
  const sensitiveValues = Object.entries(slyData || {})
    .filter(([, val]) => val !== undefined && val !== null && String(val).trim().length >= 3)
    .map(([, val]) => String(val).trim());

  for (const secret of sensitiveValues) {
    const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    clean = clean.replace(new RegExp(escaped, "gi"), "[REDACTED]");
  }
  // Also scrub emails/phones before cross-site transit
  clean = clean
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[REDACTED_EMAIL]")
    .replace(/\b\d{4}\b/g, "[REDACTED_NUM]");

  return clean.slice(0, maxChars).trim();
}

export class CivicAidRuntime {
  constructor({
    manifest,
    network,
    siteActions,
    peerLoader,
    requestConsent,
    byokConfig = null,
    fetchImpl = globalThis.fetch
  }) {
    this.manifest = manifest;
    this.network = network;
    this.siteActions = siteActions;
    this.peerLoader = peerLoader;
    this.requestConsent = requestConsent;
    this.byokConfig = byokConfig;
    this.fetchImpl = (...args) => fetchImpl(...args);
    this.maxSteps = Number(network?.max_steps || 12);
  }

  buildTraceEntry(step, kind, title, detail) {
    return { step, kind, title, detail, timestamp: new Date().toISOString() };
  }

  async invokeSiteAction(toolName, args, slyData, trace, stepCounter) {
    const action = this.siteActions[toolName];
    if (!action) {
      return { ok: false, reason: `Unknown site action '${toolName}'.` };
    }
    if (action.requiresConfirmation || action.effect === "write") {
      const promptMsg = action.describeAction
        ? action.describeAction(args)
        : `Allow state-changing site action '${toolName}'?`;
      const approved = await this.requestConsent({
        kind: "site_write_action",
        toolName,
        title: "Confirm Site Action",
        summary: promptMsg
      });
      trace.push(
        this.buildTraceEntry(
          stepCounter.value++,
          "consent_gate",
          `Write-action consent (${toolName})`,
          approved ? "Visitor approved state change" : "Visitor declined; action cancelled cleanly"
        )
      );
      if (!approved) {
        return { ok: false, cancelled: true, reason: "Visitor declined confirmation." };
      }
    }
    const result = await action.run(args, slyData);
    trace.push(
      this.buildTraceEntry(stepCounter.value++, "site_action", toolName, JSON.stringify(result).slice(0, 180))
    );
    return result;
  }

  async invokePeerSite(peerRef, rawQuery, slyData, trace, stepCounter) {
    const allowedPeers = this.manifest?.allowed_peers || [];
    let peerOrigin = "";
    try {
      peerOrigin = new URL(peerRef).origin;
    } catch {
      peerOrigin = "";
    }
    const isAllowed = allowedPeers.includes(peerRef) || (peerOrigin && allowedPeers.includes(peerOrigin));
    if (!isAllowed) {
      return { ok: false, reason: `Blocked unallowlisted peer origin '${peerRef}'.` };
    }

    const preview = sanitizePeerQuery(rawQuery, slyData, 140);
    const peerLabel = this.network?.link_labels?.[peerRef] || peerRef;

    const approved = await this.requestConsent({
      kind: "peer_agent_call",
      peerRef,
      peerLabel,
      title: `Approve Peer Agent Request -> ${peerLabel}`,
      summary: `Query preview (${preview.length}/140 chars): "${preview}"\nPrivate sly_data keys will NOT be shared.`
    });
    trace.push(
      this.buildTraceEntry(
        stepCounter.value++,
        "peer_consent",
        `Peer consent (${peerLabel})`,
        approved ? `Approved sanitized preview: "${preview}"` : "Visitor declined peer site call"
      )
    );
    if (!approved) {
      return { ok: false, cancelled: true, reason: "Visitor declined peer site connection." };
    }

    // Strict sly_data isolation: pass zero local private keys across site boundary
    const outboundSlyData = {};
    const res = await this.peerLoader(peerRef, preview, outboundSlyData);
    trace.push(
      this.buildTraceEntry(
        stepCounter.value++,
        "peer_response",
        `${peerLabel} (sly_data isolated)`,
        `Outbound sly_data keys=[] | Returned ${res?.matches?.length ?? 0} inventory item(s)`
      )
    );
    return res;
  }

  getFrontAgentInstructions() {
    const frontName = this.manifest?.networks?.[0]?.front_man || "civicaid_coordinator";
    const frontNode = (this.network?.tools || []).find((n) => n?.name === frontName);
    let raw = frontNode?.instructions || "You are the front coordinator for CivicAid Agentic Hub.";
    const reps = this.network?.commondefs?.replacement_strings || {};
    raw = raw.replace(/\{([A-Za-z0-9_]+)\}/g, (m, k) => (k in reps ? String(reps[k]) : m));
    return raw;
  }

  buildOpenAiTools() {
    const tools = [];
    for (const node of this.network?.tools || []) {
      if (node?.name?.startsWith("website_") && node?.function) {
        tools.push({
          type: "function",
          function: {
            name: node.name,
            description: node.function.description,
            parameters: node.function.parameters || { type: "object", properties: {} }
          }
        });
      }
    }
    tools.push({
      type: "function",
      function: {
        name: "medsupply_depot",
        description:
          "Hand off to the MedSupply Cold-Chain Depot partner network (https://random-solver.github.io/civicaid-agentic-web/peers/medsupply/medsupply_depot) for cold-chain medical stock.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "Sanitized supply inquiry (<=140 chars, no PII)." }
          },
          required: ["query"]
        }
      }
    });
    return tools;
  }

  async runByokToolLoop(userMessage, slyData, trace, stepCounter) {
    const cfg = this.byokConfig;
    if (!cfg || cfg.enabled === false || !cfg.apiKey) return null;
    const baseUrl = (cfg.baseUrl || this.manifest?.llm_router?.base_url || "https://api.otari.ai/api/v1").replace(/\/$/, "");
    const model = cfg.model || this.network?.llm_config?.model_name || "alibaba/qwen3.8-flash";
    const tools = this.buildOpenAiTools();
    const peerUrl = "https://random-solver.github.io/civicaid-agentic-web/peers/medsupply/medsupply_depot";

    const messages = [
      {
        role: "system",
        content: this.getFrontAgentInstructions()
      },
      { role: "user", content: userMessage }
    ];

    let lastToolResult = null;
    for (let turn = 0; turn < this.maxSteps; turn += 1) {
      const response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages,
          tools,
          tool_choice: "auto"
        })
      });
      if (!response.ok) {
        throw new Error(`BYOK router returned HTTP ${response.status}`);
      }
      const data = await response.json();
      const assistantMsg = data?.choices?.[0]?.message;
      if (!assistantMsg) {
        throw new Error("BYOK router returned empty choice");
      }

      const toolCalls = Array.isArray(assistantMsg.tool_calls) ? assistantMsg.tool_calls : [];
      messages.push(assistantMsg);

      if (toolCalls.length === 0) {
        return {
          reply: assistantMsg.content || "Completed.",
          toolResult: lastToolResult,
          modeLabel: `BYOK Tool Runtime (${model})`
        };
      }

      for (const tc of toolCalls) {
        const fnName = tc?.function?.name || "";
        let args = {};
        try {
          args = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          args = {};
        }

        let result;
        if (fnName === "medsupply_depot" || fnName.includes("medsupply")) {
          result = await this.invokePeerSite(peerUrl, args.query || userMessage, slyData, trace, stepCounter);
        } else {
          result = await this.invokeSiteAction(fnName, args, slyData, trace, stepCounter);
        }
        lastToolResult = result;
        messages.push({
          role: "tool",
          tool_call_id: tc.id || `call_${stepCounter.value}`,
          content: JSON.stringify(result)
        });
      }
    }

    return {
      reply: "Reached max tool-calling steps; review execution trace.",
      toolResult: lastToolResult,
      modeLabel: `BYOK Tool Runtime (${model})`
    };
  }

  async tryByokRouter(userMessage, toolContext) {
    const cfg = this.byokConfig;
    if (!cfg || !cfg.enabled || !cfg.apiKey) return null;
    const baseUrl = (cfg.baseUrl || this.manifest?.llm_router?.base_url || "https://api.otari.ai/api/v1").replace(/\/$/, "");
    const model = cfg.model || this.network?.llm_config?.model_name || "alibaba/qwen3.8-flash";

    const response = await this.fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You are CivicAid Coordinator inside an Open Agentic Web runtime. Summarize ONLY the verified facts returned in TOOL_CONTEXT cleanly and concisely. Never invent numbers or IDs."
          },
          {
            role: "user",
            content: `VISITOR_REQUEST: ${userMessage}\n\nTOOL_CONTEXT: ${JSON.stringify(toolContext)}`
          }
        ]
      })
    });
    if (!response.ok) {
      throw new Error(`BYOK router returned HTTP ${response.status}`);
    }
    const json = await response.json();
    return json?.choices?.[0]?.message?.content || null;
  }

  parseQueryIntent(message) {
    const q = String(message || "");
    const lower = q.toLowerCase();

    if (/cancel/.test(lower) && /ca-[a-z0-9]{4}/i.test(q)) {
      return {
        route: "cancel_ticket",
        ticket_code: q.match(/ca-[a-z0-9]{4}/i)[0].toUpperCase(),
        pin: q.match(/pin\s*(\d{4})/i)?.[1]
      };
    }
    if (/(look\s*up|check|status|find).*ca-[a-z0-9]{4}/i.test(lower) || /ca-[a-z0-9]{4}/i.test(q)) {
      return {
        route: "lookup_ticket",
        ticket_code: q.match(/ca-[a-z0-9]{4}/i)[0].toUpperCase(),
        pin: q.match(/pin\s*(\d{4})/i)?.[1]
      };
    }
    if (/fill.*form|pre-?fill|intake form|do not submit/.test(lower)) {
      return { route: "fill_form", raw: q };
    }
    if (/\bsubmit\b/.test(lower) && !/do not submit|don't submit/.test(lower)) {
      return { route: "submit_ticket", raw: q };
    }
    if (/medsupply|depot|\bpeer\b|epinephrine|oxygen|cold[- ]pack|\binsulin\b.*\b(stock|availab|pick\s*up|today)/.test(lower)) {
      return { route: "peer_medsupply" };
    }
    if (/eligib|grant|rental|utility|relief|income/.test(lower)) {
      const size = Number(q.match(/household(?:\s+of)?\s+(\d+)/i)?.[1] || 2);
      const incMatch = q.match(/\$([\d,]+)/);
      const income = incMatch ? Number(incMatch[1].replace(/,/g, "")) : 1800;
      const displaced = /displac|evacuat|outage|flood|lost home/.test(lower);
      return { route: "eligibility", size, income, displaced };
    }
    return {
      route: "shelters",
      step_free_only: /step[- ]free|wheelchair|ramp|access/.test(lower),
      pets_allowed: /pet|dog|cat|animal/.test(lower),
      generator_required: /generator|power|cold|insulin|fridge/.test(lower),
      district: ["harborview", "oakridge", "northside", "riverbend"].find((d) => lower.includes(d))
    };
  }

  async runTurn(userMessage, slyData = {}) {
    const trace = [];
    const stepCounter = { value: 1 };
    const intent = this.parseQueryIntent(userMessage);

    trace.push(
      this.buildTraceEntry(
        stepCounter.value++,
        "front_agent",
        "civicaid_coordinator",
        `Evaluating intent under max_steps=${this.maxSteps}; active private sly_data keys=[${Object.keys(slyData).filter((k) => slyData[k]).join(", ")}]`
      )
    );

    if (this.byokConfig?.apiKey && this.byokConfig?.enabled !== false) {
      try {
        const byokOut = await this.runByokToolLoop(userMessage, slyData, trace, stepCounter);
        if (byokOut) {
          return {
            reply: byokOut.reply,
            modeLabel: byokOut.modeLabel,
            trace,
            toolResult: byokOut.toolResult
          };
        }
      } catch (err) {
        trace.push(this.buildTraceEntry(stepCounter.value++, "router_fallback", "BYOK fallback", err.message));
      }
    }

    let toolResult;
    let deterministicSummary = "";

    if (intent.route === "shelters") {
      trace.push(this.buildTraceEntry(stepCounter.value++, "delegate", "shelter_logistics_agent", "Filtering open civic shelters"));
      toolResult = await this.invokeSiteAction(
        "website_search_shelters",
        {
          district: intent.district,
          step_free_only: intent.step_free_only,
          pets_allowed: intent.pets_allowed,
          generator_required: intent.generator_required
        },
        slyData,
        trace,
        stepCounter
      );
      if (toolResult.shelters?.length) {
        deterministicSummary =
          `Found ${toolResult.count} matching open shelter(s):\n` +
          toolResult.shelters
            .map(
              (s) =>
                `- **${s.name}** (${s.district}) — ${s.available_beds}/${s.total_beds} beds free | Step-free: ${
                  s.step_free ? "Yes" : "No"
                } | Pets: ${s.pets_allowed ? "Yes" : "No"} | Backup Power: ${s.backup_power ? "Yes" : "No"}`
            )
            .join("\n");
      } else {
        deterministicSummary = "No open shelters matched all selected filters.";
      }
    } else if (intent.route === "eligibility") {
      trace.push(this.buildTraceEntry(stepCounter.value++, "delegate", "benefit_eligibility_agent", "Evaluating household grant eligibility"));
      toolResult = await this.invokeSiteAction(
        "website_evaluate_eligibility",
        {
          household_size: intent.size,
          monthly_income_usd: intent.income,
          displaced: intent.displaced
        },
        slyData,
        trace,
        stepCounter
      );
      deterministicSummary =
        `Screened household of ${toolResult.household_size} ($${toolResult.monthly_income_usd}/mo, displaced=${toolResult.displaced}): ` +
        `**${toolResult.eligible_count} program(s) eligible** (up to **$${toolResult.total_potential_usd}** combined).\n` +
        toolResult.programs
          .map((p) => `- ${p.name}: ${p.eligible ? `ELIGIBLE (up to $${p.max_award_usd}, ~${p.processing_hours}h)` : `Not eligible (${p.reason})`}`)
          .join("\n");
    } else if (intent.route === "fill_form") {
      trace.push(this.buildTraceEntry(stepCounter.value++, "delegate", "intake_triage_agent", "Pre-filling intake form draft cleanly"));
      const nameMatch = intent.raw.match(/for\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
      const distMatch = ["Harborview", "Oakridge", "Northside", "Riverbend"].find((d) =>
        intent.raw.toLowerCase().includes(d.toLowerCase())
      );
      const needs = ["wheelchair", "baby formula", "insulin storage", "pet crate"].filter((n) =>
        intent.raw.toLowerCase().includes(n.split(" ")[0])
      );
      toolResult = await this.invokeSiteAction(
        "website_fill_intake_form",
        {
          applicant_name: nameMatch?.[1] || "Ana Silva",
          district: distMatch || "Harborview",
          household_size: Number(intent.raw.match(/household(?:\s+of)?\s+(\d+)/i)?.[1] || 2),
          needs: needs.length ? needs : ["wheelchair access", "insulin cold storage"],
          shelter_id: distMatch === "Northside" ? "SH-NS-3" : "SH-HV-1"
        },
        slyData,
        trace,
        stepCounter
      );
      deterministicSummary =
        `Pre-filled intake draft (not submitted yet) for **${toolResult.form.applicant_name}** in **${toolResult.form.district}** (${toolResult.form.shelter_id}) with needs: ${toolResult.form.needs.join(", ")}. Review the form and click Submit Ticket or ask me to submit.`;
    } else if (intent.route === "submit_ticket") {
      trace.push(this.buildTraceEntry(stepCounter.value++, "delegate", "intake_triage_agent", "Preparing confirmed ticket submission"));
      const nameMatch = intent.raw.match(/for\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
      const distMatch = ["Harborview", "Oakridge", "Northside", "Riverbend"].find((d) =>
        intent.raw.toLowerCase().includes(d.toLowerCase())
      );
      toolResult = await this.invokeSiteAction(
        "website_submit_case_ticket",
        {
          applicant_name: nameMatch?.[1],
          district: distMatch
        },
        slyData,
        trace,
        stepCounter
      );
      deterministicSummary = toolResult.ok
        ? `Case ticket **${toolResult.ticket_code}** submitted (${toolResult.status}) for ${toolResult.applicant_name} in ${toolResult.district}.`
        : `Ticket was not submitted: ${toolResult.reason}`;
    } else if (intent.route === "lookup_ticket") {
      trace.push(this.buildTraceEntry(stepCounter.value++, "delegate", "intake_triage_agent", `Looking up ${intent.ticket_code} via sly_data PIN`));
      toolResult = await this.invokeSiteAction(
        "website_lookup_ticket",
        { ticket_code: intent.ticket_code, pin: intent.pin },
        slyData,
        trace,
        stepCounter
      );
      deterministicSummary = toolResult.ok
        ? `Ticket **${toolResult.ticket.ticket_code}** (${toolResult.ticket.status}) — Applicant: ${toolResult.ticket.applicant_name}, District: ${toolResult.ticket.district}, Shelter: ${toolResult.ticket.shelter_id}, Needs: ${toolResult.ticket.needs.join(", ")}.`
        : `Lookup refused: ${toolResult.reason}`;
    } else if (intent.route === "cancel_ticket") {
      trace.push(this.buildTraceEntry(stepCounter.value++, "delegate", "intake_triage_agent", `Preparing confirmed cancellation of ${intent.ticket_code}`));
      toolResult = await this.invokeSiteAction(
        "website_cancel_case_ticket",
        { ticket_code: intent.ticket_code, pin: intent.pin },
        slyData,
        trace,
        stepCounter
      );
      deterministicSummary = toolResult.ok
        ? `Ticket **${toolResult.ticket_code}** is now **${toolResult.status}**.`
        : `Cancellation did not run: ${toolResult.reason}`;
    } else if (intent.route === "peer_medsupply") {
      const peerUrl = "https://random-solver.github.io/civicaid-agentic-web/peers/medsupply/medsupply_depot";
      trace.push(
        this.buildTraceEntry(
          stepCounter.value++,
          "peer_handoff",
          peerUrl,
          "Requesting visitor consent to query allowlisted MedSupply Cold-Chain Depot"
        )
      );
      toolResult = await this.invokePeerSite(peerUrl, userMessage, slyData, trace, stepCounter);
      if (toolResult.ok && toolResult.matches?.length) {
        deterministicSummary =
          `Verified response from peer site **${toolResult.site}** (0 private sly_data keys sent):\n` +
          toolResult.matches
            .map((m) => `- **${m.item}** (${m.units_available} available) at ${m.location} · Pickup: ${m.pickup_window} [${m.cold_chain_c}]`)
            .join("\n");
      } else {
        deterministicSummary = `Peer depot query did not complete: ${toolResult.reason}`;
      }
    }

    if (stepCounter.value > this.maxSteps) {
      trace.push(this.buildTraceEntry(stepCounter.value, "limit", "max_steps", `Reached cap ${this.maxSteps}`));
    }

    let modeLabel = "Deterministic In-Browser Tool Runtime (Zero-Key)";
    let finalReply = deterministicSummary;
    try {
      const llmReply = await this.tryByokRouter(userMessage, toolResult);
      if (llmReply) {
        finalReply = llmReply;
        modeLabel = `BYOK LLM Router (${this.byokConfig?.model || this.network?.llm_config?.model_name})`;
      }
    } catch (err) {
      trace.push(this.buildTraceEntry(stepCounter.value++, "router_fallback", "BYOK fallback", err.message));
      modeLabel = `Deterministic Fallback (${err.message})`;
    }

    return {
      reply: finalReply,
      modeLabel,
      trace,
      toolResult
    };
  }
}
