import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";
import {
  resolveProfile,
  selectPlugins,
  profilePaths,
  additionalPluginNames,
  deploymentPlugins,
  requiresApme,
  usesAapMock,
  platformEntriesFor,
  guestAuthProviderPackage,
  verifyPluginRef,
} from "./nfs-composition.mjs";
import {
  configureMockAap,
  configureNfsNavigation,
  mockAapServiceEnvironment,
  NFS_NAVIGATION_TOP_OFFSET,
} from "./nfs-config.mjs";
import { usesIntelligentAssistant } from "./intelligent-assistant-config.mjs";
import { intelligentAssistantPlatformPackages } from "./platform-plugins-overlay.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = process.env.PLUGIN_REPO;
if (!repo) throw new Error("PLUGIN_REPO required for native composition tests");
const yaml = createRequire(path.join(repo, "package.json"))("js-yaml");
const iaPlatformPackages = intelligentAssistantPlatformPackages(root, yaml);

test("AAP auth selection matches the existing Makefile flag", () => {
  assert.equal(usesAapMock({}), true);
  for (const value of ["0", "false", "NO", "off"])
    assert.equal(usesAapMock({ AAP_MOCK: value }), false);
  for (const value of ["1", "true", "yes", "ON", ""])
    assert.equal(usesAapMock({ AAP_MOCK: value }), true);
});

test("Guest auth package is only selected for mock AAP", () => {
  assert.ok(
    platformEntriesFor({ AAP_MOCK: "1" }).some(
      (entry) => entry.package === guestAuthProviderPackage()
    )
  );
  assert.ok(
    !platformEntriesFor({ AAP_MOCK: "0" }).some(
      (entry) => entry.package === guestAuthProviderPackage()
    )
  );
});

test("Intelligent Assistant platform packages are opt-in", () => {
  assert.equal(usesIntelligentAssistant({}), false);
  assert.equal(usesIntelligentAssistant({ PORTAL_INTELLIGENT_ASSISTANT: "1" }), true);
  const enabled = platformEntriesFor({ PORTAL_INTELLIGENT_ASSISTANT: "1" });
  const disabled = platformEntriesFor({ PORTAL_INTELLIGENT_ASSISTANT: "0" });
  for (const pkg of iaPlatformPackages) {
    assert.ok(enabled.some((entry) => entry.package === pkg));
    assert.ok(!disabled.some((entry) => entry.package === pkg));
  }
});

test("GitHub Scaffolder actions are enabled in both AAP modes", () => {
  for (const AAP_MOCK of ["0", "1"]) {
    assert.ok(
      platformEntriesFor({ AAP_MOCK }).some(
        (entry) =>
          entry.package.startsWith(
            "oci://quay.io/rhdh/backstage-plugin-scaffolder-backend-module-github@"
          ) && entry.disabled === false
      )
    );
  }
});

test("APME runtime follows the resolved plugin selection", () => {
  assert.equal(requiresApme(selectPlugins("full")), true);
  assert.equal(requiresApme(selectPlugins("scaffolder")), false);
  assert.equal(requiresApme(selectPlugins("core")), false);
  assert.equal(requiresApme([["custom", "unrelated-plugin"]]), false);
  assert.equal(requiresApme([["apme", "catalog-backend-module-apme"]]), true);
});

test("NFS navigation carries the fixed-header clearance in generated config", () => {
  const config = { portal: { navigation: { existing: true } } };
  configureNfsNavigation(config);
  assert.equal(NFS_NAVIGATION_TOP_OFFSET, 64);
  assert.equal(config.portal.navigation.topOffset, 64);
  assert.equal(config.portal.navigation.existing, true);
  assert.deepEqual(
    config.portal.navigation.items.map(({ id }) => id),
    [
      "ansible",
      "templates",
      "execution-environments",
      "collections",
      "repositories",
      "administration",
      "settings",
    ]
  );
});

test("mock Portal and AAP settings share env-backed OAuth configuration", () => {
  const config = {
    ansible: { rhaap: {} },
    auth: { providers: { rhaap: { development: {}, production: {} } } },
  };
  configureMockAap(config);
  assert.deepEqual(config.ansible.rhaap, {
    baseUrl: "${AAP_HOST_URL}",
    token: "${AAP_TOKEN}",
  });
  for (const env of ["development", "production"]) {
    assert.deepEqual(config.auth.providers.rhaap[env], {
      host: "${AAP_PUBLIC_URL}",
      tokenHost: "${AAP_HOST_URL}",
      clientId: "${OAUTH_CLIENT_ID}",
      clientSecret: "${OAUTH_CLIENT_SECRET}",
    });
  }
  assert.deepEqual(mockAapServiceEnvironment(), {
    AAP_PUBLIC_URL: "${AAP_PUBLIC_URL:-http://localhost:8099}",
    AAP_TOKEN: "${AAP_TOKEN:-local-mock-token}",
    OAUTH_CLIENT_ID: "${OAUTH_CLIENT_ID:-portal-local-mock}",
    OAUTH_CLIENT_SECRET: "${OAUTH_CLIENT_SECRET:-portal-local-mock-secret}",
  });
});

test("profile selection preserves default and PORTAL_ONLY compatibility", () => {
  assert.equal(resolveProfile({}), "full");
  assert.equal(resolveProfile({ PORTAL_PROFILE: "" }), "full");
  for (const value of ["1", "true", "yes", "ON"]) {
    assert.equal(resolveProfile({ PORTAL_ONLY: value }), "scaffolder");
    assert.equal(
      resolveProfile({ PORTAL_ONLY: value, PORTAL_PROFILE: "core" }),
      "core"
    );
    assert.throws(
      () => resolveProfile({ PORTAL_ONLY: value, PORTAL_PROFILE: "full" }),
      /conflicts/
    );
  }
  assert.throws(
    () => resolveProfile({ PORTAL_PROFILE: "typo" }),
    /Unknown PORTAL_PROFILE/
  );
  assert.throws(
    () => selectPlugins("typo"),
    /Unknown native deployment profile/
  );
});

test("selection excludes artifacts, not merely sidebar links", (t) => {
  const apmePlugin = path.join(
    repo,
    "workspaces/apme/plugins/backstage-apme/package.json"
  );
  if (!fs.existsSync(apmePlugin)) {
    t.skip("full PLUGIN_REPO checkout required (missing apme/backstage-apme)");
  }
  const legacy = fs.existsSync(
    path.join(repo, "workspaces/content-development/plugins/portal-scaffolder/package.json")
  );
  const contentDevelopment = fs.existsSync(
    path.join(repo, "workspaces/content-development/plugins/content-development/package.json")
  );
  const extraAuthoringPlugin = Number(legacy && contentDevelopment);
  assert.equal(selectPlugins("full").length, 22 + extraAuthoringPlugin);
  assert.equal(selectPlugins("scaffolder").length, 15 + extraAuthoringPlugin);
  assert.equal(selectPlugins("core").length, 10);
  for (const profile of ["full", "scaffolder", "core"]) {
    const names = selectPlugins(profile).map(([, name]) => name);
    assert.ok(names.includes("aap-app-auth"));
    assert.ok(names.includes("aap-backend"));
    assert.ok(names.includes("catalog-backend-module-aap"));
    assert.ok(names.includes("catalog-backend-module-content"));
    assert.ok(!names.includes("catalog-backend-module-rhaap"));
    assert.ok(!names.includes("catalog-backend-module-content-development"));
    assert.equal(
      names.includes("portal-scaffolder-module"),
      profile !== "core"
    );
    assert.equal(names.includes("aap-module-automation"), profile !== "core");
    assert.ok(names.includes("portal-rhdh"));
    assert.ok(names.includes("portal-operations-backend"));
    assert.equal(
      names.includes("portal-scaffolder"),
      legacy && profile !== "core"
    );
    assert.equal(
      names.includes("content-development"),
      contentDevelopment && profile !== "core"
    );
    assert.equal(names.includes("backstage-apme"), profile === "full");
    assert.ok(!names.includes("portal-extension-api"));
    assert.ok(!names.includes("portal-extension-host"));
    for (const [workspace, name] of selectPlugins(profile))
      assert.ok(
        fs.existsSync(
          path.join(
            repo,
            "workspaces",
            workspace,
            "plugins",
            name,
            "package.json"
          )
        ),
        `Selected plugin must exist in the current checkout: ${workspace}/${name}`
      );
  }
});

test("source pin verifies full SHAs and local branch refs without changing the checkout", (t) => {
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "portal-source-pin-")
  );
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", ["-C", temporary, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git("init", "--quiet", "--initial-branch=fixture");
  const commit = () =>
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.test",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--allow-empty",
      "--quiet",
      "-m",
      "fixture"
    );
  commit();
  const previous = git("rev-parse", "HEAD");
  commit();
  const current = git("rev-parse", "HEAD");
  const env = { PLUGIN_REPO: temporary };
  assert.equal(verifyPluginRef(env), undefined);
  for (const ref of [current, "refs/heads/fixture"]) {
    assert.deepEqual(verifyPluginRef({ ...env, PLUGIN_REF: ref }), {
      ref,
      commit: current,
    });
  }
  assert.throws(
    () => verifyPluginRef({ ...env, PLUGIN_REF: previous }),
    new RegExp(`expected ${previous}, checkout HEAD is ${current}`)
  );
  assert.throws(
    () => deploymentPlugins({ ...env, PLUGIN_REF: previous }),
    /PLUGIN_REF mismatch/
  );
  for (const ref of [
    "fixture",
    "refs/tags/fixture",
    "--help",
    "https://example.test/ref",
  ]) {
    assert.throws(
      () => verifyPluginRef({ ...env, PLUGIN_REF: ref }),
      /full commit SHA or refs\/heads/
    );
  }
  assert.throws(
    () => verifyPluginRef({ ...env, PLUGIN_REF: "refs/heads/missing" }),
    /not an available commit/
  );
  assert.throws(
    () => verifyPluginRef({ ...env, PLUGIN_REF: "refs/heads/invalid ref" }),
    /not an available commit/
  );
  assert.throws(
    () => verifyPluginRef({ PLUGIN_REF: current }),
    /PLUGIN_REPO required/
  );
  fs.writeFileSync(path.join(temporary, "local-work"), "preserve me");
  git("add", "local-work");
  assert.throws(
    () => verifyPluginRef({ ...env, PLUGIN_REF: current }),
    /without tracked changes/
  );
  assert.equal(git("rev-parse", "HEAD"), current);
  assert.equal(
    fs.readFileSync(path.join(temporary, "local-work"), "utf8"),
    "preserve me"
  );
});

test("installation roots isolate profiles and packaging modes without deleting old data", () => {
  const roots = ["full", "scaffolder", "core"].flatMap((profile) =>
    [false, true].map((packed) => profilePaths(profile, packed).installed)
  );
  assert.equal(new Set(roots).size, 6);
  assert.equal(
    profilePaths("full", false, {}).installed,
    "dynamic-plugins-root-nfs"
  );
  assert.equal(
    profilePaths("full", true, {}).installed,
    "dynamic-plugins-root-nfs-packed"
  );
});

test("additional workspace plugins extend presets without changing the host inventory", (t) => {
  const workspaceHelper = path.join(
    repo,
    "scripts/portal-development-workspaces.cjs"
  );
  if (!fs.existsSync(workspaceHelper)) {
    t.skip(
      "PLUGIN_REPO must include scripts/portal-development-workspaces.cjs"
    );
  }
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "portal-extra-plugins-test-")
  );
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  fs.mkdirSync(path.join(temporary, "scripts"));
  fs.copyFileSync(
    workspaceHelper,
    path.join(temporary, "scripts/portal-development-workspaces.cjs")
  );
  fs.writeFileSync(
    path.join(temporary, "package.json"),
    JSON.stringify({ workspaces: ["workspaces/*/plugins/*"] })
  );
  function plugin(folder, name, role, extra = {}) {
    const directory = path.join(temporary, "workspaces/custom/plugins", folder);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(
      path.join(directory, "package.json"),
      JSON.stringify({
        name,
        backstage: { role },
        exports: { "./alpha": "./src/alpha.tsx" },
        scripts: { "export-dynamic": "yarn run -T rhdh-cli plugin export" },
        ...extra,
      })
    );
  }
  plugin("scanner", "@team/scanner", "frontend-plugin");
  plugin("worker", "@team/worker", "backend-plugin");
  plugin("sdk", "@team/sdk", "web-library");
  plugin("legacy", "@team/legacy", "frontend-plugin", { exports: {} });
  plugin("no-export", "@team/no-export", "backend-plugin", { scripts: {} });
  const env = {
    PLUGIN_REPO: temporary,
    PORTAL_PROFILE: "core",
    PORTAL_EXTRA_PLUGINS: "@team/worker,@team/scanner",
  };
  assert.deepEqual(additionalPluginNames(env), [
    "@team/scanner",
    "@team/worker",
  ]);
  assert.deepEqual(deploymentPlugins(env).slice(selectPlugins("core").length), [
    ["custom", "scanner"],
    ["custom", "worker"],
  ]);
  assert.equal(
    deploymentPlugins(env).some(([, name]) => name === "portal-scaffolder"),
    false
  );
  assert.deepEqual(
    deploymentPlugins({ ...env, PORTAL_EXTRA_PLUGINS: "" }),
    selectPlugins("core")
  );
  const selectedPaths = profilePaths("core", false, env);
  assert.notEqual(
    selectedPaths.installed,
    profilePaths("core", false, {}).installed
  );
  assert.deepEqual(
    selectedPaths,
    profilePaths("core", false, {
      ...env,
      PORTAL_EXTRA_PLUGINS: "@team/scanner @team/worker",
    })
  );
  assert.notEqual(
    selectedPaths.installed,
    profilePaths("core", false, {
      ...env,
      PORTAL_EXTRA_PLUGINS: "@team/scanner",
    }).installed
  );
  assert.throws(
    () =>
      additionalPluginNames({
        PORTAL_EXTRA_PLUGINS: "@team/scanner,@team/scanner",
      }),
    /Duplicate/
  );
  for (const [name, expected] of [
    ["@team/unknown", /Unknown workspace/],
    ["@team/sdk", /unsupported standalone/],
    ["@team/legacy", /native .*alpha/],
    ["@team/no-export", /export-dynamic/],
    ["https://example.test/plugin", /package names/],
    ["../outside", /package names/],
  ]) {
    assert.throws(
      () => deploymentPlugins({ ...env, PORTAL_EXTRA_PLUGINS: name }),
      expected
    );
  }
});

const scenarios = ["full", "scaffolder", "core"].flatMap((profile) =>
  [true, false].map((mockAap) => ({ profile, mockAap }))
);
scenarios.push(
  { profile: "full", mockAap: true, authoringLayout: "retired" },
  { profile: "full", mockAap: true, authoringLayout: "coexisting" },
  { profile: "scaffolder", mockAap: true, authoringLayout: "coexisting" }
);
for (const { profile, mockAap, authoringLayout = "legacy" } of scenarios) {
  const retiredScaffolder = authoringLayout === "retired";
  const hasContentDevelopment = authoringLayout !== "legacy";
  test(`generated ${profile} ${
    mockAap ? "mock" : "real-AAP"
  } workspace/packed configuration matches the selected exports (${authoringLayout})`, (t) => {
    const temporary = fs.mkdtempSync(
      path.join(os.tmpdir(), "portal-composition-test-")
    );
    t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
    const fixtureRepo = path.join(temporary, "plugin-repo");
    fs.mkdirSync(path.join(temporary, "scripts"), { recursive: true });
    fs.mkdirSync(path.join(temporary, "overlay"));
    fs.mkdirSync(path.join(temporary, "rhdh-local"));
    fs.copyFileSync(
      path.join(root, "overlay/compose.portal.yaml"),
      path.join(temporary, "overlay/compose.portal.yaml")
    );
    for (const composeOverlay of [
      "compose.portal.adt.yaml",
      "compose.portal.lightspeed.yaml",
    ]) {
      fs.copyFileSync(
        path.join(root, "overlay", composeOverlay),
        path.join(temporary, "overlay", composeOverlay)
      );
    }
    fs.copyFileSync(
      path.join(root, "overlay/app-config.portal-intelligent-assistant.example.yaml"),
      path.join(
        temporary,
        "overlay/app-config.portal-intelligent-assistant.example.yaml"
      )
    );
    const apmeRepo = path.join(temporary, "apme-repo");
    fs.mkdirSync(apmeRepo);
    fs.mkdirSync(fixtureRepo);
    fs.writeFileSync(path.join(fixtureRepo, "package.json"), "{}");
    fs.symlinkSync(
      path.join(repo, "node_modules"),
      path.join(fixtureRepo, "node_modules"),
      "dir"
    );
    fs.copyFileSync(
      path.join(root, "overlay/dynamic-plugins.platform.nfs.yaml"),
      path.join(temporary, "overlay/dynamic-plugins.platform.nfs.yaml")
    );
    for (const script of [
      "prepare-nfs.mjs",
      "check-nfs-parity.mjs",
      "nfs-composition.mjs",
      "nfs-config.mjs",
      "intelligent-assistant-config.mjs",
      "platform-plugins-overlay.mjs",
      "start-nfs.sh",
      "setup-nfs.sh",
      "refresh-nfs-cache.mjs",
    ]) {
      fs.copyFileSync(
        path.join(root, "scripts", script),
        path.join(temporary, "scripts", script)
      );
    }
    fs.writeFileSync(
      path.join(temporary, ".env"),
      [
        "PLUGIN_REPO=" + fixtureRepo,
        "APME_REPO=" + apmeRepo,
        "PORTAL_PROFILE=" + profile,
        "PORTAL_ONLY=0",
        "AAP_MOCK=" + (mockAap ? "1" : "0"),
        "AAP_HOST_URL=http://host.containers.internal:8099",
        "AAP_PUBLIC_URL=http://localhost:8099",
        "AAP_TOKEN=local-mock-token",
        "OAUTH_CLIENT_ID=portal-local-mock",
        "OAUTH_CLIENT_SECRET=must-not-be-inlined",
        "NFS_RHDH_IMAGE=registry.example.test/rhdh:2.1",
        "NFS_PACKAGE_MODE=workspace",
        "SKIP_EXPORT=1",
        "NFS_PREPARE_ONLY=0",
        "APME_BASE_URL=https://gateway.example.test:8443",
        mockAap ? "" : "APME_NETWORK=test-apme-network",
      ]
        .filter(Boolean)
        .join("\n") + "\n"
    );
    const aapAutomationExport = {
      name: "@ansible/plugin-aap-module-automation-dynamic",
      version: "0.0.0-test.1",
    };
    for (const [workspace, name] of selectPlugins(profile, [], null, { mockAap })) {
      const output = path.join(
        fixtureRepo,
        "workspaces",
        workspace,
        "plugins",
        name,
        "dist-dynamic"
      );
      fs.mkdirSync(output, { recursive: true });
      fs.writeFileSync(
        path.join(path.dirname(output), "package.json"),
        JSON.stringify({
          scripts: { "export-dynamic": "yarn run -T rhdh-cli plugin export" },
        })
      );
      fs.writeFileSync(
        path.join(output, "package.json"),
        JSON.stringify(
          name === "aap-module-automation"
            ? aapAutomationExport
            : { name: `@ansible/${name}-dynamic`, version: "0.1.0" }
        )
      );
    }
    if (hasContentDevelopment) {
      const workspace = path.join(
        fixtureRepo,
        "workspaces/content-development/plugins"
      );
      const legacy = path.join(workspace, "portal-scaffolder");
      const replacement = path.join(workspace, "content-development");
      fs.cpSync(legacy, replacement, { recursive: true });
      if (retiredScaffolder) fs.unlinkSync(path.join(legacy, "package.json"));
      fs.writeFileSync(
        path.join(replacement, "dist-dynamic/package.json"),
        JSON.stringify({
          name: "@ansible/plugin-content-development-dynamic",
          version: "0.1.0",
        })
      );
    }
    const template = path.join(
      fixtureRepo,
      "workspaces/apme/plugins/backstage-apme/templates/apme-register-git-repository"
    );
    fs.mkdirSync(template, { recursive: true });
    fs.writeFileSync(path.join(template, "template.yaml"), "kind: Template\n");
    const iaConfig = yaml.load(
      fs.readFileSync(
        path.join(
          root,
          "overlay/app-config.portal-intelligent-assistant.example.yaml"
        ),
        "utf8"
      )
    );
    fs.writeFileSync(
      path.join(temporary, "overlay/app-config.portal.yaml"),
      yaml.dump({
        backend: { actions: iaConfig.backend.actions },
        mcpActions: iaConfig.mcpActions,
        "intelligent-assistant": iaConfig["intelligent-assistant"],
        app: {},
        portal: {
          navigation: {
            topOffset: 64,
            items: [{ id: "history", path: "/self-service/history" }],
          },
        },
        ansible: {
          rhaap: { baseUrl: "${AAP_HOST_URL}", token: "${AAP_TOKEN}" },
          apme: {},
        },
        auth: {
          environment: "production",
          providers: {
            guest: { dangerouslyAllowOutsideDevelopment: true },
            rhaap: {
              development: {
                host: "${AAP_PUBLIC_URL}",
                clientId: "${OAUTH_CLIENT_ID}",
                clientSecret: "${OAUTH_CLIENT_SECRET}",
              },
              production: {
                host: "${AAP_PUBLIC_URL}",
                tokenHost: "https://tokens.example.test",
                clientId: "${OAUTH_CLIENT_ID}",
                clientSecret: "${OAUTH_CLIENT_SECRET}",
              },
            },
          },
        },
        catalog: {
          providers: {
            rhaap: {
              development: {
                orgs: ["Default", "Engineering"],
                multiOrgEnabled: true,
              },
            },
          },
          locations: [
            { target: "/configs/apme-register-git-repository/template.yaml" },
          ],
        },
        permission: {
          enabled: true,
          rbac: {
            pluginsWithPermission: ["custom-permissions", "catalog"],
            "policies-csv-file": "${RBAC_POLICY_FILE}",
            admin: { users: [{ name: "user:default/existing-admin" }] },
          },
        },
      })
    );
    const env = {
      ...process.env,
      PLUGIN_REPO: fixtureRepo,
      PLUGIN_REF: "",
      PORTAL_PROFILE: profile,
      PORTAL_ONLY: "0",
      PORTAL_INTELLIGENT_ASSISTANT: "0",
      PORTAL_EXTRA_PLUGINS: "",
      APME_BASE_URL: "https://gateway.example.test:8443",
      APME_NETWORK: mockAap ? "" : "test-apme-network",
      NFS_PACKAGE_MODE: "workspace",
      AAP_MOCK: mockAap ? "1" : "0",
      COMPOSE_PROFILES: "mock,stale-profile",
      TEST_EXPECTED_PROFILES: mockAap ? "mock" : "",
      OAUTH_CLIENT_SECRET: "must-not-be-inlined",
    };
    if (profile === "full" && mockAap) {
      const git = (...args) =>
        execFileSync("git", ["-C", fixtureRepo, ...args], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        }).trim();
      git("init", "--quiet", "--initial-branch=fixture");
      git("add", "package.json");
      git(
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.test",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "--quiet",
        "-m",
        "fixture"
      );
      env.PLUGIN_REF = git("rev-parse", "HEAD");
    }
    function run(script) {
      const result = spawnSync(
        process.execPath,
        [path.join(temporary, "scripts", script)],
        { env, encoding: "utf8" }
      );
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    }
    run("prepare-nfs.mjs");
    run("check-nfs-parity.mjs");
    const paths = profilePaths(profile, false, env);
    const load = (relative) =>
      yaml.load(fs.readFileSync(path.join(temporary, relative), "utf8"));
    const config = load(paths.config);
    const dynamicPlugins = load(paths.dev);
    const assertRegistrationConfig = (app) => {
      const headerAction = "plugin-header-action:scaffolder/register-existing-component";
      assert.equal(
        app.routes?.bindings?.["scaffolder.registerComponent"],
        retiredScaffolder ? "portal.disabledScaffolderRegistration" : undefined
      );
      assert.equal(
        app.extensions.find((entry) => Object.hasOwn(entry, headerAction))?.[headerAction],
        retiredScaffolder ? true : undefined
      );
    };
    assertRegistrationConfig(config.app);
    const profilePackages = [
      ["portal-scaffolder", "ansible-portal-scaffolder-dynamic-0.1.0.tgz", profile !== "core" && !retiredScaffolder],
      ["content-development", "ansible-plugin-content-development-dynamic-0.1.0.tgz", hasContentDevelopment],
      [
        "aap-module-automation",
        `ansible-plugin-aap-module-automation-dynamic-${aapAutomationExport.version}.tgz`,
        profile !== "core" || !mockAap,
      ],
    ];
    for (const [name, , selected] of profilePackages) {
      assert.equal(
        dynamicPlugins.plugins.some(({ package: pkg }) => pkg === `./local-plugins/portal-nfs/${name}`),
        selected,
        `Workspace selection for ${name}`
      );
    }
    assert.equal(config.app.extensions.some(
      (entry) => entry["page:scaffolder/legacy-self-service"] === true
    ), retiredScaffolder);
    assert.equal(paths.installed.startsWith("generated/"), retiredScaffolder);
    assert.equal(
      config.auth.providers.guest !== null &&
        config.auth.providers.guest !== undefined,
      mockAap,
      "Guest sign-in must only be configured for mock AAP"
    );
    assert.equal(
      dynamicPlugins.plugins.some(
        (plugin) => plugin.package === guestAuthProviderPackage()
      ),
      mockAap,
      "Guest auth backend package must only be installed for mock AAP"
    );
    for (const entry of [
      { "gh-component:global-header/self-service-button": false },
      { "gh-menu-item:global-header/logout": mockAap },
      { "app-profile-menu-item:app/aap-logout": !mockAap },
    ])
      assert.ok(
        config.app.extensions.some(
          (item) => JSON.stringify(item) === JSON.stringify(entry)
        )
      );
    assert.ok(
      config.app.extensions.some(
        (entry) => entry["sub-page:automation-content/ee-definitions"] === true
      )
    );
    assert.ok(
      !config.app.extensions.some((entry) =>
        Object.hasOwn(entry, "sub-page:portal-scaffolder/ee-definitions")
      )
    );
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(temporary, paths.source), "utf8")),
      {
        profile,
        expectedRef: env.PLUGIN_REF || null,
        commit: env.PLUGIN_REF || null,
      }
    );
    assert.equal(config.portal.development, undefined);
    for (const id of ["collections", "repositories"]) {
      const item = config.portal.navigation.items.find(
        (entry) => entry.id === id
      );
      assert.equal(item.page, `page:automation-content/${id}`);
      assert.equal(item.path, undefined);
    }
    assert.equal(
      config.ansible.ee.catalogProviderId,
      "content-management.execution-environments"
    );
    assert.equal(config.ansible.rhaap.enforceTemplateAccess, !mockAap);
    assert.equal(config.permission.enabled, true);
    assert.deepEqual(config.permission.rbac.pluginsWithPermission, [
      "custom-permissions",
      "catalog",
      "scaffolder",
      "permission",
      "portal-operations",
      ...(profile === "full" ? ["automation-content"] : []),
    ]);
    assert.equal(
      config.permission.rbac["policies-csv-file"],
      "${RBAC_POLICY_FILE}"
    );
    assert.deepEqual(config.permission.rbac.admin.users, [
      { name: "user:default/existing-admin" },
    ]);
    assert.equal(config.portal.navigation.topOffset, 64);
    assert.equal(
      config.portal.navigation.items.find((item) => item.id === "templates")
        .path,
      "/create"
    );
    assert.equal(
      config.portal.navigation.items.find((item) => item.id === "templates")
        .title,
      "Self-service"
    );
    assert.ok(
      !config.portal.navigation.items.some((item) => item.id === "history")
    );
    assert.equal(config.auth.environment, "production");
    const providers = config.auth.providers.rhaap;
    if (mockAap) {
      assert.deepEqual(config.ansible.rhaap, {
        baseUrl: "${AAP_HOST_URL}",
        token: "${AAP_TOKEN}",
        enforceTemplateAccess: false,
      });
      for (const environment of ["development", "production"]) {
        assert.deepEqual(providers[environment], {
          host: "${AAP_PUBLIC_URL}",
          tokenHost: "${AAP_HOST_URL}",
          clientId: "${OAUTH_CLIENT_ID}",
          clientSecret: "${OAUTH_CLIENT_SECRET}",
        });
      }
      assert.deepEqual(config.catalog.providers.rhaap.development.orgs, [
        "Default",
      ]);
      assert.equal(
        config.catalog.providers.rhaap.development.multiOrgEnabled,
        false
      );
    } else {
      assert.deepEqual(config.ansible.rhaap, {
        baseUrl: "${AAP_HOST_URL}",
        token: "${AAP_TOKEN}",
        enforceTemplateAccess: true,
      });
      assert.equal(providers.development.tokenHost, "${AAP_HOST_URL}");
      assert.equal(
        providers.production.tokenHost,
        "https://tokens.example.test"
      );
      assert.equal(providers.production.host, "${AAP_PUBLIC_URL}");
      assert.equal(providers.production.clientId, "${OAUTH_CLIENT_ID}");
      assert.equal(providers.production.clientSecret, "${OAUTH_CLIENT_SECRET}");
      assert.deepEqual(config.catalog.providers.rhaap.development.orgs, [
        "Default",
        "Engineering",
      ]);
      assert.equal(
        config.catalog.providers.rhaap.development.multiOrgEnabled,
        true
      );
      assert.ok(
        !fs
          .readFileSync(path.join(temporary, paths.config), "utf8")
          .includes(env.OAUTH_CLIENT_SECRET)
      );
    }
    assert.equal(config.ansible.apme.enabled, profile === "full");
    assert.equal(
      config.ansible.apme.baseUrl,
      "https://gateway.example.test:8443"
    );
    assert.equal(config.catalog.locations.length, profile === "full" ? 1 : 0);
    const compose = load(paths.compose);
    const nfsBase = load("overlay/compose.portal.nfs-base.yaml");
    const portalBase = load("overlay/compose.portal.yaml");
    assert.equal(nfsBase.services.rhdh.extra_hosts, undefined);
    assert.deepEqual(nfsBase.services.db, portalBase.services.db);
    assert.deepEqual(
      nfsBase.services["aap-mock"],
      portalBase.services["aap-mock"]
    );
    const expectedRhdhEnvironment = {
      NODE_TLS_REJECT_UNAUTHORIZED: "1",
      ENABLE_CORE_PERMISSIONS_OVERRIDE: String(!mockAap),
      AAP_PUBLIC_URL: mockAap
        ? "${AAP_PUBLIC_URL:-http://localhost:8099}"
        : "${AAP_PUBLIC_URL}",
      AAP_HOST_URL: mockAap
        ? "${AAP_HOST_URL:-http://host.containers.internal:8099}"
        : "${AAP_HOST_URL}",
      AAP_TOKEN: mockAap
        ? "${AAP_TOKEN:-local-mock-token}"
        : "${AAP_TOKEN}",
      OAUTH_CLIENT_ID: mockAap
        ? "${OAUTH_CLIENT_ID:-portal-local-mock}"
        : "${OAUTH_CLIENT_ID}",
      OAUTH_CLIENT_SECRET: mockAap
        ? "${OAUTH_CLIENT_SECRET:-portal-local-mock-secret}"
        : "${OAUTH_CLIENT_SECRET}",
    };
    assert.deepEqual(compose.services.rhdh.environment, expectedRhdhEnvironment);
    assert.equal(
      JSON.stringify(compose.services.rhdh.environment).includes(
        env.OAUTH_CLIENT_SECRET
      ),
      false
    );
    if (mockAap) {
      assert.deepEqual(
        compose.services["aap-mock"].environment,
        mockAapServiceEnvironment()
      );
    }
    const mounts = compose.services.rhdh.volumes.join("\n");
    assert.equal(
      mounts.includes("/portal-scaffolder/"),
      !retiredScaffolder && profile !== "core"
    );
    assert.equal(
      mounts.includes("/content-development/plugins/content-development/"),
      hasContentDevelopment
    );
    assert.equal(mounts.includes("/backstage-apme/"), profile === "full");
    const sharedApmeNetwork = profile === "full" && !mockAap;
    assert.deepEqual(
      compose.services.rhdh.networks,
      sharedApmeNetwork ? ["default", "apme"] : ["default"]
    );
    assert.deepEqual(
      compose.networks.apme,
      sharedApmeNetwork
        ? { external: true, name: "test-apme-network" }
        : undefined
    );
    assert.deepEqual(compose.services.rhdh.depends_on.db, {
      condition: "service_healthy",
    });
    assert.deepEqual(
      compose.services.rhdh.depends_on["aap-mock"],
      mockAap
        ? {
            condition: "service_healthy",
          }
        : undefined
    );
    assert.equal(Boolean(compose.services["aap-mock"]), mockAap);
    const before = fs.readFileSync(path.join(temporary, paths.dev), "utf8");
    const bad = load(paths.dev);
    bad.plugins.push({
      package: "./local-plugins/portal-nfs/unselected",
      disabled: false,
    });
    fs.writeFileSync(path.join(temporary, paths.dev), yaml.dump(bad));
    const rejected = spawnSync(
      process.execPath,
      [path.join(temporary, "scripts/check-nfs-parity.mjs")],
      { env, encoding: "utf8" }
    );
    assert.notEqual(
      rejected.status,
      0,
      "Parity must reject unselected artifacts"
    );
    fs.writeFileSync(path.join(temporary, paths.dev), before);
    env.NFS_PACKAGE_MODE = "packed";
    run("prepare-nfs.mjs");
    run("check-nfs-parity.mjs");
    assertRegistrationConfig(load(paths.config).app);
    const packedPlugins = load(paths.packed).plugins;
    for (const [name, archive, selected] of profilePackages) {
      assert.equal(
        packedPlugins.some(({ package: pkg }) => pkg === `./local-plugins/portal/${archive}`),
        selected,
        `Packed selection for ${name}`
      );
    }
    const packedMounts = load(paths.compose).services.rhdh.volumes.join("\n");
    assert.ok(!packedMounts.includes("/dist-dynamic:"));
    assert.ok(packedMounts.includes(profilePaths(profile, true, env).installed));

    // Metadata refresh follows frontend roles, not the @ansible namespace.
    const installed = path.join(
      temporary,
      "rhdh-local",
      profilePaths(profile, true, env).installed
    );
    fs.mkdirSync(
      path.join(temporary, "rhdh-local", paths.installed),
      { recursive: true }
    );
    for (const [name, role] of [
      ["team-scanner", "frontend-plugin"],
      ["team-fields", "frontend-plugin-module"],
      ["team-backend", "backend-plugin"],
    ]) {
      const directory = path.join(installed, name);
      fs.mkdirSync(path.join(directory, "dist"), { recursive: true });
      fs.writeFileSync(
        path.join(directory, "package.json"),
        JSON.stringify({ backstage: { role } })
      );
      const entry = path.join(directory, "dist/remoteEntry.js");
      fs.writeFileSync(entry, "entry");
      fs.utimesSync(entry, new Date(0), new Date(0));
    }
    run("refresh-nfs-cache.mjs");
    assert.ok(
      fs.statSync(path.join(installed, "team-scanner/dist/remoteEntry.js"))
        .mtimeMs > 0
    );
    assert.ok(
      fs.statSync(path.join(installed, "team-fields/dist/remoteEntry.js"))
        .mtimeMs > 0
    );
    assert.equal(
      fs.statSync(path.join(installed, "team-backend/dist/remoteEntry.js"))
        .mtimeMs,
      0
    );

    // Exercise the real startup shell with local command doubles. No containers
    // are contacted; assertions protect the scope of runtime recreation.
    const bin = path.join(temporary, "bin");
    fs.mkdirSync(bin);
    const calls = path.join(temporary, "podman-calls.jsonl");
    const startupOrder = path.join(temporary, "startup-order.log");
    fs.writeFileSync(
      path.join(bin, "make"),
      "#!/bin/sh\nprintf 'make %s\\n' \"$*\" >> \"$TEST_STARTUP_ORDER\"\nexit 0\n",
      { mode: 0o755 }
    );
    fs.writeFileSync(
      path.join(bin, "node"),
      "#!/bin/sh\nprintf 'node %s\\n' \"$*\" >> \"$TEST_STARTUP_ORDER\"\nexec \"$TEST_REAL_NODE\" \"$@\"\n",
      { mode: 0o755 }
    );
    fs.writeFileSync(
      path.join(bin, "yarn"),
      `#!${process.execPath}
require('node:fs').appendFileSync(process.env.TEST_EXPORT_CALLS, JSON.stringify(process.argv.slice(2)) + '\\n');
`,
      { mode: 0o755 }
    );
    fs.writeFileSync(
      path.join(bin, "corepack"),
      "#!/bin/sh\nshift\nexec \"$TEST_YARN_SHIM\" \"$@\"\n",
      { mode: 0o755 }
    );
    for (const command of ["curl", "uv", "tox"]) {
      fs.writeFileSync(path.join(bin, command), "#!/bin/sh\nexit 0\n", {
        mode: 0o755,
      });
    }
    fs.writeFileSync(
      path.join(bin, "envsubst"),
      "#!/bin/sh\nprintf 'envsubst %s\\n' \"$*\" >> \"$TEST_STARTUP_ORDER\"\nexit 2\n",
      { mode: 0o755 }
    );
    fs.writeFileSync(path.join(bin, "uname"), "#!/bin/sh\necho Linux\n", {
      mode: 0o755,
    });
    fs.writeFileSync(
      path.join(bin, "podman"),
      `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (process.env.COMPOSE_PROFILES !== process.env.TEST_EXPECTED_PROFILES) process.exit(2);
fs.appendFileSync(process.env.TEST_CALLS, JSON.stringify(args) + '\\n');
if (args[0] === 'image' && args[1] === 'exists' && process.env.TEST_IMAGE_MISSING === '1') process.exit(1);
if (args[0] === 'inspect') {
  const format = args[args.indexOf('--format') + 1] || '';
  if (format.includes('.State.Health.Status')) console.log('healthy');
  else if (format.includes('.State.Status')) console.log('exited');
  else if (format.includes('.State.ExitCode')) console.log(process.env.TEST_INSTALLER_EXIT || '0');
  else console.log(process.env.TEST_OWNER);
}
`,
      { mode: 0o755 }
    );
    Object.assign(env, {
      PATH: `${bin}:${process.env.PATH}`,
      TEST_CALLS: calls,
      TEST_STARTUP_ORDER: startupOrder,
      TEST_REAL_NODE: process.execPath,
      TEST_EXPORT_CALLS: path.join(temporary, "export-calls.jsonl"),
      TEST_YARN_SHIM: path.join(bin, "yarn"),
      TEST_OWNER: path.join(temporary, "rhdh-local"),
      TEST_IMAGE_MISSING: "1",
      COMPOSE_PROFILES: mockAap ? "mock" : "",
      SKIP_EXPORT: "1",
      EXPORT_PLUGINS: "",
      PORTAL_ENV_LOADED: "1",
      NFS_PREPARE_ONLY: "0",
      AAP_MOCK: mockAap ? "1" : "0",
      NFS_PACKAGE_MODE: "workspace",
    });
    const start = () =>
      spawnSync("bash", [path.join(temporary, "scripts/start-nfs.sh")], {
        env,
        encoding: "utf8",
      });
    const started = start();
    assert.equal(started.status, 0, `${started.stdout}\n${started.stderr}`);
    assert.match(started.stdout, /Pulling RHDH image/);
    const startupSteps = fs.readFileSync(startupOrder, "utf8").trim().split("\n");
    const submoduleInit = startupSteps.findIndex(
      (step) => step.startsWith("make ") && step.includes("_submodule")
    );
    const generatedConfig = startupSteps.findIndex(
      (step) => step === "node scripts/prepare-nfs.mjs"
    );
    assert.ok(submoduleInit >= 0, "Startup initializes the RHDH submodule");
    assert.ok(generatedConfig >= 0, "Startup generates native configuration");
    assert.ok(
      submoduleInit < generatedConfig,
      "The RHDH submodule is initialized before preparation writes into it"
    );
    assert.ok(
      !startupSteps.some((step) => step.startsWith("envsubst ")),
      "A remote APME endpoint must not invoke local APME tooling"
    );
    const readCalls = () =>
      fs
        .readFileSync(calls, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    const composeCalls = readCalls().filter(
      ([command, ...args]) => command === "compose" && args.includes("up")
    );
    assert.ok(composeCalls.length > 0);
    assert.ok(
      composeCalls.every((args) =>
        args.includes("../overlay/compose.portal.nfs-base.yaml")
      )
    );
    assert.deepEqual(
      readCalls().filter((args) => args[0] === "rm"),
      [
        ["rm", "--force", "portal-adt"],
        ["rm", "--force", "rhdh"],
        ["rm", "--force", "rhdh-plugins-installer"],
      ]
    );
    assert.ok(
      composeCalls.some((args) =>
        args.includes("../overlay/compose.portal.adt.yaml")
      ),
      "nfs-dev profile compose must include the ADT overlay"
    );
    assert.ok(
      readCalls().some(
        (args) =>
          args[0] === "compose" &&
          args.includes("--no-deps") &&
          args.at(-1) === "portal-adt"
      ),
      "portal-adt must start after RHDH"
    );
    assert.ok(
      readCalls().some(
        (args) => args[0] === "compose" && args.at(-1) === "db"
      )
    );
    assert.equal(
      readCalls().some(
        (args) => args.includes("--no-deps") && args.includes("aap-mock")
      ),
      mockAap
    );
    if (!mockAap)
      assert.ok(
        readCalls()
          .filter((args) => args[0] === "compose")
          .every(
            (args) => !args.includes("aap-mock") && !args.includes("mock")
          )
      );
    assert.ok(
      readCalls().some(
        (args) =>
          args[0] === "compose" &&
          args.at(-1) === "rhdh" &&
          args.includes("--no-deps")
      )
    );
    fs.writeFileSync(calls, "");
    env.TEST_OWNER = "/another-checkout/rhdh-local";
    const refused = start();
    assert.notEqual(refused.status, 0);
    assert.match(refused.stderr, /Refusing to manage/);
    assert.equal(
      readCalls().some((args) => args[0] === "rm"),
      false
    );
    fs.writeFileSync(calls, "");
    env.TEST_OWNER = path.join(temporary, "rhdh-local");
    env.TEST_INSTALLER_EXIT = "1";
    const failedInstaller = start();
    assert.notEqual(failedInstaller.status, 0);
    assert.match(
      failedInstaller.stderr + failedInstaller.stdout,
      /Plugin installation failed/
    );
    assert.equal(
      readCalls().some(
        (args) => args[0] === "compose" && args.at(-1) === "rhdh"
      ),
      false
    );
  });
}
