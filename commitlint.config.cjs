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
      },
    },
  ],
  rules: {
    'header-max-length': [2, 'always', 72],
    'body-max-lines': [2, 'always', 5],
  },
};
