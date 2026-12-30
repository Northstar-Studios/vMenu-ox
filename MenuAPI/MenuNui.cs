using System;
using System.Collections.Generic;
using System.Linq;
using CitizenFX.Core;
using static CitizenFX.Core.Native.API;
using Newtonsoft.Json;

namespace MenuAPI
{
    /// <summary>
    /// Sends the open menu, its key hints and its sounds to the page in nui/.
    /// </summary>
    public static class MenuNui
    {
        public static bool Enabled { get; set; } = true;
        public static string Side { get; set; } = null;

        public static int AccentR { get; private set; } = 2;
        public static int AccentG { get; private set; } = 100;
        public static int AccentB { get; private set; } = 246;

        private const int HINT_REFRESH_MS = 250;
        private const int SFX_VOLUME_SETTING = 300; // GTA's profile setting, 0 to 10

        private static string _last = null;
        private static bool _visible = false;
        private static string _announcedSide = null;

        private static Menu _hintMenu = null;
        private static int _hintsReadAt = 0;
        private static List<object> _menuHints = new List<object>();
        private static readonly Dictionary<string, string> _groups = new Dictionary<string, string>();
        private static readonly Dictionary<string, int> _groupsReadAt = new Dictionary<string, int>();

        /// <summary>
        /// Does nothing: the design has no icons in front of the options. Kept so that menus and
        /// Lua addons that pass an icon keep working.
        /// </summary>
        public static void SetIcon(MenuItem item, string key) { }

        public static void SetAccent(int r, int g, int b)
        {
            AccentR = r; AccentG = g; AccentB = b;
            Post(new { action = "setAccent", accent = new { r = AccentR, g = AccentG, b = AccentB } });
            _last = null;
        }

        public static void SetMoveMode(bool enabled)
        {
            Post(new { action = "moveMenu", enabled });
        }

        /// <summary>
        /// Plays one of the menu's own sounds: move, change, select, back or deny.
        /// </summary>
        public static void Sound(string name)
        {
            float volume = Math.Max(0, Math.Min(10, GetProfileSetting(SFX_VOLUME_SETTING))) / 10f;
            if (volume > 0f) Post(new { action = "sound", name, volume });
        }

        /// <summary>
        /// Shows key hints that are not part of a menu, such as noclip's. Can be called every frame.
        /// </summary>
        public static void SetHints(string group, params KeyValuePair<int, string>[] hints)
        {
            int now = GetGameTimer();
            string labels = string.Join("|", hints.Select(h => h.Value));
            if (_groups.TryGetValue(group, out string shown) && shown == labels && now - _groupsReadAt[group] < HINT_REFRESH_MS) return;
            _groups[group] = labels;
            _groupsReadAt[group] = now;
            Post(new { action = "setHints", group, pad = UsingPad(), hints = hints.Select(h => Hint(h.Key, h.Value)).ToList() });
        }

        public static void ClearHints(string group)
        {
            if (!_groups.Remove(group)) return;
            _groupsReadAt.Remove(group);
            Post(new { action = "setHints", group, pad = false, hints = new List<object>() });
        }

        public static void Hide()
        {
            WheelInUse = false;
            if (!_visible) return;
            _visible = false;
            _last = null;
            _announcedSide = null;
            Post(new { action = "setVisible", visible = false });
            BaseScript.TriggerEvent("vMenu:visible", false, "");
        }

        public static void Send(Menu menu)
        {
            if (menu == null) return;
            string side = ResolveSide();
            if (side != _announcedSide)
            {
                _announcedSide = side;
                BaseScript.TriggerEvent("vMenu:visible", true, side);
            }
            string json = JsonConvert.SerializeObject(new { action = "setMenu", state = Serialize(menu, side) });
            if (json == _last) return;
            _last = json;
            _visible = true;
            SendNuiMessage(json);
        }

        private static void Post(object message) => SendNuiMessage(JsonConvert.SerializeObject(message));

        /// <summary>
        /// The buttons on a steering wheel are in use. The game itself does not notice them.
        /// </summary>
        public static bool WheelInUse { get; set; } = false;

        /// <summary>
        /// What nsrp-input says the player uses. Without it, the game's own answer counts.
        /// </summary>
        public static bool? PadInUse { get; set; } = null;

        private static bool UsingPad() => WheelInUse || (PadInUse ?? Game.CurrentInputMode == InputMode.GamePad);

        /// <summary>
        /// The page turns GTA's key code into a name, and has the controller's buttons itself.
        /// </summary>
        private static object Hint(int control, string label) => new { control, key = GetControlInstructionalButton(0, control, 1), label };

        private static List<object> MenuHints(Menu menu)
        {
            int now = GetGameTimer();
            if (menu == _hintMenu && now - _hintsReadAt < HINT_REFRESH_MS) return _menuHints;
            _hintMenu = menu;
            _hintsReadAt = now;
            _menuHints = new List<object>();
            if (!menu.EnableInstructionalButtons || UpdateOnscreenKeyboard() == 0) return _menuHints;
            foreach (var button in menu.InstructionalButtons)
                _menuHints.Add(Hint((int)button.Key, button.Value));
            foreach (var button in menu.CustomInstructionalButtons)
                _menuHints.Add(new { control = -1, key = button.controlString, label = button.instructionText });
            return _menuHints;
        }

        private static object Serialize(Menu menu, string side)
        {
            List<MenuItem> all = menu.GetMenuItems();
            int size = all.Count;
            int offset = Math.Max(0, Math.Min(menu.ViewIndexOffset, size - 1));
            int end = Math.Min(size, offset + menu.MaxItemsOnScreen);

            var items = new List<object>();
            for (int i = offset; i < end; i++)
                items.Add(SerializeItem(all[i]));

            MenuItem current = menu.GetCurrentMenuItem();
            int depth = 0;
            for (Menu parent = menu.ParentMenu; parent != null && depth < 20; parent = parent.ParentMenu) depth++;

            return new
            {
                id = menu.GetHashCode(),
                depth,
                title = menu.MenuSubtitle ?? "",
                pretext = menu.CounterPreText ?? "",
                position = size > 0 ? menu.CurrentIndex + 1 : 0,
                total = size,
                offset,
                selected = Math.Max(0, menu.CurrentIndex - offset),
                accent = new { r = AccentR, g = AccentG, b = AccentB },
                side,
                description = current?.Description ?? "",
                stats = PanelStats(menu),
                colours = Colours(current),
                items,
                pad = UsingPad(),
                hints = MenuHints(menu)
            };
        }

        private static readonly string[] WEAPON_LABELS = { "Damage", "Fire Rate", "Accuracy", "Range" };
        private static readonly string[] VEHICLE_LABELS = { "Top Speed", "Acceleration", "Braking", "Traction" };

        private static List<object> PanelStats(Menu menu)
        {
            if (menu.ShowWeaponStatsPanel)
                return StatRows(WEAPON_LABELS, menu.WeaponStats, menu.WeaponComponentStats);
            if (menu.ShowVehicleStatsPanel)
                return StatRows(VEHICLE_LABELS, menu.VehicleStats, menu.VehicleUpgradeStats);
            return null;
        }

        private static List<object> StatRows(string[] labels, float[] baseV, float[] extra)
        {
            var rows = new List<object>();
            for (int i = 0; i < labels.Length; i++)
            {
                float total = extra != null && i < extra.Length ? Math.Max(extra[i], baseV[i]) : baseV[i];
                rows.Add(new { label = labels[i], percent = baseV[i] * 100.0, upgraded = total * 100.0 });
            }
            return rows;
        }

        private static string ResolveSide()
        {
            string cv = GetConvar("vmenu_nui_side", "").ToLower();
            if (cv == "left" || cv == "center" || cv == "right") return cv;
            if (!string.IsNullOrEmpty(Side)) return Side;
            return MenuController.MenuAlignment == MenuController.MenuAlignmentOption.Left ? "left" : "right";
        }

        private static List<object> _hairPalette, _makeupPalette;

        private static List<object> Palette(bool hair)
        {
            var cached = hair ? _hairPalette : _makeupPalette;
            if (cached != null) return cached;
            var sw = new List<object>();
            bool anyColor = false;
            for (int i = 0; i < 64; i++)
            {
                int r = 0, g = 0, b = 0;
                if (hair) GetHairRgbColor(i, ref r, ref g, ref b);
                else GetMakeupRgbColor(i, ref r, ref g, ref b);
                if (r != 0 || g != 0 || b != 0) anyColor = true;
                sw.Add(new { r, g, b });
            }
            if (!anyColor) return sw; // palette not loaded yet — don't cache zeros
            if (hair) _hairPalette = sw; else _makeupPalette = sw;
            return sw;
        }

        private static string StripArrows(string s)
        {
            if (string.IsNullOrEmpty(s)) return s;
            var sb = new System.Text.StringBuilder(s.Length);
            foreach (char c in s)
                if (c != '→' && c != '←' && c != '▶' && c != '◀') sb.Append(c);
            return sb.ToString().Trim();
        }

        /// <summary>
        /// The colour strip under the menu, for the selected option only.
        /// </summary>
        private static object Colours(MenuItem item)
        {
            if (!(item is MenuListItem list) || !list.ShowColorPanel) return null;
            return new { swatches = Palette(list.ColorPanelColorType == MenuListItem.ColorPanelType.Hair), index = list.ListIndex };
        }

        private static Dictionary<string, object> SerializeItem(MenuItem item)
        {
            string text = item.Text ?? "";
            if (!item.Enabled && text.StartsWith("~h~"))
                return new Dictionary<string, object> { ["type"] = "separator", ["label"] = text.Replace("~h~", "").Trim() };

            var it = new Dictionary<string, object>
            {
                ["type"] = "item",
                ["label"] = text,
                ["enabled"] = item.Enabled,
                ["leftBadge"] = Badge(item.LeftIcon),
                ["rightBadge"] = Badge(item.RightIcon),
                ["submenu"] = MenuController.MenuButtons.ContainsKey(item),
                ["rightLabel"] = StripArrows(item.Label) ?? "",
            };

            if (item is MenuCheckboxItem checkbox)
            {
                it["type"] = "checkbox";
                it["checked"] = checkbox.Checked;
            }
            else if (item is MenuListItem list)
            {
                it["type"] = "list";
                it["index"] = list.ListIndex;
                it["count"] = list.ItemsCount;
                if (list.ShowColorPanel)
                    it["swatch"] = Palette(list.ColorPanelColorType == MenuListItem.ColorPanelType.Hair).ElementAtOrDefault(list.ListIndex);
                else
                    it["value"] = list.ListItems != null && list.ListIndex >= 0 && list.ListIndex < list.ListItems.Count ? list.ListItems[list.ListIndex] : "";
            }
            else if (item is MenuSliderItem slider)
            {
                int range = slider.Max - slider.Min;
                it["type"] = "slider";
                it["percent"] = range > 0 ? (slider.Position - slider.Min) * 100.0 / range : 0.0;
            }
            else if (item is MenuDynamicListItem dynamicList)
            {
                it["type"] = "list";
                it["value"] = dynamicList.CurrentItem ?? "";
            }

            return it;
        }

        /// <summary>
        /// Only the icons that say something about the option. The page has a drawing for each.
        /// </summary>
        private static string Badge(MenuItem.Icon icon)
        {
            switch (icon)
            {
                case MenuItem.Icon.LOCK:
                case MenuItem.Icon.LOCK_ARENA:
                    return "lock";
                case MenuItem.Icon.STAR:
                case MenuItem.Icon.MISSION_STAR:
                    return "star";
                case MenuItem.Icon.WARNING:
                    return "warning";
                case MenuItem.Icon.TICK:
                    return "tick";
                case MenuItem.Icon.MALE:
                    return "male";
                case MenuItem.Icon.FEMALE:
                    return "female";
                case MenuItem.Icon.CAR:
                    return "car";
                case MenuItem.Icon.GUN:
                    return "gun";
                case MenuItem.Icon.AMMO:
                    return "ammo";
                case MenuItem.Icon.NONE:
                    return null;
                default:
                    return "info";
            }
        }
    }
}
