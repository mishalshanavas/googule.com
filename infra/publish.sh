#!/usr/bin/env bash
set -euo pipefail

stack=$(aws cloudformation describe-stacks --stack-name Googule \
  --query 'Stacks[0].{Id:StackId,Status:StackStatus,Outputs:Outputs,Release:Parameters[?ParameterKey==`ReleaseKey`]|[0].ParameterValue}' \
  --output json)
bucket=$(jq -r '.Outputs[] | select(.OutputKey == "SiteBucketName").OutputValue' <<< "$stack")
distribution=$(jq -r '.Outputs[] | select(.OutputKey == "DistributionId").OutputValue' <<< "$stack")

if [[ -z "$distribution" ]]; then
  message='AWS sign-in verified. The bucket phase is active and the first live CDK deployment is pending.'
  printf '%s\n' "$message"
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then printf '%s\n' "$message" >> "$GITHUB_STEP_SUMMARY"; fi
  exit 0
fi

case "$(jq -r .Status <<< "$stack")" in
  CREATE_COMPLETE|UPDATE_COMPLETE|UPDATE_ROLLBACK_COMPLETE) ;;
  *) printf 'The Googule stack is busy or unhealthy. Review its status before deploying.\n' >&2; exit 1 ;;
esac

: "${NEXT_PUBLIC_TURNSTILE_SITE_KEY:?Set the public Turnstile site key before building and deploying.}"
test -f apps/web/out/index.html
archive=dist/googule-lambda-arm64.zip
digest=$(sha256sum "$archive" | cut -d ' ' -f 1)
release="releases/$digest.zip"
active_release=$(jq -r .Release <<< "$stack")
stack_id=$(jq -r .Id <<< "$stack")

if [[ "$release" != "$active_release" ]]; then
  # An upload from an earlier attempt is safe to reuse only when its checksum matches.
  checksum=$(openssl dgst -sha256 -binary "$archive" | openssl base64 -A)
  if ! aws s3api put-object --bucket "$bucket" --key "$release" --body "$archive" \
    --if-none-match '*' --checksum-sha256 "$checksum" --query ETag --output text; then
    stored=$(aws s3api head-object --bucket "$bucket" --key "$release" \
      --checksum-mode ENABLED --query ChecksumSHA256 --output text)
    if [[ "$stored" != "$checksum" ]]; then
      printf 'The release archive could not be uploaded or verified.\n' >&2
      exit 1
    fi
  fi
  aws cloudformation update-stack --stack-name "$stack_id" --use-previous-template \
    --capabilities CAPABILITY_IAM --parameters \
      "ParameterKey=ReleaseKey,ParameterValue=$release" \
      ParameterKey=BudgetEmail,UsePreviousValue=true \
      ParameterKey=TurnstileSecret,UsePreviousValue=true \
      ParameterKey=IpHashSecret,UsePreviousValue=true
  if ! aws cloudformation wait stack-update-complete --stack-name "$stack_id"; then
    aws cloudformation describe-stack-events --stack-name "$stack_id" --max-items 10 \
      --query 'StackEvents[*].[LogicalResourceId,ResourceStatus,ResourceStatusReason]' --output table
    exit 1
  fi
fi

# Publish scripts and styles before the HTML that references them. Preserve previous hashed assets.
cache_control='public, max-age=0, s-maxage=86400'
aws s3 sync apps/web/out/ "s3://$bucket/static/" --exclude '*.html' --cache-control "$cache_control" --only-show-errors
aws s3 sync apps/web/out/ "s3://$bucket/static/" --exclude '*' --include '*.html' --cache-control "$cache_control" --only-show-errors
invalidation=$(aws cloudfront create-invalidation --distribution-id "$distribution" --paths '/*' --query 'Invalidation.Id' --output text)
aws cloudfront wait invalidation-completed --distribution-id "$distribution" --id "$invalidation"
curl -fsS --retry 3 --retry-all-errors --max-time 15 --output /dev/null 'https://googule.com/'
curl -fsS --retry 3 --retry-all-errors --max-time 15 'https://googule.com/api/profile?q=deploy+smoke+check' |
  jq -e '.status == "missing" or .status == "published" or .status == "unavailable"' > /dev/null
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  printf 'Published %s to https://googule.com/ and verified the public API.\n' "${GITHUB_SHA:-this release}" >> "$GITHUB_STEP_SUMMARY"
fi
