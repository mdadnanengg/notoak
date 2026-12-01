import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["apps/claude-code/.claude-plugin/types/"] },
  tseslint.configs.recommended,
);
