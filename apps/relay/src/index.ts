/** Vercel Node.js entry. The region (Mumbai) and time limit are set in scripts/build.mjs. */
import type { IncomingMessage, ServerResponse } from "node:http";
import { relay } from "./relay.js";

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { status, body } = await relay(
    { method: req.method, url: req.url, authorization: req.headers.authorization },
    process.env.CWC_RELAY_SECRET,
  );
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}
