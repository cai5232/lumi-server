# Native cache transport

PokeAPI's verified native route uses LUMI_PROVIDER_POKEAPI_BASE_URL=https://www.poke2api.com
and LUMI_PROVIDER_POKEAPI_PROTOCOL=anthropic. The existing registry, model list,
model ID, Key and saved per-route parameters remain in place. No user session
or transcript is rebuilt. The runtime already resumes a session when a route
changes; the change updates its definition in place.

Native transport forwards the SDK's HTTP body and Anthropic headers unchanged,
including per-block cache_control, requested TTL and tool definitions. The
OpenAI adapter remains available for other providers; no unsupported cache
fields are invented for it. Prefer a tested native protocol when a compatible
provider supports both formats.

The capture proxy now passively reads numeric native SSE usage while piping
original response bytes. Unknown cache accounting remains unreported, distinct
from an explicit zero. It retains neither generated text nor auth headers.
Oversized SSE events are skipped by the bounded accounting tap.

Verification: native endpoint streaming tool calls; two real SDK turns in an
isolated temporary workspace, synthetic ~14k-token context, identical Session
on resume, requested 1h cache markers present. Reported ordinary input was
14591 on the initial call and 500 on the resumed call. The relay omitted the
cache-read field, so those deltas are NOT asserted to be a measured cache hit
count or a confirmed billing discount. No private chat was sent by these tests. A second isolated test recalled a
prior-turn synthetic label correctly; its system stayed 55,697 characters and
messages grew from 2 to 4 while ordinary input dropped from 14,609 to 468.
The provider's documented /v1/usage Key endpoint subsequently confirmed
aggregate cache_read_tokens during the native tests. This is provider-side
accounting evidence, not a measured per-call hit count or proof that an entire
production conversation hit.
The native SSE omission is a separate provider-accounting limitation.

Google's current docs say Gemini 4 supports implicit caching only; cache hits
are opportunistic, with no guaranteed retention window or savings. Forwarding
Claude-style 1h markers is a transport fix, not a promise that Gemini retains
an explicit one-hour cache. Pricing verification belongs to provider accounting.
https://aistudio.google.com/docs/caching

Tests: harness-native-cache, harness-request-capture, harness-openai-adapter,
harness-routes and harness-wake-cache-flow. Native fixture verifies byte-exact
request/response forwarding, TTL/header preservation, real cache counts, missing
vs zero, split UTF-8 and bounded oversized-event accounting.
