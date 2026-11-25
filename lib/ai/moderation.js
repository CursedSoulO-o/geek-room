// Message moderation, ported from Quadra's moderation layer (same normalising lexicon logic).
// Whole-token matching on normalised text (so "assessment" or "class" never trip it), plus phrase rules and optional custom terms.
const { TERMS, PHRASES, LEET, SUFFIXES } = require('./lexicon');

const collapse = (s) => s.replace(/(.)\1+/g, '$1');
const normalise = (input) => String(input).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[0134578@$!|*]/g, (ch) => (LEET[ch] !== undefined ? LEET[ch] : ch));
function tokens(text) { // also re-joins runs of single letters ("f u c k")
  const raw = text.split(/[^a-z]+/).filter(Boolean), out = [...raw];
  let run = '';
  for (const t of raw) {
    if (t.length === 1) run += t;
    else { if (run.length >= 3) out.push(run); run = ''; }
  }
  if (run.length >= 3) out.push(run);
  return out;
}
const SEVERITY = { profanity: 1, sexual: 2, harassment: 2, hate: 3, threat: 3, custom: 1 };

function moderateText(input, policy = {}) {
  const clean = { flagged: false, categories: [], severity: 'low', redacted: input };
  if (policy.enabled === false || !String(input || '').trim()) return clean;
  const strict = policy.strictness === 'strict';
  const custom = (policy.blocked || []).map((t) => collapse(normalise(String(t).trim()))).filter(Boolean);
  const norm = normalise(input), toks = tokens(norm), hits = new Set(), bad = new Set();
  const terms = TERMS.filter((t) => strict || !t.strictOnly);
  for (const tok of toks) {
    const c = collapse(tok);
    for (const term of terms) {
      const base = collapse(term.t), forms = term.stem ? SUFFIXES.map((s) => collapse(base + s)) : [base];
      if (forms.includes(c) || forms.includes(tok)) { hits.add(term.c); bad.add(tok); }
    }
    if (custom.includes(c)) { hits.add('custom'); bad.add(tok); }
  }
  const phraseText = norm.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ');
  for (const p of PHRASES) if (p.re.test(phraseText)) hits.add(p.c);
  if (!hits.size) return clean;
  const level = Math.max(...[...hits].map((h) => SEVERITY[h] || 1));
  const redacted = String(input).split(/(\s+)/).map((w) => {
    const n = collapse(normalise(w).replace(/[^a-z]/g, ''));
    return [...bad].some((b) => collapse(b) === n) ? '▇'.repeat(Math.min(8, w.length)) : w;
  }).join('').slice(0, 280);
  return { flagged: true, categories: [...hits], severity: level >= 3 ? 'high' : level === 2 ? 'medium' : 'low', redacted };
}
const MODERATION_MESSAGE = "Let's keep the conversation respectful. Please rephrase your message.";
module.exports = { moderateText, MODERATION_MESSAGE };
