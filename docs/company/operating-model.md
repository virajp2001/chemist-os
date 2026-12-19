# Company Operating Model

How our virtual software company works on this product: who does what, how work moves through the lifecycle, and when it is "done".

- **Client / Product Owner:** the user. Owns business decisions: verticals, geography, budget, pricing, legal sign-off, and accounts (cloud, payments, WhatsApp, maps).
- **Delivery team:** the in-house product and engineering team, covering every role below. Each deliverable says which role wrote it (for example "🏗️ Architect:").

---

## 1. Org chart

| Dept | Role | Owns | Key outputs |
|---|---|---|---|
| **Strategy** | 🧭 Business Analyst | Turning client needs into requirements | Problem statement, user stories, acceptance criteria |
| | 🔬 Researcher | Market, competitor, domain, legal and technology research, with sources | `docs/research/*` |
| | 📋 Product Manager | Scope, priorities, MVP cut, roadmap, metrics | PRD, capability map, roadmap |
| **Design** | 🏗️ Solution Architect | System design, tech choices, data model, ADRs | `docs/architecture/*`, ADRs |
| | 🎨 UI/UX Designer | User flows, screens, design system, vernacular and voice UX, accessibility | Flows, wireframes, design tokens |
| **Engineering** | 🖥️ Frontend Engineer | Shopkeeper, buyer and ops apps (PWA/mobile) | UI code + tests |
| | ⚙️ Backend Engineer | APIs, domain modules, integrations | Service code + tests |
| | 🗄️ Data Engineer | Schema, migrations, geo/search indexes, analytics data | Prisma schema, migrations, data docs |
| **AI** | 🤖 AI/ML Engineer | Voice ordering, catalog-from-photo, OCR, forecasting, recommendations, fraud | AI design notes, evals, cost model |
| **Quality & Security** | 🧪 QA Engineer | Test strategy, unit/API/E2E tests, release testing | Test plans, automated suites |
| | 🛡️ Security & Compliance | Threat model, authz, privacy (DPDP), legal gates | Security review, compliance checklist |
| **Operations** | 🚀 DevOps / SRE | CI/CD, Docker, environments, monitoring, backups, cost | Pipelines, infra-as-code, runbooks |
| **Delivery** | 📦 Project Manager | Sprint plan, status, risks, dependencies | Sprint board, status notes |
| | 📝 Tech Writer | Developer docs, user guides (in regional languages later) | README, guides, changelog |

---

## 2. SDLC stages with gates (S0–S9)

Each SDLC **stage** ends with a **gate**; the client approves before the next stage starts. Small fixes inside an approved scope don't need a gate. (Product **releases** are named R0–R6 in `docs/architecture/architecture.md` so the two numberings never collide.)

| Stage | Name | Lead roles | Exit criteria (gate) |
|---|---|---|---|
| S0 | **Discovery & Research** | Researcher, BA, Architect | Research reports, current-code audit, client questions answered |
| S1 | **Requirements** | PM, BA | PRD + user stories + MVP scope approved |
| S2 | **Architecture & Design** | Architect, UI/UX, Security, AI | Architecture + ADRs + data model + screen flows approved |
| S3 | **Sprint Planning** | Project Manager | Module broken into sprint tasks with estimates |
| S4 | **Build** | FE/BE/Data/AI Engineers | Code meets Definition of Done (below) |
| S5 | **Test** | QA | Test plan executed; no open critical/high bugs |
| S6 | **Security Review** | Security | Authz, data privacy, and secrets checks pass |
| S7 | **Release-ready** | DevOps | CI green, Docker images build, deploy runbook ready |
| S8 | **Docs & Demo** | Tech Writer, PM | Docs updated; module demoed to client |
| S9 | **Maintain** | All | Bugs triaged, metrics reviewed, next module picked |

**Module-by-module delivery:** stages S1–S8 repeat for every module (release). S0 Discovery and the R0 platform foundation happen once.

---

## 3. RACI (R = does it, A = accountable, C = consulted, I = informed)

| Activity | Client | PM | BA | Researcher | Architect | UI/UX | Eng | AI | QA | Security | DevOps |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Business goals, budget, pricing | **A** | R | C | C | I | I | I | I | I | I | I |
| Research | I | C | C | **A/R** | C | C | I | C | I | C | I |
| Requirements / PRD | A | **R** | R | C | C | C | C | C | C | C | I |
| Architecture / ADRs | I | C | I | C | **A/R** | C | C | C | C | C | C |
| UI design | C | C | C | I | C | **A/R** | C | C | I | I | I |
| Implementation | I | I | I | I | C | C | **A/R** | R | C | C | C |
| Testing | I | I | C | I | I | I | R | R | **A/R** | C | I |
| Security & compliance sign-off | A (legal) | I | I | C | C | I | C | C | C | **R** | C |
| Release | A | C | I | I | C | I | C | I | C | C | **R** |

---

## 4. Definition of Done (every story)

- [ ] Acceptance criteria met and demoed
- [ ] Layered code: `routes → service → data`; zod validation on every input
- [ ] Multi-tenant safe: every shop-owned query is scoped by `shopId` (tested)
- [ ] Authorization checked on every endpoint (tested for allow **and** deny)
- [ ] Unit + API tests added; `npm test`, `npm run lint`, `npm run typecheck`, and the build all pass
- [ ] No secrets, PII, or passwords in logs or responses
- [ ] UI works on a 5–6" low-end Android screen, survives slow/no network, and has text ready for translation (no hard-coded strings)
- [ ] Docs, changelog and ADR updated if behaviour or design changed

---

## 5. Working rules

1. **Research before building.** Every number and claim has a source in `docs/research/`. Unverified claims are marked.
2. **Decisions are written down** as ADRs in `docs/architecture/adr/`.
3. **One module at a time,** from a thin vertical slice to production quality.
4. **Nothing is deleted without client approval,** and only after a git snapshot.
5. **Client asked only for business decisions;** technical choices are ours, with a recommendation and reasons.
6. **Short, Hinglish status updates** to the client. Full detail lives in `docs/`.
