# Architecture

Amplify Gen 3 hosts the Next.js static export and a Node.js server. The server handles profile requests, serves the search and editor pages, and renders link previews for supported crawlers. Public profile responses have a 60-second shared cache lifetime. The development server uses an in-memory store on the same origin as the web app.

The `GooguleProfiles` DynamoDB table uses a single string partition key. Profile items use the normalized name and hold the public fields, edit-token digest, version, and moderation state. Prefixed items hold ID mappings, hourly counters, and report deduplication records. The report transaction records one reporter per name and updates the name's visibility, including for names without a saved profile. Profile changes use conditional writes. Uploads are owner-bound private staging objects. The API checks and re-encodes WebP on attachment, and the photo API serves the sanitized image after operator approval.

- `apps/web` contains static pages, search results, and the shared profile editor.
- `apps/api` contains the API, local server, stores, and Amplify entry point.
- `packages/shared` contains contracts, normalization, and validation.
- `amplify.jsonc` defines the build and server routes.
