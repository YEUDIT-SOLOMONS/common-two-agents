import { EFFORT, MAX_TURNS, MODEL, SYSTEM_PROMPT } from '../shared/config.js'
import { GUIDE } from '../shared/guide.js'
import { readGuide, searchItems } from '../shared/tools.js'

const API_URL = 'https://api.anthropic.com/v1/messages'

// 1. תיאור הכלים כ-JSON Schema שכותבים ביד
const TOOLS = [
  {
    name: 'search_items',
    description: 'חיפוש פריטים פנויים בקטלוג של common, להשכרה או למכירה ביד 2',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'מילת חיפוש קצרה, למשל: חצובה' },
        city: { type: 'string', description: 'עיר' },
        maxPrice: { type: 'number', description: 'מחיר מרבי בשקלים' },
        forSale: { type: 'boolean', description: 'true ליד 2, false להשכרה' },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_guide',
    description: 'הסבר איך עושים פעולה באתר, לפי נושא',
    input_schema: {
      type: 'object',
      properties: { topic: { type: 'string', enum: Object.keys(GUIDE) } },
      required: ['topic'],
    },
  },
]

// 2. בדיקת הקלט שהמודל שלח ובחירת הפונקציה המתאימה. בלי מעטפת אף אחד לא עושה זאת בשבילנו
export function resolveTool(name, input) {
  if (name === 'search_items') {
    if (typeof input.query !== 'string') throw new Error('query חייב להיות טקסט')
    if (input.city !== undefined && typeof input.city !== 'string') throw new Error('city חייב להיות טקסט')
    if (input.maxPrice !== undefined && typeof input.maxPrice !== 'number') throw new Error('maxPrice חייב להיות מספר')
    if (input.forSale !== undefined && typeof input.forSale !== 'boolean') throw new Error('forSale חייב להיות true או false')
    return searchItems
  }
  if (name === 'read_guide') {
    if (!Object.hasOwn(GUIDE, input.topic)) throw new Error('נושא לא מוכר')
    return readGuide
  }
  throw new Error(`כלי לא מוכר: ${name}`)
}

// 3. הרצת כלי אחד והחזרת התוצאה במבנה שה-API דורש
async function runTool(block, onTool) {
  onTool(block.name, block.input)
  try {
    const result = await resolveTool(block.name, block.input)(block.input)
    return { type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(result) }
  } catch (err) {
    return { type: 'tool_result', tool_use_id: block.id, content: err.message, is_error: true }
  }
}

// 4. קריאה ל-API, כולל ניסיון חוזר בעומס
async function callClaude(messages, fetchImpl) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM_PROMPT,
        output_config: { effort: EFFORT },
        tools: TOOLS,
        messages,
      }),
      signal: AbortSignal.timeout(120_000),
    })
    if (res.ok) return res.json()
    const retryable = res.status === 429 || res.status >= 500
    if (!retryable || attempt === 2) throw new Error(`שגיאת API ${res.status}: ${await res.text()}`)
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt))
  }
}

export function createPlainAgent({ onTool = () => {}, fetchImpl = fetch } = {}) {
  // 5. זיכרון השיחה: ה-API לא זוכר כלום, ולכן שולחים את כל ההיסטוריה בכל קריאה
  let history = []

  return {
    async ask(question) {
      const messages = [...history, { role: 'user', content: question }]

      // 6. לולאת הסוכנת: המודל מבקש כלי, אנחנו מריצים ומחזירים, עד שיש תשובה
      for (let turn = 1; turn <= MAX_TURNS; turn++) {
        const response = await callClaude(messages, fetchImpl)
        messages.push({ role: 'assistant', content: response.content })

        if (response.stop_reason === 'tool_use') {
          const calls = response.content.filter((block) => block.type === 'tool_use')
          const results = await Promise.all(calls.map((block) => runTool(block, onTool)))
          messages.push({ role: 'user', content: results })
          continue
        }
        if (response.stop_reason !== 'end_turn') throw new Error(`התשובה נעצרה: ${response.stop_reason}`)

        history = messages
        const text = response.content
          .filter((block) => block.type === 'text')
          .map((block) => block.text)
          .join('')
        return { text, turns: turn }
      }
      throw new Error('הסוכנת עברה את מספר הסבבים המותר')
    },
  }
}
