import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const PASSWORD_KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function derivePasswordKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, PASSWORD_KEY_LENGTH, SCRYPT_OPTIONS, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export function createSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const key = await derivePasswordKey(password, salt);
  return `scrypt$16384$8$1$${salt}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt"
    || parts[1] !== "16384" || parts[2] !== "8" || parts[3] !== "1"
    || !/^[0-9a-f]{32}$/.test(parts[4])
    || !/^[0-9a-f]{128}$/.test(parts[5])) {
    throw new Error("Stored password hash has an unsupported format");
  }

  const actual = await derivePasswordKey(password, parts[4]);
  const expected = Buffer.from(parts[5], "hex");
  return timingSafeEqual(actual, expected);
}
