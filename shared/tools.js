import { GUIDE } from './guide.js'

const SITE = 'https://commonrent.web.app'
let itemsPromise

async function loadItems() {
  const res = await fetch(`${SITE}/api/items`, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`הקטלוג לא זמין כרגע (${res.status})`)
  return res.json()
}

function getItems() {
  itemsPromise ??= loadItems().catch((err) => {
    itemsPromise = undefined
    throw err
  })
  return itemsPromise
}

export function filterItems(items, { query, city, maxPrice, forSale = false }) {
  const words = query.trim().split(/\s+/).filter(Boolean)
  const matches = items.filter((item) => {
    const price = forSale ? item.salePrice : item.dailyPrice
    const text = `${item.name} ${item.description ?? ''}`
    return (
      item.status === 'Available' &&
      !item.sold &&
      item.forSale === forSale &&
      words.every((word) => text.includes(word)) &&
      (!city || item.city?.includes(city)) &&
      (maxPrice === undefined || price <= maxPrice)
    )
  })
  return {
    total: matches.length,
    items: matches.slice(0, 8).map((item) => ({
      name: item.name,
      price: forSale ? item.salePrice : item.dailyPrice,
      priceType: forSale ? 'מחיר מכירה בשקלים' : 'שקלים ליום',
      city: item.city,
    })),
  }
}

// שתי הפונקציות האלה הן כל היכולות של הסוכנת. שני המימושים משתמשים באותן פונקציות בדיוק
export async function searchItems(input) {
  return filterItems(await getItems(), input)
}

export async function readGuide({ topic }) {
  return GUIDE[topic]
}
