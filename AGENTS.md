# AGENTS.md — Automation Portal Local

Rules for AI agents and humans working in this repository.

## Development modes

| Target | Config | Purpose |
|--------|--------|---------|
| `make dev` | `overlay/dynamic-plugins.portal.dev.yaml` | Edit plugin source; bind-mount `dist-dynamic` |
| `make start` | `overlay/dynamic-plugins.portal.yaml` | Production-shaped tarballs / EAP parity |
| `make dev-rhdh21` | Generated RHDH 2.1 profile under `rhdh-local` | RHDH 2.1 composition and local setup wizard |

The two Compose modes must load the same **host contract** for enabled plugins.
Package paths differ (`.tgz` vs `local-plugins/portal-dev/…`); `pluginConfig`
must not. RHDH 2.1 configuration has its own profile-aware contract and parity
check. APME plugins are optional — when disabled, each mode's parity check skips them.

## Non-negotiable: host contract parity

RHDH does **not** auto-register frontend API factories from a plugin package. APME documents this in `createPlugin` — factories are registered only when listed under:

```yaml
pluginConfig:
  dynamicPlugins:
    frontend:
      ansible.plugin-backstage-apme:
        apiFactories:
          - importName: apmeApiFactory
          - importName: gitRepositoriesExtensionsApiFactory
```

**Any change** to host wiring used by the Compose modes — `apiFactories`,
`dynamicRoutes`, `mountPoints`, `entityTabs`, `scaffolderFieldExtensions`,
backend `pluginConfig` — must update **both**:

1. `overlay/dynamic-plugins.portal.dev.yaml`
2. `overlay/dynamic-plugins.portal.yaml`

in the **same change set**. Updating only DEV leaves `make start` broken (e.g. Git Repos `NotImplementedError` for `plugin.rhaap.git-repositories.extensions`).
For RHDH 2.1 host composition, update its generator/configuration and also run
`make check-nfs-parity`.

### Definition of done for host-contract stories

- [ ] DEV YAML updated
- [ ] Tarball YAML updated (same importNames / paths / providers)
- [ ] `make check-plugin-parity` passes
- [ ] Smoke: Git Repos page loads under the mode you claim to support (`make start` and/or `make dev`)
- [ ] If the RHDH 2.1 composition is affected, `make check-nfs-parity` passes and the page loads under `make dev-rhdh21`

## Enforcement

```bash
make check-plugin-parity
# or
python3 scripts/check-plugin-config-parity.py
```

CI runs this on every PR. Do not weaken the check to silence a failure — fix the tarball YAML.

## Daily development

- **Plugin feature work (fast loop)** → `make dev`, then use the interactive menu: **R** reload, **F** frontend, **S** stop (`make reload` / `make reload-fe` still work)
- **RHDH 2.1 integration** → `make dev-rhdh21`; the first-run wizard configures local checkouts and dependencies, and starts APME when the selected plugins need the local Gateway
- **Production-shaped / tarball mode** → `make start` (exports + packs from `PLUGIN_REPO`, then compose up)
- **Pre-downloaded CI tarballs only** → `make start SKIP_BUILD=1`
- **APME Gateway** → not in Compose; `make apme` runs `tox -e up` in `APME_REPO` (default `~/github/apme`). `make dev` / `make start` auto-start it when down; `make dev-rhdh21` starts it when the selected profile includes APME and uses the local Gateway endpoint. `PORTAL_ONLY=1` skips APME plugins and startup
- Exports are **incremental**: plugins with up-to-date `dist-dynamic` are skipped. Force everything with `FORCE_EXPORT=1`. Prefer `make reload PLUGINS=backstage-apme` or `make reload-fe` for UI-only work.
- Do not tell users to ignore `make start` when a story changes host registration — fix the overlay instead
- Never recommend `BUILD_TYPE=portal ./build.sh` against a developer clone — it deletes plugin source. Use `make build-plugins` / `make start` (export + pack) instead.

## Related repos

- Plugin source: `ansible-backstage-plugins` (`workspaces/*/plugins/*`)
- APME engine: `apme` — local pod via `make apme` (`tox -e up`); Abbenay keys in `APME_REPO/containers/abbenay/.env`
- When self-service gains a required `useApi(…ApiRef)`, the providing plugin’s factory **must** appear in both Portal overlays above
