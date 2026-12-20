# Reply completion and health polling

The iOS send operation formerly awaited context usage and remarks after delivering the reply. Both the composer and view model remained locked during those GETs. Build 81 schedules cancellable metadata refresh separately and bounds its GET timeouts; paid chat submission and job idempotency are unchanged.

Production logs on December 20 showed three V8 heap-limit crashes while decoding/parsing JSON. The chat archive was approximately 170 MB. `/health` reparsed the entire archive on every poll. It now reads a revision-keyed small projection, coalesces concurrent cold reads, and refreshes the projection after successful archive writes. Returned objects are isolated. The 15-second pulse sampler uses the same small projection, and autonomous checks retain only thread IDs instead of an extra full archive while a model runs. Persistence queues now compare their stored promise when removing completed operations, releasing the previously retained full thread result.

Validation: projection burst/isolation/atomic replacement/write-race tests; persistence queue success/failure/replacement tests; existing history pagination, chat job, native SDK cache, wake flow, manual compaction and compression setting tests. The older direct-API keepalive-prefix test fails at its line 205 on both unchanged HEAD and this patch; no keepalive implementation changed. Initial sandbox runs could not bind localhost; network fixture tests were rerun with localhost permission. Native build 81 compiled and installed successfully.

No session reset, history deletion, prompt edits, model-route edits, or compression-policy changes are part of this fix.
