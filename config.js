// Site-wide settings. Every value can also be overridden per sign with a URL
// query param of the same lowercase name, e.g. ?token=...&buffer=15
window.SIGN_CONFIG = {
  // Veezi access token (Back Office → Site → API). Leave empty and pass
  // ?token=... in the sign URL instead if you don't want it in the repo.
  // The sign remembers a URL token in localStorage after the first load.
  VEEZI_TOKEN: "",

  API_BASE: "https://api.us.veezi.com",

  // Posters. The API's FilmPosterUrl links are dead, so posters come from the
  // public ticketing site instead: the sign reads its showtimes page, matches
  // film titles, and loads /Media/Poster?...&isHighRes=true.
  // The site token is the public one in your ticketing URL (not the API token).
  TICKETING_BASE: "https://ticketing.useast.veezi.com",
  TICKETING_SITE_TOKEN: "ywfef5289a2j9h3n9tgsr4kw84",

  // The theater's time zone (IANA name). The sign uses this instead of the
  // player's own zone, so a Pi left on UTC still shows the right shows/clock.
  // Set to "" to trust the device.
  TIME_ZONE: "America/New_York",

  // Label shown above the movie. "{n}" = auditorium number.
  THEATER_LABEL: "THEATER {n}",

  // Show times are the session's PreShowStartTime. The current film stays
  // "Now Playing" until show time + runtime - this many minutes, then the sign
  // flips to the next show.
  NOW_PLAYING_END_BUFFER_MIN: 10,

  // Include private (rental) sessions.
  SHOW_PRIVATE: false,

  // How often to re-fetch sessions from Veezi (seconds).
  REFRESH_SEC: 120,

  // Full page reload interval (hours) so the sign picks up new deploys.
  RELOAD_HOURS: 6,
};
