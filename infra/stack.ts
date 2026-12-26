import { readFileSync } from 'node:fs';
import {
  Annotations, App, ArnFormat, CfnOutput, CfnParameter, Duration, Fn, LegacyStackSynthesizer, RemovalPolicy, Stack,
  aws_budgets as budgets, aws_certificatemanager as acm, aws_cloudfront as cloudfront,
  aws_dynamodb as dynamodb, aws_iam as iam, aws_lambda as lambda, aws_logs as logs, aws_s3 as s3,
} from 'aws-cdk-lib';

export function googuleStack(app: App, live: boolean) {
  const stack = new Stack(app, 'Googule', {
    env: { region: 'us-east-1', account: process.env.CDK_DEFAULT_ACCOUNT },
    synthesizer: new LegacyStackSynthesizer(),
  });

  const domain = 'googule.com';
  const bucket = new s3.Bucket(stack, 'Site', {
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
    encryption: s3.BucketEncryption.S3_MANAGED,
    enforceSSL: true,
    removalPolicy: RemovalPolicy.RETAIN,
    lifecycleRules: [{ id: 'ExpireStaging', prefix: 'uploads/staging/', expiration: Duration.days(1) }],
    cors: [{
      allowedMethods: [s3.HttpMethods.PUT],
      allowedOrigins: ['https://' + domain, 'https://www.' + domain],
      allowedHeaders: ['Content-Type', 'If-None-Match'],
      maxAge: 300,
    }],
  });
  new CfnOutput(stack, 'SiteBucketName', { value: bucket.bucketName });
  const deployRole = githubDeploymentRole(stack);
  if (!live) return stack;

  const release = new CfnParameter(stack, 'ReleaseKey', {
    type: 'String',
    allowedPattern: 'releases/[a-f0-9]{64}\\.zip',
    description: 'Content-addressed Linux arm64 Lambda release in the site bucket',
  });
  const email = new CfnParameter(stack, 'BudgetEmail', {
    type: 'String',
    allowedPattern: '[^\\s@]+@[^\\s@]+\\.[^\\s@]+',
  });
  const turnstileSecret = new CfnParameter(stack, 'TurnstileSecret', {
    type: 'String', minLength: 1, noEcho: true,
  });
  const ipSecret = new CfnParameter(stack, 'IpHashSecret', {
    type: 'String', allowedPattern: '[a-f0-9]{64}', noEcho: true,
  });

  const table = new dynamodb.Table(stack, 'Profiles', {
    tableName: 'profiles',
    partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
    billingMode: dynamodb.BillingMode.PROVISIONED,
    readCapacity: 5,
    writeCapacity: 5,
    timeToLiveAttribute: 'expires',
    removalPolicy: RemovalPolicy.RETAIN,
  });

  const logGroup = new logs.LogGroup(stack, 'ApiLogs', { retention: logs.RetentionDays.THREE_DAYS });
  Annotations.of(bucket).acknowledgeWarning(
    '@aws-cdk/aws-lambda:codeFromBucketObjectVersionNotSpecified',
    'The immutable ReleaseKey is the SHA-256 of the ZIP. A new release uses a new S3 key.',
  );
  const api = new lambda.Function(stack, 'Api', {
    runtime: lambda.Runtime.NODEJS_24_X,
    architecture: lambda.Architecture.ARM_64,
    code: lambda.Code.fromBucket(bucket, release.valueAsString),
    handler: 'index.handler',
    memorySize: 256,
    timeout: Duration.seconds(8),
    logGroup,
    environment: {
      SITE_BUCKET: bucket.bucketName, PROFILE_TABLE: table.tableName, PUBLIC_ORIGIN: 'https://' + domain,
      TURNSTILE_SECRET: turnstileSecret.valueAsString, IP_HASH_SECRET: ipSecret.valueAsString,
    },
  });
  api.addToRolePolicy(new iam.PolicyStatement({
    actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem'],
    resources: [table.tableArn],
  }));
  api.addToRolePolicy(new iam.PolicyStatement({
    actions: ['s3:GetObject', 's3:PutObject'],
    resources: [bucket.arnForObjects('uploads/staging/*'), bucket.arnForObjects('uploads/photos/*')],
  }));
  api.addToRolePolicy(new iam.PolicyStatement({
    actions: ['s3:DeleteObject'],
    resources: [bucket.arnForObjects('uploads/photos/*')],
  }));
  // Create the URL without a public policy; the distribution-scoped statements are below.
  const functionUrl = new lambda.CfnUrl(stack, 'ApiUrl', {
    authType: 'AWS_IAM', targetFunctionArn: api.functionArn, invokeMode: 'BUFFERED',
  });

  const certificate = new acm.CfnCertificate(stack, 'Certificate', {
    domainName: domain, subjectAlternativeNames: ['www.' + domain],
    validationMethod: 'DNS', certificateExport: 'DISABLED',
  });
  const viewer = new cloudfront.Function(stack, 'Viewer', {
    code: cloudfront.FunctionCode.fromInline(readFileSync(new URL('./viewer.js', import.meta.url), 'utf8')),
    runtime: cloudfront.FunctionRuntime.JS_2_0,
  });
  const viewerEdge = [{ eventType: 'viewer-request', functionArn: viewer.functionArn }];

  const oac = (id: string, originType: string) => new cloudfront.CfnOriginAccessControl(stack, id, {
    originAccessControlConfig: {
      name: 'googule-' + originType, originAccessControlOriginType: originType,
      signingBehavior: 'always', signingProtocol: 'sigv4',
    },
  });
  const staticOac = oac('StaticOac', 's3');
  const apiOac = oac('ApiOac', 'lambda');

  const day = Duration.days(1);
  const minute = Duration.minutes(1);
  const staticCache = new cloudfront.CachePolicy(stack, 'StaticCache', {
    minTtl: Duration.seconds(0), defaultTtl: day, maxTtl: day,
    enableAcceptEncodingGzip: true, enableAcceptEncodingBrotli: true,
  });
  const searchCache = new cloudfront.CachePolicy(stack, 'SearchCache', {
    minTtl: Duration.seconds(0), defaultTtl: Duration.seconds(0), maxTtl: day,
    queryStringBehavior: cloudfront.CacheQueryStringBehavior.allowList('q'),
    enableAcceptEncodingGzip: true, enableAcceptEncodingBrotli: true,
  });
  const publicApi = new cloudfront.CachePolicy(stack, 'PublicApiCache', {
    minTtl: Duration.seconds(0), defaultTtl: Duration.seconds(0), maxTtl: minute,
    queryStringBehavior: cloudfront.CacheQueryStringBehavior.allowList('q'),
    enableAcceptEncodingGzip: true, enableAcceptEncodingBrotli: true,
  });
  const apiRequest = new cloudfront.OriginRequestPolicy(stack, 'ApiRequest', {
    headerBehavior: cloudfront.OriginRequestHeaderBehavior.allowList(
      'Content-Type', 'x-amz-content-sha256', 'x-googule-edit-token', 'x-googule-viewer-ip',
    ),
  });

  const securityHeadersBehavior: cloudfront.ResponseSecurityHeadersBehavior = {
    referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.NO_REFERRER, override: true },
    contentTypeOptions: { override: true },
    frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
    strictTransportSecurity: { accessControlMaxAge: Duration.days(365), override: true },
  };
  const security = new cloudfront.ResponseHeadersPolicy(stack, 'SecurityHeaders', { securityHeadersBehavior });
  const searchSecurity = new cloudfront.ResponseHeadersPolicy(stack, 'SearchHeaders', {
    securityHeadersBehavior,
    customHeadersBehavior: { customHeaders: [{ header: 'X-Robots-Tag', value: 'noindex, nofollow', override: true }] },
  });
  const staticBehavior = {
    targetOriginId: 'static',
    viewerProtocolPolicy: 'redirect-to-https',
    allowedMethods: ['GET', 'HEAD'],
    cachedMethods: ['GET', 'HEAD'],
    cachePolicyId: staticCache.cachePolicyId,
    responseHeadersPolicyId: security.responseHeadersPolicyId,
    functionAssociations: viewerEdge,
    compress: true,
  };
  const apiBehavior = {
    ...staticBehavior,
    targetOriginId: 'api',
    allowedMethods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'PATCH', 'POST', 'DELETE'],
    originRequestPolicyId: apiRequest.originRequestPolicyId,
    cachePolicyId: cloudfront.CachePolicy.CACHING_DISABLED.cachePolicyId,
  };
  const distribution = new cloudfront.CfnDistribution(stack, 'Distribution', {
    distributionConfig: {
      enabled: true,
      aliases: [domain, 'www.' + domain],
      priceClass: 'PriceClass_100',
      httpVersion: 'http2and3',
      ipv6Enabled: true,
      viewerCertificate: {
        acmCertificateArn: certificate.ref,
        sslSupportMethod: 'sni-only',
        minimumProtocolVersion: 'TLSv1.2_2021',
      },
      origins: [
        {
          id: 'static', domainName: bucket.bucketRegionalDomainName, originPath: '/static',
          originAccessControlId: staticOac.attrId, s3OriginConfig: { originAccessIdentity: '' },
        },
        {
          id: 'api', domainName: functionHost(functionUrl),
          connectionAttempts: 1, connectionTimeout: 3,
          originAccessControlId: apiOac.attrId,
          customOriginConfig: { originProtocolPolicy: 'https-only', originSslProtocols: ['TLSv1.2'], originReadTimeout: 10 },
        },
      ],
      defaultCacheBehavior: staticBehavior,
      cacheBehaviors: [
        ...['/search', '/search/'].map((pathPattern) => ({
          ...staticBehavior, pathPattern, cachePolicyId: searchCache.cachePolicyId,
          responseHeadersPolicyId: searchSecurity.responseHeadersPolicyId,
        })),
        ...['/api/profile', '/api/photo', '/api/web'].map((pathPattern) => ({
          ...apiBehavior, pathPattern, cachePolicyId: publicApi.cachePolicyId,
        })),
        { ...apiBehavior, pathPattern: '/api/*' },
      ],
      customErrorResponses: [400, 403, 404, 405, 414, 416, 500, 501, 502, 503, 504]
        .map((errorCode) => ({ errorCode, errorCachingMinTtl: 0 })),
    },
  });

  const distributionArn = stack.formatArn({
    service: 'cloudfront', region: '', resource: 'distribution', resourceName: distribution.ref,
    arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
  });
  deployRole.addToPolicy(new iam.PolicyStatement({
    actions: ['s3:ListBucket'],
    resources: [bucket.bucketArn],
    conditions: { StringLike: { 's3:prefix': ['static/', 'static/*'] } },
  }));
  deployRole.addToPolicy(new iam.PolicyStatement({
    actions: ['s3:GetObject', 's3:PutObject'],
    resources: [bucket.arnForObjects('static/*'), bucket.arnForObjects('releases/*')],
  }));
  deployRole.addToPolicy(new iam.PolicyStatement({
    actions: ['cloudformation:UpdateStack'],
    resources: [deploymentStackArn(stack)],
  }));
  deployRole.addToPolicy(new iam.PolicyStatement({
    actions: [
      'lambda:GetFunction', 'lambda:GetFunctionCodeSigningConfig', 'lambda:GetFunctionRecursionConfig',
      'lambda:GetFunctionScalingConfig', 'lambda:GetRuntimeManagementConfig', 'lambda:UpdateFunctionCode',
    ],
    resources: [api.functionArn],
  }));
  deployRole.addToPolicy(new iam.PolicyStatement({
    actions: ['cloudfront:CreateInvalidation', 'cloudfront:GetInvalidation'],
    resources: [distributionArn],
  }));
  bucket.addToResourcePolicy(new iam.PolicyStatement({
    principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
    actions: ['s3:GetObject'],
    resources: [bucket.arnForObjects('static/*')],
    conditions: { StringEquals: { 'AWS:SourceArn': distributionArn } },
  }));
  new lambda.CfnPermission(stack, 'CloudFrontFunctionUrl', {
    action: 'lambda:InvokeFunctionUrl', functionName: api.functionName, principal: 'cloudfront.amazonaws.com',
    functionUrlAuthType: 'AWS_IAM', sourceArn: distributionArn,
  });
  new lambda.CfnPermission(stack, 'CloudFrontInvoke', {
    action: 'lambda:InvokeFunction', functionName: api.functionName, principal: 'cloudfront.amazonaws.com',
    invokedViaFunctionUrl: true, sourceArn: distributionArn,
  });

  new budgets.CfnBudget(stack, 'Budget', {
    budget: {
      budgetName: 'googule-monthly-actual', budgetType: 'COST', timeUnit: 'MONTHLY',
      budgetLimit: { amount: 1, unit: 'USD' },
    },
    notificationsWithSubscribers: [0.5, 1].map((threshold) => ({
      notification: { comparisonOperator: 'GREATER_THAN', notificationType: 'ACTUAL', threshold, thresholdType: 'ABSOLUTE_VALUE' },
      subscribers: [{ address: email.valueAsString, subscriptionType: 'EMAIL' }],
    })),
  });
  new CfnOutput(stack, 'DistributionDomain', { value: distribution.attrDomainName });
  new CfnOutput(stack, 'DistributionId', { value: distribution.ref });
  new CfnOutput(stack, 'FunctionUrl', { value: functionUrl.attrFunctionUrl });
  return stack;
}

function functionHost(url: lambda.CfnUrl) {
  return Fn.select(2, Fn.split('/', url.attrFunctionUrl));
}

function deploymentStackArn(stack: Stack) {
  return stack.formatArn({
    service: 'cloudformation', resource: 'stack', resourceName: stack.stackName + '/*',
    arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
  });
}

function githubDeploymentRole(stack: Stack) {
  const issuer = 'token.actions.githubusercontent.com';
  const provider = new iam.CfnOIDCProvider(stack, 'GitHubOidc', {
    url: 'https://' + issuer,
    clientIdList: ['sts.amazonaws.com'],
  });
  const role = new iam.Role(stack, 'GitHubDeploy', {
    assumedBy: new iam.FederatedPrincipal(provider.ref, {
      StringEquals: {
        [issuer + ':aud']: 'sts.amazonaws.com',
        // GitHub includes immutable owner and repository IDs for this repository.
        [issuer + ':sub']: 'repo:mishalshanavas@70484516/googule.com@1512400335:ref:refs/heads/main',
      },
    }, 'sts:AssumeRoleWithWebIdentity'),
  });
  role.addToPolicy(new iam.PolicyStatement({
    actions: ['cloudformation:DescribeStacks', 'cloudformation:DescribeStackEvents'],
    resources: [deploymentStackArn(stack)],
  }));
  new CfnOutput(stack, 'GitHubDeployRoleArn', { value: role.roleArn });
  return role;
}
