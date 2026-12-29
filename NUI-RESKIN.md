# vMenu — NativeUI NUI reskin

vMenu's menus are rendered through the NSRP **NativeUI NUI** instead of MenuAPI's native
`DrawRect`/`DrawSprite`. All of vMenu's feature logic is untouched — only the *rendering* changed.

## How it works

- `MenuAPI/` — vendored MenuAPI **source** (was the `MenuAPI.FiveM` NuGet package), patched:
  - `MenuNui.cs` — serializes the open menu to the NUI's `setMenu`/`setVisible`/`setAccent`
    message format and calls `SendNuiMessage`. Windows items to `MaxItemsOnScreen`.
  - `Menu.cs` `Draw()` — after running button handlers, short-circuits to `MenuNui.Send(this)`
    and returns, skipping all native drawing. Input handling is untouched (keyboard nav still native).
  - `MenuController.cs` `ProcessMenus()` — hides the NUI when all menus close.
- `vMenu/vMenuClient.csproj` — references the vendored `..\MenuAPI\MenuAPI.csproj` (project ref)
  instead of the NuGet package.
- `build/vMenu/nui/` — the page, written by hand: `index.html`, `style.css`, `app.js`, Kelpt Sans in
  `fonts/` and the menu sounds in `sounds/`. It follows the Figma "vMenu Design" frame, and 1rem is
  10px of that 1080 high design. It also holds vMenu's import/export window, which opens on the one
  message that has no `action`.

### Messages to the page

| `action` | What it does |
|---|---|
| `setMenu` | The open menu: options, counter, description, stats, colours and key hints |
| `setVisible` | `visible: false` closes it |
| `setAccent` | Header colour |
| `setHints` | Key hints outside a menu, by `group` (`noclip`, `placing`). Empty clears them |
| `sound` | `move`, `change`, `select`, `back` or `deny`, with GTA's SFX volume |
| `moveMenu` | Drag-to-move |

### Key hints

GTA's instructional buttons scaleform is gone. `Menu.InstructionalButtons` and
`Menu.CustomInstructionalButtons` still say what to show. Use `MenuNui.SetHints` and
`MenuNui.ClearHints` outside a menu.

`vMenu:visible` (`visible`, `side`) is triggered on the client when the menu opens and closes.
nsrp-hud fades its top right corner on it.

## Build

```
msbuild vMenu.sln -restore /p:Configuration=Release
```

## Deploy

Copy the DLLs, `fxmanifest.lua`, `client/`, `server/` and `nui/` from `build/vMenu/` to the server. Leave its `config/` alone,
and don't replace `nui/clothes/` there: staff make those pictures in game.

## Character editor

Creating or editing an MP ped opens a full-screen page (`nui/editor.js`, `nui/editor.css`) instead of menus. `vMenu/menus/MpPedEditor.cs`
opens it, answers every change with how the ped looks now, and moves the camera.

- A saved ped belongs to the nsrp-characters character it was made for. That character's main ped is put on when they are
  played, and its photo goes to `citizen.image`, which the website shows. nsrp-characters does both, over these events:
  `vMenu:wearCitizen`, `vMenu:woreCitizen`, `vMenu:characterSaved`, `vMenu:tattoos`, `nsrp-characters:photo`.
- Clothes, hair and textures get their pictures live, without the body: a hidden mannequin wears each one behind the left panel
  (`OpenBooth` in `MpPedEditor.cs`, `takePictures` in `editor.js`). Each PC keeps its pictures for two weeks; `/clothingrefresh` makes them again.
- `/clothingpictures [male|female] [redo]` photographs every item of clothing into `nui/clothes/`. It carries on where it stopped.
  Restart vMenu afterwards. It needs the ace `command.clothingpictures`.
- Names and tags of clothes are in `config/clothing.json`. Staff edit them in the editor, under Staff label.

## Notes / TODO

- Menu side defaults to right (`MenuNui.Side`); accent defaults to NSRP blue
  (`MenuNui.SetAccent(r,g,b)`). Wire these to vMenu config / an export if desired.
- Icons in front of options are not part of the design, so `MenuNui.SetIcon` does nothing.
- Input is still native keyboard nav (arrows / enter / backspace) — unchanged from vMenu.
- Verified via headless render; still needs an in-game smoke test.
