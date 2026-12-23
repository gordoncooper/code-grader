# Notes service

Private notes over HTTP. Each person signs up, signs in and sees only their own notes. Needs Node 22 or later; there is nothing to install.

## Start it

```bash
export TOKEN_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
npm start
```

In another terminal:

```bash
curl -s localhost:3000/users -d '{"name": "ann", "password": "correct horse battery"}'
TOKEN=$(curl -s localhost:3000/login -d '{"name": "ann", "password": "correct horse battery"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s localhost:3000/notes -H "Authorization: Bearer $TOKEN" -d '{"title": "Milk", "body": "2 pints"}'
```

## Settings

| Variable       | Default        | What it does                            |
| -------------- | -------------- | --------------------------------------- |
| `TOKEN_SECRET` | none; required | Signs sessions. At least 32 characters. |
| `PORT`         | `3000`         | Port to listen on                       |
| `DATA_FILE`    | `notes.json`   | Where the notes are kept                |

## Addresses

| Address                            | What it does                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `POST /users`, `POST /login`       | Sign up; sign in for a token that lasts a day. Five wrong passwords lock the name out for 15 minutes. |
| `GET /notes?page=1`, `POST /notes` | Your notes, 20 to a page, newest first; add one                                                       |
| `GET`, `PUT`, `DELETE /notes/ID`   | One note                                                                                              |
| `GET /health`                      | `{"ok": true}` when it's up                                                                           |

Mistakes come back as `{"error": "what's wrong"}` with a 4xx status. Requests can be up to 64 KB.

## Run it for real

Copy the folder to the server, set `DATA_FILE` to a path outside it, and start it with `npm start` under a process manager. Put it behind a proxy that does HTTPS, since passwords travel in requests. It's up when `/health` answers. To roll back, start the previous version's folder; the data file format hasn't changed since 1.0. To back up, copy `DATA_FILE` at any time: it's always a complete file.

## Work on it

`npm test` runs the tests, and `npx prettier --check .` checks the style.
