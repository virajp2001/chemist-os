# chemist-os

A village-first, hyperlocal platform for India's retail chemists (medical stores), delivered as a service.

- **Chemist app:** offline-first shop software: medicine catalog, batch/expiry stock, GST billing with MRP rules, udhaar khata, distributor purchases, Schedule H1/X/NDPS registers, prescriptions.
- **Patient app:** find which verified chemist nearby has a medicine and reserve it for pickup (pay at the counter).
- **Ops console:** chemist verification, catalog curation, compliance rules.

The licensed chemist is always the seller of record; the platform is the software and the discovery layer.

## Status

Discovery and architecture are done (proposed, awaiting sign-off). The new platform has not been scaffolded yet.

| Folder | What it is |
|---|---|
| [`docs/`](docs/) | Research, architecture and ADRs, code audit, operating model, open questions |
| [`legacy/`](legacy/) | The earlier single-shop pharmacy app, kept as reference while its logic is ported. Not part of the new build. |

Start with [docs/architecture/architecture.md](docs/architecture/architecture.md); its section K overrides earlier sections where they conflict.

## Roadmap

| Release | Goal |
|---|---|
| R0 Foundation | Monorepo, CI, phone-OTP identity, shop + licence, multi-tenancy, offline sync, medicine catalog seed |
| R1 Dawa Counter | Purchase entry, batch stock, expiry alerts, udhaar, offline billing, returns, H1 register |
| R2 Compliance & Purchase | Distributor bill import, payables, expiry returns, X/NDPS ledgers, recalls, GST reports |
| R3 Dawa Khojo | Patient availability search and reserve-and-pickup |
| R4–R6 | Refills, district scale, gated delivery, ecosystem integrations |
