#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { OuraApi } from './http.js';
import { registerTools } from './tools.js';

async function main() {
  const config = loadConfig();

  const server = new McpServer({ name: 'ourapayment', version: '0.1.0' });
  registerTools(server, new OuraApi(config), config.mode);

  await server.connect(new StdioServerTransport());

  // stdout belongs to the MCP transport — all logging goes to stderr.
  console.error(
    `[ourapayment-mcp] ready — ${config.mode} mode (${config.mode === 'live' ? 'read-only tools' : 'read + test-payment tools'}), API: ${config.baseUrl}`
  );
}

main().catch((e) => {
  console.error(`[ourapayment-mcp] ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
