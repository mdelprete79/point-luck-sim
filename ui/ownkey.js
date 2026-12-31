// Point Luck: the commanders' chat with the player's own Claude key, for a copy of the game that does not run inside Claude (there window.claude is used, and none of this shows).
// The key stays in this browser, for this visit or until he forgets it, and goes nowhere but to api.anthropic.com. keySample() answers like window.claude's `sample`, so brain.js knows no difference.
// Anthropic's own library does the talking (vendor/anthropic.js), fetched only once there is a key.
const AT = 'point-luck-claude-key', read = s => { try { return s.getItem(AT); } catch (e) { return null; } };
// a plain order goes to the everyday model, a many-sided one to the most capable (isHard in brain.js)
const MODEL = { quick: 'claude-sonnet-5-6', default: 'claude-sonnet-5-6', complex: 'claude-opus-5-6' };
let key = read(sessionStorage) || read(localStorage), lib = null;

export const hasKey = () => !!key;
export const kept = () => !!read(localStorage);
export function forgetKey() { key = null; for (const s of [sessionStorage, localStorage]) try { s.removeItem(AT); } catch (e) {} }
const load = () => lib ||= import('../vendor/anthropic.js').catch(e => { lib = null; throw e; });
const open = async k => { const L = await load(); return [L, new L.default({ apiKey: k, dangerouslyAllowBrowser: true, maxRetries: 1 })]; }; // "dangerous" is for a page that carries its owner's key: here everyone brings his own
const says = e => String(e?.error?.error?.message || e?.message || e).slice(0, 200);

/** try it (a question that costs nothing), then keep it: for good, or for this visit. null, or what is wrong */
export async function useKey(k, keep) {
  k = String(k || '').trim(); if (!k) return 'Paste your key first.';
  try { const [, c] = await open(k); await c.models.list({ limit: 1 }); }
  catch (e) { return e?.status === 401 || e?.status === 403 ? 'Claude does not accept that key.' : `The key could not be checked. ${says(e)}`; }
  forgetKey(); key = k; try { (keep ? localStorage : sessionStorage).setItem(AT, k); } catch (e) {} return null;
}

/** the same call as window.claude's sample: (messages, { modelTier, effort, signal, tools }) -> { text, modelTierApplied }; it throws { code, message } */
export async function keySample() {
  if (!key) return null; const [L, client] = await open(key), A = L.default;
  return async (messages, { modelTier = 'default', effort = 'low', signal, tools = [] } = {}) => {
    try {
      const out = await client.beta.messages.toolRunner({
        model: MODEL[modelTier] || MODEL.default, max_tokens: 8000, max_iterations: 8, output_config: { effort }, cache_control: { type: 'ephemeral' }, // the second call of an order reads the first one's words at a tenth of the price or less
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', // a message declined by mistake is answered by another model
        thread: false, // an order is two calls at most as a rule: nothing for the server to remember between them
        messages, tools: tools.map(t => L.betaTool({ name: t.name, description: t.description, inputSchema: t.inputSchema || { type: 'object', properties: {} }, run: async input => JSON.stringify(await t.execute(input) ?? null) })),
      }, { signal });
      if (out.stop_reason === 'refusal') throw { code: 'refused', message: 'declined' };
      return { text: out.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim(), modelTierApplied: modelTier };
    } catch (e) {
      if (e?.code === 'refused') throw e;
      throw { code: e instanceof A.APIUserAbortError ? 'timeout' : e instanceof A.AuthenticationError || e instanceof A.PermissionDeniedError ? 'bad_key' : e instanceof A.RateLimitError ? 'rate_limited' : e instanceof A.BadRequestError ? 'invalid_request' : 'upstream_error', message: says(e) };
    }
  };
}
