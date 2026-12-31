## v0.13.8 - 2026-12-31
- **Pegman hover previews** now cover **Google, Baidu, and Tencent** panoramas
- Pegman coverage can be toggled on and off directly from the map control
- New **Toggle minimap** hotkey for quickly showing or hiding the location-editor minimap

## v0.13.7 - 2026-12-28
- **Street View Pegman** on the map: drag onto the map to open coverage, hide or show coverage from the control, and pick a **Pegman style** in Settings or map settings. With Pegman enabled, a **minimap sprite** rotates to match your view
- One **expression language** for filters, rankings, scores, and **apply metadata as tags**: combine conditions, quote awkward field names, and treat tag names as true or false. **Heading** ranges wrap around, like 330° to 30°
- **Recolor tags** along a gradient or build your own. **Custom gradients** are shared between Recolor, the **Gradient** plugin, and **Heatmap**
- **Default tag color** in Settings for new tags and imports
- **Commands** to remove, rename, and recolor the **selected tags**. Tag menu actions that used to say “in selection” are now **in other selections**, and only show when something else is selected
- The **duplicate locations** pane updates as the map changes, shows what sets each place apart, marks which location a merge keeps, and lets you **merge here** into any duplicate
- **Map generator**: **probe density** multiplier for Coverage sampling
- **Cycle marker style** command; click the position in the **review bar** to **jump to a location** number. **Import** can pick any file type
- The **heatmap** stays hidden on a map until you turn it on
- Fixed Pegman hover preview when Street View hides its pano UI
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.13.4 - 2026-12-02
- **LocalGuessr** play UI is rebuilt: classic or endless rounds, timers, streaks, Learnable Meta clues, and a richer sidebar. Past games open a summary or start again with the same rules; stats cover country, provider, mode, and score trend. Guess pins can use a custom avatar image URL. Streaks can reverse-geocode with **Local** or **Nominatim**
- **Escape** cancels a polygon or measurement in progress; **Backspace** removes the last point. Looking straight down in Street View no longer drifts the cursor, and the panorama fills its panel again after the layout changes
- The map uses far less GPU while idle. Walk markers can show as an outlined marker. Plugin overlays keep a stable draw order over editor markers
- **Heatmap** and **map generator** settings follow changes made in another window on the same map
- Downloads toast the **saved filename**, including Vali coverage downloads
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.13.1 - 2026-10-26
- **Street View** keeps a **pinned panorama** when a lookup fails, **validates locations at the pin**, and **cancels tile downloads** when you stop the job. Pointing north keeps pitch, trail geocode stays put while you walk links, and enrichment can fold into the same undo step as a save
- **Import** preview lists tags with checkboxes so you choose which file tags to bring in
- **Selection undo and redo** are separate from location edits (Mod+Alt+D / Mod+Alt+Shift+D)
- **Polygon selections** share one fill and stroke overlay; with the polygon tool active you can **drag vertices** or **click a vertex to remove** it
- **Heavy map work** (reopen, export, copy, delete, checkout, nested folder rename and delete) runs off the UI thread so the editor stays responsive
- The **measure tool** removes a node on a click; dragging still moves it once you pass the click slop
- **App zoom** has rebindable shortcuts and a reset command; built-in webview zoom hotkeys are disabled so they do not fight the map
- **Dialogs** anchor from the top of the window. Failed boot or map open shows an error with a way back; **mouse back and forward** work in-app
- **Sun Position** can draw sun-direction rays for the **current selection** as well as all locations. **Heatmap** and **Vali** reset actions behave as icon buttons with confirmation; **LocalGuessr** countdown can go down to five seconds
- The **Gen4 camera classifier** plugin is removed; Street View Gen4 generation labels are unchanged
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.11.8 - 2026-10-17
- **Enrichment metadata** works again when Google is only reachable through your system proxy or VPN. Metadata fields no longer stay on “Waiting” while copyright and other steps that do not need Google still finish
- Street View **metadata and tile reads** retry when the connection drops before an answer arrives
- **Heatmap** asks for confirmation before a reset clears its layers
- Renaming a **tag folder** keeps the order you saved for that folder
- **Undo** can group edits again after an autosave lands in the same group
- A **maximized map window** stays maximized when you close it from the taskbar while minimized
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.11.7 - 2026-10-06
- **Street View coverage**, ordinary markers, and the selection each have their own opacity. Faded markers stay see-through instead of erasing the map underneath
- Empty **tag folders** keep the order you saved, and move with the rest of the tree
- **New maps** can start from the preferences of the map you have open. Shortcuts, tag folders, aliases, and plugin data stay on the map they belong to
- The map list can **duplicate** a map. An open map can be **saved as** a new one, including uncommitted edits, without its version history, edit history, or sync link
- **Heatmap**, the **map generator**, and **Vali** keep their own settings on each map
- The map generator can **import and export a preset**: regions and settings in one GeoJSON file
- The bundled **Vali** editor is 3.2.1, and each map keeps its own definitions and tags
- One **enrichment** run is a single undo step
- **Sync** keeps a short history of recent runs. From a linked map you can create a new **GeoGuessr** draft or a new **map-making.app** map
- **Validate locations** can report several findings on the same place: newer coverage, a pin away from the default, a default that is not the newest, a broken panorama id, unofficial coverage, a better camera, or no coverage
- **Disambiguate** ranks groups from counts that do not overlap
- The **command palette** stays clickable when it opens over a dialog
- Pasting a **Google Maps** link keeps the panorama, camera, and tags
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.11.6 - 2026-09-29
- **Export** can target **GeoGuessr**, **map-making.app**, or **this app**. GeoGuessr stays coordinates and panorama ids; map-making.app adds tags; this app also keeps extra fields, field definitions, and doclinks. Alternative provider sources stay on every format
- **Map click** can create a location, select only, or select the nearest location. The hotkey cycles the three
- The **map list** shows uncommitted changes since the last commit, and a mark for each sync provider a map is linked to. Either mark can be hidden in Settings
- A **pivot table** can use all locations, the active selections, or a field for both rows and columns. **Within** limits the table to the current selection or a saved one. Ctrl+click selects that value on its own
- **Set heading, pitch, and zoom** on every selected location. A blank field is left as it is
- The **Street View trail** tip uses the same marker shape as the map and points along the path. Circle markers stay a dot. Look speed goes up to 20
- A self-crossing polygon is split into simple areas before it becomes a selection
- **Baidu traverse** shows how far the panorama-id scan has gotten, and how many ids it checks per second. Baidu metadata lookups stay faster when many ids are in flight
- Import preview is kept per window, and confirming one file leaves the others
- Sync refuses to apply a remote map that comes back empty, and a pull is recorded only after the locations are updated
- Restoring a version waits until the map is closed in every window. A failed restore reopens the map, and a failed save keeps your uncommitted edits
- Ghosted selections stay in the list when you combine, invert, or pick from the active ones. An inverted tag keeps the tag's color
- Field expressions read numbers the same way filters do
- Switching locations quickly no longer lets a slow panorama overwrite the one you opened later
- Resuming a review keeps its place when the location under the cursor was deleted
- A plugin that fails to start no longer stops the other plugins
- Inline selection labels stay on one line, and suggestion menus follow their field while a dialog opens
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.11.4 - 2026-09-29
- **Map generator** can probe **Google**, **Google tiles**, **Apple Look Around**, **Yandex**, **Baidu**, and **Tencent**
- **Baidu traverse** scans a panorama-id range. Set how many requests run at once, skip a time of day, and start with no polygon selected; a map file can fill in the start and end ids
- A traverse find that is not normal coverage gets one tag, either **hidden coverage** or **timeline coverage**
- Extra filters cover altitude, time of day, publish date, author, photosphere / drone / night, and heading. Settings that do not apply to the current provider or mode stay hidden
- **Auto tagging** can label a find with the provider, year, month, update type, country, country code, subdivision, road name, polygon name, Baidu panorama id, and publish date
- Google generation can show a **desktop notification** and post the same news to a **Discord** webhook
- **LocalGuessr** can show a **Learnable Meta** clue after each round when you turn it on and set a map id
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.11.3 - 2026-09-22
- **Map generator** can sample on a **grid** (honeycomb) as well as random, Poisson, blue-line, and kernels
- Coverage-mode probes can follow **road density**, spread **evenly**, or sit **balanced** between the two
- **Find curves** keeps two-link forks whose bend is sharper than a chosen angle
- The generator sidebar shows live **hit rate**, locations per second, and how evenly finds cover the probed area
- Generator **speed** and **number of generators** settings are gone; sampling runs in larger batches
- **Street View trail** can be shown, recolored, and given a current-position marker
- Bulk **Unpin** clears a pin-to-pano-ID flag without resolving a new panorama
- **Apply metadata as tags** previews how many tags and locations will be created, and warns when many values are left ungrouped
- **Stats for Nerds** shows procedure-engine activity: in-flight requests, retries, and instances
- Long enrichment and Street View jobs **stream results as they arrive**; cancelling no longer waits on a rate slot, and one enrichment run undoes as a single step
- Bundled **Open Sans** and country-flag fonts so labels and flags look the same everywhere
- Field formulas treat quoted numeric extras as numbers
- A Street View metadata batch that comes back empty is treated as missing coverage, not a corrupt request
- Finishing a rectangle or lasso over Street View no longer opens coverage as if you had clicked the map
- A half-installed plugin sidecar repairs itself instead of staying broken
- Idle procedure runtimes are released after a wide enrichment
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.10.9 - 2026-09-19
- **Background jobs** keep bulk operations and generation running after you close the dialog; a tray in the bottom bar shows progress, and leaving or quitting a map asks before cancelling that work
- **Pin to panorama** prefers official Google Street View over a nearby photosphere or user photo
- The Street View **date picker** can fall back to official coverage when the current panorama is unofficial
- **Validate locations** treats a newer capture month as an update, not just a different nearby panorama
- **Sun Position** can draw sun-direction rays on the map, with length, width, and color in the plugin sidebar
- map-making.app **API keys** are stored in the system keychain instead of ordinary plugin storage
- Pasting a **Google Maps** link (including short links) is more reliable
- Field formulas and map-open warnings show clearer messages
- Long enrichment and Street View lookups stay more reliable on unstable connections
- Polygon tools keep the shape when you finish drawing; merging duplicates no longer flashes an empty dialog
- Plugin settings live in each plugin’s sidebar, not on marketplace cards
- Fewer map and Street View crashes when many overlays are open
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.10.6 - 2026-09-12
- **High and Ultra country borders** use the same country list as Standard, with padded coastlines, at about half the download size
- **Distance units** can be metric, imperial, or automatic from your system; they apply to the measure bar, map overview, merge distance, and other distance fields
- **Duplicate preference** in map settings is a formula that decides which location survives a merge or prune; **review order** can walk locations by a formula as well
- **Enrichment** fills each field as soon as it is ready, instead of waiting for the slowest one; the bulk dialog shows per-field progress, speed, and failures
- Every bulk operation offers **Select failed** for the locations it could not process
- **Search** works the same in the map list, tags, command palette, and manual: accents are ignored, and words can be typed in any order
- **Plugin commands** appear in the command palette alongside built-in actions
- **Drop marker** copies the panorama you are looking at, not the one already stored on the location
- Launching the app a second time focuses the existing window instead of opening another copy
- Windows open more cleanly, without a maximized flash
- A crashed plugin only closes its own panel; it no longer takes the rest of the editor with it
- Plugin updates at startup run once, even when several windows open together
- Files exported from Excel import correctly; map exports keep field definitions even when a map has no tag colors
- Dialogs, date and color pickers, and collapsible panels behave more consistently
- Fixed saved selections being dropped when older maps were reopened
- Fixed ghosted selection counts, bulk progress totals, and enrichment treating some failed locations as successes
- Fixed tags that could not be dragged back to the top level, and drop-to-merge when two tags share the same path
- Alternative Street View providers (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported

## v0.10.0 - 2026-08-29
- **App UI is now available in seven languages** (English, German, French, Russian, Simplified Chinese, Spanish, Japanese, and Polish), with clearer settings layout and a refreshed welcome screen
- **Saved selections** can be stored and reused from the map sidebar; selection and filter tools share one consistent way to pick locations
- **Bulk enrichment and field tools** run faster and more reliably, with a clearer progress experience in long jobs
- **Vali** can download coverage data from the app; optional **pre-release updates** appear in the updater when enabled
- **Heatmap** plugin: custom gradient editor, smoother overlay on large maps, and saved-selection sources
- **Vision**, **iNaturalist**, and **Copyright** plugins updated for the new plugin UI helpers; Copyright runs as a background procedure
- **Doclinks** assign dialog and tag tree improvements; easier keyboard reordering and tagging of empty fields
- **Copy diagnostics** from Settings for troubleshooting; screenshots copy to the clipboard by default
- **LocalGuessr**: open Street View from answer pins on the result map; compass navigation disabled in NMPZ mode
- **Alternative Street View providers** (Baidu, Tencent, Yandex, Apple Look Around) remain fully supported alongside Google
- Faster map editing and selections on large projects; smoother Street View rendering and pano loading
- Fixed map data recovery after unexpected shutdowns; fixed selections and tags getting out of sync after some edits
- Fixed enrichment and Street View fetches continuing after you cancel or switch locations
- Fixed hotkeys and settings not updating in other open windows; fixed layer and coverage display glitches on some basemaps
- Fixed duplicate markers when selections overlap; fixed import and tag edge cases around folders and renamed fields

## v0.9.1 - 2026-08-08
- Location actions in the map right-click menu; select country/subdivision under cursor
- Rebuilt measure tool on every map style; Street View screenshot button
- Collapsible fullscreen tag bar; movement-mode cycle hotkey; finer fullscreen minimap sizing
- Layer opacity toggle remembers last non-zero value; unset location zoom opens fully zoomed out
- Faster selections, duplicate detection, field filters, exact date lookup, and vision search
- **Trekker** camera type in filters; antimeridian-safe selections and generator regions
- Fixed overlapping selection paint order, bulk import tag without Enter, pano UI hiding nav arrows
- Fixed stale tag counts after commit checkout, tag revival on map reopen, date picker hotkey focus
- **LocalGuessr**: undo moves; tag answer locations from the result screen or summary; country/state streaks continue across games
- Infinite LocalGuessr games ask whether to **End** (save a summary) or **Exit** (keep under Ongoing and resume later)
- LocalGuessr score trend chart can filter by time range (all time, year, month, week, today)
- After each round you can pan and zoom the result map; the guess map resets for the next round
- Fixed LocalGuessr blanking the app between rounds; fixed some unofficial Street View panoramas not loading
- Copy tag counts to the clipboard; map exports include tag counts
- Tag path truncation also applies in flat view; drag an alias out of the tree to remove it; deleting a folder keeps its tags as plain leaves
- Street View screenshots work for Yandex and Apple panoramas

## v0.8.9 - 2026-08-04
- **LocalGuessr plugin gains NMPZ mode**
- Guess map now cycles basemaps (map → satellite → OSM → vector) via a new layers button
- In-game compass controls now reuse the app's built-in control and respect Street View viewer-control settings
- Show Street View coverage toggle in Layer Settings — allows users to off street view coverage layer

## v0.8.8 - 2026-08-04
- **LocalGuessr** plugin — singleplayer GeoGuessr game with streaks, breakdown, and analytics
- **Road Trip player** plugin — build and play hyperlapse sequences from selected Street View locations
- **Expand Street View links** — grow link graphs from selected locations (Google, Baidu, Tencent, Yandex)

## v0.8.6 - 2026-07-31
- **Tags settings section** for tree view, path truncation, folder colors, and suggestion limit
- Tag manager **flat/tree toggle**, **create tag**, and always-visible new-folder control (disabled in flat view)
- Folder row colors: **random** (path-based) and **child tag gradient** modes; refresh tag labels when those settings change
- Fullscreen tag bar and location hotkeys respect **tag suggestion limit**
- Turning off Baidu/Tencent or Yandex providers **disables the matching alt basemap** when it was active
- Layer config section headers and tag manager toolbar stay on one line (no awkward wrapping)

## v0.8.5 - 2026-07-27
- **Paste or search bare pano IDs** (Google, Baidu, Tencent, Yandex) to create a Street View location without a full maps URL
- Fixed Baidu and Tencent **Click-to-Go** occasionally jumping to the opposite panorama when clicking toward the upper-center of the viewport (positive pitch)
- Restored **reverse geocode provider** in Street View settings, with a clearer label and description
- Enrichment dialog dropdowns now scroll when option lists are long
- Fixed e2e suite crash when Node loads app modules without Vite (`import.meta.env.DEV`)
- CI: install GTK/WebKit deps via `apt-get` so `pkg-config` finds glib (fixes rust-tests)

## v0.8.4 - 2026-07-27
- **Built-in language setting** (English / Simplified Chinese) with app-wide UI localization
- Message catalogs for settings, dialogs, commands, hotkeys, plugins, and the plugin marketplace
- Locale-aware date and number formatting
- Fullscreen geocoding overlay now respects the show-geocode setting

## v0.8.3 - 2026-07-26
- **Yandex Street View provider** (coverage, preview, jump, download, and basemap)
- Fixed Tencent Street View tile projection at max zoom and coverage-layer rendering
- Fixed Baidu Street View link parsing for panorama navigation arrows
- Fixed fullscreen mini Street View preview hover-expand stretching the panorama canvas
- Fixed LocationPreview tag staging using stale map metadata (save/remove/create tags)

## v0.8.2 - 2026-07-25
- New setting for the color of newly drawn polygons
- Overlapping selections draw one marker per location instead of stacking duplicates
- Faster marker rendering and selection updates on large maps
- Plugin cards explain their labels on hover
- Fixed pulling a nested group out of a composite duplicating its children
- Fixed lag when hovering long suggestion lists
- Fixed GPU memory churn from the search coverage overlay

## v0.8.1 - 2026-07-22
- **Sync maps with map-making.app and GeoGuessr**
- First sync offers merge or mirror when both sides already have locations
- Sync connections show provider icons, your account avatar, and a link to open the remote map in the browser
- New subdivision enrichment field
- Review bar and geocoding info in fullscreen
- Fullscreen tag palette opens on hover
- Plugin installs and updates that require a newer app version are blocked instead of breaking
- Movement mode now applies to keyboard controls
- Fixed tooltips overlapping during handoff and arrow color seams
- Fixed a clipped tag delete outline and a stray scrollbar in the location preview

## v0.8.0 - 2026-07-19
- **Doclinks: link tags to sections of a Google Doc, with an in-app document reader**
- **UI overhaul: refreshed dialogs, buttons, checkboxes, and consistent styling app-wide**
- Fullscreen map mode with a floating, draggable Street View preview
- Saved selections can now be used anywhere a selection is picked, including as a heatmap source
- Drag tags and folders into folders, and ctrl+drag to move a block of selected tags together
- Tag folder color setting: fixed color or inherit from the first child
- Declare empty tag folders
- Whole-layer marker opacity control, with hotkeys to toggle Street View/marker opacity
- New corner status tray for update, plugin, settings, and bulk-action buttons
- Map list label filter syntax with clickable label chips
- New dark and multi-provider vector basemap styles
- Live render stats in Stats for Nerds
- Export dialog settings are now remembered per map
- Local REST transport for the MMA API
- Heatmap plugin: multiple simultaneous layers and more gradient options
- Fixed doc links tooltip claiming an undo option that doesn't exist
- Fixed the pano date count badge losing its text color
- Fixed the generator plugin's "set caps" prompt using a native popup instead of an in-app dialog
- Fixed the map context menu appearing behind other panels
- Fixed the min-distance picker missing a meters label
- Fixed Street View coverage dots stuttering while panning
- Fixed saved selections breaking when a referenced field was renamed
- Fixed tag renames needlessly resyncing selections
- Fixed dragging a tag over an invalid folder leaving a move armed
- Fixed imports keeping raw tag order values instead of rebasing them
- Fixed the app losing your open map session after an update install and relaunch
- Fixed changing the generator plugin's target not applying to an already-running job
- Fixed month groupings sorting alphabetically instead of by calendar order
- Fixed Street View tiles being throttled unnecessarily on the vector basemap

## v0.7.6 - 2026-07-13
- Opt-in Discord Rich Presence, with a privacy level setting
- Fixed metadata fields occasionally being lost when several enrichment steps wrote to a location at once
- Fixed Street View coverage dots lagging the map after panning across large areas
- Fixed the plugin sidebar staying visible outside plugin views

## v0.7.5 - 2026-07-12
- Close an in-progress polygon by clicking its first vertex
- Polygon drawing now works the same on every map style

## v0.7.4 - 2026-07-12
- New vector basemap and a redesigned thumbnail basemap picker
- Legacy map style now works with terrain and satellite, with labels drawn above Street View coverage
- New map styles: Arctic, Ember, Forest, Noir, Dusk
- Map settings toggles to hide POIs, transit, highways, and road labels
- Bulk panorama download
- Command to pick an evenly spaced subset of a selection
- Pivot plugin: percentage modes, value shading, smarter bucketing, ctrl-click column selection
- Gradient plugin: reverse toggle and steadier layout
- Plugin sidebars remember their state between visits
- Enrichment and field management unified into a single dialog in the editor header
- Animated tag reordering, with improved drag UX
- Faster large-file imports, and the map no longer stalls while an import auto-commits
- Cleaned up settings, status bar, and map-type menus
- Fixed one failing location aborting bulk validation
- Fixed mouse wheel not scrolling dropdowns inside dialogs
- Fixed clicks while measuring opening locations instead
- Fixed Enter in the map list opening a loosely-matching map
- Fixed pasting a single location zooming all the way in
- Fixed overlapping zoom buttons in the panorama viewer

## v0.7.3 - 2026-07-05
- Bulk operations now show throughput (items/sec) and elapsed time
- Copyright plugin is more accurate
- Plugin sidecar downloads are now verified against release checksums
- Fixed deleted metadata fields reappearing after saving
- Fixed unofficial panoramas failing to load
- Fixed metadata field labels showing incorrect capitalization
- Fixed plugin sidecar processes not always shutting down on exit

## v0.7.2 — 2026-07-03
- Fixed sidecar plugins opening a console window on Windows

## v0.7.1 — 2026-07-03
- Poisson disk, blue line coverage, and BFS kernel sampling modes for the map generator
- Vali generate and download can now be cancelled mid-operation
- Welcome dialog on first launch with links to the manual and Discord
- Discord and manual shortcut buttons on the map list screen
- App is now referred to as "Map Making App" in the UI
- Fixed plugin type declarations exporting mangled names
- Fixed map list scrollbar visible behind the manual

## v0.7.0 — 2026-07-03
- **Vali generation is now 5x faster, runs directly in the sidebar, and requires no additional installation**
- **New Vision plugin: search your locations by describing what they look like, or find ones that look alike**
- **New Copyright Year plugin: read the copyright year Google stamps on Street View imagery**
- Plugins with companion tools now download and update them straight from the plugin manager
- More built-in map style presets
- Setting to choose a default color for markers
- Map generator option to skip locations you already have
- iNaturalist plugin can auto-sort observations by taxonomy
- Setting to reopen your previously open maps on next launch
- Tag aliases in the tag tree
- Searchable aliases for command palette commands
- Support for typing directly into date pickers
- Unknown field names now display with sentence-case labels
- Faster nearby and radius location lookups
- Inverting a nested selection now works at any depth in the selection tree
- Fixed plugin manager UI flash for "Additional" tab
- Fixed the map not zooming out fully on wide windows
- Fixed the map generator's coverage search being offset

## v0.6.8 — 2026-06-29
- Choose where your map data is stored on disk
- Tag names are shortened to their shortest unique path in tree view
- Fixed country and subdivision selection failing when its border data wasn't downloaded yet
- Fixed a rendering glitch when opening dropdowns in Settings

## v0.6.7 — 2026-06-28
- Vastly improved support for tag folders
- Renaming a tag folder now cascades to all the tags within it
- Alt+click a tag in the tree to isolate just that one, ignoring its sub-tags
- Adjustable spacing between tags in the tag list
- Minimap now stays available in fullscreen and follows the panorama outside the viewport
- Date picker now available in fullscreen
- Colorable map list labels
- Import folder assignments from the web app via .mmafolders files
- Fixed the expanded minimap pushing its controls off-screen when the window is maximized
- Fixed 0m duplicate checks freezing on large maps
- Fixed progress bars and live updates not working in the web version
- Fixed copying a location to a map open in another window not updating that map's tag counts
- Fixed manual reviews unexpectedly resuming
- Fixed the panorama view shifting when entering fullscreen
- Fixed memory not being freed when a bulk import is cancelled

## v0.6.6 — 2026-06-26
- Variable marker size slider
- iNaturalist plugin
- "Use latest panorama" option in bulk pin-to-pano
- Option for Google panorama as reverse geocode provider
- Street View thumbnail embedded in copied pano share links
- Progress bars for long-running operations
- Select multiple files at once in bulk import
- Close map shortcut
- Faster imports on large files
- Fixed arrow markers rendering with a gap in their shape
- Fixed tooltips staying open when hovering over them
- Fixed country and state codes being lost during import
- Fixed bulk export changing field order
- Fixed checkboxes in bulk import not responding to clicks
- Fixed review session buttons invisible on white background
- Fixed pinned command forms not sorted by pinned order
- Fixed scrollbar causing layout shift
- Fixed F11 fullscreen not working in the web version
- Fixed zip import not working in the web version

## v0.6.5 — 2026-06-24
- Coverage dates enrichment field with array type filtering
- Faster imports
- Tooltips migrated to Radix
- Map generator shows a summary of active settings
- Improved description search layout in map generator
- Long tag names truncate by width
- Fixed keyboard shortcuts not working while a slider has focus
- Fixed folder renames not working for empty folders
- Fixed tag autocomplete scrollbar showing incorrectly
- Fixed release notes text justification

## v0.6.4 — 2026-06-23
- Bound panorama dots to evict, preventing performance degradation over time
- Add icons to remaining selection commands

## v0.6.3 — 2026-06-23
- Redesigned map overview UI
- Add command to open a different map without leaving the window
- Toggleable overlay showing all seen locations on the map
- Quickly copy a location to another map
- Folders in the map list remember their collapsed state
- Select uncommitted locations
- Select reviewed locations across every review session at once
- Rename review sessions, and single-selection reviews are now named after their selection
- Redesigned review sessions window with dates
- Optional cursor overlay showing the click search radius
- Filter by the top or bottom K values of a field
- Filter by heading, pitch, and zoom
- "Filter by metadata" now applies when you press Enter
- Enrichment status is now field-aware
- Locations now show created and modified timestamps in the editor
- Extra field keys are now sorted alphabetically
- Improved metadata details UI
- New selection dropdown styling and saved selection dialogs
- Pinned command context menu and default pinned commands
- Free-aspect-ratio split view with smoother resizing
- Edit generator regions while a job is running, with buffered finds flushed on pause or stop
- Improved Street View pano dot rendering
- Faster bulk metadata operations
- Fixed seen-matching using location IDs instead of pano IDs
- Fixed edge cases where exact date matching did not run when the setting was enabled
- Fixed a location's date being wrong after moving within a panorama, if the location had a cached datetime
- Fixed deleted maps showing up in the seen filter dropdown
- Fixed modified time not updating on location edits
- Fixed undo back to the original state marking a location as uncommitted
- Fixed map overview losing its state when switching work areas
- Fixed validation handling of the load-as-pano-ID flag

## v0.6.2 — 2026-06-20

- Select admin-1 subdivisions on the map
- Customizable pano dot color and size
- Filter locations by tag count
- Alt-click to isolate a ghosted selection
- Add partition primitives to gradient plugin, "apply metadata as tags"
- Tag suggestion limit setting
- Plugin update mechanism in the marketplace + slightly better marketplace UI
- Fix map generator plugin UI
- "What's new" panel marks versions you haven't updated to yet
- Fixed arrows facing the wrong direction on the map
- Fixed Shift-modified hotkeys not firing
- Fixed date-based gradients and tag partitions ignoring time zone
- Fixed the fullscreen tag bar losing focus
- Fixed unsaved tags persisting when staging a location's tags
- Fixed the weather plugin not reporting progress

## v0.6.1 — 2026-06-18

- Minimap now mirrors the editor map
- "What's new" panel in the map list, with per-version history
- Added search-coverage overlay while generating
- Color a subset of locations by gradient, bucketed within that subset
- Allow deleting a map from inside the editor
- Toggle a selection's ghost state from its row
- Hold-and-click hotkey to delete the polygon under the cursor
- Copy-link modifiers: hold Shift to copy without tags, Alt for the long URL
- Allow pasting a location into the search box
- Text-match dropdown when bulk-adding a tag
- Arrow-key navigation through autocomplete suggestions
- Window title now shows the open map
- Tag order is kept when exporting and re-importing JSON
- Autocomplete and quicktags follow your tag sort order
- Optimized request concurrency/throughput
- Map generator can search within descriptions and filter by number of links
- Map generator gained a fixed output zoom and a speed setting
- Map generator applies settings changes mid-run
- Fixed the map generator losing its session when switching views
- Fixed edits to a selection to become an existing selection replacing it instead of merging into it
- Fixed inaccurate counts on ghosted selections
- Fixed the fullscreen minimap and tag bar ignoring the hide-UI hotkey
- Fixed a rendering issue on Linux

## v0.6.0 — 2026-06-12

- Per-map hotkeys: assign keys to tags and to copying the active location to other maps
- Select-only mode toggle - map clicks never add locations
- Paste lists of Google Maps URLs to import
- Staged import locations preview on the map before being added, with a configurable marker color
- Apply metadata as tags can group dates by year, month, or day, and bucket numbers
- Filter exact dates in the location's own timezone
- A date pick in filters now means the whole day, with a clear-time button on the picker
- Step date and number window filters period-by-period from the selection row
- Copy buttons between min and max filter values
- Bulk set-field accepts expressions, e.g. mod(heading + 180, 360)
- Prune duplicates on a duplicates selection
- Legacy map style
- Tags reorder live while dragging
- Save-as-tag pre-fills the selection name
- Hotkey to fully zoom out the panorama
- Better trekker coverage detection
- Faster commits on large maps
- Faster selection syncing and tag list on maps with many tags
- Fixed a possible crash when committing after undoing edits
- Fixed selection colors breaking with more than 255 selections
- Fixed pasted URLs with a panorama not loading by pano ID
- Fixed deleting many tags at once being slow
- Fixed generator region count inputs clipping long values
- Fixed the shortcut filter box scrolling away in the settings list
- Fixed the map list stretching awkwardly on long names

## v0.5.3 — 2026-06-09

- Customizable active marker color
- Map follows along while reviewing locations
- Adjustable marker opacity, merged into the Street View opacity slider
- Fixed single-coordinate paste (+ more supported formats)
- Large imports now commit automatically, with a warning first
- Date picker now shows local time instead of UTC
- Importing GeoJSON now creates one selection instead of one per polygon part
- Vali plugin now matches the app theme
- Faster selections on large maps
- Faster large imports
- Fixed imported locations not appearing for users with non-Latin characters in their username
- Fixed a stray blue highlight and focus ring on the Street View panorama
- Fixed picking a location with the keyboard

## v0.5.2 — 2026-06-06

- Overhauled review system with review sessions, select reviewed/unreviewed, and review bar
- Pick N random locations from the current selection
- Drag-and-drop file import
- Delete key removes selected locations from the overview
- Bulk "Set heading" operation
- Bulk Set field now supports camera fields (heading, pitch, zoom)
- Apply metadata field as tags
- Save selection as tag moved to per-selection context menu
- Native save dialog for export
- Export notification on completion
- Preview aspect ratio presets (16:9, 21:9, etc.)
- Heatmap plugin remembers settings between sessions
- Offline country distribution
- Faster startup via lazy-loaded deck.gl
- More flexible editor split on small screens
- Fixed polygon selections across the antimeridian
- Fixed generator not stopping in-flight Street View requests on pause
- Fixed editor occasionally racing map open on slow loads
- Fixed country distribution accuracy with border point-in-polygon

## v0.5.1 — 2026-06-03

- New weather plugin
- New selection disambiguation plugin that ranks metadata fields by how much they differ between groups
- Merge duplicate locations command
- Score bounds editor settings
- Import staging sidebar with an on-map preview of locations before importing
- Full-resolution panorama download fix
- GeoGuessr-style map scale in fullscreen
- Bulk metadata field management: rename, merge, delete, and set values
- Ghost selections command - ephemeralize selections
- "Edit filter" - inline dropdowns for individual filters
- Rebindable quick-tag hotkeys
- Tag tree multi-select and drag-to-reorder fixes
- Save a selection as a tag, or delete a selection's locations; as commands
- Pano uploader name as new enrichment field
- Commit diff overlay in version history upon clicking a commit
- Configurable heatmap color gradient with presets, scopeable to the active selection
- Gradient coloring now sorts values naturally and maps colors proportionally
- Numeric bucketing in pivot tables
- "Center toward nearest road" hotkey
- Quick-copy the full Street View URL
- Clear button in the map list search field
- Press Enter in the map list to open the first match or create a new map
- Resolve hotkey conflicts inline while recording a binding
- Added a user manual
- Faster selections and tag filtering on large maps
- Fixed hotkeys not firing while the Street View panorama was focused
- Fixed re-adding a location from the Seen list after it had been deleted
- Fixed validation incorrectly flagging tripod panoramas
- Fixed manual navigation buttons showing fallback text instead of being hidden
- Fixed enrichment fields from multiple providers overwriting each other
- Fixed stale date/timezone not clearing
- Fixed the update pill opening settings instead of updating in place
- Fixed overly aggressive Alt hotkey conflict detection

## v0.5.0 — 2026-05-29

**Plugins & marketplace**
- **Plugin marketplace** with two tabs — Core (bundled) and Additional (fetched from GitHub). Install/uninstall downloads or deletes plugin files in app data; enable/disable is separate, so you can deactivate a plugin without removing it. Manually-installed plugins show up too.
- **Shared modules** — plugins can now import app-bundled libraries (React, deck.gl, luma.gl) instead of bundling their own copies.
- New **heatmap** plugin
- New **gradient coloring** plugin — colors markers by any field. Numeric/date fields get range buckets, categorical fields get one color per value.
- New **pivot table analytics** plugin — cross-tabulates your selection (active, saved, or all) against any field or tags.
- New **sun position** plugin — computes sun azimuth and altitude for each location from its coordinates and capture time.

**Editor**
- **Multi-window editing** — open maps in separate windows.
- **Time-of-day filtering** in the date picker — date fields get an optional time input, and a new "Any date" mode lets you filter purely by time of day.
- **Country select improvements** faster, and offers downloadable higher-accuracy border datasets — High (~10MB) and Ultra (~46MB), selectable under Street View settings.
- **Fit bounds on paste** — optionally reframe the map to the locations you just pasted.
- **Minimum search radius** map setting (10–500m slider) controlling the floor for Street View lookups.
- **Driving-direction enrichment** — new metadata field for the capture-time driving direction.

**Performance**
- Much faster selections on large maps — selecting everything on a 1M-location map is now near-instant (~435ms → ~16ms).

**Fixes**
- Fixed the auto-updater 404 and missing macOS update signatures in the release workflow.
- Fixed road/link heading reading the wrong protobuf field
- Fixed several date picker bugs: bare month parsing, value conversion when toggling any-year/any-time, persistence across navigation, and a year grid (2007–now).
- Fixed a plugin activation race (plugins now wait for the map to be ready), gave the toolbar a deterministic order, fixed a marketplace double-click, and hardened plugin install against path traversal.
- Replaced native confirm() dialogs in Version History and the Seen dialog with inline click-to-confirm
- Fixed the fullscreen tag bar: visible input text color, spellcheck off, and an input-filtered palette.
- Narrowed the Alt keybinding block so it only catches genuine navigation conflicts instead of all Alt combos.
- Hid the scrollbar in the map overview.

## v0.4.0 — 2026-05-26

- Fixed same-name tags not merging
- Fixed autocomplete showing invisible tags
- Heading tape compass in the editor
- Custom date picker UI with year-agnostic filtering
- Zoom to selection bounds hotkey (Shift+E)
- Find and replace in tag names command
- Country select promoted from plugin to core feature
- Hover-to-expand tag palette in fullscreen mode
- Update-available indicator on startup
- Cancel in-flight POV tweens before starting new ones
- Fixed selection color flash when adding locations
- Fixed deleted locations remaining in review queue
- Fixed cross-type equality in selection filters
- Fixed hotkey binding UI accepting Alt and Ctrl+/- combos
- Fixed date picker layout instability
- Fixed radius override for forward/backward hotkeys
- Fixed main window not focusing when closing editor window

## v0.3.3 — 2026-05-24

- Bulk operation improvements: scope toggle (all vs. selected) + clear metadata fields
- Option for hierarchical tag tree -- tags with / in their name display as collapsible folders
- Enrichment field selection moved to a modal
- Auto-tag generated locations via per-map setting
- Shift-click range select for tags (replaces shift-drag)
- Tag color changes now update selection colors immediately
- Search bar in hotkey settings
- "Zoom reset" hotkey
- "Zoom to bounds" hotkey
- Selecting multiple tags at once is faster
- Fixed crash on first launch when app data directory doesn't exist

## v0.3.2 — 2026-05-23

- Memory-mapped Arrow IPC - large memory savings and minor performance wins
- Added same-location router UI
- Added "copy coordinates" from right-click context menu on the map
- Faster selection resolution
- *Slighty* faster active location switching
- Typed IPC bindings: every Rust command has auto-generated TypeScript types via specta (no manual invokes for the plugin API)
- Fixed tags not merging by name on import
- Date picker now correctly shows image date + nearby official dates in lat/lng fallback paths
- Fixed "Select Everything" resetting selections
- Fixed marker pickability
- opensv minified (smaller binary)
- Various bug fixes and internal refactors

## v0.3.1 — 2026-05-17

- **Saved selections system**: bookmark and reuse selections
- **Plugin API**
- Hotkey-command linking: all commands in the command palette now support hotkey settings
- Street View trail
- Shift+drag select tags
- Bulk delete tags
- Selections are now shared with the map and map generator plugin
- Various bug fixes

## v0.3.0 — 2026-05-15

## What's new
- **The entire data engine has been rewritten from scratch**. Maps with millions of locations now open, render, and respond to clicks without freezing.
- All marker styles (pin, arrow, circle) are now rendered on the GPU with custom shaders. Improves performance.
- Overhauled map list to be sortable and filterable. Includes labels and opening times, among other things.
- Location addresses are now by default resolved offline, with Nominatim as a legacy setting.
- Lock the Street View camera direction with a hotkey while navigating.
- Numerous bug fixes

**This is a breaking release. For this early version, updating requires backing up your existing data and deleting the app's user data folder to start from scratch.**

## v0.2.0 — 2026-05-09

Initial release.
