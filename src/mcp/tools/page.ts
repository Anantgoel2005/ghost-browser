/**
 * Page interaction MCP tools for Ghost Browser.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { send } from '../bridge.js'

export function registerPageTools(server: McpServer): void {
  // ── ghost_get_page_content ──────────────────────────────────────────────
  server.tool(
    'ghost_get_page_content',
    'Extract the text or HTML content from a tab. Returns the full page text by default, or the selected text if any.',
    {
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.'),
      format: z
        .enum(['text', 'html'])
        .optional()
        .describe('Output format. "text" returns readable text (default), "html" returns raw HTML.')
    },
    async ({ tabId, format }) => {
      const result = await send('page.getContent', { tabId, format })
      return {
        content: [
          {
            type: 'text',
            text: result.content
          }
        ]
      }
    }
  )

  // ── ghost_screenshot ────────────────────────────────────────────────────
  server.tool(
    'ghost_screenshot',
    'Capture a screenshot of a tab. Returns a base64-encoded PNG image.',
    {
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.')
    },
    async ({ tabId }) => {
      const result = await send('page.screenshot', { tabId })
      return {
        content: [
          {
            type: 'image',
            data: result.base64,
            mimeType: result.mimeType
          }
        ]
      }
    }
  )

  // ── ghost_execute_js ────────────────────────────────────────────────────
  server.tool(
    'ghost_execute_js',
    'Execute JavaScript code in a tab and return the result. The code runs in the page context.',
    {
      code: z.string().describe('JavaScript code to execute in the page context'),
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.')
    },
    async ({ code, tabId }) => {
      const result = await send('page.executeJs', { code, tabId })
      return {
        content: [
          {
            type: 'text',
            text:
              result.result !== null && result.result !== undefined
                ? JSON.stringify(result.result, null, 2)
                : '(no return value)'
          }
        ]
      }
    }
  )

  // ── ghost_click ─────────────────────────────────────────────────────────
  server.tool(
    'ghost_click',
    'Click on an element in a tab by CSS selector.',
    {
      selector: z.string().describe('CSS selector of the element to click'),
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.')
    },
    async ({ selector, tabId }) => {
      await send('page.click', { selector, tabId })
      return {
        content: [{ type: 'text', text: `Clicked element: ${selector}` }]
      }
    }
  )

  // ── ghost_type ──────────────────────────────────────────────────────────
  server.tool(
    'ghost_type',
    'Type text into an input element in a tab by CSS selector.',
    {
      selector: z.string().describe('CSS selector of the input element'),
      text: z.string().describe('Text to type into the element'),
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.')
    },
    async ({ selector, text, tabId }) => {
      await send('page.type', { selector, text, tabId })
      return {
        content: [{ type: 'text', text: `Typed "${text}" into ${selector}` }]
      }
    }
  )

  // ── ghost_wait_for ──────────────────────────────────────────────────────
  server.tool(
    'ghost_wait_for',
    'Wait for a CSS selector to appear on the page. Returns whether the element was found within the timeout.',
    {
      selector: z.string().describe('CSS selector to wait for'),
      timeout: z
        .number()
        .optional()
        .describe('Maximum time to wait in milliseconds (default: 10000)'),
      tabId: z.string().optional().describe('Tab ID. Defaults to active tab.')
    },
    async ({ selector, timeout, tabId }) => {
      const result = await send('page.waitFor', { selector, timeout, tabId })
      return {
        content: [
          {
            type: 'text',
            text: result.found
              ? `Element found: ${selector}`
              : `Timeout: element not found: ${selector}`
          }
        ]
      }
    }
  )
}
