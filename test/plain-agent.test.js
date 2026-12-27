import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPlainAgent, resolveTool } from '../plain-agent/agent.js'
import { filterItems } from '../shared/tools.js'

const item = (over) => ({ name: 'חצובה', description: '', status: 'Available', sold: false, forSale: false, dailyPrice: 20, salePrice: 0, city: 'ירושלים', ownerId: 'x', street: 'רחוב', ...over })

test('סינון לפי עיר, מחיר ומצב, בלי לחשוף פרטי משכירה', () => {
  const items = [item(), item({ city: 'אשדוד' }), item({ dailyPrice: 90 }), item({ status: 'Rented' }), item({ forSale: true, salePrice: 30 })]
  const result = filterItems(items, { query: 'חצובה', city: 'ירושלים', maxPrice: 50 })
  assert.deepEqual(result, { total: 1, items: [{ name: 'חצובה', price: 20, priceType: 'שקלים ליום', city: 'ירושלים' }] })
  assert.equal(filterItems(items, { query: 'חצובה', forSale: true }).total, 1)
})

test('קלט שגוי נדחה', () => {
  assert.throws(() => resolveTool('search_items', { query: 5 }))
  assert.throws(() => resolveTool('read_guide', { topic: 'toString' }))
  assert.throws(() => resolveTool('delete_all', {}))
})

function fakeApi(...responses) {
  const bodies = []
  const fetchImpl = async (_url, init) => {
    bodies.push(JSON.parse(init.body))
    const next = responses.shift()
    return next.status ? new Response('עומס', { status: next.status }) : Response.json(next)
  }
  return { bodies, fetchImpl }
}
const answer = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] })
const call = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name, input }] })

test('הלולאה מריצה כלי, מחזירה תוצאה וזוכרת את השיחה', async () => {
  const { bodies, fetchImpl } = fakeApi(call('read_guide', { topic: 'changes' }), answer('עד 24 שעות'), answer('שוב'))
  const agent = createPlainAgent({ fetchImpl })
  assert.deepEqual(await agent.ask('איך מבטלים?'), { text: 'עד 24 שעות', turns: 2 })
  const result = bodies[1].messages.at(-1).content[0]
  assert.equal(result.tool_use_id, 't1')
  assert.match(result.content, /24 שעות/)
  await agent.ask('ועוד?')
  assert.equal(bodies[2].messages.length, 5)
})

test('כלי שנכשל חוזר למודל כשגיאה', async () => {
  const { bodies, fetchImpl } = fakeApi(call('read_guide', { topic: 'אין' }), answer('לא בטוחה'))
  await createPlainAgent({ fetchImpl }).ask('שאלה')
  assert.equal(bodies[1].messages.at(-1).content[0].is_error, true)
})

test('ניסיון חוזר בעומס, וסירוב נזרק כשגיאה', async () => {
  const busy = fakeApi({ status: 529 }, answer('הנה'))
  assert.equal((await createPlainAgent({ fetchImpl: busy.fetchImpl }).ask('שאלה')).text, 'הנה')
  const refused = fakeApi({ stop_reason: 'refusal', content: [] })
  await assert.rejects(createPlainAgent({ fetchImpl: refused.fetchImpl }).ask('שאלה'), /refusal/)
})

test('לולאה אינסופית נעצרת', async () => {
  const { fetchImpl } = fakeApi(...Array.from({ length: 9 }, () => call('read_guide', { topic: 'yad2' })))
  await assert.rejects(createPlainAgent({ fetchImpl }).ask('שאלה'), /מספר הסבבים/)
})
