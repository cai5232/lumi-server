# Hereabouts integration

Pinned upstream is recorded in `hereabouts-upstream.json`; `vendor/hereabouts` is unmodified MIT upstream source. Python 3.12 collector runs independently on the host as the `hereabouts` system user. It is not part of the model/container process.

## Boundaries

- Apple account + AMap Web Key: `/etc/hereabouts/credentials.env` (root 0600). Apple password is never stored. Trusted sessions: `/var/lib/hereabouts/cookies` (0700). Main Apple password/2FA must never enter model requests.
- Private bridge: `scripts/hereabouts-http.py` and `.service`; bind the private Docker gateway `10.0.1.1:18765`, authenticated header only, no public proxy, no credential query strings. Exposes formatted context and nonsensitive configuration flags, not device IDs or cookie files.
- Backend runtime-only variables: `LUMI_HEREABOUTS_URL`, `LUMI_HEREABOUTS_TOKEN`. Bridge token is separately held in root 0600 `/etc/hereabouts/bridge.env`; never commit it or put it in build arguments.
- `hereabouts_location` is a read-only business tool in both normal chat and autonomous wake. Static schema; changing the current location never changes the schema. Adding this tool for the first time may invalidate the previous tool-prefix cache once.
- Current-turn location/weather is XML-escaped external data appended to the existing user-turn context; stable system/persona prompts, routes, memory APIs, history files and compression are not rewritten. Existing chat retention still applies to model-turn context and tool results; this is not a claim that historical chat contains no location data. No new model requests, wake scheduler or automatic Nocturne writes are introduced.
- Network/auth/disabled states return bounded safe errors or empty context and do not block ordinary chat. Main path waits at most 1.5s for the local bridge. The upstream formatter checks generation/device/coordinate system and labels stale/poor fixes rather than presenting them as live.
- Upstream stores the latest location snapshot and may store city-level completed-trip summaries in `trips.jsonl`. Do not describe it as storing no travel history.

## Weather on this VPS

Open-Meteo TLS connections from this host time out. The separate `scripts/hereabouts-collector.py` host adapter supplies AMap district weather to upstream’s unchanged weather cadence/retry/formatter. Install the script at `/opt/lumi-hereabouts-collector.py` and `scripts/hereabouts-weather.conf` at `/etc/systemd/system/hereabouts.service.d/weather.conf`. Live weather is queried at most once per 20 minutes and forecast at most once per 3 hours when the district is unchanged (approximately 80 weather calls/day). District changes may add calls. A failed forecast keeps confirmed live weather; failed live requests retain existing stale/error handling. No made-up weather or extra geocoding is used. `scripts/test-hereabouts-weather.py` tests parsing, Asia/Shanghai timestamps, cadence and failures offline.

## Operations

First setup stays disabled until Apple login, owner device selection and landmark coordinate calibration are complete. Do not reuse the Calendar App-specific password for Find My. Never infer a Chinese coordinate system without calibration. Keep Apple region-specific URL/SNI/TLS validation intact; the upstream optional global-edge route only changes strict Apple-host DNS targets.

Disable: set `/etc/hereabouts/config.json` `enabled=false`, increment `generation`, then stop `hereabouts.service`. Bridge remains available and returns empty context. Re-enable: set enabled and fresh generation/enabled_since, start collector. Do not auto-loop password authentication on failures. Use the upstream interactive re-login helper when owner is present, preserving all settings and existing cookies.

Health: protected `GET /v1/hereabouts/status` returns configured/enabled/deviceSelected/calibrated/reveal only. For collector diagnostics use service state, snapshot status/age and presence of address/weather/battery; avoid dumping credentials, cookies or raw authentication bodies.

## Validation

Upstream Python unittest suite is offline. Node tests cover bounded authenticated fetching, external markup escaping, disabled/failure/timeout behavior, stable chat/wake SDK tool registration, and actual user-turn context delivery through the HTTP chat route using a mocked SDK/provider. Tests never invoke a paid model. Actual Apple auth, 2FA, owner selection and two-coordinate landmark comparison are separate manual deployment checks.
