# Googule

Googule is a parody search engine. It accepts copied search URLs such as `https://googule.com/search?q=mishal&oq=mishal` and uses the first `q`. Each search page has a clean share link. Saved parody profiles show the results their authors wrote. For names without a profile, the page shows an empty state with an option to create a profile. Anyone who creates a profile receives a private edit link that can be saved and reused.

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

Demo result photos use the [Pexels license](https://www.pexels.com/license/). Photos by [Halil İbrahim Özcan](https://www.pexels.com/photo/white-clouds-and-blue-sky-13534943/), [Kate Amos](https://www.pexels.com/photo/close-up-shot-of-a-pen-on-a-notebook-5952015/), [Emanuel Rodríguez](https://www.pexels.com/photo/a-close-up-shot-of-a-succulent-plant-6079563/), [Nic Wood](https://www.pexels.com/photo/spanner-28266874/), and [Jess Bailey Designs](https://www.pexels.com/photo/stack-of-thick-books-on-table-2002217/).

## Deploy in two passes

Use AWS CLI credentials for the intended account in `us-east-1`, Node.js 24 and Python 3. Create a free Turnstile widget for `googule.com` and `www.googule.com`. Have its site key, secret key and a budget recipient email available. Use the existing authoritative DNS account. The CDK stack has no bootstrap assets and uses the CLI's credentials directly. [AWS CDK deploy](https://docs.aws.amazon.com/cdk/v2/guide/ref-cli-cmd-deploy.html) · [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/)

**Pass 1** creates the private bucket, its policy, and the GitHub Actions identity for the deployment workflow.

```sh
aws sts get-caller-identity
npm run cdk -- synth -c phase=bucket --strict
npm run cdk -- diff -c phase=bucket
npm run cdk -- deploy -c phase=bucket
```

**Upload the release** using the `SiteBucketName` output. The build argument is the public Turnstile site key. The ZIP includes Linux arm64 image-processing binaries. Use a new key for each different ZIP.

```sh
export NEXT_PUBLIC_TURNSTILE_SITE_KEY='<public Turnstile site key>'
npm run build
npm run package:lambda
SITE_BUCKET=$(aws cloudformation describe-stacks --stack-name Googule --region us-east-1 \
  --query "Stacks[0].Outputs[?OutputKey=='SiteBucketName'].OutputValue | [0]" --output text)
RELEASE_KEY="releases/$(sha256sum dist/googule-lambda-arm64.zip | cut -d ' ' -f 1).zip"
aws s3 sync apps/web/out/ "s3://$SITE_BUCKET/static/" \
  --cache-control 'public, max-age=0, s-maxage=86400'
aws s3api put-object --bucket "$SITE_BUCKET" --key "$RELEASE_KEY" \
  --body dist/googule-lambda-arm64.zip --if-none-match '*'
```

If that release key already exists, reuse it. Keep previous hashed frontend assets for at least a day so cached pages can still fetch their scripts. After publishing an updated release, invalidate `/*` on the distribution if the update needs to be visible before the daily static cache expires.

**Pass 2** adds the Lambda, table, certificate, distribution, and budget. Supply `TURNSTILE_SECRET` and `BUDGET_EMAIL` from your local secret-handling workflow and use a freshly generated `IP_HASH_SECRET` for the first deployment. Keep the IP hash secret stable across subsequent releases so existing reporter identities remain stable. CloudFormation masks the secret parameters. Lambda environment settings remain accessible to AWS operators with configuration read access.

```sh
npm run cdk -- synth -c phase=live --strict
npm run cdk -- diff -c phase=live
npm run cdk -- deploy -c phase=live \
  --parameters "Googule:ReleaseKey=$RELEASE_KEY" \
  --parameters "Googule:BudgetEmail=$BUDGET_EMAIL" \
  --parameters "Googule:TurnstileSecret=$TURNSTILE_SECRET" \
  --parameters "Googule:IpHashSecret=$IP_HASH_SECRET"
```

Generate the IP secret once with `openssl rand -hex 32`. After pass 2, use `phase=live` for every update. Omit unchanged parameter values on later CDK deploys to reuse the existing settings.

### Deploy on push

GitHub Actions verifies pull requests and pushes to `main`. Once the first live deployment is complete, pushes to `main` publish the static export and Lambda release, invalidate CloudFront, and smoke-test the public site. A workflow run while the stack is still in the bucket phase verifies AWS sign-in and reports the pending live deployment.

Set two GitHub repository variables. Take `AWS_DEPLOY_ROLE_ARN` from the `GitHubDeployRoleArn` stack output and use the public site key from the same Turnstile widget for `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. The workflow uses GitHub OIDC for temporary AWS credentials, with trust scoped to this repository's immutable ID and `main`. The Turnstile secret and IP hash secret remain AWS stack parameters. [GitHub OIDC](https://docs.github.com/en/actions/reference/security/oidc#immutable-subject-claims)

```sh
role_arn=$(aws cloudformation describe-stacks --stack-name Googule --region us-east-1 \
  --query "Stacks[0].Outputs[?OutputKey=='GitHubDeployRoleArn'].OutputValue | [0]" --output text)
gh variable set AWS_DEPLOY_ROLE_ARN --body "$role_arn"
gh variable set NEXT_PUBLIC_TURNSTILE_SITE_KEY --body "$NEXT_PUBLIC_TURNSTILE_SITE_KEY"
```

For infrastructure changes, run the live CDK deployment with operator credentials. The push workflow reuses the deployed CloudFormation template and updates its release parameter. Start the workflow manually from GitHub Actions to redeploy the current `main` revision.

### Domain and TLS

While pass 2 is waiting on the certificate, open AWS Certificate Manager in N. Virginia and select the pending Googule certificate. Publish the CNAME names and values ACM shows for both hostnames. Keep the records for renewal. CloudFormation continues when ACM validates the domains. [ACM CloudFormation validation](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-certificatemanager-certificate.html)

- **Cloudflare DNS.** Add the ACM CNAMEs as **DNS only** with flattening off for those records. Once CloudFront is deployed, add DNS-only CNAMEs from `@` and `www` to the `DistributionDomain` output. Cloudflare flattens the apex CNAME. DNS-only sends visitors directly to CloudFront so its viewer request function sees each visitor's address. [Cloudflare CNAME flattening](https://developers.cloudflare.com/dns/cname-flattening/set-up-cname-flattening/) · [Proxy status](https://developers.cloudflare.com/dns/proxy-status/)
- **Spaceship DNS.** If Spaceship hosts the zone, add ACM's validation CNAMEs in Advanced DNS. Set an apex ALIAS and a `www` CNAME to `DistributionDomain`. If Spaceship is only the registrar, use the settings at the authoritative DNS provider. [Spaceship ALIAS records](https://www.spaceship.com/en-GB/knowledgebase/dns-alias-record/)

If the authoritative DNS provider cannot point the apex to CloudFront, point `www` to the distribution and use an HTTPS redirect service for the apex. The redirect must present a valid apex certificate, forward the original path and preserve the query string. If using Cloudflare for the redirect, proxy only the apex, match `http.host eq "googule.com"`, use dynamic destination `concat("https://www.googule.com", http.request.uri.path)` and enable **Preserve query string**. Start with a temporary redirect while testing. Run the redirect test below before switching traffic. [Cloudflare redirect settings](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/settings/)

## Production smoke checks

Set `BASE=https://googule.com` and `FUNCTION_URL` to the `FunctionUrl` output. Use the public domain for Turnstile.

```sh
# Direct origin requests without CloudFront's identity return 403.
curl -sS -o /dev/null -w '%{http_code}\n' "${FUNCTION_URL%/}/api/profile?q=mishal"
curl -sS -o /dev/null -w '%{http_code}\n' \
  "https://$SITE_BUCKET.s3.us-east-1.amazonaws.com/static/search/index.html"

# Both schemes finish at the expected HTTPS host with the original path and query.
# For the apex redirect fallback, set SEARCH_HOST=www.googule.com before running.
SEARCH_HOST=${SEARCH_HOST:-googule.com}
for scheme in https http; do
  target=$(curl -fsSL -o /dev/null -w '%{url_effective}' \
    "$scheme://googule.com/search?q=mishal&oq=mishal") || exit 1
  test "$target" = "https://$SEARCH_HOST/search?q=mishal&oq=mishal" || exit 1
done
curl -fsS -o /dev/null https://www.googule.com/

# Browser and crawler requests can be warmed in either order.
curl -fsS -D - -o /tmp/googule-browser.html "$BASE/search?q=mishal&oq=ignored"
curl -fsS -D - -A Slackbot "$BASE/search?q=mishal&oq=ignored"
curl -fsS -D - -o /tmp/googule-browser.html "$BASE/search?q=mishal&oq=ignored"
curl -fsS "$BASE/api/profile?q=MISHAL&q=ignored&oq=ignored"
```

- Expect the Next.js shell and `noindex` on the browser response. Expect Open Graph HTML, the primary name and `noindex` for Slackbot. Confirm an unrecognized bot receives the shell. Repeating a public GET within 60 seconds can yield an edge hit. A browser response must never render the crawler document.
- Create a disposable profile in the browser and verify a signed `POST` succeeds. Open and reload its private edit link, then save with a signed `PUT`. Confirm the token disappears from the address bar and that private reads carry `Cache-Control: no-store`. Try an unsigned POST and a mismatched or missing edit token. Confirm actionable errors and no profile changes.
- Upload a photo and watch the browser's direct S3 PUT. Confirm the presigned URL rejects a different length or content type and a second PUT. Save the profile and confirm the pending photo is absent from `/api/photo` and from the Open Graph document. Use operator approval to publish it and repeat the reads.
- Warm the profile, photo and Slackbot responses. Report the disposable name from three distinct public IP addresses with fresh Turnstile challenges. Repeat one IP first to confirm deduplication. Within 60 seconds of the third distinct report, expect the profile status `unavailable`, a photo 404 and a generic crawler preview. Repeat with a name that has no profile and verify the same unavailable status. Link-preview services may keep a copy after Googule's own cache expires.

## Moderation

Operators use existing AWS access. Every profile or report-only record is keyed by the normalized name in the `profiles` table. Authenticate using the correct account and query in `us-east-1`. For CLI expressions, alias the reserved name `hidden` with `{"#h":"hidden"}`.

```sh
# NAME is the normalized name used for the search.
NAME_KEY=$(jq -nc --arg name "$NAME" '{pk:{S:$name}}')
aws dynamodb get-item --region us-east-1 --table-name profiles \
  --key "$NAME_KEY" --consistent-read
```

- Review the record's `hidden` and `reports`, and any `entry.profile` content. To manually hide a name, set `hidden = true` using a conditional update against the visibility and report count you observed. For an absent name, condition on `attribute_not_exists(pk)` and write a name record with `hidden = true`. Reread and reassess if the condition fails.
- Review a pending photo by reading `entry.photo.key` from the record and downloading that sanitized object from the private `uploads/photos/` prefix. Approve only after visual review. Atomically change its state to `approved` and increment `entry.revision`, with a condition on the same revision, photo key, pending state, and visible name. Reject by removing `entry.photo` and incrementing the revision under the same conditions, then delete that sanitized object from S3. Check the public photo endpoint after the cache window.
- To restore a name after review, atomically set `hidden = false`, reset `reports = 0`, and increment `reportEpoch` (start at `1` if absent). Condition on the observed values of `hidden`, `reports`, and `reportEpoch`, using `attribute_not_exists` for absent fields. Old report keys are scoped to their epoch. Keep current-epoch keys for deduplication and remove old-epoch keys only if needed for storage maintenance.
- Update the aliases and blocked-text patterns in `packages/shared/moderation.ts`, increment `BLOCKLIST_VERSION`, run tests and publish a new Lambda ZIP. The blocklist is a starting list and requires maintenance. Periodically review pending photos and periodically reconcile unreferenced objects in `uploads/photos/` from interrupted requests. Check a sanitized object's age and current reference before cleanup.

Example approve operation after review. Set `REVISION` to the observed integer and `PHOTO_KEY` to the reviewed object's exact key.

```sh
VALUES=$(jq -nc --arg key "$PHOTO_KEY" --arg revision "$REVISION" \
  '{":k":{S:$key},":r":{N:$revision},":n":{N:((($revision|tonumber)+1)|tostring)},":p":{S:"pending"},":a":{S:"approved"},":f":{BOOL:false}}')
aws dynamodb update-item --region us-east-1 --table-name profiles --key "$NAME_KEY" \
  --expression-attribute-names '{"#k":"key","#s":"state","#h":"hidden"}' --expression-attribute-values "$VALUES" \
  --condition-expression 'entry.revision = :r AND entry.photo.#k = :k AND entry.photo.#s = :p AND (attribute_not_exists(#h) OR #h = :f)' \
  --update-expression 'SET entry.photo.#s = :a, entry.revision = :n'
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the request flow and [COSTS.md](COSTS.md) for the first-month cost model.
