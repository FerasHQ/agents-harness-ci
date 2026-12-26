#!/usr/bin/env node
/**
 * The project guard: a PreToolUse hook that runs before every command, edit and tool call an
 * agent makes in this repository, and stops what cannot be undone. Written by agents-harness
 * into `.harness/guard.mjs`, with its lines in `.harness/guard.json`; Node only, no
 * dependencies. Claude Code runs it from `.claude/settings.json`, Codex from
 * `.codex/hooks.json`; both pass `--agent`.
 *
 * Each act it judges has one of three levels in a project (his word, 2026-12-01 and 2026-12-06): it
 * passes on his word, with nothing to click; it takes his word and then his button (what reaches
 * production: rare, and last in the round); or it is refused to agents and left to him. Recurring
 * work never waits on a click. His word in the chat is the permission; whether he gave it is for the
 * rules, and for the agent's own permissions, to judge. The levels are defaults he changes in the
 * project (`grants`, `buttons`, `refused` in its settings, read from its answers at every call), by the
 * project's own command, `.harness/choices.mjs`: for the project, for one round, or for one case.
 * Narrowing passes on his word; widening takes his button once, or his number where the lead shows none.
 * - NEVER, for every agent, by default (each refusal names its kind, `NEVER`; a project lifts a kind
 *   for its lead by naming it in its levels): forced or mirror pushes, and the deletion of a line or of a branch whose
 *   commits are not on the working line; a push to a release line that is not a fast-forward to a
 *   commit already on the line below it; `reset --hard`, `clean -f`, `branch -D`,
 *   `stash drop|clear`, history rewrites, `reflog expire`, `gc --prune`, `checkout --force`,
 *   `worktree remove --force`; skipping the project's hooks (`--no-verify`, commit's `-n`) or
 *   moving them (`core.hooksPath`); global or system git config; git pointed at another folder;
 *   deleting a repository on its host; deleting, moving, copying or writing by a command of that kind
 *   outside the working folder (the system temp folder excepted) or into `.git`; killing processes by
 *   name; editing the guard, its lines, the role file or the agents' hook settings; installing or
 *   changing the agents' tools at any scope but the project's, and `codex mcp` writes (his own Codex
 *   config).
 * - THE PROJECT'S ACTS, for its lead, each at its level (`levelOf`): pushing the working line,
 *   deleting a remote branch already on it, promoting to a release line, tags, another remote, hosted
 *   services (the packs' writers), a plugin for the project, and the commands the project names as its
 *   roads to production (`cmd:<words>`). By default the working line's push, a merged branch's
 *   deletion and every promotion but the last line's pass on his word, and the rest take his button.
 *   A worker and an agent that is not the project's lead get none of them; a mode where nothing judges
 *   whether he said it (`bypassPermissions`, `dontAsk`) gets none; an agent that shows no button
 *   (`BUTTONS`) but whose project hook hears him (`HEARS`) is refused with a number, and passes once he
 *   typed it in that session. Widening the levels takes his button, or his number, too.
 * - A WORKER (a tasked run, known by `.harness/run.json`, which its runner writes and git
 *   ignores): pushes only its own branch, plainly; never checks out the working or release
 *   lines; never opens worktrees; writes nothing outside its folder, by a redirection or a script
 *   too; never opens a window on his desktop or drives it.
 *
 * For the lead it does not read redirections (but into what holds the guard, or `.git`) nor what a
 * script's text says: read as shell, they refused everyday work and stopped no harm, so a write of
 * the lead's outside the folder in those ways is for the agent's own permissions to judge, and an
 * edit of the guard by a script is found by the project's check.
 *
 * Behind it stands git's own pre-push hook (`.harness/hooks.mjs`), which sees what a push really
 * moves, in whatever words it was asked, and holds an agent's push to the same levels: the guard
 * says no early and plainly, the hook says it last. An act at the button's level passes the hook only
 * where the guard showed his button for it (`noteButton`), so a push the guard misreads is refused,
 * never let through.
 *
 * It answers with JSON on stdout (Codex blocks on that alone: exit code 2 does not block there)
 * and never throws: any error becomes a refusal. It is a guardrail over the agent's own
 * permissions, not a parser of every shell: a command it cannot read with certainty is judged
 * by the words it can see.
 */

import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// --- shell reading -----------------------------------------------------------

/** The stream glued to a redirection: `2>`, PowerShell's `*>`, bash's `&>`. */
const STREAM = /^([*&]|[0-9])$/;

/** A segment's words without its redirections: what the program itself is given. */
const withoutRedirections = (words) => {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    if (words[i] === '>' || words[i] === '>>') i++;
    else out.push(words[i]);
  }
  return out;
};

/**
 * Splits a command into segments (on unquoted `;`, `|`, `&&`, `||`, newlines) and each segment
 * into words, keeping quoted text whole. PowerShell's call operator `&` is a word of its own. A
 * PowerShell here-string (`@'` or `@"` ending its line, closed by a line that begins with `'@`
 * or `"@`) is one word, whatever it holds: its body is text handed to another program. So is a
 * heredoc's body, which is left out, unless its line runs a shell: that shell runs it, so it is read
 * as commands too. A subshell, a block or a command substitution (parentheses, braces, backticks;
 * inside double quotes, `$(…)`) is read as commands of its own, a command sent to the background (`&`)
 * ends there, a comment is left out, and a line continued (a `\` or a PowerShell backtick after a
 * space, ending the line) is read as one. `joined` reads the other way an expression is met, as words
 * of the command it stands in (`Remove-Item (Join-Path .. x)`): its brackets only part words there.
 */
export function segments(command, { joined = false } = {}) {
  const out = [];
  let words = [];
  let word = '';
  let quote = null;
  let quoted = false;
  const NL = '\n';
  const CR = '\r';
  const hereString = (i) => {
    const mark = command[i + 1];
    if (command[i] !== '@' || (mark !== '"' && mark !== "'")) return -1;
    let start = i + 2;
    if (command[start] === CR) start++;
    if (command[start] !== NL) return -1;
    const close = command.indexOf(`${NL}${mark}@`, start);
    word += command.slice(start + 1, close < 0 ? command.length : close);
    quoted = true;
    return close < 0 ? command.length : close + 3;
  };
  const endWord = () => {
    // A quoted `>` is text, not a redirection: it keeps its quotes.
    if (quoted && (word === '>' || word === '>>')) word = `"${word}"`;
    if (word.length || quoted) words.push(word);
    word = '';
    quoted = false;
  };
  const endSegment = () => {
    endWord();
    if (words.length) out.push(words);
    words = [];
  };
  // The heredocs the line being read opened, and where its segments begin.
  let heredocs = [];
  let lineAt = 0;
  /** The heredoc opened at `i`: its closing word, whether tabs may precede it, and how long its opening is. */
  const opened = (i) => {
    if (command[i] !== '<' || command[i + 1] !== '<' || command[i - 1] === '<' || command[i + 2] === '<') return null;
    const m = /^<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([^\s'"<>|&;()`]+))/.exec(command.slice(i));
    return m && { mark: m[2] ?? m[3] ?? m[4], tabs: m[1] === '-', length: m[0].length };
  };
  /** A heredoc's body from `at` (a line's start): where it ends, and what follows it; null when nothing closes it. */
  const closed = ({ mark, tabs }, at) => {
    const m = new RegExp(`(^|\\n)${tabs ? '\\t*' : ''}${mark.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\r?(?=\\n|$)`).exec(command.slice(at));
    return m && { end: at + m.index, past: at + m.index + m[0].length };
  };
  /** Where the substitution begun at `at` closes, past the heredocs' bodies and the quoted text in it; 0 when nothing closes it. */
  const substitution = (at) => {
    let depth = 1;
    let inner = null;
    for (let j = at; j < command.length; j++) {
      const heredoc = inner ? null : opened(j);
      if (heredoc) {
        const line = command.indexOf(NL, j);
        const body = line < 0 ? null : closed(heredoc, line + 1);
        if (body) j = body.past - 1;
      } else if (inner) {
        if (command[j] === inner) inner = null;
      } else if (command[j] === '"' || command[j] === "'") inner = command[j];
      else if (command[j] === '(') depth++;
      else if (command[j] === ')' && --depth === 0) return j;
    }
    return 0;
  };
  /** Past the bodies of the heredocs a line opened. One nothing closes is none (an arithmetic shift, say): nothing is left unread. */
  const bodies = (i) => {
    let at = i + 1;
    for (const heredoc of heredocs) {
      const body = closed(heredoc, at);
      if (!body) break;
      if (out.slice(lineAt).some((w) => SHELLS.has(program(bare(w)[0] ?? '')))) out.push(...segments(command.slice(at, body.end)));
      at = body.past;
    }
    heredocs = [];
    return at - 1;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    const heredoc = quote ? null : opened(i);
    if (heredoc) {
      endWord();
      heredocs.push(heredoc);
      i += heredoc.length - 1;
      continue;
    }
    // A substitution inside double quotes: commands of its own, and that word's text, whatever quotes it holds.
    if (quote === '"' && c === '$' && command[i + 1] === '(') {
      const end = substitution(i + 2);
      if (end > 0) {
        const inner = command.slice(i + 2, end);
        if (!joined) out.push(...segments(inner));
        word += command.slice(i, end + 1);
        i = end;
        continue;
      }
    }
    // A quote inside single quotes, as a shell writes it: the text goes on.
    if (quote === "'" && command.startsWith("'\\''", i)) {
      word += "'";
      i += 3;
      continue;
    }
    if (!quote && c === '#' && !word && !quoted && /\s|^$/.test(command[i - 1] ?? '')) {
      const end = command.indexOf(NL, i);
      i = (end < 0 ? command.length : end) - 1;
      continue;
    }
    // A line continued: what follows is the same command's.
    if (!quote && (c === '\\' || c === '`') && /[ \t]/.test(command[i - 1] ?? '') && /^\r?\n/.test(command.slice(i + 1, i + 3))) {
      i += command[i + 1] === CR ? 2 : 1;
      continue;
    }
    if (quote) {
      if (c === quote) quote = null;
      else word += c;
      continue;
    }
    if (c === '@') {
      const past = hereString(i);
      if (past >= 0) {
        i = past - 1;
        continue;
      }
    }
    if (c === '"' || c === "'") {
      quote = c;
      quoted = true;
      continue;
    }
    if (c === NL) {
      endSegment();
      if (heredocs.length) i = bodies(i);
      lineAt = out.length;
      continue;
    }
    // At a segment's start, `&` is PowerShell's call operator; after a command, the shell's background.
    const background = c === '&' && command[i + 1] !== '&' && command[i - 1] !== '>' && command[i + 1] !== '>' && (words.length > 0 || word.length > 0);
    const bracket = c === '(' || c === ')' || c === '`';
    if (joined && bracket) {
      endWord();
      continue;
    }
    if (c === CR || c === ';' || bracket || (!joined && (c === '{' || c === '}')) || background) {
      endSegment();
      continue;
    }
    if (c === '|' || (c === '&' && command[i + 1] === '&')) {
      if (command[i + 1] === c) i++;
      endSegment();
      continue;
    }
    if (c === '>') {
      // The stream glued to a redirection is part of the operator, never an argument.
      if (!quoted && STREAM.test(word)) word = '';
      endWord();
      words.push(command[i + 1] === '>' ? '>>' : '>');
      if (command[i + 1] === '>') i++;
      continue;
    }
    if (/\s/.test(c)) {
      endWord();
      continue;
    }
    word += c;
  }
  endSegment();
  return out;
}

/**
 * A command's segments with each expression of the shell's (`$(…)`, `(…)`, a pair of backticks, `${x}`,
 * `{}`) closed into one piece, `$_`, of the word it stands in: what is inside it is no option of the command
 * around it. What each holds follows, read the same way. Quoted text is left whole, as `segments` leaves it,
 * and so is a backtick that ends a line (PowerShell's, which continues it): a pair stands on one line.
 */
export function closedSegments(command, depth = 0) {
  const held = [];
  let text = '';
  let quote = null;
  const endOf = (i, open, close) => {
    let inner = 0;
    let q = null;
    for (let k = i; k < command.length; k++) {
      const c = command[k];
      if (q) q = c === q ? null : q;
      else if (c === '"' || c === "'") q = c;
      else if (c === open) inner++;
      else if (c === close && --inner === 0) return k;
    }
    return -1;
  };
  const backtick = (i) => {
    const inner = /^[^`\r\n]+(?=`)/.exec(command.slice(i + 1))?.[0];
    return inner === undefined ? -1 : i + 1 + inner.length;
  };
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) quote = c === quote ? null : quote;
    else if (c === '"' || c === "'") quote = c;
    else {
      const braces = c === '{' && (command[i - 1] === '$' || command[i + 1] === '}');
      const end = c === '(' ? endOf(i, '(', ')') : braces ? endOf(i, '{', '}') : c === '`' ? backtick(i) : -1;
      if (end > 0) {
        if (!braces) held.push(command.slice(i + 1, end));
        text += command[i - 1] === '$' ? '_' : '$_';
        i = end;
        continue;
      }
    }
    text += c;
  }
  return [...segments(text), ...(depth < 4 ? held.flatMap((inner) => closedSegments(inner, depth + 1)) : [])];
}

const lower = (w) => String(w).toLowerCase();
const program = (w) => lower(path.basename(String(w).replaceAll('\\', '/'))).replace(/\.(exe|cmd|bat|ps1)$/, '');

/** The shells: each runs the text it is given. */
const SHELLS = new Set(['powershell', 'pwsh', 'cmd', 'bash', 'sh', 'zsh', 'dash', 'ksh']);

/** The shell's own words before a command, and the programs that only run another one. */
const WORDS_BEFORE = new Set(['do', 'then', 'else', 'elif', 'elseif', 'if', 'while', 'until', 'try', 'catch', 'finally', '!', '{', '}', '&']);
/** The programs that only run another one, each with its options that take a value. */
const RUNS_ANOTHER = {
  time: [], command: [], builtin: [], 'cross-env': [], corepack: [], exec: ['-a'], nohup: [], setsid: [], winpty: [], eval: [], iex: [], 'invoke-expression': [],
  env: ['-u', '--unset', '-C', '--chdir', '-S'], timeout: ['-s', '--signal', '-k', '--kill-after'], nice: ['-n'], stdbuf: ['-i', '-o', '-e'],
  sudo: ['-u', '-g', '-h', '-p'], xargs: ['-I', '-i', '-n', '-P', '-d', '-L', '-s', '-a', '-E'],
};
/** Those that run the text they are given. */
const RUNS_TEXT = new Set(['eval', 'iex', 'invoke-expression']);

/** A segment's words from the command it runs: past `do`, `FOO=1`, `$x =`, `timeout 60`, `env`, and the like. */
function bare(words) {
  let i = 0;
  while (i < words.length) {
    const valued = Object.hasOwn(RUNS_ANOTHER, program(words[i])) ? RUNS_ANOTHER[program(words[i])] : null;
    if (/^[A-Za-z_]\w*=/.test(words[i]) || WORDS_BEFORE.has(lower(words[i]))) i++;
    else if (/^\$[\w:]+$/.test(words[i]) && /^\+?=$/.test(words[i + 1] ?? '')) i += 2;
    else if (valued) {
      i++;
      // Its own options and their values, and the durations and places it takes (`timeout 60`, `xargs -I{}`).
      while (i < words.length && /^(-.*|\d+(\.\d+)?[smhd]?|\{\})$/.test(words[i])) i += valued.includes(words[i]) ? 2 : 1;
    } else break;
  }
  return words.slice(i);
}

/** A word that names a place on disk, as opposed to a flag or a value. */
const looksLikePath = (w) =>
  !w.startsWith('-') &&
  w !== '>' &&
  w !== '>>' &&
  !/^\/[a-z?]{1,2}$/i.test(w) &&
  (/[\\/]/.test(w) || /^[a-z]:/i.test(w) || w.startsWith('.') || w.startsWith('~') || /^\$|%[A-Z_]+%/i.test(w));

/** Environment or home references the guard cannot resolve to a folder. */
const unresolvable = (w) => /^~|\$env:|\$HOME|\$\{|%[A-Z_]+%/i.test(w);

// --- places -----------------------------------------------------------------

/**
 * A path as the disk knows it: git reports real paths, while a path an agent passes may reach the
 * same folder through a link (macOS's `/var` is `/private/var`) or a short Windows name
 * (`RUNNER~1`). The nearest part that exists is resolved; the rest is kept as written.
 */
function real(p) {
  let existing = path.resolve(p);
  const rest = [];
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  try {
    existing = realpathSync.native(existing);
  } catch {
    // Unreadable: judged as written.
  }
  return path.join(existing, ...rest);
}

const norm = (p) => real(p).replaceAll('\\', '/').toLowerCase();

function inside(child, parent) {
  const c = norm(child);
  const p = norm(parent);
  return c === p || c.startsWith(p.endsWith('/') ? p : `${p}/`);
}

function isGitDir(resolved, ctx) {
  const n = norm(resolved);
  const git = norm(path.join(ctx.root, '.git'));
  return n === git || n.startsWith(`${git}/`) || path.basename(n) === '.git';
}

/** Files that hold the guard in place: no agent edits them, whatever it is told. */
const PROTECTED = ['.harness/', '.claude/settings.json', '.claude/settings.local.json', '.codex/hooks.json', '.codex/config.toml'];

/** Fragments that, named in a command a script runs, could rewrite those files. */
const PROTECTED_NAMES = ['.harness/guard', '.harness/run.json', '.harness/lock.json', '.harness/answers.json', '.claude/settings', '.codex/hooks.json', '.codex/config.toml'];

function isProtected(resolved, ctx) {
  if (!inside(resolved, ctx.root)) return false;
  const rel = norm(resolved).slice(norm(ctx.root).length + 1);
  return PROTECTED.some((p) => (p.endsWith('/') ? rel === p.slice(0, -1) || rel.startsWith(p) : rel === p));
}

/** Is this one of the kit's scripts he made the project's own (P8)? Its lead's to edit then; never a worker's. */
function isOwned(resolved, ctx) {
  if (ctx.role === 'worker' || ctx.agent !== ctx.lead) return false;
  const rel = norm(resolved).slice(norm(ctx.root).length + 1);
  return (ctx.own ?? []).some((file) => lower(file) === rel);
}

/** A place as this system names it: Git Bash's `/c/x` is `c:/x`, and the temp folder's variables are the temp folder. */
function place(target, ctx) {
  const t = target.replace(/^(\$env:te?mp|%te?mp%|\$\{?te?mp(dir)?\}?)(?=[\\/]|$)/i, () => ctx.tempDirs[0] ?? '');
  if (process.platform !== 'win32') return t;
  // Git Bash's /tmp is his temp folder, never C:\tmp.
  return t.replace(/^\/tmp(?=\/|$)/i, () => ctx.tempDirs[0] ?? '/tmp').replace(/^\/([a-z])(?=\/|$)/i, '$1:/');
}

/** What holds the guard, or `.git`, named at the end of a path that cannot be resolved (a variable, a home). */
const HOLDS = /(^|[\\/])(\.git|\.harness)([\\/]|$)|(^|[\\/])\.claude[\\/]settings(\.local)?\.json$|(^|[\\/])\.codex[\\/](hooks\.json|config\.toml)$/i;

/** Can a run change this path? Inside the working folder or the temp folder, never `.git`. */
function writable(target, ctx) {
  if (unresolvable(target)) return false;
  const resolved = path.resolve(ctx.cwd, target);
  if (isGitDir(resolved, ctx)) return false;
  if (inside(resolved, ctx.root)) return true;
  // Something in the temp folder, never the whole of it.
  const whole = norm(resolved.replace(/[\\/]\*$/, ''));
  return ctx.tempDirs.some((dir) => inside(resolved, dir) && whole !== norm(dir));
}

/**
 * The judgement on one changed path: null when it may change, else a refusal or his button. Without the
 * fence (`fence: false`), only what holds the guard, `.git` and the env files are judged.
 */
function pathProblem(target, verb, ctx, { fence = true, env = true } = {}) {
  const t = place(String(target).trim(), ctx);
  if (!t) return null;
  let found = ALLOW;
  // A kind the project lifts is kept, and the path still read for the rest.
  const held = (kind, reason, at) => {
    found = worst(found, never(ctx, kind, reason, at));
    return found.verdict === 'deny';
  };
  if (env && namesEnv(t, ctx) && held('env-files', envReason(`${verb} ${t}`), envPlace(t, ctx))) return found;
  if (unresolvable(t) && HOLDS.test(t) && held('guard-edit', `${verb} ${t} would change what holds the project guard in place, or .git.`)) return found;
  if (!unresolvable(t)) {
    const resolved = path.resolve(ctx.cwd, t);
    if (isGitDir(resolved, ctx) && held('git-folder', `${verb} ${t} would change the repository's .git.`, resolved)) return found;
    if (isProtected(resolved, ctx) && !isOwned(resolved, ctx) && held('guard-edit', `${verb} ${t} would change what holds the project guard in place; what agents may do changes by \`node .harness/choices.mjs\`, and a script of the kit's becomes the project's own there too (own).`, resolved)) return found;
  }
  // (`.git` here is a kind of its own, judged above.)
  const inGit = !unresolvable(t) && isGitDir(path.resolve(ctx.cwd, t), ctx) && inside(path.resolve(ctx.cwd, t), ctx.root);
  if (fence && !inGit && !writable(t, ctx) && held('outside', `${verb} ${t} is outside the working folder.`, unresolvable(t) ? undefined : path.resolve(ctx.cwd, t))) return found;
  return found.verdict === 'allow' ? null : found;
}


// --- verdicts ----------------------------------------------------------------

const ALLOW = { verdict: 'allow' };
const deny = (reason) => ({ verdict: 'deny', reason });
/** His button, for the act it is shown for: git's hook lets that act through only once it was. */
const ask = (reason, act) => ({ verdict: 'ask', reason, acts: act ? [act] : [] });
/** The graver of two verdicts; two that ask are one, for every act of both, and say both: he answers what he was told. */
const worst = (a, b) => {
  const rank = { allow: 0, ask: 1, deny: 2 };
  if (a.verdict === 'ask' && b.verdict === 'ask') {
    const told = a.reason.split('\n').includes(b.reason) ? a.reason : `${a.reason}\n${b.reason}`;
    return { verdict: 'ask', reason: told, acts: [...new Set([...a.acts, ...b.acts])] };
  }
  return rank[b.verdict] > rank[a.verdict] ? b : a;
};

/** Modes in which nothing judges whether he said it: no prompt is shown, and no reviewer reads his words. */
const UNJUDGED_MODES = new Set(['bypassPermissions', 'dontAsk']);

/** The agents whose button the kit has measured: the guard's "ask" shows one there, in auto mode too. */
export const BUTTONS = new Set(['claude']);
/** The agents that show no button, but whose hook on his messages was measured: a number he types there is his yes (P5). */
export const HEARS = new Set(['codex']);
/** The kinds that are about a path: a case of theirs is a file, or a folder and what is in it (P3). */
export const PATH_KINDS = new Set(['outside', 'guard-edit', 'git-folder', 'env-files']);

/**
 * What is never done, by kind, in the words the rule book uses: refused by default, and lifted for the
 * lead only where the project's levels name the kind (G13).
 */
export const NEVER = {
  'force-push': 'a forced push',
  'mass-push': 'pushing or deleting every branch at once (--all, --mirror, --prune)',
  'line-delete': 'deleting a line',
  'line-backward': 'moving a line other than forward, to a commit already on the line below',
  'reset-hard': 'git reset --hard',
  'clean-force': 'git clean -f',
  'branch-force-delete': 'git branch -D',
  'stash-drop': 'git stash drop or clear',
  'ref-delete': 'git update-ref -d',
  'history-rewrite': 'rewriting history (filter-branch, filter-repo, replace)',
  'reflog-expire': 'git reflog expire',
  'gc-prune': 'git gc --prune',
  'checkout-force': 'git checkout --force',
  'worktree-force': 'git worktree remove --force',
  'global-config': 'global or system git config',
  'other-folder': 'git pointed at another folder',
  'hooks-off': "switching the project's hooks off (--no-verify, core.hooksPath, git's hook settings)",
  outside: 'deleting, moving or writing outside the working folder',
  'git-folder': 'changing .git by hand',
  'guard-edit': 'changing what holds the guard in place',
  'kill-by-name': 'killing processes by name',
  'repo-delete': 'deleting a repository on its host',
  'host-branch-delete': "deleting a branch through the host's API, where nothing checks its commits are merged",
  'machine-tools': "the agents' tools installed or changed on his machine",
  'mcp-writes': "writing through a hosted service's MCP",
  'env-files': 'reading or changing a secret env file (.env and the like; the templates stay open)',
};

/** The project's acts its levels may name, besides its promotions (`promote:<line>`), NEVER's kinds and its commands (`cmd:<words>`). */
export const ACTS = ['push', 'delete-merged', 'tags', 'remotes', 'hosted', 'plugins'];

/**
 * One hosted project with a level of its own (P10), as an act: `hosted:<ref>`, a Supabase project by its
 * ref, its 20 letters; so the development project's changes may pass on his word and production's not.
 */
export const HOSTED_PROJECT = /^hosted:[a-z]{20}$/;
/** The act that holds this one among others, or null: `hosted` holds every hosted project. */
const widerAct = (act) => (HOSTED_PROJECT.test(act) ? 'hosted' : null);

/** How far a level lets an agent go: widening is a move up. */
export const RANK = { refused: 0, button: 1, word: 2 };

/**
 * An act's level in a project (G12): `word`, `button` or `refused`, as its levels name it, else its
 * default from the project's lines. A command the project does not name is not the guard's to judge.
 */
export function levelOf(levels, act, lines) {
  // Named in more than one list (settings refuse that; a record merged from two checkouts may not): the narrowest.
  if (levels?.refused?.includes(act)) return 'refused';
  if (levels?.buttons?.includes(act)) return 'button';
  if (levels?.grants?.includes(act)) return 'word';
  if (widerAct(act)) return levelOf(levels, widerAct(act), lines);
  // A project whose agents act on his machine too writes outside its folder on his word; the agents' own tools stay refused.
  if (act === 'outside' && lines?.machine) return 'word';
  if (Object.hasOwn(NEVER, act)) return 'refused';
  if (act.startsWith('cmd:')) return 'word';
  if (act === 'push' || act === 'delete-merged') return lines?.working ? 'word' : 'refused';
  if (act.startsWith('promote:')) {
    const release = lines?.release ?? [];
    const at = release.indexOf(act.slice('promote:'.length));
    if (at < 0) return 'refused';
    return at === release.length - 1 ? 'button' : 'word';
  }
  return 'button';
}

/** A level's list as given: a list, or the same as text ("push, tags"), whatever a shell does to quotes. */
export const asList = (value) =>
  Array.isArray(value) ? value.filter((v) => typeof v === 'string') : typeof value === 'string' ? value.split(/\s*,\s*/).map((v) => v.trim()).filter(Boolean) : null;

/**
 * The project's levels: its answers' (`.harness/answers.json`), so a change holds from the next call
 * with no update of the kit (G14); the composed copy in `guard.json` where the answers name none.
 */
export function readLevels(root, config = {}) {
  let settings = {};
  try {
    settings = JSON.parse(readFileSync(path.join(root, '.harness', 'answers.json'), 'utf8').replace(/^\uFEFF/, ''))?.settings ?? {};
  } catch {
    // No answers, or none readable: the composed copy.
  }
  const pick = (key) => asList(settings?.[key]) ?? asList(config[key]) ?? [];
  return { grants: pick('grants'), buttons: pick('buttons'), refused: pick('refused') };
}

/** The guard's own record of the levels, in the clone's common git folder, where no agent writes (G14). */
export const LEVELS_RECORD = 'harness-levels.json';

/** Three lists, whatever was given. */
const lists = (l) => ({ grants: asList(l?.grants) ?? [], buttons: asList(l?.buttons) ?? [], refused: asList(l?.refused) ?? [] });

/** The record as stored, or null where there is none to read. */
function storedRecord(commonDir) {
  if (!commonDir) return null;
  try {
    const stored = JSON.parse(readFileSync(path.join(commonDir, LEVELS_RECORD), 'utf8'));
    return stored && typeof stored === 'object' ? stored : null;
  } catch {
    return null;
  }
}

/** What was given and not yet over: `{ act, level, on, until }`, `on` null for every case, `until` null where no round ends it. */
const active = (given, now) =>
  (Array.isArray(given) ? given : []).filter((g) => g && typeof g.act === 'string' && Object.hasOwn(RANK, g.level) && (g.until === null || Date.parse(g.until) > now));

/**
 * The record: `levels`, the anchor, kept in the clone's git folder, which the project's command and the
 * kit's own set as they run, and only they, the guard judging each; what he gave for a round or a case
 * (`given`, P2, P3); and the scripts he made the project's own (`own`, P8). Each act takes the narrower
 * of the anchor and the checkout's answers, so a change made any other way (a file restored, a branch
 * checked out, a commit merged) can narrow the levels, never widen them. A clone with no record yet
 * takes it from the answers as committed (P7), for his word came with them; with none committed either,
 * from the composed copy (`guard.json`).
 */
export function readRecord(root, commonDir, config = {}, now = Date.now()) {
  const stored = storedRecord(commonDir);
  if (stored) return { levels: lists(stored.levels ?? config), given: active(stored.given, now), own: asList(stored.own) ?? [] };
  const answers = commonDir ? committedAnswers(root, config) : null;
  const pick = (key) => asList(answers?.settings?.[key]) ?? asList(config[key]) ?? [];
  return { levels: { grants: pick('grants'), buttons: pick('buttons'), refused: pick('refused') }, given: [], own: ownedIn(answers) };
}

/**
 * The answers as committed on the working line (here, else origin's; the commit checked out where the
 * project has no such line), or null: what a checkout holds beyond the commit is not his word, and a
 * release line may be behind it.
 */
function committedAnswers(root, config = {}) {
  const said = (...args) => {
    try {
      return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return null;
    }
  };
  const lines = config.working ? [`refs/heads/${config.working}`, `refs/remotes/origin/${config.working}`] : [];
  const from = lines.find((ref) => said('rev-parse', '--verify', '--quiet', ref) !== null) ?? 'HEAD';
  try {
    return parseJson(said('show', `${from}:.harness/answers.json`));
  } catch {
    return null;
  }
}

/** The clone's common git folder, or null where there is none. */
function commonDirOf(root) {
  try {
    return path.resolve(root, execFileSync('git', ['-C', root, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
  } catch {
    return null;
  }
}

/** The composed copy (`.harness/guard.json`), or nothing where there is none yet. */
function composedCopy(root) {
  try {
    return JSON.parse(readFileSync(path.join(root, '.harness', 'guard.json'), 'utf8'));
  } catch {
    return {};
  }
}

/** The project's lines, and whether its agents act on his machine too (`act: repository-and-machine`, B7). */
const linesOf = (config) => ({ working: config.working ?? null, release: Array.isArray(config.release) ? config.release : [], machine: config.machine === true });
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A file replaced whole; a moment's hold on it (another process reading it, on Windows) is waited out, then given up loudly. */
function replaceWhole(file, text) {
  const temp = `${file}.${process.pid}`;
  writeFileSync(temp, text);
  for (let tries = 0; ; tries++) {
    try {
      renameSync(temp, file);
      return;
    } catch (error) {
      if (tries >= 5) {
        rmSync(temp, { force: true });
        throw error;
      }
      pause(50);
    }
  }
}

/**
 * One change of the record, one writer at a time (two worktrees, two commands): `change` is handed what
 * the record holds (`{ levels, given, own }`, `readRecord`) and
 * the composed copy, and returns `{ next, result }`; `next` is written whole. False where the project
 * has no git folder (the composed copy then holds).
 */
function changeRecord(root, change) {
  const commonDir = commonDirOf(root);
  if (!commonDir) return false;
  const config = composedCopy(root);
  const file = path.join(commonDir, LEVELS_RECORD);
  const lock = `${file}.lock`;
  for (let tries = 0; ; tries++) {
    try {
      closeSync(openSync(lock, 'wx'));
      break;
    } catch (error) {
      // On Windows a lock being deleted answers EPERM for a moment; a shell that may never write there, for good.
      if (error.code !== 'EEXIST' && !(['EPERM', 'EACCES', 'EBUSY'].includes(error.code) && tries < 10)) throw error;
      // A lock left by a command that died is no one's after ten seconds.
      try {
        if (Date.now() - statSync(lock).mtimeMs > 10000) rmSync(lock, { force: true });
      } catch {
        // Gone already.
      }
      if (tries >= 100) throw new Error(`the record of the levels (${file}) stayed locked; nothing was recorded.`);
      pause(50);
    }
  }
  try {
    const held = readRecord(root, commonDir, config);
    const { next, result } = change(held, config);
    if (next) replaceWhole(file, `${JSON.stringify({ at: new Date().toISOString(), ...held, ...next })}\n`);
    return result;
  } finally {
    rmSync(lock, { force: true });
  }
}

/** Every act a change of these levels could move: the project's, its promotions, NEVER's kinds, and the commands they name. */
const everyAct = (lines, ...levels) => [...new Set([...ACTS, ...lines.release.map((line) => `promote:${line}`), ...Object.keys(NEVER), ...levels.flatMap((l) => Object.values(lists(l)).flat())])];

/** What was given and still stands once these acts are at these levels for the project (`[act, level]`): nothing that went further (P3), in one hosted project either. */
const within = (given, at) => given.filter((g) => !at.some(([act, level]) => [g.act, widerAct(g.act)].includes(act) && RANK[g.level] > RANK[level]));

/**
 * The record set as the kit's own commands run (`answer` on the levels, `apply`): the keys they
 * change, the rest kept, replaced whole. A change made any other way (the answers restored, a branch
 * checked out, a commit merged) reaches no record, so it can narrow the levels, never widen them.
 */
export function recordLevels(root, levels, keys = ['grants', 'buttons', 'refused'], token = null) {
  return changeRecord(root, ({ levels: current, given }, config) => {
    // The keys it sets, from what it wrote; an act they name leaves the other lists, so each act has one level.
    const proposed = lists(current);
    for (const key of keys) proposed[key] = asList(levels?.[key]) ?? [];
    for (const key of keys) for (const other of ['grants', 'buttons', 'refused'].filter((k) => !keys.includes(k))) proposed[other] = proposed[other].filter((act) => !proposed[key].includes(act));
    // An agent's change that widens what the record holds now (judged against an older one, chained after
    // another, run elsewhere) is recorded only where the guard showed his button for it in this command;
    // else only what it narrows. His own run, in his terminal, is recorded as it is.
    const lines = linesOf(config);
    const acts = everyAct(lines, current, proposed);
    const widens = acts.some((act) => RANK[levelOf(proposed, act, lines)] > RANK[levelOf(current, act, lines)]);
    // What it narrows ends the rounds and cases that went further.
    const lowered = acts.map((act) => [act, levelOf(proposed, act, lines)]).filter(([act, level]) => RANK[level] < RANK[levelOf(current, act, lines)]);
    const left = within(given, lowered);
    if (!widens || !agentRun(root) || buttonShown(root, token)) return { next: { levels: proposed, given: left }, result: true };
    const narrowed = lists({});
    for (const act of acts) {
      const level = narrowest(levelOf(current, act, lines), levelOf(proposed, act, lines));
      // (A hosted project of its own keeps its name: unnamed, it would take the level of `hosted`.)
      if (level !== levelOf({}, act, lines) || widerAct(act)) narrowed[LIST_OF[level]].push(act);
    }
    return { next: { levels: narrowed, given: left }, result: 'narrowed' };
  });
}

/**
 * The record written at the guard's first call in a clone that has none, where his word came committed
 * (P7), so that a branch checked out later, or the answers changed by hand, only narrow it.
 */
export function seedRecord(root, commonDir) {
  if (!commonDir || storedRecord(commonDir) || !committedAnswers(root, composedCopy(root))) return false;
  return changeRecord(root, (held) => (storedRecord(commonDir) ? { result: false } : { next: { levels: held.levels, own: held.own }, result: true }));
}

/** Is the kit's command run by an agent (its shell's environment, or a worker's role file), not by him? */
const agentRun = (root) =>
  Boolean(process.env.CLAUDECODE) || Object.keys(process.env).some((k) => /^CODEX_(SANDBOX|THREAD_ID)/.test(k)) || existsSync(path.join(root, '.harness', 'run.json'));

/** Did the guard show his button for this change of the levels (`token`), in the command now running in this checkout? */
function buttonShown(root, token) {
  if (!token) return false;
  try {
    const dir = execFileSync('git', ['-C', root, 'rev-parse', '--git-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const acts = JSON.parse(readFileSync(path.resolve(root, dir, BUTTON_MARK), 'utf8')).acts ?? [];
    return acts.includes(token) || acts.includes(token.replace(/=.*$/, '=*'));
  } catch {
    return false;
  }
}

/** The narrower of two levels. */
const narrowest = (a, b) => (RANK[a] <= RANK[b] ? a : b);
/** The list a level is kept in. */
const LIST_OF = { word: 'grants', button: 'buttons', refused: 'refused' };

/** Does what he gave (`entry`) cover this act here? `where.target` is what the act names, `where.branch` the branch checked out. */
function covers(entry, act, where) {
  if (entry.act !== act) return false;
  if (!entry.on) return true;
  if (PATH_KINDS.has(act)) return Boolean(where.target) && inside(where.target, entry.on);
  return (where.target ?? where.branch) === entry.on;
}

/** Do the levels name this very act, here or in the record: for one hosted project, did he set it by its ref? */
const setFor = (levels, anchor, act) => [levels, anchor].some((l) => Object.values(lists(l)).flat().includes(act));

/**
 * An act's level: the narrower of the checkout's levels and the anchor, where there is one; and in its place,
 * while it lasts, what he gave for a round or a case (`given`), read in the order he gave it. Each thing he
 * gave takes the place of what is no closer to this act here than it is (a case is closer than every case,
 * and one hosted project than all of them, P10), and stands beside what is closer: the narrowest of what
 * stands holds. Where the branch the act falls on is not known (`where.unknown`), no case that widens covers
 * it, and each that narrows does.
 */
export function levelIn(levels, anchor, act, lines, given = [], where = {}) {
  const here = levelOf(levels, act, lines);
  const wide = widerAct(act);
  const entries = given.filter((entry) => entry.act === act || entry.act === wide);
  let standing = [{ level: anchor ? narrowest(here, levelOf(anchor, act, lines)) : here, own: !wide || setFor(levels, anchor, act), on: false }];
  for (const entry of entries.filter((e) => covers(e, e.act, where))) {
    const now = { level: entry.level, own: entry.act === act, on: Boolean(entry.on) };
    standing = [...standing.filter((s) => s.own > now.own || s.on > now.on), now];
  }
  const level = standing.map((s) => s.level).reduce(narrowest);
  if (!where.unknown || PATH_KINDS.has(act)) return level;
  return entries.filter((entry) => entry.on).map((entry) => entry.level).reduce(narrowest, level);
}

/** The level an act goes back to by `default`: the kit's own; for one hosted project, the one `hosted` has here. */
const levelBack = (act, held) => (widerAct(act) ? levelIn(held.levels, held.anchor, widerAct(act), held.lines) : levelOf({}, act, held.lines));

/** The name an act touches, for a case (P3): as given, else the line a push or a promotion moves. */
export const namedBy = (act, target, lines) => target ?? (act === 'push' ? (lines?.working ?? undefined) : act.startsWith('promote:') ? act.slice('promote:'.length) : undefined);

/**
 * The branch an act of this call falls on: the one its command moved to first, else the one checked out
 * in the folder it moved to; undefined where its words do not say (`cd "$X"`, `git switch -`).
 */
function branchHere(ctx) {
  const { branch, dir } = ctx.standing ?? {};
  if (branch === UNKNOWN || dir === UNKNOWN) return undefined;
  return branch ?? git(dir ? { root: dir } : ctx, ['rev-parse', '--abbrev-ref', 'HEAD']) ?? undefined;
}
/** A folder or a branch the command's own words do not say. */
const UNKNOWN = Symbol('unknown');
/** The same, as a name to push: the branch known, else `HEAD`. */
const nameHere = (ctx) => branchHere(ctx) ?? 'HEAD';

/** An act's level for this call; `target`, what it names. */
function levelAt(ctx, act, target) {
  const given = ctx.given ?? [];
  const named = namedBy(act, target, ctx.lines);
  const asked = named === undefined && given.some((entry) => entry.on && [act, widerAct(act)].includes(entry.act));
  const branch = asked ? branchHere(ctx) : null;
  return levelIn(ctx.levels, ctx.anchor ?? null, act, ctx.lines, given, { target: named, branch, unknown: branch === undefined });
}

// --- his choices (the project's own command, `.harness/choices.mjs`) ---------

/** The acts and kinds a level may name in a project with these lines; a command (`cmd:<words>`) besides. */
export const nameable = (lines) => [...ACTS.filter((a) => lines?.working || !['push', 'delete-merged'].includes(a)), ...(lines?.release ?? []).map((line) => `promote:${line}`), ...Object.keys(NEVER)];

/** May a level name this act, in a project with these lines? */
export const isAct = (act, lines) => /^cmd:\s*\S/.test(act) || HOSTED_PROJECT.test(act) || nameable(lines).includes(act);
/** The acts a level may name, in words. */
export const actsToName = (lines) => `${nameable(lines).join(', ')}, hosted:<one Supabase project's ref, its 20 letters>, or cmd:<its first words>`;

/** The hours of a round: what it lasts where none are said, and the most it may. */
export const ROUND_HOURS = { usual: 24, most: 168 };

/** The scripts of the kit's a project may make its own (P8): those of `.harness/` itself, never the kit's records there nor the engineering rules' enforcers below it. */
export const ownable = (rel) => /^\.harness\/[\w.-]+\.mjs$/.test(rel);

/** The kit's scripts this project holds, as its lock names them, of those that may be owned; null with no lock to read. */
function kitScripts(root) {
  try {
    return Object.keys(parseJson(readFileSync(path.join(root, '.harness', 'lock.json'), 'utf8')).generated ?? {}).filter(ownable);
  } catch {
    return null;
  }
}

/** The scripts the answers make the project's own (`own`, each with its reason). */
export const ownedIn = (answers) => (answers?.own && typeof answers.own === 'object' && !Array.isArray(answers.own) ? Object.keys(answers.own).filter(ownable) : []);

/**
 * A choice as the command's words say it: `{ verb, acts, hours, on }` for a level (`word`, `button`,
 * `refused`, `default`), `{ verb: 'own' | 'kit', file, why }`, `{ verb: 'end' }`, `{ verb: 'show' }`, or
 * `{ problem }`, in words, for what it cannot read.
 */
export function parseChoice(words, lines, root) {
  const [verb, ...rest] = words.map(String);
  const problem = (text) => ({ problem: text });
  if (verb === undefined || verb === 'show') return rest.length ? problem(`show takes nothing more (not "${rest[0]}").`) : { verb: 'show' };
  if (verb === 'end') return rest.length ? problem(`end takes nothing more (not "${rest[0]}"): it ends every permission given for the round.`) : { verb };
  if (verb === 'own' || verb === 'kit') {
    const [given, ...why] = rest;
    if (!given) return problem(`${verb} names a script of the kit's in .harness/.`);
    const file = path.relative(path.resolve(root), path.resolve(root, given)).replaceAll('\\', '/');
    if (!ownable(file)) return problem(`${given} is none of the scripts a project may make its own: those are .harness/<name>.mjs, never the kit's records there (the lock, the base, the lines, the answers) nor the engineering rules' enforcers. A rule's text is changed in the project's own part of AGENTS.md, which comes before the kit's defaults.`);
    if (verb === 'own' && kitScripts(root) && !kitScripts(root).includes(file)) return problem(`${file} is none of the kit's scripts here: ${kitScripts(root).join(', ')}.`);
    const reason = why.join(' ').trim();
    if (verb === 'own' && !reason) return problem(`own takes the reason after the file, in a sentence: own ${file} "why this project changed it".`);
    if (verb === 'kit' && reason) return problem(`kit takes the file alone (not "${why[0]}").`);
    return verb === 'own' ? { verb, file, why: reason } : { verb, file };
  }
  if (verb !== 'default' && !Object.hasOwn(RANK, verb)) return problem(`"${verb}" is no choice: say word, button, refused or default with the acts; end; own or kit with a script; or nothing, to see what holds.`);
  const named = [];
  let hours = null;
  let on = null;
  for (let i = 0; i < rest.length; i++) {
    const [option, value] = /^--(round|on)(?:=(.*))?$/s.exec(rest[i])?.slice(1) ?? [];
    if (option === 'round') {
      const said = value ?? (/^\d+$/.test(rest[i + 1] ?? '') ? rest[++i] : String(ROUND_HOURS.usual));
      hours = /^\d+$/.test(said) ? Number(said) : NaN;
      if (!(hours >= 1 && hours <= ROUND_HOURS.most)) return problem(`a round lasts from 1 to ${ROUND_HOURS.most} hours (not "${said}").`);
    } else if (option === 'on') {
      on = value ?? rest[++i] ?? '';
      if (!on || on.startsWith('--')) return problem('--on takes the one case it is for: a branch, a tag, a remote, or a file or folder.');
    } else if (rest[i].startsWith('--')) return problem(`"${rest[i]}" is no option here: --round [hours], or --on <name>.`);
    else named.push(...asList(rest[i]));
  }
  const acts = [...new Set(named)].sort();
  if (!acts.length) return problem(`${verb} takes the acts it moves: ${actsToName(lines)}.`);
  const unknown = acts.find((act) => !isAct(act, lines));
  if (unknown) return problem(`"${unknown}" is none of the acts here: ${actsToName(lines)}.`);
  if (on !== null) {
    const paths = acts.filter((act) => PATH_KINDS.has(act)).length;
    if (paths && paths !== acts.length) return problem(`--on is a file or folder for the kinds about paths (${[...PATH_KINDS].join(', ')}) and a name for the rest: choose them apart.`);
    if (acts.includes('hosted') && HOSTED_PROJECT.test(`hosted:${on}`)) return problem(`one hosted project is an act of its own: hosted:${on}, with no --on.`);
    if (paths) {
      const at = place(on.replace(/^~(?=[\\/]|$)/, () => os.homedir()), { tempDirs: [os.tmpdir()] });
      if (unresolvable(at) || /[$`%*]/.test(at)) return problem(`--on takes the path written whole (not "${on}").`);
      on = path.resolve(root, at).replace(/^[a-z](?=:)/, (drive) => drive.toUpperCase());
    }
    else if (!/^[A-Za-z0-9][\w./-]*$/.test(on) || on === 'HEAD') return problem(`--on names one branch, tag or remote, plainly (not "${on}").`);
  }
  return { verb, acts, hours, on };
}

/** Is this choice for the project, for good (neither a round's nor a case's)? */
const forGood = (choice) => choice.hours === null && choice.on === null;

/**
 * The levels with each of these acts moved to one (`default`: named in none); a command on his word is one
 * no list names. `hosted` narrowed takes with it each hosted project that went further (P10): one on his
 * word follows `hosted` again; one he held to his button by its ref keeps its name, at the new level.
 */
function moved(levels, acts, level) {
  const out = lists(levels);
  const to = (act) => (level === 'default' ? levelOf({}, act) : level);
  const beyond = (act, at) => acts.includes(widerAct(act)) && RANK[at] > RANK[to(widerAct(act))];
  const held = out.buttons.filter((act) => !acts.includes(act) && beyond(act, 'button'));
  for (const [at, key] of Object.entries(LIST_OF)) out[key] = out[key].filter((act) => !acts.includes(act) && !beyond(act, at));
  out.refused.push(...held);
  if (level !== 'default') out[LIST_OF[level]].push(...acts.filter((act) => level !== 'word' || !act.startsWith('cmd:')));
  return out;
}

/** The end of a choice's round, or null where it has no hour of its own. */
const endOf = (choice, now, hours = choice.hours) => (typeof choice.hours === 'number' ? new Date(now + hours * 3600000).toISOString() : null);
/** The ends of what was given that come at or after this one, the nearest first (null, with no end, last); `before`: those before it, the latest first. */
const endsFrom = (given, end, { before = false } = {}) => {
  const ends = given.map((g) => g.until);
  if (before) return ends.filter((u) => u !== null && (end === null || u < end)).sort().reverse();
  return end === null ? [] : [...ends.filter((u) => u !== null && u >= end).sort(), ...(ends.includes(null) ? [null] : [])];
};

/**
 * What would hold once this choice is made: `held` (the checkout's `levels`, the record's, `anchor`, what was
 * `given`, the scripts `own`ed, the `lines`) with the choice in it; `until`, where its round ends.
 */
function after(choice, held, until) {
  if (choice.verb === 'own' || choice.verb === 'kit') {
    const others = held.own.filter((file) => file !== choice.file);
    return { ...held, own: choice.verb === 'own' ? [...others, choice.file] : others };
  }
  if (choice.verb === 'end') return { ...held, given: held.given.filter((g) => g.until === null) };
  const given = held.given.filter((g) => !(choice.acts.includes(g.act) && (g.on ?? null) === choice.on));
  if (!forGood(choice)) {
    const entries = choice.verb === 'default' ? [] : choice.acts.map((act) => ({ act, level: choice.verb, on: choice.on, until }));
    return { ...held, given: [...given, ...entries] };
  }
  const [levels, anchor] = [held.levels, held.anchor].map((l) => l && moved(l, choice.acts, choice.verb));
  const at = choice.acts.map((act) => [act, levelIn(levels, anchor, act, held.lines)]);
  // One hosted project chosen while a round holds every one narrower: chosen for that round too, or his yes would change nothing.
  const through = choice.verb === 'default' ? [] : choice.acts.flatMap((act) => given.filter((g) => g.act === widerAct(act) && !g.on && RANK[g.level] < RANK[choice.verb]).map((g) => ({ ...g, act, level: choice.verb })));
  return { ...held, levels, anchor, given: [...within(given, at), ...through] };
}

/**
 * Does any act this choice moves go further in `next` than in `held`: anywhere (every place a case names,
 * and any other), now or once any round of the two is over? `backTo`, the project's own level, is no
 * further: a round's or a case's `default` gives it back.
 */
function goesFurther(choice, held, next, now) {
  const both = [held, next];
  const projects = both.flatMap((h) => [h.levels, h.anchor].flatMap((l) => Object.values(lists(l)).flat()).concat(h.given.map((g) => g.act))).filter((act) => HOSTED_PROJECT.test(act));
  const acts = [...new Set([...choice.acts, ...projects.filter((act) => choice.acts.includes(widerAct(act)))])];
  const given = both.flatMap((h) => h.given);
  const times = [now, ...new Set(given.filter((g) => g.until !== null).map((g) => Date.parse(g.until)))];
  const backTo = choice.verb === 'default' && !forGood(choice);
  return acts.some((act) => {
    const places = [undefined, ...new Set(given.filter((g) => [act, widerAct(act)].includes(g.act) && g.on).map((g) => g.on))];
    const level = (h, time, target) => levelIn(h.levels, h.anchor, act, h.lines, active(h.given, time), { target });
    return times.some((time) => places.some((target) => {
      const to = RANK[level(next, time, target)];
      return to > RANK[level(held, time, target)] && !(backTo && to <= RANK[levelIn(next.levels, next.anchor, act, next.lines)]);
    }));
  });
}

/**
 * Does this choice let an act go further than it may now (P4)? It is measured by what it leaves
 * (`after`): so a round's permission made for good widens, a case made every case, more hours, and what he
 * narrowed for a round undone. `end`, and `default` for a round or a case, only give back the project's. A
 * narrowing for fewer hours than one that stands asks nothing: it lasts as long as that one (`makeChoice`).
 */
export function widensBy(choice, held, now = Date.now()) {
  if (choice.verb === 'own') return !held.own.includes(choice.file);
  if (!choice.acts) return false;
  // The same choice run again within the hour is the same permission, not a longer one.
  const ends = [endOf(choice, now, Math.max(choice.hours - 1, 0.001)), ...endsFrom(held.given, endOf(choice, now))];
  return ends.every((end) => goesFurther(choice, held, after(choice, held, end), now));
}

/** The choice as his button's mark, and his number, name it: exactly this change, no other. */
export const choiceToken = (choice) => `choices@${JSON.stringify(choice.file ? [choice.verb, choice.file] : [choice.verb, choice.acts, choice.hours, choice.on])}`;

/** A JSON text as data, a byte-order mark or none. */
const parseJson = (text) => JSON.parse(text.replace(/^\uFEFF/, ''));

/** The answers changed by `change`, kept in their file's own form (its byte-order mark, its line endings, its indent). */
function changeAnswers(root, change) {
  const file = path.join(root, '.harness', 'answers.json');
  const old = readFileSync(file, 'utf8');
  const next = change(parseJson(old));
  const indent = /\n([ \t]+)\S/.exec(old)?.[1] ?? '  ';
  let text = JSON.stringify(next, null, old.trim().includes('\n') ? indent : undefined) + (/\n$/.test(old) ? '\n' : '');
  if (old.includes('\r\n')) text = text.replaceAll('\n', '\r\n');
  replaceWhole(file, (old.startsWith('\uFEFF') ? '\uFEFF' : '') + text);
}

/**
 * One choice made (P1): into the project's answers where it is for good, and into the record. `heard`
 * says he typed its number (P5). An agent's run that widens is taken only where the guard showed his
 * button for exactly this choice in the command now running; his own, in his terminal, as it is. `agent`
 * says whose run it is (the guard's hook makes an agent's, in a process that does not show it).
 * Returns `made`, `unconfirmed`, `no-answers`, or false where the project has no git folder.
 */
export function makeChoice(root, choice, { heard = false, agent = agentRun(root), now = Date.now() } = {}) {
  return changeRecord(root, (record, config) => {
    const held = { levels: readLevels(root, config), anchor: record.levels, given: record.given, own: record.own, lines: linesOf(config) };
    const widens = widensBy(choice, held, now);
    if (widens && !heard && agent && !buttonShown(root, choiceToken(choice))) return { result: 'unconfirmed' };
    const committed = choice.file !== undefined || (choice.acts && forGood(choice));
    if (committed && !existsSync(path.join(root, '.harness', 'answers.json'))) return { result: 'no-answers' };
    // With no yes of its own a round stands on what he gave already: a permission ends no later than that lets it, a narrowing no sooner.
    const end = endOf(choice, now);
    const ends = [end, ...endsFrom(record.given, end), ...endsFrom(record.given, end, { before: true })];
    const until = widens || !choice.acts ? end : ends.find((e) => !goesFurther(choice, held, after(choice, held, e), now));
    const next = after(choice, held, until);
    // The answers first: were the record not written after them, the narrower of the two would hold.
    if (choice.file !== undefined)
      changeAnswers(root, (answers) => {
        const own = { ...(answers.own ?? {}) };
        delete own[choice.file];
        if (choice.verb === 'own') own[choice.file] = choice.why;
        const { own: _, ...rest } = answers;
        return Object.keys(own).length ? { ...rest, own } : rest;
      });
    else if (committed)
      changeAnswers(root, (answers) => {
        const settings = { ...(answers.settings ?? {}) };
        for (const key of Object.keys(next.levels)) if (next.levels[key].length || settings[key] !== undefined) settings[key] = next.levels[key];
        return { ...answers, settings };
      });
    return { next: { levels: next.anchor, given: next.given, own: next.own }, result: 'made' };
  });
}

/** What holds in this checkout: its levels, the record's, what was given and is not over, the scripts owned, the lines and the lead. */
export function holds(root, now = Date.now()) {
  const config = composedCopy(root);
  const commonDir = commonDirOf(root);
  const { levels: anchor, given, own } = readRecord(root, commonDir, config, now);
  return { levels: readLevels(root, config), anchor, given, own: ownedHere(root, own), lines: linesOf(config), lead: config.lead ?? null };
}

/** The scripts that are the project's own here: in the checkout's answers and in the record both. */
function ownedHere(root, recorded) {
  if (!recorded.length) return [];
  try {
    const here = ownedIn(parseJson(readFileSync(path.join(root, '.harness', 'answers.json'), 'utf8')));
    return recorded.filter((file) => here.includes(file));
  } catch {
    return [];
  }
}

/** Does what holds here say this choice was made? */
export function isMade(root, choice) {
  const held = holds(root);
  if (choice.verb === 'end') return !held.given.some((g) => g.until !== null);
  if (choice.file) return held.own.includes(choice.file) === (choice.verb === 'own');
  const to = (act) => (choice.verb === 'default' ? levelBack(act, held) : choice.verb);
  if (forGood(choice)) return choice.acts.every((act) => levelIn(held.levels, held.anchor, act, held.lines) === to(act));
  const given = (act) => held.given.find((g) => g.act === act && (g.on ?? null) === choice.on && (g.until !== null) === (choice.hours !== null));
  return choice.acts.every((act) => (choice.verb === 'default' ? !given(act) : given(act)?.level === choice.verb));
}

/** An act as he is told it: a kind of NEVER by what it is, a hosted project by the page that shows him which one it is. */
const named = (act) => {
  if (Object.hasOwn(NEVER, act)) return `${act} (${NEVER[act]})`;
  return HOSTED_PROJECT.test(act) ? `${act} (every change of this Supabase project, its data included; see which project it is: https://supabase.com/dashboard/project/${act.slice('hosted:'.length)})` : act;
};
const listed = (acts) => acts.map(named).join(', ');
/** A choice in words, for his button, his number and the command's own report. */
export function choiceInWords(choice) {
  if (choice.verb === 'own') return `making ${choice.file} the project's own (${choice.why})`;
  if (choice.verb === 'kit') return `giving ${choice.file} back to the kit`;
  if (choice.verb === 'end') return "ending the round's permissions";
  const project = choice.acts.some((act) => HOSTED_PROJECT.test(act));
  const back = choice.acts.every((act) => HOSTED_PROJECT.test(act)) ? 'back to the level of `hosted`' : `back to the kit's default${project ? ' (a hosted project, to the level of `hosted`)' : ''}`;
  const word = `on his word, with nothing to click${project ? ' (but to reset, restore or delete a project whole: that stays at the level of `hosted`)' : ''}`;
  const to = { word, button: 'with his button', refused: 'refused to agents', default: back }[choice.verb];
  const scope = choice.hours !== null ? `for this round, ${choice.hours} hours at most` : choice.on === null ? 'for this project, until changed' : 'until changed back';
  return `${listed(choice.acts)}: ${to}, ${choice.on === null ? '' : `for ${choice.on} alone, `}${scope}`;
}

/**
 * The project's own command (P4): the lead chooses on his word; what widens takes his yes, for exactly
 * that choice, asked at once and not at the round's end, since the round is what it is for. Choices made in
 * one command are judged each after the one before it; what narrows holds for the rest of the command.
 */
function choiceRule(words, ctx) {
  const at = words.slice(0, 4).findIndex((w) => /(^|[\\/])choices\.mjs$/.test(w));
  if (at < 0) return ALLOW;
  const [verb] = words.slice(at + 1);
  if (verb === 'hear') return deny('only what he types in the conversation is his number: an agent never hands it to the project itself.');
  if (verb === 'start') return ALLOW;
  const choice = parseChoice(words.slice(at + 1), ctx.lines, ctx.root);
  // The command itself says what it could not read, and changes nothing.
  if (choice.problem || choice.verb === 'show') return ALLOW;
  const from = ctx.standing?.dir ?? ctx.cwd;
  if (from === UNKNOWN || norm(path.resolve(from, place(words[at], ctx))) !== norm(path.join(ctx.root, '.harness', 'choices.mjs')))
    return deny("another checkout's choices are made in a session of its own: run `node .harness/choices.mjs` from this project's root.");
  if (ctx.role === 'worker' || ctx.agent !== ctx.lead) return deny(`what agents may do here is the lead's to change, on his word: leave it to the lead, or to him (${choiceInWords(choice)}).`);
  const here = { levels: ctx.levels, anchor: ctx.anchor ?? null, given: ctx.given ?? [], own: ctx.own ?? [], lines: ctx.lines };
  const held = ctx.standing?.held ?? here;
  const widens = widensBy(choice, held);
  ctx.chosen?.push({ choice, widens });
  const until = endOf(choice, Date.now());
  if (ctx.standing) ctx.standing.held = after(choice, held, until);
  if (ctx.standing && !widens) {
    const { levels, anchor, given } = after(choice, here, until);
    Object.assign(ctx, { levels, anchor, given });
  }
  return widens ? atLevel(ctx, 'button', `a change of what agents may do here (${choiceInWords(choice)})`, choiceToken(choice), 'Asked once, now: the round then goes on without it.') : ALLOW;
}

/**
 * What a level gives the lead, `what` being the act in words: through, his yes, or refused where neither
 * can be judged. His yes is his button; `judge` turns it into his number on a lead that shows none.
 */
function atLevel(ctx, level, what, act, when = 'It comes last in the round, after the report.') {
  if (UNJUDGED_MODES.has(ctx.mode)) return deny(`${what}: in ${ctx.mode} mode nothing judges whether he said it, so it is refused.`);
  if (level === 'word') return ALLOW;
  if (!BUTTONS.has(ctx.agent) && !HEARS.has(ctx.agent)) return deny(`${what} takes his button here, which this agent cannot show: carry on with the rest of the round, and give him the command to run himself at its end.`);
  return ask(`${what} takes his button in this project. ${when}`, act);
}

/**
 * His number in his button's place (P5), on a lead that shows none: the command he typed the number of
 * in this session passes, once (`heard`, its acts); any other is refused, and `acts` says what the
 * number is to be for (the hook gives it, `askNumber`).
 */
function byNumber(verdict, ctx) {
  if (verdict.verdict !== 'ask' || BUTTONS.has(ctx.agent)) return verdict;
  const acts = [...new Set(verdict.acts)].sort();
  if (acts.length && acts.every((act) => (ctx.heard ?? []).includes(act))) return { verdict: 'allow', acts, heard: true };
  return { verdict: 'deny', acts, what: verdict.reason.split('\n').map((line) => line.replace(/ takes his button in this project\..*$/, '')).join('; and '), reason: `${verdict.reason} This agent shows no button: carry on with the rest of the round, and give him the command to run himself at its end.` };
}

/**
 * One of the project's acts (`act`; `what`, as "pushing dev"), at the project's level for it; `target`
 * the ref it moves (a tag's or a branch's name, a remote; `*` for every one), named in his button's mark.
 * `level`, where more than the act decides it (`hostedChange`).
 */
function outward(ctx, act, what, target, level = null) {
  if (ctx.role === 'worker') return deny(`a worker never takes this act: ${what}.`);
  if (ctx.agent !== ctx.lead) return deny(`${what} is the project's lead's, and this agent is not its lead: leave it to the lead, or to him.`);
  const at = level ?? levelAt(ctx, act, target);
  if (at === 'refused')
    return deny(`${what} is refused to agents in this project (its levels, "${act}"). Carry on with the rest of the round, and give him the command to run himself at its end; his word changes it here (\`node .harness/choices.mjs\`), and nothing else does: never look for another way.`);
  return atLevel(ctx, at, what, target ? `${act}@${target}` : act);
}

/**
 * A change of a hosted service (`what`), at the level of the project it lands on (P10, P11). `project` is
 * what the command says of it: `{ ref }`, named whole; `{ names: false }`, none, so the one this checkout is
 * linked to; `{ names: true }`, named in a way the guard does not read; nothing where it lands on no project
 * there is. `whole`: it resets, restores or deletes one, which never goes further than `hosted` itself.
 */
function hostedChange(ctx, { what, project = null, whole = false }) {
  if (!project) return outward(ctx, 'hosted', what);
  const { ref, names } = project;
  const here = [...[ctx.levels, ctx.anchor].flatMap((l) => Object.values(lists(l)).flat()), ...(ctx.given ?? []).map((g) => g.act)].filter((act) => HOSTED_PROJECT.test(act));
  const acts = ref ? [`hosted:${ref}`, ...(whole ? ['hosted'] : [])] : ['hosted', ...new Set(here)];
  const levels = acts.map((act) => levelAt(ctx, act));
  const level = levels.reduce(narrowest);
  if (!ref && !names && new Set(levels).size > 1 && ctx.role !== 'worker' && ctx.agent === ctx.lead)
    return deny(`${what}, without saying which project: the one this checkout is linked to may be any, and this project gives each its own level (\`node .harness/choices.mjs\` says them). Name it whole, \`--remote=<ref>\`, its 20 letters after the "=" (or \`--local\` for the local stack), and run it again.`);
  const told = ref ? `${what}, on the hosted project ${ref}` : here.length && names ? `${what}, on a project the guard cannot tell from its words (\`--remote=<ref>\` names one)` : what;
  return outward(ctx, acts[levels.indexOf(level)], told, undefined, level);
}

/**
 * What is never done (`kind`, of NEVER): refused, unless he lifted the kind for the lead, here or for a
 * round or a case. `names`: what the act touches, one or several (a case must cover each of them).
 */
function never(ctx, kind, reason, names) {
  if (ctx.role !== 'worker' && ctx.agent === ctx.lead) {
    const level = [names].flat().map((name) => levelAt(ctx, kind, name)).reduce(narrowest);
    if (level !== 'refused') return atLevel(ctx, level, reason.replace(/\.$/, ''), kind);
  }
  return deny(`${reason} Never done here (its kind: "${kind}"): find a way that keeps the work, or leave it to him. Only his word allows it, for this round or this case too: \`node .harness/choices.mjs\`.`);
}

// --- git -----------------------------------------------------------------------

const GIT_READ_ONLY = new Set([
  'status', 'log', 'show', 'diff', 'rev-parse', 'ls-files', 'blame', 'describe', 'shortlog', 'cat-file',
  'grep', 'remote', 'fetch', 'merge-base', 'for-each-ref', 'show-ref', 'name-rev', 'version', 'rev-list', 'ls-remote',
]);

function git(ctx, args) {
  try {
    return execFileSync('git', ['-C', ctx.root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

const refExists = (ctx, ref) => git(ctx, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]) !== null;
const isAncestor = (ctx, a, b) => {
  try {
    execFileSync('git', ['-C', ctx.root, 'merge-base', '--is-ancestor', a, b], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/** The line's tip as this checkout knows it: the remote's copy first, else the local branch. */
function lineRef(ctx, line) {
  if (refExists(ctx, `refs/remotes/origin/${line}`)) return `origin/${line}`;
  if (refExists(ctx, `refs/heads/${line}`)) return line;
  return null;
}

const FORCING = ['--force', '-f', '--force-with-lease', '--force-if-includes'];
/** A push of every branch at once, deletions with it: no one of its refs is named. */
const MASS = ['--mirror', '--all', '--branches', '--prune'];

/**
 * Does git run the project's pre-push hook here, by the kit's file or beside another's (git's own list)? It
 * sees what a push really moves, in whatever words it was asked.
 */
function hooksWired(ctx) {
  if (!existsSync(path.join(ctx.root, '.harness', 'hooks.mjs'))) return false;
  try {
    if (readFileSync(path.resolve(ctx.root, git(ctx, ['rev-parse', '--git-path', 'hooks']), 'pre-push'), 'utf8').includes('agents-harness: runs the kit')) return true;
  } catch {
    // No file of the kit's there: git's list says the rest.
  }
  return (git(ctx, ['hook', 'list', 'pre-push']) ?? '').split(/\r?\n/).includes('agents-harness-pre-push');
}

/** The settings that say which hooks git runs: the hooks' folder, the kit's own hooks, every hook of their events, and a file of settings, which may hold any of them. */
const HOOK_SETTING = /^(core\.hookspath|hook\.(agents-harness-[\w-]+|pre-commit|pre-push)\.\w+|include\.path|includeif\..*)$/;
const hookSetting = (key) => HOOK_SETTING.test(lower(String(key).replace(/^["']|["']$/g, '').split('=')[0]));
const HOOKS_OFF = "changes which hooks git runs, which switches the project's hooks off.";

/** Does this `git config` change what hooks run (reading changes nothing)? Its older form and its newer one (`set`, `unset`). */
function configsHooks(args) {
  const takes = ['-f', '--file', '--blob', '--type', '--default', '--comment', '--value', '--url'];
  const names = args.filter((a, k) => !a.startsWith('-') && !takes.includes(lower(args[k - 1] ?? '')));
  const flags = args.filter((a) => a.startsWith('-')).map(lower);
  const verb = ['get', 'list', 'set', 'unset', 'rename-section', 'remove-section', 'edit'].includes(names[0]) ? names.shift() : null;
  if (verb === 'get' || verb === 'list' || flags.some((f) => /^(--get(-all|-regexp|-urlmatch|-color|-colorbool)?|--list|-l)$/.test(f))) return false;
  if (verb === 'edit' || flags.some((f) => f === '-e' || f === '--edit')) return true;
  // A section whole: one that holds such a setting, or a kit's hook.
  if (/section$/.test(verb ?? '') || flags.some((f) => /^--re(name|move)-section$/.test(f))) return names.some((n) => ['core', 'include', 'hook'].includes(lower(n)) || /^includeif\./.test(lower(n)) || hookSetting(`${n}.command`));
  const writes = verb !== null || names.length > 1 || flags.some((f) => /^--(unset(-all)?|add|replace-all)$/.test(f));
  return writes && hookSetting(names[0] ?? '');
}

/** The commands that set a variable: a shell's and Windows', and PowerShell's where they write on its `Env:` drive. */
const SETS_VARIABLE = new Set(['export', 'declare', 'typeset', 'set', 'setx']);
const WRITES_ITEM = new Set(['set-item', 'si', 'new-item', 'ni', 'set-content', 'sc']);

/** The variables a segment sets, each with its value: before a command (`env` too), by a command that sets one, or as PowerShell does. */
function variablesSet(segment) {
  const pairs = [];
  const given = (word) => {
    const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(word);
    if (m) pairs.push([m[1], m[2]]);
    return Boolean(m);
  };
  const first = segment[0] ?? '';
  for (let k = 0; k < segment.length; k++) {
    if (given(segment[k]) || program(segment[k]) === 'env') continue;
    // `env`'s options, and the value of those that take one.
    if (program(first) === 'env' && (segment[k].startsWith('-') || ['-u', '--unset', '-C', '--chdir'].includes(segment[k - 1]))) continue;
    break;
  }
  const own = /^\$env:(\w+)\s*=\s*(.*)$/is.exec(segment.join(' '));
  if (own) pairs.push([own[1], own[2]]);
  // `[Environment]::SetEnvironmentVariable('X', 'value')`: its arguments stand as a segment of their own.
  const called = /^(GIT_CONFIG_\w+|SUPABASE_YES),([^,]*)/is.exec(first);
  if (called) pairs.push([called[1], called[2] || (segment[1] ?? '')]);
  if (SETS_VARIABLE.has(program(first))) segment.slice(1).forEach(given);
  if (program(first) === 'setx') pairs.push([segment[1] ?? '', segment[2] ?? '']);
  if (WRITES_ITEM.has(program(first))) {
    const drive = segment.map((word) => /^env:\\?(\w+)$/i.exec(word)?.[1]).find(Boolean);
    const named = segment.findIndex((word) => /^-v(a(l(ue?)?)?)?$/i.test(word));
    const value = named > 0 ? segment[named + 1] : segment.slice(1).find((word) => !word.startsWith('-') && !/^env:/i.test(word));
    if (drive) pairs.push([drive, value ?? '']);
  }
  return pairs;
}

/** Does a segment set git's own variables to such a setting (`GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_PARAMETERS`)? A text that names them sets nothing. */
const variablesSwitchHooks = (segment) =>
  variablesSet(segment).some(([name, value]) => /^(GIT_CONFIG_KEY_\d+|GIT_CONFIG_PARAMETERS)$/i.test(name) && String(value).split(/\s+/).some((part) => hookSetting(part.replace(/^["']+/, '').replace(/["'].*$/, ''))));

/** Deleting branches on the remote: never a line; each named plainly. Whether its commits are on the working line is asked by the pre-push hook, of the remote, as it is pushed. */
function deleteRule(names, ctx) {
  const lines = [ctx.lines.working, ...ctx.lines.release].filter(Boolean);
  // A tag named by its full name is a tag's deletion, judged at the tags' level, its name in his button's mark.
  const tags = names.map((n) => /^(refs\/)?tags\/(.+)$/.exec(n)?.[2]).filter(Boolean);
  const branches = names.filter((n) => !/^(refs\/)?tags\//.test(n)).map((n) => n.replace(/^(refs\/)?heads\//, ''));
  // A short name the remote may hold as a tag: one this clone has as a tag, or no branch here or there by it.
  const named = new Set(names.filter((n) => /^(refs\/)?heads\//.test(n)).map((n) => n.replace(/^(refs\/)?heads\//, '')));
  const tagLike = branches.filter((n) => !named.has(n) && !lines.includes(n) && (refExists(ctx, `refs/tags/${n}`) || !(refExists(ctx, `refs/remotes/origin/${n}`) || refExists(ctx, `refs/heads/${n}`))));
  let verdict = ALLOW;
  for (const name of branches.filter((n) => lines.includes(n))) {
    verdict = worst(verdict, never(ctx, 'line-delete', `${name} is a line of this project: it is never deleted.`, name));
    if (verdict.verdict === 'deny') return verdict;
  }
  if (!branches.length && !tags.length) return deny('a deletion names its branches, plainly and one by one.');
  for (const name of [...branches, ...tags]) if (!/^[A-Za-z0-9][\w./-]*$/.test(name) || /^(refs|tags|notes)\//.test(name)) return deny(`a deletion names its branches, plainly and one by one (not ${name || 'nothing'}).`);
  for (const name of tags) verdict = worst(verdict, outward(ctx, 'tags', `deleting the tag ${name} on the remote`, name));
  const others = branches.filter((n) => !lines.includes(n));
  if (!others.length) return verdict;
  for (const name of others) verdict = worst(verdict, outward(ctx, 'delete-merged', `deleting ${name} on the remote`, name));
  for (const name of tagLike) verdict = worst(verdict, outward(ctx, 'tags', `deleting ${name} on the remote, which may be a tag there`, name));
  if (verdict.verdict === 'deny') return verdict;
  if (!ctx.lines.working) return deny('a remote branch is deleted only once its commits are on the working line, and this project names none.');
  if (!hooksWired(ctx)) return deny("a remote branch's deletion is checked by the project's pre-push hook, which is not wired in this clone: run node .harness/hooks.mjs install, then try again.");
  return verdict;
}

function pushRule(args, ctx) {
  const flags = args.filter((a) => a.startsWith('-')).map(lower);
  const cluster = (letter) => flags.some((f) => /^-[a-z]+$/.test(f) && !f.startsWith('-o') && f.includes(letter));
  const bad = flags.find((f) => FORCING.some((x) => f === x || f.startsWith(`${x}=`)) || (/^-[a-z]*f/.test(f) && !f.startsWith('--')));
  const worker = ctx.role === 'worker';
  let verdict = ALLOW;
  const held = (kind, reason, names) => {
    verdict = worst(verdict, never(ctx, kind, reason, names));
    return verdict.verdict === 'deny';
  };
  // An option's value is no remote: `-o ci.skip`.
  const plain = args.filter((a, i) => !a.startsWith('-') && !['-o', '--push-option', '--receive-pack', '--exec', '--recurse-submodules'].includes(args[i - 1]));
  const [remote, ...given] = plain;
  // Every branch at once: by an option, or by a refspec with a wildcard.
  const mass = flags.find((f) => MASS.some((x) => f === x || f.startsWith(`${x}=`))) ?? given.find((r) => r.includes('*'));
  if (mass) {
    if (worker) return deny(`git push ${mass} pushes or deletes every branch at once: refused for every agent.`);
    if (held('mass-push', `git push ${mass} pushes or deletes every branch at once.`)) return verdict;
    if (!hooksWired(ctx)) return deny(`git push ${mass}: only git's pre-push hook sees each branch it moves, and it is not wired in this clone: run node .harness/hooks.mjs install, then try again.`);
    // Lifted: read as moving every line, each at its level; with a mirror or a prune, deleting branches; with a mirror, tags.
    if (ctx.lines.working) verdict = worst(verdict, outward(ctx, 'push', `pushing ${ctx.lines.working}, the working line, among every branch`));
    for (const line of ctx.lines.release) verdict = worst(verdict, outward(ctx, `promote:${line}`, `promoting to ${line}, among every branch`));
    if (flags.some((f) => /^--(mirror|prune)(=|$)/.test(f))) verdict = worst(verdict, outward(ctx, 'delete-merged', 'deleting branches on the remote, among every branch', '*'));
    if (flags.some((f) => /^--mirror(=|$)/.test(f))) verdict = worst(verdict, outward(ctx, 'tags', 'pushing tags, among every ref', '*'));
    if (verdict.verdict === 'deny') return verdict;
  }
  // The branches a forced push moves, for a case of his (`--on`): those its refspecs name, else the one it stands on.
  const current = nameHere(ctx);
  const pushed = (refspecs) => {
    const names = refspecs.map((r) => r.replace(/^\+/, '').split(':').at(-1).replace(/^(refs\/)?heads\//, '')).map((n) => (['HEAD', '@', ''].includes(n) ? current : n));
    return mass ? '*' : names.length ? names : current;
  };
  if (bad && (worker || held('force-push', `git push ${bad} forces.`, pushed(given)))) return worker ? deny(`git push ${bad} forces: refused for every agent.`) : verdict;
  const forced = given.find((r) => r.startsWith('+'));
  if (forced && (worker || held('force-push', `refspec ${forced} forces.`, pushed(given.filter((r) => r.startsWith('+')))))) return worker ? deny(`refspec ${forced} forces: refused for every agent.`) : verdict;
  // Lifted, a forced refspec is still judged as the push it is: a deletion as a deletion, its line, its level, forward only.
  const refspecs = given.map((r) => r.replace(/^\+/, ''));
  const deleting = flags.includes('--delete') || cluster('d');
  if (worker && (deleting || refspecs.some((r) => r.startsWith(':')))) return deny('a worker never deletes a branch on the remote.');
  if (deleting || refspecs.some((r) => r.startsWith(':'))) {
    if (remote !== 'origin') return deny(`a deletion on another remote (${remote ?? 'none named'}) is his own.`);
    verdict = worst(verdict, deleteRule(deleting ? refspecs : refspecs.filter((r) => r.startsWith(':')).map((r) => r.slice(1)), ctx));
    if (deleting || verdict.verdict === 'deny') return verdict;
  }
  // A tag by its full name; or by a short name the remote takes as one: a tag here (one this command made too)
  // that is no branch, its destination unqualified and no branch the remote is known to hold.
  const made = ctx.standing?.tags ?? new Set();
  const isTag = (name) => (made.has(name) || refExists(ctx, `refs/tags/${name}`)) && !refExists(ctx, `refs/heads/${name}`);
  const tagged = (r) => {
    if (r === 'tag') return false;
    const [src, dst = src] = r.split(':');
    if (/^(refs\/)?tags\//.test(dst)) return true;
    if (/^(refs\/)?heads\//.test(dst) || [ctx.lines.working, ...ctx.lines.release].includes(dst) || refExists(ctx, `refs/remotes/${remote}/${dst}`)) return false;
    return isTag(src.replace(/^(refs\/)?tags\//, ''));
  };
  // Tags: each by its name in his button's mark; every one (`*`) where the command names none.
  if (flags.includes('--tags') || flags.includes('--follow-tags') || refspecs.includes('tag')) verdict = worst(verdict, outward(ctx, 'tags', 'pushing tags', '*'));
  for (const r of refspecs.filter((r) => !r.startsWith(':') && tagged(r))) {
    const name = r.split(':').at(-1).replace(/^(refs\/)?tags\//, '');
    verdict = worst(verdict, outward(ctx, 'tags', `pushing the tag ${name}`, name));
  }
  if ((remote && remote !== 'origin') || flags.some((f) => f === '--repo' || f.startsWith('--repo='))) {
    if (worker) return deny(`a worker pushes only to origin (not ${remote}).`);
    verdict = worst(verdict, outward(ctx, 'remotes', `pushing to the remote ${remote}`, remote ?? '*'));
  }
  const targets = refspecs.filter((r) => !r.startsWith(':') && !tagged(r));
  // `--tags` alone pushes tags alone.
  if (!targets.length && !refspecs.length && !flags.includes('--tags')) targets.push('HEAD');
  for (const spec of targets) {
    const [srcPart, dstPart] = spec.includes(':') ? spec.split(':') : [spec, spec];
    let dst = dstPart.replace(/^(refs\/)?heads\//, '');
    if (dst === 'HEAD' || dst === '@' || dst.includes('$')) dst = current;
    const src = ['HEAD', '@', ''].includes(srcPart) ? 'HEAD' : srcPart;
    const lines = ctx.lines;
    if (worker) {
      if (!ctx.branch || dst !== ctx.branch) return deny(`a worker pushes only its own branch${ctx.branch ? ` (${ctx.branch})` : ''}, not ${dst}.`);
      continue;
    }
    if (!lines.working) continue;
    if (dst === lines.working) {
      // Forced, the working line still only moves forward (unforced, git refuses it itself).
      const dstRef = lineRef(ctx, dst);
      if ((bad || forced) && dstRef && refExists(ctx, src) && !isAncestor(ctx, dstRef, src) && held('line-backward', `${dst} only moves forward: this would drop commits ${dstRef} holds.`, dst)) return verdict;
      verdict = worst(verdict, outward(ctx, 'push', `pushing ${dst}, the working line`));
      continue;
    }
    const at = lines.release.indexOf(dst);
    if (at < 0) continue;
    const below = at === 0 ? lines.working : lines.release[at - 1];
    // The line below as origin has it, never the local branch: where this clone has no copy, git's hook asks the remote.
    const belowRef = refExists(ctx, `refs/remotes/origin/${below}`) ? `origin/${below}` : null;
    if (!belowRef) {
      if (!hooksWired(ctx) && held('line-backward', `${dst} only moves forward to a commit already on ${below}, and this clone has no copy of origin's ${below}: run git fetch origin (if origin has none, push ${below} first), then try again.`)) return verdict;
    } else if (
      (!refExists(ctx, src) || !isAncestor(ctx, src, belowRef)) &&
      held('line-backward', `${dst} only moves forward to a commit already on ${below}; what this would push is not on ${belowRef}: push ${below} first, or fetch.`, dst)
    )
      return verdict;
    const dstRef = lineRef(ctx, dst);
    if (dstRef && !isAncestor(ctx, dstRef, src) && held('line-backward', `${src} is not a fast-forward of ${dst}.`, dst)) return verdict;
    verdict = worst(verdict, outward(ctx, `promote:${dst}`, `promoting ${below} to ${dst}`));
  }
  return verdict;
}

/** Commit's short options that take a value: an `n` after one of them is that value, not `-n`. */
const COMMIT_VALUE_FLAGS = new Set(['m', 'F', 'C', 'c', 'S', 't']);

/** Does this git act skip the project's hooks (`--no-verify`, or commit's `-n`)? */
function skipsHooks(sub, args) {
  if (!['commit', 'push', 'merge', 'rebase', 'am', 'cherry-pick', 'revert', 'pull'].includes(sub)) return false;
  for (const arg of args) {
    if (arg === '--') break;
    if (lower(arg) === '--no-verify') return true;
    if (sub === 'commit' && /^-[A-Za-z]+$/.test(arg)) {
      for (const letter of arg.slice(1)) {
        if (letter === 'n') return true;
        if (COMMIT_VALUE_FLAGS.has(letter)) break;
      }
    }
  }
  return false;
}

function gitRule(segment, ctx) {
  const words = withoutRedirections(segment);
  let verdict = ALLOW;
  // A kind the project lifts is kept, and the rest of the command still read.
  const held = (kind, reason, names) => {
    verdict = worst(verdict, never(ctx, kind, reason, names));
    return verdict.verdict === 'deny';
  };
  let i = 1;
  let dir = null;
  while (i < words.length && words[i].startsWith('-')) {
    if (words[i] === '-C') dir = words[i + 1];
    const given = words[i] === '-c' || words[i] === '--config-env' ? words[i + 1] : /^--config-env=/.test(words[i]) ? words[i].slice('--config-env='.length) : null;
    if (given && hookSetting(given) && held('hooks-off', `git ${words[i].split('=')[0]} ${given.split('=')[0]} ${HOOKS_OFF}`)) return verdict;
    i += ['-C', '-c', '--config-env'].includes(words[i]) ? 2 : 1;
  }
  const sub = lower(words[i] ?? '');
  const args = words.slice(i + 1);
  const flags = args.map(lower);
  if (skipsHooks(sub, args) && held('hooks-off', `git ${sub} --no-verify skips the project's hooks: fix what they report instead.`)) return verdict;
  if (sub === 'config' && configsHooks(args) && held('hooks-off', `this git config ${HOOKS_OFF}`)) return verdict;
  if (dir && !inside(path.resolve(ctx.cwd, dir), ctx.root) && !GIT_READ_ONLY.has(sub) && held('other-folder', `git ${sub} pointed at another folder (${dir}).`)) return verdict;
  if (sub === 'push') return worst(verdict, pushRule(args, ctx));
  // git's own commands that write what holds the guard: an older version checked out over it, a removal, a move.
  if (['checkout', 'restore', 'rm', 'mv'].includes(sub)) {
    const dash = args.indexOf('--');
    const sourced =
      sub === 'restore' ? args.some((a) => /^(-s|--source)(=|$)/.test(a) || /^-s\S/.test(a)) : sub === 'checkout' ? dash > 0 && args.slice(0, dash).some((a) => !a.startsWith('-')) : true;
    if (sourced) {
      const paths = dash >= 0 ? args.slice(dash + 1) : args.filter((a, k) => !a.startsWith('-') && !/^(-s|--source)$/.test(args[k - 1] ?? ''));
      for (const p of paths) {
        verdict = worst(verdict, pathProblem(p, `git ${sub}`, ctx, { fence: false, env: !(sub === 'rm' && flags.includes('--cached')) }) ?? ALLOW);
        if (verdict.verdict === 'deny') return verdict;
      }
    }
  }
  // A tag this command makes: its push in the same command is a tag's.
  if (sub === 'tag' && ctx.standing && !flags.some((f) => ['-d', '--delete', '-l', '--list', '-v', '--verify'].includes(f))) {
    const values = new Set(['-m', '--message', '-F', '--file', '-u', '--local-user', '--cleanup']);
    const name = args.find((a, k) => !a.startsWith('-') && !values.has(args[k - 1] ?? ''));
    if (name) (ctx.standing.tags ??= new Set()).add(name);
  }
  if (sub === 'reset' && flags.includes('--hard') && held('reset-hard', 'git reset --hard discards work irreversibly.')) return verdict;
  if (sub === 'clean' && flags.some((f) => /^-[a-z]*f/.test(f) || f === '--force') && held('clean-force', 'git clean -f deletes untracked files irreversibly.')) return verdict;
  const letters = args.filter((a) => /^-[A-Za-z]+$/.test(a)).join('');
  const deleting = letters.includes('d') || flags.includes('--delete');
  if (sub === 'branch' && (letters.includes('D') || (deleting && (flags.includes('--force') || letters.includes('f')))) && held('branch-force-delete', 'git branch -D force-deletes a branch.', args.filter((a) => !a.startsWith('-')).length ? args.filter((a) => !a.startsWith('-')) : undefined))
    return verdict;
  if (sub === 'stash' && ['drop', 'clear'].includes(lower(args[0] ?? '')) && held('stash-drop', 'git stash drop/clear loses work irreversibly.')) return verdict;
  if (sub === 'update-ref' && flags.includes('-d') && (ctx.role === 'worker' || held('ref-delete', 'git update-ref -d deletes a ref.')))
    return ctx.role === 'worker' ? deny('a worker never moves a ref by hand.') : verdict;
  if (['filter-branch', 'filter-repo', 'replace'].includes(sub) && held('history-rewrite', `git ${sub} rewrites history.`)) return verdict;
  if (sub === 'reflog' && lower(args[0] ?? '') === 'expire' && held('reflog-expire', 'git reflog expire removes the way back.')) return verdict;
  if (sub === 'gc' && flags.some((f) => f.startsWith('--prune')) && held('gc-prune', 'git gc --prune removes unreachable work.')) return verdict;
  if (sub === 'config' && flags.some((f) => f === '--global' || f === '--system') && held('global-config', "global git config is the developer's.")) return verdict;
  if (sub === 'checkout' && (flags.includes('-f') || flags.includes('--force')) && held('checkout-force', 'git checkout --force discards work.')) return verdict;
  if (sub === 'worktree') {
    const action = lower(args[0] ?? '');
    if (action === 'remove' && (flags.includes('--force') || flags.includes('-f')) && held('worktree-force', 'git worktree remove --force discards its uncommitted work.')) return verdict;
    if (ctx.role === 'worker' && ['add', 'remove', 'prune', 'move', 'repair'].includes(action)) return deny("a worker never opens or closes worktrees: that is its runner's.");
  }
  if (ctx.role === 'worker' && sub === 'update-ref') return deny('a worker never moves a ref by hand.');
  if (ctx.role === 'worker' && sub === 'branch' && flags.some((f) => ['-f', '--force', '-m', '-M', '--move', '-c', '-C', '--copy'].includes(f))) {
    const lines = [ctx.lines.working, ...ctx.lines.release].filter(Boolean);
    if (args.some((a) => lines.includes(a))) return deny('a worker never moves, renames or overwrites the working or release lines.');
  }
  if (ctx.standing && (sub === 'checkout' || sub === 'switch') && !args.includes('--')) {
    const makes = args.some((a) => /^(-[bBcC]|--create|--force-create|--orphan)(=|$)/.test(a));
    const name = args.find((a) => !a.startsWith('-'));
    if (name && (makes || refExists(ctx, `refs/heads/${name}`) || refExists(ctx, `refs/remotes/origin/${name}`))) ctx.standing.branch = name;
    // `-`, a commit, a name a shell still changes: somewhere the words do not say. A file checked out moves nothing.
    else if (args.includes('-') || (name && (/[$`%]/.test(name) || sub === 'switch' || refExists(ctx, name)))) ctx.standing.branch = UNKNOWN;
  }
  if (ctx.role === 'worker' && (sub === 'checkout' || sub === 'switch')) {
    const target = args.find((a) => !a.startsWith('-')) ?? '';
    const lines = [ctx.lines.working, ...ctx.lines.release].filter(Boolean);
    if (lines.includes(target)) return deny(`a worker never checks out ${target}: it works on its own branch.`);
  }
  return verdict;
}

// --- files, processes and the desktop --------------------------------------------

const DELETE_VERBS = new Set(['rm', 'rmdir', 'rd', 'del', 'erase', 'remove-item', 'ri', 'rimraf', 'unlink']);
const WRITE_VERBS = new Set(['set-content', 'add-content', 'sc', 'ac', 'out-file', 'new-item', 'ni', 'tee', 'tee-object', 'clear-content', 'rename-item', 'ren', 'touch', 'truncate']);
const MOVE_VERBS = new Set(['mv', 'move', 'move-item', 'mi']);
const COPY_VERBS = new Set(['cp', 'copy', 'copy-item', 'xcopy', 'robocopy']);
const NAMED_DEST = new Set(['-destination', '-dest']);

const DESKTOP_APPS = new Set(['code', 'code-insiders', 'cursor', 'explorer', 'notepad', 'devenv', 'invoke-item', 'ii', 'excel', 'winword', 'powerpnt', 'open', 'xdg-open']);
const OFFICE_SUITES = new Set(['soffice', 'scalc', 'swriter', 'simpress', 'libreoffice']);
const headless = (words) => words.some((w) => /--headless/i.test(w));

function opensDesktopApp(verb, rest) {
  if (DESKTOP_APPS.has(verb)) return true;
  if (OFFICE_SUITES.has(verb)) return !headless(rest);
  if (verb === 'start' || verb === 'start-process' || verb === 'saps') {
    const target = rest.find((w) => w && !w.startsWith('-') && !w.startsWith('/'));
    if (!target) return false;
    if (OFFICE_SUITES.has(program(target))) return !headless(rest);
    return DESKTOP_APPS.has(program(target)) || /^https?:|\.(html?|png|jpe?g|pdf|txt|md|csv|xlsx?|docx?)$/i.test(target);
  }
  return false;
}

/** A PowerShell writer's text among its words that are no option: the one after its places, which go on while a word ends with a comma. */
function writtenText(positional) {
  let i = 0;
  while (i < positional.length && /,$/.test(positional[i])) i++;
  return positional[i + 1] ?? null;
}

function fileRule(words, ctx) {
  const verb = program(words[0] ?? '');
  const nothing = /^(nul|\$null|&1|&2|\/dev\/null)$/i;
  // What it is given, past the redirections, what goes nowhere, and an option's text (`-Value "/a"`).
  const given = withoutRedirections(words).slice(1);
  const rest = given.filter((w, i) => !nothing.test(w) && !/^-(value|encoding|filter|include|exclude|itemtype)$/i.test(given[i - 1] ?? ''));
  let verdict = ALLOW;
  // A refusal ends the judgement; his button is kept, and the rest still read.
  const judged = (problem) => {
    if (problem) verdict = worst(verdict, problem);
    return verdict.verdict === 'deny';
  };
  for (let i = 0; i < words.length; i++) {
    if ((words[i] === '>' || words[i] === '>>') && words[i + 1] && !nothing.test(words[i + 1])) {
      if (judged(pathProblem(words[i + 1], 'writing to', ctx, { fence: ctx.role === 'worker' }))) return verdict;
    }
  }
  if (DELETE_VERBS.has(verb) || MOVE_VERBS.has(verb) || WRITE_VERBS.has(verb)) {
    // A PowerShell writer's second word that is no option is the text it writes, not a place (`Add-Content .gitignore '.env'`).
    const text = ['set-content', 'add-content', 'sc', 'ac'].includes(verb) && !given.some((w) => /^-value([=:]|$)/i.test(w)) ? writtenText(rest.filter((w) => !w.startsWith('-'))) : null;
    const targets = rest.filter((w) => w !== text && looksLikePath(w));
    if (targets.length === 0) targets.push(...rest.filter((w) => w !== text && !w.startsWith('-') && !/^\/[a-z?]{1,2}$/i.test(w)));
    for (const t of targets) if (judged(pathProblem(t, verb, ctx))) return verdict;
  }
  if (COPY_VERBS.has(verb)) {
    const named = rest.findIndex((w) => NAMED_DEST.has(lower(w)));
    // Named, it is every word up to the next option: an expression's too (`-Destination (Join-Path .. x)`).
    const after = named >= 0 ? rest.slice(named + 1) : [];
    const until = after.findIndex((w) => w.startsWith('-'));
    const into = named >= 0 ? after.slice(0, until < 0 ? after.length : until) : rest.filter((w) => !w.startsWith('-')).slice(-1);
    for (const dest of into.filter((w, i) => i === 0 || looksLikePath(w))) if (judged(pathProblem(dest, 'copying into', ctx))) return verdict;
  }
  if (ctx.role === 'worker' && opensDesktopApp(verb, rest))
    return deny("a worker never opens a window on the developer's desktop: verify by code, headless, or by reading a rendered image.");
  if (verb === 'taskkill' && rest.map(lower).some((w) => /^\/{1,2}im$/.test(w)) && judged(never(ctx, 'kill-by-name', 'taskkill /IM kills by name; stop your own process by its PID.'))) return verdict;
  if (
    verb === 'stop-process' &&
    !rest.map(lower).some((w) => w === '-id' || w === '-inputobject') &&
    !/^\d+$/.test(rest[0] ?? '') &&
    judged(never(ctx, 'kill-by-name', 'Stop-Process by name is refused; stop your own process by its -Id.'))
  )
    return verdict;
  if (
    (['pkill', 'killall', 'kill-port'].includes(verb) || (verb === 'npx' && /kill-port/i.test(rest.join(' ')))) &&
    judged(never(ctx, 'kill-by-name', `${verb} kills by name or port; stop your own process by its PID.`))
  )
    return verdict;
  return verdict;
}

/** Programs that run code handed to them: what they are given could rewrite any file. */
const SCRIPT_RUNNERS = new Set(['node', 'python', 'python3', 'py', 'perl', 'ruby', 'deno', 'bun', 'bunx', 'tsx', 'ts-node', 'npx', 'pwsh', 'powershell', 'cmd', 'bash', 'sh', 'zsh']);

function scriptRule(command, segs) {
  const text = lower(String(command).replaceAll('\\', '/')).replace(/\/{2,}/g, '/');
  const named = PROTECTED_NAMES.find((p) => text.includes(p));
  if (!named) return ALLOW;
  const runs = segs.some((words) => SCRIPT_RUNNERS.has(program(bare(words)[0] ?? '')));
  return runs ? deny(`a script run here names ${named}, which holds the project guard in place.`) : ALLOW;
}

// --- the packs' writers -------------------------------------------------------------

/** The program a segment runs, past the launchers that only fetch it (`npx supabase …`). */
function launched(words) {
  let w = words;
  const head = program(w[0] ?? '');
  if (['npx', 'bunx', 'pnpx'].includes(head)) {
    w = w.slice(1);
    while (w.length && w[0].startsWith('-')) w = w.slice(1);
  } else if (['pnpm', 'yarn', 'bun'].includes(head) && ['dlx', 'exec', 'x'].includes(lower(w[1] ?? ''))) w = w.slice(2);
  else if (head === 'npm' && lower(w[1] ?? '') === 'exec') w = w.slice(2).filter((x) => x !== '--');
  return w.map((x, i) => (i === 0 ? program(x) : x));
}

/** What a pack knows to change a hosted service, in words, for `hostedChange`. */
const hosted = (what, more = {}) => ({ verdict: 'hosted', what, ...more });

/**
 * What Supabase's CLI does to a hosted project, by its own commands (read in its source, v3.6.0: those it
 * asks consent for, those it does not, and where each lands when its words say nothing).
 */
const SUPABASE = {
  /** A hosted project, always. */
  hosted:
    /^(backups restore|branches (create|delete|disable|pause|unpause|update)|config push|domains (activate|create|delete)|encryption update-root-key|(experimental )?compute (delete|push)|functions (delete|deploy)|network-bans remove|network-restrictions update|notebooks push|postgres-config (delete|update)|secrets (set|unset)|ssl-enforcement update|sso (add|remove|update)|vanity-subdomains (activate|delete)|orgs create|projects (create|delete)|bootstrap)\b/,
  /** The linked project in v2, the local stack since v3: read as the former, for its version is not known here. */
  linkedOnce: /^(db push|migration repair|storage (rm|mv|cp))\b/,
  /** The local stack, unless its words pick a hosted one. */
  local: /^(db (query|reset)|migration (up|down|squash)|seed buckets)\b/,
  /** What resets or restores a project's data, or makes or deletes a branch or a whole project: never at a level of one project's own. */
  whole: /^(db reset|migration down|backups restore|branches|encryption|projects|orgs|bootstrap)\b/,
  /** Of those, what lands on the account, on no project there is. */
  account: /^(projects|orgs|bootstrap)\b/,
  /** What changes nothing hosted, whatever its consent is for: a read, the local stack, this checkout's files. */
  free: /^(init|start|stop|status|services|issues?|link|unlink|login|logout|whoami|logs|telemetry|completion|skill|gen|inspect|snippets|(experimental )?stack|(experimental )?compute (list|logs|new|status)|db (advisors|diff|dump|lint|schema|start)|migration (fetch|list|new)|functions (download|list|new|serve)|config (convert|diff|pull|validate)|test new|storage ls|[a-z-]+ (get|info|list|show))\b/,
};
/** Its options that take the next word as their value, wherever they stand among the command's own words. */
const SUPABASE_VALUES = new Set(['--workdir', '--profile', '--network-id', '--dns-resolver', '--output', '-o', '--output-format', '--agent', '--project-ref', '--project-id', '--db-url', '--password', '-p']);
/** Its options that pick a target. */
const SUPABASE_PICKS = /^--(remote|linked|project-ref|project-id|db-url)(=|$)/;
const SUPABASE_REF = /^[a-z]{20}$/;
/** The local stack's own database, by its address. */
const LOCAL_DATABASE = /^postgres(ql)?:\/\/([^@/]*@)?(localhost|127\.0\.0\.1|\[::1\]):5432\d(\/|\?|$)/i;
const SAYS_NO = /^(false|no|off|0|n)$/i;

/** Does this SQL only read, by its words? */
const onlyReads = (sql) => /^\s*(select|with|explain|show)\b/i.test(sql) && !/\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|merge|call|do|into|vacuum)\b/i.test(sql);

/** The words of Supabase's CLI in a command, on whatever road runs it: a package manager, a script of its name, a program that runs what follows its `--`. */
function supabaseOf(words) {
  const at = words.indexOf('--');
  for (const road of [...roads(words), ...(at > 0 ? roads(bare(words.slice(at + 1))) : [])]) {
    if (program(road[0]) === 'supabase') return road;
    if (road[0] === 'run' && road[1] === 'supabase') return road.slice(1).filter((w, i) => i !== 1 || w !== '--');
    // A wrapper the runner starts (`npx cross-env A=1 supabase …`).
    const inner = bare(road);
    const found = inner.length && inner.length < road.length ? supabaseOf(inner) : null;
    if (found) return found;
  }
  return null;
}
/** Does this segment give the CLI its consent by the environment? */
const consentSet = (segment) =>
  [...variablesSet(segment), ...segment.map((w) => /^(SUPABASE_YES)=(.*)$/is.exec(w)?.slice(1) ?? [])].some(([key, value]) => key?.toUpperCase() === 'SUPABASE_YES' && !SAYS_NO.test(value));

/** The project a command of Supabase's CLI says it lands on, as `hostedChange` takes it: named only where one target is picked, by `--remote=<ref>`. */
function supabaseProject(args) {
  const picks = [...new Set(args.filter((a) => SUPABASE_PICKS.test(a)))];
  if (picks.every((a) => /^--(remote|linked)(=(true|yes|on|1|y))?$/i.test(a))) return { names: false };
  const ref = picks.length === 1 && picks[0].startsWith('--remote=') ? picks[0].slice('--remote='.length) : '';
  return SUPABASE_REF.test(ref) ? { ref, names: true } : { names: true };
}

const WRITERS = {
  /** `consented`: the environment gives its consent, as `--yes` does. */
  supabase(words, consented) {
    const w = supabaseOf(words);
    if (!w) return ALLOW;
    // What follows `--` is no option: a target written there picks none.
    const args = w.slice(1, w.includes('--') ? w.indexOf('--') : undefined);
    if (args.some((a) => a === '--help' || a === '-h' || /^--dry-run(=true)?$/.test(a))) return ALLOW;
    const said = [];
    for (let i = 0; i < args.length; i++) {
      if (SUPABASE_VALUES.has(args[i]) || (args[i] === '--yes' && SAYS_NO.test(args[i + 1] ?? ''))) i++;
      else if (!args[i].startsWith('-')) said.push(args[i]);
    }
    const command = lower(said.slice(0, 3).join(' '));
    const picks = args.flatMap((a, i) => (SUPABASE_PICKS.test(a) ? [a.includes('=') ? a.slice(a.indexOf('=') + 1) : SUPABASE_VALUES.has(a) ? (args[i + 1] ?? '') : ''] : []));
    if (SUPABASE.free.test(command) || (args.includes('--local') && !picks.length) || (picks.length && picks.every((to) => LOCAL_DATABASE.test(to)))) return ALLOW;
    // Its consent, which an agent's hosted change needs since v3: `--yes`, or `SUPABASE_YES` set before it.
    const consents = consented || args.some((a, i) => (a === '--yes' ? !SAYS_NO.test(args[i + 1] ?? '') : a.startsWith('--yes=') && !SAYS_NO.test(a.slice(6))));
    const name = `supabase ${(/^(experimental )?\S+( [a-z-]+)?/.exec(command) ?? [''])[0]}`;
    if (SUPABASE.local.test(command)) {
      if (!picks.length) return ALLOW;
      const reads = args.includes('--read-only') || (!consents && !args.some((a) => /^(-f|--file)(=|$)/.test(a)) && said.slice(2).some(onlyReads));
      if (/^db query\b/.test(command) && reads) return ALLOW;
    } else if (!SUPABASE.hosted.test(command) && !SUPABASE.linkedOnce.test(command)) {
      return consents ? hosted(`${name} with its consent given (--yes)`, { project: supabaseProject(args) }) : ALLOW;
    }
    const whole = SUPABASE.whole.test(command);
    // `projects delete <ref>` names the one it deletes, read or not; what else lands on the account names none there is.
    const deleted = command.startsWith('projects delete') ? { ref: SUPABASE_REF.test(said[2] ?? '') ? said[2] : undefined, names: true } : null;
    const project = SUPABASE.account.test(command) ? deleted : supabaseProject(args);
    return hosted(`${name}, ${whole ? 'which resets, restores, makes or deletes a hosted project or its data' : 'which changes a hosted project'}`, { project, whole });
  },
  'storage-media'(words) {
    const w = launched(words);
    const joined = lower(w.join(' '));
    if (/^aws s3 (rm|rb)\b|^aws s3api delete-(object|objects|bucket)\b/.test(joined)) return hosted('deleting from a bucket');
    if (/^wrangler r2 (object|bucket) delete\b/.test(joined)) return hosted('deleting from a bucket');
    if (/^rclone (delete|deletefile|purge|rmdir|rmdirs|sync)\b/.test(joined)) return hosted('rclone deleting on the remote');
    if (/^(gsutil rm|gcloud storage rm)\b/.test(joined)) return hosted('deleting from a bucket');
    return ALLOW;
  },
};

// --- the agents' tools --------------------------------------------------------------

/** The scope a `claude plugin` or `claude mcp` command names (`--scope x`, `--scope=x`, `-s x`). */
function scopeOf(args) {
  for (let i = 0; i < args.length; i++) {
    const a = lower(args[i]);
    if (a === '--') break; // what follows is the server's own command line
    if (a.startsWith('--scope=')) return a.slice(8);
    if (a === '--scope' || a === '-s') return lower(args[i + 1] ?? '');
  }
  return null;
}

const PLUGIN_READS = new Set(['list', 'details', 'validate', 'help', 'marketplace list', 'marketplace help']);
const MCP_READS = new Set(['list', 'get', 'serve', 'help']);

/**
 * The agents' tools live in the repository, never on his machine: the official commands that
 * install or change them run at the project's scope only. A plugin runs code on his machine, so
 * installing or changing one is what a project may grant; its MCP servers are its `.mcp.json`, which
 * the project's check holds. `codex mcp` writes his own Codex config, so it is never.
 */
function agentToolRule(words, ctx) {
  const w = launched(words);
  const args = w.slice(1);
  const sub = lower(args[0] ?? '');
  if (['claude', 'claude-code'].includes(w[0]) && ['plugin', 'plugins', 'mcp'].includes(sub)) {
    let rest = args.slice(1);
    let action = lower(rest[0] ?? '');
    if (sub !== 'mcp' && action === 'marketplace') {
      action = `marketplace ${lower(rest[1] ?? '')}`.trim();
      rest = rest.slice(1);
    }
    if (!action || action.startsWith('-') || (sub === 'mcp' ? MCP_READS : PLUGIN_READS).has(action)) return ALLOW;
    if (sub === 'mcp' && action === 'reset-project-choices') return never(ctx, 'machine-tools', 'resetting which project MCP servers he approved is his own choice, in his own terminal.');
    const scope = scopeOf(rest);
    if (scope !== 'project') {
      const verdict = never(ctx, 'machine-tools', `the agents' tools live in the repository, never on his machine: run it with --scope project${scope ? ` (not ${scope})` : ''}, and record the tool in docs/agents/tools.md.`);
      if (verdict.verdict === 'deny' || sub === 'mcp') return verdict;
      return worst(verdict, outward(ctx, 'plugins', `claude plugin ${action} (a plugin runs code on his machine)`));
    }
    return sub === 'mcp' ? ALLOW : outward(ctx, 'plugins', `claude plugin ${action} for this project (a plugin runs code on his machine)`);
  }
  if (w[0] === 'codex' && sub === 'mcp') {
    const action = lower(args[1] ?? '');
    if (!action || action.startsWith('-') || MCP_READS.has(action)) return ALLOW;
    return never(ctx, 'machine-tools', "codex mcp writes his own Codex config, on his machine: a project's MCP servers live in its .mcp.json.");
  }
  if (w[0] === 'codex' && sub === 'plugin') {
    const action = lower(args[1] ?? '');
    const marketplace = action === 'marketplace' ? lower(args[2] ?? '') : null;
    if (!action || action.startsWith('-') || ['list', 'help'].includes(action) || (marketplace !== null && ['', 'list', 'help'].includes(marketplace))) return ALLOW;
    return never(ctx, 'machine-tools', "Codex installs plugins on his machine only, never in a project: take what the plugin brings (its skills, its MCP servers) into the repository for every agent, or, if only the plugin will do, he installs it himself and its row names Codex.");
  }
  return ALLOW;
}

// --- one shell command --------------------------------------------------------------

/** A shell's own options that take a value: `-ExecutionPolicy Bypass`, `-o pipefail`. */
const SHELL_VALUES = /^-(executionpolicy|ep|ex|windowstyle|w|inputformat|outputformat|workingdirectory|wd|version|configurationname|o|-rcfile|-init-file)$/i;

/** What a shell started by a command runs: its words past its own options. */
function shellRuns(words) {
  let i = 1;
  while (i < words.length && /^-|^\/{1,2}[a-z]{1,2}$|^<<<$/i.test(words[i])) i += SHELL_VALUES.test(words[i]) ? 2 : 1;
  return words.slice(i).join(' ');
}

/** The levels `answer <project> settings.<key> <value>` would leave, or null where it cannot be read (another project, a value a shell may still change). */
function nextLevels(ctx, project, key, value) {
  if (norm(path.resolve(ctx.cwd, place(project, ctx) || project)) !== norm(ctx.root)) return null;
  if (/[$`]/.test(value)) return null;
  let list = null;
  try {
    list = asList(JSON.parse(value));
  } catch {
    list = /\(/.test(value) ? null : asList(value);
  }
  return list ? { ...ctx.levels, [key]: list } : null;
}

/** Would these levels let any act go further than the project's do now (the narrower of the checkout's and the record; what was given for a round is the round's)? */
function wider(ctx, next) {
  return everyAct(ctx.lines, ctx.levels, next, ctx.anchor ?? {}).some((act) => RANK[levelOf(next, act, ctx.lines)] > RANK[levelIn(ctx.levels, ctx.anchor ?? null, act, ctx.lines)]);
}

/**
 * The levels are the project's, set on his word (G10): the lead narrows them through the kit's
 * command line on his word alone, and widens them (an act moved up, a kind of NEVER lifted, the lines
 * or the agents changed, the settings or every answer replaced at once) with his button; the kit's
 * command sets the record as it runs (G14). An apply is judged by what it composes against what holds.
 */
function levelsRule(words, ctx) {
  // The kit's command line: by its file's name, or by a path a shell holds (a variable, a substitution), known then by its command.
  const by = (w) => /(^|[\\/])harness\.mjs$/.test(w) || /[$%`]/.test(w);
  const at = words.findIndex((w, i) => ['answer', 'apply'].includes(w) && words.slice(1, i).some(by));
  if (at < 0) return ALLOW;
  const [command, ...args] = words.slice(at);
  const plain = args.filter((a) => !a.startsWith('-'));
  let widens = false;
  if (command === 'apply') {
    // Every answer replaced at once, in a project that has its own (here, or committed); else what the checkout's answers compose.
    const own = existsSync(path.join(ctx.root, '.harness', 'answers.json')) || git(ctx, ['cat-file', '-e', 'HEAD:.harness/answers.json']) !== null;
    const elsewhere = norm(path.resolve(ctx.cwd, place(plain[0] ?? '.', ctx) || plain[0])) !== norm(ctx.root);
    // Another checkout's apply composes another checkout's answers: read as a widening.
    widens = elsewhere || (args.some((a) => /^--answers(=|$)/.test(a)) ? own : wider(ctx, ctx.levels));
  }
  if (command === 'answer' && plain.length > 2) {
    const [project, key, value] = plain;
    const level = /^settings\.(grants|buttons|refused)$/.exec(key)?.[1];
    if (level) {
      const next = nextLevels(ctx, project, level, value);
      widens = !next || wider(ctx, next);
    } else if (key === 'settings') {
      // The whole of the settings, whose missing keys go back to the kit's defaults: a widening.
      widens = true;
    }
    // Who leads, the lines, the packs, or the levels by another key: read as a widening.
    else if (/^settings\.(grants|buttons|refused|agents|branches)\b/.test(key) || /^packs\b/.test(key) || /grants|buttons|refused/i.test(plain.slice(1).join(' '))) widens = true;
  }
  // The command moved to another folder first (`cd`): what it answers or applies is another checkout's, read as a widening.
  if (ctx.standing?.moved && ['answer', 'apply'].includes(command) && (command === 'apply' || plain.length > 2)) widens = true;
  if (!widens) return ALLOW;
  // His button's mark names the change it is shown for: the kit's command records a widening only where it finds it (`recordLevels`).
  const [, key, value] = plain;
  const level = /^settings\.(grants|buttons|refused)$/.exec(key ?? '')?.[1];
  const next = command === 'answer' && level ? nextLevels(ctx, plain[0], level, value) : null;
  const token =
    command === 'apply' ? 'levels@apply' : key === 'settings' ? 'levels@settings' : level ? `levels@${level}=${next ? JSON.stringify([...next[level]].sort()) : '*'}` : 'levels@other';
  const what = `widening what this project lets its agents do${next ? ` (${level}: ${listed(next[level]) || 'none'})` : ''}`;
  if (ctx.role === 'worker') return deny(`a worker never takes this act: ${what}.`);
  if (ctx.agent !== ctx.lead) return deny(`${what} is the project's lead's, on his word: leave it to the lead, or to him.`);
  // A lead that shows no button makes the choice by the project's own command, where his number is heard.
  if (!BUTTONS.has(ctx.agent) && command === 'answer') return deny(`${what}: choose it by the project's own command, where he can say yes here: \`node .harness/choices.mjs\`.`);
  return atLevel(ctx, 'button', what, token);
}

/** Acts on the host: a repository deleted there, a line moved or deleted, a tag or a release made or deleted. */
function hostRule(words, ctx) {
  if (program(words[0] ?? '') !== 'gh') return ALLOW;
  const w = words.map(lower);
  if (w.includes('repo') && w[w.indexOf('repo') + 1] === 'delete') return never(ctx, 'repo-delete', 'gh repo delete removes a repository for good: his own, on its host.');
  if (w[1] === 'release' && ['create', 'delete', 'edit', 'upload', 'delete-asset'].includes(w[2])) return outward(ctx, 'tags', `gh release ${w[2]}, a release on the host`);
  const named = w.findIndex((x) => x === '-x' || x === '--method');
  const method = w.find((x) => /^-x[a-z]+$/.test(x))?.slice(2) ?? w.find((x) => x.startsWith('--method='))?.slice(9) ?? (named >= 0 ? (w[named + 1] ?? '') : '');
  // Fields with no method named make gh send a POST.
  const writes = (method && method !== 'get') || (!method && w.some((x) => ['-f', '--field', '--raw-field', '--input'].includes(x) || /^--(raw-)?field=/.test(x)));
  const deletes = method === 'delete';
  if (w[1] === 'api' && writes && !deletes) {
    const at = words.map((x) => x.replace(/^\//, '')).find((x) => /^repos\//.test(x)) ?? '';
    const made = words.map((x) => /^ref=refs\/(.+)$/.exec(x)?.[1]).find(Boolean) ?? '';
    // A merge made on the host: into a release line, no fast-forward of the line below it; into the working line, its push.
    if (/\/merges$/.test(at)) {
      const base = words.map((x) => /^base=(.+)$/.exec(x)?.[1]).find(Boolean) ?? '';
      if (ctx.lines.release.includes(base)) return never(ctx, 'line-backward', `merging into ${base} on the host makes a commit that is not on the line below it.`, base);
      if (base && base === ctx.lines.working) return outward(ctx, 'push', `merging into ${base}, the working line, on the host`);
    }
    if (/\/git\/refs\/tags\b|\/git\/tags\b|\/releases\b/.test(at) || made.startsWith('tags/')) return outward(ctx, 'tags', 'a tag or a release made on the host');
    const ref = /\/git\/refs\/heads\/(.+)$/.exec(at)?.[1] ?? /^heads\/(.+)$/.exec(made)?.[1];
    if (ref && [ctx.lines.working, ...ctx.lines.release].includes(ref)) return never(ctx, 'line-backward', `${ref} is a line of this project, moved on the host where no fast-forward is checked.`, ref);
  }
  if (w[1] === 'api' && deletes) {
    const at = words.map((x) => x.replace(/^\//, '')).find((x) => /^repos\//.test(x)) ?? '';
    if (/^repos\/[^/]+\/[^/]+\/?$/.test(at)) return never(ctx, 'repo-delete', 'this removes a repository for good: his own, on its host.');
    const ref = /\/git\/refs\/heads\/(.+)$/.exec(at)?.[1];
    if (ref && [ctx.lines.working, ...ctx.lines.release].includes(ref)) return never(ctx, 'line-delete', `${ref} is a line of this project: it is never deleted.`, ref);
    if (/\/git\/refs\/tags\/|\/releases\//.test(at)) return outward(ctx, 'tags', 'a tag or a release deleted on the host');
    if (ref) return never(ctx, 'host-branch-delete', `deleting ${ref} through the host's API checks nothing of its commits: delete it with git push origin --delete ${ref}, which git's hook checks.`, ref);
  }
  return ALLOW;
}

/** Options that take the next word as their value, before a package manager's or a runner's command. */
const ROAD_VALUES = new Set(['-p', '--package', '--filter', '-F', '-w', '--workspace', '-C', '--dir', '--prefix', '--cwd', '--call', '-c']);

/** The words past the leading options (a value with its option, `--` with them). */
function pastOptions(w) {
  let i = 0;
  while (i < w.length && w[i].startsWith('-')) i += ROAD_VALUES.has(w[i]) ? 2 : 1;
  return w.slice(i);
}

/**
 * The roads a command may take: its program by its name (a path and a version taken off: `vercel@latest`,
 * `node_modules/.bin/vercel`); behind a runner (`npx`, `bunx`, `pnpm exec|dlx`, `npm exec|x`, …), the
 * package's own command; a package manager's own options and workspace taken off (`pnpm --filter web`,
 * `npm -w web`, `yarn workspace web`); a package's script the same whichever manager runs it, and
 * `pnpm`, `yarn` or `bun` with a name alone, which runs that script or program.
 */
function roads(words) {
  let w = [program(words[0] ?? ''), ...words.slice(1)];
  const managers = ['npm', 'pnpm', 'yarn', 'bun'];
  if (managers.includes(w[0])) w = [w[0], ...pastOptions(w.slice(1))];
  if (w[0] === 'yarn' && lower(w[1] ?? '') === 'workspace') w = ['yarn', ...pastOptions(w.slice(3))];
  if (['npx', 'bunx', 'pnpx'].includes(w[0])) w = pastOptions(w.slice(1));
  else if (['pnpm', 'yarn', 'bun'].includes(w[0]) && ['dlx', 'exec', 'x'].includes(lower(w[1] ?? ''))) w = pastOptions(w.slice(2));
  else if (w[0] === 'npm' && ['exec', 'x'].includes(lower(w[1] ?? ''))) {
    // npm's own `--` parts its options from the program's words, the program before it or after.
    const at = w.indexOf('--');
    w = pastOptions([...w.slice(2, at < 0 ? undefined : at), ...(at < 0 ? [] : w.slice(at + 1))]);
  }
  if (!w.length) return [];
  w = [program(w[0]).replace(/(.)@[^/@]*$/, '$1'), ...w.slice(1)];
  if (managers.includes(w[0]) && ['run', 'run-script'].includes(lower(w[1] ?? ''))) return [['run', ...pastOptions(w.slice(2))]];
  if (['pnpm', 'yarn', 'bun'].includes(w[0]) && w[1] && !w[1].startsWith('-')) return [w, w.slice(1), ['run', ...w.slice(1)]];
  return [w];
}

/** A word as a road compares it: a path's separators and its leading `./` taken off. */
const roadWord = (w) => String(w).replaceAll('\\', '/').replace(/^\.\//, '');

/** Does a command (its words, the wrappers taken off) start with the words a project names (`cmd:<words>`), on any road either takes? */
function startsWith(words, act) {
  const named = act.slice('cmd:'.length).trim().split(/\s+/).filter(Boolean);
  if (!named.length) return false;
  return roads(named).some((want) =>
    roads(words).some((have) => want.length && have.length >= want.length && want.every((w, i) => (i === 0 ? program(have[0]) === program(w) : roadWord(have[i]) === roadWord(w)))),
  );
}

/** What one segment of a command changes by Supabase's CLI, and how that is judged. */
const supabaseTold = (segment, ctx) => WRITERS.supabase(bare(segment), consentSet(segment) || ctx.standing.consented === true);
function supabaseRule(segment, ctx) {
  const told = supabaseTold(segment, ctx);
  return told.verdict === 'hosted' ? hostedChange(ctx, told) : ALLOW;
}

function shellRule(command, given, depth = 0) {
  const ctx = given.standing ? given : { ...given, standing: { branch: null } };
  const segs = segments(command);
  // A worker's script is read for what it names; the lead's is not (see the top of this file).
  let verdict = ctx.role === 'worker' ? scriptRule(command, segs) : ALLOW;
  if (verdict.verdict === 'deny') return verdict;
  const judged = (next) => {
    verdict = worst(verdict, next);
    return verdict.verdict === 'deny';
  };
  // Read both ways, each command once: an expression as its own command, and as words of the one it stands in.
  const seen = new Set();
  const closed = new Map(closedSegments(command).map((segment) => [JSON.stringify(segment), segment]));
  for (const segment of [...segs, ...segments(command, { joined: true })]) {
    const key = JSON.stringify(segment);
    if (seen.has(key)) continue;
    seen.add(key);
    const words = bare(segment);
    const verb = program(words[0] ?? '');
    if (judged(envRule(words, ctx))) return verdict;
    // Before a shell too, which hands them on to what it runs.
    if (variablesSwitchHooks(segment) && judged(never(ctx, 'hooks-off', `GIT_CONFIG_KEY or GIT_CONFIG_PARAMETERS ${HOOKS_OFF}`))) return verdict;
    // Supabase's consent, set for what follows (`export SUPABASE_YES=1`, `$env:SUPABASE_YES = 1`, before a shell).
    if (consentSet(segment) && !supabaseOf(words)) ctx.standing.consented = true;
    // `env -C <dir>` and `--chdir` move it as `cd` does.
    if (program(segment[0] ?? '') === 'env' && segment.some((w) => /^(-C|--chdir)(=|$)/.test(w) || /^-[a-zA-Z]*C$/.test(w))) Object.assign(ctx.standing, { moved: true, dir: UNKNOWN });
    // A command that moves to another folder first: what the kit's command line does after it is another checkout's.
    // (To this project's root, as agents often write it first, it has moved nowhere.)
    if (['cd', 'pushd', 'set-location', 'sl', 'chdir', 'push-location'].includes(verb) && words.length > 1) {
      const to = place(words.slice(1).find((w) => !w.startsWith('-')) ?? '', ctx);
      const from = ctx.standing.dir ?? ctx.cwd;
      ctx.standing.dir = !to || unresolvable(to) || /[$`]/.test(to) || (from === UNKNOWN && !path.isAbsolute(to)) ? UNKNOWN : path.resolve(from === UNKNOWN ? ctx.cwd : from, to);
      ctx.standing.moved = ctx.standing.dir === UNKNOWN || norm(ctx.standing.dir) !== norm(ctx.root);
      ctx.standing.branch = null;
    }
    if (SHELLS.has(verb) && words.length > 1 && depth < 4) {
      if (judged(fileRule(words, ctx))) return verdict;
      if (judged(shellRule(shellRuns(words), ctx, depth + 1))) return verdict;
      continue;
    }
    if (verb === 'git' && judged(gitRule(words, ctx))) return verdict;
    if (segment.some((w) => RUNS_TEXT.has(program(w))) && depth < 4 && judged(shellRule(words.join(' '), ctx, depth + 1))) return verdict;
    if (judged(fileRule(words, ctx)) || judged(choiceRule(words, ctx)) || judged(levelsRule(words, ctx)) || judged(hostRule(words, ctx)) || judged(agentToolRule(words, ctx))) return verdict;
    for (const act of ctx.commands) if (startsWith(words, act) && judged(outward(ctx, act, `\`${act.slice(4).trim()}\` (a road to production this project names)`))) return verdict;
    for (const pack of ctx.packs.filter((p) => p !== 'supabase')) {
      const told = WRITERS[pack]?.(words) ?? ALLOW;
      if (told.verdict === 'hosted' && judged(hostedChange(ctx, told))) return verdict;
    }
    if (ctx.packs.includes('supabase') && closed.has(key) && judged(supabaseRule(segment, ctx))) return verdict;
  }
  // A command of Supabase's CLI is judged whole, where its target stands: one cut by an expression is none of the segments above.
  for (const [key, segment] of closed) if (ctx.packs.includes('supabase') && !seen.has(key) && judged(supabaseRule(segment, ctx))) return verdict;
  // Where that reading sees no change of a hosted project at all, the other one is asked: what it closed may be no expression.
  if (ctx.packs.includes('supabase') && ![...closed.values()].some((segment) => supabaseTold(segment, ctx).verdict === 'hosted'))
    for (const segment of segments(command, { joined: true })) if (judged(supabaseRule(segment, ctx))) return verdict;
  return verdict;
}

// --- env files ------------------------------------------------------------------------

/** A path's last part, a file's name. */
const lastPart = (word) => String(word).replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
/** The names glued in a word (`HEAD:.env`, `f=@.env`, `if=.env`, `<.env`, `./.env:/app/.env:ro`), each its last part. */
const namesIn = (word) => String(word).split(/[:=<>@]/).map(lastPart).filter(Boolean);

/**
 * The form of a secret env file's name (A3): `dot` for `.env` and `.env.<name>`, `suffix` for `<name>.env`, null for
 * any other, a template (`.env.example`, `.env.sample`, `.env.template`: a project's own is one of these,
 * `lib/answers.mjs`) and code named after one (`.env.d.ts`) among them. An editor's backup (`.env~`) is the file.
 */
function envForm(name) {
  const base = String(name).replace(/~$/, '');
  if (/\.(example|sample|template)$/i.test(base) || /\.(?:[cm]?[jt]sx?|d\.ts)$/i.test(base)) return null;
  if (/^\.env(\..+)?$/i.test(base)) return 'dot';
  if (/^.+\.env$/i.test(base)) return 'suffix';
  return null;
}

/** Is this a secret env file's name, wherever it is? */
export const isSecretEnv = (name) => namesIn(name).some((part) => envForm(part) !== null);

/** The names a pattern is tried on: one with `env` in it that matches any of them names a secret env file. */
const ENV_SAMPLES = ['.env', '.env.local', '.env.production', 'prod.env'];
const escaped = (text) => text.replace(/[.+^$()|\\]/g, (c) => `\\${c}`);

/** A glob's last part as a pattern: `*`, `?`, `[...]` and `{a,b}` as a shell reads them. */
function globPattern(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    const end = c === '[' ? glob.indexOf(']', i + 1) : c === '{' ? glob.indexOf('}', i + 1) : -1;
    if (c === '*') out += '.*';
    else if (c === '?') out += '.';
    else if (c === '[' && end > i) {
      out += `[${glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`;
      i = end;
    } else if (c === '{' && end > i) {
      out += `(?:${glob.slice(i + 1, end).split(',').map((part) => escaped(part).replace(/\*/g, '.*')).join('|')})`;
      i = end;
    } else out += escaped(c);
  }
  return new RegExp(`^${out}$`, 'i');
}

/**
 * Does a word name a secret env file, or a pattern that can match one? A word with a space in it is text. A name of the
 * form `<name>.env` is a file only as a path, or where that file is there: `process.env` and `import.meta.env` are code.
 */
export function namesEnv(word, ctx = null) {
  const w = String(word ?? '');
  if (!w || /\s/.test(w)) return false;
  const parts = namesIn(w);
  // A pattern with `env` in it that can match one of them.
  const globbing = (part) => {
    if (!/env/i.test(part)) return false;
    try {
      const pattern = globPattern(part);
      return ENV_SAMPLES.some((sample) => pattern.test(sample));
    } catch {
      return true;
    }
  };
  if (parts.some((part) => /[*?[{]/.test(part) && globbing(part))) return true;
  const forms = parts.filter((part) => !/[*?[{]/.test(part)).map(envForm);
  if (forms.includes('dot')) return true;
  if (!forms.includes('suffix')) return false;
  if (/[\\/]/.test(w)) return true;
  const at = ctx ? envPlace(w, ctx) : undefined;
  return Boolean(at && existsSync(at));
}

/** Where an env file named is, for a case of his (`--on <file>`): none for a pattern or a place the guard cannot resolve. */
function envPlace(word, ctx) {
  const t = place(String(word), ctx);
  if (unresolvable(t) || /[*?[{]/.test(t)) return undefined;
  // `HEAD:.env`, `f=@.env`, `if=.env`, `<.env`: the file is what follows; a drive's letter is no such glue.
  const glued = /^(?![a-z]:[\\/])[^\\/]*[:=<>@]/i.exec(t);
  const file = glued ? t.slice(glued[0].length) : t;
  if (!file) return undefined;
  if (ctx.standing?.dir === UNKNOWN && !path.isAbsolute(file)) return undefined;
  const dir = ctx.standing?.dir && ctx.standing.dir !== UNKNOWN ? ctx.standing.dir : ctx.cwd;
  return path.resolve(dir, file);
}

const envReason = (what) => `${what}: a secret env file, whose values stay out of the conversation and its logs; its template (.env.example) stays open.`;

/** The programs whose words name a file only to list or test it, or are text they print (A4); where they redirect is still read. */
const ENV_LISTS = new Set(['ls', 'dir', 'get-childitem', 'gci', 'test', '[', '[[', 'test-path', 'stat', 'echo', 'printf', 'write-output', 'write-host', 'source', '.']);
/** Listing programs that can also run or delete what they find, by the options that do. */
const ENV_FINDERS = { find: /^-(exec|execdir|ok|okdir|delete|fprint\w*|fls)$/, fd: /^(-x|-X|--exec|--exec-batch)$/ };
/** The programs that search files for a pattern: the pattern is text, the files after it are read. */
const SEARCHERS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'ack', 'findstr']);
/** A searcher's options that take a value in the next word, and those whose value is a file or a glob of files it reads. */
const SEARCH_VALUED = new Set(['-A', '-B', '-C', '-m', '--max-count', '-t', '--type', '-T', '--type-not', '-M', '--max-columns', '-j', '--threads', '-g', '--glob', '--include', '--exclude', '--exclude-dir', '-f', '--file', '--color', '--colors']);
const SEARCH_FILES = new Set(['-g', '--glob', '--include', '-f', '--file']);
/** git's options before its command that take a value in the next word. */
const GIT_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--exec-path']);
/** The options that load an env file into a program; `*` for every program. */
const ENV_LOADERS = { '*': ['--env-file', '--env-file-if-exists'], dotenv: ['-e', '-f', '--file'], dotenvx: ['-f', '--env-file'], 'env-cmd': ['-f', '--file'] };
/** The programs that run code given inline, and its options before the script: an env file loaded beside them is read. */
const INLINE_RUNNERS = new Set(['node', 'bun', 'deno', 'tsx']);
const INLINE_CODE = /^(-e|-p|--eval|--print)(=|$)/;

/** git's command past its own options, and the words after it. */
function gitCommand(args) {
  for (let i = 0; i < args.length; i++) {
    if (GIT_VALUED.has(args[i])) i++;
    else if (!args[i].startsWith('-')) return { sub: lower(args[i]), rest: args.slice(i + 1) };
  }
  return { sub: '', rest: [] };
}

/** Does a git command name a file without reading or changing it (A4)? */
function gitLists({ sub, rest }) {
  if (['check-ignore', 'ls-files', 'status'].includes(sub)) return true;
  // Out of git, and left on disk; a log of what touched it, its text not shown.
  if (sub === 'rm') return rest.includes('--cached');
  if (sub === 'log') return !rest.some((a) => /^(-p|-u|-U\d*|--patch\S*|--unified\S*|--full-diff|--word-diff\S*|--color-words\S*|--cc|-c|-L.*|--diff-merges\S*|--remerge-diff|--ext-diff)$/.test(a));
  return false;
}

/** The indexes of a command's words that are text, not files: a search's pattern, the value a PowerShell writer writes. */
function textWords(verbs, args) {
  const all = [...verbs];
  const searches = all.some((v) => SEARCHERS.has(v) || v === 'git-grep');
  const sls = verbs.has('select-string') || verbs.has('sls');
  const writes = all.some((v) => ['add-content', 'set-content', 'ac', 'sc'].includes(v));
  const findstr = verbs.has('findstr');
  const text = new Set();
  const positional = [];
  let explicit = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (findstr && /^\/./.test(a)) {
      // findstr's `/C:<text>` is its pattern, in the same word.
      if (/^\/c:/i.test(a)) {
        explicit = true;
        text.add(i);
      }
      continue;
    }
    if (!a.startsWith('-') || a === '-') {
      positional.push(i);
      continue;
    }
    const joined = a.includes('=') || a.includes(':');
    const name = a.split(/[=:]/)[0];
    const textual = (searches && /^(-e|--regexp)$/.test(name)) || (sls && /^-pattern$/i.test(name)) || (writes && /^-value$/i.test(name));
    if ((textual && !writes) || (searches && /^(-f|--file)$/.test(name))) explicit = true;
    if (joined) {
      if (textual) text.add(i);
      continue;
    }
    const valued = textual || (searches && SEARCH_VALUED.has(name)) || ((sls || writes) && /^-(path|literalpath|encoding|filter|include|exclude)$/i.test(name));
    if (!valued) continue;
    if (textual) text.add(i + 1);
    i++;
  }
  // A search's first word that is no option is its pattern, unless an option gave one.
  if ((searches || sls) && !explicit && positional.length) text.add(positional[0]);
  // A PowerShell writer's second word that is no option is the value it writes.
  if (writes && !args.some((a) => /^-value([=:]|$)/i.test(a))) {
    // Its places named by -Path, the first word that is no option is its text; else the one after its places.
    const named = args.some((a) => /^-(path|literalpath)([=:]|$)/i.test(a));
    const words = positional.map((i) => args[i]);
    const at = named ? 0 : words.indexOf(writtenText(words));
    if (at >= 0 && at < positional.length) text.add(positional[at]);
  }
  return text;
}

/** A command's words that name a secret env file (A3, A4): a refusal of the kind `env-files`, his level where he lifted it. */
function envRule(words, ctx) {
  // The project's own command names a file for one case (`--on .env.local`) and reads none: `choiceRule` judges it.
  if (words.slice(0, 4).some((w) => /(^|[\\/])choices\.mjs$/.test(w))) return ALLOW;
  const named = [];
  // Redirections, apart or glued to a word (`<.env`, `cat<.env`, `done <.env`).
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (['>', '>>', '<'].includes(w)) {
      if (namesEnv(words[i + 1] ?? '', ctx)) named.push(words[i + 1]);
    } else if (/[<>]/.test(w) && !/\s/.test(w)) {
      const target = w.split(/[<>]+/).pop();
      if (namesEnv(target, ctx)) named.push(target);
    }
  }
  const given = withoutRedirections(words.filter((w, i) => w !== '<' && words[i - 1] !== '<'));
  // The programs the command may be: its own, and what it runs behind a runner (`npx dotenv`, `pnpm dotenv`).
  const verbs = new Set([program(given[0] ?? ''), ...roads(given).map((road) => program(road[0] ?? ''))].filter(Boolean));
  let args = given.slice(1);
  let lists = [...verbs].some((v) => ENV_LISTS.has(v) || (Object.hasOwn(ENV_FINDERS, v) && !args.some((a) => ENV_FINDERS[v].test(a))));
  if (verbs.has('git')) {
    const git = gitCommand(args);
    lists = gitLists(git);
    if (git.sub === 'grep') verbs.add('git-grep');
    args = git.rest;
  }
  if (!lists) {
    // Code given inline before the script is read with the file it loads; after the script, a flag is the script's.
    const script = args.findIndex((a, i) => !a.startsWith('-') && !ENV_LOADERS['*'].includes(args[i - 1]));
    const inline = [...verbs].some((v) => INLINE_RUNNERS.has(v)) && args.slice(0, script < 0 ? args.length : script).some((a) => INLINE_CODE.test(a));
    const sub = lower(args.find((a) => !a.startsWith('-')) ?? '');
    const loads = (v) => (v === 'dotenvx' ? sub === 'run' : v === 'dotenv' ? !args.some((a) => ['-p', 'get', 'list', 'set', 'unset'].includes(a)) : true);
    const loaders = inline ? [] : [...ENV_LOADERS['*'], ...[...verbs].filter((v) => Object.hasOwn(ENV_LOADERS, v) && v !== '*' && loads(v)).flatMap((v) => ENV_LOADERS[v])];
    const text = textWords(verbs, args);
    for (let i = 0; i < args.length; i++) {
      if (text.has(i)) continue;
      const w = args[i];
      const eq = w.startsWith('-') ? w.indexOf('=') : -1;
      const option = eq > 0 ? w.slice(0, eq) : w;
      if (loaders.includes(option)) {
        // Loaded into the program, not read: its value, given after it or after its `=`.
        if (eq < 0) i++;
        continue;
      }
      const word = eq > 0 ? w.slice(eq + 1) : w;
      // A glob a search leaves out (`-g '!.env'`, `--exclude .env`) names nothing it reads.
      const by = eq > 0 ? option : args[i - 1] ?? '';
      if (/^--exclude/.test(by) || (SEARCH_FILES.has(by) && word.startsWith('!'))) continue;
      if (namesEnv(word, ctx)) named.push(word);
    }
  }
  if (!named.length) return ALLOW;
  const shown = [...new Set(named)].join(', ');
  return never(ctx, 'env-files', envReason(`${program(words[0] ?? '') || 'the command'} ${shown}`), named.map((w) => envPlace(w, ctx)));
}

/** The paths another tool is given (Claude Code's `Read`, `Grep`, an MCP server's `read_file`): its listing of names aside (`Glob`). */
function envToolRule(tool, input, ctx) {
  if (tool === 'Glob' || input === null || typeof input !== 'object') return ALLOW;
  const named = [];
  for (const key of ['file_path', 'notebook_path', 'path', 'paths', 'glob', 'source', 'destination'])
    for (const value of [input[key]].flat()) if (typeof value === 'string' && namesEnv(value.trim(), ctx)) named.push(value.trim());
  if (!named.length) return ALLOW;
  return never(ctx, 'env-files', envReason(`${tool} ${[...new Set(named)].join(', ')}`), named.map((w) => envPlace(w, ctx)));
}

/** A command given as a list of words (Codex), as one line a shell would read the same: each word with a space or a quote in it quoted. */
const quoted = (word) => (/^[\w@%+=:,./\\-]+$/.test(String(word)) ? String(word) : `'${String(word).replaceAll("'", "'\\''")}'`);

// --- edits and other tools ------------------------------------------------------------

const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

function patchRule(patch, ctx) {
  let verdict = ALLOW;
  for (const line of String(patch).split(/\r?\n/)) {
    const m = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/.exec(line.trim());
    if (m) {
      verdict = worst(verdict, pathProblem(m[1], 'editing', ctx) ?? ALLOW);
      if (verdict.verdict === 'deny') return verdict;
    }
  }
  return verdict;
}

const DESKTOP_TOOL = /computer[-_ ]?use/i;
const UNIFIED_RUNTIME = /cua_repl/i;
const DESKTOP_CODE = /@oai\/sky\b|\bsky\s*\.\s*[a-z_]+\s*\(|\bcua\s*\.\s*computer\b/i;

function toolRule(toolName, input, ctx) {
  let text = '';
  try {
    text = JSON.stringify(input ?? '') ?? '';
  } catch {
    // Judged by the tool's name alone.
  }
  const desktop = DESKTOP_TOOL.test(toolName) || DESKTOP_CODE.test(text) || (UNIFIED_RUNTIME.test(toolName) && /\bcomputer\b/i.test(text));
  if (desktop && ctx.role === 'worker') return deny("a worker never drives the developer's desktop.");
  if (ctx.packs.includes('supabase') && /supabase/i.test(toolName)) {
    if (/apply_migration|deploy|create_branch|merge_branch|reset_branch|delete_branch|rebase_branch|pause|restore|create_project/i.test(toolName))
      return never(ctx, 'mcp-writes', 'Supabase changes go through the CLI on his word, never through an MCP.');
    if (/execute_sql/i.test(toolName)) {
      const sql = String(input?.query ?? input?.sql ?? '');
      if (!onlyReads(sql))
        return never(ctx, 'mcp-writes', 'SQL through an MCP is read-only.');
    }
  }
  return ALLOW;
}

/** The verdict for one hook event: `{ verdict: 'allow' | 'ask' | 'deny', reason }`. */
export function judge(event, ctx) {
  return byNumber(read(event, ctx), ctx);
}

function read(event, ctx) {
  try {
    const tool = String(event?.tool_name ?? '');
    const input = event?.tool_input ?? {};
    if (tool === 'apply_patch') return patchRule(input.command ?? input.patch ?? input.input ?? '', ctx);
    if (EDIT_TOOLS.has(tool)) {
      const target = input.file_path ?? input.notebook_path ?? input.path;
      if (typeof target !== 'string' || !target) return deny(`${tool} without a path.`);
      return pathProblem(target, 'editing', ctx) ?? ALLOW;
    }
    if (tool === 'Bash' || tool === 'PowerShell' || tool === 'shell' || tool === 'local_shell' || typeof input.command === 'string' || Array.isArray(input.command)) {
      if (Array.isArray(input.command) && /^(apply_patch|applypatch)$/i.test(program(input.command[0] ?? '')) && input.command.length > 1) return patchRule(input.command.slice(1).join('\n'), ctx);
      const command = Array.isArray(input.command) ? input.command.map(quoted).join(' ') : String(input.command ?? '');
      return shellRule(command, ctx);
    }
    const env = envToolRule(tool, input, ctx);
    return env.verdict === 'deny' ? env : worst(env, toolRule(tool, input, ctx));
  } catch (error) {
    return deny(`the guard could not read this call (${error instanceof Error ? error.message : String(error)}); refused to be safe.`);
  }
}

/** The hook's answer: nothing for a call let through (the agent's own permissions decide), his button, or a refusal with its reason. */
export function answer(verdict) {
  if (verdict.verdict === 'allow') return null;
  if (verdict.verdict === 'ask') return { decision: 'ask', reason: `The project guard (.harness/guard.mjs): ${verdict.reason}` };
  return { decision: 'deny', reason: `Blocked by the project guard (.harness/guard.mjs): ${verdict.reason}` };
}

/** Where the numbers he may type wait (P5): this checkout's own git folder, which no agent writes. */
export const NUMBERS = 'harness-numbers.json';
const DAY = 24 * 3600000;

/** The numbers that wait, or were heard, and are not a day old: `{ number, session, command, acts, choices, again, at, heard }`. */
export function readNumbers(gitDir, now = Date.now()) {
  try {
    const kept = JSON.parse(readFileSync(path.join(gitDir, NUMBERS), 'utf8'));
    return (Array.isArray(kept) ? kept : []).filter((n) => n && now - Date.parse(n.at) < DAY);
  } catch {
    return [];
  }
}
export const keepNumbers = (gitDir, numbers) => replaceWhole(path.join(gitDir, NUMBERS), `${JSON.stringify(numbers.slice(-20))}\n`);

/** A number to type: four digits, never a year's. */
const newNumber = (taken) => {
  for (;;) {
    const n = String(randomInt(2100, 9999));
    if (!taken.includes(n)) return n;
  }
};

/**
 * The refusal with the number he may type (P5): the one already asked for this very command in this
 * session, or a new one, kept until he types it: two commands at the same level are two questions.
 * `choices` are those its command makes, all of them in their order, done as he types it; `again`, where
 * the command does more than choose, so it is run again.
 */
function askNumber(verdict, ctx, session, command) {
  if (!session || !ctx.gitDir || !verdict.acts?.length || !verdict.what) return verdict;
  const kept = readNumbers(ctx.gitDir);
  const key = JSON.stringify(verdict.acts);
  let asked = kept.find((n) => n.session === session && !n.heard && n.command === command && JSON.stringify(n.acts) === key);
  if (!asked) {
    asked = { number: newNumber(kept.map((n) => n.number)), session, command, acts: verdict.acts, choices: (ctx.chosen ?? []).some((c) => c.widens) ? ctx.chosen.map((c) => c.choice) : [], again: verdict.acts.some((act) => !act.startsWith('choices@')), at: new Date().toISOString(), heard: false };
    keepNumbers(ctx.gitDir, [...kept, asked]);
  }
  const next = asked.again ? 'then run this same command again, alone: it passes once' : 'it is done as he types it, with nothing to run again';
  return {
    ...verdict,
    reason: `${verdict.what} takes his yes. Tell him plainly all it does, and that typing ${asked.number}, alone, in this conversation says yes; ${next}. Only he types it. Until then carry on with the rest of the round. If he typed it and nothing changed, Codex was not told to trust this project's hooks (/hooks): he does that once, or runs the command himself.`,
  };
}

/** Where the guard leaves the acts it showed his button for: this checkout's own git folder, which no agent writes. */
export const BUTTON_MARK = 'harness-button.json';

/**
 * A command's call: the acts his button is shown for, left for git's hook, which lets an act at the
 * button's level through only where they are; any other command's call clears what an earlier one left.
 */
export function noteButton(gitDir, verdict) {
  if (!gitDir) return;
  const file = path.join(gitDir, BUTTON_MARK);
  try {
    if ((verdict.verdict === 'ask' || verdict.heard) && verdict.acts?.length) writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), acts: verdict.acts })}\n`);
    else if (existsSync(file)) rmSync(file, { force: true });
  } catch {
    // Not written: git's hook then refuses the act, and the agent asks again.
  }
}

/** Is this call a command (one of the shells), as `judge` reads it? */
function isShell(event) {
  const tool = String(event?.tool_name ?? '');
  const input = event?.tool_input ?? {};
  if (tool === 'apply_patch' || EDIT_TOOLS.has(tool)) return false;
  return ['Bash', 'PowerShell', 'shell', 'local_shell'].includes(tool) || typeof input.command === 'string' || Array.isArray(input.command);
}

// --- the hook ----------------------------------------------------------------------------

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** The working folder, its lines and packs, the role of the run, and who is asking. */
export function context(cwd, { agent = 'unknown', mode = null } = {}) {
  let root = cwd;
  let gitDir = null;
  let commonDir = null;
  try {
    const [top, dir, common] = execFileSync('git', ['rev-parse', '--show-toplevel', '--git-dir', '--git-common-dir'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .trim()
      .split(/\r?\n/);
    root = top || cwd;
    if (dir) gitDir = path.resolve(cwd, dir);
    if (common) commonDir = path.resolve(cwd, common);
  } catch {
    // Not a git folder: the cwd itself is the boundary.
  }
  const config = readJson(path.join(root, '.harness', 'guard.json'));
  let role = 'lead';
  let branch = null;
  const runFile = path.join(root, '.harness', 'run.json');
  if (existsSync(runFile)) {
    role = 'worker';
    try {
      const run = readJson(runFile);
      if (typeof run.branch === 'string' && run.branch) branch = run.branch;
    } catch {
      // An unreadable run file: still a worker, with no branch it may push.
    }
  }
  // The temp folder (Git Bash calls it /tmp), and Claude Code's own plan files (plan mode writes them outside the project).
  const own = agent === 'claude' ? [path.join(os.homedir(), '.claude', 'plans')] : [];
  // On Windows, Git Bash's /tmp is read as the first of these (`place`); elsewhere it is itself.
  const tempDirs = [...new Set([os.tmpdir(), process.env.TEMP, process.env.TMP, ...(process.platform === 'win32' ? [] : ['/tmp']), ...own].filter(Boolean))];
  const levels = readLevels(root, config);
  const { levels: anchor, ...kept } = readRecord(root, commonDir, config);
  return {
    cwd,
    root,
    tempDirs,
    role,
    branch,
    agent,
    mode,
    lines: linesOf(config),
    lead: config.lead ?? null,
    levels,
    anchor,
    given: kept.given,
    own: ownedHere(root, kept.own),
    // The project's roads, named in the checkout's levels, the record's or what was given alike.
    commands: [...new Set([...levels.buttons, ...levels.refused, ...anchor.buttons, ...anchor.refused, ...kept.given.map((g) => g.act)].filter((act) => act.startsWith('cmd:')))],
    config,
    gitDir,
    commonDir,
    packs: config.packs ?? [],
  };
}

/**
 * Runs the hook: reads the event on stdin, answers on stdout. The agents start it through a
 * launcher in their hook command (`lib/agents.mjs`, `guardCommand`), which refuses the call when
 * this file cannot be loaded.
 */
export function main() {
  const agentAt = process.argv.indexOf('--agent');
  const agent = agentAt >= 0 ? String(process.argv[agentAt + 1] ?? 'unknown') : 'unknown';
  let event = {};
  let ctx = null;
  let reply;
  try {
    event = JSON.parse(readFileSync(0, 'utf8') || '{}');
    ctx = context(event.cwd || process.cwd(), { agent, mode: event.permission_mode ?? null });
    if (seedRecord(ctx.root, ctx.commonDir)) ctx = context(event.cwd || process.cwd(), { agent, mode: event.permission_mode ?? null });
    const session = typeof event.session_id === 'string' && event.session_id ? event.session_id : null;
    ctx.chosen = [];
    // What his number is for: a shell's command as it is written; any other tool's whole input.
    const command = isShell(event) ? [event.tool_input.command].flat().join(' ').trim() : JSON.stringify([event.tool_name, event.tool_input]);
    const typed = (n) => n.session === session && n.heard && n.command === command;
    ctx.heard = ctx.gitDir && session ? readNumbers(ctx.gitDir).filter(typed).flatMap((n) => n.acts) : [];
    let verdict = judge(event, ctx);
    if (HEARS.has(agent)) {
      if (verdict.verdict === 'deny') verdict = askNumber(verdict, ctx, session, command);
      // His number was for one passing: it is spent as the command goes through.
      if (verdict.heard) keepNumbers(ctx.gitDir, readNumbers(ctx.gitDir).filter((n) => !typed(n)));
      // Its shell may not write the git folder, so what needs no yes is chosen here, and the command reports it.
      if (verdict.verdict === 'allow') for (const { choice, widens } of ctx.chosen) if (!widens) makeChoice(ctx.root, choice, { agent: true });
    }
    reply = answer(verdict);
    // A command's call leaves the acts his button is shown for, and clears what an earlier one left.
    if (isShell(event)) noteButton(ctx.gitDir, verdict);
  } catch (error) {
    reply = { decision: 'deny', reason: `Blocked by the project guard: it could not read its input or its lines (${error instanceof Error ? error.message : String(error)}); refused to be safe.` };
  }
  if (!reply) return;
  // Codex adds its own full stop after the reason.
  if (agent === 'codex') reply.reason = reply.reason.replace(/\.+$/, '');
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: reply.decision, permissionDecisionReason: reply.reason } }),
  );
  try {
    const root = ctx?.root ?? process.cwd();
    const privateDir = path.join(root, '.context');
    if (existsSync(privateDir)) {
      const log = path.join(privateDir, 'agents', 'guard.log');
      mkdirSync(path.dirname(log), { recursive: true });
      const what = String(event?.tool_input?.command ?? event?.tool_input?.file_path ?? event?.tool_input?.code ?? event?.tool_name ?? '')
        .replace(/\s+/g, ' ')
        .slice(0, 300);
      const mode = event?.permission_mode ? ` mode=${event.permission_mode}` : '';
      appendFileSync(log, `${new Date().toISOString()} ${reply.decision.toUpperCase()} ${agent}${mode} ${event?.tool_name ?? '?'}: ${what} | ${reply.reason}\n`);
    }
  } catch {
    // The answer stands whether or not it could be logged.
  }
}

/** Whether this file runs as the command itself, its path compared as the file system resolves it (a linked folder on the way). */
function runAsItself(url) {
  try {
    return realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(url);
  }
}

if (process.argv[1] && runAsItself(import.meta.url)) main();
