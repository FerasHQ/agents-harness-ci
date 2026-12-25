// The recovery readers' one redactor (R5): what they print never carries a secret of a form it knows. It knows forms,
// not secrets: a password written in plain words passes, and so does a value of a name it does not take for a
// secret's. Every form is bounded, so a text of any length takes time in proportion to it. Read-only; Node only.

const MASK = '[redacted]';

/**
 * A value that is no secret: a reference to another (`$API_KEY`, `${X}`, `%TOKEN%`), one already masked, a flag, a
 * number, code (a call, a dotted name, `await`, a literal list or object), a type.
 */
const PLAIN =
  /^["']?(?:\$(?:\{[^}]*\}?|\(|[A-Za-z_][A-Za-z0-9_]*$)|%[A-Za-z0-9_]+%|\[redacted.*|true|false|null|undefined|none|nil|\d+(?:\.\d+)?|[^"'\s]*\(.*|[A-Za-z_$][\w$]*(?:\.[\w$]+)+|await|new|this|self|[[{].*|string|str|number|int|float|bytes|boolean|bool|any|unknown|object|dict|list|include|omit|same-origin)["']?$/i;

/** A value as a variable or a field holds it: quoted, or up to what ends it. */
const VALUE = String.raw`("[^"\n]{0,512}"|'[^'\n]{0,512}'|[^\s"',;)}\]]{1,512})`;
/** What joins a name to its value: `=`, `:`, `:=`, `$env:X = `. */
const JOIN = String.raw`["']?\s{0,8}(?::|=|:=)\s{0,8}`;

/** The forms masked, each with what stays of it. */
const FORMS = [
  // A private key: the whole block; one cut off before its end, its marker and the key lines after it.
  [/-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/g, () => `[private key ${MASK}]`],
  [/-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[^\n]*(?:\n[ \t]*[A-Za-z0-9+/=]{16,}[ \t]*(?=\n|$))*/g, () => `[private key ${MASK}]`],
  // Keys and tokens by the forms their issuers give them.
  [/\b(?:sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,}|rk_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[abeprs]-[A-Za-z0-9-]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|sbp_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,})\b/g, () => MASK],
  // A JSON web token: three dotted parts, the first a JSON header.
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, () => MASK],
  // Credentials in an address: the user stays (an empty one too), the password goes, a slash in it too.
  [/\b([a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@]{0,256}):[^\s@]{1,256}?@/gi, (_, before) => `${before}:${MASK}@`],
  // An authorization header's value, quoted or not.
  [/\b(authorization["']?\s{0,8}[:=]\s{0,8}["']?(?:bearer|basic|token|digest)\s+)[^\s"']+/gi, (_, before) => `${before}${MASK}`],
  [/\b(bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi, (_, before) => `${before}${MASK}`],
  // The value of a name that ends in a secret's word, any case: `api_key: …`, `$env:DB_PASSWORD = "…"`, `"token": "…"`;
  // never `tokenizer`, `tokens.ts`, `PWD`, `bypass`.
  [
    new RegExp(String.raw`((?:\$env:)?["']?\b[A-Za-z0-9_.-]{0,64}(?:secret|token|passw(?:or)?d|passwd|api[_-]?key|private[_-]?key|access[_-]?key|credentials?)s?${JOIN})${VALUE}`, 'gi'),
    (whole, before, value) => (PLAIN.test(value) ? whole : `${before}${MASK}`),
  ],
  // An environment name in capitals that ends in KEY or PASS: `STRIPE_KEY=…`, `DB_PASS=…`; never `foreign_key`.
  [
    new RegExp(String.raw`((?:\$env:)?["']?\b[A-Z0-9_]{1,64}_(?:KEY|PASS)${JOIN})${VALUE}`, 'g'),
    (whole, before, value) => (PLAIN.test(value) ? whole : `${before}${MASK}`),
  ],
];

/** The text with every secret of a known form masked. */
export function redact(text) {
  let out = String(text ?? '');
  for (const [form, keep] of FORMS) out = out.replace(form, keep);
  return out;
}
