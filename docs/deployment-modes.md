# Deployment Modes

There are two Compose workflows and one RHDH 2.1 workflow. APME runs in
its own Podman pod; it is not bundled in the Portal compose stack.

## RHDH 2.1 development

Run the setup wizard and start the RHDH 2.1 Portal composition with:

```bash
make nfs-dev
```

On first run, the wizard creates `.env` if needed, copies
`overlay/lightspeed-stack.portal.yaml` from the example when missing, asks
for missing source checkout paths, can clone a checkout into
a missing destination, initializes the RHDH submodule, and offers dependency setup.
Intelligent Assistant sidecars start only when `PORTAL_INTELLIGENT_ASSISTANT=1`
(see [Intelligent Assistant local development](intelligent-assistant-local.md)). It does not switch existing
checkouts to another branch. The command exports the selected plugins, generates
RHDH 2.1 configuration, checks parity, starts the selected services, and waits
for RHDH health.

The default is the `full` profile with mock AAP. It includes APME plugins and
starts the local APME Gateway when the configured local endpoint is unavailable.
The available profiles are:

| Setting | RHDH 2.1 profile | Includes |
|---|---|---|
| default or `PORTAL_PROFILE=full` | `full` | Portal, Scaffolder, content management, and APME |
| `PORTAL_PROFILE=scaffolder` | `scaffolder` | Portal and Scaffolder; no APME |
| `PORTAL_PROFILE=core` | `core` | Portal core only; no Scaffolder or APME |
| `PORTAL_ONLY=1` | `scaffolder` | Compatibility shorthand when no explicit profile is set |

For example, start the scaffolder profile without APME:

```bash
PORTAL_ONLY=1 make nfs-dev
```

Use `AAP_MOCK=0` and your existing AAP credentials in `.env` to connect to
real AAP. See the [RHDH 2.1 development guide](portal-plugin-sdk-development.md)
for setup details, profile behavior, real-AAP configuration, and troubleshooting.
Run `make check-nfs-parity` to validate the selected RHDH 2.1 configuration.

## Compose development workflows

### Fast plugin source loop: `make dev`

`make dev` exports plugin source and bind-mounts each `dist-dynamic` directory
into RHDH. Use `make reload` or `make reload-fe` as you iterate.

### Production-shaped testing: `make start`

`make start` builds plugin tarballs and starts the same dynamic-plugin install
path used for EAP packaging. Use `make start SKIP_BUILD=1` to reuse existing
tarballs.

Both Compose workflows use mock AAP by default. They start the local APME pod
when APME plugins are selected and the Gateway is unavailable. Set
`PORTAL_ONLY=1` to exclude APME plugins. For real AAP, set `AAP_MOCK=0` and
configure `AAP_HOST_URL`, `AAP_PUBLIC_URL`, `AAP_TOKEN`, and the OAuth values.
The [Customer Guide](customer-guide.md) describes customer and EAP use.

## Managing APME

Start or stop the local APME pod manually when needed:

```bash
make apme       # cd APME_REPO && tox -e up
make apme-down  # cd APME_REPO && tox -e down
```

This requires a local [apme](https://github.com/ansible/apme) checkout and
`tox` (`uv tool install tox --with tox-uv`). Abbenay / AI provider keys go in
`APME_REPO/containers/abbenay/.env`. The RHDH 2.1 wizard can guide the local
checkout and dependency setup when its selected profile needs APME.

### Upgrading from the old bundled Compose APME stack

- Remove unused `.env` keys: `APME_EXTERNAL`, `APME_UI`, `APME_IMAGE_TAG`.
- If `APME_BASE_URL` still points at `http://apme-gateway:8080`, unset it (Make rewrites to `host.containers.internal`).
- Move Abbenay keys from `.env-abbenay` to `APME_REPO/containers/abbenay/.env`.
- `make start` / `make dev` remove leftover Compose containers named `apme-gateway`, `apme-primary`, etc. (they do **not** touch the tox `apme-pod-*` containers).
- Old Compose volumes (`apme-gateway-data`, `apme-sessions`) may remain; inspect with `podman volume ls` before removing any.
- `make stop` stops the Portal Compose services; use `make apme-down` to stop the APME pod.

## Compose profiles and plugin selection

These settings apply to `make dev` and `make start`:

| Variable | Effect |
|---|---|
| `AAP_MOCK=0` | Omits the `mock` Compose profile and skips `aap-mock`. |
| `PORTAL_ONLY=1` | Excludes APME plugins and skips local APME startup. |

The Compose Make targets resolve profiles and export them as
`COMPOSE_PROFILES`. Inspect running services with:

```bash
make status
```

When `PORTAL_ONLY=1`, the default `PLUGINS` list excludes APME plugins
(`backstage-apme`, `catalog-backend-module-apme`). It includes the four
Portal-core plugins:

- `auth-backend-module-rhaap-provider`
- `catalog-backend-module-rhaap`
- `self-service`
- `scaffolder-backend-module-backstage-rhaap`

Otherwise all Compose plugins, including APME, are included and point at
`APME_BASE_URL`. Override with `PLUGINS="..."` when needed. RHDH 2.1 profile
selection is controlled separately with `PORTAL_PROFILE`.
