import { createInterface } from 'node:readline'

export async function runCli(title, createAgent) {
  if (!process.env.ANTHROPIC_API_KEY) {
    try {
      process.loadEnvFile()
    } catch {
      // אין קובץ .env
    }
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('חסר מפתח: העתיקי את .env.example לקובץ .env ומלאי ANTHROPIC_API_KEY')
    process.exitCode = 1
    return
  }

  const agent = createAgent({ onTool: (name, input) => console.log(`  [כלי] ${name} ${JSON.stringify(input)}`) })
  const question = process.argv.slice(2).join(' ')
  if (question) {
    console.log((await agent.ask(question)).text)
    return
  }

  console.log(`${title}. לסיום: exit`)
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const prompt = () => process.stdout.write('\nשאלה: ')
  prompt()
  for await (const input of rl) {
    const line = input.trim()
    if (line === 'exit') break
    if (line) {
      try {
        console.log((await agent.ask(line)).text)
      } catch (err) {
        console.error(`שגיאה: ${err.message}`)
      }
    }
    prompt()
  }
  rl.close()
}
