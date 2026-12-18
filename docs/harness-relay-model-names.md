# Relay model names in CC Harness

Per-provider routes continue to use the existing backend environment registry. Model names from relays can contain Chinese channel labels, nested square-bracket labels, ASCII spaces inside those labels and a space separating the label from the actual model name. These exact names are opaque API identifiers and must not be translated, normalized or stripped.

The shared validHarnessModelId validator is used for registry model lists, live route catalogs, saved model parameters and the public runtime-selection endpoint. It accepts Unicode letters/numbers and known identifier punctuation up to160 characters, retains bracketed-label spacing, and rejects controls/newlines, arbitrary prose with whitespace, command punctuation and oversized IDs. The SDK OpenAI adapter forwards the exact model string as JSON. Existing Kimi-only official metadata validation remains unchanged.

No conversation, personality, memory or compression files are rewritten. Registry credentials are runtime-only backend configuration; frontend sees route IDs, display names and model lists. A route whose upstream group rejects the key remains subject to that provider's403; adding a route does not grant provider-side group access.
