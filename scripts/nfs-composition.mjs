import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/** Native deployment selection. Libraries are built through their consumers. */
export const basePlugins = [
  ["portal-core", "portal-core"],
  ["portal-core", "portal-rhdh"],
  ["aap", "aap-app-auth"],
  ["aap", "aap-backend"],
  ["aap", "auth-backend-module-rhaap-provider"],
  ["aap", "catalog-backend-module-aap"],
  ["content-management", "catalog-backend-module-content"],
  ["aap", "catalog-backend-module-rhaap-user-provisioner"],
  ["portal-core", "portal-operations-backend"],
  ["portal-core", "portal-health-backend"],
];
const aapAutomationPlugin = ["aap", "aap-module-automation"];

/** Match the Makefile's AAP_MOCK flag without reading or copying credentials. */
export function usesAapMock(env = process.env) {
  return !/^(0|false|no|off)$/i.test(env.AAP_MOCK ?? "1");
}

export function resolveProfile(env = process.env) {
  const portalOnly = /^(1|true|yes|on)$/i.test(env.PORTAL_ONLY ?? "0");
  const profile = env.PORTAL_PROFILE || (portalOnly ? "scaffolder" : "full");
  if (!["full", "scaffolder", "core"].includes(profile)) {
    throw new Error(
      `Unknown PORTAL_PROFILE '${profile}'; use full, scaffolder or core`
    );
  }
  if (portalOnly && profile === "full") {
    throw new Error("PORTAL_PROFILE=full conflicts with PORTAL_ONLY=1");
  }
  return profile;
}

export function additionalPluginNames(env = process.env) {
  const names = (env.PORTAL_EXTRA_PLUGINS ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);
  if (new Set(names).size !== names.length)
    throw new Error("Duplicate PORTAL_EXTRA_PLUGINS package");
  return names.sort();
}

export function requiresApme(plugins) {
  return plugins.some(([workspace]) => workspace === "apme");
}

function contentAuthoringPlugins(repo) {
  const legacy = ["content-development", "portal-scaffolder"];
  if (!repo) return [legacy];

  // A checkout can retain dist-dynamic after the source package is removed.
  const available = [legacy, ["content-development", "content-development"]]
    .filter(([workspace, name]) =>
      existsSync(path.join(repo, "workspaces", workspace, "plugins", name, "package.json"))
    );
  // Preserve the missing-export error when the checkout contains neither package.
  return available.length ? available : [legacy];
}

export function selectPlugins(
  profile,
  extras = [],
  repo = process.env.PLUGIN_REPO,
  { mockAap = true } = {}
) {
  if (!["full", "scaffolder", "core"].includes(profile)) {
    throw new Error(`Unknown native deployment profile '${profile}'`);
  }
  const selected = [
    ...basePlugins,
    // Core still ingests AAP templates. The app module publishes real users' access.
    ...(profile === "core" && !mockAap ? [aapAutomationPlugin] : []),
    ...(profile !== "core"
      ? [
          ...contentAuthoringPlugins(repo),
          ["aap", "scaffolder-backend-module-aap"],
          aapAutomationPlugin,
          ["portal-core", "portal-scaffolder-module"],
          [
            "content-development",
            "scaffolder-backend-module-content-development",
          ],
        ]
      : []),
    ...(profile === "full"
      ? [
          ["apme", "backstage-apme"],
          ["apme", "catalog-backend-module-apme"],
          ["apme", "scaffolder-backend-module-apme"],
          ["aap", "backstage-rhaap"],
          ["content-management", "automation-content"],
          ["content-management", "automation-content-backend"],
          ["content-management", "catalog-backend-module-automation-content"],
        ]
      : []),
  ];
  if (!extras.length) return selected;
  if (!repo)
    throw new Error("PLUGIN_REPO is required for additional workspace plugins");
  const { selectedWorkspacePlugins } = createRequire(
    path.join(repo, "package.json")
  )("./scripts/portal-development-workspaces.cjs");
  for (const plugin of selectedWorkspacePlugins(repo, extras, {
    dynamic: true,
  })) {
    const parts = plugin.relativeDir.split(path.sep);
    if (
      parts.length !== 4 ||
      parts[0] !== "workspaces" ||
      parts[2] !== "plugins"
    ) {
      throw new Error(
        `${plugin.packageJson.name} must live under workspaces/<workspace>/plugins/<plugin>`
      );
    }
    const pair = [parts[1], parts[3]];
    if (
      !selected.some(
        ([workspace, name]) => workspace === pair[0] && name === pair[1]
      )
    )
      selected.push(pair);
  }
  const names = selected.map(([, name]) => name);
  if (new Set(names).size !== names.length) {
    throw new Error(
      "Selected workspace plugins must have unique directory names for dynamic artifact mounts"
    );
  }
  if (
    names.includes("backstage-apme") &&
    !names.includes("portal-scaffolder") &&
    !(
      names.includes("content-development") &&
      names.includes("portal-scaffolder-module")
    )
  ) {
    throw new Error(
      "APME's repository UI needs the Scaffolder integration; use the full profile or include its host explicitly"
    );
  }
  return selected;
}

/** Check an explicitly selected source revision without changing the checkout. */
export function verifyPluginRef(env = process.env) {
  const ref = env.PLUGIN_REF;
  if (!ref) return undefined;
  if (!/^[a-f0-9]{40}$/i.test(ref) && !ref.startsWith("refs/heads/")) {
    throw new Error(
      "PLUGIN_REF must be a full commit SHA or refs/heads/<local-branch>"
    );
  }
  if (!env.PLUGIN_REPO) throw new Error("PLUGIN_REPO required with PLUGIN_REF");
  const git = (...args) =>
    execFileSync("git", ["-C", env.PLUGIN_REPO, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  let expected;
  try {
    if (ref.startsWith("refs/heads/")) git("check-ref-format", ref);
    expected = git(
      "rev-parse",
      "--verify",
      "--end-of-options",
      `${ref}^{commit}`
    );
  } catch {
    throw new Error(
      "PLUGIN_REF is not an available commit or local branch in PLUGIN_REPO; no fetch or checkout was performed"
    );
  }
  const actual = git("rev-parse", "--verify", "HEAD");
  if (actual !== expected) {
    throw new Error(
      `PLUGIN_REF mismatch: expected ${expected}, checkout HEAD is ${actual}; select the intended checkout explicitly`
    );
  }
  if (
    git(
      "status",
      "--porcelain",
      "--untracked-files=no",
      "--ignore-submodules=none"
    )
  ) {
    throw new Error(
      "PLUGIN_REF verification requires a checkout without tracked changes; preserve your work and use a clean checkout"
    );
  }
  return { ref, commit: actual };
}

export function deploymentPlugins(env = process.env) {
  verifyPluginRef(env);
  return selectPlugins(
    resolveProfile(env),
    additionalPluginNames(env),
    env.PLUGIN_REPO,
    { mockAap: usesAapMock(env) }
  );
}

export const guestAuthProviderPackage =
  "oci://quay.io/rhdh/backstage-plugin-auth-backend-module-guest-provider@sha256:e83465115289476038b1c06866ded4e69aba8debb68b5197472dd6eff447a00b";

const rbacPlatformEntry = {
  package:
    "oci://quay.io/rhdh/backstage-community-plugin-rbac@sha256:550067cea6abbb221deb3e1d14d8ef20fdc220c4607f7e038949ed89b20924ae",
  disabled: false,
};

export function platformEntriesFor(env = process.env) {
  return [
    rbacPlatformEntry,
    ...[
      "oci://ghcr.io/redhat-developer/rhdh-plugin-export-overlays/backstage-plugin-auth:bs_1.54.6__0.1.11",
      "oci://quay.io/rhdh/red-hat-developer-hub-backstage-plugin-intelligent-assistant@sha256:0380ba0fa64c32c8e1d4f0e647d000560dd3244829a7a6b89fe448e85e243a54",
      "oci://quay.io/rhdh/red-hat-developer-hub-backstage-plugin-intelligent-assistant-backend@sha256:5b304f26f8f9cebc3dc333d9af7d478597a8860153cd45df5ce54f4f6e726aa7",
      "oci://ghcr.io/redhat-developer/rhdh-plugin-export-overlays/backstage-plugin-mcp-actions-backend:bs_1.54.9__0.2.1",
    ].map((pkg) => ({ package: pkg, disabled: false })),
    {
      package:
        "oci://quay.io/rhdh/backstage-plugin-scaffolder-backend-module-github@sha256:065d9aa11f13a0ddb25ecffe4274035c7002a822a956fb43b56f427203a859ad",
      disabled: false,
    },
    ...(usesAapMock(env)
      ? [{ package: guestAuthProviderPackage, disabled: false }]
      : []),
  ];
}

export function profilePaths(profile, packed = false, env = process.env) {
  const extras = additionalPluginNames(env);
  const selection = extras.length
    ? `-${createHash("sha256")
        .update(JSON.stringify(extras))
        .digest("hex")
        .slice(0, 12)}`
    : "";
  const suffix = `${profile === "full" ? "" : `.${profile}`}${selection}`;
  // Keep the retired frontend out of the migrated profile's installer cache.
  const installBase =
    profile !== "core" &&
    !contentAuthoringPlugins(env.PLUGIN_REPO).some(([, name]) => name === "portal-scaffolder")
      ? "generated/dynamic-plugins-root-nfs"
      : "dynamic-plugins-root-nfs";
  return {
    config: `overlay/app-config.portal.nfs${suffix}.yaml`,
    source: `local-plugins/portal-nfs/source${suffix}.json`,
    compose: `overlay/compose.portal.nfs${suffix}.yaml`,
    dev: `overlay/dynamic-plugins.portal.nfs${suffix}.dev.yaml`,
    packed: `overlay/dynamic-plugins.portal.nfs${suffix}.yaml`,
    installed: `${installBase}${packed ? "-packed" : ""}${
      profile === "full" ? "" : `-${profile}`
    }${selection}`,
  };
}

// Also used by the shell exporter, so export/install selection cannot drift.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  for (const [workspace, name] of deploymentPlugins()) {
    console.log(`${workspace}/${name}`);
  }
}
