# NexusWorks knowledge base

The AI answers ONLY from this file. Source: https://nexusrubi.github.io/NexusWrks/ (latest version listed there: v0.13.0, Dec 19, 2026).
Edit this file on GitHub to change what the bot knows; the server picks it up within ~2 minutes.

## What NexusWorks is
- NexusWorks is a free, Blender-style 3D studio with a built-in game maker. Tagline: "Make 3D. Make games. Anywhere."
- Model, sculpt, paint, rig and animate on a phone or PC, press Play, and build multiplayer games with friends.
- Platforms: Android, iPhone & iPad, Windows. Made with Rust.
- Free: every feature included, no ads, no subscriptions, no in-app purchases. No account needed to create.
- Website and downloads: https://nexusrubi.github.io/NexusWrks/#download

## Installing
### Android (Android 5.0 or newer, phones and tablets)
1. Download the APK: https://nexusrubi.github.io/NexusWrks/downloads/NexusWorks.apk and open the file.
2. If asked, allow your browser to install unknown apps.
3. Tap Install. NexusWorks appears on your home screen.

### iPhone & iPad (iOS / iPadOS 13 or newer)
Installed by sideloading with AltStore (https://altstore.io) or Sideloadly (https://sideloadly.io).
1. Install AltStore, or Sideloadly on a computer.
2. Download the IPA: https://nexusrubi.github.io/NexusWrks/downloads/NexusWorks.ipa, open it with AltStore (or drag it into Sideloadly) and sign in with your Apple ID.
3. On the iPhone: Settings → General → VPN & Device Management, and trust your Apple ID.
4. With a free Apple ID you must refresh the app every 7 days (AltStore can do this).

### Windows (Windows 10 or 11, 64-bit; portable, no installer)
1. Download https://nexusrubi.github.io/NexusWrks/downloads/NexusWorks-Windows-x64.exe and double-click it.
2. If SmartScreen warns, click More info → Run anyway. The app isn't code-signed yet (signing costs money); the file is built automatically by GitHub from the project source.
3. Keep the .exe anywhere. Your files go to the Documents folder.

### Not on the App Store / Google Play
Not yet. Android installs from the APK; iPhone apps must be App Store or developer-signed, so you sign it with your own Apple ID through AltStore or Sideloadly.

## Updating
- Builds are early test builds; each new version replaces the files on the website. Your version is shown on the start screen (and the bottom bar on PC). Compare it with the website.
- Android: download the new APK and tap Install. If it refuses, uninstall the old app first, but export/save your scenes first, because uninstalling removes saved scenes.
- iPhone & iPad: download the new IPA and open it in AltStore or Sideloadly again; it replaces the old version.
- Windows: download the new .exe and use it instead of the old one. Scenes stay in Documents.
- Installing over the old version keeps your scenes.

## Exporting and importing
- glTF: File → Export glTF (.glb), with textures. Works with Blender, Roblox Studio's Import 3D, Sketchfab and game engines.
- Roblox: File → Export to Roblox saves an .rbxm. Open it in Roblox Studio with Insert from File. R6 characters arrive rigged with animation.
- Roblox mesh export: the whole scene as one .obj + texture, kept under Roblox's 20,000-triangle limit.
- OBJ export is also available, for Blender and other 3D apps.
- Where exports go: Android → Downloads/NexusWorks. iPhone/iPad → a "Save to Files" sheet opens, and exports also stay in Files → On My iPhone → NexusWorks. Windows → Documents folder.
- Import: File → Import Model supports .rbxm, .rbxmx, .glb and .obj. On PC you can drag and drop.
- Images: Add → Image. Paste an image link (on Google, long-press → Copy image address) or pick from the NexusWorks folder. Use as picture, reference board, texture, 3D logo or terrain.
- Renders: the Nexus Path Tracer renders progressively; save as PNG.
- Opening files on another device: scenes are saved as files; export OBJ for Blender and other apps.

## Roblox tools
- Add → Roblox R15 Character (15 parts, all 9 animations work).
- Roblox part types: Wedge, Corner Wedge, Spawn Location, Seat, Truss. Snap to Studs.
- Tools → Roblox Check checks your build for Roblox.
- Add → Mesh Generator: one-piece MeshParts (rocks, crystals, trees, bushes, mushrooms, swords, axes, terrain, islands, clouds, gems, vases, barrels, coins, hearts, stars). Each tap makes a new variation.
- Roblox exports are lighter now: flat rectangles become one part (a furnished house went from ~64,000 to ~15,000 parts).

## Modeling (Blender-style)
- 10 primitives: Plane, Cube, Circle, UV Sphere, Ico Sphere, Cylinder, Cone, Torus, Grid, Capsule.
- Vertex/edge/face select; extrude, subdivide, transform; undo/redo.
- Edit Mode tools and shortcuts: Inset (I), Bevel (Ctrl B), Loop Cut (Ctrl R), Bridge Edge Loops, Spin, Poke, Duplicate (Shift D), Separate (P), Merge by Distance, Dissolve, Triangulate (Ctrl T), Tris to Quads (Alt J), Recalculate Normals (Shift N), Smooth, Randomize.
- Adjust Last Operation panel (like Blender's F9) for inset, bevel, loop cut and spin.
- Selection: Select Linked (Ctrl L), Edge Loops (Alt click), Select More/Less (Ctrl + / Ctrl −).
- Booleans: Object → Boolean (difference, union, intersect).
- Object tools: Join (Ctrl J), Set Origin, Apply Transform (Ctrl A), Snap (Shift S), movable 3D cursor.
- Modifiers: Subdivision Surface, Mirror, Array, Solidify, Smooth, Twist, Displace, Taper, Inflate, Decimate, Bevel, Wireframe, Weld, Triangulate.
- On phones: the wrench button opens mesh tools in Edit Mode, and Boolean/Join/Set Origin in Object Mode.
- Tools button (F3 on PC) lists every tool with a search box.

## Sculpt, paint, rig, animate
- Sculpt brushes: Draw, Inflate, Smooth, Grab, Flatten, Pinch, with size, strength and mirror symmetry.
- Texture Paint brushes: Draw, Soften, Erase, Fill.
- Rigging: armatures with bones, automatic skin weights, Pose Mode.
- Animation: keyframes, Timeline, Dope Sheet, Graph Editor with easing curves. The Timeline has 24 sound presets.

## Builds (ready-made models)
- Add → Builds, or ask the AI. Builds are made of named parts and can be moved, turned, copied, recoloured or opened as one group.
- Houses (1–5 floors, roof Gable/Flat/None, colours, optional Furnished), rooms (living room, bedroom, kitchen, dining, office, bathroom), furniture, outdoor items (trees, rocks, fences, street lamps, car, castle, tower, bridge, well, market stall, chest, sword, obby course…), plus 30+ one-step builds (vehicles, animals, people, robot, skyscraper, lighthouse, windmill, volcano, fountain…).

## Game maker, physics and effects
- Press Play (F5 or the green Play button). Phones: on-screen joystick and Jump. PC: WASD and Space. Score, timer, checkpoints, win screen.
- File → New Game opens a playable Lava Obby to remix.
- 15 drag-in behaviours: Spawn, Checkpoint, Coin, Lava (Kill), Goal, Jump Pad, Speed Pad, Teleport, Spinner, Bob, Moving Platform, Enemy, Emitter, Touch Sound, Ghost.
- Script editor with templates and help (functions like message, spawn_part, explode, sound, win). Camera styles and game settings like time limit and lives.
- Physics: press F8 or tap Physics. Rigid or squishy bodies; parts like Ball, Jelly Cube, Bomb, Fireball, Platform, Ramp; impact sounds and effects; grab and throw parts.
- Effects: GPU particle emitters (campfire, smoke, sparkles, portal, snow, rain…), trails and impact effects.

## Multiplayer
- Open with the people button in the top bar or Multiplayer on the start screen.
- Host a game and share the 6-letter game code. Friends tap Join a friend and enter the code.
- Everyone builds live in the same scene (Team Create). "Play together" starts the game for everyone.
- Works over the internet through the NexusWorks relay.
- A Discord account is only needed to log in for multiplayer. Guests can join with any name unless the host allows Discord players only. Discord login only shares your Discord ID, display name and avatar, never your password or email.

## AI (MCP)
- NexusWorks works with ChatGPT, Claude, Gemini, Grok or Claude Code through MCP (Model Context Protocol, a standard way for AI assistants to use apps).
- Connect: tap the purple AI button in the top bar (or File → Preferences → Connect AI), turn it on, tap Copy link, and add it as a custom MCP connector in your AI app. Keep NexusWorks open on screen while the AI builds (split screen works).
- Don't share the link: anyone with it can edit your scene. "New link" replaces it.
- Local option for desktop tools (Claude Code, Cursor…): Preferences → Local MCP.
- AI slow? Keep NexusWorks open, start a new chat after updating so the AI gets the latest instructions.

## Phones and layout
- Tap to select, one-finger orbit, pinch zoom, two-finger pan.
- Split screen, pop-up view and Slide Over on Android and iPad keep the app running.
- Themes: Blocky (default), Blender Dark, Blender Light, Midnight, Nexus, Forest, High Contrast. Change in Preferences.

## Problems and crashes
- Crash or bug: Help → Copy Crash Report, then post it in the server with your device, OS and NexusWorks version.
- Android won't install: allow your browser to install unknown apps.
- Android won't update over the old app: uninstall the old one first (save/export scenes first).
- iPhone app won't open: trust your Apple ID in Settings → General → VPN & Device Management. With a free Apple ID, refresh every 7 days.
- Windows "unrecognized app" / SmartScreen: More info → Run anyway (the app isn't code-signed yet).
