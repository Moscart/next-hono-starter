const config = {
  "*.{js,jsx,mjs,cjs}": ["eslint --fix --no-warn-ignored", "prettier --write"],
  "*.{ts,tsx,mts,cts}": [
    "eslint --fix --no-warn-ignored",
    "prettier --write",
    () => "tsc --noEmit",
  ],
  "*.{json,md,mdx,css,html,yml,yaml}": ["prettier --write"],
};

export default config;
