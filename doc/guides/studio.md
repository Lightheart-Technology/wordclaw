# WordClaw Studio

Studio turns one field of a published WordClaw item into a versioned, shareable
text document. It uses deterministic templates. It does not call an AI provider
or incur external costs. This guide describes new implementation work, not
evidence of availability in earlier releases.

## Setup

Run `npm run db:migrate` to apply migration 0037. Existing domains have no
subscription by default. Studio requires an authenticated domain administrator.
Use a domain-bound admin API key or the supervisor session with the selected
domain. Anonymous development access is disabled for these endpoints.

Use the versioned REST prefix `/api/v1/studio`. Existing APIs are unchanged.
Clients should send JSON, treat sequence cursors as opaque strings and use
the current revision for optimistic concurrency. Incompatible changes require
a new major URL. Additional response fields can appear within v1.

A platform supervisor selects a domain and sends `PUT /subscription` with
a UTC expiry and non-negative integer euro cents. A domain administrator
cannot increase their own allowance. Example for a test tenant only:

```json
{"tier":"plus","expiresAt":"2030-01-01T00:00:00Z","monthlyBudgetCents":5000,"renderCents":25}
```

Standard permits writes and rendering. Plus adds sync and sharing. No billing,
payment or renewal runs automatically. Every successful render consumes the
configured amount from the current UTC calendar month. Changing plans retains
spend for the month. Manual imports do not count as renders. This limit only
applies to Studio. View usage on the supervisor dashboard or via `GET /usage`.
After expiry, access to usage, history and export remains available.

## Produce a document

Post each line below separately to `POST /revisions`. Use lowercase slugs,
digits, underscores and hyphens, beginning with a letter or digit. The first
version requires `expectedVersion: 0`. Use the latest version for updates.

```json
{"slug":"north","expectedVersion":0,"resource":{"kind":"brand","body":{"name":"North","locale":"en","tone":"direct","required":["North"],"forbidden":["guaranteed"],"maxSentenceWords":25}}}
{"slug":"brief","expectedVersion":0,"resource":{"kind":"prompt","body":{"template":"{{brand}} · {{title}}\n{{text}}"}}}
{"slug":"news","expectedVersion":0,"resource":{"kind":"preset","body":{"brand":"north","prompt":"brief","tags":["news"],"maxChars":1600}}}
```

A prompt must contain the text placeholder. It may also include brand, title,
tone and locale. Insertions are literal. A preset selects the latest profile
and prompt at render time. Supply a real published item ID, current version
and top-level string field to `POST /render`:

```json
{"slug":"update","expectedVersion":0,"preset":"news","source":{"itemId":42,"version":1,"field":"summary"},"title":"Weekly update","locale":"en","tone":"direct"}
```

The service checks the requested locale and tone against the profile and
applies case-insensitive required and forbidden phrases to title and text.
Sentence length uses whitespace-separated words and punctuation boundaries.
These are explicit rules. They cannot detect the actual language or infer
the tone of arbitrary text. A rejected render consumes no budget.

Each rendered revision records source item, field, version, SHA-256 digests,
template engine and the three configuration revisions. Inspect them with
`GET /history/document/update`. Use the same route with brand, prompt or
preset and the relevant slug. Pages contain up to 50 descending versions.
Pass `?before=VERSION` to continue.

Separately, new form draft and AI review audit records include intake, schema,
instruction, retrieved fragment and output fingerprints alongside provider
metadata. The requested model and the model reported by the provider may differ.
An absent reported model means the underlying model snapshot is unknown.
Past events are unchanged.

## Export and synchronize

`GET /export?tag=news` returns the latest Studio documents matching a tag as
JSON. Omit the tag for all documents. Follow `?after=SLUG` with the returned
next value, retaining the tag filter. Stop on null. The export excludes raw
CMS items, account data and private credentials.

Pull changes using `GET /sync?after=0`. Save the returned next cursor only
after applying each page. The feed contains every document revision, including
manual imports and generated versions. Push a JSON array to `POST /sync`:

```json
[{"slug":"imported","expectedVersion":0,"resource":{"kind":"document","body":{"title":"First import","text":"Example","tags":["news"],"locale":"en"}}}]
```

Batches of up to 50 changes share a transaction and the server request size
limit. A stale version triggers HTTP 409 and rolls back the batch. Fetch
history, reconcile and submit again. Use the pull cursor to detect changes
from other writers. The client runs the synchronization loop. No third-party
connection or automatic conflict resolution is enabled. Manually submitted
documents carry no generated origin and do not pass through the brand rules.

## Sharing and retention

Configure a separate, random `STUDIO_DELIVERY_SECRET` of at least 32 bytes on
all servers to enable delivery. Use HTTPS. An administrator may explicitly
share a Studio document with `POST /share` and a body such as
`{"slug":"update","version":1}`. Only share material cleared for the recipient.
Anyone holding the returned path can read that revision for up to 15 minutes.
Keep the URL fragment intact. The browser sends the token in an Authorization
header. A new revision, expiry, tier downgrade or root secret replacement
invalidates access. A separate delivery signing key is derived each UTC day.
The operator manages the root secret and external provider keys independently.

Automatic retention is off by default. Set `STUDIO_AUDIT_RETENTION_DAYS` to
an integer from 1 to 3650 only after approving a retention period. The runtime
prunes at most 1,000 expired Studio audit events at startup and once per hour
across domains. Document revisions and other audit data are kept.

## Verification

Run the backend and UI builds and tests with an isolated PostgreSQL database
and pgvector. The Studio integration tests create temporary domains and verify
access, spend, concurrent writes, sync rollback, link revocation and retention.
Use `npm test -- src/__tests__/studio.test.ts src/services/studio.test.ts`
for a targeted run and `npm run test:ui` for the dashboard.
