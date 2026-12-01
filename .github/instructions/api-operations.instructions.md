---
applyTo: "api/**,infra/**,.github/workflows/**,docs/operations.md"
paths:
  - "api/**"
  - "infra/**"
  - ".github/workflows/**"
  - "docs/operations.md"
---

# API hosting and operations

- Azure Functions rejects HTTP routes that start with `admin` or `runtime`,
  including `administration`. Use `organizer` for management routes.
- Before the frontend relies on a route, verify its actual authentication
  responses. Indexed deployment metadata alone does not prove a route is
  reachable.
- Keep the Functions host request ceiling at 12288 bytes, for the 12 KiB staged
  setup, game and purse transports. Ordinary handlers keep their 4 KiB limits.
- Verify the host setting during production preparation, not only in handler
  tests.
