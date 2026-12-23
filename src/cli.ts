#!/usr/bin/env node
// Two programs: the prompt must start fast, so it never loads what the rest needs.
const [command, ...rest] = process.argv.slice(2)
if (command === 'prompt' && !rest.some((word) => word === '--help' || word === '-h')) {
  const code = await (await import('./prompt.js')).prompt(rest)
  // Leaves once the text is out, without waiting for a question that is no longer needed.
  process.stdout.write('', () => process.exit(code))
} else
  process.exitCode = await (
    await import('./main.js')
  ).main(command === 'prompt' ? ['--help'] : process.argv.slice(2))
export {}
