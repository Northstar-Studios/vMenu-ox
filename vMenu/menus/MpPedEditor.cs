using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

using CitizenFX.Core;

using MenuAPI;

using Newtonsoft.Json;

using vMenuClient.data;

using static CitizenFX.Core.Native.API;
using static vMenuClient.CommonFunctions;
using static vMenuClient.MpPedDataManager;

namespace vMenuClient.menus
{
    /// <summary>
    /// The full screen character editor. The page in nui/editor.js draws it and asks for changes, this
    /// applies them to the player's ped, moves the camera, and saves. Saved peds belong to the character
    /// (citizen) from nsrp-characters that is being played.
    /// </summary>
    public partial class MpPedCustomization
    {
        internal static bool EditorOpen { get; private set; }
        internal static int CitizenId { get; private set; }
        internal static string CitizenName { get; private set; } = "";

        private const float FOV = 42f;
        private const string PARENT_PICTURES = "char_creator_portraits";
        private const string EDITOR_TEMP_PED = "vMenu_tmp_saved_ped";
        private static readonly uint MaleModel = (uint)GetHashKey("mp_m_freemode_01");
        private static readonly uint FemaleModel = (uint)GetHashKey("mp_f_freemode_01");
        private static readonly int[] Components = { 1, 3, 4, 5, 6, 7, 8, 9, 10, 11 };
        private static readonly int[] Props = { 0, 1, 2, 6, 7 };

        // The names of the 12 head overlays, as the fields of PedAppearance start.
        private static readonly string[] Overlays =
        {
            "blemishes", "beard", "eyebrows", "ageing", "makeup", "blush",
            "complexion", "sunDamage", "lipstick", "molesFreckles", "chestHair", "bodyBlemishes"
        };

        private bool _editingSaved;
        private bool _editorBusy;
        private bool _photoTaken;
        private MultiplayerPedData _previousCharacter;
        private uint _previousModel;

        #region Which ped belongs to which character
        private static string CitizenKey(int id) => $"vmenu_citizen_character_{id}";

        private static bool SaveExists(string saveName) => !string.IsNullOrEmpty(saveName) && !string.IsNullOrEmpty(GetResourceKvpString(saveName));

        internal static void SetCitizen(int id, string name)
        {
            CitizenId = id;
            CitizenName = name ?? "";
        }

        private static bool BelongsToAnother(MultiplayerPedData data) => CitizenId > 0 && data.CitizenId > 0 && data.CitizenId != CitizenId;

        /// <summary>
        /// The saved ped to (re)spawn as: the one of the character being played, or else the general one.
        /// </summary>
        internal static string DefaultCharacterName()
        {
            if (CitizenId > 0)
            {
                var own = GetResourceKvpString(CitizenKey(CitizenId));
                if (SaveExists(own)) return own;
            }
            var general = GetResourceKvpString("vmenu_default_character");
            return SaveExists(general) && !BelongsToAnother(StorageManager.GetSavedMpCharacterData(general)) ? general : "";
        }

        private static void SetDefaultCharacter(string saveName)
        {
            var name = saveName.Substring(7);
            if (CitizenId <= 0)
            {
                SetResourceKvp("vmenu_default_character", saveName);
                Notify.Success($"Your character <C>{name}</C> will now be used as your default character whenever you (re)spawn.");
                return;
            }
            var data = StorageManager.GetSavedMpCharacterData(saveName);
            data.CitizenId = CitizenId;
            data.CitizenName = CitizenName;
            StorageManager.SaveJsonData(saveName, JsonConvert.SerializeObject(data), true);
            SetResourceKvp(CitizenKey(CitizenId), saveName);
            Notify.Success($"<C>{name}</C> is now how {CitizenName} looks.");
        }

        /// <summary>
        /// Keeps a renamed ped in use as the default it was.
        /// </summary>
        private static void MoveDefaultCharacter(MultiplayerPedData renamed, string oldName)
        {
            foreach (var key in new[] { "vmenu_default_character", CitizenKey(renamed.CitizenId) })
            {
                if (GetResourceKvpString(key) == oldName) SetResourceKvp(key, renamed.SaveName);
            }
        }

        /// <summary>
        /// Puts on the ped that was made for a character, if there is one.
        /// </summary>
        internal async Task WearCitizen(int id)
        {
            var saveName = GetResourceKvpString(CitizenKey(id));
            if (SaveExists(saveName) && !EditorOpen) await SpawnThisCharacter(saveName, false);
        }

        /// <summary>
        /// The game can't read tattoos back from a ped, so other resources are told which ones it has.
        /// </summary>
        private void AnnounceTattoos()
        {
            var worn = AllTattoos().Select(t => new object[] { t.Key, t.Value, false }).ToList();
            var hair = currentCharacter.PedAppearance.HairOverlay;
            if (!string.IsNullOrEmpty(hair.Key)) worn.Add(new object[] { hair.Key, hair.Value, true });
            BaseScript.TriggerEvent("vMenu:tattoos", JsonConvert.SerializeObject(worn));
        }
        #endregion

        #region Opening and closing
        private static async Task LoadModel(uint model)
        {
            RequestModel(model);
            while (!HasModelLoaded(model)) await BaseScript.Delay(0);
        }

        private async Task CreateCharacter(bool male)
        {
            if (EditorOpen || _editorBusy) return;
            _editorBusy = true;
            await Remember();

            var model = male ? MaleModel : FemaleModel;
            await LoadModel(model);

            var maxHealth = Game.PlayerPed.MaxHealth;
            var maxArmour = Game.Player.MaxArmor;
            var health = Game.PlayerPed.Health;
            var armour = Game.PlayerPed.Armor;

            SaveWeaponLoadout("vmenu_temp_weapons_loadout_before_respawn");
            SetPlayerModel(Game.Player.Handle, model);
            await SpawnWeaponLoadoutAsync("vmenu_temp_weapons_loadout_before_respawn", false, true, true);

            Game.Player.MaxArmor = maxArmour;
            Game.PlayerPed.MaxHealth = maxHealth;
            Game.PlayerPed.Health = health;
            Game.PlayerPed.Armor = armour;

            var ped = Game.PlayerPed.Handle;
            ClearPedDecorations(ped);
            ClearPedFacialDecorations(ped);
            SetPedDefaultComponentVariation(ped);
            ClearAllPedProps(ped);

            currentCharacter = new MultiplayerPedData { Version = 1, IsMale = male, ModelHash = model, FacialExpression = facial_expressions[0] };
            currentCharacter.DrawableVariations.clothes = new Dictionary<int, KeyValuePair<int, int>>();
            currentCharacter.PropVariations.props = new Dictionary<int, KeyValuePair<int, int>>();
            _dadSelection = 0;
            _mumSelection = 21;
            _shapeMixValue = _skinMixValue = male ? 0.3f : 0.7f;
            SetHeadBlend();
            for (var i = 0; i < Overlays.Length; i++) SetOverlay(i, 0, 0, 0f);
            SetOverlay(2, 0, 0, 1f); // nobody starts without eyebrows
            ChangePlayerHair(male ? 2 : 4);
            ChangePlayerHairColor(0, 0);
            ChangePlayerEyeColor(0);
            SetPlayerClothing();

            await OpenEditor(editingSaved: false);
        }

        private async Task EditCharacter(string name)
        {
            if (EditorOpen || _editorBusy) return;
            _editorBusy = true;
            await Remember();

            currentCharacter = StorageManager.GetSavedMpCharacterData(name);
            if (currentCharacter.Version < 1)
            {
                _editorBusy = false;
                Notify.Error("This saved character could not be read.");
                return;
            }
            await SpawnSavedPed(true);

            currentCharacter.DrawableVariations.clothes ??= new Dictionary<int, KeyValuePair<int, int>>();
            currentCharacter.PropVariations.props ??= new Dictionary<int, KeyValuePair<int, int>>();
            var blend = currentCharacter.PedHeadBlendData;
            _dadSelection = blend.FirstFaceShape;
            _mumSelection = blend.SecondFaceShape;
            _shapeMixValue = MathUtil.Clamp(blend.ParentFaceShapePercent, 0f, 1f);
            _skinMixValue = MathUtil.Clamp(blend.ParentSkinTonePercent, 0f, 1f);

            await OpenEditor(editingSaved: true);
        }

        /// <summary>
        /// Keeps how the player looks now, for when they leave without saving.
        /// </summary>
        private async Task Remember()
        {
            _previousCharacter = currentCharacter;
            _previousModel = (uint)GetEntityModel(Game.PlayerPed.Handle);
            await SavePed(EDITOR_TEMP_PED);
        }

        private async Task OpenEditor(bool editingSaved)
        {
            _editingSaved = editingSaved;
            currentCharacter.FaceShapeFeatures.features ??= new Dictionary<int, float>();
            var tattoos = currentCharacter.PedTatttoos;
            tattoos.HeadTattoos ??= new();
            tattoos.TorsoTattoos ??= new();
            tattoos.LeftArmTattoos ??= new();
            tattoos.RightArmTattoos ??= new();
            tattoos.LeftLegTattoos ??= new();
            tattoos.RightLegTattoos ??= new();
            tattoos.BadgeTattoos ??= new();
            currentCharacter.PedTatttoos = tattoos;
            currentCharacter.FacialExpression ??= facial_expressions[0];
            SetFacialIdleAnimOverride(Game.PlayerPed.Handle, currentCharacter.FacialExpression, null);

            RequestStreamedTextureDict(PARENT_PICTURES, false);
            MenuController.CloseAllMenus();
            MenuController.DontOpenAnyMenu = true;
            EditorOpen = true;
            _editorBusy = false;
            BaseScript.TriggerEvent("vMenu:editor", true);

            StartCamera();
            SetNuiFocus(true, true);
            Post(new
            {
                action = "editorOpen",
                male = currentCharacter.IsMale,
                saved = editingSaved,
                name = editingSaved ? currentCharacter.SaveName.Substring(7) : "",
                category = currentCharacter.Category ?? "",
                categories = GetAllCategoryNames().Skip(2).ToList(),
                citizen = CitizenId > 0 ? CitizenName : "",
                owner = currentCharacter.CitizenId > 0 ? currentCharacter.CitizenName : "",
                another = BelongsToAnother(currentCharacter),
                main = IsMainLook(),
                volume = MathUtil.Clamp(GetProfileSetting(300), 0, 10) / 10f,
                accent = new { r = MenuNui.AccentR, g = MenuNui.AccentG, b = MenuNui.AccentB },
                catalogue = Catalogue(),
                values = Values(),
            });
            await BaseScript.Delay(0);
        }

        /// <summary>
        /// Whether this ped should be how the character looks: it already is, or they have none yet.
        /// </summary>
        private bool IsMainLook()
        {
            if (CitizenId <= 0 || BelongsToAnother(currentCharacter)) return false;
            var main = GetResourceKvpString(CitizenKey(CitizenId));
            return !SaveExists(main) || (_editingSaved && main == currentCharacter.SaveName);
        }

        private void CloseEditor()
        {
            RemoveMannequin();
            EditorOpen = false;
            Post(new { action = "editorClose" });
            SetNuiFocus(false, false);
            StopCamera();
            SetStreamedTextureDictAsNoLongerNeeded(PARENT_PICTURES);
            MenuController.DontOpenAnyMenu = false;
            BaseScript.TriggerEvent("vMenu:editor", false);
            UpdateSavedPedsMenu();
            menu.OpenMenu();
        }

        internal async Task LeaveEditor()
        {
            if (!EditorOpen || _editorBusy) return;
            _editorBusy = true;
            CloseEditor();
            var previous = _previousCharacter;
            currentCharacter = previous;
            if (previous.Version >= 1 && previous.ModelHash == _previousModel)
            {
                await SpawnSavedPed(true);
            }
            else
            {
                LoadSavedPed(EDITOR_TEMP_PED, true);
            }
            _editorBusy = false;
        }

        /// <summary>
        /// Saves the ped. Returns what is wrong, or null when it is saved.
        /// </summary>
        internal string SaveFromEditor(string name, string category, bool main)
        {
            if (!EditorOpen || _editorBusy) return "Wait a moment and try again.";
            EndBooth();
            name = (name ?? "").Trim();
            if (name.Length < 1 || name.Length > 30) return "Use a name of 1 to 30 characters.";
            var saveName = "mp_ped_" + name;
            var renamed = _editingSaved && currentCharacter.SaveName != saveName;
            if ((!_editingSaved || renamed) && SaveExists(saveName)) return "You already have a character with that name.";

            var oldName = currentCharacter.SaveName;
            var data = ReplacePedDataClothing(currentCharacter);
            data.PedHeadBlendData = Game.PlayerPed.GetHeadBlendData();
            data.SaveName = saveName;
            data.Category = string.IsNullOrEmpty(category) ? null : category;
            if (CitizenId > 0 && !BelongsToAnother(data))
            {
                data.CitizenId = CitizenId;
                data.CitizenName = CitizenName;
            }
            if (!StorageManager.SaveJsonData(saveName, JsonConvert.SerializeObject(data), true)) return "Your PC did not accept the save. Try again.";
            if (renamed)
            {
                StorageManager.DeleteSavedStorageItem(oldName);
                MoveDefaultCharacter(data, oldName);
            }
            currentCharacter = data;
            main = main && data.CitizenId == CitizenId && CitizenId > 0;
            if (main) SetResourceKvp(CitizenKey(CitizenId), saveName);
            FinishSave(main);
            return null;
        }

        private async void FinishSave(bool main)
        {
            _editorBusy = true;
            AnnounceTattoos();
            if (main) await TakePhoto();
            CloseEditor();
            BaseScript.TriggerEvent("vMenu:characterSaved", currentCharacter.CitizenId, main);
            Notify.Success(main
                ? $"<C>{currentCharacter.SaveName.Substring(7)}</C> is saved, and is now how {CitizenName} looks."
                : $"<C>{currentCharacter.SaveName.Substring(7)}</C> is saved.");
            _editorBusy = false;
        }

        /// <summary>
        /// A head and shoulders picture for the character's record. The page is black while this happens.
        /// </summary>
        private async Task TakePhoto()
        {
            var ped = Game.PlayerPed.Handle;
            var mask = GetPedDrawableVariation(ped, 1);
            var maskTexture = GetPedTextureVariation(ped, 1);
            SetPedComponentVariation(ped, 1, 0, 0, 0);
            _backdrop = true;
            _middle = 0.5f;
            SetView("photo");
            SnapCamera();
            await BaseScript.Delay(900);
            _photoTaken = false;
            Post(new { action = "editorPhoto", citizen = CitizenId });
            var limit = GetGameTimer() + 3000;
            while (!_photoTaken && GetGameTimer() < limit) await BaseScript.Delay(0);
            _backdrop = false;
            SetPedComponentVariation(ped, 1, mask, maskTexture, 0);
        }

        internal void PhotoTaken() => _photoTaken = true;
        #endregion

        #region What the page shows
        private static void Post(object message) => SendNuiMessage(JsonConvert.SerializeObject(message));

        private static List<object> Colours(bool hair)
        {
            var colours = new List<object>();
            for (var i = 0; i < (hair ? GetNumHairColors() : GetNumMakeupColors()); i++)
            {
                int r = 0, g = 0, b = 0;
                if (hair) GetHairRgbColor(i, ref r, ref g, ref b);
                else GetMakeupRgbColor(i, ref r, ref g, ref b);
                colours.Add(new { r, g, b });
            }
            return colours;
        }

        /// <summary>
        /// The parents of one sex, in the game's order: 0 and 2 are the men, 1 and 3 the women.
        /// </summary>
        private static List<object> Parents(bool men)
        {
            var parents = new List<object>();
            foreach (var list in men ? new[] { 0, 2 } : new[] { 1, 3 })
            {
                var prefix = (list > 1 ? "Special_" : "") + (men ? "Male_" : "Female_");
                var first = GetPedHeadBlendFirstIndex(list);
                for (var i = 0; i < GetNumParentPedsOfType(list); i++)
                {
                    var label = GetLabelText(prefix + i);
                    parents.Add(new
                    {
                        id = first + i,
                        name = string.IsNullOrWhiteSpace(label) || label == "NULL" ? $"{(men ? "Father" : "Mother")} {parents.Count + 1}" : label,
                        image = $"https://nui-img/{PARENT_PICTURES}/{prefix}{i}",
                    });
                }
            }
            return parents;
        }

        private object Catalogue()
        {
            var ped = Game.PlayerPed.Handle;
            var parts = new Dictionary<string, int> { ["c2"] = GetNumberOfPedDrawableVariations(ped, 2) };
            foreach (var i in Components) parts["c" + i] = GetNumberOfPedDrawableVariations(ped, i);
            foreach (var i in Props) parts["p" + i] = GetNumberOfPedPropDrawableVariations(ped, i);
            return new
            {
                men = Parents(true),
                women = Parents(false),
                overlays = Enumerable.Range(0, Overlays.Length).Select(GetNumHeadOverlayValues).ToList(),
                hairColours = Colours(true),
                makeupColours = Colours(false),
                parts,
                tattoos = Enumerable.Range(0, 7).Select(zone => TattooList(zone).Select(t => t.name).ToList()).ToList(),
            };
        }

        internal object Values()
        {
            var ped = Game.PlayerPed.Handle;
            var look = currentCharacter.PedAppearance;
            var parts = new Dictionary<string, object>();
            foreach (var i in Components)
            {
                var drawable = GetPedDrawableVariation(ped, i);
                parts["c" + i] = new { value = drawable, texture = GetPedTextureVariation(ped, i), textures = GetNumberOfPedTextureVariations(ped, i, drawable) };
            }
            foreach (var i in Props)
            {
                var drawable = GetPedPropIndex(ped, i);
                parts["p" + i] = new { value = drawable, texture = Math.Max(0, GetPedPropTextureIndex(ped, i)), textures = drawable < 0 ? 0 : GetNumberOfPedPropTextureVariations(ped, i, drawable) };
            }
            return new
            {
                father = _dadSelection,
                mother = _mumSelection,
                shape = _shapeMixValue,
                skin = _skinMixValue,
                eyes = look.eyeColor,
                mood = Math.Max(0, facial_expressions.IndexOf(currentCharacter.FacialExpression)),
                features = Enumerable.Range(0, 20).Select(i => currentCharacter.FaceShapeFeatures.features.TryGetValue(i, out var value) ? value : 0f).ToList(),
                hair = new { value = look.hairStyle, colour = look.hairColor, highlight = look.hairHighlightColor },
                overlays = Enumerable.Range(0, Overlays.Length).Select(OverlayValues).ToList(),
                parts,
                tattoos = Enumerable.Range(0, 7).Select(zone =>
                {
                    var worn = WornTattoos(zone);
                    return TattooList(zone).Select((t, i) => worn.Contains(new KeyValuePair<string, string>(t.collectionName, t.name)) ? i : -1).Where(i => i >= 0).ToList();
                }).ToList(),
            };
        }
        #endregion

        #region Changes
        // PedAppearance has three fields per overlay, so they are found by name.
        private float OverlayValue(int index, string end) =>
            Convert.ToSingle(typeof(PedAppearance).GetField(Overlays[index] + end)?.GetValue(currentCharacter.PedAppearance) ?? 0);

        private object OverlayValues(int index) => new
        {
            style = (int)OverlayValue(index, "Style"),
            colour = (int)OverlayValue(index, "Color"),
            opacity = OverlayValue(index, "Opacity"),
        };

        private static int OverlayColourType(int index) => index switch
        {
            1 or 2 or 10 => 1,
            4 or 5 or 8 => 2,
            _ => 0,
        };

        private void SetOverlay(int index, int style, int colour, float opacity)
        {
            object look = currentCharacter.PedAppearance;
            void Write(string end, object value) => typeof(PedAppearance).GetField(Overlays[index] + end)?.SetValue(look, value);
            Write("Style", style);
            Write("Color", colour);
            Write("Opacity", opacity);
            currentCharacter.PedAppearance = (PedAppearance)look;

            var ped = Game.PlayerPed.Handle;
            SetPedHeadOverlay(ped, index, style, opacity);
            var type = OverlayColourType(index);
            if (type > 0) SetPedHeadOverlayColor(ped, index, type, colour, colour);
        }

        private void SetFeature(int index, float value)
        {
            currentCharacter.FaceShapeFeatures.features[index] = value;
            SetPedFaceFeature(Game.PlayerPed.Handle, index, value);
        }

        private List<Tattoo> TattooList(int zone)
        {
            TattoosData.GenerateTattoosData();
            var male = currentCharacter.IsMale;
            return zone switch
            {
                0 => male ? MaleTattoosCollection.HEAD : FemaleTattoosCollection.HEAD,
                1 => male ? MaleTattoosCollection.TORSO : FemaleTattoosCollection.TORSO,
                2 => male ? MaleTattoosCollection.LEFT_ARM : FemaleTattoosCollection.LEFT_ARM,
                3 => male ? MaleTattoosCollection.RIGHT_ARM : FemaleTattoosCollection.RIGHT_ARM,
                4 => male ? MaleTattoosCollection.LEFT_LEG : FemaleTattoosCollection.LEFT_LEG,
                5 => male ? MaleTattoosCollection.RIGHT_LEG : FemaleTattoosCollection.RIGHT_LEG,
                _ => male ? MaleTattoosCollection.BADGES : FemaleTattoosCollection.BADGES,
            };
        }

        private List<KeyValuePair<string, string>> WornTattoos(int zone)
        {
            var tattoos = currentCharacter.PedTatttoos;
            return zone switch
            {
                0 => tattoos.HeadTattoos,
                1 => tattoos.TorsoTattoos,
                2 => tattoos.LeftArmTattoos,
                3 => tattoos.RightArmTattoos,
                4 => tattoos.LeftLegTattoos,
                5 => tattoos.RightLegTattoos,
                _ => tattoos.BadgeTattoos,
            };
        }

        private IEnumerable<KeyValuePair<string, string>> AllTattoos() => Enumerable.Range(0, 7).SelectMany(zone => WornTattoos(zone) ?? new());

        /// <summary>
        /// The game can only add tattoos or clear them all, so every change puts them all on again.
        /// </summary>
        private void ApplyTattoos()
        {
            var ped = Game.PlayerPed.Handle;
            ClearPedDecorations(ped);
            foreach (var tattoo in AllTattoos()) SetPedDecoration(ped, (uint)GetHashKey(tattoo.Key), (uint)GetHashKey(tattoo.Value));
            var hair = currentCharacter.PedAppearance.HairOverlay;
            if (!string.IsNullOrEmpty(hair.Key)) SetPedFacialDecoration(ped, (uint)GetHashKey(hair.Key), (uint)GetHashKey(hair.Value));
        }

        internal void Change(string kind, int id, float value, int texture)
        {
            if (!EditorOpen || _editorBusy) return;
            var ped = Game.PlayerPed.Handle;
            var whole = (int)value;
            var look = currentCharacter.PedAppearance;
            switch (kind)
            {
                case "father": _dadSelection = whole; SetHeadBlend(); break;
                case "mother": _mumSelection = whole; SetHeadBlend(); break;
                case "shape": _shapeMixValue = MathUtil.Clamp(value, 0f, 1f); SetHeadBlend(); break;
                case "skin": _skinMixValue = MathUtil.Clamp(value, 0f, 1f); SetHeadBlend(); break;
                case "eyes": ChangePlayerEyeColor(whole); break;
                case "mood":
                    if (whole < 0 || whole >= facial_expressions.Count) break;
                    currentCharacter.FacialExpression = facial_expressions[whole];
                    SetFacialIdleAnimOverride(ped, facial_expressions[whole], null);
                    break;
                case "feature":
                    if (id >= 0 && id < 20) SetFeature(id, MathUtil.Clamp(value, -1f, 1f));
                    break;
                case "hair": ChangePlayerHair(whole); ApplyTattoos(); break;
                case "hairColour": ChangePlayerHairColor(whole, look.hairHighlightColor); break;
                case "hairHighlight": ChangePlayerHairColor(look.hairColor, whole); break;
                case "overlay":
                case "overlayColour":
                case "overlayOpacity":
                    if (id < 0 || id >= Overlays.Length) break;
                    int style = (int)OverlayValue(id, "Style"), colour = (int)OverlayValue(id, "Color");
                    var opacity = OverlayValue(id, "Opacity");
                    if (kind == "overlayColour") colour = whole;
                    else if (kind == "overlayOpacity") opacity = MathUtil.Clamp(value, 0f, 1f);
                    else if (whole < 0) opacity = 0f;
                    else
                    {
                        style = whole;
                        if (opacity < 0.05f) opacity = 1f;
                    }
                    SetOverlay(id, style, colour, opacity);
                    break;
                case "component":
                    if (Components.Contains(id) && whole >= 0 && whole < GetNumberOfPedDrawableVariations(ped, id)) SetPedComponentVariation(ped, id, whole, Math.Max(0, texture), 0);
                    break;
                case "prop":
                    if (!Props.Contains(id)) break;
                    if (whole < 0) ClearPedProp(ped, id);
                    else SetPedPropIndex(ped, id, whole, Math.Max(0, texture), true);
                    break;
                case "tattoo":
                    var list = TattooList(id);
                    if (whole < 0 || whole >= list.Count) break;
                    var tattoo = new KeyValuePair<string, string>(list[whole].collectionName, list[whole].name);
                    if (!WornTattoos(id).Remove(tattoo)) WornTattoos(id).Add(tattoo);
                    ApplyTattoos();
                    break;
                case "clearTattoos":
                    if (id < 0) foreach (var zone in Enumerable.Range(0, 7)) WornTattoos(zone).Clear();
                    else WornTattoos(id).Clear();
                    ApplyTattoos();
                    break;
                case "resetFeatures":
                    for (var i = 0; i < 20; i++) SetFeature(i, 0f);
                    break;
                case "randomize": Randomize(); break;
            }
        }

        /// <summary>
        /// A random face and hair that could pass for a person. Clothes and tattoos are left alone.
        /// </summary>
        private void Randomize()
        {
            float Part(double from, double to) => (float)(from + (_random.NextDouble() * (to - from)));
            _dadSelection = GetPedHeadBlendFirstIndex(0) + _random.Next(GetNumParentPedsOfType(0));
            _mumSelection = GetPedHeadBlendFirstIndex(1) + _random.Next(GetNumParentPedsOfType(1));
            _shapeMixValue = currentCharacter.IsMale ? Part(0.1, 0.5) : Part(0.5, 0.9);
            _skinMixValue = Part(0.1, 0.9);
            SetHeadBlend();
            for (var i = 0; i < 20; i++) SetFeature(i, Part(-0.5, 0.5));

            var hair = _random.Next(30);
            ChangePlayerHair(_random.Next(GetNumberOfPedDrawableVariations(Game.PlayerPed.Handle, 2)));
            ChangePlayerHairColor(hair, hair);
            ChangePlayerEyeColor(_random.Next(8));
            for (var i = 0; i < Overlays.Length; i++) SetOverlay(i, 0, 0, 0f);
            SetOverlay(2, _random.Next(GetNumHeadOverlayValues(2)), hair, Part(0.8, 1));
            if (currentCharacter.IsMale && _random.Next(2) == 0) SetOverlay(1, _random.Next(GetNumHeadOverlayValues(1)), hair, Part(0.6, 1));
            if (_random.Next(2) == 0) SetOverlay(9, _random.Next(GetNumHeadOverlayValues(9)), 0, Part(0.2, 0.7));
            if (_random.Next(3) == 0) SetOverlay(3, _random.Next(GetNumHeadOverlayValues(3)), 0, Part(0.2, 0.7));
            ApplyTattoos();
        }
        #endregion

        #region Pictures of clothes
        // A mannequin wears one item at a time in front of a green wall, for the page to photograph. It stands
        // wherever the page has covered the view with a still, so the player never sees it.
        private static readonly Dictionary<string, Shot> ClothesShots = new()
        {
            ["c1"] = new(0.68f, 0.44f, -15f), ["c2"] = new(0.68f, 0.44f, -25f), ["c3"] = new(0.1f, 1.1f), ["c4"] = new(-0.45f, 1.1f),
            ["c5"] = new(0.22f, 0.9f, 180f), ["c6"] = new(-0.86f, 0.44f, -25f), ["c7"] = new(0.38f, 0.6f), ["c8"] = new(0.22f, 0.85f),
            ["c9"] = new(0.22f, 0.85f), ["c10"] = new(0.22f, 0.85f), ["c11"] = new(0.22f, 0.85f), ["p0"] = new(0.74f, 0.42f, -25f),
            ["p1"] = new(0.68f, 0.3f, -20f), ["p2"] = new(0.68f, 0.3f, 75f), ["p6"] = new(-0.04f, 0.4f, -75f), ["p7"] = new(-0.04f, 0.4f, 75f),
        };
        private int _mannequin;
        private string _booth;                            // what is being photographed, like c11
        private float _boothX, _boothY, _boothTall;       // its middle and height on the screen, 0 to 1

        /// <summary>
        /// Which add-on every item of a kind comes from: the number each run of items starts at, and its name.
        /// Numbers move when clothes are added, so the page remembers pictures by these.
        /// </summary>
        internal object Collections(string part)
        {
            var runs = new List<object>();
            if (!ClothesShots.ContainsKey(part ?? "")) return runs;
            var ped = Game.PlayerPed.Handle;
            var index = int.Parse(part.Substring(1));
            var component = part[0] == 'c';
            var count = component ? GetNumberOfPedDrawableVariations(ped, index) : GetNumberOfPedPropDrawableVariations(ped, index);
            string last = null;
            for (var i = 0; i < count; i++)
            {
                var name = (component ? GetPedCollectionNameFromDrawable(ped, index, i) : GetPedCollectionNameFromProp(ped, index, i)) ?? "";
                if (name == last) continue;
                runs.Add(new { from = i, name });
                last = name;
            }
            return runs;
        }

        private async Task<bool> MakeMannequin()
        {
            if (DoesEntityExist(_mannequin)) return true;
            var player = Game.PlayerPed.Handle;
            var model = (uint)GetEntityModel(player);
            var male = currentCharacter.IsMale;
            var pose = male ? "move_m@generic" : "move_f@generic";
            RequestModel(model);
            RequestAnimDict(pose);
            var limit = GetGameTimer() + 3000;
            while ((!HasModelLoaded(model) || !HasAnimDictLoaded(pose)) && GetGameTimer() < limit) await BaseScript.Delay(0);
            if (!EditorOpen || !HasModelLoaded(model)) return false;
            if (DoesEntityExist(_mannequin)) return true;

            var at = GetEntityCoords(player, true);
            var ped = _mannequin = CreatePed(4, model, at.X, at.Y, at.Z - 5f, 0f, false, false);
            SetModelAsNoLongerNeeded(model);
            FreezeEntityPosition(ped, true);
            SetEntityCollision(ped, false, false);
            SetEntityInvincible(ped, true);
            SetEntityVisible(ped, false, false);
            SetBlockingOfNonTemporaryEvents(ped, true);
            SetPedCanPlayAmbientAnims(ped, false);
            SetPedHeadBlendData(ped, male ? 0 : 21, male ? 0 : 21, 0, 0, 0, 0, 0.5f, 0.5f, 0f, false);
            Undress();
            // Standing perfectly still, so that two pictures only differ by what is worn.
            TaskPlayAnim(ped, pose, "idle", 8f, -8f, -1, 1, 0f, false, false, false);
            await BaseScript.Delay(150);
            SetEntityAnimSpeed(ped, pose, "idle", 0f);
            RemoveAnimDict(pose);
            return EditorOpen && DoesEntityExist(_mannequin);
        }

        /// <summary>
        /// Leaves only the head, which the page takes out of the pictures.
        /// </summary>
        private void Undress()
        {
            ClearAllPedProps(_mannequin);
            foreach (var i in new[] { 2, 3, 4, 6, 8, 11 }) SetPedComponentVariation(_mannequin, i, -1, 0, 0);
            foreach (var i in new[] { 0, 1, 5, 7, 9, 10 }) SetPedComponentVariation(_mannequin, i, 0, 0, 0);
        }

        /// <summary>
        /// Puts the mannequin in this part of the screen. Not when something in the world would be in front of it,
        /// unless <paramref name="near"/>: then it takes up most of the screen and stands closer than the player.
        /// </summary>
        internal async Task<bool> OpenBooth(string part, float x, float y, float tall, bool near)
        {
            if (!EditorOpen || _editorBusy || !ClothesShots.ContainsKey(part ?? "") || tall < 0.05f || tall > 1f) return false;
            EndBooth();
            if (!await MakeMannequin()) return false;
            _boothX = x;
            _boothY = y;
            _boothTall = tall;
            if (!near && !BoothIsClear(ClothesShots[part])) return false;
            Undress();
            _booth = part;
            SetEntityVisible(_mannequin, true, false);
            await BaseScript.Delay(80);
            return _booth == part;
        }

        /// <summary>
        /// Where a point on the screen is, this far in front of the camera.
        /// </summary>
        private Vector3 OnScreen(float x, float y, float depth)
        {
            var half = depth * (float)Math.Tan(FOV * Math.PI / 360f);
            var at = GetCamCoord(_camera) - (Ahead(_side) * depth) + (Ahead(_side + 90f) * ((x - 0.5f) * 2f * half * GetAspectRatio(false)));
            at.Z += (0.5f - y) * 2f * half;
            return at;
        }

        private float BoothDepth(Shot shot) => shot.Size / (_boothTall * 2f * (float)Math.Tan(FOV * Math.PI / 360f));

        private bool BoothIsClear(Shot shot)
        {
            var from = GetCamCoord(_camera);
            var depth = BoothDepth(shot) + 0.5f;
            var wide = _boothTall * 0.7f / GetAspectRatio(false);
            foreach (var x in new[] { -wide, 0f, wide })
            {
                foreach (var y in new[] { -0.45f, 0.45f })
                {
                    var to = OnScreen(_boothX + x, _boothY + (y * _boothTall), depth);
                    var ray = StartExpensiveSynchronousShapeTestLosProbe(from.X, from.Y, from.Z, to.X, to.Y, to.Z, 1 | 2 | 16, Game.PlayerPed.Handle, 4);
                    var hit = false;
                    Vector3 end = Vector3.Zero, normal = Vector3.Zero;
                    var entity = 0;
                    GetShapeTestResult(ray, ref hit, ref end, ref normal, ref entity);
                    if (hit) return false;
                }
            }
            return true;
        }

        /// <summary>
        /// Every frame, while there is something to photograph.
        /// </summary>
        private void DrawBooth()
        {
            if (_booth == null || !DoesEntityExist(_mannequin)) return;
            var shot = ClothesShots[_booth];
            var depth = BoothDepth(shot);
            var at = OnScreen(_boothX, _boothY, depth);
            var toCamera = GetCamCoord(_camera) - at;
            toCamera.Z = 0f;
            toCamera.Normalize();
            var facing = (float)(Math.Atan2(-toCamera.X, toCamera.Y) * 180d / Math.PI);
            SetEntityCoordsNoOffset(_mannequin, at.X, at.Y, at.Z - shot.Height, false, false, false);
            SetEntityHeading(_mannequin, facing + shot.Turn);

            var right = Ahead(facing + 90f);
            var range = 1f + shot.Size;
            Light(at + (toCamera * (0.5f + (shot.Size * 0.6f))) + (right * 0.35f), 0.35f, 255, 255, 255, range, 1.6f);
            Light(at + (toCamera * (0.5f + (shot.Size * 0.5f))) - (right * 0.45f), -0.1f, 255, 255, 255, range, 0.9f);

            float wall = depth + 0.45f, tall = _boothTall * 0.53f, wide = _boothTall * 0.92f / GetAspectRatio(false);
            Quad(OnScreen(_boothX - wide, _boothY + tall, wall), OnScreen(_boothX + wide, _boothY + tall, wall),
                OnScreen(_boothX + wide, _boothY - tall, wall), OnScreen(_boothX - wide, _boothY - tall, wall), 0, 255, 0);
        }

        /// <summary>
        /// Dresses the mannequin in one item, or in nothing for -1, and waits until it shows.
        /// </summary>
        internal async Task<bool> WearInBooth(int drawable, int texture)
        {
            var part = _booth;
            if (part == null || !DoesEntityExist(_mannequin)) return false;
            var ped = _mannequin;
            var index = int.Parse(part.Substring(1));
            var component = part[0] == 'c';
            var limit = GetGameTimer() + 2000;
            if (drawable < 0) Undress();
            else if (component)
            {
                SetPedPreloadVariationData(ped, index, drawable, texture);
                while (_booth == part && !HasPedPreloadVariationDataFinished(ped) && GetGameTimer() < limit) await BaseScript.Delay(0);
                if (_booth != part) return false;
                SetPedComponentVariation(ped, index, drawable, texture, 0);
                ReleasePedPreloadVariationData(ped);
            }
            else
            {
                SetPedPreloadPropData(ped, index, drawable, texture);
                while (_booth == part && !HasPedPreloadPropDataFinished(ped) && GetGameTimer() < limit) await BaseScript.Delay(0);
                if (_booth != part) return false;
                SetPedPropIndex(ped, index, drawable, texture, true);
                ReleasePedPreloadPropData(ped);
            }
            await BaseScript.Delay(0);
            while (_booth == part && !HaveAllStreamingRequestsCompleted(ped) && GetGameTimer() < limit) await BaseScript.Delay(0);
            for (var i = 0; i < 3; i++) await BaseScript.Delay(0);
            return _booth == part;
        }

        internal void EndBooth()
        {
            _booth = null;
            if (DoesEntityExist(_mannequin)) SetEntityVisible(_mannequin, false, false);
        }

        private void RemoveMannequin()
        {
            EndBooth();
            if (DoesEntityExist(_mannequin)) DeletePed(ref _mannequin);
            _mannequin = 0;
        }
        #endregion

        #region Camera
        private readonly struct Shot
        {
            internal readonly float Height, Size, Turn;
            internal Shot(float height, float size, float turn = 0f) { Height = height; Size = size; Turn = turn; }
        }

        // How far above the ped's middle to look, how many metres fit in the picture, and which side is shown.
        private static readonly Dictionary<string, Shot> Shots = new()
        {
            ["body"] = new(-0.04f, 2.7f),
            ["head"] = new(0.6f, 0.95f),
            ["upper"] = new(0.16f, 1.95f),
            ["back"] = new(0.16f, 1.95f, 180f),
            ["lower"] = new(-0.3f, 2.0f),
            ["feet"] = new(-0.62f, 1.25f),
            ["leftArm"] = new(0.14f, 1.6f, -70f),
            ["rightArm"] = new(0.14f, 1.6f, 70f),
            ["leftLeg"] = new(-0.4f, 1.8f, -60f),
            ["rightLeg"] = new(-0.4f, 1.8f, 60f),
            ["photo"] = new(0.57f, 0.68f),
        };

        private int _camera = -1;
        private bool _backdrop;
        private float _side;                  // the heading from the ped to the camera
        private float _middle = 0.5f;         // where in the picture the ped stands, 0 to 1
        private Shot _shot;
        private float _zoom, _turn, _lift, _shift;
        private float _nowHeight, _nowSize, _nowTurn, _nowMiddle, _nowShift;

        private static Vector3 Ahead(float heading)
        {
            var angle = heading * (float)Math.PI / 180f;
            return new Vector3(-(float)Math.Sin(angle), (float)Math.Cos(angle), 0f);
        }

        internal void SetView(string name, bool keepZoom = false)
        {
            EndBooth();
            if (!Shots.TryGetValue(name ?? "", out var shot)) return;
            _shot = shot;
            if (!keepZoom) _zoom = 1f;
            _lift = _shift = 0f;
            // The shortest way round, and never several turns back.
            _turn = shot.Turn + ((float)Math.Round((_turn - shot.Turn) / 360f) * 360f);
        }

        internal void MoveView(float turn, float zoom, float lift, float shift, float middle)
        {
            EndBooth();
            _turn += turn;
            _zoom = MathUtil.Clamp(_zoom * zoom, 0.3f, 2.2f);
            _lift = MathUtil.Clamp(_lift + (lift * _shot.Size), -1.1f, 1.1f);
            _shift = MathUtil.Clamp(_shift + (shift * _shot.Size), -0.8f, 0.8f);
            if (middle > 0f && middle < 1f) _middle = middle;
        }

        private void SnapCamera()
        {
            _nowHeight = _shot.Height + _lift;
            _nowSize = _shot.Size * _zoom;
            _nowTurn = _turn;
            _nowMiddle = _middle;
            _nowShift = _shift;
        }

        /// <summary>
        /// Finds a side of the ped with room for the camera, starting with the one they face.
        /// </summary>
        private static float ClearSide(int ped)
        {
            var from = GetEntityCoords(ped, true);
            var heading = GetEntityHeading(ped);
            foreach (var turn in new[] { 0f, 40f, -40f, 80f, -80f, 120f, -120f, 180f })
            {
                var to = from + (Ahead(heading + turn) * 3.2f);
                var ray = StartExpensiveSynchronousShapeTestLosProbe(from.X, from.Y, from.Z + 0.3f, to.X, to.Y, to.Z + 0.3f, 1 | 2 | 16, ped, 4);
                var hit = false;
                Vector3 end = Vector3.Zero, normal = Vector3.Zero;
                var entity = 0;
                GetShapeTestResult(ray, ref hit, ref end, ref normal, ref entity);
                if (!hit) return heading + turn;
            }
            return heading;
        }

        private async void StartCamera()
        {
            var ped = Game.PlayerPed.Handle;
            SetCurrentPedWeapon(ped, (uint)WeaponHash.Unarmed, true);
            ClearPedTasksImmediately(ped);
            _side = ClearSide(ped);
            _turn = 0f;
            _middle = 0.61f;
            _backdrop = false;
            SetView("body");
            _zoom = 1.25f;
            SnapCamera();
            _zoom = 1f;

            _camera = CreateCam("DEFAULT_SCRIPTED_CAMERA", true);
            SetCamFov(_camera, FOV);
            RenderScriptCams(true, true, 600, true, false);

            var nextLook = 0;
            while (EditorOpen)
            {
                ped = Game.PlayerPed.Handle;
                HideHudAndRadarThisFrame();
                Game.DisableAllControlsThisFrame(0);
                FreezeEntityPosition(ped, true);
                SetEntityInvincible(ped, true);

                var ease = 1f - (float)Math.Exp(-Math.Min(GetFrameTime(), 0.05f) * 9f);
                _nowHeight += (_shot.Height + _lift - _nowHeight) * ease;
                _nowSize += ((_shot.Size * _zoom) - _nowSize) * ease;
                _nowTurn += (_turn - _nowTurn) * ease;
                _nowMiddle += (_middle - _nowMiddle) * ease;
                _nowShift += (_shift - _nowShift) * ease;
                SetEntityHeading(ped, _side + _nowTurn);

                var at = GetEntityCoords(ped, true);
                var towards = Ahead(_side);
                var right = Ahead(_side + 90f);
                var half = _nowSize / 2f;
                var distance = half / (float)Math.Tan(FOV * Math.PI / 360f);
                var aside = ((_nowMiddle - 0.5f) * 2f * half * GetAspectRatio(false)) + _nowShift;
                var from = at + (towards * (distance + 0.12f)) - (right * aside);
                from.Z = at.Z + _nowHeight;
                SetCamCoord(_camera, from.X, from.Y, from.Z);
                SetCamRot(_camera, 0f, 0f, _side + 180f, 2);

                Light(at + (towards * 1.7f) + (right * 0.9f), 0.9f, 255, 255, 255, 4f, 0.7f);
                Light(at + (towards * 1.4f) - (right * 1.2f), 0.5f, 255, 255, 255, 3.4f, 0.35f);
                if (_backdrop) Backdrop(at - (towards * 0.9f), right);
                DrawBooth();

                if (GetGameTimer() > nextLook)
                {
                    nextLook = GetGameTimer() + 800;
                    TaskLookAtCoord(ped, from.X, from.Y, from.Z, 1200, 0, 2);
                }
                await BaseScript.Delay(0);
            }
        }

        private static void Light(Vector3 at, float up, int r, int g, int b, float range, float strength) =>
            DrawLightWithRange(at.X, at.Y, at.Z + up, r, g, b, range, strength);

        /// <summary>
        /// A plain wall behind the ped, for the photo.
        /// </summary>
        private static void Backdrop(Vector3 at, Vector3 right)
        {
            Vector3 a = at - (right * 4f), b = at + (right * 4f), c = b, d = a;
            a.Z -= 3f; b.Z -= 3f; c.Z += 4f; d.Z += 4f;
            Quad(a, b, c, d, 54, 62, 74);
        }

        private static void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, int red, int green, int blue)
        {
            void Triangle(Vector3 x, Vector3 y, Vector3 z)
            {
                // A polygon is only seen from one side, so it is drawn both ways round.
                DrawPoly(x.X, x.Y, x.Z, y.X, y.Y, y.Z, z.X, z.Y, z.Z, red, green, blue, 255);
                DrawPoly(z.X, z.Y, z.Z, y.X, y.Y, y.Z, x.X, x.Y, x.Z, red, green, blue, 255);
            }
            Triangle(a, b, c);
            Triangle(a, c, d);
        }

        private void StopCamera()
        {
            RenderScriptCams(false, true, 500, true, false);
            DestroyCam(_camera, false);
            _camera = -1;
            var ped = Game.PlayerPed.Handle;
            ClearPedTasks(ped);
            FreezeEntityPosition(ped, false);
            SetEntityInvincible(ped, false);
        }
        #endregion
    }

    /// <summary>
    /// What the page and the other resources ask of the editor.
    /// </summary>
    public class MpPedEditorEvents : BaseScript
    {
        private static MpPedCustomization Editor => MainMenu.MpPedCustomizationMenu;

        public MpPedEditorEvents()
        {
            Listen("editorSet", data =>
            {
                Editor.Change(Text(data, "kind"), (int)Number(data, "id"), Number(data, "value"), (int)Number(data, "texture"));
                return new { ok = true, values = Editor.Values() };
            });
            Listen("editorView", data =>
            {
                if (data.ContainsKey("name")) Editor.SetView(Text(data, "name"), !data.ContainsKey("reset"));
                var zoom = Number(data, "zoom");
                Editor.MoveView(Number(data, "turn"), zoom > 0f ? zoom : 1f, Number(data, "lift"), Number(data, "shift"), Number(data, "middle"));
                return new { ok = true };
            });
            Listen("editorCollections", data => new { ok = true, runs = Editor.Collections(Text(data, "id")) });
            ListenAsync("editorBooth", data => Editor.OpenBooth(Text(data, "id"), Number(data, "x"), Number(data, "y"), Number(data, "tall"), data.TryGetValue("near", out var near) && near is true));
            ListenAsync("editorBoothItem", data => Editor.WearInBooth((int)Number(data, "value"), (int)Number(data, "texture")));
            Listen("editorBoothEnd", data =>
            {
                Editor.EndBooth();
                return new { ok = true };
            });
            Listen("editorSave", data =>
            {
                var error = Editor.SaveFromEditor(Text(data, "name"), Text(data, "category"), data.TryGetValue("main", out var main) && main is true);
                return new { ok = error == null, error };
            });
            Listen("editorLeave", data =>
            {
                _ = Editor.LeaveEditor();
                return new { ok = true };
            });

            EventHandlers.Add("vMenu:citizen", new Action<int, string>(MpPedCustomization.SetCitizen));
            EventHandlers.Add("vMenu:photoTaken", new Action(() => Editor?.PhotoTaken()));
            EventHandlers.Add("vMenu:wearCitizen", new Action<int>(async id =>
            {
                try
                {
                    if (Editor != null) await Editor.WearCitizen(id);
                }
                finally
                {
                    TriggerEvent("vMenu:woreCitizen", id);
                }
            }));
        }

        private void Listen(string name, Func<IDictionary<string, object>, object> answer)
        {
            RegisterNuiCallbackType(name);
            EventHandlers.Add($"__cfx_nui:{name}", new Action<IDictionary<string, object>, CallbackDelegate>((data, cb) =>
            {
                object result = new { ok = false };
                if (Editor != null && MpPedCustomization.EditorOpen) result = answer(data);
                cb(JsonConvert.SerializeObject(result));
            }));
        }

        private void ListenAsync(string name, Func<IDictionary<string, object>, Task<bool>> answer)
        {
            RegisterNuiCallbackType(name);
            EventHandlers.Add($"__cfx_nui:{name}", new Action<IDictionary<string, object>, CallbackDelegate>(async (data, cb) =>
            {
                var ok = false;
                try
                {
                    ok = Editor != null && MpPedCustomization.EditorOpen && await answer(data);
                }
                finally
                {
                    cb(JsonConvert.SerializeObject(new { ok }));
                }
            }));
        }

        private static string Text(IDictionary<string, object> data, string key) => data.TryGetValue(key, out var value) ? value?.ToString() : null;

        private static float Number(IDictionary<string, object> data, string key) =>
            data.TryGetValue(key, out var value) && value is IConvertible and not string and not bool ? Convert.ToSingle(value) : 0f;
    }
}
