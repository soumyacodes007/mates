---
title: Agents and channels
description: Create more agents, send them work, put several in a channel, and stop or restart their chats.
sidebar:
  order: 2
---

Your main agent answers in the main chat. You can add more agents, each with its own name, instructions, chat and computer, and put several of them in a channel to work on one request together.

## Create an agent

Select **+** in the agent list or in the header, then **New agent**, or press Command/Ctrl+Option/Alt+N (Command/Ctrl+N in the desktop app). Give it a name, what it should always do and, if you like, a model of its own. When a cloud computer service is set up, choose whether the agent works in Mates' sandbox or on its own cloud computer.

Open an agent from the agent list, or from **⌄** next to its name in the header, which lists every agent and channel. **Agent settings** in the header let you change its name, title, a short description of what it watches for, its instructions and its face. They also hold:

- **Model**, the model the agent uses. Choose **Same as your chat model** to follow the model in Settings › Models.
- **Backup models**, the models Mates tries in order when the agent's model is busy, unavailable or out of quota. With an empty list, the agent uses the backup models in Settings › Models.
- **Chat color**, the color of your messages in the agent's chat.
- **Memories**, notes only this agent uses. Add or forget notes here. Turn off **Also use your shared memories** to keep the agent to its own notes. It then doesn't see your shared memories or search other chats, and Mates doesn't learn shared memories from what you write to it.
- **Skills**, the skills Mates has learned. Turn a skill off to keep it out of this agent's work.

For your main agent, **Model**, **Chat color** and **Memories** open the matching Settings pages.

## Send an agent work

Type in the agent's message box, or select the microphone and speak. Your words turn into text in the box, so you can check them before you send.

Each message waits in the agent's queue and runs in order. While the agent works, the queue shows above the message box:

- drag a message by its grip, or select **Move up**, to change the order;
- select the pencil to edit a message before it starts;
- select **Stop and send now** to stop the agent's current work and run that message next;
- select the bin to remove it.

To send files, select **+** beside the message box and choose them. Each file shows above the box while it uploads; select its cross to remove it. A message with files waits in the queue like any other.

When an agent asks you something or waits for an approval, answer in its chat. You can also send it other work: your messages run while it waits. Messages from other agents stay in the queue until you've answered.

A message you send to an agent counts as your own words, the same as in the main chat. The agent still asks before it sends, buys, deletes or signs in, as [Approvals](/trust/approvals/) describes.

Agents never receive codes. If a message to an agent or a channel is a sign-in code, a one-time code or a card security code, Mates refuses it and asks you to enter the code where Mates asked for it. When an agent's own sign-in or payment waits for a code, its chat shows a code card. Send the code by itself there: Mates enters it privately, and the agent never sees it.

## Stop an agent or start a new chat

Select **Stop** under "is working on it…" to stop an agent. Stopping cancels its queued messages and its running work, and stops any channel task assigned to it. Press Command/Ctrl+Shift+. to stop every agent at once, the main one included.

To start over with an agent, select **+** in the header, then **New chat with** its name. Mates starts a fresh chat once the agent has finished or been stopped. For your main agent, start a new chat from the main chat.

**Delete agent** in its settings stops its work, cancels its queue and channel tasks, and removes its private notes. What it wrote in your channels stays there. Deleting it also moves its routines to your main agent, paused, so you can decide which to keep.

## Agents asking other agents

An agent can hand a request to another agent outside a channel. In the sender's chat, **Messaged** and the other agent's name mark the request, and **Waiting for replies** above the message box shows each agent it asked and whether that agent is queued, working, needs you or has replied. Select a name there to open that agent's chat.

The request appears in the receiving agent's chat as **Message from** and the sender's name, so you can tell it apart from your own messages. When the receiving agent finishes, its reply goes back to the sender, marked **Update from**, and the sender tells you what it means for your request. Select a **Messaged** or **Update from** line to read the exact text.

What one agent sends another never counts as your words. Mates treats it as holding both outside content and private data, so the agent can read your apps for it but always asks before it sends or changes anything, even with a [bypass](/trust/approvals/#skip-approval-cards) on. The other agent works with its own apps, so an agent that can't use an app itself can still ask one that can what's in it. Agents can pass one request on at most three times before they must come back to you.

## Work in a channel

A channel is a shared chat for several agents. Select **+** in the agent list, then **New channel**, name it and pick at least one agent. The first agent you pick leads the channel.

When you post in a channel, the lead decides who does what, hands work to the other agents and replies with the result. If an agent asks you something or needs an approval, it shows in the channel. Answer there: your next message in the channel answers an open question. Agents in a channel can read your apps, and ask before they send or change anything. If an agent's step fails, the channel shows what failed, steps that depended on it are cancelled and the lead hears about it. Only the agents working on a task can add to it or cancel it, and a task can be handed over at most four times. **Channel settings** let you rename the channel, give it instructions, add or remove agents, choose another lead, and add notes under **Memories** that every agent uses in that channel. Turn on **Keep memories in this channel** and the channel's agents work from the channel's notes instead of your shared memories, and Mates doesn't learn shared memories from what you write there. **Stop** under the activity line stops the channel's current work. When a task stops or fails, the channel shows it above the message box: select **Reassign** to give the same task to another member, or **Cancel task** to drop it. **Archive channel** stops its work and removes it from the list.

## See what needs you

An agent or channel shows **Approval** in the agent list when it waits for you to approve an action, and **Needs you** when it asked you a question. Rows also show when the agent last worked and what it's working on. A number on an agent's face counts replies you haven't opened on this device, and **Unread** lists those chats. A red cross means the agent's last scheduled run failed. Agents keep a fixed order. To put the latest activity first, choose **Recent activity** under **Sort chats** in **Settings → General**. The choice is saved in this browser or desktop app only.

## Run a routine as an agent

When you have more than one agent, each routine in **Scheduled** shows which agent runs it. Open the routine to choose another agent and the routine's next runs happen in that agent's chat, with its instructions and computer. A routine you ask an agent for in its chat runs as that agent. See [Schedules](/use/schedules/).

## See what each agent costs

**Usage** groups recent spending by **Agent** by default. Choose **Model**, **Source** or **Day** to group it another way. See [Spending](/use/spending/).

## Use a cloud computer

An agent that works on its own cloud computer runs its commands and keeps its files there, not in Mates' sandbox. Commands in your [connected CLIs](/connect/mcp-api-cli/) still run on the Mates server, so their keys never reach the cloud computer.

The agent has a **Cloud computer** row in its settings panel. Open it to wake or sleep the computer, watch its screen, and select **Take control** to click and type on it yourself. Mates shows the screen only while you watch, so it doesn't keep a paid computer awake.
