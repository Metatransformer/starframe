const TTY = process.stdout.isTTY === true
export const GREEN = TTY ? '\x1b[32m' : ''
export const RED = TTY ? '\x1b[31m' : ''
export const YELLOW = TTY ? '\x1b[33m' : ''
export const DIM = TTY ? '\x1b[2m' : ''
export const BOLD = TTY ? '\x1b[1m' : ''
export const OFF = TTY ? '\x1b[0m' : ''

export function say(s = ''): void {
  process.stdout.write(s + '\n')
}

export function err(s = ''): void {
  process.stderr.write(s + '\n')
}
