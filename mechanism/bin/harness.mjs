#!/usr/bin/env node
/**
 * agents-harness: the kit's command line (`lib/cli.mjs`). This entry first checks the Node it runs
 * on, in words any Node that runs ES modules reads, before anything else of the kit loads: an older
 * Node stops it with both versions named, never a stack trace (I1). When a refresh of the cache
 * stopped half way through moving it, the code that ran that refresh, kept in the cache's git
 * folder, puts it right first, before any of the kit's own code loads, part old, part new as it may
 * be (I4); but the help, which writes nothing, and the uninstall, which keeps such a cache, named,
 * when it cannot be put right yet (I20). Then the command runs.
 */
const NEED = 22; // package.json's engines; a kit test keeps the two equal.
const found = process.versions.node;
if (Number(found.split('.')[0]) < NEED) {
  console.error('The kit needs Node ' + NEED + ' or later; this is Node ' + found + '. Install a current Node (nodejs.org), then run it again.');
  process.exitCode = 1;
} else {
  const argv = process.argv.slice(2);
  const options = argv.indexOf('--') >= 0 ? argv.slice(0, argv.indexOf('--')) : argv;
  const helpOnly = argv.length === 0 || argv[0] === 'help' || options.indexOf('--help') >= 0 || options.indexOf('-h') >= 0;
  const root = new URL('../../', import.meta.url);
  Promise.all([import('node:fs'), import('node:url')])
    .then(function ([fs, url]) {
      const kept = new URL('.git/harness-settle/install.mjs', root);
      if (helpOnly || !fs.existsSync(new URL('.git/harness-move.json', root)) || !fs.existsSync(kept)) return null;
      return import(kept.href)
        .then(function (copy) {
          return copy.settleFirst(url.fileURLToPath(root));
        })
        .catch(function (stopped) {
          if (argv[0] !== 'uninstall') throw stopped;
          console.error(stopped && stopped.message ? stopped.message : String(stopped));
          return null;
        });
    })
    .then(
      function () {
        return import('../lib/cli.mjs').then(function (cli) {
          return cli.main(argv);
        });
      },
      function (stopped) {
        console.error(stopped && stopped.message ? stopped.message : String(stopped));
        process.exitCode = 1;
      },
    )
    .catch(function (failed) {
      // The kit's own code that cannot load, said in a line with its kind, never a stack trace (I20).
      console.error(failed && failed.message ? (failed.name && failed.name !== 'Error' ? failed.name + ': ' : '') + failed.message : String(failed));
      process.exitCode = 1;
    });
}
