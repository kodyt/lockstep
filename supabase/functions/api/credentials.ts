// Supabase injects these credentials. Never read mobile environment variables
// or print the raw values. Support named keys, single-key local CLI, and legacy JWTs.
type Env = (name: string) => string | undefined;

function key(env: Env, dictionary: string, single: string, legacy: string) {
  const raw = env(dictionary);
  if (raw) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error(`Invalid ${dictionary} configuration`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`Invalid ${dictionary} configuration`);
    }
    if (typeof parsed.default === "string" && parsed.default) return parsed.default;
  }
  return env(single) || env(legacy);
}

function legacyRole(jwt: string): string | undefined {
  try {
    const parts = jwt.split(".");
    if (parts.length !== 3) return undefined;
    return JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))).role;
  } catch {
    return undefined;
  }
}

export function getCredentials(env: Env) {
  const url = env("SUPABASE_URL");
  const secret = key(env, "SUPABASE_SECRET_KEYS", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = key(env, "SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_ANON_KEY");
  if (!url || !secret || !publicKey || secret === publicKey) {
    throw new Error("Missing distinct server and public Supabase credentials");
  }
  if (!secret.startsWith("sb_secret_") && legacyRole(secret) !== "service_role") {
    throw new Error("Invalid server Supabase credential type");
  }
  if (!publicKey.startsWith("sb_publishable_") && legacyRole(publicKey) !== "anon") {
    throw new Error("Invalid public Supabase credential type");
  }
  return { url, secret, publicKey };
}
