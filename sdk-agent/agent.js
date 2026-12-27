import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { EFFORT, MAX_TURNS, MODEL, SYSTEM_PROMPT } from '../shared/config.js'
import { GUIDE } from '../shared/guide.js'
import { readGuide, searchItems } from '../shared/tools.js'

const asText = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })

// 1. הכלים: הסכמה, בדיקת הקלט וההרצה מוגדרים יחד
const commonServer = () =>
  createSdkMcpServer({
    name: 'common',
    version: '1.0.0',
    tools: [
      tool(
        'search_items',
        'חיפוש פריטים פנויים בקטלוג של common, להשכרה או למכירה ביד 2',
        {
          query: z.string().describe('מילת חיפוש קצרה, למשל: חצובה'),
          city: z.string().optional().describe('עיר'),
          maxPrice: z.number().optional().describe('מחיר מרבי בשקלים'),
          forSale: z.boolean().optional().describe('true ליד 2, false להשכרה'),
        },
        async (input) => asText(await searchItems(input)),
      ),
      tool(
        'read_guide',
        'הסבר איך עושים פעולה באתר, לפי נושא',
        { topic: z.enum(Object.keys(GUIDE)) },
        async (input) => asText(await readGuide(input)),
      ),
    ],
  })

export function createSdkAgent({ onTool = () => {} } = {}) {
  // 2. זיכרון השיחה: שומרים רק מזהה, וה-SDK טוען את ההיסטוריה
  let sessionId

  return {
    async ask(question) {
      // 3. הלולאה, הניסיונות החוזרים והרצת הכלים קורים בתוך query
      const stream = query({
        prompt: question,
        options: {
          model: MODEL,
          effort: EFFORT,
          systemPrompt: SYSTEM_PROMPT,
          maxTurns: MAX_TURNS,
          resume: sessionId,
          mcpServers: { common: commonServer() },
          allowedTools: ['mcp__common__search_items', 'mcp__common__read_guide'],
          // המעטפת מגיעה עם כלים לקבצים ולמסוף ועם הגדרות מהמחשב. הסוכנת הזו לא צריכה אותם
          tools: [],
          settingSources: [],
          strictMcpConfig: true,
          permissionMode: 'dontAsk',
        },
      })

      for await (const message of stream) {
        if (message.type === 'assistant') {
          for (const block of message.message.content) {
            if (block.type === 'tool_use') onTool(block.name.replace('mcp__common__', ''), block.input)
          }
        }
        if (message.type === 'result') {
          if (message.subtype !== 'success' || message.is_error) {
            throw new Error(`הסוכנת נעצרה: ${message.result ?? message.subtype}`)
          }
          sessionId = message.session_id
          return { text: message.result, turns: message.num_turns }
        }
      }
      throw new Error('לא התקבלה תשובה')
    },
  }
}
