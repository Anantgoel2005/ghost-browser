/**
 * Tab management MCP tools for Ghost Browser.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { send } from '../bridge.js'

export function registerTabTools(server: McpServer): void {
  // ── ghost_list_tabs ─────────────────────────────────────────────────────
  server.tool(
    'ghost_list_tabs',
    'List all open tabs in Ghost Browser with their current state (URL, title, loading status, etc.)',
    {},
    async () => {
      const result = await send('tabs.list')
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

  // ── ghost_new_tab ───────────────────────────────────────────────────────
  server.tool(
    'ghost_new_tab',
    'Open a new tab in Ghost Browser. Optionally provide a URL to navigate to.',
    {
      url: z.string().optional().describe('URL to open in the new tab. Defaults to a blank new tab.')
    },
    async ({ url }) => {
      const result = await send('tabs.create', { url })
      return {
        content: [
          {
            type: 'text',
            text: `Created new tab: ${result.tabId}${url ? ` → ${url}` : ''}`
          }
        ]
      }
    }
  )

  // ── ghost_close_tab ─────────────────────────────────────────────────────
  server.tool(
    'ghost_close_tab',
    'Close a tab by its ID.',
    {
      tabId: z.string().describe('ID of the tab to close (e.g. "tab-1")')
    },
    async ({ tabId }) => {
      await send('tabs.close', { tabId })
      return {
        content: [{ type: 'text', text: `Closed tab: ${tabId}` }]
      }
    }
  )

  // ── ghost_switch_tab ────────────────────────────────────────────────────
  server.tool(
    'ghost_switch_tab',
    'Switch the active/visible tab to the specified tab ID.',
    {
      tabId: z.string().describe('ID of the tab to switch to')
    },
    async ({ tabId }) => {
      await send('tabs.switch', { tabId })
      return {
        content: [{ type: 'text', text: `Switched to tab: ${tabId}` }]
      }
    }
  )

  // ── ghost_navigate ──────────────────────────────────────────────────────
  server.tool(
    'ghost_navigate',
    'Navigate a tab to a URL. If no tabId is provided, navigates the active tab.',
    {
      url: z.string().describe('URL to navigate to'),
      tabId: z
        .string()
        .optional()
        .describe('Tab ID to navigate. Defaults to the currently active tab.')
    },
    async ({ url, tabId }) => {
      const result = await send('tabs.navigate', { url, tabId })
      return {
        content: [
          {
            type: 'text',
            text: `Navigating ${result.tabId} to ${url}`
          }
        ]
      }
    }
  )

  // ── ghost_go_back ───────────────────────────────────────────────────────
  server.tool(
    'ghost_go_back',
    'Go back in the navigation history of a tab.',
    {
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.')
    },
    async ({ tabId }) => {
      await send('tabs.back', { tabId })
      return {
        content: [{ type: 'text', text: 'Navigated back' }]
      }
    }
  )

  // ── ghost_go_forward ────────────────────────────────────────────────────
  server.tool(
    'ghost_go_forward',
    'Go forward in the navigation history of a tab.',
    {
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.')
    },
    async ({ tabId }) => {
      await send('tabs.forward', { tabId })
      return {
        content: [{ type: 'text', text: 'Navigated forward' }]
      }
    }
  )

  // ── ghost_reload ────────────────────────────────────────────────────────
  server.tool(
    'ghost_reload',
    'Reload the current page in a tab.',
    {
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.')
    },
    async ({ tabId }) => {
      await send('tabs.reload', { tabId })
      return {
        content: [{ type: 'text', text: 'Reloaded tab' }]
      }
    }
  )
}
