# Changelog

What changed in each CasaTorch version. The illustrated version, with links into the app, is
[What's new](https://casatorch.com/docs/help/whats-new.html); after an update CasaTorch also shows a short
"What's new" sheet (find it again in Settings › Help). Items marked **Coming** are not available yet.

## Unreleased

### Big alerts, Away mode and leaks
- **Big alerts.** Any reminder can now take over every screen when it's due - "Feed the dog" at 5 PM, "Morning meds" at
  8 AM. It shows full screen with a friendly moving picture (a pet bowl filling up, an egg in a pan, a pill and a glass
  of water, or a swinging bell) and plays its chime for 2 minutes, or until someone taps it. One tap clears it on every
  screen. Turn it on in the reminder with "Big alert on every screen".
- **A pet chime.** A new reminder sound: three soft rising notes. On a big alert it plays 5 seconds, pauses 5 seconds and
  plays 5 more - the same every time, so a pet can learn what it means.
- **Smart speakers.** Big alerts can also play on speakers you pick in Home Assistant (Reminders › Big alerts & leaks).
  CasaTorch sets the volume you chose for the chime and puts each speaker back to its own volume afterwards.
- **Away mode.** A big switch on Home for when nobody is there to hear an alert. While it's on, the big alerts you
  marked "Keep quiet in Away mode" don't show, chime, play on speakers or reach phones. It can turn itself off at a time
  or when someone comes home (with Home Assistant), or stay on until you turn it off.
- **Water leaks take over every screen.** When any leak sensor finds water (Home Assistant, Meraki, Shelly Flood or
  YoLink), every screen shows "Water detected" with the sensor's name until someone taps Dismiss, with its own sound -
  30 seconds, 10 seconds of quiet, 30 more - on your speakers too. It's the same water leak alert as before, so phones
  get one push, not two, and Dismiss counts as "Got it". Away mode never quiets it. If you like, quiet hours can keep
  just its sound off at night (off unless you turn them on). A leak sensor reported by Home Assistant now shows within
  seconds instead of within a minute.
- **Bin night on Home.** The evening before pickup, a banner with your bins rocking gently says what to take out. Tap
  "Bins are out" and it's done on every screen.

### Cameras that look after themselves
- **Live video that heals itself.** A screen left on the Cameras tab for hours, or an iPad, no longer ends up with a
  frozen or blocky picture. Each live picture now checks that new frames are really arriving; when one freezes, the
  camera goes away or the tablet wakes from sleep, it reconnects on its own and keeps showing the last frame meanwhile,
  so there's no black flash. It tries again a little later each time before giving up on that kind of video.
- **Always close to live.** A picture that falls behind plays slightly faster to catch up, or jumps to now, and the
  video kept in memory stays small however long the screen is on. Every stream also gets a fresh connection about
  every 45 minutes, without a blink.
- **Sharp at every size.** Each tile asks for the camera's smaller stream when it's small and the full one when it's
  big, by the screen's real pixels, so an iPad isn't decoding a dozen full-size streams and a big tile on a TV isn't
  stretched. Tablets now play up to 4 cameras live at once, like a computer. Camera pictures are fetched at the size
  a Retina screen needs, and Meraki cameras send full-resolution pictures.
- **The screen stays on** while the Cameras page or a camera wall is showing (where the browser allows it).
- **Room for every screen.** Several screens can watch the same camera live at once (up to 12, and 16 cameras on one
  screen), and a screen that went to sleep or off the Wi-Fi no longer holds a camera connection until a restart.

### Weather and sports
- **A weather card you can read from across the room**: a bigger temperature, the sky in words, today's high and low,
  and wind and humidity on their own lines.
- **The forecast in detail.** Tap the weather for now in detail, the next 48 hours and 10 days from MET Norway. Days
  11-14 come from Open-Meteo, whose free service is for non-commercial use only, so they are off unless the owner turns
  them on in the settings file (`weather.longRange`).
- **Weather in other places.** Add up to 8 places by postcode or town name - "10001", "SW1A 1AA", "75008" or "Lyon" -
  and switch between them in the weather pop-out. CasaTorch looks each place up itself (OpenStreetMap, then
  Zippopotam.us for a postcode) and fetches its forecast at most every 30 minutes. Admins add and remove places.
- **Team pages.** Tap any team in the standings for its page: record, standing and where it plays, its whole season
  with scores and what's next with the time and channel, and its latest headlines.
- **AP Top 25.** The Scores pop-out has an AP Top 25 tab for college football and men's college basketball, with each
  team's movement, record and votes. Tap a team for its page.

### Fewer false alarms
- **Hold - I took it offline.** Switched a camera, device or access point off on purpose? An admin can put it on hold
  from its alert, its device sheet or the Alerts page. While it's on hold there are no offline alerts for it, it isn't
  counted as down, and it shows "On hold". The hold ends by itself as soon as it's back (or after a day, a week or a
  month, if you chose that). Safety alerts - water, smoke, gas, temperature, doors and locks - are never held.
- **A low battery is one alert.** A battery hovering around the line no longer opens and closes alerts again and again:
  it stays low until it's 5 points above your limit.
- **Network gear waits 5 minutes** before it counts as offline, so a router or access point restarting isn't news.
  Change it in Settings › Alerts.

### Safety and privacy
- **Weather without Open-Meteo by default.** CasaTorch's own weather now uses MET Norway for the forecast and
  OpenStreetMap and Zippopotam.us to find places. Open-Meteo is only used if the owner turns it on.
- **The alarm sound for speakers** is fetched at an address signed for that one file; nothing else can be fetched
  without signing in.
- **Steadier after a crash or a full disk.** A damaged alarm or hold file no longer leaves Away mode stuck on or a hold
  that never ends; only the damaged part is dropped.
- **Big alerts on every screen, even with a wrong clock.** A tablet whose clock is a few minutes off still shows a big
  alert for its full 2 minutes and chimes on time.
- **Team pages and the AP poll** are limited to a sensible number of lookups a minute.
- **Updates:** Node.js 22.23.5 (a security release) and three small library updates.
- More messages are translated: why a camera has no live video, and the offline and updating notes.
- **Scenes, scripts and groups follow the safety rule by what they do, not just their names.** CasaTorch now looks at
  what each Home Assistant scene, script and switch group touches. One that can unlock a door, open a garage door or
  gate, or disarm an alarm never runs from CasaTorch. One CasaTorch can't read, or that switches something with a
  door-like name, is held back until an owner allows it in Settings › Safety. A script is checked again right before it
  runs.
- **A name you give a device no longer changes how the safety rule sees it.** Renaming a device in Settings is only a
  label; the rule always goes by the name Home Assistant or the device itself uses.
- **A bin calendar link a member adds stays on the internet** every time CasaTorch reads it, not only when it's saved.
- Hourly and daily limits on asking for an owner reset code now really last an hour or a day.
- Reminder photos: removing one only ever removes a reminder photo.
- Only a home with Home Assistant lets `homeassistant.local` show CasaTorch inside its own page (for the HACS card).
- Some bookkeeping that anyone on the network could grow (waiting Google sign-ins, wrong voice tokens) is now capped,
  and a flood of wrong voice tokens no longer fills the activity log.

### Looks and feel
- **iPad in landscape:** app tests show their names and addresses again, and Settings › Alerts no longer squeezes each
  alert's name into a narrow column.
- **A new page opens at its top.** Switching sections (the side bar, the phone bar, More, or a link) no longer leaves
  you at the bottom of the next page. Links that point at something on a page still go straight to it.
- **No more text squeezed into a narrow column.** Quick switches never cut a name to a letter or two, camera names keep
  their line, Settings on an upright tablet shows one section at full width, and a dozen other spots (meals, household
  chips, status chips, the battery tile, the log) give their words room. A new check looks at every page, Settings
  section and main sheet at four screen sizes, in dark and light, so this doesn't come back.
- **Basic is a small chip by the clock** that opens Settings › CasaTorch Pro, instead of a bar across the top of every
  page.
- **Follow CasaTorch** in Settings › Help: YouTube, Reddit, X, Discord and Instagram. Help from other owners is now on
  the CasaTorch Discord.
- **A finishing pass.** One set of spacing, type, corner and shadow sizes across the app; buttons, fields, chips and the
  side bar answer the pointer the same way and show the same clear ring when you use the keyboard; cards have a soft
  depth in dark and light; the page you're on is marked in the side bar; sheets and messages fade in instead of
  popping (and stay still if your device asks for less motion); with a mouse, pages no longer shift sideways when a
  scroll bar comes or goes. In setup, the Back and Next buttons sit on their own bar, so the page scrolling under them
  never shows through.
- The app test sheet and the "Add from Home Assistant" list show the shape of what's coming while they load, instead
  of the word "Loading".

### App tests
- **The path fits.** In an app's sheet the path drawing fits its box by itself (and again when the window changes size),
  so the buttons, the details and the legend are never cut off and nothing needs scrolling sideways. Zoom in and out
  still work, and Fit goes back. Long paths (10 or more hops, several routes side by side) stay readable: their labels
  take turns above and below, and on a narrow screen the path runs top to bottom.
- **"What's slow?"** at the top of an app that's fine: how long it takes, which step takes most of the time and whose it
  is (the app itself, the internet in between, name lookups, your internet speed), and how much of the trip is your
  home and provider.
- **Route changed:** when the way to an app changes, its sheet shows the hops before and after, the round trip on each
  side, and See before and after.
- **Apps your home uses:** with Pi-hole or AdGuard Home connected, App tests suggests the apps your home looks up most
  that aren't tested yet, with one tap to add. Only app names are used, never who visited what; nothing is added by
  itself, and it stays within your plan's number of tests.
- The demo has a long path to try (Steam: 14 hops, three routes side by side, a route that moved).
- The App and network tests sheet's "Open" link went to Home; it opens Network.

### Alerts
- **Settings › Alerts › Which alerts.** Every alert CasaTorch can raise is now in one list, grouped into Safety,
  Security, Devices, Network & internet, Home and System. Each one has a switch and one line saying what it is. Many
  also let you pick how important it is, and some have their own limits. Changes save right away. Only an owner or
  admin can change them; everyone else can see them.
- **Off means off.** An alert you turn off isn't raised. It doesn't reach phones or the inbox, isn't on the Alerts
  tab and isn't counted.
- **"New device on the network" is off by default**, including on homes that already have CasaTorch. If you turned
  watching for new devices back on yourself, it stays on. Security Center still lists every device, and it links to
  the switch.
- **Safety alerts (water, smoke, gas and CO, freezing) are on by default.** Turning one off asks first. Alerts about
  sign-ins and password resets can't be turned off. Motion on a camera is off by default (it still shows on the
  timeline).
- **New alerts:** a door, gate or garage door left open (after 15 minutes), a fridge or freezer too warm (fridge above
  8 °C / 46 °F, freezer above -12 °C / 10 °F, for 30 minutes), a camera offline (after 10 minutes) and the disk almost
  full (under 10% free). You can change every limit.
- **Fewer false alarms:** a device must be offline for 30 minutes, and the internet down for 5 minutes, before an alert
  goes out. Water and smoke still go out at once. A fridge or freezer no longer counts as "near freezing".
- Setup no longer asks which alerts you want; the defaults are on Settings › Alerts. Running setup again keeps your
  alert rules.
- **Several at once is one alert.** When a few cameras or devices stop answering together (a power cut, a switch that
  restarted), phones get one alert - "3 cameras are not responding: Porch, Garage, Driveway" - instead of one each.
  Each one is still on the Alerts tab straight away. Low batteries, network gear and servers group the same way. Water,
  smoke, freezing and the internet going down never wait and never group. Turn it off in Settings › Alerts › Quiet
  hours & daily summary.
- **One alert, not two.** The same alert from two places (say Ring and Home Assistant both reporting the doorbell)
  within two minutes is kept once. Safety alerts are never merged.
- **Nothing lost to quiet hours.** What quiet hours held back from a phone now arrives as one summary when they end
  ("While quiet hours were on: 4 alerts"). Water, smoke and freezing always break through, as before. You can turn the
  summary off in Settings › Alerts.
- **Problems that fixed themselves aren't unread.** In the inbox, a device that answers again, a battery that was
  changed, or a "Cleared" note no longer counts as unread.

### Easier to use
- **Settings is in five groups:** Home, Alerts, Devices, Security and System, each with a short description. Long pages
  (Alerts, Look & main bar, Connections & AI) have headings. Old links into Settings still work.
- **Shorter wording** in about 55 places: empty pages, alert settings, Security Center, Connect, phones and setup.

- **Cameras always show a picture when one exists.** When Home Assistant has no picture for a camera (a Ring "Live view" camera nobody is watching, a camera that dozed off), CasaTorch gets it another way: the same camera's snapshot entity, a frame from its stream, or Ring directly. A camera with no picture yet shows a calm "No picture yet" instead of a broken image.
- Household has its own icon (a house with a heart), not a bin.

- The 3D home uses three.js 0.187.0 (its files are pinned by their hashes as before).

### Plans
- **Ring is now part of Basic (free).** Ring doorbells, cameras and chimes connect without Home Assistant on every
  CasaTorch, with no Pro needed. It is still marked Labs, because Ring has no official way in.
- **Secure access is now called Secure Remote Access**, in the app, the phone apps and all 13 languages.

### Looking after itself
- **Devices that get a new address are found again.** When your router gives Home Assistant, a Hue bridge or a Shelly
  a new address (after a power cut or a new router), CasaTorch finds it on your network. A Shelly without a password
  carries on by itself, keeping its tiles and alert rules. For anything with a key or password (Home Assistant, Hue,
  a Shelly with a password), Settings › Health shows the old and new address with one button, Use the new address:
  CasaTorch sends the key there only after an owner or admin taps it, because another device could pretend to be yours.
- **A full disk is tidied by itself.** When the disk is almost full, CasaTorch removes its own leftovers (temporary
  files, unfinished backups, old copies and the map cache). It never touches photos, scans, history or settings.

### Adding devices
- **New devices found.** CasaTorch now keeps looking for gear on your home network, every 30 minutes and whenever you
  press Look again: Home Assistant and new devices in it, Hue bridges, Shelly, Frigate, go2rtc streams, ONVIF and RTSP
  cameras, Sonos and Chromecast, UniFi, Pi-hole, AdGuard Home, your router (Bonjour, SSDP/UPnP and WS-Discovery), and
  Ring and Meraki gear by its hardware maker. They show at the top of Connect, with a count on the Connect tab. Add
  takes one tap: a Shelly is tested and added, a new Home Assistant device gets a tile on Home (and its room on
  Controls when Controls is arranged by room), and the rest open the guided setup at that item with the address filled
  in. The room comes from the Home Assistant area or the device's name. "Not now" asks again in a week; Hide is for good.
- **More in one tap.** A Hue bridge found on your network pairs right there: tap Add, then press the button on the
  bridge (CasaTorch waits 30 seconds for it). Frigate without a password is added with all its cameras. Pairing Hue in
  setup works the same way: tap Pair first, then press the button.
- **Setup fills in your home from Home Assistant.** With the Home Assistant add-on, the first setup page already has
  your home's name, time zone, °F/°C, currency and town position from Home Assistant. Change anything you like.
- **Add by address.** Type an address and CasaTorch asks it what it is.
- Only addresses on your home network are ever looked at or kept, names from the network are cleaned, and looks are
  limited (one full look a minute, 12 address checks a minute).
- **Removing a brand cleans up after it.** Connect › Remove now also takes that brand's tiles off every page (for
  everyone, every kind of screen, each person and each screen), its cameras off camera walls, and its per-device alert
  rules.

### Dashboards
- **Undo while editing** any page (Home, Controls, Cameras and the rest): the Undo button, or Ctrl/Cmd+Z, steps back
  through the last 30 changes, including Reset to suggested.
- **Export and Import a page's layout** as a file, to keep it, copy it to another CasaTorch, or try a friend's. Tiles
  this CasaTorch doesn't have are left out; Undo puts the old layout back.
- The edit bar fits on a phone: the help text, who sees the layout, and the buttons each get their own row.

### Faster
- **Nothing sent when nothing changed.** Pages now ask "has this changed?" when they refresh, and CasaTorch answers
  "no" (304) before compressing anything, so a screen left on Home moves about a third less data and the box does less
  work (in the demo house, 26 of 34 refreshes over two minutes came back as "not changed").
- The Photo reel's list of photos is kept in memory instead of being read from the disk for every tile.
- **Steady over weeks of running.** A screen that stops reading live updates (a tablet whose Wi-Fi froze, a laptop
  asleep with CasaTorch open) no longer makes CasaTorch keep every update for it; it is closed after a minute and opens
  again when it wakes. One timer now keeps every screen's connection alive instead of one per screen.
- **Cameras rest when nobody's looking.** With no screen open, cameras nobody is watching are asked for a picture every
  4 minutes instead of every minute (a picture is still never more than 5 minutes old when you look). Pictures kept in
  memory are capped at 64 MB.
- Sensor history forgets a device that hasn't reported for a day, so a replaced or renamed sensor no longer takes a
  place a new one needs. A few other lists kept in memory are now capped.
- The timeline draws the newest 120 events first, with Show more for the rest, and only draws the days on screen.
- A new soak test (`tools/soak.mjs`) runs CasaTorch with a busy Home Assistant, 20 screens and six cameras for ten
  minutes and checks that memory stays flat.

### Look
- Phones: every page's title and the inbox bell share one row, with the page's buttons under them (a long subtitle
  used to push the bell onto a row of its own).
- Tablets: the date and time no longer wrap under the page title; Home has its clock tile.
- Wide screens: Settings keeps each setting's button near its words.
- Controls: Rename devices has its own icon, so it isn't mistaken for Edit.

### Removing CasaTorch
- **Remove CasaTorch** (Settings › Updates & backup, owner only): offers an encrypted backup first, then in one tap
  ends every phone's and browser's pass for away from home, deletes Secure access, its address and the secure address
  at home (with their DNS names) at casatorch.com, takes the box off "Find my CasaTorch", signs every phone and browser
  out and, if you choose, erases everything CasaTorch keeps on the computer. Each step says how it went. Then it shows
  how to uninstall the program for the way it was installed.
- The installers can uninstall: `curl -fsSL https://casatorch.com/install.sh | sudo bash -s -- --uninstall`
  (`--keep-data` keeps the settings) and, on Windows, `$env:CASATORCH_UNINSTALL='1'` before running install.ps1.

### Pro
- **When Pro ends, CasaTorch says so plainly.** "Pro ended on <date> - Renew" in the banner and in Settings ›
  CasaTorch Pro; everything keeps working as Basic and nothing is deleted. A cancelled subscription runs to the end of
  the paid period plus the usual 14 days.
- **A daily check of the Pro key** with casatorch.com, so a cancellation, a refund or a renewal shows up within a day.
  If casatorch.com can't be reached nothing changes.
- Yearly plans now pick up their key a month at a time, by themselves.

### Security
- **Secure access helper updated** to Cloudflare's 2026.10.7, which no longer trusts certificates Cloudflare
  has withdrawn (older than 2026.10.2 is affected). CasaTorch downloads and checks it by itself after updating.
- **Secure access only opens on approved devices.** Requests to your home's secure address are now checked by
  Cloudflare before they reach your CasaTorch: only your paired phones (the CasaTorch app) and browsers you approve get
  through. Everyone else sees a plain "This home only opens on approved devices" page and never reaches your CasaTorch,
  not even its sign-in. Approve a browser at home (Settings › Devices & sessions › Approve this browser), or from the
  app by scanning the code the browser shows. New secure addresses have it from the start; an existing one gets it when
  CasaTorch updates (phones that are already signed in keep working while they pick up their passes). Health shows
  whether it's on. Everything CasaTorch already checked (sign-in, two-step sign-in, limits, Basic only at home) stays.
- **Sign-in alerts.** A new phone paired, a sign-in from a device you haven't used before, and every sign-in from
  away from home: an alert in the inbox and on your phones, saying who, which device, where (city or country) and
  when. Each person gets their own; the owner gets everyone's.
- **Devices & sessions** (Settings): every phone and browser signed in, with where and when it was last used, and the
  browsers approved for away from home. Sign one out, sign out everywhere else, or remove a phone, which also ends its
  access from away at once. The owner sees everyone's; others see their own.
- **Lock remote access.** One switch for the owner refuses everything from outside right away, until it's unlocked at
  home or from the CasaTorch app (with Face ID or your fingerprint).
- **Allowed countries** (optional): answer from away only in the countries you pick.
- **Signed container image.** The CasaTorch image is signed (Sigstore cosign) and published with its build provenance
  and a software bill of materials; each release's notes say how to check it. The compose file from
  casatorch.com/download names the release's image exactly, so it runs only the image that was published.
- **Locked-down container and services.** The Docker image runs as CasaTorch's own unprivileged user on a read-only
  system, with no setuid programs and no package manager inside, and its base image pinned exactly. The compose files
  and the Unraid template drop every extra right and set memory and process limits. The Linux service runs in a
  tighter sandbox (only ordinary system calls, no devices, other processes hidden), and the Home Assistant add-on asks
  for nothing beyond the Home Assistant API. If a NAS made the settings folder for another user, the container says
  how to fix it.
- **Pinned 3D engine files.** The 3D home's engine (three.js) is pinned file by file: CasaTorch sends a browser only
  the files it was built with, unchanged, and the browser checks them too.
- **Your secret key in the system's key store.** The key that seals every saved password and token is now kept with
  the system's own key store where there is one - the macOS Keychain, Windows data protection, systemd credentials
  (with the computer's TPM2 chip when it has one) on Linux and the Raspberry Pi, or a Docker secret - so a copy of the
  data folder alone opens nothing. Existing installs move over by themselves; without a key store nothing changes.
  CasaTorch never locks you out: if the key store doesn't open the key, CasaTorch keeps running, says so in Health and
  puts the key back once the key store works again. Backups still restore on any computer.
- **A new secret key on request.** Settings › Health › Secret key › Make a new secret key (owner, with your password):
  CasaTorch restarts and seals everything again with the new key. Nothing needs entering again.
- **Stricter browser protections.** CasaTorch's pages now run with no inline scripts or styles at all, Trusted Types
  (a piece of text can never turn into a script on the page), full isolation from other sites' windows and pages, no
  referrer sent anywhere, only the browser features it uses, and a year of HTTPS-only once you use the secure address.
- **A tamper-evident activity log.** Every event in the activity log is sealed to the one before it, so an event
  changed, removed or slipped in by anything other than CasaTorch shows up in Health. The JSON download is signed, so
  anyone can check later that it wasn't edited.
- **Security score** (Settings › Health): which protections are on - sign-in, two-step sign-in, the secure address,
  the key store, updates, backups, access from away, the activity log and CasaTorch's own files - each with a button to
  turn it on.
- Secure access: a CasaTorch restored on new hardware no longer lets devices that were signed out of away access back in.
- A new secret key can no longer lose a saved value when a file can't be written during the change: the old key stays.
- Activity log: an event removed from just before a restart of CasaTorch now shows up in Health too.
- Releases: the container image is published and signed only for a version tag.
- Trusted Types: pieces of HTML that rebuild a script tag or a handler once one is taken out are cleaned completely.
- Linux updater: what it writes in the data folder (progress, the settings copy, a rollback) is written as CasaTorch's own user, never as root.
- macOS: the service reads its key and switches to its own user before CasaTorch or any package it uses is loaded, so none of them runs as root.
- macOS: the service's log moves to /Library/Logs/CasaTorch, a folder only the system can change.

## 0.9.3

### Security
- **New secure-access tunnels have no rules on Cloudflare's side.** CasaTorch tells casatorch.com it writes its own
  tunnel rules, and casatorch.com then makes the tunnel "locally managed": there's nothing on Cloudflare's side that
  could point it anywhere else. casatorch.com also refuses every change to an existing tunnel's rules. Tunnels made
  before keep working; Repair moves one to the new kind (same address).
- **Only your CasaTorch can get certificates for its secure address at home.** CasaTorch sends its Let's Encrypt
  account with the request for its `lan-` name, and casatorch.com adds a CAA record that lets Let's Encrypt issue
  certificates for that name to that account only. Names made before get one at their next renewal.
- **Health warns about developer switches.** If CasaTorch is started with a setting meant only for building and
  testing it (such as `CASATORCH_PRO_DEV`, `CASATORCH_TEST` or `CASATORCH_ASK_FAKE`, or one that points it at another
  server), Health shows a red line naming it, and the activity log notes it at start. The demo is left alone.

### Cameras
- **Ring chimes without Home Assistant.** With CasaTorch's own Ring connection (Pro), your Ring Chime and Chime Pro now
  show up as chimes: whether each is online, its volume and whether it's snoozed. Tap one to change the volume or snooze
  it for 30 minutes to 24 hours. Like chimes from Home Assistant, they never count or show as cameras.
- **Timeline: everything at your doors and cameras in one list** (Cameras or Security › Timeline). Frigate's
  detections, doorbell presses, motion, the alarm and your locks (with who, when the lock or alarm says), and people and
  vehicles Cisco Meraki cameras count, grouped by day. Filter by kind, camera or person; tap an event to play
  Frigate's clip or see the picture taken right then. Basic shows the last 24 hours, Pro 30 days. Kept on your
  CasaTorch only, encrypted.

### Alerts
- **Your own inbox.** The bell at the top of every page counts what you haven't read and lists what happened, newest
  first: exactly the alerts your settings show you in the app (water, smoke and other safety alerts always). Tap one to
  go where it happened, mark one or all read, clear one or all. Everyone in the house has their own, kept on your
  CasaTorch and encrypted. What's sent to phones is still up to Settings › Alerts.

### Faster
- **The dashboard starts with less to load.** Network (with App tests) and Energy are now files of their own, fetched
  in the background and run only the first time you open them, so every other page starts with about a sixth less
  to download and run. They're kept like the rest of the app, so they open offline too, from the web app's saved copy.
  The 3D Home already loads only when you open it.

### Polish
- **Nothing fails quietly.** A tile that can't draw says so in its own place, with Try again, instead of a bare
  message; a page whose update fails says it's behind and how old what it shows is, with Try again, until the next
  update works.
- The new Timeline, Inbox and chime controls follow every theme (WCAG AA in all eight), add no motion of their own,
  and fit phones, iPads and wall panels with no sideways scrolling (checked on every page at 390, 820, 1024 and 1920
  pixels wide).

### Languages
- **Secure access speaks your language.** Every status, problem and fix in Settings › Secure access and its Health line
  is translated into all 13 languages, and so is the "You're away from home" page.

### Small things
- The activity log now names "Secure access was stopped to keep your home private" and shows it in red.

## 0.9.2

Security, privacy and cameras: what casatorch.com can and can't do with your CasaTorch is now enforced on the box, every
private key is encrypted, updates only ever go forward, and Ring cameras and chimes behave.

### Security
- **The secure-access tunnel reaches your CasaTorch and nothing else.** Its rules are written on the box (this
  CasaTorch only, private-network routing off), and rules sent from Cloudflare's side that point anywhere else - your
  router, Home Assistant, another computer, a proxy - or that turn on routing into your network stop secure access at
  once, with an alert and a line in the security log. Repair tries again.
- **Visitors through the tunnel stay outside.** A request that came through secure access is treated as one from away
  from home whatever address it claims, so the "Basic works only at home" and "sign-in required away" rules, and the
  home-only owner password reset, can't be got round.
- **Updates only go forward, and only when signed.** The Linux and Raspberry Pi updater installs nothing without its
  release key (it used to skip the check), and refuses a package that isn't the announced version or isn't newer. The
  install scripts refuse a 0.8+ release whose signed file list is missing.
- **The secure address's private keys are encrypted** on the box like every other secret (older ones are encrypted the
  first time they're read).
- **No install scripts**: no package runs its own scripts when installed, including on developers' computers and in CI.
- The Linux service runs with no special powers and with the kernel, clock and other system settings off limits.

### Backups
- **Every backup is checked before you download it**: opened again with its passphrase and read in full.
- **Check a backup file** (Settings › Updates & backup › Backup): tells you whether a file restores and what it holds,
  without changing anything.

### Activity
- **Export the activity log** as CSV or JSON (Settings › People & sign-in › Activity), for what the filters show. The
  CSV is safe to open in a spreadsheet: nothing in it runs as a formula.

### Cameras
- **Ring Chime and Chime Pro are chimes, not cameras**: they no longer count or show as cameras anywhere - camera
  counts, the Cameras and Security pages, camera walls, the 3D home and "New camera" notices.
- **Ring cameras play only through Frigate's go2rtc** when it has their stream (about a second behind), never through
  Home Assistant's video, which runs minutes behind.
- **Better matching to go2rtc streams**: names with or without "ring_", the "_2" Home Assistant adds when two devices
  share a name (each camera gets its own stream), and streams named after ring-mqtt's camera id.
- **Steadier live tiles**: a page redraw no longer restarts a live camera (no flash, no reconnect).

## 0.9.1

The first public release: the free download is open.

- **Scores work again.** ESPN's public scoreboard stopped answering requests that name an app, so the team list in
  setup came back empty. CasaTorch now asks ESPN the way a web browser does - only ESPN, and you can turn it off in
  **Settings › General › Scores**. Every other source still sees CasaTorch's own name.
- Test fix: the docs-link check knows about the Voice assistants page.

## 0.9.0

Every page is now yours to arrange - tap any tile for the whole story - plus a full Network dashboard, a rich Energy
dashboard, a Home AI Agent that shows its work, voice assistants, themes and backgrounds, and your CasaTorch from
anywhere with Secure access. Items marked **Coming** are not available yet.

**Editions.** Modular pages, drawers, the Energy dashboard, themes and backgrounds, tunable alerts, the Household page
and the Family board are in Basic. The Network dashboard (with a Cisco Meraki or UniFi connection), the Home AI Agent,
voice assistants and Secure access from anywhere are Pro (and in the 14-day trial). Safety is never Pro.

### Every page, your way
- **Modular pages**: Home, Alerts, Controls, Cameras, Security, Energy, Network, Reminders, Household and the Family
  board are all tiles you add, remove, drag and resize. Until you arrange a page, CasaTorch builds it from what your
  home has (solar gets a power-flow tile, Frigate gets Detections, each room gets its own tile) and offers new tiles
  in one tap when new devices arrive. Layouts for everyone, for phones, tablets or computers, just for you, or for
  one screen.
- **Tiles that grow**: a small tile shows the key number; bigger ones add a sparkline, a chart, then a table.
- **Tap any tile for more**: a drawer slides in with everything behind it - the weather's 48 hours and 10 days,
  your teams' standings, line scores and schedules, a stock's chart, the week's agenda, cameras live with what they
  saw, and every device with its controls and its last 24 hours. Drawers have their own address, so Back closes
  them and a link opens one.
- **Themes and backgrounds**: pick a theme and a background - gradients, the weather at home (day and night),
  the seasons, team colors, or your own photo (cleaned of location and other hidden data before it's saved). Each
  screen can have its own. Asked early in setup; changed any time in Settings › Look & main bar.
- **Docs one tap away**: a "?" on every page and Settings section, and "Learn more" on every setup step.

### Network dashboard (Pro)
- With a **Cisco Meraki** API key or **UniFi**: a live network map from the internet down to every switch, access
  point and camera, uplinks and cellular backup, Wi-Fi by network and band, top clients, switch ports with PoE and
  errors, events, firmware and license, new devices, your DNS filter, servers and apps - all tiles you can arrange.
- App and network tests on the same page, with the hop-by-hop path for each.

### Energy dashboard
- Power flow between the grid, solar, a home battery, the house and the car; what's on now and its cost; today,
  7 and 30 days; day by day; top consumers; sources hour by hour; an hour-of-day heat map; by room; this week vs
  last; peak hours; carbon; standby waste with what it costs a year; a tile for each metered device. Built from the
  meters your home has - nothing made up - and arranged like every other page. Bill forecast and 2 years of
  history stay Pro.

### Home AI Agent (Pro)
- **Looks things up for itself**: Home Assistant, every CasaTorch page, the weather, scores, headlines and - if you
  turn it on - the web. It reads only what the person asking may see.
- **Shows its work**: answers come with charts, tables and headline numbers, name their sources, and end with a
  next step you can tap. It still never unlocks, opens or disarms.
- **You choose what it sees**: cameras, location, the calendar and the family can each be kept from the AI.

### Voice assistants (Pro)
- **Alexa, Google Home, Apple Home and SmartThings** through Matter: add CasaTorch once in your assistant's app and
  your lights, plugs, fans, blinds, thermostats, sensors and scenes show up there, in step both ways. Locks, garage
  doors, gates and alarms are never shared. (Google Home asks for a one-time developer-console step for devices like
  this one; the docs walk you through it.)
- **"Hey Siri, Ask CasaTorch"**: ask your Home AI Agent by voice and hear a short answer, with an Apple Shortcut and
  a key for each phone that opens nothing else. Asking through Alexa is **Coming**.

### Alerts, your way
- **Settings › Alerts**: for each kind of alert - in the app, on phones, the sound, how often it repeats, quiet
  hours and a daily summary - for the household or just your phones, and per room or per device. Mute a device for
  a while from its alert.
- Reminders and Household pushes follow the same rules. Water, smoke, gas, carbon monoxide and freezing alerts
  always break through, and turning one off asks first.

### Your home from anywhere
- **Secure access is available**: with Pro, your CasaTorch works from anywhere through an encrypted address, with
  no port forwarding. On Basic, the secure address works on your home Wi-Fi.
- **iPhone alerts straight through Apple**: the iPhone and iPad app now gets alerts through Apple's own push service,
  with no Google service in between - still encrypted on your CasaTorch for that one phone. The CasaTorch apps are **Coming** to the App Store and Google Play.
- **Pages never go blank**: switching between Wi-Fi and cellular, or coming back to a tab, keeps the last data on
  screen while CasaTorch reconnects, with time limits and a retry behind every request. The app asks which home to
  open when a phone is signed in to more than one.

### Cameras
- **Live video, really live**: low-latency video from Frigate and Home Assistant cameras, in browsers and the phone
  apps, with sharp tiles and the full-quality stream when you open one.
- **Each camera once**: Cameras and Security show every camera one time, even when it's reached both directly and
  through Home Assistant; the others wait under Detected cameras, ready to add back.

### Setup
- **Make it yours** early on: the look of your CasaTorch, previewed live.
- **Two-step sign-in**, offered right after your login and strongly recommended, with recovery codes; the
  CasaTorch app adds Face ID, Touch ID or fingerprint.
- **Already in Home Assistant?** Setup explains what connecting Frigate or a Meraki key directly adds (live video,
  detections, the full network map) and what you can skip.
- **Change your setup** in Settings › General: every setup step can be opened again later.
- **App tests** show the path to each app as a graph, hop by hop, with the likely culprit.

### Household and Family board
- **Household** has its own page: bins, the mail, plants and laundry as tiles.
- The Family hub is now the **Family board**: same lists, chores, routines and meals, now as tiles too.

### Security, reliability and clean-ups
- **Passwords and keys are encrypted in your browser** before they're sent to your CasaTorch, on top of the
  encrypted connection - and stay encrypted on the box, as before.
- A person whose role is lowered to viewer can no longer switch things by voice; more of the app is covered by the
  automated attack tests.
- Faster main bar and Network page; fixes for phones, tablets and German text across the app.
- Public sources, plainly: CasaTorch names itself to scores, quotes and feeds, and a source that refuses shows "not
  available right now". Teams show as their abbreviation in team colors (logos are an opt-in switch). The AP News
  preset is gone; Wikipedia excerpts in the Home AI Agent are labeled with their license.
- Fresh screenshots, docs videos and tour film, and new store screenshots for the CasaTorch apps.

## 0.8.1

- **Who is it?** Security Center names each device by its maker (from the first half of its network address) and
  the names your network already knows, guesses its type, and explains each open service for that kind of device.
  A receiver's control port is shown as normal information instead of a warning; real risks stay red.
- CI tests on Node 22 and 24 (Node 20 is end of life).
- Fresh screenshots and videos everywhere.

## 0.8.0

The biggest update yet: draw your whole home, inside and out, and watch it live in 3D; Household and a Family hub (now Family board);
a rain radar; App tests hop by hop - and a release built for trust: attack- and failure-tested on every change,
complete backups, updates that roll back by themselves, and help when you're stuck.

**Editions.** Household, the Family board, the rain radar, App tests for the built-in apps, "Show only when..." and your
own weather station are in Basic. Everything in the 3D home is Pro (and in the 14-day trial). Safety is never Pro:
water and smoke alerts (gas and carbon monoxide count as smoke) repeat until someone taps Got it on Basic too.

### 3D home (Pro)
- **Drawing editor**: walls by length and angle with 45°/90° snapping, rooms of any shape sharing walls, doors and
  windows placed by their distance from the wall's edge (double, sliding, bifold, garage, roof windows), gaps and
  overlaps marked with a Fix button, stairs (straight, L, U, spiral) and roofs (flat, gable, hip). Saves as you go;
  undo and redo everything.
- **One editor with tabs** in build order (Floors, Rooms, Furniture, Outdoor, Devices, Network, Colors) and
  "What can I add?" search. Rooms from Home Assistant areas in one tap. Trace a robot-vacuum map or a plan picture;
  import Sweet Home 3D and DXF with a preview.
- **Outside and furnished**: lawn, terrace, paths, sloped driveways, beds, gravel and pools with depth; fences,
  hedges, awnings, strip lights; 29 pieces of furniture and "Furnish a room".
- **Live**: doors, windows, garage doors, blinds and curtains move as they do; heating and cooling glows, fans,
  TV pictures, alarms; camera views that turn red on motion; sunlight through skylights; solar, battery, car
  charging, the robot vacuum, a heat map and an optional pet that follows open doors.
- **Replay** the last 24 hours, 3 or 7 days (lights, doors, motion, power - never people or trackers). Eye-level
  walk-through and saved views. Network devices on the plan with a Wi-Fi coverage estimate. Voice: "Show me the
  kitchen".
- **Photo-real scans and imports** (GLB, glTF, USDZ, OBJ, PLY), lined up automatically with a lighter copy for wall
  tablets; compressed scans supported. LiDAR scanning in the CasaTorch app is **Coming**.
- **Plan backups**: automatic restore points (scans included), download, template without devices, upload to
  restore or move. A damaged plan comes back from its newest restore point.
- **Wall-tablet modes**: quality levels, frame-rate readout, night dimming, photo screensaver, status chips. About
  half the draw calls, rests when nothing moves, shader warm-up for a smoother first picture; old browsers get a
  clear card instead of a blank page.

### Household, Family board, rain radar (Basic)
- **Household**: bin day from a schedule, Home Assistant waste sensors or a city calendar (holidays skip or move
  a pickup), "Take out the recycling tonight" on every screen; mail, thirsty plants, washer/dryer/dishwasher
  countdowns; the Household widget. Reminders on phones are Pro.
- **Family board**: shared lists (two-way with Home Assistant to-do lists), chores with stars, goals and rewards,
  kids' routines, a weekly meal plan; "Show only when..." widgets; your own weather station replaces "now".
- **Rain radar** widget: the last couple of hours of rain, looped, with "Rain likely in about 15 min".

### Network
- **App tests, hop by hop**: picked for you in setup; each hop's network, round trip and loss, a 7-day history
  marking route changes, and the likely culprit. Basic: built-in apps, up to 8 tests; Pro: your own sites, up to
  30, with alerts.
- Public address and provider now come from Cloudflare's trace page and RIPEstat (no token needed), replacing
  ipinfo.io's legacy API.

### Security
- Automated security and attack testing runs on every change, with the unit tests.
- A brand-new box can only be set up by its owner.
- Safer handling of links and addresses CasaTorch fetches for you.
- Stronger protection against password guessing; password checks no longer pause live updates.
- **Signed installers**: install.sh, install.ps1 and the Home Assistant add-on install the newest release (never
  `main`) and check every file against the release's signed file list before anything runs. The add-on no longer
  runs as root.
- Phone push relay bound to the box's own key. Privacy Notice retention table; Terms updated October 17, 2026
  (accepted once, with one tap, at the next sign-in).

### Reliability
- **Backups carry everything** (Family board, Household, reminders and photos, App tests, replay, layouts, the secure
  address at home and the box's identity), encrypted with AES-256-GCM.
- **Updates roll back by themselves** on a Box, Raspberry Pi and Linux if the new version doesn't answer within 5
  minutes; Settings › Updates & backup shows what's new, progress and how it went.
- A Home Assistant connection that goes silent is dropped and reconnected within about 90 seconds.
- Damaged data files are set aside (never overwritten) and the last complete save used; Health says which.
- About 80% fewer writes a day (memory-card wear), about 3× faster start and a third less memory.
- A failure suite (Home Assistant down/silent/slow/flapping, every file damaged, a full disk) runs on every change.

### Help when you need it
- 10 guided troubleshooters in Settings › Health › Get help that run real checks; "Send me a test alert".
- A **support file** you read in full before sharing, with passwords, names, e-mail, IP and MAC addresses masked;
  "Copy summary" for an e-mail or forum post.
- "I'm locked out" for the owner: a one-time code shown on the box itself, home network only, 30 minutes, and
  everyone sees it was used.
- Activity log (who signed in, what changed - names, never values), Getting started checklist on Home, and the
  What's new sheet.

### Also
- More of the app translated (settings, sign-in, setup messages, dates and times) in all 14 languages;
  accessibility labels and announcements; compressed API data.
- Open-source licenses in Settings › Help › About CasaTorch, and THIRD_PARTY_NOTICES.md.
- Phone apps (0.8.0, build 800): store texts, screenshots and icons ready - the apps are **Coming** to the App Store
  and Google Play.
- Secure access self-test and repair is **Coming** with Secure access (away from home).

## 0.7.1

A polish release.

- **Setup that takes care of you**: picks up where you left off ("Welcome back"), errors in plain English with How
  to fix, addresses tidied for you, Home Assistant, Hue, Shelly and Frigate found on your network, and a 26-second
  film of the demo house on the Welcome page.
- **Settings › Health**: 15 checks, each green, amber or red, with Fix it where CasaTorch can fix it; automatic
  retry and one combined alert; settings history with one-tap restore; self-repair of damaged settings and sign-in
  files, crash-loop rollback and a watchdog.
- **Security hardening** across storage, logs, alerts and the browser, and a new Security and encryption page.
- CasaTorch announces itself on the home network (Bonjour) for the phone apps (**Coming**); phone apps hardened
  (iPad, offline, back button, https first).

## 0.7.0

Setup language and location, the phone step with a pairing QR code, the Home AI Agent step, keys entered inline,
Frigate's secure port, camera duplicates and detections, Home Assistant energy, Reminders, headlines, optional
two-step sign-in for the app, and 7 more languages.

## Earlier versions

See the [releases page](https://github.com/casatorch/casatorch/releases).
