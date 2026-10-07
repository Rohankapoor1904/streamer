module.exports = {
  root: true,
  extends: [
    '@react-native',
    'plugin:react-hooks/recommended',
    'plugin:security/recommended-legacy',
  ],
  plugins: ['react', 'react-hooks', 'security'],
  env: {
    es2022: true,
  },
  globals: {
    globalThis: 'readonly',
    TextEncoder: 'readonly',
    TextDecoder: 'readonly',
  },
  overrides: [
    {
      files: ['__tests__/**/*.js', '**/*.test.js'],
      env: { jest: true, node: true },
      rules: {
        // Tests intentionally read gateway/extension source via eval to assert constants.
        'no-eval': 'off',
      },
    },
  ],
  rules: {
    'no-console': ['warn', { allow: ['warn', 'error'] }],
    'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'warn',
    'prettier/prettier': 'off',
    'security/detect-object-injection': 'off', // Too many false positives
    'security/detect-non-literal-regexp': 'warn',
    'security/detect-unsafe-regex': 'error',
  },
};
