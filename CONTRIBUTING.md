# Contributing

Thanks for helping. Issues and pull requests are welcome, in English or Portuguese.

## Setup

```sh
npm install
npm run check     # types, unit tests, build
```

Node.js 22.18 or newer is needed to build and test. The plugin itself has no
runtime dependencies: `dist/index.cjs` is a single bundle.

To try your checkout in Hyper:

```sh
npm run build
npm run link      # registers the checkout as a local plugin
```

Restart Hyper after each rebuild.

## Tests

- `npm test` runs the unit tests: the protocol, the block tracker, the
  markdown renderer, the bridge and the controller against a scripted agent,
  and the shell hooks in real zsh and bash.
- `npm run e2e` starts a real terminal (Chatty or Hyper) with a throwaway
  config and drives it through the DevTools protocol. It finds an installed
  one; `TERMINAL_APP` points to another executable, and `E2E_BUILTIN=1` tests
  the plugin Chatty ships with instead of your checkout.
- `node scripts/tutorial-shots.mjs` regenerates the tutorial screenshots.

A change in behavior comes with a test. A bug fix comes with the test that
would have caught it.

## Conventions

- Every text the user sees goes through `src/shared/i18n.ts`, in English and
  Portuguese. The READMEs and the tutorial exist in both languages and change
  together.
- Nothing is written to the user's shell startup files, and nothing typed or
  printed in the terminal leaves the machine unless the user sends it.
- Commit subjects follow [Conventional Commits](https://www.conventionalcommits.org/).

## Releases

Maintainers bump `version` in `package.json` and `src/version.ts`, update
`CHANGELOG.md`, and push a tag `vX.Y.Z`. The release workflow does the rest.
