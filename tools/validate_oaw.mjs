#!/usr/bin/env node
/**
 * Community Open Agentic Web (MVP Profile 0.3) Conformance Auditor CLI.
 * Audits either a local static agent-site folder OR any public HTTPS agent-manifest.json URL.
 *
 * Usage:
 *   node tools/validate_oaw.mjs .
 *   node tools/validate_oaw.mjs https://random-solver.github.io/civicaid-agentic-web/agent-manifest.json
 */

import fs from "node:fs";
import path from "node:path";
import { auditAgentSiteUrl, validateAgentSiteManifest, validateNetworkGraph } from "../runtime/validator.js";

const target = process.argv[2] || ".";

async function auditLocalDir(dirPath) {
  const root = path.resolve(dirPath);
  const manifestPath = path.join(root, "agent-manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing agent-manifest.json in ${root}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const mAudit = validateAgentSiteManifest(manifest, manifestPath);
  const checks = [...mAudit.checks];
  const errors = [...mAudit.errors];
  const warnings = [...mAudit.warnings];

  const primary = manifest.networks?.[0];
  if (primary?.hocon) {
    const netPath = path.resolve(root, primary.hocon);
    if (!fs.existsSync(netPath)) {
      errors.push(`Missing resolved network definition: ${netPath}`);
    } else {
      const net = JSON.parse(fs.readFileSync(netPath, "utf8"));
      const nAudit = validateNetworkGraph(net, primary.front_man, manifest);
      checks.push(...nAudit.checks);
      errors.push(...nAudit.errors);
      warnings.push(...nAudit.warnings);
    }
  }

  for (const imp of manifest.linking?.imports || []) {
    if (imp.manifest?.startsWith("./")) {
      const peerPath = path.resolve(root, imp.manifest);
      if (!fs.existsSync(peerPath)) {
        errors.push(`Missing linked peer manifest: ${peerPath}`);
      } else {
        const peerManifest = JSON.parse(fs.readFileSync(peerPath, "utf8"));
        const pmAudit = validateAgentSiteManifest(peerManifest, peerPath);
        checks.push(...pmAudit.checks);
        errors.push(...pmAudit.errors);
        warnings.push(...pmAudit.warnings);
      }
    }
  }

  return { conformant: errors.length === 0, brand: manifest.brand, checks, errors, warnings };
}

async function main() {
  const report = /^https?:\/\//i.test(target) ? await auditAgentSiteUrl(target) : await auditLocalDir(target);
  console.log(`OAW Conformance Audit — ${report.brand || target}`);
  for (const c of report.checks) {
    console.log(`  [${c.status}] ${c.name}: ${c.detail}`);
  }
  if (report.warnings.length) {
    console.log(`Warnings (${report.warnings.length}): ${report.warnings.join(" | ")}`);
  }
  if (report.errors.length) {
    console.error(`Errors (${report.errors.length}):\n  - ${report.errors.join("\n  - ")}`);
    process.exit(1);
  }
  console.log("RESULT: CONFORMANT (MVP Profile 0.3, 0 errors)");
}

main().catch((err) => {
  console.error("AUDIT ERROR:", err.message);
  process.exit(1);
});
