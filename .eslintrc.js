module.exports = {
  root: true,
  ignorePatterns: ['**/*'],
  plugins: ['@nx'],
  parserOptions: {
    project: ['./tsconfig.base.json'],
  },
  overrides: [
    {
      files: ['*.ts', '*.tsx', '*.js', '*.jsx'],
      rules: {
        '@typescript-eslint/no-floating-promises': 'error',
        '@typescript-eslint/no-unused-vars': [
          'error',
          {
            destructuredArrayIgnorePattern: '^_',
          },
        ],
        '@nx/enforce-module-boundaries': [
          'error',
          {
            enforceBuildableLibDependency: true,
            allow: [],
            depConstraints: [
              {
                sourceTag: '*',
                onlyDependOnLibsWithTags: ['*'],
              },
            ],
          },
        ],
      },
    },
    {
      files: ['*.ts', '*.tsx'],
      extends: ['plugin:@nx/typescript'],
      rules: {},
    },
    {
      files: ['*.js', '*.jsx'],
      extends: ['plugin:@nx/javascript'],
      rules: {},
    },
    {
      files: '*.json',
      parser: 'jsonc-eslint-parser',
      rules: {
        // This reads source files, so it can't see peer dependencies or types.
        // `npm run test:dependencies` checks the built packages instead.
        '@nx/dependency-checks': [
          'error',
          {
            checkMissingDependencies: false,
            checkObsoleteDependencies: false,
            ignoredDependencies: [
              ...Object.keys(require('./package.json').devDependencies),
            ],
          },
        ],
      },
    },
    // Keep this after the Nx language presets, which disable curly.
    {
      files: ['*.ts', '*.tsx', '*.js', '*.jsx'],
      rules: {
        curly: ['error', 'all'],
      },
    },
  ],
};
