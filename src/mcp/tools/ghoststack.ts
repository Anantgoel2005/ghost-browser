/**
 * GhostStack privacy & bypass MCP tools for Ghost Browser.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { send } from '../bridge.js'

export function registerGhostStackTools(server: McpServer): void {
  // ── ghost_get_status ────────────────────────────────────────────────────
  server.tool(
    'ghost_get_status',
    'Get the current GhostStack bypass and privacy status, including active engine, bypassed domains, and session statistics.',
    {},
    async () => {
      const result = await send('ghoststack.getStatus')
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2)
          }
        ]
      }
    }
  )

  // ── ghost_get_settings ──────────────────────────────────────────────────
  server.tool(
    'ghost_get_settings',
    'Get the current GhostStack settings (privacy level, enabled engines, etc.).',
    {},
    async () => {
      const result = await send('ghoststack.getSettings')
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2)
          }
        ]
      }
    }
  )

  // ── ghost_update_settings ───────────────────────────────────────────────
  server.tool(
    'ghost_update_settings',
    'Update GhostStack settings. Provide a partial settings object with only the fields to change.',
    {
      settings: z
        .object({
          iprawEnabled: z.boolean().optional(),
          preferQuic: z.boolean().optional(),
          echEnabled: z.boolean().optional(),
          trafficShapingEnabled: z.boolean().optional(),
          splitcastEnabled: z.boolean().optional(),
          splitcastFragments: z.union([z.literal(3), z.literal(5), z.literal(7)]).optional(),
          temporalEnabled: z.boolean().optional(),
          forceMode: z.enum(['auto', 'ipraw', 'splitcast', 'direct']).optional()
        })
        .describe('Partial GhostStack settings to update')
    },
    async ({ settings }) => {
      await send('ghoststack.updateSettings', { settings })
      return {
        content: [{ type: 'text', text: 'GhostStack settings updated' }]
      }
    }
  )

  // ── ghost_get_blocking_stats ────────────────────────────────────────────
  server.tool(
    'ghost_get_blocking_stats',
    'Get ad and tracker blocking statistics from GhostStack.',
    {},
    async () => {
      const result = await send('ghoststack.getBlockingStats')
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2)
          }
        ]
      }
    }
  )

  // ── ghost_clear_data ────────────────────────────────────────────────────
  server.tool(
    'ghost_clear_data',
    'Clear all browsing data (cookies, cache, local storage, etc.) from Ghost Browser.',
    {},
    async () => {
      await send('ghoststack.clearData')
      return {
        content: [{ type: 'text', text: 'All browsing data cleared' }]
      }
    }
  )
}
