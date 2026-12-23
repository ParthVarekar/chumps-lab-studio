# Selling with licence keys

State: 23 December 2026 (`T-0048`). Built and tested, and **switched off**: `app/licence.config.json` says `"on": false`. Then no export is
limited, nothing is sent, and no menu or window shows any of it (only the user guide mentions it). Switching it on needs a Polar account (`T-0032`) and a price
(`T-0036`).

## What a customer sees

| | |
|---|---|
| **Trial** | Everything works. The first 3 finished videos have no mark. Exporting the same video again within 24 hours doesn't count, so a typing error doesn't cost a second one. An export that fails or is stopped costs nothing. |
| **After it** | Everything still works. Exported videos have a small line in the lower right corner: "Made with Chumps Lab Studio". The export page says so before the export. |
| **With a licence** | No line. *Help > Licence…* takes the key and a name for the PC. |
| **Another PC** | *Remove from this PC* frees the place at once. In their account at Polar customers can remove a PC that no longer exists. |
| **Without internet** | A key is looked up about once a week. Without an answer it stays valid for 30 days. |
| **After a refund** | At the next look the key no longer counts, and the line is back. Projects still open, save and export. |

What goes to Polar: the key, and the name of the PC as the customer typed it. Nothing about videos, no serial numbers.

## Switch it on

1. **Try it in Polar's sandbox first.** [sandbox.polar.sh](https://sandbox.polar.sh) is a separate Polar without real money; pay with the card number
   4242 4242 4242 4242.
2. In Polar, *Catalog > Benefits > Create Benefit > License Keys*: a prefix (for example `STUDIO`), *Limit Activations* (how many PCs, for example 2),
   and *Enable user to deactivate instances*. Attach it to the product. An agency product gets its own benefit with more PCs.
3. Fill in `app/licence.config.json`:

| Field | What goes in |
|---|---|
| `on` | `true` |
| `organizationId` | Polar: *Settings*, under *Identifiers* |
| `api` | `https://sandbox-api.polar.sh` for the sandbox, `https://api.polar.sh` for real |
| `benefitIds` | the ids of the benefits from step 2, so that a key for another product of yours doesn't unlock this one |
| `buyUrl` | the checkout link of the product |
| `accountUrl` | `https://polar.sh/<your organisation>/portal` (sandbox: `https://sandbox.polar.sh/<your organisation>/portal`) |
| `trialExports`, `sameVideoHours`, `mark` | the trial, as you like it |

4. Build the app (`scripts/pack.mts`), buy in the sandbox, and enter the key. The build puts the file into the program and checks it; nobody can
   change it from outside. When you run the editor from the source code, it is never limited.
5. The same with the real Polar. Nothing in that file is secret. **Never put an access token of Polar into it**; the app doesn't need one.

## Licences you sign yourself

For the press, for a customer whose PC may not go online, or if Polar is ever gone. The customer pastes the text into the same field.

```powershell
node ../node_modules/tsx/dist/cli.mjs scripts/licence-sign.mts keys D:\somewhere-safe
```

```powershell
node ../node_modules/tsx/dist/cli.mjs scripts/licence-sign.mts sign D:\somewhere-safe\licence-private.pem --name "Marta Example" --until 2027-12-31
```

The first command makes the pair of keys, once. The private file belongs into a password manager and never into this repository (the tool refuses
that); the public half goes into `publicKey`. A signed licence shows its name in the app and works on any PC. To take one back, put its id into
`withdrawn`; that counts from the next version on.

## How it is built, and why so

- **`app/server/licence.ts`** does everything; `app/shared/licence.ts` describes the settings. The line in the corner is one more track that only
  the export adds (`mark` in `engine/scripts/lib/pipeline2.ts`): the project on disk never knows about it. The command line and agents
  (`cls export`, MCP) go through the same gate.
- **No server of ours.** The first plan was a token signed for 30 days. Only a server could sign it, because a private key inside an app is no
  secret. Polar's calls for desktop apps need no secret, so the app remembers Polar's last answer instead, encrypted for this Windows user
  (`%APPDATA%\ChumpsLabStudio\licence.json`).
- **It can be got around**, by deleting that file for example, which starts the trial again. That is on purpose: hidden marks on somebody's PC would
  be worse. It is made for people who are willing to pay.
- **Only a clear "no" ends a licence.** An error page, a hotel's login page or a missing network changes nothing.
- **No version of Polar's interface is requested.** Polar removes each version after about nine months and then answers 404. An app that is installed
  for years would lose all its licences that day. It uses whatever is current and needs only four fields of the answer. Polar changes the current
  version in January, April, July and October: **try the sandbox once after each of these**, before customers notice.

## Tests

- `app/test/licence.test.mts`: about a hundred checks against a stand-in for Polar with the answers of its source code, compared with the real sandbox. Real
  exports with and without the line.
- `app/test/licence-ui.mts`: the windows, with pictures in `D:\ChumpsLabStudio\cache\licence-ui`.
- `app/test/dist-server.test.mts`: the finished program ignores its environment.

**Not tested:** a real purchase, because there is no account yet.
