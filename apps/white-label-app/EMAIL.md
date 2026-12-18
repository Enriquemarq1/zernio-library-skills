# Futuro Social · Gmail and Outlook

Built on the Part 3 white-label app in Zernio Library Skills, revision 524884e. This is a local, single-operator demonstration. Use Node 22.13+ or Node 24.

[Connect your own Gmail or Outlook](START%20HERE.md) from **Open inbox.cmd** or **npm run inbox**. That path keeps the key in server memory, finishes sign-in on Zernio and uses the stored connection ID when you return and select Verify connection. No file setup or public callback is required. The configuration notes below apply to the full operator portal only.

## Rehearse

Run `npm ci --ignore-scripts` in the extracted app and then `npm run demo`. On Windows the included Open sample dashboard launcher opens the demo after dependencies are installed. The demo uses fictional data and the existing local social fixtures. It never needs a key. Close its terminal to stop.

1. Open Harbour Dental → Inbox. Maya's Instagram conversation stays in the social inbox.
2. Choose Gmail → Try Gmail → Maya R. Read her email about Friday. The two channels have separate conversations. Matching names do not establish identity.
3. Edit the example reply and simulate saving the draft. The receipt is temporary. Samples are prewritten.
4. Choose Outlook → Try Outlook for a second mailbox. Both options are also on Connections.

## Controlled live test · pending

Use a separate, authorized test workspace with a dedicated test inbox and harmless test mail. This is a local operator tool. Keep the server on loopback, with no public tunnel or shared access. The portal has no per-person login. It cannot isolate several people who share a browser or computer.

Use the portal's existing local keyFile option for the test client's own Zernio key. Keep credentials outside the project. For this client in `clients.json`, use its real authorized profileId and add the expected primary addresses. Example fields with placeholders follow.

```json
"mailboxes": {
  "google": "test-google@example.test",
  "microsoft": "test-outlook@example.test"
}
```

Omit any unused mailbox. If the client restricts platforms, include google or microsoft in its allowed list. Run `npm start` in the configured local portal. Demo mode stays separate. Live steps involve real account access and a real mailbox write. Only proceed with authorization.

- Start in Connections. Select a provider, sign in and review consent. Stop if a billing or permission change needs approval.
- After return, verify the connection. The server checks the stored connection, profile, provider and expected primary address before showing any messages. Confirm the provider accepts the local return URL. A mismatched address, alias or unrecognized response stops the test.
- Load messages. Select the controlled message, verify the latest clean text, type a reply and save once. Check the original conversation in the provider's own Drafts view. Verify it is unsent. Repeat separately for Outlook before claiming Outlook proof.
- Stop on any uncertain receipt. Inspect the provider before retrying. Clear session forgets the local view and leaves remote permissions and drafts intact. Sessions expire after an hour. Each session permits one draft per original message. Review and edit the saved draft in the original mailbox.
- This feature does not send email, generate AI replies, group identities across channels or fetch whole thread histories. The existing social actions retain their original behavior.

## Verification

Run `npm test`. The email checks simulate provider data. The real consent screens, provider account fields, return URL policy, clean text and in-thread behavior require live verification. [Zernio v2 contract](https://zernio.com/openapi-v2.json).
