// A map's key is made on the computer that publishes it and saved there before anything is sent, so
// that no lost answer or crash can leave a map nobody can delete. Its address comes from the key,
// so sending the same map again lands in the same place.
import { createHash, randomBytes } from "node:crypto";

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const LENGTH = 12;

export const newKey = () => randomBytes(24).toString("base64url");
export const isKey = (key: string | undefined): key is string => key !== undefined && /^[\w-]{32}$/.test(key);
export const isId = (id: string | undefined): id is string => id !== undefined && /^[A-Za-z0-9]{12}$/.test(id);

/** Links are unlisted, so an id is long enough that nobody finds one by guessing. */
export function idOf(key: string): string {
  let n = BigInt(`0x${createHash("sha256").update(`id:${key}`).digest("hex")}`);
  let id = "";
  for (; id.length < LENGTH; n /= BigInt(LETTERS.length)) id += LETTERS[Number(n % BigInt(LETTERS.length))];
  return id;
}
