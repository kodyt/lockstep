import express from "express";
import { createApp } from "./generated/app.js";

// The Supabase gateway removes /functions/v1, retaining /api. All routes
// (including auth, body limits and CORS) remain owned by the shared API.
export function createGateway(db, auth) {
  const gateway = express();
  gateway.disable("x-powered-by");
  gateway.use("/api", createApp(db, auth, { privacyFormat: "text" }));
  gateway.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });
  return gateway;
}
