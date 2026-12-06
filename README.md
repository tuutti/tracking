# Ride tracker page

A live-tracking page for anything tracked by GPS. It reads positions from an
API that serves the format below, such as Traccar.

## Setup

The page is plain files with no build step. Put `site/` on any static host (GitHub Pages, Netlify, an S3
bucket, nginx). It gets its data from an API, described [below](#api).

1. In `site/config.js`, set `apiUrl` to where the API is served, without a trailing slash, for example
   `'https://api.example.com'`. The API has to allow the page's origin (CORS). Everything in `site/` is
   public, so never put a Traccar token or any other secret in `config.js`.
2. Set `lang` to `'fi'` or `'en'` for the default language. With `null` it's English. Viewers can switch
   it, and `?lang=fi` in the address overrides it.
3. Upload `site/`.

The page shows one event at `https://example.com/?event=<id>`. Add `&participant=<id>` to open one rider.

Other settings (map tiles, time zone, polling and signal thresholds) are in `config.js` too, with notes.

### Without a server

The API can be static files too, for example in the same place as the page with `apiUrl: ''`. The page
asks for `events/<id>/track?since=...`. A static host ignores the query and serves the whole track, which
the page handles. That suits a finished event, or one whose track file a script refreshes every minute.

```
site/
  events/index.html       the event list (JSON, the host serves it for /events)
  events/<id>/track       the positions (JSON, no extension)
  events/<id>/route.gpx   the route or course
```

## API

The page reads three GET endpoints under `apiUrl`. Any backend that serves them works.

### `/events`

The list of events.

```json
[{
  "id": "my-ride",
  "start": "2026-06-06T06:00:00Z",
  "end": null,
  "type": "route",
  "title": "Coast to coast",
  "subtitle": null,
  "record": null,
  "participants": [{
    "id": "alex",
    "name": "Alex",
    "color": "#e4572e",
    "number": "94",
    "pair": "sam",
    "links": [{ "url": "https://www.strava.com/athletes/123", "label": null }]
  }]
}]
```

- `start` and `end` are ISO times. `end` is `null` while the event is open.
- `type` is `"route"` or `"checkpoints"`. Checkpoint events may add `cpRadiusM` (default 300) and
  `cpRequired` (default `true`).
- `title` and `subtitle` are a string, `{ "en": "...", "fi": "..." }` or `null`.
- `record` is `{ "seconds": 219960, "label": "..." }` or `null`. The label is optional.
- Each participant needs `id` and `name`. The rest is optional:
  - `color`, otherwise picked from a palette.
  - `number`, digits only, such as `"94"`.
  - `pair`, the riding partner: another participant's `id` (shown as a link) or a name.
  - `links`, each `{ url, label }`. `label` may be `null`.

### `/events/<id>/track?since=<ISO time>`

The positions, polled every minute.

```json
{
  "rideStart": "2026-06-06T06:00:00Z",
  "rideEnd": null,
  "participants": [{
    "id": "alex",
    "name": "Alex",
    "rideStart": "2026-06-06T06:00:00Z",
    "positions": [[1780725600000, 52.37, 4.89, 21.5, 6, 87, 0]]
  }]
}
```

- `rideStart` is the earliest participant's start, and `rideEnd` the event's end or `null`.
- Each participant repeats their fields from `/events` and adds:
  - `rideStart`, their own start.
  - `positions`, each `[timeMs, lat, lon, speedKmh, accuracyM, batteryPct, charging]`. Give each a
    different `timeMs`. The page skips times it already has, so returning positions from before `since`
    is fine. Optional fields can be `null`, or left out at the end:
    - `speedKmh`. Without it the page shows no current speed.
    - `accuracyM`. Without it the position counts as accurate.
    - `batteryPct`. Without it the page shows no battery.
    - `charging`, `1` or `0`.
  - `error: "upstream"`, optional, when their positions couldn't be fetched. Send `positions: []`.
- The response also repeats the event's `type`, `cpRadiusM`, `cpRequired`, `title`, `subtitle` and
  `record`.

### `/events/<id>/route.gpx`

The route, or for checkpoint events the course. See [GPX files](#gpx-files).

## GPX files

For route events the track (`<trk>`) is the route. Waypoints are ignored.

For checkpoint events each waypoint (`<wpt>`) is a checkpoint, in visiting order. The first is the start and
the last the finish. Tracks are optional parcours sections, only drawn on the map.

```xml
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="59.8227" lon="22.9719"><name>Start</name></wpt>
  <wpt lat="61.7992" lon="23.6341">
    <name>CP1</name>
    <extensions><radius>500</radius></extensions>
  </wpt>
  <wpt lat="70.0887" lon="27.9603"><name>Finish</name></wpt>
</gpx>
```

A checkpoint counts when a rider comes within its radius. The radius is the event's `cpRadiusM` (300 m by
default), unless the waypoint sets its own `<radius>`.

## How the numbers are computed

- **Distance.** Each position is snapped to the route, searching only as far ahead as the rider could have
  got, so loops and out-and-backs don't jump ahead. Positions over 300 m off the route don't count.
- **Average speed and ETA.** Average speed includes stops, since that's what predicts the finish.
- **Checkpoints.** They count in order, at the first accurate enough position inside their radius.
  The distance ridden is measured from the positions.
- **Signal gaps.** Late positions are merged in. Gaps show as dashed lines, and the rider greys out after
  `staleMinutes`.
- **Current speed.** Wi-Fi and cell positions report a speed of 0, so the page shows the recent average instead,
  marked "≈".
- **Rewind.** The slider shows the ride at any moment, and ▶ plays it back.
