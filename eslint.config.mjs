import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "apps/claude-code/.claude-plugin/types/",
      "apps/vscode/dist/",
      "apps/vscode/.vscode-test/",
    ],
  },
  tseslint.configs.recommended,
  {
    // The sync engine runs and is tested without VS Code.
    files: ["apps/vscode/src/sync/**"],
    rules: { "no-restricted-imports": ["error", { paths: ["vscode"] }] },
  },
);
