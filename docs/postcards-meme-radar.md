# Postcards Out of Time and Meme Radar

Pinned upstream sources are vendored with their original licenses and `UPSTREAM.json` commits:

- https://github.com/lokilily/postcards-out-of-time — CC BY-NC 4.0, personal noncommercial integration. Native SwiftUI/SceneKit client in Lumi's local package; attribution is visible in the information sheet.
- https://github.com/leiiiyurong/meme-radar — MIT, original local seed database and UserPromptSubmit hook.

## Postcards

The existing chat/autonomous model receives the `postcards` tool. `schema` supplies the original complete draft format and validation requirements (Chinese body at least 3000 characters). The model writes the letter itself; no independent writer model or scheduled model invocation is configured. `send` requires a stable operation ID, persists the original draft and mailbox, and defaults to six hours in transit. Retries with the same ID and draft reuse the letter; differing drafts conflict. `draw` accepts sanitized SVG for illustrations or stamps; `deliver` permits early arrival.

The native app's chat menu opens **时间之外的明信片**. This uses the upstream native rotating rack, wax seal, folded letter and map, with authenticated per-chat mailbox routes. No example letters are copied to production. Sealed content/assets remain unavailable until the original arrival/open conditions allow them. Opened letter context is appended only to the current request, acknowledged after successful chat completion, and is not automatically written to memory. A lightweight 45-second local poll sends arrival notifications; it does not call a model.

Persistent data: `/data/postcards/<chat-id>/`. Optional environment variables:

- `LUMI_POSTCARDS_ENABLED=false` disables the tool and API.
- `LUMI_POSTCARDS_DELAY_MINUTES=360` changes transit duration.
- `LUMI_POSTCARDS_MUSIC=off` disables the original free public-recording search. Otherwise the upstream free sources are used; no paid image/music/model key is inherited.
- `PYTHON_EXECUTABLE` optionally selects Python 3 (standard library only for our adapter; SVG is rendered with the existing Sharp dependency).

## Meme Radar

`meme_radar` supports `search`, `list`, `candidates`, `refresh`, `add` and `lookup`. The original 78 seed memes are installed lazily into `/data/meme-radar/memes.db`. The native SDK UserPromptSubmit hook matches only the actual current user text, locally, with at most two hints and original per-session seen tracking. It performs no extra model request. Public heat-list refresh supplies candidates, not automatically verified definitions. Lookup without an independent provider key fails explicitly rather than borrowing the chat key.

- `LUMI_MEME_RADAR_ENABLED=false` disables the tool/hook.
- `LUMI_MEME_SEARCH_MODE`: upstream provider mode.
- Independent upstream settings can be supplied using `LUMI_MEME_DEEPSEEK_API_KEY`, `LUMI_MEME_DEEPSEEK_MODEL`, `LUMI_MEME_DEEPSEEK_BASE_URL`; corresponding `LUMI_MEME_GEMINI_*`; `LUMI_MEME_TAVILY_API_KEY`; or `LUMI_MEME_OPENAI_API_KEY`, `LUMI_MEME_OPENAI_BASE_URL`, `LUMI_MEME_OPENAI_MODEL`.

Keys remain environment-only. Python processes receive only the module's explicit settings, never the complete backend environment. Existing chat API routing, persona files, memory, compression and session restore are unchanged. Adding tool definitions changes the tool prefix once; no context reset is performed.

## Validation

`test/postcards-meme.test.js` covers seal access, arrival/open, context acknowledgment, illustration assets, restart persistence, operation deduplication/conflict, thread isolation, authentication, local seed queries and the original SDK hook. `harness-chat-flow.test.js` exercises both tools through the existing SDK MCP server and the hook using actual user text, alongside existing chat/image/memory/recovery/compaction checks. Upstream tests use only synthetic fixtures; no real user letters or calendars are modified.
