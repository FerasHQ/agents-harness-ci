/**
 * agents-harness's own ESLint rules. Written by the kit into `.harness/enforce/plugin.mjs` and
 * switched on by `.harness/enforce/eslint.mjs`, which the project's `eslint.config.mjs` loads;
 * the kit's update rewrites both. A rule gets its own name, not a core rule's options, so a
 * project's own config cannot drop it by setting that core rule again.
 *
 * - `env-access`: the environment is read in one module only (the pack names it). Reports
 *   `process.env`, `globalThis.process.env`, `const { env } = process`, an `env` imported from
 *   `node:process`, and `import.meta.env`, whichever the options name.
 */

const NAMES = ['process.env', 'import.meta.env'];

/** The property a member expression reads, when it can be known without running the code. */
const propertyOf = (node) => {
  if (!node.computed) return node.property.type === 'Identifier' ? node.property.name : null;
  if (node.property.type === 'Literal') return String(node.property.value);
  if (node.property.type === 'TemplateLiteral' && node.property.expressions.length === 0) return node.property.quasis[0].value.cooked;
  return null;
};

const isProcess = (node) =>
  (node.type === 'Identifier' && node.name === 'process') ||
  (node.type === 'MemberExpression' && node.object.type === 'Identifier' && node.object.name === 'globalThis' && propertyOf(node) === 'process');

const isImportMeta = (node) => node.type === 'MetaProperty' && node.meta.name === 'import' && node.property.name === 'meta';

const takesEnv = (pattern) =>
  pattern.type === 'ObjectPattern' &&
  pattern.properties.some((p) => p.type === 'Property' && ((p.key.type === 'Identifier' && !p.computed && p.key.name === 'env') || (p.key.type === 'Literal' && p.key.value === 'env')));

const envAccess = {
  meta: {
    type: 'problem',
    docs: { description: 'The environment is read in one module only, the one the pack names.' },
    schema: [
      {
        type: 'object',
        properties: {
          names: { type: 'array', items: { enum: NAMES }, uniqueItems: true, minItems: 1 },
          module: { type: 'string' },
        },
        additionalProperties: false,
      },
    ],
    messages: { env: '{{name}} is read only in {{module}}: import the checked config from there.' },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const names = new Set(options.names ?? NAMES);
    const module = options.module ?? 'the config module';
    const report = (node, name) => context.report({ node, messageId: 'env', data: { name, module } });
    return {
      MemberExpression(node) {
        if (propertyOf(node) !== 'env') return;
        if (names.has('process.env') && isProcess(node.object)) report(node, 'process.env');
        else if (names.has('import.meta.env') && isImportMeta(node.object)) report(node, 'import.meta.env');
      },
      VariableDeclarator(node) {
        if (!node.init || !takesEnv(node.id)) return;
        if (names.has('process.env') && isProcess(node.init)) report(node, 'process.env');
        else if (names.has('import.meta.env') && isImportMeta(node.init)) report(node, 'import.meta.env');
      },
      AssignmentExpression(node) {
        if (!takesEnv(node.left)) return;
        if (names.has('process.env') && isProcess(node.right)) report(node, 'process.env');
        else if (names.has('import.meta.env') && isImportMeta(node.right)) report(node, 'import.meta.env');
      },
      ImportDeclaration(node) {
        if (!names.has('process.env') || !['process', 'node:process'].includes(node.source.value)) return;
        for (const spec of node.specifiers) {
          const imported = spec.type === 'ImportSpecifier' ? (spec.imported.name ?? spec.imported.value) : null;
          if (imported === 'env') report(spec, 'process.env');
        }
      },
    };
  },
};

export default {
  meta: { name: 'agents-harness', version: '1' },
  rules: { 'env-access': envAccess },
};
