import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

const getEncryptionKey = () => {
  const rawKey = process.env.EMAIL_TOKEN_ENCRYPTION_KEY;

  if (!rawKey) {
    throw new Error("EMAIL_TOKEN_ENCRYPTION_KEY is required");
  }

  if (/^[a-f0-9]{64}$/i.test(rawKey)) {
    return Buffer.from(rawKey, "hex");
  }

  const base64Key = Buffer.from(rawKey, "base64");
  if (base64Key.length === 32) {
    return base64Key;
  }

  if (rawKey.length === 32) {
    return Buffer.from(rawKey, "utf8");
  }

  throw new Error(
    "EMAIL_TOKEN_ENCRYPTION_KEY must be 32 utf8 chars, 32 base64 bytes, or 64 hex chars"
  );
};

export const encryptJson = (value) => {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getEncryptionKey(), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });

  const plaintext = JSON.stringify(value);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return [
    "v1",
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
};

export const decryptJson = (encryptedValue) => {
  if (!encryptedValue) {
    return null;
  }

  const [version, iv, authTag, encrypted] = String(encryptedValue).split(".");
  if (version !== "v1" || !iv || !authTag || !encrypted) {
    throw new Error("Invalid encrypted token payload");
  }

  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    getEncryptionKey(),
    Buffer.from(iv, "base64url"),
    { authTagLength: AUTH_TAG_LENGTH }
  );
  decipher.setAuthTag(Buffer.from(authTag, "base64url"));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encrypted, "base64url")),
    decipher.final(),
  ]);

  return JSON.parse(decrypted.toString("utf8"));
};
