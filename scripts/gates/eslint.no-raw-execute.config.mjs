// Flat config: ban raw `*.execute(...)` / `*.executeScript(...)` outside the Relate client wrapper.
import tsParser from "@typescript-eslint/parser";

const MSG = "Raw execute is banned; go through apps/web/src/worker/relateClient.ts.";
const banned = ["execute", "executeScript"].flatMap((name) => [
  { selector: `CallExpression[callee.type='MemberExpression'][callee.property.name='${name}']`, message: MSG },
  { selector: `CallExpression[callee.type='MemberExpression'][callee.property.value='${name}']`, message: MSG },
]);

export default [
  {
    files: ["apps/web/src/**/*.{ts,tsx}", "apps/web/scripts/**/*.ts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: { "no-restricted-syntax": ["error", ...banned] },
  },
  {
    files: ["apps/web/src/worker/relateClient.ts"],
    rules: { "no-restricted-syntax": "off" },
  },
];
