# Futuro Social · Connect your own inbox

The same seven tabs serve your selected workspace. Open Inbox for social messages, Gmail and Outlook. Content, Calendar, Analytics, Automations and Report use the selected profile. Actions on real accounts can have real effects. Use the recording mode for walkthroughs.

This copy runs on one person's computer. Everyone starts with their own Zernio key and profile. Share the original source ZIP. Keep account credentials and personal messages private. This dashboard has no team authentication. Keep it on this computer and do not expose it through a tunnel or public host.

## Start here

1. Extract the whole ZIP. Install Node.js 24 LTS if needed. On Windows, double-click **Open inbox.cmd**. First use installs the locked packages from npm. On macOS or Linux run `npm ci --ignore-scripts` and `npm run inbox` in the extracted folder, then open the address printed in the terminal.
2. In **Connections**, enter your [Zernio API key](https://docs.zernio.com/quickstart) off camera. Use a key permitted to list profiles, connect and read accounts, read mail and create drafts for your chosen profile. Select **Find my profiles** and choose the right workspace. If there are no profiles, create one in Zernio first.
3. The workspace shows the social accounts available on this profile. Choose **Open social inbox** or a channel. **Send reply** sends a real social message and **Mark read** can send a read receipt. Older conversations are available at the bottom of the list. Some connected platforms only support other features and appear separately.
4. Check **Connections** for Gmail and Outlook. A verified mailbox shows its address and **Connected**. Open it directly, or choose an address if several are connected. **Refresh status** checks Zernio again without reading email. To add a mailbox, enter its primary address. Otherwise check your plan before selecting **Connect**. A connection may count toward your plan. Stop if a charge or unexpected permission appears.
5. For a new connection, use **Sign in** to open the provider in another tab. Check the account and permission screen. Return to Futuro Social after Zernio shows the result. The sign-in page checks again on return. If still pending, click **Verify connection**. Messages stay unloaded until you click **Load messages**.
6. Start with a test inbox and a harmless new conversation. Open a message. Expand the other emails under **In this conversation** to review the thread. Check the reply address and type your reply. If history is unavailable, the dashboard labels the single message it could verify. **Save draft** writes to the real mailbox. Open that conversation in Gmail or Outlook to verify the unsent draft. If a receipt is unclear, inspect the mailbox before retrying. Email is draft-only. Social replies are live.
7. **Switch mailbox** clears the current view without revoking access. **End session** clears both providers and the local key. Sessions expire in one hour. Close the server process when finished. To revoke a connection use Zernio and the provider's permission settings. Decline browser prompts to save the key.

## Recording and troubleshooting

For a single named workspace with fictional data, run `node scripts/demo.mjs --showcase "--name=Your Studio"` from the installed folder and open the address printed in the terminal. This recording mode opens the Gmail tab, with sample emails, Outlook and social conversations. Keep the Demo data label visible. It does not require an API key.

**Open sample dashboard.cmd** or `npm run demo` opens the full agency example with fictional clients, social accounts and simulated drafts. Run the install step first. Real inboxes are separate so a recording never mixes client mail with fictional data. The existing `npm start` portal remains available for operators who configure their own workspaces. See [EMAIL.md](EMAIL.md) for that option.

If a mailbox does not match, check the selected profile, primary email address and provider. If your key cannot list the profile, ask the account owner for access. A failed account lookup shows a retry option. Avoid connecting the same mailbox twice. A mailbox with missing email permissions must be reauthorized. For a different reply address, missing clean text or uncertain thread, review the original email in the provider.

The Gmail and Outlook flows have automated tests with simulated provider responses. Verify both on your own test accounts before relying on live results.
