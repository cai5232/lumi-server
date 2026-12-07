// SPDX-License-Identifier: CC-BY-NC-SA-4.0
// Native SDK adapter for https://github.com/K1ssmytear/LoveNest/tree/main/anti-baguwen
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { editablePrompt } from './editable-prompt.js';
import { sleepNagVisibleText } from './no-sleep-nag.js';

export const defaultToneReminder = readFileSync(new URL('../vendor/anti-baguwen/口吻清单.md', import.meta.url), 'utf8');
const checker = fileURLToPath(new URL('./anti-baguwen-check.py', import.meta.url));
export function antiBaguwenVisibleText(value) {
  const raw = String(value || '').replace(/<lumi_tool_calls\b[^>]*>[\s\S]*?(?:<\/lumi_tool_calls>|$)/gi, '');
  const speech = [...raw.matchAll(/<speech>([\s\S]*?)<\/speech>/gi)].map(match => sleepNagVisibleText(match[1]));
  return [sleepNagVisibleText(raw), ...speech].filter(Boolean).join('\n\n');
}
export async function checkAntiBaguwen(text, mode = 'chat', { python = process.env.PYTHON || process.env.PYTHON_EXECUTABLE || 'python3', timeoutMs = 3000 } = {}) {
  const input = JSON.stringify({ text, mode });
  if (Buffer.byteLength(input) > 4_000_000) throw new Error('tone_check_too_large');
  return new Promise((resolve, reject) => {
    const env = { LANG: 'C.UTF-8' };
    for (const key of ['PATH','HOME','TMPDIR','USER','LOGNAME','DEVELOPER_DIR']) if (process.env[key]) env[key] = process.env[key];
    const child = spawn(python, ['-I', checker], { env, stdio: ['pipe', 'pipe', 'ignore'] });
    let stdout = '', settled = false;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); else resolve(value); };
    const timer = setTimeout(() => { child.kill('SIGKILL'); finish(new Error('tone_check_timeout')); }, timeoutMs);
    child.stdout.on('data', chunk => { stdout += chunk; if (stdout.length > 64000) { child.kill('SIGKILL'); finish(new Error('tone_check_output_limit')); } });
    child.once('error', () => finish(new Error('tone_check_unavailable')));
    child.stdin.on('error', () => {});
    child.once('close', code => {
      if (code !== 0) return finish(new Error('tone_check_failed'));
      try { const result = JSON.parse(stdout); if (!Array.isArray(result.rules) || !Number.isSafeInteger(result.count)) throw Error(); finish(null, result); }
      catch { finish(new Error('tone_check_invalid_result')); }
    });
    child.stdin.end(input);
  });
}
export async function createAntiBaguwenGuard({ directory, mode = 'chat', check = checkAntiBaguwen }) {
  let tone = '', rewrites = 0, checks = 0, errors = 0, allowedAfterLimit = 0;
  const rules = new Set();
  try { tone = (await editablePrompt(directory, 'tag-prompt-anti-baguwen-tone', defaultToneReminder).read()).trim(); }
  catch { errors++; }
  return {
    get rewrites() { return rewrites; },
    prompt: tone,
    promptHook: async () => tone ? { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: tone } } : {},
    async stop(input) {
      checks++;
      try {
        const visible = antiBaguwenVisibleText(input.last_assistant_message);
        if (!visible.trim()) return {};
        const result = await check(visible, mode);
        result.rules.forEach(id => rules.add(id));
        if (!result.count) return {};
        if (rewrites >= 2) {
          allowedAfterLimit++;
          console.info('[anti-baguwen] allowed_after_two_rewrites rules=' + result.rules.join(','));
          return {};
        }
        rewrites++;
        return { decision: 'block', reason: result.reason + '\n只重写回复，不重复已经完成的工具操作。' };
      } catch { errors++; return {}; } // Upstream fail-open behavior is intentional.
    },
    diagnostic: () => ({ enabled: true, checks, rewrites, maxRewrites: 2, allowedAfterLimit, errors, rules: [...rules] })
  };
}
