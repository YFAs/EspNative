# Documentation maintenance

Documentation is part of the ESP Native implementation contract. Update it whenever a command, setting, project backend, supported target, environment requirement, UI view, security boundary, or user-visible behavior changes.

## Source-of-truth order

When documents disagree, use this order:

1. Current source code for runtime behavior.
2. Current package.json and package localization files for commands, settings, defaults, and UI contributions.
3. Current tests and reproducible build/device evidence.
4. Current documentation.
5. Historical release notes, old conversation logs, or planning documents.

A source-level implementation does not prove a successful build or hardware behavior. Historical test results must not be presented as current guarantees.

## Backend distinction

Keep the two project backends separate in all documentation:

| Concern | ESP-IDF | ESP-HAL |
|---|---|---|
| Language | C / C++ | Rust |
| Runtime | FreeRTOS | Bare-metal or Embassy async |
| Build | idf.py / CMake / Ninja | Cargo |
| Flash | idf.py | espflash |
| Monitor | ESP-IDF monitor manager | espflash in an external VS Code terminal |
| Clean | idf.py fullclean | cargo clean |
| Environment | IDF checkout, tools, Python venv | rustup, Cargo, espup, target tools |

The current Component Marketplace manages ESP-IDF components. It is not a Cargo crate registry or Cargo dependency manager.

## Command changes

When adding or changing a command:
- update package.json command contributions;
- update the registration and implementation;
- preserve framework-specific routing;
- update the relevant user-guide page;
- update README.md and docs/index.md when the public workflow changes;
- add troubleshooting guidance for new failure modes;
- add localization strings where the command title or UI text requires them.

## Setting changes

When changing a setting:
- update the package schema, default, enum, and validation;
- update docs/configuration/settings.md;
- update the relevant setup/build guide;
- verify the setting scope and whether it is written at user or workspace level;
- verify how empty and omitted values behave.

## ESP-IDF compatibility changes

When changing the supported IDF baseline, review:
- version parsing and exact-version validation;
- tools installer arguments and package names;
- Python version and constraints;
- compiler/tool paths;
- exported environment variables;
- Doctor checks;
- CMake/Ninja behavior;
- ESP-IDF AI prompt and examples;
- requirements, installation, and troubleshooting pages.

## Rust ESP-HAL changes

When changing Rust support, review:
- supported chip target triples and toolchain selection;
- rustup/espup prerequisites;
- missing-tool detection and install confirmation behavior;
- esp-generate options and generated project metadata;
- Cargo build output/ELF resolution;
- number and type of Cargo targets supported;
- espflash flash/monitor arguments and port lifecycle;
- Rust Analyzer project settings;
- Rust Doctor checks;
- Rust prompt, examples, and troubleshooting pages.

Do not document a tool as automatically installed if the implementation only checks for it or asks for confirmation.

## UI and localization

The repository's Markdown guides are maintained in English to provide one canonical documentation set. The extension UI has English and Turkish package-localized command labels. The internal UI language setting also supports en, tr, and system where the localization helper is used.

Do not claim that the espNative.language setting changes package contribution titles unless the package localization mechanism does so. Keep package.nls.json, package.nls.tr.json, and internal translations aligned when changing user-facing text.

When adding a TreeView:
- document its purpose and navigation behavior;
- explain refresh behavior;
- state what the view intentionally does not do;
- document visible/hide rules if relevant;
- update the README and docs index.

## Security and reliability claims

Distinguish input validation and shell:false process invocation from operating-system isolation. ESP Native is not a sandbox. Explain child-process permissions, cancellation limits, serial-port exclusivity, and Marketplace integrity checks accurately.

Hash verification proves that downloaded files match the pinned repository objects; it is not a publisher signature or an audit that code is safe.

## Evidence labels

Use precise claims:
- **Implemented:** source code contains the feature.
- **Build verified:** a reproducible build completed successfully.
- **API checked:** the relevant API was checked against the selected framework/crate version.
- **Hardware tested:** the firmware ran on the named physical board.
- **Partially verified:** implementation exists but coverage is limited.
- **Not verified:** no corresponding test/evidence exists.

Do not describe static source inspection as build verification.

## Markdown and link checks

- Use relative links for repository-local pages.
- Check that every linked file exists after adding or renaming documents.
- Prefer headings that explain the task rather than generic marketing language.
- Keep command names, setting IDs, APIs, and executable names exact.
- Use fenced code examples that can be copied safely.
- Do not include real usernames, access tokens, Wi-Fi credentials, private keys, or machine-specific secrets.

## Documentation review checklist

Before merging a documentation change:
- [ ] README and docs index describe the current backends.
- [ ] Every command title matches package localization metadata.
- [ ] Every setting matches package.json.
- [ ] ESP-IDF and ESP-HAL setup/build/flash/monitor routes are not mixed.
- [ ] Tool installation behavior and confirmation steps are accurate.
- [ ] Supported chips and backend limits are explicit.
- [ ] Troubleshooting links resolve.
- [ ] AI prompts match the selected framework.
- [ ] Security and verification claims are precise.
- [ ] No removed or planned feature is described as current functionality.
