<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg">
    <img src="docs/banner-light.svg" alt="popquiz: three questions about the code you are about to push" width="100%">
  </picture>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-2b50d8?style=flat-square" alt="MIT license">
  <img src="https://img.shields.io/badge/dependencies-0-218a56?style=flat-square" alt="No dependencies">
  <img src="https://img.shields.io/badge/node-20%2B-2b50d8?style=flat-square" alt="Node 20 or newer">
  <img src="https://img.shields.io/badge/AI_inside-none-218a56?style=flat-square" alt="No AI inside">
</p>

<p align="center"><a href="#use-it">Use it</a> · <a href="#what-it-asks">What it asks</a> · <a href="#limits">Limits</a></p>

You are about to push code you may not have read. `popquiz` asks you three questions about it first.

<p align="center"><img src="docs/demo.svg" alt="popquiz hides a comparison operator and asks what happens exactly on the limit"></p>

No model writes the questions or marks the answers. They are computed from your diff, so they cannot be made up, cost nothing, and nothing leaves your machine.

```mermaid
flowchart LR
  A[git push] --> B[Read your diff]
  B --> C[Three questions]
  C --> D{Two right?}
  D -- yes --> E[Pushed]
  D -- no --> F[Read the diff again]
  F --> A
```

## Use it

Needs Node 20 or newer and git.

```sh
npx github:mturacode/popquiz              # quiz yourself now
npx github:mturacode/popquiz --md         # a quiz for the pull request, answers folded

npm i -g github:mturacode/popquiz
popquiz install                           # ask before every push in this repo
POPQUIZ=off git push                      # not today
popquiz uninstall
```

| Option | |
| --- | --- |
| `--base <ref>` | compare with this ref. By default: uncommitted work, otherwise your branch, otherwise the last commit |
| `-n <count>` | number of questions, 3 by default |
| `--pass <count>` | right answers needed. By default you may miss one |
| `--md`, `--json` | print instead of ask |

Exit code 0 means passed or nothing to ask, 1 means not passed, 2 means it could not run.

The push hook steps aside when there is no terminal, so CI, editors and agents are not blocked. It never replaces a hook you already have.

## What it asks

| | Question | For example |
| --- | --- | --- |
| 🎯 | **On the edge** | `total` is exactly 100. True or false? |
| 🚧 | **Guards** | When does this throw, or return early? |
| ⏪ | **Before** | This constant is 5 now. What was it? |
| 🌍 | **Reach** | Who else uses the function you changed? |
| 📦 | **New arrivals** | Which package did this add? |

It covers JavaScript, TypeScript, Python, Go, Rust, Java, Kotlin, C#, PHP and Ruby. Edge questions work everywhere; the others depend on the language. The same diff always gives the same quiz.

## Limits

- It checks whether you read the change. It does not check whether the change is right.
- It reads code with patterns, not a parser, so unusual formatting can hide a question.
- "Uses it" means the name appears in that file. A common name can match something unrelated.
- Changes to documents or styling get no questions, and you pass.
- You can always skip it. It is a nudge, not a gate.

## Development

```sh
npm test
```

MIT
