// Relay catalogs use exact opaque names, including Chinese channel labels.
// Keep whitespace limited to bracketed channel names and their separators;
// model IDs never become shell text, URLs, filenames or instruction fragments.
const MODEL_ID = /^(?:\[[\p{L}\p{N}_ .:/·【】()（）+\-]+\] *)*[\p{L}\p{N}_.:/\[\]【】·()（）+\-]+$/u;
export function validHarnessModelId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 160 && MODEL_ID.test(value);
}
