# nsrp-vmenu-v2

NSRP's vMenu — the [vMenu](https://github.com/TomGrobbe/vMenu) admin/player menu, **re-skinned to
render through our custom NSRP NativeUI (NUI)** and made **extensible in Lua**. All of vMenu's
features are intact; the rendering, look, and authoring workflow are what changed.

Based on [vMenu](https://github.com/TomGrobbe/vMenu) by Tom Grobbe and the
[vMenu-ox](https://github.com/DukeOfCheese/vMenu-ox) fork (ox_lib integration).

---

## Install

1. Drop `build/vMenu/` into your server's `resources/` (rename to `vMenu`).
2. `ensure ox_lib` then `ensure vMenu` in `server.cfg`.
3. Open the menu as usual. Configure via `config/`, `permissions.cfg`, and convars (below).

`build/vMenu/` is the ready-to-run resource. To rebuild from source see **Building** below.

---

## What we changed

### 1. Rendering — MenuAPI → NSRP NativeUI (NUI)
vMenu draws through **MenuAPI**; we vendored MenuAPI's source (`MenuAPI/`, patched — replaces the
`MenuAPI.FiveM` NuGet package) and added a bridge (`MenuAPI/MenuNui.cs`) that **disables the native
`DrawRect`/`DrawSprite` rendering and serialises each menu to our NUI** (`SendNuiMessage`). Input
stays native (keyboard nav). The page is plain HTML, CSS and JavaScript in `build/vMenu/nui/`.
See `NUI-RESKIN.md`.

- **Northstar design** — accent header, white selection bar, Kelpt Sans, and key hints drawn by the
  page in place of GTA's instructional buttons.
- **Accent synced to nsrp-hud** — `addons/accent_sync.lua` pulls the server-wide accent from
  `exports['nsrp-hud']:GetCurrentAccentColor()` on start and follows the `nsrp-hud:accentColorChanged`
  event live. Falls back to the default accent if nsrp-hud isn't running.
- **GTA text colour codes** (`~r~`, `~g~`, `~b~`, `~h~`, `~s~`, `~n~`, …) parsed to real colours.
- **Menu alignment** left / centre / right — follows vMenu's "Right Align Menu" setting, plus a
  convar override (`setr vmenu_nui_side "center"`).

### 2. Icons
Options only show icons that mean something: locked, warning, saved, male/female, weapon and vehicle.

### 3. Ped customization
- **Colour swatches** — hair, highlight, beard, eyebrows, makeup, blush, lipstick, chest hair render
  as our colour-strip using the real GTA palette (`GetHairRgbColor` / `GetMakeupRgbColor`).
- **Texture indicator** — clothing/props show a bold **`Texture X/Y`** at the bottom, updating live.

### 4. Weapon / vehicle stats
Weapon and vehicle stat panels (damage / fire rate / accuracy / range · top speed / accel / braking /
traction) render as our stat bars.

### 5. Addon vehicles / weapons with categories + ACE
`config/addon_vehicles.json` and `config/addon_weapons.json` — group addon vehicles/weapons into
**custom categories**, each with an optional **ACE permission** (resolved server-side). Locked
categories show a lock. Grant with e.g. `add_ace group.admin vMenu.Addons.Emergency allow`.
See `ADDON-CATEGORIES-PLAN.md`.

### 6. Lua extensibility (no C# rebuild) — **new**
Build menu categories/options in **Lua**. Any `.lua` in `addons/` (client) and `server/addons/`
(server) is auto-loaded. Full C# menu-building API is exposed as exports; a wrapper
(`lua/menu_api.lua`) gives a clean Lua API with callbacks. See **`LUA-ADDONS.md`**.

```lua
local menu = vMenu.CreateCategory("Server Extras", "star", "addons")   -- "main" or "addons"
menu:AddButton("Repair Vehicle", "wrench", function() ... end, { description = "…" })
menu:AddCheckbox("God Mode", false, "shield", function(on) SetEntityInvincible(PlayerPedId(), on) end)
menu:AddList("Time", { "Morning", "Noon", "Night" }, 1, "clock", function(i, v) ... end)
local sub = menu:AddSubmenu("Tuning", "wheel"); sub:AddSlider("Power", 0, 10, 5, "speed", print)
```
Example test command: `/vmenu-setaccent` (`addons/setaccent.lua`) opens an ox_lib colour picker and
sets the menu accent live via `exports.vMenu:SetAccent(r, g, b)`.

### 7. Live ACE refresh
ACE changes apply without a rejoin/restart. The menu re-requests permissions (main + addon
categories) on open, and **rebuilds when they change** — silently while the menu is closed, or on the
next close if it's currently open (no open delay). Scripts can force a silent refresh right after
changing a player's perms:

```lua
exports.vMenu:RefreshPermissions()
```

Lua-added categories are re-attached on rebuild.

### 8. Fixes
- Stripped vMenu's `→→→` submenu-arrow labels (our chevron replaces them).
- Navigation **skips spacers/dividers** (selection no longer lands on a divider).
- Spacers render as clean separator dividers.
- Description bar hides when there's no help text.

---

## Config quick reference

| Setting | Where | Effect |
|---|---|---|
| `vmenu_nui_side` | convar | `left` / `center` / `right` menu alignment |
| `config/addon_vehicles.json` | file | addon vehicle categories + optional `ace` |
| `config/clothing.json` | file | names and tags of clothes in the character editor |
| `config/addon_weapons.json` | file | addon weapon categories + optional `ace` |
| `addons/*.lua` | folder | your Lua menu addons (client) |
| `server/addons/*.lua` | folder | your Lua addon server logic |

---

## Building

Requires the Visual Studio Build Tools. From the repo root:

```
msbuild vMenu.sln -restore /p:Configuration=Release   # -> build/vMenu/*.dll
```

The page in `build/vMenu/nui/` needs no build. Edit it directly.

## Credits
- vMenu — Tom Grobbe. vMenu-ox — Gravxd & DukeOfCheese. MenuAPI — Tom Grobbe.
- NSRP NativeUI NUI, Lua bridge, addon system — Northstar-Studios.
