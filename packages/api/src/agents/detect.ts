import type { AgentConfig } from './config.js'
import { anthropicKeyState, loadConfig } from './config.js'
import { whichSync } from './cli.js'

/**
 * What the settings screen and the chat picker need to know about each agent:
 * not just that it is configured, but whether it can actually run right now.
 *
 * "Configured but unusable" is the state that produces the worst first
 * experience — you pick an agent, type a message, and get an error you have no
 * way to interpret. Detecting it up front turns that into a greyed-out row with
 * a reason attached.
 */
export interface AgentStatus {
  key: string
  label: string
  kind: 'cli' | 'api'
  enabled: boolean
  /** We have exercised this path here. False means wired but untested. */
  verified: boolean
  /** Everything it needs is present: on PATH, or holding a key. */
  available: boolean
  /** Why not, in words a person can act on. Empty when available. */
  reason: string
  /** Resolved binary (CLI) or model id (API), for the settings screen. */
  detail: string
}

export function statusOf(agent: AgentConfig): AgentStatus {
  const base = {
    key: agent.key,
    label: agent.label,
    kind: agent.kind,
    enabled: agent.enabled,
    verified: agent.verified,
  }

  if (agent.kind === 'cli') {
    const bin = whichSync(agent.command)
    return {
      ...base,
      available: bin !== null,
      reason: bin ? '' : `"${agent.command}" is not on this server's PATH`,
      detail: bin ?? agent.command,
    }
  }

  const key = anthropicKeyState()
  return {
    ...base,
    available: key.configured,
    reason: key.configured ? '' : 'no Anthropic API key is configured',
    detail: agent.model,
  }
}

export function agentStatuses(config = loadConfig()): AgentStatus[] {
  return config.agents.map(statusOf)
}

/**
 * The agent a chat request gets when it does not name one.
 *
 * Prefers the configured default, but only if it can actually run — falling
 * back to the first working agent beats failing because the machine happens not
 * to have the CLI the config names.
 */
export function pickAgent(requested: string | null, config = loadConfig()): AgentConfig | null {
  const usable = config.agents.filter((a) => a.enabled && statusOf(a).available)
  if (requested) return config.agents.find((a) => a.key === requested) ?? null
  const preferred = usable.find((a) => a.key === config.defaultAgent)
  return preferred ?? usable[0] ?? null
}
