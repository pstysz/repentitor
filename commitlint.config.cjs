module.exports = {
  extends: ['@commitlint/config-conventional'],
  plugins: [
    {
      rules: {
        'body-max-lines': (parsed, _when, value) => {
          const lines = (parsed.body || '').split('\n').filter((l) => l.trim() !== '');
          return [lines.length <= value, `body must have at most ${value} lines`];
        },
        'header-max-length': (parsed, _when, value) => {
          const header = parsed.header || '';
          const dependabot = /^(build|ci)\(deps(-dev)?\): /.test(header);
          return [dependabot || header.length <= value, `header must not be longer than ${value} characters, current length is ${header.length}`];
        },
        'flow-scope-type': (parsed) => {
          const forbidden =
            (parsed.scope || '')
              .split(/[,/\\]/)
              .map((s) => s.trim())
              .includes('flow') && ['feat', 'fix', 'perf', 'revert'].includes(parsed.type);
          return [!forbidden, `the type ${parsed.type} is not allowed with the scope flow, use chore, docs, ci, test or refactor`];
        },
      },
    },
  ],
  rules: {
    'flow-scope-type': [2, 'always'],
    'header-max-length': [2, 'always', 72],
    'body-max-lines': [2, 'always', 5],
  },
};
