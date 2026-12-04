// Server-side checker for JavaScript tools (excel, html, robot): the same check code the browser tool ships with.
// Usage: echo '{"tool": "excel", "answer": {...}, "checks": [...], "config": {...}}' | node --experimental-strip-types scripts/tool-check.mjs
// Prints {"results": [...], "points": n, "max": n} on stdout.
const TOOLS = { excel: '../src/tools/excel/check.ts', html: '../src/tools/html/check.ts', robot: '../src/tools/robot/check.ts' }

const chunks = []
for await (const c of process.stdin) chunks.push(c)
const { tool, answer, checks, config } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
if (!(tool in TOOLS)) {
  process.stderr.write(`unknown tool: ${tool}`)
  process.exit(2)
}
const { runChecks } = await import(TOOLS[tool])
process.stdout.write(JSON.stringify(await runChecks(answer, checks ?? [], config ?? {})))
