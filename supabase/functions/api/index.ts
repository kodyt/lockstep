import { createClient } from "@supabase/supabase-js";
import { getCredentials } from "./credentials.ts";
import { createGateway } from "./gateway.js";

const { url, secret, publicKey } = getCredentials((name) => Deno.env.get(name));
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(url, secret, options);
const auth = createClient(url, publicKey, options);

createGateway(db, auth).listen(3000);
