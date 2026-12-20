// 일회성: 전용 Chrome(9222)에 Flow 프로젝트 탭이 하나도 없을 때 새 탭으로 열어준다.
import puppeteer from 'puppeteer-core'
import fs from 'fs'

const projectUrlFile = process.argv[2]
if (!projectUrlFile) throw new Error('usage: node _tmp_open_flow_tab.mjs <project_url.txt path>')
const url = fs.readFileSync(projectUrlFile, 'utf-8').trim()

const browser = await puppeteer.connect({ browserURL: 'http://localhost:9222', defaultViewport: null })
const page = await browser.newPage()
await page.evaluateOnNewDocument(() => { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }) })
await page.goto(`${url}?hl=en`, { waitUntil: 'networkidle2', timeout: 60000 })
await new Promise(r => setTimeout(r, 2000))
console.log('opened:', page.url())
browser.disconnect()
