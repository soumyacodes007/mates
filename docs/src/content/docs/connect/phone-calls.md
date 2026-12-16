---
title: Phone calls
description: Connect an AgentPhone server so callers can reach one of your agents by phone, and get a short report in chat after each call.
sidebar:
  order: 7
---

Phone calls connect Mates to an AgentPhone server, which answers and places calls on a real phone number. When a call ends, the agent bound to the number reports in its chat who called, what they wanted and whether anything needs you. A caller can also leave a message for the agent during the call.

A source install or a self-hosted server can use phone calls. The desktop app does not offer them.

## What happens on a call

```mermaid
sequenceDiagram
  participant C as Caller
  participant P as AgentPhone
  participant N as Mates
  C->>P: Rings your number
  P->>N: Signed: who is calling?
  N-->>P: Owner or stranger, agent, tools, call token
  C->>P: "Tell my assistant to..."
  P->>N: Tool call with the call token
  N-->>P: "I've passed that on."
  P->>N: Signed: call ended, summary, transcript
  N->>N: Agent reports in chat
```

1. AgentPhone asks Mates who is calling. If the caller ID matches one of your numbers, the caller is the owner. Anyone else is a stranger.
2. Mates picks the agent bound to the number and issues a call token. The token lasts 20 minutes, works only for that call and allows at most 20 tool calls, or 3 for a stranger.
3. When the call ends, the agent reads the call details and writes you a short report in its chat.

AgentPhone also asks the owner to enter a keypad PIN before it runs any tool beyond the stranger tools. Set the PIN on the AgentPhone server.

## Tools on a call

| Tool                 | Who can use it                                                   | What it does                                                        |
| -------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- |
| `agent_send_message` | The owner, and others when **Messages from other callers** is on | Passes the caller's message to the agent, which tells you about it. |
| `agent_last_reply`   | The owner only                                                   | Reads the agent's latest chat reply aloud, up to 600 characters.    |

## Calls your agent places

When AgentPhone places a call, it asks Mates for a call token over the same signed connection. The person being called is always treated as a stranger, so the voice agent gets only the tools for other callers: with **Messages from other callers** on, it can pass on what it learned during the call. The token never reaches the model that asked for the call.

## Calls never count as your words

A caller ID can be faked, and everything on a call passes through a voice model. So nothing said on a call counts as your instruction, even when the caller ID and PIN match.

- The call report and every caller message reach the agent as [untrusted data](/trust/untrusted-content/), in the same block as app and web content.
- Mates handles the report as background work. The [trust check](/trust/approvals/) refuses an outside action that would need your approval instead of asking you. A request made on a call becomes a suggestion in chat, and you decide.
- Mates never writes a memory note from a call.
- Mates adds no message to the chat in your name. Only the agent's report appears.

## Set it up

1. Run an AgentPhone server and give it Mates' public HTTPS address as `MATES_API_URL`.
2. Generate a random secret of at least 32 characters. Set it as `AGENTPHONE_WEBHOOK_SECRET` on both servers.
3. [Apply the configuration](/deploy/configuration/#apply-configuration-changes).
4. Open **Settings → Phone calls**. Check that the connection shows **Connected**, enter your own mobile number, and choose the agent that answers.
5. To take messages from other callers, turn on **Messages from other callers** and add `agent_send_message` to the number's stranger tools on AgentPhone.

See [Phone calls settings](/deploy/configuration/#phone-calls) for every variable.

## Limits

- Mates matches the owner by caller ID, and caller IDs can be spoofed. That's why calls never grant permission, and why AgentPhone asks for a PIN.
- One agent answers all calls. If that agent is removed, the main agent answers.
- Calls your agent places report to the agent chosen in **Settings → Phone calls**, not to the agent that asked for the call.
- A call with no transcript and no summary, such as a blocked or missed call, is recorded but doesn't start a report.

## Related resources

- [Untrusted content and prompt injection](/trust/untrusted-content/)
- [Approvals](/trust/approvals/)
- [Security model](/trust/security-model/#client-access)
