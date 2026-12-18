import fs from "node:fs";
import path from "node:path";
import { usesIntelligentAssistant } from "./intelligent-assistant-config.mjs";

function usesAapMock(env = process.env) {
  return !/^(0|false|no|off)$/i.test(env.AAP_MOCK ?? "1");
}

export function platformOverlayPath(root) {
  return path.join(root, "overlay/dynamic-plugins.platform.nfs.yaml");
}

function loadOverlayDoc(root, yaml) {
  const file = platformOverlayPath(root);
  if (!fs.existsSync(file)) {
    throw new Error(
      `Missing ${file}; committed platform OCI list for nfs-dev`
    );
  }
  return yaml.load(fs.readFileSync(file, "utf8"));
}

function normalizeEntry(entry) {
  if (!entry?.package) {
    throw new Error("Platform overlay plugin entry requires package");
  }
  return { package: entry.package, disabled: entry.disabled ?? false };
}

/** Platform OCI plugins appended to nfs dynamic-plugins.override.yaml */
export function loadPlatformPluginEntries(root, yaml, env = process.env) {
  const doc = loadOverlayDoc(root, yaml);
  const entries = [...(doc.plugins ?? []).map(normalizeEntry)];
  if (usesAapMock(env)) {
    entries.push(...(doc.mockAapPlugins ?? []).map(normalizeEntry));
  }
  if (usesIntelligentAssistant(env)) {
    entries.push(
      ...(doc.intelligentAssistantPlugins ?? []).map(normalizeEntry)
    );
  }
  return entries;
}

export function guestAuthProviderPackage(root, yaml) {
  const doc = loadOverlayDoc(root, yaml);
  const guest = doc.mockAapPlugins?.[0]?.package;
  if (!guest) {
    throw new Error(
      "overlay/dynamic-plugins.platform.nfs.yaml must define mockAapPlugins[0].package"
    );
  }
  return guest;
}

export function intelligentAssistantPlatformPackages(root, yaml) {
  const doc = loadOverlayDoc(root, yaml);
  return (doc.intelligentAssistantPlugins ?? []).map((entry) => entry.package);
}