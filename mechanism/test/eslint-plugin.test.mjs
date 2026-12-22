/**
 * The kit's own ESLint rules, each proven by ESLint's RuleTester: every planted fault is
 * reported, and its clean twin is not. ESLint is the kit's one dependency, for tests only.
 */

import { RuleTester } from 'eslint';
import { describe, it } from 'node:test';
import plugin from '../project/eslint-plugin.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } });
const fault = (code, name, options = []) => ({ code, options, errors: [{ messageId: 'env', data: { name, module: options[0]?.module ?? 'the config module' } }] });

tester.run('env-access', plugin.rules['env-access'], {
  valid: [
    { code: "import { env } from './config/env.ts'; console.log(env.port);" },
    { code: 'const config = { env: "dev" }; config.env;' },
    { code: 'process.argv; process.exit(1);' },
    { code: 'import.meta.url;' },
    { code: 'process.env.PORT;', options: [{ names: ['import.meta.env'] }] },
    { code: 'import.meta.env.MODE;', options: [{ names: ['process.env'] }] },
    { code: "import { argv } from 'node:process';" },
    { code: 'const { env } = settings;' },
  ],
  invalid: [
    fault('process.env.PORT;', 'process.env'),
    fault("process['env'].PORT;", 'process.env'),
    fault('process[`env`];', 'process.env'),
    fault('globalThis.process.env.PORT;', 'process.env'),
    fault('const { env } = process;', 'process.env'),
    fault("let env; ({ env } = process);", 'process.env'),
    fault("import { env } from 'node:process';", 'process.env'),
    fault("import { env as e } from 'process';", 'process.env'),
    fault('import.meta.env.VITE_API;', 'import.meta.env'),
    fault('const { env } = import.meta;', 'import.meta.env'),
    fault('process.env.PORT;', 'process.env', [{ names: ['process.env'], module: 'src/config/env.ts' }]),
  ],
});
