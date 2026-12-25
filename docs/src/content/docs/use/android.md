---
title: Android app
description: Follow your Mates server from an Android phone, answer approvals and codes, and see what needs you on your home screen.
sidebar:
  order: 12
---

The Android app connects to a Mates server you [host yourself](/deploy/self-host/). It shows the same chats, approvals and schedules as the web app. Your chats and Vault stay on the server; the phone keeps only the server address and token, in the phone's secure storage.

The desktop app accepts connections only from its own computer, so a phone can't connect to it.

## What you can do

- Read and send messages in the main chat, each agent's chat and your channels, and stop work in progress. **Needs you** marks every chat that waits for you.
- Approve or decline an action, and answer Mates' questions.
- Send a verification or card code. Mates enters it privately; it never appears in the chat and no agent sees it.
- Pause, resume or run a schedule, and stop a running task.
- See your saved sign-ins and cards, without their secrets, and this month's spending.
- Add the **Mates** widget to your home screen to see what needs you, what's next and this month's spend.

## Connect to your server

You need the server's HTTPS address and its access token, `NOD_AUTH_TOKEN` in the server's `.env`.

1. Open the app and select **Connect to your server**.
2. Enter the server address, such as `https://mates.example.com`, and the token.
3. Select **Connect**.

The app refuses `http://` addresses other than `localhost`, so the token is never sent unencrypted. Select **More**, then **Disconnect this phone**, to remove the address and token from the phone.

**Look around with sample data** shows the app's screens with made-up content, without connecting to anything.

## Build the app

The app's source is in the `mobile` folder. It uses the [Exact](https://github.com/expo/exact) framework at the commit recorded in `mobile/exact.mjs`.

You need Bun 1.4.2, JDK 17, and the Android SDK with NDK 27.1.12297006.

```sh title="Terminal"
git clone https://github.com/expo/exact.git ~/exact
git -C ~/exact checkout --detach <commit from mobile/exact.mjs>
cd mobile
EXACT=~/exact bun exact.mjs test web
EXACT=~/exact bun exact.mjs android --run
```

`test web` runs the app's tests in a browser engine. `android --run` builds the app and installs it on a connected phone or emulator.
