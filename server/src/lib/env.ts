/**
 * env.ts
 * ---------------------------------------------------------------------------
 * Loads the .env file once at startup and exposes a single typed `env`
 * object that the rest of the codebase imports. Centralising env access
 * here means no other file ever touches `process.env` directly, so a missing
 * variable surfaces as a clear startup error instead of an undefined value
 * deep inside a request handler.
 *
 * AWS keys are optional. When AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY
 * are both set (plus AWS_SESSION_TOKEN for temporary keys) they are used
 * as-is; when neither is set, `awsCredentials` is undefined and the S3
 * client falls back to the default AWS credential chain, which picks up an
 * Elastic Beanstalk / EC2 instance role or a local `aws configure` profile.
 * Setting only one of the two keys is almost always a mistake, so it stops
 * startup with a clear error.
 *
 * TRUST_PROXY is the number of proxies in front of the app whose
 * X-Forwarded-For header Express should trust, so `req.ip` (used by the
 * login rate limiter) is the real visitor and not the proxy. It defaults to
 * 1 in production (Elastic Beanstalk's nginx) and 0 locally, where nothing
 * sits in front and the header could be forged.
 */

import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback = ''): string {
  return process.env[name]?.trim() || fallback;
}

interface AwsCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

function awsCredentials(): AwsCredentials | undefined {
  const accessKeyId = optional('AWS_ACCESS_KEY_ID');
  const secretAccessKey = optional('AWS_SECRET_ACCESS_KEY');
  if (!accessKeyId && !secretAccessKey) {
    return undefined;
  }
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      'Set both AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY, or neither to use the default AWS credential chain (for example an instance role)'
    );
  }
  const sessionToken = optional('AWS_SESSION_TOKEN');
  return sessionToken ? { accessKeyId, secretAccessKey, sessionToken } : { accessKeyId, secretAccessKey };
}

const nodeEnv = optional('NODE_ENV', 'development');

export const env = {
  port: Number(optional('PORT', '4000')),
  nodeEnv,
  trustProxy: Number(optional('TRUST_PROXY', nodeEnv === 'production' ? '1' : '0')),

  mongoUri: required('MONGODB_URI'),

  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: optional('JWT_EXPIRES_IN', '7d'),

  awsRegion: required('AWS_REGION'),
  awsCredentials: awsCredentials(),
  s3Bucket: required('S3_BUCKET'),
  cloudfrontDomain: required('CLOUDFRONT_DOMAIN'),

  corsOrigins: optional('CORS_ORIGINS', 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
