# 0003: Route all model calls through a provider abstraction

- **Status:** Accepted
- **Date:** 2026-08-26

## Context

Daily chat, memory extraction, titles, and deeper reflection have different cost, latency, and reasoning needs. Provider availability and model names also change. Direct provider calls from route handlers would spread credentials, error formats, retry rules, and vendor assumptions through the codebase.

## Decision

All language-model generation goes through the shared types and router in `src/lib/server/ai`. Providers implement the same interface and return normalized content, model, provider, token, latency, and streaming data. Task routing selects defaults; explicit user choice and configured availability may alter the selected provider. Fallback occurs only for errors classified as retryable.

DeepSeek and Claude are required product providers. Groq and Kiwi are supported extensions behind the same boundary.

## Consequences

- Routes and domain services remain vendor-neutral.
- Provider credentials remain server-only.
- Adding a provider requires an adapter, normalized errors/streaming, availability configuration, and tests.
- Provider-specific features should not leak into the common contract without a deliberate interface change.
- Routing and fallback behavior are independently testable.
