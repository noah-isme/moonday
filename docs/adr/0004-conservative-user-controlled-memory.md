# 0004: Make memory conservative, relevant, and user-controlled

- **Status:** Accepted
- **Date:** 2026-08-26

## Context

Long-term context is central to MOONDAY's value and its largest privacy risk. Saving everything creates noise, surprises the user, and can expose sensitive details in later conversations. Never remembering anything reduces the product to a generic chatbot.

## Decision

Memory extraction is opt-out globally and controllable per conversation and message. Store only explicit remember requests, stable preferences, reusable goals/project context, recurring patterns, or similarly durable information. Reject secrets, credentials, precise private locations, medical claims, transient small talk, and unnecessary data about other people.

Retrieval combines semantic relevance with importance, recency, and privacy filters, then injects only a small set of snippets. Sensitive memories are not automatically included in ordinary chat. Users can see, edit, delete, clear, or prevent memories. Shared media and fetched content remain transient unless the user explicitly saves a distilled memory.

## Consequences

- Memory precision and user trust take priority over recall volume.
- Extraction and retrieval require dedicated unit and integration tests.
- UI must explain when memory is used and what deletion or disabling changes.
- New ingestion modes must define retention and consent before shipping.
- Any move toward implicit sensitive-memory recall requires a superseding ADR and privacy review.
