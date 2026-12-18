# Intelligent Assistant (`make nfs-dev`)

Optional add-on for NFS local dev. Set in root `.env`:

```dotenv
PORTAL_INTELLIGENT_ASSISTANT=1
```

Default is `0` (no Lightspeed sidecars, no IA/MCP plugins, no extra app-config).

Requires **RHDH 2.1** (`make nfs-dev`). Not supported for `make dev` / `make start` (RHDH 1.10).

Lightspeed env follows **rhdh-local**: committed [`rhdh-local/default.env`](https://github.com/redhat-developer/rhdh-local/blob/main/default.env) plus gitignored `rhdh-local/.env`. Portal **`make nfs-dev`** builds `rhdh-local/.env` from repo-root **`.env`** (see Makefile `_env-files`).

## Enable

1. `PORTAL_INTELLIGENT_ASSISTANT=1` in `.env`
2. On first run, the setup wizard creates (if missing):
   - `overlay/lightspeed-stack.portal.yaml` ← `overlay/lightspeed-stack.portal.example.yaml`

Manual stack copy:

```bash
cp overlay/lightspeed-stack.portal.example.yaml overlay/lightspeed-stack.portal.yaml
```

3. Set API keys in **`.env`** (e.g. `PORTAL_MAAS_API_KEY`, `VLLM_API_KEY`) — propagated to `lightspeed-core`.
4. Adjust providers/models in the **local** stack YAML if needed.
5. `make nfs-dev` → http://localhost:7007

## What to edit

| Goal | File |
|------|------|
| Turn feature on/off | `.env` → `PORTAL_INTELLIGENT_ASSISTANT` |
| API keys | Repo-root `.env` (→ `rhdh-local/.env`) |
| Inference URLs / models | `overlay/lightspeed-stack.portal.yaml` (gitignored; copy example, drop `.example`) |
| MCP tools / DCR wiring | `overlay/app-config.portal-intelligent-assistant.example.yaml` (defaults at prepare); optional `overlay/app-config.portal-intelligent-assistant.yaml` (copy example, remove `.example`) |
| `lightspeed-core` image | `.env` → `LIGHTSPEED_CORE_IMAGE` (merged into `rhdh-local/.env`) |
| Platform / IA OCI plugin tags | `overlay/dynamic-plugins.platform.nfs.yaml` (committed); then `SKIP_EXPORT=1 make nfs-dev` |

Creator (`portal-adt`, port 8000) is started for all `make nfs-dev` runs via [`overlay/compose.portal.adt.yaml`](../overlay/compose.portal.adt.yaml). Optional `ADT_IMAGE` in repo-root `.env` only; it is not part of the Lightspeed / IA stack.

Lightspeed calls Portal MCP at `http://localhost:7007/api/mcp-actions/v1/portal-catalog`.

For stock `ENABLE_VLLM` / `VLLM_URL` provider setup (instead of portal stack YAML providers), see [rhdh-local — Working with Lightspeed](https://github.com/redhat-developer/rhdh-local/blob/main/docs/lightspeed/working-with-lightspeed.md).

## Troubleshooting

| Symptom | Check |
|---------|--------|
| No assistant / no sidecars | `PORTAL_INTELLIGENT_ASSISTANT=1`; rerun `make nfs-dev` |
| Missing stack file | Run the `cp` command above |
| Chat / model errors | Keys in repo-root `.env`; URLs in local stack YAML |
| MCP / catalog tools | Signed in to Portal; nfs-generated app-config includes `mcpActions` |
| Installer `manifest unknown` on `ghcr.io/.../intelligent-assistant:bs_*` | Tag not published; edit `overlay/dynamic-plugins.platform.nfs.yaml`, verify with `skopeo inspect docker://ghcr.io/redhat-developer/rhdh-plugin-export-overlays/<plugin>:<tag>`, regen with `SKIP_EXPORT=1 make nfs-dev` |
| UI “could not load models”; `/api/intelligent-assistant/v1/models` **404** | IA backend failed to start (RHDH logs); older backend OCI builds may crash with `DOMMatrix is not defined` — bump backend tag in platform yaml and recreate installer/RHDH |
| OTEL / telemetry errors in assistant or backend logs | Set `OTEL_ANONYMIZATION_SECRET` in repo-root `.env` (see `.env.example`) |

See [Troubleshooting](troubleshooting.md).