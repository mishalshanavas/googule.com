# Architecture

Amplify Gen 3 hosts the Next.js static export and a Node.js server. The server handles profile requests, serves the search and editor pages, and renders link previews for supported crawlers. Public profile responses have a 60-second shared cache lifetime. The development server uses an in-memory store on the same origin as the web app.

The `GooguleProfiles` DynamoDB table uses a single string partition key. Profile items use the normalized name and hold the public fields, edit-token digest, version, and moderation state. Prefixed items hold ID mappings, hourly counters, and report deduplication records. The report transaction records one reporter per name and updates the name's visibility, including for names without a saved profile. Profile changes use conditional writes. Uploads are owner-bound private staging objects. The API checks and re-encodes WebP on attachment, and the photo API serves the sanitized image after operator approval.

Debates use `#debate:` keys in the same table. A conditional reservation serializes retries of a verified submission. Only validated OpenAI output is published. The stored millisecond deadline starts at publication, and the API checks it even while DynamoDB TTL cleanup is pending. Public reads omit the creator credential and use `no-store`. The creator's browser holds the credential for ending a debate. [DynamoDB expired-item handling](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ttl-expired-items.html)

A DynamoDB transaction publishes the argument and updates the shared `#debate-index` by normalized topic. A revision check protects concurrent updates. Searches and share links check the current publication for each topic. Page two uses a separate reservation and cannot replace the active debate. Direct profile links bypass debate matching. Exact debate topics reuse the argument immediately. Color questions use local typo matching. For other rewordings, OpenAI selects among up to 40 candidate topics in one request. The classifier can reuse the saved argument and does not generate a new one. Ordinary searches without saved content fetch links from Tavily, Wikipedia and Wiktionary. The API applies the existing site-wide Tavily quota before calling the provider. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

- `apps/web` contains static pages, search results, and the shared profile editor.
- `apps/api` contains the API, local server, stores, and Amplify entry point.
- `packages/shared` contains contracts, normalization, and validation.
- `amplify.jsonc` defines the build and server routes.
