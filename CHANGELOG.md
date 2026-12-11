# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-11

### Added

- Rabbit Air purifiers on the local network (encrypted UDP protocol, port 9009, with the access token of the
  app): MinusA2 second generation, A3 and BioGS 2.0, up to three purifiers.
- One Gladys device per purifier, keyed on its MAC address: power, mode (auto, manual, pollen on the MinusA2),
  fan speed, pollution level (the air quality light), PM2.5 and PM10, odor level, light sensor, filter life,
  filter to replace, pre-filter to clean, ionizer, child lock and indicator lights, depending on the model.
- Read every 30 s by default (10 s to 2 min), only the changes sent to Gladys.
- Scene trigger "Purifier maintenance needed": filter to replace, pre-filter to clean or a fault, once per
  item with a ready-made message, re-armed when done.
- Scene action "Boost the purifier": turbo for a while, then back to the previous mode and speed (or off).
- Dashboard widget: air quality on the Rabbit Air scale, mode and speed, filter, boost and one-tap Auto and
  Silent; every button can be hidden.
- "Check the purifiers" button in the configuration, with the reason for each purifier that does not answer.
- Documentation in English, French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-rabbit-air/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-rabbit-air/releases/tag/v1.0.0
