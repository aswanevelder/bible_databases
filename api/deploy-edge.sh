#!/usr/bin/env bash
# Puts CloudFront and the fair-use controls in front of the API (infra.yaml), points the domain at it
# and tells the Lambda to accept requests only from CloudFront. Deploy the Lambda code first.
# The first run needs the zone, a us-east-1 certificate and an address for alerts:
#   WLC_ZONE_ID=Z... API_CERT=arn:aws:acm:us-east-1:... ALERT_EMAIL=you@example.com ./deploy-edge.sh
set -euo pipefail
cd "$(dirname "$0")"
export AWS_PAGER=""
EDGE=us-east-1
STACK=bible-api-edge
REGION=af-south-1
FN=bible-api
DOMAIN=bibleapi.welove.church
: "${WLC_ZONE_ID:?set WLC_ZONE_ID}"

umask 077
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

lambda_env() {
  aws lambda get-function-configuration --region $REGION --function-name $FN \
    --query Environment --output json
}

# Keep the secret the Lambda already has, or make one
SECRET=$(lambda_env | python3 -c 'import json,sys; print(json.load(sys.stdin)["Variables"].get("ORIGIN_SECRET",""))')
[[ -n "$SECRET" ]] || SECRET=$(openssl rand -hex 32)

SITE_ID=$(aws cloudformation describe-stacks --region $EDGE --stack-name bible-site \
  --query "Stacks[0].Outputs[?OutputKey=='DistributionId'].OutputValue" --output text)

PARAMS=("OriginSecret=$SECRET" "SiteDistributionId=$SITE_ID")
[[ -n "${API_CERT:-}" ]]    && PARAMS+=("CertificateArn=$API_CERT")
[[ -n "${ALERT_EMAIL:-}" ]] && PARAMS+=("AlertEmail=$ALERT_EMAIL")

aws cloudformation deploy --region $EDGE --stack-name $STACK --template-file infra.yaml \
  --no-fail-on-empty-changeset --parameter-overrides "${PARAMS[@]}"

TARGET=$(aws cloudformation describe-stacks --region $EDGE --stack-name $STACK \
  --query "Stacks[0].Outputs[?OutputKey=='DistributionDomain'].OutputValue" --output text)

# The records existed before this stack, so they are updated here rather than owned by it
python3 - "$DOMAIN" "$TARGET" >"$TMP" <<'PY'
import json, sys
domain, target = sys.argv[1:]
print(json.dumps({"Changes": [{"Action": "UPSERT", "ResourceRecordSet": {"Name": domain, "Type": kind,
      "AliasTarget": {"HostedZoneId": "Z2FDTNDATAQYW2", "DNSName": target, "EvaluateTargetHealth": False}}}
      for kind in ("A", "AAAA")]}))
PY
CHANGE=$(aws route53 change-resource-record-sets --hosted-zone-id "$WLC_ZONE_ID" \
  --change-batch "file://$TMP" --query ChangeInfo.Id --output text)
aws route53 wait resource-record-sets-changed --id "$CHANGE"

# Setting variables replaces all of them, so send the current ones back with the secret added
lambda_env | SECRET="$SECRET" python3 -c 'import json,os,sys
env = json.load(sys.stdin); env["Variables"]["ORIGIN_SECRET"] = os.environ["SECRET"]; print(json.dumps(env))' >"$TMP"
aws lambda update-function-configuration --region $REGION --function-name $FN \
  --environment "file://$TMP" --query LastModified --output text
echo "Done: https://$DOMAIN -> $TARGET"
