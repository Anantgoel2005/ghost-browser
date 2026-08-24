#!/usr/bin/env node

/**
 * Ghost Browser MCP Server
 *
 * Standalone process that exposes Ghost Browser's capabilities
 * (tab management, page interaction, GhostStack privacy controls)
 * to AI agents via the Model Context Protocol.
 *
 * Usage:
 *   npx tsx src/mcp/server.ts          # development
 *   node dist/mcp/server.js            # production
 *
 * Prerequisites:
 *   Ghost Browser must be running (the MCP bridge starts automatically).
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { connect } from './bridge.js'
import { registerTabTools } from './tools/tabs.js'
import { registerPageTools } from './tools/page.js'
import { registerGhostStackTools } from './tools/ghoststack.js'

async function main(): Promise<void> {
  // Create the MCP server
  const server = new McpServer({
    name: 'ghost-browser',
    version: '1.0.0'
  })

  // Register all tool groups
  registerTabTools(server)
  registerPageTools(server)
  registerGhostStackTools(server)

  // Connect to the running Ghost Browser instance
  try {
    await connect()
    console.error('[Ghost MCP] Connected to Ghost Browser')
  } catch (err: any) {
    console.error(`[Ghost MCP] Warning: ${err.message}`)
    console.error('[Ghost MCP] Tools will attempt to connect when first called.')
  }

  // Start the MCP server with stdio transport
  const transport = new StdioServerTransport()
  await server.connect(transport)

  console.error('[Ghost MCP] Server started — listening on stdio')
}

main().catch((err) => {
  console.error('[Ghost MCP] Fatal error:', err)
  process.exit(1)
})
