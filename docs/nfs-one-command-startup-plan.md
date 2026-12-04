# Single-command local startup plan

## Goal

Make `make nfs-dev` the one public command that prepares and starts the local
NFS Portal stack with mock AAP. A successful run should mean the selected
services are ready, not merely that their containers were launched.

The first run may guide the developer through local configuration and
dependency setup. Later runs should reuse that setup without prompts. Starting
the app must preserve existing checkouts, `.env` values, catalog data, and APME
history.

## Current gaps

- `nfs-dev` is not declared `.PHONY` or shown by `make help`.
- Its launcher handles exports, overlay generation, parity, installation,
  cache refresh, and RHDH startup, but does not ensure APME or wait for RHDH
  health.
- The NFS path bypasses existing Makefile preflight and APME startup helpers.
- The NFS guide requires RHDH 2.1, while `.env.example` selects 1.10 and has a
  Linux-only placeholder for `PLUGIN_REPO`.
- The generator writes `topOffset: 0`, while troubleshooting requires 64px for
  this fixed-header layout.
- Mock OAuth values can be hardcoded by the NFS generator while Compose reads
  `.env`, allowing the mock and Portal to receive different credentials.
- Installer waiting has no deadline, and RHDH readiness is not checked after
  startup.

## Proposed interface

Keep one simple command:

```bash
make nfs-dev
```

Declare it phony and include it in `make help`. In Make,
`.PHONY` marks a target as a task rather than a file; that keeps
a same-named file from making Make skip the startup recipe. Keep setup and
orchestration behind this interface instead of adding another overlapping
`up` command.

## First-run setup

On the first run, check prerequisites and prepare local configuration before
starting services:

1. Detect or ask for the existing plugin and APME checkout paths. Offer to
   clone only when absent; never switch branches or alter an existing checkout.
2. Initialize `rhdh-local` only when its submodule is missing.
3. Create `.env` only when it does not exist. Keep mock AAP as the default,
   preserve any existing values, and ask only for unresolved settings.
4. Check Podman Compose, Node 22, Corepack/Yarn 4, `uv`/`tox`, and plugin
   workspace dependencies. Offer installation through supported package
   managers after confirmation; give a concrete next command when a tool or
   package manager cannot be installed automatically.
5. Check that the selected RHDH image is available and that Podman is
   authenticated when the image registry requires login. Never collect or
   print registry credentials.

The setup must account for Make loading `.env` while parsing the Makefile. If
the wizard creates `.env`, restart the Make invocation before relying on its
values. Do not overwrite a user's `.env` or copy placeholder paths into it.

## Sol review decisions

- Derive APME requirements from the actual selected workspace packages,
  including PORTAL_EXTRA_PLUGINS, rather than from a profile name.
- Let NFS_PREPARE_ONLY prepare configuration and check parity without starting
  Podman, mock AAP, or APME services.
- Start mock AAP before local APME, then verify the selected external Podman
  network exists before Compose reads the generated Portal overlay.
- Probe remote APME endpoints without starting a local APME pod.
- Keep the NFS RHDH 2.1 image setting separate from the legacy dev/start image.
- Preserve explicit Make command-line values when the startup script sources
  a newly created .env file.

## Startup sequence

1. Validate the environment and use the shared plugin selector everywhere,
   including `PORTAL_EXTRA_PLUGINS`, so export, overlays, and APME selection
   stay consistent.
2. If `NFS_PREPARE_ONLY=1`, prepare configuration and run parity, then exit
   before starting or changing services.
3. Determine whether the resolved plugin list requires APME. Start the local
   gateway through the existing `make apme` workflow when the
   default local endpoint is down, then wait for its host endpoint. For a
   remote gateway, probe it without starting a local pod. For Podman-network
   mode, ensure the selected external network exists before parsing the Portal
   overlay. Start mock AAP before local APME.
4. Export selected plugins by default, prepare generated overlays, and run
   dev/tarball parity. Keep `SKIP_EXPORT=1` as an explicit reuse option; the
   source manifest alone does not prove existing exports match the source
   revision.
5. Start the database and mock AAP as needed. Check container ownership before
   replacing only this checkout's RHDH and installer containers. Do not remove
   database or APME volumes during normal startup.
6. Wait for the plugin installer with a deadline. Refresh Module Federation
   metadata only after successful installation. Start RHDH and wait for
   `/healthcheck` to return HTTP 200.
7. Print the Portal URL, mock AAP URL, and stock mock credentials. Browser
   sign-in remains a user action.

On a timeout or failure, exit nonzero and show bounded logs for the failing
service. Do not report success based only on container state.

## Configuration changes

- Set the generated navigation `topOffset` to 64px and make the guide's
  sidebar example and troubleshooting advice agree.
- Resolve mock OAuth settings once and pass the same effective settings to the
  mock and Portal without writing real secrets into generated YAML or logs.
- Scope the RHDH 2.1 default to NFS until compatibility with the legacy `dev`
  and `start` modes is verified.
- Replace the nonportable `PLUGIN_REPO` placeholder with a detected or
  prompted checkout path.

## Validation

Automated coverage in this implementation exercises generated environment
references, navigation offset, profile and extra-plugin selection, workspace
and packed parity, startup ordering, checkout ownership, and installer
failure. Shell/Node syntax checks and the native composition test suite should
pass before merging.

The remaining acceptance checks require a configured local environment:

- Confirm `.env` is created only when absent and path updates preserve all
  other values.
- Run `make check-plugin-parity` and `NFS_PREPARE_ONLY=1 make nfs-dev`.
- Run `make nfs-dev` for full, core, remote APME, and local Podman-network
  selections. Confirm only selected APME plugins start the local gateway and
  startup returns after RHDH health succeeds.
- Verify mock browser sign-in, one protected mock-backed request, sidebar
  order/offset, and legacy-route 404 behavior.
