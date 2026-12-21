import { watch, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url))
const config = process.argv[2] ?? 'tld.config.json'
let active = false,
  pending = false,
  timer
function check() {
  if (active) {
    pending = true
    return
  }
  try {
    const args = JSON.parse(readFileSync(config, 'utf8').replace(/^\uFEFF/, ''))
    if (
      !Array.isArray(args) ||
      !args.length ||
      args.some((a) => typeof a !== 'string')
    )
      throw Error('Use an array of CLI arguments')
    const child = spawn(process.execPath, [cli, ...args], { stdio: 'inherit' })
    active = true
    child.on('error', (e) => console.error(e.message))
    child.once('close', (code) => {
      console.error('Exit ' + code + '. Watching for changes.')
      active = false
      if (pending) {
        pending = false
        check()
      }
    })
  } catch (e) {
    console.error(e.message)
  }
}
watch('.', { recursive: true }, (_, file) => {
  if (
    !file ||
    /(^|[\\/])(node_modules|\.git|\.tld|tmp-lie-check-[^\\/]+|dist|coverage|__pycache__)([\\/]|$)/.test(
      file,
    ) ||
    !(/\.(?:[mc]?[jt]sx?|py)$/.test(file) || file === config)
  )
    return
  clearTimeout(timer)
  timer = setTimeout(check, 400)
})
check()
