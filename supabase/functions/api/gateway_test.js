import assert from "node:assert/strict";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { Buffer } from "node:buffer";
import { createGateway } from "./gateway.js";
import { getCredentials } from "./credentials.ts";
import { privacyText } from "./generated/privacy.js";

Deno.test("reads managed keys, local single keys and legacy keys without exposing them", () => {
  const url = "https://example.supabase.co";
  const secret = "sb_secret_test";
  const publicKey = "sb_publishable_test";
  const read = (extra) => (name) => ({ SUPABASE_URL: url, ...extra })[name];
  assert.deepEqual(getCredentials(read({
    SUPABASE_SECRET_KEYS: JSON.stringify({ default: secret }),
    SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: publicKey }),
  })), { url, secret, publicKey });
  assert.deepEqual(getCredentials(read({
    SUPABASE_SECRET_KEY: secret, SUPABASE_PUBLISHABLE_KEY: publicKey,
  })), { url, secret, publicKey });
  const legacy = (role) => "header." + btoa(JSON.stringify({ role })) + ".signature";
  assert.deepEqual(getCredentials(read({
    SUPABASE_SERVICE_ROLE_KEY: legacy("service_role"),
    SUPABASE_ANON_KEY: legacy("anon"),
  })), { url, secret: legacy("service_role"), publicKey: legacy("anon") });
  assert.throws(() => getCredentials(read({ SUPABASE_SECRET_KEY: secret })));
  assert.throws(() => getCredentials(read({
    SUPABASE_SECRET_KEY: publicKey, SUPABASE_PUBLISHABLE_KEY: secret,
  })));
  assert.throws(() => getCredentials(read({
    SUPABASE_SECRET_KEY: secret, SUPABASE_PUBLISHABLE_KEY: legacy("service_role"),
  })));
  assert.throws(() => getCredentials(read({ SUPABASE_SECRET_KEYS: "invalid JSON" })));
});

Deno.test("privacy fallback is readable and uses approved support address", () => {
  const body = privacyText("<script>bad</script>");
  assert.match(body, /Lockstep Privacy Policy/);
  assert.match(body, /Apple Health/);
  assert.match(body, /lockstephelp@gmail\.com/);
  assert.doesNotMatch(body, /<script>/);
});

Deno.test("Deno Express gateway preserves public routes, auth and request validation", async () => {
  let verified = 0;
  let dbReads = 0;
  const auth = {
    auth: {
      getUser: async (token) => {
        verified++;
        return token === "valid-test-token"
          ? { data: { user: { id: "alice" } }, error: null }
          : { data: {}, error: { status: 401 } };
      },
    },
  };
  const db = {
    from(table) {
      dbReads++;
      assert.equal(table, "users");
      return {
        select() { return this; },
        eq(key, value) {
          assert.equal(key, "id");
          assert.equal(value, "alice");
          return this;
        },
        async maybeSingle() {
          return { data: { id: "alice", name: "Alice", daily_goal: 8000 }, error: null };
        },
      };
    },
  };

  const gateway = createGateway(db, auth);
  // Use the real Express router without opening a network socket.
  // This works in restricted development sandboxes and never touches Supabase.
  const request = (path, options = {}) => new Promise((resolve, reject) => {
    const socket = new Socket();
    const req = new IncomingMessage(socket);
    req.method = options.method || "GET";
    req.url = path;
    req.headers = Object.fromEntries(Object.entries(options.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (options.body !== undefined) {
      const buffer = Buffer.from(options.body);
      req.headers["content-length"] = String(buffer.length);
      req.push(buffer);
    }
    req.push(null);
    const res = new ServerResponse(req);
    const chunks = [];
    res.write = (chunk, encoding) => { chunks.push(Buffer.from(chunk, encoding)); return true };
    res.end = (chunk, encoding) => {
      if (chunk) chunks.push(Buffer.from(chunk, typeof encoding === "string" ? encoding : undefined));
      const raw = Buffer.concat(chunks).toString();
      socket.destroy();
      resolve({
        status: res.statusCode,
        headers: new Headers(res.getHeaders()),
        text: async () => raw,
        json: async () => JSON.parse(raw),
      });
      return res;
    };
    res.on("error", reject);
    gateway(req, res);
  });
  const health = await request("/api/v1/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
  const privacy = await request("/api/v1/privacy");
  assert.equal(privacy.status, 200);
  assert.match(privacy.headers.get("content-type"), /^text\/plain/);
  assert.match(await privacy.text(), /Lockstep Privacy Policy/);
  const support = await request("/api/v1/support");
  assert.equal(support.status, 200);
  assert.match(support.headers.get("content-type"), /^text\/plain/);
  assert.match(await support.text(), /Lockstep Support/);
  assert.equal(verified, 0);
  const rejected = await request("/api/v1/me");
  assert.equal(rejected.status, 401);
  await rejected.json();
  const invalid = await request("/api/v1/me", { headers: { Authorization: "Bearer invalid" } });
  assert.equal(invalid.status, 401);
  await invalid.json();
  const headers = { Authorization: "Bearer valid-test-token", "Content-Type": "application/json" };
  const spoofed = await request("/api/v1/me?userId=bob", { headers });
  assert.equal(spoofed.status, 403);
  await spoofed.json();
  assert.equal(dbReads, 0);
  const me = await request("/api/v1/me", { headers });
  assert.equal(me.status, 200);
  assert.equal(me.headers.get("cache-control"), "no-store");
  assert.equal((await me.json()).id, "alice");
  assert.equal(dbReads, 1);
  const missing = await request("/v1/health");
  assert.equal(missing.status, 404);
  await missing.json();
  const malformed = await request("/api/v1/steps/sync", { method: "POST", headers, body: "{" });
  assert.equal(malformed.status, 400);
  await malformed.json();
  const large = await request("/api/v1/steps/sync", { method: "POST", headers, body: JSON.stringify({ padding: "x".repeat(33000) }) });
  assert.equal(large.status, 413);
  await large.json();
  const deleteMe = await request("/api/v1/me", { method: "DELETE", headers, body: "{}" });
  assert.equal(deleteMe.status, 400);
  await deleteMe.json();
  const preflight = await request("/api/v1/me", {
    method: "OPTIONS", headers: { Origin: "https://example.test", "Access-Control-Request-Method": "GET" },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "*");
});
