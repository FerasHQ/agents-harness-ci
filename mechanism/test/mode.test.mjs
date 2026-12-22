/**
 * The discussion-mode trial: his words heard, the mode kept in the private context, and the guard
 * refusing edits outside it and history changes while it is on. It ships disabled; its live proof
 * on each agent is in mechanism/proofs.md.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildOutputs } from '../lib/compose.mjs';
import { checkProject } from '../project/check.mjs';
import { context, judge } from '../project/guard.mjs';
import { apply, hear } from '../project/mode.mjs';
import { compose } from './composed.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('his words', () => {
  const discussion = ['for discussion: how should the cache work?', 'Discuss first', 'read only, please', "don't build it yet", 'للنقاش: ما رأيك؟', 'لا تنفذ شيئا', 'لا تعدل الملفات', 'نقاش فقط', 'ناقشني أولا'];
  const go = ['Approve all', 'approved', 'Go ahead', 'Start M5 design', 'Commit and push', 'نفذ', 'نفذ: أنشئ الملف', 'ابدأ الآن', 'ابدأ؛ ثم أخبرني', 'موافق، اعتمد التصميم'];
  const neither = ['what does this file do?', 'Not yet', 'الحالة؟', 'show me the diff', 'تنفيذ الخطة كان جيدا'];
  for (const text of discussion) test(`discussion: ${text}`, () => assert.equal(hear(text), 'discussion'));
  for (const text of go) test(`go: ${text}`, () => assert.equal(hear(text), 'go'));
  for (const text of neither) test(`neither: ${text}`, () => assert.equal(hear(text), null));
  test('discussion words win over go words in one message', () => assert.equal(hear('Approve the idea, but for discussion only'), 'discussion'));
});

/** A project composed with the trial on, in git, with its private folder. */
async function project() {
  const root = path.join(mkdtempSync(path.join(os.tmpdir(), 'mode-test-')), 'p');
  made.push(path.dirname(root));
  mkdirSync(path.join(root, '.context'), { recursive: true });
  execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: root });
  writeFileSync(path.join(root, '.gitignore'), '.context/\n.harness/run.json\n');
  const answers = { settings: { discussionMode: true }, packs: [] };
  await compose(root, answers);
  return root;
}

describe('the mode', () => {
  test('is set by discussion words, kept across messages, and cleared by a go word', async () => {
    const root = await project();
    const file = path.join(root, '.context', 'agents', 'mode.json');
    assert.equal(apply(root, 'للنقاش: ما رأيك؟'), 'discussion');
    assert.ok(existsSync(file));
    assert.equal(apply(root, 'what about the tests?'), 'discussion');
    assert.equal(apply(root, 'Approve all'), null);
    assert.ok(!existsSync(file));
    assert.match(readFileSync(path.join(root, '.context', 'agents', 'mode.log'), 'utf8'), /discussion: للنقاش[\s\S]*go: Approve all/);
  });

  test('without the private folder, nothing is written', () => {
    const root = path.join(mkdtempSync(path.join(os.tmpdir(), 'mode-none-')), 'p');
    made.push(path.dirname(root));
    mkdirSync(root);
    assert.equal(apply(root, 'for discussion'), null);
    assert.ok(!existsSync(path.join(root, '.context')));
  });

  test('is wired into each proven agent only when the setting is on, and the check holds it', async () => {
    const root = await project();
    const hooks = JSON.parse(readFileSync(path.join(root, '.codex', 'hooks.json'), 'utf8')).hooks;
    assert.match(hooks.UserPromptSubmit[0].hooks[0].command, /\.harness\/mode\.mjs --agent codex/);
    assert.ok(existsSync(path.join(root, '.harness', 'mode.mjs')));
    assert.equal(JSON.parse(readFileSync(path.join(root, '.harness', 'guard.json'), 'utf8')).discussionMode, true);
    assert.deepEqual(checkProject(root), []);
    const off = buildOutputs(KIT, { packs: [] });
    assert.ok(!off.files['.harness/mode.mjs']);
    assert.equal(JSON.parse(off.files['.harness/guard.json']).discussionMode, undefined);
  });
});

describe('the guard in discussion mode', () => {
  const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
  const write = (root, rel) => ({ tool_name: 'Write', tool_input: { file_path: path.join(root, rel), content: 'x' } });
  test('refuses edits outside the private context and history changes; drafts and reads go through', async () => {
    const root = await project();
    apply(root, 'for discussion');
    const ctx = context(root, { agent: 'codex' });
    assert.equal(ctx.discussion, true);
    for (const call of [write(root, 'src/app.ts'), bash('git commit -m x'), bash('git push origin dev'), bash('git checkout -b x'), bash('echo hi > notes.md'), { tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: src/x.ts\n+x\n*** End Patch' } }])
      assert.equal(judge(call, ctx).verdict, 'deny', JSON.stringify(call));
    assert.match(judge(write(root, 'src/app.ts'), ctx).reason, /discussion mode is on/);
    for (const call of [write(root, '.context/rounds/draft.md'), bash('git status'), bash('git diff'), bash('npm test'), bash('echo hi > .context/rounds/notes.md')])
      assert.equal(judge(call, ctx).verdict, 'allow', JSON.stringify(call));
  });

  test('a go word lifts it; with the setting off, the file changes nothing', async () => {
    const root = await project();
    apply(root, 'for discussion');
    apply(root, 'go ahead');
    assert.equal(judge({ tool_name: 'Write', tool_input: { file_path: path.join(root, 'src/app.ts'), content: 'x' } }, context(root, { agent: 'codex' })).verdict, 'allow');
    const config = path.join(root, '.harness', 'guard.json');
    writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, 'utf8')), discussionMode: false }));
    apply(root, 'for discussion');
    assert.equal(context(root, { agent: 'codex' }).discussion, false);
  });
});
