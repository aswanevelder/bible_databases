#!/usr/bin/env bash
# Publishes bible.welove.church. The first run needs the zone and a us-east-1 certificate:
#   WLC_ZONE_ID=Z... SITE_CERT=arn:aws:acm:us-east-1:...:certificate/... ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
REGION=us-east-1
STACK=bible-site

PARAMS=()
[[ -n "${WLC_ZONE_ID:-}" ]] && PARAMS+=("HostedZoneId=$WLC_ZONE_ID")
[[ -n "${SITE_CERT:-}" ]]   && PARAMS+=("CertificateArn=$SITE_CERT")

# Firewall and log bucket, shared with the API (api/deploy-edge.sh creates them)
edge() {
  aws cloudformation describe-stacks --region $REGION --stack-name bible-api-edge \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
PARAMS+=("FirewallArn=$(edge FirewallArn)" "LogBucketDomain=$(edge LogBucketDomain)")

python3 build-meta.py
aws cloudformation deploy --region $REGION --stack-name $STACK --template-file infra.yaml \
  --no-fail-on-empty-changeset --parameter-overrides "${PARAMS[@]}"

output() {
  aws cloudformation describe-stacks --region $REGION --stack-name $STACK \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
aws s3 sync public "s3://$(output SiteBucketName)" --delete --only-show-errors \
  --cache-control "public,max-age=300,must-revalidate"
aws cloudfront create-invalidation --distribution-id "$(output DistributionId)" --paths "/*" \
  --query Invalidation.Id --output text
