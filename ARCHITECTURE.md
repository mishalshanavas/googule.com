# Googule architecture

Googule is an original parody search site. The static Next.js App Router export lives in a private S3 prefix behind CloudFront. A viewer-request function rewrites browser routes to static files, routes allowlisted preview user agents to the Lambda origin, and supplies the viewer IP on dynamic requests. Public reads use the normalized first `q` and share a 60-second freshness window. Names without a saved profile load live web results from Wikipedia and DuckDuckGo through `/api/web`. The preview HTML has its own cache behavior. The Lambda Function URL uses IAM and CloudFront origin access control. The development server serves the web app and API from one origin with an in-memory store.

The `profiles` DynamoDB table uses a single string partition key. Profile items use the normalized name and hold the public fields, edit-token digest, version, and moderation state. Prefixed items hold ID mappings, hourly counters, and report deduplication records. The report transaction records one reporter per name and updates the name's visibility, including for names without a saved profile. Profile changes use conditional writes. Uploads are owner-bound private staging objects. The API checks and re-encodes WebP on attachment, and the photo API serves the sanitized image after operator approval.

- `apps/web` contains static pages, search results, and the shared profile editor.
- `apps/api` contains the API, local server, stores, and Lambda entry point.
- `packages/shared` contains contracts, normalization, and validation.
- `infra` contains the CDK stack and CloudFront request function.
