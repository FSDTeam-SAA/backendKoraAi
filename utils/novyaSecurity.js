import crypto from "crypto";

export const crypto_ = {
  sha256: (data) => crypto.createHash("sha256").update(data).digest("hex"),
  hmac: (secret, payload) => crypto.createHmac("sha256", secret).update(payload).digest("hex"),
  randomToken: (bytes = 32) => crypto.randomBytes(bytes).toString("base64url"),
  safeEqual: (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); },
};
