#!/usr/bin/env bash
# Bundles the API with esbuild and deploys it to Lambda (created on first run).
# Usage: BIBLE_API_CONNSTR="..." ./deploy-lambda.sh   (connstr only needed on first run / to change it)
set -euo pipefail
cd "$(dirname "$0")"
REGION=${AWS_REGION:-af-south-1}
FN=bible-api
ROLE=bible-api-lambda-role

npm ci >/dev/null
npx --yes esbuild src/lambda.js --bundle --platform=node --target=node22 --minify --outfile=dist/index.js
(cd dist && rm -f ../bible-api-lambda.zip && zip -q ../bible-api-lambda.zip index.js)

if aws lambda get-function --region "$REGION" --function-name $FN >/dev/null 2>&1; then
  aws lambda update-function-code --region "$REGION" --function-name $FN \
    --zip-file fileb://bible-api-lambda.zip --query LastModified --output text
else
  : "${BIBLE_API_CONNSTR:?set BIBLE_API_CONNSTR for first deploy}"
  if ! aws iam get-role --role-name $ROLE >/dev/null 2>&1; then
    aws iam create-role --role-name $ROLE --assume-role-policy-document \
      '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
    aws iam attach-role-policy --role-name $ROLE --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
    sleep 10
  fi
  ROLE_ARN=$(aws iam get-role --role-name $ROLE --query Role.Arn --output text)
  aws lambda create-function --region "$REGION" --function-name $FN \
    --runtime nodejs22.x --architectures arm64 --memory-size 512 --timeout 29 \
    --handler index.handler --role "$ROLE_ARN" --zip-file fileb://bible-api-lambda.zip \
    --environment "Variables={NODE_ENV=production,BIBLE_API_CONNSTR=$BIBLE_API_CONNSTR}" \
    --query FunctionArn --output text
fi

# Caps: at most 10 requests run at once, which protects the database (2 connections each), the
# rest of the account's Lambda allowance and the bill. Logs are kept for two weeks.
aws lambda wait function-updated --region "$REGION" --function-name $FN
aws lambda put-function-concurrency --region "$REGION" --function-name $FN \
  --reserved-concurrent-executions 10 --query ReservedConcurrentExecutions --output text
aws logs create-log-group --region "$REGION" --log-group-name /aws/lambda/$FN 2>/dev/null || true
aws logs put-retention-policy --region "$REGION" --log-group-name /aws/lambda/$FN --retention-in-days 14
