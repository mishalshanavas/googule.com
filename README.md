# Googule

Googule is a parody search engine for saved profiles and short debates. It accepts copied search URLs such as `https://googule.com/search?q=mishal&oq=mishal` and uses the first `q`. Visitors can create profiles from the homepage and receive a private edit link. When no saved profile or active debate matches, standard searches show linked web and reference results. Tavily provides web results through limited keyless access, or you can set `TAVILY_API_KEY` as a server-side secret. Wikipedia and Wiktionary provide reference results.

Create a profile with one name or topic. Search also handles reordered names, common question wording, small spelling errors and details from results or the knowledge panel. For example, a profile for Nova Rook can match “tell me about Nova Rook”, “Rook Nova” and “Nova cartographer” when its details support that match. Exact debate topics win a tie with a profile in general search. Saved profiles take priority over AI suggestions. Direct profile links always bypass debate matching. Equally strong candidates fall back to ordinary search.

A result’s title and source open its **Page URL** in a new tab. Bare domains default to HTTPS. Fictional `.example` results stay unlinked. When a profile is published or edited, the server requests missing favicons from Google’s favicon service using only the hostname. It stores a small WebP copy per site with the profile. Unavailable icons fall back to bundled artwork or initials. Existing profiles get links immediately and fetch missing icons on their next save.

A search with no results links to a prefilled creation form for names up to 80 characters. New profiles require review before publication. Use **Live preview** to check edits as you type. Select **Edit** beside a preview result to jump to its fields. On smaller screens, toggle the preview above the form. Choose **Save changes** to publish edits. Renaming reserves the new search name and keeps the original search URL and private edit link working.

On the homepage, **Create a profile** opens a menu with direct links to all three creation methods. Open `/create` for the tabbed editor or `/search?template=maple-quill` for a sample search with four photos, featured results, questions and news. **Use template** opens a copy at `/create?template=maple-quill`. Choose an available name before publishing your copy. Switch creation methods above the editor or choose **Import JSON** to open a draft. Add up to 10 additional keywords or phrases to make your profile searchable under other names. Separate phrases with commas or press Enter after each one. Export JSON saves the profile text only. Photos, keywords and edit links are excluded. In the editor, filter results by title, address or snippet and expand a row to change it.

Googule AI drafts profiles from public HTTPS links or a pasted bio using the server’s OpenAI key. Links enable domain-filtered web search. The photo scanner reuses the portfolio HTML to find up to two additional public social profiles or relevant pages on the same site. It follows one level, strips URL queries and fragments, and sends up to 1,200 characters per related page to OpenAI. The draft review lists the related pages read. The search tool keeps its existing three-call limit. The editor offers a photo from each accessible page or direct image link for review. Choose up to four photos you have permission to use, or upload your own. Select **Make main** to choose the first image. All saved photos appear in the profile gallery and Images tab. Use **Playful results** to preview, add or remove a joke before saving. Photos are validated, converted to WebP and published on save. For a previously pending photo, open **Photos** in the private editor and select **Publish my existing photo when I save**. Other edits keep that photo private.

Type `set : pineapple belongs on pizza` to choose a side. Use `set:yes pineapple belongs on pizza` to start a For debate or use `set:no` for Against. Multiple debates can be active across all browsers for up to 24 hours each. Publishing the same topic again replaces that debate and retires its share link. Other topics remain active. A failed publication leaves the current debate in place. The creator can end it early. Ending or expiring a debate never restores an older one.

## Local development

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
npm test
npm run check
```

Open [http://localhost:3000](http://localhost:3000). The frontend and API run on the same origin. The development homepage links to four fictional profiles seeded at startup. Profiles, debates, reports and uploads are stored in memory and reset when the server stops. Local verification uses a development-only stub. Production requires real Turnstile verification. Set `OPENAI_API_KEY` in the project root’s Git-ignored `.env.debate.local` file or in the server environment to generate and match debates locally. The default model is `gpt-5.4-mini` and can be overridden with `OPENAI_DEBATE_MODEL`. Profile search works without the key.

A local report uses the connection address. The API tests supply distinct verified addresses to exercise the three-reporter threshold. The build produces a static export in `apps/web/out`.

## Amplify Gen 3

The `googule-com` app in `us-east-1` deploys production on pushes to `main`. Run `npm run check`, `npm test` and `npm run build:amplify` before pushing. The Node adapter packages the static export and the profile API into `.amplify` using `amplify.jsonc`.

Use the latest AWS CLI v2 to check deployment status and inspect a build.

```sh
aws amplifygen3 deployment list --region us-east-1
aws amplifygen3 logs get --region us-east-1 --log-type build -e production -d "$DEPLOYMENT_ID"
```

Production uses the `GooguleProfiles` DynamoDB table, a private S3 bucket and a dedicated Amplify execution role. Configure `PROFILE_TABLE`, `SITE_BUCKET` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the production environment. Store `TURNSTILE_SECRET`, `IP_HASH_SECRET` and `OPENAI_API_KEY` as server-side Amplify secrets. Keep the IP hash secret stable across releases. Allow the production hostname in the Turnstile widget and S3 upload CORS policy.

For a quick local check, `npm run validate` runs tests and TypeScript in parallel. Run `npm run verify` on Linux with Bash and curl to run the type check, tests, Amplify build and an isolated package smoke test. The smoke test checks WebP conversion and local HTTP routes using placeholder settings. Set `SMOKE_PORT` if port 43872 is busy. The CI workflow runs these checks on pull requests and pushes to main. New runs cancel older runs for the same ref.

After deployment, check the homepage, a search, the profile API and a private edit link. New edit links put the token in a URL fragment so the browser sends it only in the edit API header.

## Debate release

Restore a DynamoDB backup to a fresh stage table with the string partition key `pk`. Enable DynamoDB TTL on `expires` and grant the staging execution role access to that table. Run the integration test only against staging because it creates profiles and debates.

```sh
AWS_REGION=us-east-1 GOOGULE_DYNAMO_TEST_TABLE=GooguleProfilesDebateStage npm test
```

In the staging site, verify both commands with a real OpenAI key and Turnstile. Open a debate in a separate browser, search for rewordings and an unrelated topic, and test the private End debate action. Verify profile creation, search and editing. The automated suite covers exact expiry, retries, concurrent requests and simulated OpenAI failure.

Before production cutover, retain an on-demand backup of the live table and copy the published photos from `uploads/photos/` to a timestamped private archive prefix. Verify the backup is available and compare the original and archived objects. Refresh the snapshot after quiescing writes at cutover so profiles created or edited during staging carry over. Enable TTL and grant the production execution role access to the cutover table before updating `PROFILE_TABLE`. Keep `SITE_BUCKET` pointed at the private live bucket so restored photo references resolve. The retained backup and copied objects incur DynamoDB backup and S3 storage charges. [DynamoDB backups](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Backup.Tutorial.html) · [S3 prefix sync](https://docs.aws.amazon.com/cli/latest/reference/s3/sync.html)

## Admin panel

For local use, run `npm run admin:key` once before starting `npm run dev`. Open `/admin` and paste the key from `.local-profile/admin-key.txt`. Reloading signs you out. Restarting the development server resets its in-memory data.

For production, generate a separate key with `npm run admin:key -- --production`. Keep `.local-profile/production-admin-key.txt` private. Configure the server with `ADMIN_TOKEN_HASH` from `.env.admin.production` and allow the execution role to scan the profile table. Access stays disabled without the hash.

Search and filters apply to loaded profiles. Use **Load more profiles** to extend the search. **Review** shows hidden profile text without publishing it. Restoring a profile brings back approved photos and clears reports. Ending a debate is permanent.

## Moderation

Operators use existing AWS access. Every profile or report-only record is keyed by the normalized name in the `GooguleProfiles` table. Authenticate using the correct account and query in `us-east-1`. For CLI expressions, alias the reserved name `hidden` with `{"#h":"hidden"}`.

```sh
# NAME is the normalized name used for the search.
NAME_KEY=$(jq -nc --arg name "$NAME" '{pk:{S:$name}}')
aws dynamodb get-item --region us-east-1 --table-name GooguleProfiles \
  --key "$NAME_KEY" --consistent-read
```

- Review the record's `hidden` and `reports`, and any `entry.profile` content. To manually hide a name, set `hidden = true` using a conditional update against the visibility and report count you observed. For an absent name, condition on `attribute_not_exists(pk)` and write a name record with `hidden = true`. Reread and reassess if the condition fails.
- To take a photo down, remove `entry.photo` and increment the revision in a conditional update checking both the previous revision and the exact photo key. Delete the main object and all objects in `extraKeys` only after the update succeeds. Check the public endpoint after the 60-second cache window.
- To restore a name after review, atomically set `hidden = false`, reset `reports = 0`, and increment `reportEpoch` (start at `1` if absent). Condition on the observed values of `hidden`, `reports`, and `reportEpoch`, using `attribute_not_exists` for absent fields. Old report keys are scoped to their epoch. Keep current-epoch keys for deduplication and remove old-epoch keys only if needed for storage maintenance.
- Update the aliases and blocked-text patterns in `packages/shared/moderation.ts`, increment `BLOCKLIST_VERSION`, run tests and push the change to main. The blocklist is a starting list and requires maintenance. Periodically reconcile unreferenced objects in `uploads/photos/` from interrupted requests. Check a sanitized object's age and current reference before cleanup.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the request flow and [COSTS.md](COSTS.md) for the first-month cost model.
