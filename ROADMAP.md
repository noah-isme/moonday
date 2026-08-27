# MOONDAY Roadmap

**Status:** Forward-looking; priorities may change after private use  
**Implemented history:** See [docs/product-backlog.md](docs/product-backlog.md)

The existing backlog records P0–P10 as complete. This roadmap starts from the current product rather than repeating completed work.

## Now — reliability and trust hardening

- Run the complete check, lint, unit, database, Playwright, and visual-regression suite on a clean environment.
- Reconcile duplicate migration locations and document one authoritative migration workflow.
- Verify encryption-key setup, rotation expectations, and behavior when encryption is disabled.
- Audit transient image, URL, transcript, and speech data for explicit retention and deletion guarantees.
- Add observable provider reliability metrics without recording private prompt content.
- Review error paths so every API returns consistent structured errors and accessible UI recovery.

**Exit signal:** a new private installation can be set up from the README, survives provider and database failures cleanly, and passes all automated gates.

## Next — private beta quality

- Improve memory-quality evaluation: false-save rate, missed durable facts, retrieval relevance, and user corrections.
- Add export/backup and restore for user-owned conversations, memories, moods, and reflections.
- Add a privacy dashboard that explains encryption, external providers, transient attachments, and deletion scope.
- Calibrate daily/weekly reflection usefulness using explicit feedback rather than engagement.
- Improve browser and language coverage for voice, including graceful local-TTS fallback.
- Establish performance budgets for initial load, chat streaming, local embedding startup, and long histories.

**Exit signal:** the owner can trust, inspect, back up, restore, and evaluate the companion over several weeks of real use.

## Later — deployable private access

- Add authentication, session security, CSRF review, and per-user data isolation before any public exposure.
- Add deployment documentation, health checks, backups, restore drills, and secret management.
- Decide whether encrypted search, managed pgvector, and local-first/offline behavior are needed.
- Evaluate a Tauri desktop shell only after the web experience is stable.
- Explore lower-latency speech and wake-word experiments only with explicit, local privacy controls.

**Exit signal:** MOONDAY can be remotely accessed without weakening the privacy guarantees of the local version.

## Explicitly not planned for this roadmap

- Therapy, diagnosis, medical recommendations, or crisis-treatment workflows.
- Public characters, followers, social feeds, or a creator marketplace.
- Passive account monitoring, feed scraping, automated posting, or autonomous external actions.
- Training models on private conversations without explicit opt-in.
- Engagement optimization that encourages dependency.

## Prioritization rule

Trust and conversation quality outrank new modalities. A feature that adds memory, external data, proactivity, or autonomy must define consent, retention, deletion, failure behavior, and a measurable user benefit before implementation.
