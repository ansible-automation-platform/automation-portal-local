# Automation Portal Local

Run the Ansible Automation Portal (RHDH + Portal plugins) locally with Podman Compose
or with the RHDH 2.1 plugin composition. Both workflows can use the local
mock AAP server. APME runs from its own clone in a Podman pod; it is not bundled
in the Portal compose stack.

This repository wraps [rhdh-local](https://github.com/redhat-developer/rhdh-local) as a git submodule and adds Portal configuration overlays, scripts, and an EAP distribution workflow. It uses RHDH's [dynamic plugin loading](https://docs.redhat.com/en/documentation/red_hat_developer_hub/) — the same mechanism used in production.

## Table of Contents

- [Customer Quick Start](#customer-quick-start)
- [Developer Quick Start](#developer-quick-start)
- [Portal plugin and SDK development](docs/portal-plugin-sdk-development.md) — development checkout on RHDH 2.1, optional `PORTAL_PROFILE` presets, and additional workspace plugins through `PORTAL_EXTRA_PLUGINS` (development/testing only)
- [Deployment Modes](docs/deployment-modes.md) — Compose modes and RHDH 2.1 profiles
- [Intelligent Assistant local development](docs/intelligent-assistant-local.md) — optional `make nfs-dev` add-on (`PORTAL_INTELLIGENT_ASSISTANT=1`)
- [Customer Guide](docs/customer-guide.md) — multi-org config, plugin updates, EC2 setup
- [Troubleshooting](docs/troubleshooting.md) — OAuth, containers, plugins, networking
- [Prerequisites](#prerequisites)
- [Getting Plugins](#getting-plugins)
- [Environment Variables](#environment-variables)
- [Make Targets](#make-targets)
- [EAP Distribution](#eap-distribution)
- [Architecture](#architecture)
- [Repository Structure](#repository-structure)
- [Relationship to Other Repos](#relationship-to-other-repos)

## Customer Quick Start

For EAP customers testing portal features (e.g. multi-org) with a real AAP controller. See the full [Customer Guide](docs/customer-guide.md) for details.

```bash
# 1. Untar
tar xzf automation-portal-local-*.tar.gz && cd automation-portal-local

# 2. Configure
cp .env.example .env
# Edit .env — set AAP_HOST_URL, AAP_PUBLIC_URL, AAP_TOKEN, OAUTH_CLIENT_ID,
#              OAUTH_CLIENT_SECRET. Set AAP_MOCK=0 and PORTAL_ONLY=1.

# 3. Start
make start SKIP_BUILD=1
```

Portal UI: http://localhost:7007

**Updating plugins:** Copy new `.tgz` files to `local-plugins/portal/`, then `make stop && make start SKIP_BUILD=1`.

**Cleanup:** `make stop` stops services. `make clean` also removes persistent
volumes, including the Portal database.

## Developer Quick Start

For the RHDH 2.1 development environment, start with one command:

```bash
git clone --recurse-submodules <repo-url>
cd automation-portal-local
make nfs-dev
```

On first run, the setup wizard creates `.env`, helps select or clone the plugin
checkout (and APME checkout for profiles that need it), and offers dependency
setup. The default profile uses mock AAP and starts local APME when required.
For a Portal profile without APME, run `PORTAL_ONLY=1 make nfs-dev`.
When startup reports ready, open http://localhost:7007 and choose **Guest → Enter**
to get a local Backstage identity for exploration. To connect the separate mock
AAP API provider, open **Settings → Authentication Providers** and sign in with
`user` / `password`.

The RHDH 2.1 workflow installs the optional Portal adapter for contributed
profile-menu items and removes the global Create button. Mock mode keeps stock
Portal Sign out. With `AAP_MOCK=0`, the generator preserves your real AAP settings
and enables AAP-owned OIDC Sign out. See [Portal plugin and SDK development](docs/portal-plugin-sdk-development.md)
for profiles, real-AAP setup, and RHDH 2.1 header behavior.

Optional Intelligent Assistant (Lightspeed + portal-catalog MCP): set `PORTAL_INTELLIGENT_ASSISTANT=1` in `.env` and put API keys in the same file (merged into `rhdh-local/.env` for `lightspeed-core`) — [Intelligent Assistant local development](docs/intelligent-assistant-local.md).

Platform and IA plugin OCI image tags are pinned in committed `overlay/dynamic-plugins.platform.nfs.yaml`; after editing tags run `SKIP_EXPORT=1 make nfs-dev` (see the IA doc).

The existing Compose workflows remain available. `make dev` is the fast plugin
source loop with bind-mounted `dist-dynamic`; `make start` builds plugin tarballs
for production-shaped testing. Use the matching workflow when switching modes,
and keep existing credentials and database volumes.

### Compose plugin source loop

Use this when you want the existing bind-mounted plugin workflow:

```bash
# 1. Clone with submodules
git clone --recurse-submodules <repo-url>
cd automation-portal-local

# 2. Set environment variables
cp .env.example .env
# Edit .env — set PLUGIN_REPO (plugins) and APME_REPO (default: ~/github/apme)

# 3. Start (exports dist-dynamic, ensures APME is up, mounts plugins, starts compose)
make dev
```

Portal UI: http://localhost:7007 — Login: Sign in with AAP → mock → `user` / `password`.

```bash
make reload                         # re-export changed plugins + restart rhdh
make reload PLUGINS=backstage-apme  # one plugin
make reload-fe                      # FE only (browser refresh, no restart)
make apme-down                      # stop the APME pod (Portal can keep running)
```

This is **not** webpack HMR — RHDH reloads mounted files on container restart. See [Deployment Modes](docs/deployment-modes.md).

## Prerequisites

- **Podman** 4.x+ with `podman compose` for `make nfs-dev` (Compose workflows also support Docker 28.1.0+)
- **8 GB+ RAM** (RHDH + PostgreSQL; more when APME is running)

For RHDH 2.1 plugin development, `make nfs-dev` requires Git, curl, Node.js 22 or
newer with Corepack, Podman, Podman Compose, and the plugin source checkout.
Its first-run wizard can offer dependency installation on macOS when Homebrew
is already installed. On other platforms, install these dependencies before
starting. A local APME checkout and its tools are needed only when the selected
profile uses the local Gateway endpoint. A reachable remote `APME_BASE_URL` does
not require the local checkout or tox. See the
[RHDH 2.1 development guide](docs/portal-plugin-sdk-development.md).

For the Compose plugin workflows:

- **git** (for submodule management)
- **Node.js** 22.x + Corepack
- **APME clone** + **tox** (`uv tool install tox --with tox-uv`) when `PORTAL_ONLY!=1`

Customers using pre-built tarballs (`SKIP_BUILD=1`, `PORTAL_ONLY=1`) only need Podman.

## Getting Plugins

### Option A: Mount `dist-dynamic` (Compose source loop)

`make dev` runs `yarn export-dynamic` per plugin and bind-mounts `dist-dynamic` into RHDH.

```bash
make dev PLUGIN_REPO=/path/to/ansible-backstage-plugins
```

### Option B: Tarball pack (EAP / production-shaped)

`make start` builds plugin tarballs into `local-plugins/portal/`, then starts compose. Same install path as OpenShift.

```bash
make start PLUGIN_REPO=/path/to/ansible-backstage-plugins
```

Skip rebuild with pre-downloaded `.tgz`: `make start SKIP_BUILD=1`.

| Plugin                                    | Package                                                                     | Required  |
| ----------------------------------------- | --------------------------------------------------------------------------- | --------- |
| auth-backend-module-rhaap-provider        | `ansible-backstage-plugin-auth-backend-module-rhaap-provider-dynamic-*.tgz` | Always    |
| catalog-backend-module-rhaap              | `ansible-backstage-plugin-catalog-backend-module-rhaap-dynamic-*.tgz`       | Always    |
| self-service                              | `ansible-plugin-backstage-self-service-dynamic-*.tgz`                       | Always    |
| scaffolder-backend-module-backstage-rhaap | `ansible-plugin-scaffolder-backend-module-backstage-rhaap-dynamic-*.tgz`    | Always    |
| backstage-apme                            | `ansible-plugin-backstage-apme-dynamic-*.tgz`                               | APME only |
| catalog-backend-module-apme               | `ansible-backstage-plugin-catalog-backend-module-apme-dynamic-*.tgz`        | APME only |

### Option C: RHDH 2.1 composition

`make nfs-dev` exports the selected packages from `PLUGIN_REPO`, generates the
RHDH 2.1 configuration, installs them, and starts RHDH. The first-run wizard
helps with local checkouts and dependencies. See the [RHDH 2.1 development guide](docs/portal-plugin-sdk-development.md).

### Option D: Download from GitHub Actions workflow

No local Node.js required. See [EAP Distribution](#eap-distribution).

## Environment Variables

| Variable                       | Required              | Default                                | Description                                                    |
| ------------------------------ | --------------------- | -------------------------------------- | -------------------------------------------------------------- |
| `AAP_HOST_URL`                 | When `AAP_MOCK=0`     | mock URL in `.env.example`            | AAP controller URL                                             |
| `AAP_PUBLIC_URL`               | When `AAP_MOCK=0`     | `http://localhost:8099` in example    | AAP URL reachable from browser                                  |
| `AAP_TOKEN`                    | When `AAP_MOCK=0`     | mock token in `.env.example`          | AAP API token                                                  |
| `OAUTH_CLIENT_ID`              | When `AAP_MOCK=0`     | mock client in `.env.example`         | RHAAP OAuth client ID                                          |
| `OAUTH_CLIENT_SECRET`          | When `AAP_MOCK=0`     | mock secret in `.env.example`         | RHAAP OAuth client secret                                      |
| `AAP_MOCK`                     | No                    | `1` (on)                               | `0` disables mock AAP server                                   |
| `PORTAL_ONLY`                  | No                    | `0`                                    | Compose: disables APME plugins; RHDH 2.1: selects the scaffolder profile |
| `PORTAL_PROFILE`               | No                    | `full`                                 | RHDH 2.1 profile: `full`, `scaffolder`, or `core`              |
| `PORTAL_INTELLIGENT_ASSISTANT` | No                    | `0`                                    | `1` enables Intelligent Assistant on `make nfs-dev` only      |
| `PLUGIN_REPO`                  | Yes for plugin work   | `$HOME/github/ansible-backstage-plugins` | Plugin checkout; the RHDH 2.1 setup wizard can help select or clone it |
| `APME_REPO`                    | When local APME is used | `$HOME/github/apme`                    | APME checkout used to run the local Gateway |
| `APME_BASE_URL`                | No                    | `http://host.containers.internal:8080` | Gateway URL from RHDH (when `PORTAL_ONLY!=1`)                  |
| `RHDH_IMAGE`                   | No                    | `quay.io/rhdh-community/rhdh:1.10`     | RHDH base image                                                |
| `NFS_RHDH_IMAGE`               | No                    | `registry.redhat.io/rhdh/rhdh-hub-rhel10:2.1` | RHDH 2.1 image for `make nfs-dev` |
| `NODE_TLS_REJECT_UNAUTHORIZED` | No                    | `0`                                    | Set to `0` for self-signed AAP certs (dev only)                |

See `.env.example` for the full list including GitHub/GitLab and database variables.

## Make Targets

| Target                  | Description                                                                |
| ----------------------- | -------------------------------------------------------------------------- |
| `make nfs-dev`          | RHDH 2.1 workflow; guided first-run setup, export, install, and start       |
| `make dev`              | Dev loop: ensure APME + mount `dist-dynamic` + compose up                  |
| `make start`            | Tarball mode: ensure APME + build `.tgz` + start (`SKIP_BUILD=1` to reuse) |
| `make check-nfs-parity` | Validate the selected RHDH 2.1 workspace or packed configuration            |
| `make apme`             | Start APME (`cd APME_REPO && tox -e up`)                                   |
| `make apme-down`        | Stop APME (`cd APME_REPO && tox -e down`)                                  |
| `make stop`             | Stop Portal compose services (APME keeps running)                          |
| `make reload`           | Re-export changed plugins + restart rhdh                                   |
| `make reload-fe`        | FE-only refresh (no restart)                                               |
| `make build-plugins`    | Build plugin tarballs without starting                                     |
| `make clean`            | Stop + remove volumes                                                      |
| `make logs`             | Follow compose logs                                                        |
| `make status`           | Show running containers                                                    |

## EAP Distribution

Produce a self-contained tarball for customer delivery.

### Option 1: EAP workflow (recommended)

1. Go to **Actions** > **EAP / Build Distributable**
2. Set `upstream_branch` to the branch with your changes
3. Download the `automation-portal-local-*.tar.gz` artifact

### Option 2: Manual packaging

```bash
# Build plugins
cd /path/to/ansible-backstage-plugins && git checkout main
cd /path/to/automation-portal-local
make build-plugins PLUGIN_REPO=/path/to/ansible-backstage-plugins

# Verify (optional)
make start SKIP_BUILD=1 && make stop

# Package
cd /path/to
tar czf automation-portal-local-multiorg.tar.gz \
  --exclude='.git' --exclude='rhdh-local/.git' \
  --exclude='rhdh-local/dynamic-plugins-root' \
  --exclude='node_modules' --exclude='*.log' \
  automation-portal-local
```

## Compose Architecture

`make dev` and `make start` use this Compose layout. `make nfs-dev` runs
the RHDH 2.1 composition described in the [developer guide](docs/portal-plugin-sdk-development.md).

```
┌──────────────────────────────────────────────────────────┐
│  Podman Compose (this repo)                              │
│                                                          │
│  ┌──────────┐  ┌────────────────┐  ┌─────────────────┐  │
│  │ install- │  │      rhdh      │  │       db        │  │
│  │ dynamic- │→ │  (Portal UI)   │← │  (PostgreSQL)   │  │
│  │ plugins  │  │   :7007        │  │                 │  │
│  └──────────┘  └───────┬────────┘  └─────────────────┘  │
│                        │                                 │
│               ┌────────┴────────┐                        │
│               │  Optional mock  │                        │
│               ▼                 │                        │
│  ┌─────────────────┐            │                        │
│  │    aap-mock     │            │ host.containers.internal│
│  │  profile: mock  │            │                        │
│  │    :8099        │            │                        │
│  └─────────────────┘            │                        │
└─────────────────────────────────┼────────────────────────┘
                                  │
                                  ▼
                    ┌─────────────────────────┐
                    │ APME pod (make apme or  │
                    │       make nfs-dev)    │
                    │  tox -e up in APME_REPO │
                    │  Gateway :8080          │
                    └─────────────────────────┘
```

## Repository Structure

```
automation-portal-local/
├── Makefile                          # Primary interface (make help)
├── docs/
│   ├── customer-guide.md             # Customer setup, multi-org, EC2
│   ├── deployment-modes.md           # Compose workflows and RHDH 2.1 profiles
│   ├── portal-plugin-sdk-development.md # RHDH 2.1 developer guide
│   └── troubleshooting.md            # Common issues and fixes
├── .github/workflows/
│   ├── eap-build.yaml                # EAP distributable build workflow
│   └── ci.yaml                       # Lint, parity, secrets and plugin checks
├── renovate.json                     # Manually merged rhdh-local updates
├── rhdh-local/                       # git submodule (redhat-developer/rhdh-local)
├── overlay/                          # Compose + config overlays
├── aap-mock/                         # Local AAP mock (profile: mock)
├── local-plugins/portal/             # Plugin tarballs (gitignored)
├── scripts/                          # Build, export, load helpers
├── .env.example
└── README.md
```

## Automated rhdh-local updates

The hosted Renovate GitHub App opens PRs updating the `rhdh-local` submodule
from upstream `main`. The update schedule and PR limits are defined in
[`renovate.json`](renovate.json). Updates are reviewed and merged manually.
Only Git submodule updates for `rhdh-local` are enabled. Other dependencies and
submodules remain outside this automation.

Before merging the Renovate setup, verify that the Renovate GitHub App is
installed for `ansible-automation-platform` and has access to
`automation-portal-local`. A new installation requires an organization owner
because Renovate requests organization-member and repository-administration
permissions. Repository admins can use
[Renovate's installation page](https://github.com/apps/renovate/installations/new)
to request access for **Only select repositories → automation-portal-local**,
if organization policy allows requests. An organization owner must approve it.
Organization owners can check existing access under
[Installed GitHub Apps](https://github.com/organizations/ansible-automation-platform/settings/installations).
A `renovate.json` file alone does not grant App access. If Renovate opens an
onboarding PR, complete that onboarding before expecting scheduled updates.

The App authenticates using its installation; no `GITHUB_TOKEN` or PAT repository
secret is required. It replaces the former scheduled GitHub Actions updater,
which is removed to prevent duplicate update branches and PRs.

For each update, review upstream changes, run the existing CI checks, and verify
that the Portal overlays remain compatible before merging. CI does not perform
a complete local RHDH startup. After merging an update, initialize the recorded
submodule commit with:

```bash
git submodule update --init --recursive
```

## Relationship to Other Repos

| Repo                                                                                        | Role                                                  |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| **automation-portal-local** (this repo)                                                     | Local Compose and RHDH 2.1 development workflows      |
| [rhdh-local](https://github.com/redhat-developer/rhdh-local)                                | Base RHDH Compose setup and configuration (submodule) |
| [ansible-backstage-plugins](https://github.com/ansible/ansible-backstage-plugins)           | Portal plugin source code                             |
| [ansible-rhdh-plugins](https://github.com/ansible-automation-platform/ansible-rhdh-plugins) | Plugin packaging + early-access CI                    |
| [ansible-portal-chart](https://github.com/ansible-automation-platform/ansible-portal-chart) | Helm chart (OpenShift/K8s)                            |
| [apme](https://github.com/ansible/apme)                                                     | APME engine — local pod via `make apme` or `make nfs-dev` when selected |
