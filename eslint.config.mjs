import firebaseSecurityRules from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'api/**/*', 'node_modules/**/*', 'server.js', 'server.cjs', 'server.bundle.mjs', 'server.standalone.js'],
  },
  firebaseSecurityRules.configs['flat/recommended'],
];
