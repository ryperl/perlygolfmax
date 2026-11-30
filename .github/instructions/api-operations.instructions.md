---
applyTo: "api/**,infra/**,.github/workflows/**,docs/operations.md"
paths:
  - "api/**"
  - "infra/**"
  - ".github/workflows/**"
  - "docs/operations.md"
---

# API hosting and operations

These rules load only for matching files. The repository-wide rules in
`.github/copilot-instructions.md` always apply as well.

- Azure Functions rejects HTTP routes starting with `admin` or `runtime`,
  including `administration`. Use `organizer` for management routes and verify
  their actual authentication responses before frontend publication; indexed
  deployment metadata alone does not prove a route is reachable.
- Keep the Functions host request ceiling at 12288 bytes for the existing
  12 KiB setup/game/purse transports; ordinary handlers retain 4 KiB limits.
  Verify the host setting during production preparation, not just handler tests.
