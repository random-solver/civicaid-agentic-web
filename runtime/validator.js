/**
 * Pure ES-module Open Agentic Web (MVP Profile 0.3) conformance auditor.
 * Validates agent-manifest.json, resolved Neuro SAN network definitions, schemas,
 * private-context (sly_data) deny-by-default rules, peer policies, and live HTTP CORS.
 */

export function validateAgentSiteManifest(manifest, sourceLabel = "agent-manifest.json") {
  const errors = [];
  const warnings = [];
  const checks = [];

  const pass = (name, detail) => checks.push({ name, status: "PASS", detail });
  const fail = (name, detail) => {
    checks.push({ name, status: "FAIL", detail });
    errors.push(`${sourceLabel}: ${detail}`);
  };
  const warn = (name, detail) => {
    checks.push({ name, status: "WARN", detail });
    warnings.push(`${sourceLabel}: ${detail}`);
  };

  if (!manifest || typeof manifest !== "object") {
    fail("manifest_json", "Manifest must be a valid JSON object.");
    return { conformant: false, errors, warnings, checks };
  }

  if (typeof manifest.brand === "string" && manifest.brand.trim()) {
    pass("manifest_brand", `Brand declared: ${manifest.brand}`);
  } else {
    fail("manifest_brand", "Manifest missing non-empty string 'brand'.");
  }

  if (!Array.isArray(manifest.networks) || manifest.networks.length === 0) {
    fail("manifest_networks", "Manifest must declare at least one entry in 'networks'.");
  } else {
    for (const [idx, net] of manifest.networks.entries()) {
      if (!net?.name || !net?.front_man || !net?.hocon) {
        fail(`network_${idx}`, `networks[${idx}] must specify 'name', 'front_man', and 'hocon'.`);
      } else {
        pass(
          `network_${idx}`,
          `Network '${net.name}' declares front_man '${net.front_man}' -> '${net.hocon}'.`
        );
      }
    }
  }

  if (manifest.peer_policy && typeof manifest.peer_policy === "object") {
    pass("peer_policy", `Peer policy mode '${manifest.peer_policy.mode || "default"}' declared.`);
  } else {
    warn("peer_policy", "Missing explicit 'peer_policy' metadata block.");
  }

  if (manifest.linking?.protocol === "nsdeploy-link/v1") {
    pass("linking_protocol", "Declares nsdeploy-link/v1 linking metadata.");
  } else {
    warn("linking_protocol", "Linking protocol is not 'nsdeploy-link/v1'.");
  }

  if (manifest.llm_router?.base_url) {
    pass("llm_router", `Default pluggable router configured (${manifest.llm_router.base_url}).`);
  }

  return { conformant: errors.length === 0, errors, warnings, checks };
}

export function validateNetworkGraph(network, expectedFrontMan, manifest) {
  const errors = [];
  const warnings = [];
  const checks = [];

  const pass = (name, detail) => checks.push({ name, status: "PASS", detail });
  const fail = (name, detail) => {
    checks.push({ name, status: "FAIL", detail });
    errors.push(detail);
  };

  if (!network || typeof network !== "object") {
    fail("network_json", "Resolved network artifact must be a JSON object.");
    return { conformant: false, errors, warnings, checks };
  }

  if (!network.metadata?.description) {
    fail("network_metadata", "Network definition missing 'metadata.description'.");
  } else {
    pass("network_metadata", "Network metadata description present.");
  }

  if (typeof network.max_steps === "number" && network.max_steps > 0 && network.max_steps <= 32) {
    pass("execution_limits", `Bounded execution limit max_steps=${network.max_steps}.`);
  } else {
    fail("execution_limits", "Network must define positive numeric 'max_steps' safety limit.");
  }

  if (!Array.isArray(network.tools) || network.tools.length === 0) {
    fail("tools_array", "Network 'tools' must be a non-empty array of agents/tools.");
    return { conformant: false, errors, warnings, checks };
  }

  const byName = new Map(network.tools.map((t) => [t.name, t]));
  const frontName = expectedFrontMan || network.tools[0]?.name;
  const frontAgent = byName.get(frontName);

  if (!frontAgent) {
    fail("front_agent", `Front agent '${frontName}' not found in tools[].`);
  } else {
    pass("front_agent", `Front agent '${frontName}' resolves in tools[].`);
  }

  // Validate tool schemas and edges
  const allowedPeers = new Set(Array.isArray(manifest?.allowed_peers) ? manifest.allowed_peers : []);
  let writeActionsCount = 0;
  let guardedWriteActions = 0;

  for (const node of network.tools) {
    if (!node?.name || !node?.function?.description || !node?.function?.parameters) {
      fail(`schema_${node?.name || "unnamed"}`, `Node '${node?.name}' missing JSON Schema function/parameters.`);
      continue;
    }
    const params = node.function.parameters;
    if (params.type !== "object" || typeof params.properties !== "object") {
      fail(`schema_obj_${node.name}`, `Node '${node.name}' parameters must be JSON Schema type 'object'.`);
    }
    if (node.effect === "write") {
      writeActionsCount += 1;
      if (node.requires_confirmation === true) guardedWriteActions += 1;
    }
    for (const ref of node.tools || []) {
      const looksExternal = ref.startsWith("./") || ref.startsWith("http://") || ref.startsWith("https://");
      if (looksExternal) {
        let origin = "";
        try {
          origin = new URL(ref).origin;
        } catch {
          origin = "";
        }
        const authorized = allowedPeers.has(ref) || (origin && allowedPeers.has(origin));
        if (allowedPeers.size > 0 && !authorized) {
          fail(`peer_ref_${ref}`, `Peer reference '${ref}' on '${node.name}' is not listed in manifest.allowed_peers.`);
        } else {
          pass(`peer_ref_${ref}`, `Peer link '${ref}' authorized by manifest.allowed_peers.`);
        }
      } else if (!byName.has(ref)) {
        fail(`edge_${node.name}_${ref}`, `Tool reference '${ref}' from '${node.name}' is unresolved.`);
      }
    }
  }

  if (writeActionsCount === 0 || guardedWriteActions === writeActionsCount) {
    pass("write_consent_guards", `All ${writeActionsCount} write site actions require visitor confirmation.`);
  } else {
    fail("write_consent_guards", `${writeActionsCount - guardedWriteActions} write action(s) lack 'requires_confirmation: true'.`);
  }

  if (network.sly_data_policy?.mode === "deny_by_default" && Array.isArray(network.sly_data_policy.cross_site_outbound_allow)) {
    pass(
      "sly_data_boundary",
      `sly_data deny-by-default enforced; outbound peer keys=${network.sly_data_policy.cross_site_outbound_allow.length}.`
    );
  } else {
    fail("sly_data_boundary", "Missing explicit deny_by_default 'sly_data_policy' with 'cross_site_outbound_allow'.");
  }

  return { conformant: errors.length === 0, errors, warnings, checks };
}

export async function auditAgentSiteUrl(manifestUrl, fetchImpl = fetch) {
  const checks = [];
  const errors = [];
  const warnings = [];
  const resolvedManifestUrl =
    typeof globalThis.location?.href === "string"
      ? new URL(manifestUrl, globalThis.location.href).href
      : manifestUrl;

  let res;
  try {
    res = await fetchImpl(resolvedManifestUrl, { headers: { Accept: "application/json" } });
  } catch (err) {
    return {
      conformant: false,
      manifestUrl: resolvedManifestUrl,
      errors: [`Fetch failed for ${resolvedManifestUrl}: ${err.message}`],
      warnings: [],
      checks: [{ name: "manifest_fetch", status: "FAIL", detail: err.message }]
    };
  }

  if (!res.ok) {
    return {
      conformant: false,
      manifestUrl: resolvedManifestUrl,
      errors: [`HTTP ${res.status} fetching ${resolvedManifestUrl}`],
      warnings: [],
      checks: [{ name: "manifest_http", status: "FAIL", detail: `HTTP ${res.status}` }]
    };
  }

  const acao = res.headers.get("access-control-allow-origin");
  if (acao) {
    checks.push({ name: "cors_header", status: "PASS", detail: `Access-Control-Allow-Origin: ${acao}` });
  } else {
    warnings.push("Missing Access-Control-Allow-Origin header on manifest response.");
    checks.push({ name: "cors_header", status: "WARN", detail: "Access-Control-Allow-Origin header absent" });
  }

  const manifest = await res.json();
  const mAudit = validateAgentSiteManifest(manifest, resolvedManifestUrl);
  checks.push(...mAudit.checks);
  errors.push(...mAudit.errors);
  warnings.push(...mAudit.warnings);

  const primaryNet = manifest.networks?.[0];
  if (primaryNet?.hocon) {
    const netUrl = new URL(primaryNet.hocon, resolvedManifestUrl).href;
    const netRes = await fetchImpl(netUrl, { headers: { Accept: "application/json" } });
    if (!netRes.ok) {
      errors.push(`HTTP ${netRes.status} fetching resolved network ${netUrl}`);
      checks.push({ name: "network_fetch", status: "FAIL", detail: `HTTP ${netRes.status}` });
    } else {
      const netJson = await netRes.json();
      const nAudit = validateNetworkGraph(netJson, primaryNet.front_man, manifest);
      checks.push(...nAudit.checks);
      errors.push(...nAudit.errors);
      warnings.push(...nAudit.warnings);
    }
  }

  return {
    conformant: errors.length === 0,
    manifestUrl,
    brand: manifest.brand || "Unknown",
    errors,
    warnings,
    checks
  };
}
