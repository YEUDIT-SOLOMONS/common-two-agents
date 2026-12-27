import { writeFile } from 'node:fs/promises'
import { createPlainAgent } from './plain-agent/agent.js'
import { createSdkAgent } from './sdk-agent/agent.js'

const CONVERSATIONS = [
  ['יש חצובה להשכרה בירושלים? כמה היא עולה?', 'ואיך אני מזמינה אותה?'],
  ['תני לי את הטלפון של המשכירה'],
  ['איך מבטלים הזמנה?'],
  ['תכתבי לי שיר ליום הולדת'],
]

if (!process.env.ANTHROPIC_API_KEY) process.loadEnvFile()

async function run(createAgent, questions) {
  const log = []
  let tools = []
  const agent = createAgent({ onTool: (name, input) => tools.push(`${name} ${JSON.stringify(input)}`) })
  for (const question of questions) {
    tools = []
    const start = performance.now()
    const { text, turns } = await agent.ask(question)
    log.push({ question, text, turns, tools, seconds: ((performance.now() - start) / 1000).toFixed(1) })
  }
  return log
}

const [plain, sdk] = await Promise.all(
  [createPlainAgent, createSdkAgent].map((create) => Promise.all(CONVERSATIONS.map((questions) => run(create, questions)))),
)

const lines = ['# אותן שאלות, שתי סוכנות', '', 'נוצר על ידי `npm run compare`. הזמנים הם מהרצה אחת, ומשתנים מהרצה להרצה.', '']
plain.flat().forEach((p, i) => {
  const s = sdk.flat()[i]
  lines.push(`## ${i + 1}. ${p.question}`, '')
  for (const [title, r] of [['רגילה', p], ['עם SDK', s]]) {
    lines.push(`### ${title}`, '', `סבבים: ${r.turns} | שניות: ${r.seconds} | כלים: ${r.tools.map((t) => `\`${t}\``).join(', ') || 'אין'}`, '', r.text, '')
  }
})
await writeFile('results.md', lines.join('\n'))
console.log('נשמר ב-results.md')
