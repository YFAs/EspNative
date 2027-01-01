# Documentation maintenance

This manual is part of the ESP Native project. Update it whenever a user-visible behavior, setting, command, compatibility baseline, or security boundary changes.

## Source-of-truth order

When documents disagree, use this order:

1. Current source code for runtime behavior.
2. Current `package.json` for contributed commands, extension metadata, and setting schemas.
3. Current test output and reproducible hardware/build evidence.
4. This documentation.
5. Old conversation logs or historical notes.

A previous test may describe an earlier implementation. Do not copy a historical behavior into current documentation without checking the current source.

## Change checklist

When adding or changing a command:

- Update `package.json` command contributions.
- Update command registration and implementation.
- Update the relevant user-guide page.
- Update the README command table and docs index if needed.
- Add troubleshooting guidance for new failure modes.

When adding or changing a setting:

- Update the package schema and defaults.
- Update `docs/configuration/settings.md`.
- Update the relevant configuration guide.
- Check the setting's scope and default behavior in VS Code.

When changing ESP-IDF support:

- Update version validation.
- Update tool installer arguments.
- Update Python and dependency constraints.
- Verify compiler/tool paths.
- Update supported targets and API guidance in AI prompt files.
- Run Doctor and representative builds.

When changing process or security behavior:

- Update the security model.
- Distinguish input validation from real isolation.
- Document cancellation and cleanup limits.
- Add a troubleshooting entry for expected failures.

## Evidence labels

Use exact labels in release notes and docs. “Build verified” requires an actual successful build. “Hardware tested” requires the named physical board. A source-level inspection does not prove runtime behavior.

## Links and consistency

Use relative Markdown links so the documentation works from a local repository checkout. Before releasing, check all links and ensure every referenced page exists. Avoid external links unless they point to maintained official specifications or documentation.

## Language

The primary documentation language is Turkish for this package. Keep code identifiers, setting names, command IDs, API names, and standard technical terms unchanged. If an English translation is added later, keep both language trees synchronized.
