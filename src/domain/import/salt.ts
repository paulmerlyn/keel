/**
 * Local account-number salt.
 *
 * Account numbers are local-only identifiers. They are hashed with a local
 * salt so the same account matches across imports without the raw number ever
 * being stored, logged, or returned. The salt lives in the environment and is
 * never committed.
 */
export function resolveAccountSalt(source: "real" | "demo"): string | null {
  const configured = process.env.KEEL_ACCOUNT_SALT;
  if (typeof configured === "string" && configured.trim() !== "") {
    return configured.trim();
  }
  if (source === "demo") {
    // Demo data is synthetic; a fixed salt keeps demo imports reproducible.
    return "keel-demo-salt";
  }
  return null;
}
