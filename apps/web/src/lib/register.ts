import { useEffect, useState } from 'react'

/*
  THE REGISTER — see DESIGN.md → "Two registers, one system".

    workbench  the studio. Dark, achromatic, dense. Where work happens.
    overworld  storefront, docs, the public world explorer. Warm newsprint, loud.

  It lives as [data-register] on <html> so CSS can switch the whole token set
  without React re-rendering anything, and so a surface can be screenshotted or
  printed in the right register without any JS running at all.
*/
export type Register = 'workbench' | 'overworld'

const ATTR = 'data-register'

export function setRegister(register: Register) {
  document.documentElement.setAttribute(ATTR, register)
}

function read(): Register {
  return document.documentElement.getAttribute(ATTR) === 'overworld'
    ? 'overworld'
    : 'workbench'
}

/** Reads the register off <html> and re-renders if something changes it. */
export function useRegister(): Register {
  const [register, set] = useState<Register>(read)

  useEffect(() => {
    const observer = new MutationObserver(() => set(read()))
    observer.observe(document.documentElement, { attributeFilter: [ATTR] })
    return () => observer.disconnect()
  }, [])

  return register
}
