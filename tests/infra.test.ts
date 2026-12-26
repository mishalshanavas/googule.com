import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { googuleStack } from '../infra/stack';

const code = readFileSync(new URL('../infra/viewer.js', import.meta.url), 'utf8').replace("import cf from 'cloudfront';", '');
const require = createRequire(import.meta.url);

type Value = { value: string; multiValue?: { value: string }[] };
type EventFields = Record<string, Value>;

function viewer(uri: string, agent = 'Mozilla/5.0', querystring: EventFields = {}, method = 'GET', additional: EventFields = {}) {
  let origin = 'static';
  const headers = { 'user-agent': { value: agent }, ...additional };
  const event = { viewer: { ip: '192.0.2.19' }, request: { uri, method, headers, querystring } };
  const result = runInNewContext(code + '\nhandler(event);', {
    cf: { selectRequestOriginById: (id: string) => { origin = id; } }, require, event,
  });
  // Normalize objects created in the edge simulation's VM realm for assertions.
  return { origin, output: JSON.parse(JSON.stringify(result)) };
}

test('viewer separates browser and bot cache keys, normalizes first q and drops tracking', () => {
  const both = {
    oq: { value: 'ignored' },
    q: { value: '%C3%89Xample++Name', multiValue: [{ value: '%C3%89Xample++Name' }, { value: 'second' }] },
  };
  const browser = viewer('/search', 'Mozilla/5.0', both);
  const unknown = viewer('/search/', 'SomePreviewAgent', both);
  const bot = viewer('/search', 'Slackbot-LinkExpanding 1.0', both);
  assert.equal(browser.origin, 'static');
  assert.equal(browser.output.uri, '/search/index.html');
  assert.deepEqual(browser.output.querystring, {});
  assert.equal(unknown.output.uri, browser.output.uri);
  assert.equal(bot.origin, 'api');
  assert.equal(bot.output.uri, '/api/preview');
  assert.deepEqual(bot.output.querystring, { q: { value: '%C3%A9xample%20name' } });
  const encodedKey = viewer('/api/profile', undefined, { '%71': { value: 'First%2BName' }, q: { value: 'second' } });
  assert.deepEqual(encodedKey.output.querystring, { q: { value: 'first%2Bname' } });
  assert.deepEqual(viewer('/api/web', undefined, { q: { value: 'Mishal' }, oq: { value: 'ignored' } }).output.querystring, {});
  assert.equal(viewer('/api/preview', 'Slackbot').output.statusCode, 404);
});

test('viewer strips private queries, overwrites spoofed IPs and requires hashes for writes', () => {
  const q = { token: { value: 'private' } };
  const id = 'ba077d8b-39a2-4fdf-91dd-397bd81484da';
  let result = viewer('/edit/' + id, undefined, q).output;
  assert.equal(result.uri, '/edit/index.html');
  assert.deepEqual(result.querystring, {});
  result = viewer('/api/edit/' + id, undefined, q, 'GET', {
    'x-amz-content-sha256': { value: 'ignored' },
    'x-googule-viewer-ip': { value: 'fake', multiValue: [{ value: 'fake' }, { value: 'other' }] },
  }).output;
  assert.deepEqual(result.querystring, {});
  assert.deepEqual(result.headers['x-googule-viewer-ip'], { value: '192.0.2.19' });
  assert.equal(result.headers['x-amz-content-sha256'], undefined);
  assert.equal(viewer('/api/profile', undefined, {}, 'POST').output.statusCode, 400);
  const hash = 'a'.repeat(64);
  const write = viewer('/api/profile', undefined, {}, 'POST', { 'x-amz-content-sha256': { value: hash } });
  assert.equal(write.output.headers['x-amz-content-sha256'].value, hash);
});

test('CDK bucket and live templates use one stable bucket and no bootstrap resources', () => {
  const bucket = Template.fromStack(googuleStack(new App(), false));
  const live = Template.fromStack(googuleStack(new App(), true));
  for (const template of [bucket, live]) {
    template.resourceCountIs('AWS::S3::Bucket', 1);
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
      LifecycleConfiguration: { Rules: [Match.objectLike({ Prefix: 'uploads/staging/', ExpirationInDays: 1 })] },
    });
    const json = JSON.stringify(template.toJSON());
    assert.doesNotMatch(json, /cdk-bootstrap|BootstrapVersion|hnb659fds|AWS::SSM::Parameter::Value/);
  }
  assert.deepEqual(Object.keys(bucket.findResources('AWS::S3::Bucket')), Object.keys(live.findResources('AWS::S3::Bucket')));
  for (const template of [bucket, live]) {
    template.hasResourceProperties('AWS::IAM::OIDCProvider', {
      Url: 'https://token.actions.githubusercontent.com', ClientIdList: ['sts.amazonaws.com'],
    });
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: { Statement: [Match.objectLike({
        Action: 'sts:AssumeRoleWithWebIdentity',
        Condition: { StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          'token.actions.githubusercontent.com:sub': 'repo:mishalshanavas@70484516/googule.com@1512400335:ref:refs/heads/main',
        } },
      })] },
    });
  }
  assert.doesNotMatch(JSON.stringify(bucket.toJSON()), /cloudformation:UpdateStack|cloudfront:CreateInvalidation/);
  bucket.resourceCountIs('AWS::Lambda::Function', 0);
  live.resourceCountIs('AWS::Lambda::Function', 1);
  live.resourceCountIs('AWS::CloudFront::Function', 1);
  live.hasResourceProperties('AWS::Lambda::Function', {
    Runtime: 'nodejs24.x', Architectures: ['arm64'], MemorySize: 256, Timeout: 8,
    Code: { S3Bucket: Match.anyValue(), S3Key: { Ref: 'ReleaseKey' } },
  });
  live.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 3 });
  live.hasResourceProperties('AWS::Lambda::Url', { AuthType: 'AWS_IAM' });
  live.hasResourceProperties('AWS::Lambda::Permission', { Action: 'lambda:InvokeFunctionUrl', Principal: 'cloudfront.amazonaws.com', FunctionUrlAuthType: 'AWS_IAM', SourceArn: Match.anyValue() });
  live.hasResourceProperties('AWS::Lambda::Permission', { Action: 'lambda:InvokeFunction', Principal: 'cloudfront.amazonaws.com', InvokedViaFunctionUrl: true, SourceArn: Match.anyValue() });
  live.hasResourceProperties('AWS::DynamoDB::Table', {
    TableName: 'profiles', BillingMode: Match.absent(), ProvisionedThroughput: { ReadCapacityUnits: 5, WriteCapacityUnits: 5 },
    TimeToLiveSpecification: { AttributeName: 'expires', Enabled: true }, StreamSpecification: Match.absent(),
    PointInTimeRecoverySpecification: Match.absent(),
  });
  live.hasResourceProperties('AWS::CertificateManager::Certificate', {
    DomainName: 'googule.com', SubjectAlternativeNames: ['www.googule.com'], CertificateExport: 'DISABLED',
  });
  live.hasResourceProperties('AWS::CloudFront::Distribution', {
    DistributionConfig: Match.objectLike({
      PriceClass: 'PriceClass_100',
      Origins: Match.arrayWith([Match.objectLike({ Id: 'static', OriginPath: '/static' }), Match.objectLike({ Id: 'api' })]),
      CacheBehaviors: Match.arrayWith([
        Match.objectLike({ PathPattern: '/search', TargetOriginId: 'static' }),
        Match.objectLike({ PathPattern: '/api/profile', TargetOriginId: 'api' }),
        Match.objectLike({ PathPattern: '/api/*', CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad' }),
      ]),
    }),
  });
  assert.doesNotMatch(JSON.stringify(live.findResources('AWS::CloudFront::Distribution')), /"PathPattern":"\/api\/web"/);
  live.hasResourceProperties('AWS::CloudFront::CachePolicy', {
    CachePolicyConfig: Match.objectLike({ MinTTL: 0, DefaultTTL: 86400, MaxTTL: 86400 }),
  });
  live.hasResourceProperties('AWS::CloudFront::CachePolicy', {
    CachePolicyConfig: Match.objectLike({
      MinTTL: 0, DefaultTTL: 0, MaxTTL: 60,
      ParametersInCacheKeyAndForwardedToOrigin: Match.objectLike({
        QueryStringsConfig: { QueryStringBehavior: 'whitelist', QueryStrings: ['q'] },
      }),
    }),
  });
  live.hasResourceProperties('AWS::Budgets::Budget', {
    Budget: Match.objectLike({ BudgetLimit: { Amount: 1, Unit: 'USD' }, TimeUnit: 'MONTHLY' }),
    NotificationsWithSubscribers: [0.5, 1].map((Threshold) => Match.objectLike({
      Notification: { NotificationType: 'ACTUAL', ComparisonOperator: 'GREATER_THAN', Threshold, ThresholdType: 'ABSOLUTE_VALUE' },
    })),
  });
});
