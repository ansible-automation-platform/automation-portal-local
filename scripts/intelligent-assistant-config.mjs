import fs from "node:fs";
import path from "node:path";

/** Match Makefile / .env.example PORTAL_INTELLIGENT_ASSISTANT (default off). */
export function usesIntelligentAssistant(env = process.env) {
  return /^(1|true|yes|on)$/i.test(env.PORTAL_INTELLIGENT_ASSISTANT ?? "0");
}

export function intelligentAssistantExamplePath(root) {
  return path.join(root, "overlay/app-config.portal-intelligent-assistant.example.yaml");
}

/** Local overrides: same basename as the example with `.example` removed (gitignored). */
export function intelligentAssistantLocalOverridePath(root) {
  return intelligentAssistantExamplePath(root).replace(/\.example\.yaml$/, ".yaml");
}

export function deepMerge(target, source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return source;
  }
  const out = { ...target };
  for (const [key, value] of Object.entries(source)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      out[key] &&
      typeof out[key] === "object" &&
      !Array.isArray(out[key])
    ) {
      out[key] = deepMerge(out[key], value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function loadIntelligentAssistantFragment(root, yaml) {
  const examplePath = intelligentAssistantExamplePath(root);
  if (!fs.existsSync(examplePath)) {
    throw new Error(`Missing ${examplePath}`);
  }
  let fragment = yaml.load(fs.readFileSync(examplePath, "utf8"));
  const localPath = intelligentAssistantLocalOverridePath(root);
  if (fs.existsSync(localPath)) {
    fragment = deepMerge(
      fragment,
      yaml.load(fs.readFileSync(localPath, "utf8"))
    );
  }
  return fragment;
}

export function mergeIntelligentAssistantAppConfig(config, root, yaml, env = process.env) {
  if (!usesIntelligentAssistant(env)) {
    return config;
  }
  const fragment = loadIntelligentAssistantFragment(root, yaml);
  if (fragment.auth) {
    config.auth = deepMerge(config.auth ?? {}, fragment.auth);
  }
  if (fragment.backend) {
    config.backend = deepMerge(config.backend ?? {}, fragment.backend);
  }
  if (fragment.mcpActions) {
    config.mcpActions = fragment.mcpActions;
  }
  if (fragment["intelligent-assistant"]) {
    config["intelligent-assistant"] = fragment["intelligent-assistant"];
  }
  return config;
}