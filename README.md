# Auditorium Sign

A static 16:9 digital sign for a movie theater auditorium door. It pulls live
showtimes from the [Veezi API](https://api.us.veezi.com) (`/v1/screen`,
`/v1/session`, `/v4/film`) and shows the poster, title, rating, and next show
time. It is plain HTML, CSS, and JS with no build step.

## URLs

```
https://<user>.github.io/<repo>/1              ← auditorium 1 (redirects to ?screen=1)
https://<user>.github.io/<repo>/?screen=1      ← same, without the redirect
https://<user>.github.io/<repo>/1?token=XXXX   ← supplies the Veezi token
https://<user>.github.io/<repo>/1?demo         ← fake data, no token needed
```

Optional query params: `buffer=10` (minutes before the end of the film at
which "Now Playing" switches to the next show), `refresh=120` (seconds between API polls), `private=1` (include
private sessions), `reload=6` (hours between full page reloads).

Posters: the API's `FilmPosterUrl` links return 404, so the sign reads the
public ticketing page (`TICKETING_BASE` + `TICKETING_SITE_TOKEN` in
`config.js`), matches each poster to a film by its title, and loads
`/Media/Poster?...&isHighRes=true`. If a film isn't on the ticketing page, the
sign falls back to the API link, then to the title in text.

The auditorium number is matched to Veezi's `ScreenNumber`, then to a trailing
number in the screen `Name` ("Screen 3"), then to the screen `Id`.

## Token

The Veezi token comes from either `config.js` (`VEEZI_TOKEN`) or a `?token=`
param in the sign's URL. The sign stores a URL token in localStorage after the
first load.

**Anyone who can load the page can see the token.** GitHub Pages is public, and
the browser sends the token itself. Keeping it in the URL rather than in
`config.js` keeps it out of the repo. That is the recommended setup if the repo
is public.

## Deploy

1. Push to GitHub.
2. Go to Settings → Pages → Source: *Deploy from a branch*, `main`, `/ (root)`.
3. Point each sign at `https://<user>.github.io/<repo>/<N>?token=...`.

## Behavior

- Show times are each session's `PreShowStartTime`.
- **Next Show** shows the next session in this auditorium, with any later times
  for the same film that day.
- **Now Playing** shows the current film until show time + runtime (the film's
  `Duration`) − `buffer` minutes (10 by default). Then the sign switches to the
  next session.
- Sessions with status `Planned` are skipped. `Private` sessions are skipped
  unless `private=1`.
- If the API is unreachable, the sign keeps showing the last good data (cached
  in localStorage) with a small "Offline" note.
- Veezi times have no time zone. The sign reads them in `TIME_ZONE`
  (`America/New_York`) and compares them with the current time there, whatever
  zone the player is set to. The player's clock still has to be correct.
- Times are always 12-hour (`4:10 PM`), formatted by hand so a player's locale
  can't switch them to 24-hour.

## Local preview

```
python3 -m http.server 8000
# open http://localhost:8000/?screen=1&demo
```
