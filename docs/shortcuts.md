# iPhone Shortcuts

[README](../README.md) · [Using the app](usage.md) · [API](api.md)

Use a server address your phone can reach from the car. For a private home server, connect through your VPN when away from home. Replace `http://SERVER_IP:8099` below with your actual address, port, and protocol.

## Start a commute

Create a shortcut with these actions in order:

1. **Date** set to **Current Date**. Keep its value as a Date.
2. **Format Date** with the Date action as its input. Select **Custom** and enter uppercase `H` in **Format String**. This extracts the hour from 0 to 23. The default locale is sufficient for an English (US) phone.
3. **Get Numbers from Input** using **Formatted Date**.
4. **If** Numbers **is less than** `12`, use a **Text** action containing `to_work`.
5. Under **Otherwise**, use a **Text** action containing `to_home`, followed by **End If**.
6. Add **Get Contents of URL** after End If. Set the URL to `http://SERVER_IP:8099/api/commutes/start`, method to **POST**, and request body to **JSON**. Add the key `direction` with the **If Result** variable as its value.

The JSON body at runtime will be either:

```json
{"direction": "to_work"}
```

or:

```json
{"direction": "to_home"}
```

The server adds the active commute profile and its route defaults.

Attach this shortcut to a CarPlay connection automation in Shortcuts and enable automatic execution using the options available on your iPhone. Test while locked and away from home Wi-Fi so you can confirm that the VPN and server are reachable.

## End and open the saved trip

1. Send **Get Contents of URL** to `http://SERVER_IP:8099/api/commutes/end` with method **POST**. It needs no request body.
2. Use **Get Dictionary Value** to get `id` from the response.
3. Add a **URL** action containing `http://SERVER_IP:8099/?commute=`, followed by that dictionary value.
4. Use **Open URLs**.

The link opens the completed trip's edit dialog, including its existing rating and notes. It also works for older trips outside the current history page. Keep a connection to the server while saving.

If your shortcut enables Airplane Mode, enable Wi-Fi and connect to a network that can reach the app before opening or saving the trip.

The page clears the commute query parameter after reading it, so refreshing the page does not reopen the dialog. Missing, unfinished, or invalid trip links show an error.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Format Date cannot convert text to a date | The Date action supplies Current Date. Enter `H` in Format Date's Format String field. |
| Morning trips are saved as To home | Confirm the date input and that the request's direction uses If Result. Temporarily show Numbers and If Result to inspect the values. |
| A CarPlay reconnect reports a conflict | A trip is already running. A second start returns HTTP 409 and preserves that trip's start time. |
| Ending reports a conflict | There is no active trip, or the trip timed out. Open the app to review it. |
| The shortcut cannot reach the server | Check the server URL and VPN connection from your current network. |

See the [API reference](api.md) for response fields and errors.
