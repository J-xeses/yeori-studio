import { connectChrome, newFlowTab, sleep } from './lib/flowDriver.js'

const browser = await connectChrome({ port: 9222 })
const page = await newFlowTab(browser)
await page.goto('https://flow.google.com/', { waitUntil: 'networkidle2', timeout: 60000 })
await sleep(4000)
const projects = await page.evaluate(() => {
  const out = []
  document.querySelectorAll('a[href*="/project/"]').forEach(a => {
    const card = a.closest('div') || a
    const text = (card.innerText || card.textContent || '').replace(/\s+/g, ' ').trim()
    out.push({ href: a.href, text: text.slice(0, 150), aria: a.getAttribute('aria-label') || '' })
  })
  return out
})
console.log(JSON.stringify(projects, null, 2))
browser.disconnect()
