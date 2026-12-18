# Using Commute Tracker

[README](../README.md) · [Deployment](deployment.md) · [API](api.md) · [iPhone Shortcuts](shortcuts.md)

## Track a commute

Open **Track**, choose **To work** or **To home**, and tap **Start commute**. Tap again when you arrive. The app then offers a rating and notes.

The web screen initially selects To work before noon and To home from noon onward, using your phone's local time. You can change this before starting. API requests supply their own direction.

Only one commute can run at a time. **Discard this commute** removes a running trip after confirmation.

## Add or edit a trip

Use **Add commute** to record a finished trip by hand. Tap a trip under **Recent commutes** to edit its times, direction, rating, notes, or stops, or to delete it. Use Previous and Next for older entries.

Add stops with their stopped and continued times. Stops must fit within the trip and cannot overlap. The history list shows elapsed time, while statistics use moving time after subtracting stops.

Expand **Route details** on a saved trip to edit its origin, destination, distance in miles, and no-traffic target in minutes. Changing a trip's direction preserves its saved route details, so update them too when needed.

## Commute profiles

Tap the gear on Track to open **Commute profiles**. Each profile has a name, home and work labels or addresses, and separate distance and target-time defaults for each direction. Only the profile name is required.

Use **New profile**, save it, then choose **Make active** when you want future trips to use it. A newly created profile becomes active only when you choose that action.

Every trip saves the active profile ID and copies its route defaults when it starts or is added manually. Switching profiles or editing defaults affects future trips. A running trip keeps the profile and details it received when it started.

On upgrade from the older settings format, existing defaults become an active **Default commute** profile. Older trips remain **Unassigned**. Select Unassigned or All profiles in Stats to include them.

## Timeouts

An unfinished trip is closed at its start time plus the timeout, which defaults to four hours. It is marked **Timed out** and excluded from statistics.

The app checks when it refreshes status and while the Track timer runs. Start and end API requests also check for a stale trip. The Docker health check is read-only.

To include a timed-out trip in Stats, open it and set the real arrival time, or explicitly confirm the displayed arrival time. Saving notes or route details alone leaves it timed out.

## Statistics

Use the time and direction buttons, then the smaller **Profile** dropdown. The dropdown initially selects the active profile. Choose a previous profile, Unassigned, or All profiles. For your complete history, choose **All profiles** and **All** time.

Week covers the last seven calendar days, month the last 30, and six months the last 182, using the server's configured timezone. These windows include today.

- **Average, median, fastest, and slowest** use moving time for the selected trips.
- **By day of week** compares weekdays. **By departure hour** compares departure times.
- **Time vs. target** shows a dot for each trip with a saved target. Positive values mean longer than target, and negative values mean faster.
- **Median vs. target** shows the typical difference. **At most 5 min over** includes every trip at or below target plus those up to five minutes over.
- **Route miles** sums the saved distances for trips with a distance. These are estimates based on the route values entered.
- **Time spent commuting** shows calendar week, month, and year totals for the selected profile. The week starts on Monday. These totals include both directions and use their own calendar periods, independently of the time and direction buttons.

Trips without route values still contribute to travel-time statistics. Target comparisons use the target saved on each trip. The API defaults to all profiles when no profile filter is supplied.

Trips with zero or negative moving time are omitted. The timed-out count covers the selected profile across all dates and both directions.

## Export and backups

**Download all data (CSV)** at the bottom of Stats exports all trips, including unassigned and running trips. It includes distance, target time, and profile ID. Location names and addresses are stored in the database and its backups.

See [Deployment](deployment.md#data-and-backups) for database paths and the backup command.
