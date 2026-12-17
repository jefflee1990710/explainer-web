import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Binary v1: versioned magic, 12-byte nonce, 16-byte GCM tag, encrypted XML.
const header = Buffer.from('SCDL\x01');
const nonceEnd = header.length + 12;
const bodyStart = nonceEnd + 16;

function fileKey(secret: string | undefined) {
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw new Error('Invalid SCDL_ENCRYPTION_KEY');
  return Buffer.from(secret, 'hex');
}

export function encryptScdl(xml: string, secret = process.env.SCDL_ENCRYPTION_KEY) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', fileKey(secret), nonce);
  cipher.setAAD(header);
  const body = cipher.update(xml, 'utf8');
  const end = cipher.final();
  return Buffer.concat([header, nonce, cipher.getAuthTag(), body, end]);
}

export function decryptScdl(file: Buffer, secret = process.env.SCDL_ENCRYPTION_KEY) {
  if (file.length <= bodyStart || !file.subarray(0, header.length).equals(header)) throw new Error('Invalid SCDL file');
  const decipher = createDecipheriv('aes-256-gcm', fileKey(secret), file.subarray(header.length, nonceEnd));
  decipher.setAAD(header);
  decipher.setAuthTag(file.subarray(nonceEnd, bodyStart));
  return Buffer.concat([decipher.update(file.subarray(bodyStart)), decipher.final()]).toString('utf8');
}
