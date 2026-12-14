/**
 * s3.ts
 * ---------------------------------------------------------------------------
 * Thin wrapper around AWS S3. Exposes three helpers:
 *
 *   - `createUploadTicket`: builds a short-lived presigned POST (a URL plus
 *     signed form fields) the browser uses to upload a file directly to S3,
 *     so the Express server never proxies image bytes. The signed policy is
 *     enforced by S3 itself: the upload must be at most 10 MB, its
 *     Content-Type must start with `image/`, and it can only be written to
 *     the one key handed out here. The bucket stays private.
 *
 *   - `findUploadedImage`: asks S3 (HeadObject) whether an uploaded object
 *     really exists before a memory is saved for it. Without
 *     s3:ListBucket permission S3 answers 403 instead of 404 for a missing
 *     key, so both are treated as "not uploaded".
 *
 *   - `uploadOrigin`: the https origin the browser posts uploads to, used
 *     by the Content-Security-Policy in index.ts. Bucket names with dots
 *     use the path-style host, as the SDK does, because a dotted
 *     virtual-hosted name would not match S3's TLS certificate.
 *
 *   - `imageUrlFor`: turns an S3 object key into the public CloudFront URL
 *     the browser uses to load the image. The bucket itself is private;
 *     CloudFront (via Origin Access Control) is the only reader, so images
 *     are served fast from the CDN without ever exposing the bucket.
 *
 * The client uses the AWS keys from env.ts when they are set, and otherwise
 * the SDK's default credential chain (instance role, shared profile), so
 * no fixed keys are needed on AWS.
 *
 * `ALLOWED_EXTENSIONS` and `MAX_UPLOAD_BYTES` are shared with the routes so
 * the request validation and the S3 policy always agree.
 */

import { S3Client, HeadObjectCommand } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { v4 as uuid } from 'uuid';
import { env } from './env';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'] as const;
export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

const UPLOAD_TICKET_SECONDS = 300;

const s3 = new S3Client(
  env.awsCredentials
    ? { region: env.awsRegion, credentials: env.awsCredentials }
    : { region: env.awsRegion }
);

export interface UploadTicket {
  url: string;
  fields: Record<string, string>;
  s3Key: string;
}

export async function createUploadTicket(params: {
  userId: string;
  contentType: string;
  fileExtension: AllowedExtension;
}): Promise<UploadTicket> {
  const s3Key = `memories/${params.userId}/${uuid()}.${params.fileExtension}`;

  const { url, fields } = await createPresignedPost(s3, {
    Bucket: env.s3Bucket,
    Key: s3Key,
    Conditions: [
      ['content-length-range', 1, MAX_UPLOAD_BYTES],
      ['starts-with', '$Content-Type', 'image/'],
    ],
    Fields: { 'Content-Type': params.contentType },
    Expires: UPLOAD_TICKET_SECONDS,
  });

  return { url, fields, s3Key };
}

export interface UploadedImage {
  contentType: string;
  size: number;
}

export async function findUploadedImage(s3Key: string): Promise<UploadedImage | null> {
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: env.s3Bucket, Key: s3Key }));
    return { contentType: head.ContentType ?? '', size: head.ContentLength ?? 0 };
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404 || status === 403) {
      return null;
    }
    throw err;
  }
}

export function uploadOrigin(): string {
  const regionalHost = `s3.${env.awsRegion}.amazonaws.com`;
  return env.s3Bucket.includes('.')
    ? `https://${regionalHost}`
    : `https://${env.s3Bucket}.${regionalHost}`;
}

export function imageUrlFor(s3Key: string): string {
  return `https://${env.cloudfrontDomain}/${s3Key}`;
}
