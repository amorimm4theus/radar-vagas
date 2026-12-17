#!/usr/bin/env -S node --import tsx
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createRadarServer } from "./server.js";

try {
  const server = createRadarServer({
    ...(process.env.RADAR_URL ? { baseUrl: process.env.RADAR_URL } : {}),
  });
  await server.connect(new StdioServerTransport());
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
