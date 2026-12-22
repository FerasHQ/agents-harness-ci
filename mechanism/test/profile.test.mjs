/**
 * The developer's profile: the kit's default for whoever keeps it, one's own written once on the
 * machine and composed into the projects that name it, the conversation at install and after.
 * The default composes exactly as before: his projects do not change by a byte.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildOutputs } from '../lib/compose.mjs';
import { plan } from '../lib/plan.mjs';
import { compose } from './composed.mjs';
import { chooseAtInstall, profileMenu } from '../lib/profile-cli.mjs';
import { defaultProfile, ownProfile, profileFor, profileFromAnswers, profilePath, profileSummary, QUESTIONS, writeOwnProfile } from '../lib/profile.mjs';
import { checkProject } from '../project/check.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const folder = (prefix = 'profile-test-') => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
/** A terminal that answers from a script and keeps what it printed. */
const scripted = (answers) => {
  const printed = [];
  const asked = [];
  return {
    printed,
    asked,
    io: {
      ask: async (prompt) => {
        asked.push(prompt);
        if (!answers.length) throw new Error(`no scripted answer for: ${prompt}`);
        return answers.shift();
      },
      print: (text) => printed.push(text),
    },
  };
};

describe('the default', () => {
  test("composes exactly as it did before profiles existed: his projects do not change by a byte", () => {
    for (const inputs of [{}, { settings: { replies: { language: 'message', arabic: true } }, software: true, packs: [{ id: 'vite-ts' }, { id: 'web-ui' }] }]) {
      const before = buildOutputs(KIT, inputs);
      for (const now of [buildOutputs(KIT, { ...inputs, profile: 'default' }), buildOutputs(KIT, inputs, { profileText: defaultProfile(KIT) })]) {
        assert.equal(now.block, before.block);
        assert.deepEqual(now.files, before.files);
      }
    }
    assert.equal(profileFor({}), null, 'no answer is the default');
    assert.equal(profileFor({ profile: 'default' }), null);
  });

  test('its summary is one line per rule', () => {
    const lines = profileSummary(defaultProfile(KIT));
    assert.ok(lines.length >= 10);
    assert.ok(lines.includes('Write so he understands the first time'));
  });
});

describe('his own profile', () => {
  test('starts from the default; each answer other than the first puts its own rule in place', () => {
    const own = profileFromAnswers(KIT, { answers: 1, choices: 1, routine: 0, shell: 2 }, 'I am new to Git:   explain each command first');
    assert.match(own, /- \*\*Write so he understands the first time:\*\* the outcome first, then the full explanation/);
    assert.match(own, /- \*\*Decisions taken for him:\*\* pick the best option yourself/);
    assert.doesNotMatch(own, /- \*\*Decisions as clear choices:/);
    assert.match(own, /- \*\*Do the routine work yourself;/, 'the first answer keeps the default rule');
    assert.match(own, /- \*\*Commands run as written in his shell:\*\* bash or zsh/);
    assert.doesNotMatch(own, /Windows PowerShell 5\.1, so no `&&`/);
    assert.match(own, /- \*\*Also, in his own words:\*\* I am new to Git: explain each command first\n$/);
    assert.match(own, /^> Their own profile, written from the kit's default/m);
    assert.equal(profileSummary(own).length, profileSummary(defaultProfile(KIT)).length + 1, 'every other rule of the default stays');
    for (const q of QUESTIONS) assert.ok(defaultProfile(KIT).includes(`- **${q.lead}`), `the default holds "${q.lead}"`);
  });

  test('a project that names it composes it; on a machine without it, the plan refuses before writing', async () => {
    const home = folder('profile-home-');
    const root = folder();
    execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: root });
    writeFileSync(path.join(root, '.gitignore'), '.context/\n.harness/run.json\n');
    const inputs = { settings: {}, packs: [], profile: 'own' };
    await assert.rejects(plan(KIT, root, { answers: inputs, allowDirty: true, home }), /composes its owner's own profile, and .* is not on this machine/);
    assert.ok(!existsSync(path.join(root, 'AGENTS.md')), 'nothing is written');
    writeOwnProfile(profileFromAnswers(KIT, { answers: 1 }, 'Call me by my first name.'), home);
    await compose(root, inputs, { home });
    const agents = readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
    assert.match(agents, /the outcome first, then the full explanation/);
    assert.match(agents, /Call me by my first name\./);
    assert.deepEqual(checkProject(root), []);
    writeFileSync(profilePath(home), 'not a profile\n');
    assert.throws(() => profileFor(inputs, home), /starts with its title/);
  });

  test('the answers name only "default" or "own"', () => {
    assert.throws(() => buildOutputs(KIT, { profile: 'mine' }), /Input "profile" is "default"/);
  });
});

describe('the conversation', () => {
  test('at install: Enter keeps the default and asks nothing more', async () => {
    const home = folder('profile-home-');
    const t = scripted(['']);
    assert.equal(await chooseAtInstall(KIT, t.io, { home }), 'default');
    assert.equal(t.asked.length, 1);
    assert.match(t.printed.join('\n'), /Profile: the default\. Change it any time: harness\.mjs profile/);
    assert.equal(ownProfile(home), null);
  });

  test('viewing the default first: in short, then in full, then keeping it', async () => {
    const home = folder('profile-home-');
    const t = scripted(['v', 'f', '']);
    assert.equal(await chooseAtInstall(KIT, t.io, { home }), 'default');
    assert.match(t.printed.join('\n'), /The default profile, in short:\n {2}- Write so he understands the first time/);
    assert.ok(t.printed.includes(defaultProfile(KIT)), 'the full text was shown');
  });

  test('writing one own: the questions, the profile shown, saved; asked again at a second install, never', async () => {
    const home = folder('profile-home-');
    const t = scripted(['o', '2', '', '', '', 'Short answers only, please.', '']);
    assert.equal(await chooseAtInstall(KIT, t.io, { home }), 'own');
    assert.match(t.asked.join('\n'), /1\/5 How should answers read\?\n {4}\[Enter\] outcome first, short {3}\[2\] full explanations/);
    assert.match(t.asked.join('\n'), /Your shell\?\n {4}\[Enter\] .*\(found on this machine\)/);
    assert.match(ownProfile(home), /the outcome first, then the full explanation/);
    assert.match(ownProfile(home), /Short answers only, please\./);
    const again = scripted([]);
    assert.equal(await chooseAtInstall(KIT, again.io, { home }), 'own');
    assert.equal(again.asked.length, 0);
    assert.match(again.printed.join('\n'), /Profile: your own \(.*\), kept\./);
  });

  test('at install, the check run again just before the profile is written stops it unwritten (I4, I8)', async () => {
    const home = folder('profile-home-');
    const t = scripted(['o', '', '', '', '', '', '']);
    await assert.rejects(
      chooseAtInstall(KIT, t.io, {
        home,
        beforeWrite: () => {
          throw new Error('the cache holds commits of its own. Nothing was installed.');
        },
      }),
      /Nothing was installed/,
    );
    assert.equal(ownProfile(home), null, 'nothing written');
  });

  test('after install: back to the default keeps the own profile beside it', async () => {
    const home = folder('profile-home-');
    writeOwnProfile(profileFromAnswers(KIT, {}, ''), home);
    const t = scripted(['d']);
    assert.equal(await profileMenu(KIT, t.io, { home }), 'default');
    assert.equal(ownProfile(home), null);
    assert.match(t.printed.join('\n'), /Your own is kept beside it, as .*profile\.md\.\d{4}-\d{2}-\d{2}\.bak/);
    assert.match(t.printed.join('\n'), /Projects take this at their next \/harness-update/);
  });

  test('editing it in place: one his editor saved with a byte-order mark is a profile all the same', async () => {
    const home = folder('profile-home-');
    const file = writeOwnProfile(profileFromAnswers(KIT, {}, ''), home);
    const t = scripted(['e', '', '']);
    t.io.open = () => writeFileSync(file, `﻿${readFileSync(file, 'utf8')}`);
    assert.equal(await profileMenu(KIT, t.io, { home }), 'own');
    assert.doesNotMatch(t.printed.join('\n'), /Not yet/);
  });
});
