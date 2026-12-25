# Psychiatrist

A co-op browser party game for 2–20 players. One person is the psychiatrist; all the other players are patients and share the same secret (and silly) ailment. The psychiatrist asks patients questions, then says a diagnosis out loud. The patients vote on whether it is right. The group shares one team score, based on questions asked, wrong guesses and time. Each round ends with a just-for-fun vote for who played their ailment best, worth no points.

Static site: no build step, no backend, no accounts. Phones join with a 6-character room code or QR code and talk over a public MQTT relay (same pattern as the Christmas Karaoke room).

## Run locally

```bash
cd psychiatrist
python3 -m http.server 8877
# open http://localhost:8877
```

Opening `index.html` as a `file://` URL will not work because the app uses ES modules.

## How a round works

1. **Lobby.** The host starts a room, other phones join. The host can play too, and picks the psychiatrist (or lets it rotate at random). Needs at least 2 connected players.
2. **Reveal.** All patients see the exact same ailment and a hint on how to act. The psychiatrist sees only who the patients are. Everyone taps ready.
3. **Questioning.** The psychiatrist presses “Ask a patient” and the game picks a patient (never the same one twice in a row). Questions are asked out loud. “Ask someone else” skips the current patient without adding a question. “I have a diagnosis” means the psychiatrist says the diagnosis out loud and the patients then vote on whether it is right; there is no list of diagnoses to pick from. “Give up” reveals the answer and scores 0.
4. **Patient vote.** Patients vote Right / Wrong, 30 seconds. More than half of connected patients must vote and Right must win. A wrong guess costs 150 points and adds a wrong-guess count; questioning resumes.
5. **Best patient extra.** Everyone including the psychiatrist votes for a patient (not themselves), 30 seconds. This is just for fun and awards no points. With only one patient they win it automatically.
6. **Scoreboard.** Round score: `max(100, 1000 − 50 × questions − 150 × wrong guesses − 3 × seconds over 60)`, added to the single shared team score. The host starts the next round.

## Host/admin

The host device is authoritative and also plays. Its “Admin” button opens controls only on that device: start questioning early, close a vote, cancel the round, end the room. Admin never shows the secret diagnosis while the host is a patient. Closing or reloading the host tab ends the room for everyone.

## Files

- `index.html`, `styles.css` — shell and styles
- `app.js` — transport, join/presence, host state machine, rendering
- `diagnosis.js` — generated deck of 126 diagnoses across 7 families
- `vendor/` — `mqtt.min.js`, `jsqr.js`, `qrcode.mjs`

## Limitations

- The diagnosis travels in room snapshots, so it is hidden in the UI only, not cryptographically. Fine for a party game.
- The public MQTT brokers require no login and carry no secrets. Anyone with the room code can subscribe to that room.
- The host tab must stay open and awake. A screen wake lock is requested where the browser supports it.
