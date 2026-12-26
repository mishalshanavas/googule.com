# Googule

Googule is a parody search engine. It accepts copied search URLs such as `https://googule.com/search?q=mishal&oq=mishal` and uses the first `q`. Each search page has a clean share link. Saved parody profiles show the results their authors wrote. When there is no matching profile, `/api/search` uses Tavily for general web results if configured. Wikipedia and Wiktionary provide the fallback. The Images tab searches Wikimedia Commons and Books searches Open Library. The separate `/api/profile` endpoint handles profile lookups only. Users can create profiles from the homepage and receive a private edit link that can be saved and reused.

For general web search, set `TAVILY_API_KEY` as a server secret. Use the free Researcher plan with pay-as-you-go disabled. Googule reserves one slot per basic search and limits the site to 1,000 requests per UTC calendar month. Without a key, or if the service fails or reaches its limit, Googule uses the free reference sources.

## Local development

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
npm test
npm run check
```

Open [http://localhost:3000](http://localhost:3000). The frontend and API run on the same origin. The development homepage links to four fictional profiles seeded at startup. Profiles, reports and uploads are stored in memory and reset when the server stops. Local verification uses a development-only stub. Production requires real Turnstile verification.

A local report uses the connection address. The API tests supply distinct verified addresses to exercise the three-reporter threshold. The build produces a static export in `apps/web/out`.

## Amplify Gen 3

The `googule-com` app in `us-east-1` deploys production on pushes to `main`. Run `npm run check`, `npm test` and `npm run build:amplify` before pushing. The Node adapter packages the static export and the profile API into `.amplify` using `amplify.jsonc`.

Use the latest AWS CLI v2 to check deployment status and inspect a build.

```sh
aws amplifygen3 deployment list --region us-east-1
aws amplifygen3 logs get --region us-east-1 --log-type build -e production -d "$DEPLOYMENT_ID"
```

Production uses the `GooguleProfiles` DynamoDB table, a private S3 bucket and a dedicated Amplify execution role. Configure `PROFILE_TABLE`, `SITE_BUCKET` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the production environment. Store `TURNSTILE_SECRET` and `IP_HASH_SECRET` as Amplify secrets. Keep the IP hash secret stable across releases. Allow the production hostname in the Turnstile widget and S3 upload CORS policy.

After deployment, check the homepage, a search, the profile API and a private edit link. New edit links put the token in a URL fragment so the browser sends it only in the edit API header.

## Moderation

Operators use existing AWS access. Every profile or report-only record is keyed by the normalized name in the `GooguleProfiles` table. Authenticate using the correct account and query in `us-east-1`. For CLI expressions, alias the reserved name `hidden` with `{"#h":"hidden"}`.

```sh
# NAME is the normalized name used for the search.
NAME_KEY=$(jq -nc --arg name "$NAME" '{pk:{S:$name}}')
aws dynamodb get-item --region us-east-1 --table-name GooguleProfiles \
  --key "$NAME_KEY" --consistent-read
```

- Review the record's `hidden` and `reports`, and any `entry.profile` content. To manually hide a name, set `hidden = true` using a conditional update against the visibility and report count you observed. For an absent name, condition on `attribute_not_exists(pk)` and write a name record with `hidden = true`. Reread and reassess if the condition fails.
- Review a pending photo by reading `entry.photo.key` from the record and downloading that sanitized object from the private `uploads/photos/` prefix. Approve only after visual review. Atomically change its state to `approved` and increment `entry.revision`, with a condition on the same revision, photo key, pending state, and visible name. Reject by removing `entry.photo` and incrementing the revision under the same conditions, then delete that sanitized object from S3. Check the public photo endpoint after the cache window.
- To restore a name after review, atomically set `hidden = false`, reset `reports = 0`, and increment `reportEpoch` (start at `1` if absent). Condition on the observed values of `hidden`, `reports`, and `reportEpoch`, using `attribute_not_exists` for absent fields. Old report keys are scoped to their epoch. Keep current-epoch keys for deduplication and remove old-epoch keys only if needed for storage maintenance.
- Update the aliases and blocked-text patterns in `packages/shared/moderation.ts`, increment `BLOCKLIST_VERSION`, run tests and push the change to main. The blocklist is a starting list and requires maintenance. Periodically review pending photos and periodically reconcile unreferenced objects in `uploads/photos/` from interrupted requests. Check a sanitized object's age and current reference before cleanup.

Example approve operation after review. Set `REVISION` to the observed integer and `PHOTO_KEY` to the reviewed object's exact key.

```sh
VALUES=$(jq -nc --arg key "$PHOTO_KEY" --arg revision "$REVISION" \
  '{":k":{S:$key},":r":{N:$revision},":n":{N:((($revision|tonumber)+1)|tostring)},":p":{S:"pending"},":a":{S:"approved"},":f":{BOOL:false}}')
aws dynamodb update-item --region us-east-1 --table-name GooguleProfiles --key "$NAME_KEY" \
  --expression-attribute-names '{"#k":"key","#s":"state","#h":"hidden"}' --expression-attribute-values "$VALUES" \
  --condition-expression 'entry.revision = :r AND entry.photo.#k = :k AND entry.photo.#s = :p AND (attribute_not_exists(#h) OR #h = :f)' \
  --update-expression 'SET entry.photo.#s = :a, entry.revision = :n'
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the request flow and [COSTS.md](COSTS.md) for the first-month cost model.
