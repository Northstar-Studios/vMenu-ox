using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

using CitizenFX.Core;

using Newtonsoft.Json;

using static CitizenFX.Core.Native.API;
using static vMenuClient.CommonFunctions;
using static vMenuClient.MpPedDataManager;

namespace vMenuClient
{
    /// <summary>
    /// The number of a clothing item in the menu moves whenever a pack or a game update adds clothes before it.
    /// Its name never does: the pack it is in and its number within that pack, like "mp_m_eup/12". That is also the
    /// file it comes from. Saves keep the name beside the number, and look up today's number when they are worn.
    /// </summary>
    internal static class ClothingNames
    {
        internal const int Components = 12, Props = 8;

        /// <summary>The name of an item, or null when the ped has no such item.</summary>
        internal static string NameOf(int ped, bool prop, int slot, int number)
        {
            if (slot < 0 || slot >= (prop ? Props : Components) || number < 0) return null;
            if (number >= (prop ? GetNumberOfPedPropDrawableVariations(ped, slot) : GetNumberOfPedDrawableVariations(ped, slot))) return null;
            // The base game's own clothes are in a pack without a name.
            var pack = (prop ? GetPedCollectionNameFromProp(ped, slot, number) : GetPedCollectionNameFromDrawable(ped, slot, number)) ?? "";
            var item = prop ? GetPedCollectionLocalIndexFromProp(ped, slot, number) : GetPedCollectionLocalIndexFromDrawable(ped, slot, number);
            return item < 0 ? null : $"{pack}/{item}";
        }

        /// <summary>The number an item has now, or -1 when it is not on the server.</summary>
        internal static int NumberOf(int ped, bool prop, int slot, string name)
        {
            var cut = name.LastIndexOf('/');
            if (cut < 0 || !int.TryParse(name.Substring(cut + 1), out var item)) return -1;
            var pack = name.Substring(0, cut);
            var number = prop ? GetPedPropGlobalIndexFromCollection(ped, slot, pack, item) : GetPedDrawableGlobalIndexFromCollection(ped, slot, pack, item);
            return NameOf(ped, prop, slot, number) == name ? number : -1;
        }

        /// <summary>Today's number of a saved item. Saves from before there were names only have the number.</summary>
        internal static int Current(int ped, bool prop, int slot, int number, Dictionary<int, string> names) =>
            names != null && names.TryGetValue(slot, out var name) && !string.IsNullOrEmpty(name) ? NumberOf(ped, prop, slot, name) : number;

        /// <summary>A copy of the character in which every number is today's. Clothes that are gone get -1.</summary>
        internal static MultiplayerPedData Resolve(MultiplayerPedData character, int ped)
        {
            Dictionary<int, KeyValuePair<int, int>> Now(Dictionary<int, KeyValuePair<int, int>> saved, bool prop, Dictionary<int, string> names) =>
                saved?.ToDictionary(p => p.Key, p => new KeyValuePair<int, int>(Current(ped, prop, p.Key, p.Value.Key, names), p.Value.Value));

            var saved = character.DrawableVariations.clothes;
            character.DrawableVariations.clothes = Now(saved, false, character.DrawableVariations.names);
            character.PropVariations.props = Now(character.PropVariations.props, true, character.PropVariations.names);
            // The hair is kept twice: as clothing and with the face.
            if (saved != null && saved.TryGetValue(2, out var hair) && hair.Key == character.PedAppearance.hairStyle)
            {
                character.PedAppearance.hairStyle = Math.Max(0, character.DrawableVariations.clothes[2].Key);
            }
            return character;
        }

        /// <summary>Adds the names a save does not have yet. Returns whether there were any.</summary>
        internal static bool Fill(int ped, bool prop, IEnumerable<KeyValuePair<int, int>> numbers, ref Dictionary<int, string> names)
        {
            var added = false;
            foreach (var item in numbers ?? Enumerable.Empty<KeyValuePair<int, int>>())
            {
                if (names != null && names.ContainsKey(item.Key)) continue;
                var name = NameOf(ped, prop, item.Key, item.Value);
                if (name == null) continue;
                names ??= new Dictionary<int, string>();
                names[item.Key] = name;
                added = true;
            }
            return added;
        }

        internal static bool Fill(int ped, ref MultiplayerPedData character)
        {
            var clothes = Fill(ped, false, character.DrawableVariations.clothes?.Select(p => new KeyValuePair<int, int>(p.Key, p.Value.Key)), ref character.DrawableVariations.names);
            var props = Fill(ped, true, character.PropVariations.props?.Select(p => new KeyValuePair<int, int>(p.Key, p.Value.Key)), ref character.PropVariations.names);
            return clothes || props;
        }

        internal static bool Fill(int ped, ref PedInfo info)
        {
            var clothes = Fill(ped, false, info.drawableVariations, ref info.drawableNames);
            var props = Fill(ped, true, info.props, ref info.propNames);
            return clothes || props;
        }
    }

    /// <summary>
    /// Gives saves from before there were names theirs, once the player is in the game, so that they too survive
    /// the next change of clothes. The numbers stay in the save.
    /// </summary>
    public class ClothingNamesUpdater : BaseScript
    {
        public ClothingNamesUpdater() => Tick += Update;

        private async Task Update()
        {
            Tick -= Update;
            while (!NetworkIsSessionStarted() || !DoesEntityExist(Game.PlayerPed.Handle) || !IsScreenFadedIn()) await Delay(1000);
            await Delay(5000);

            var characters = Keys("mp_ped_").Where(k => Wants(StorageManager.GetSavedMpCharacterData(k))).ToList();
            var peds = Keys("ped_").Where(k => Wants(Read(k))).ToList();
            if (characters.Count + peds.Count == 0) return;

            var done = 0;
            foreach (var model in new[] { (uint)GetHashKey("mp_m_freemode_01"), (uint)GetHashKey("mp_f_freemode_01") })
            {
                var ofModel = characters.Where(k => StorageManager.GetSavedMpCharacterData(k).ModelHash == model).ToList();
                var pedsOfModel = peds.Where(k => Read(k).model == model).ToList();
                if (ofModel.Count + pedsOfModel.Count == 0) continue;

                // Only a ped of the same model can tell what its clothes are called.
                RequestModel(model);
                var until = GetGameTimer() + 10000;
                while (!HasModelLoaded(model) && GetGameTimer() < until) await Delay(50);
                if (!HasModelLoaded(model)) continue;
                var at = Game.PlayerPed.Position;
                var ped = CreatePed(26, model, at.X, at.Y, at.Z - 50f, 0f, false, false);
                SetModelAsNoLongerNeeded(model);
                if (!DoesEntityExist(ped)) continue;
                try
                {
                    FreezeEntityPosition(ped, true);
                    SetEntityVisible(ped, false, false);
                    SetEntityCollision(ped, false, false);
                    foreach (var key in ofModel)
                    {
                        // Read again: the player may have saved it in the meantime.
                        var character = StorageManager.GetSavedMpCharacterData(key);
                        if (character.ModelHash == model && ClothingNames.Fill(ped, ref character) && StorageManager.SaveJsonData(key, JsonConvert.SerializeObject(character), true)) done++;
                        await Delay(0);
                    }
                    foreach (var key in pedsOfModel)
                    {
                        var info = Read(key);
                        if (info.model == model && ClothingNames.Fill(ped, ref info) && StorageManager.SavePedInfo(key, info, true)) done++;
                        await Delay(0);
                    }
                }
                finally
                {
                    DeletePed(ref ped);
                }
            }
            if (done > 0) Debug.WriteLine($"[vMenu] {done} saved outfits now remember their clothes by name instead of by number.");
        }

        private static bool Wants(MultiplayerPedData character) =>
            character.Version >= 1 && (Missing(character.DrawableVariations.clothes?.Select(p => new KeyValuePair<int, int>(p.Key, p.Value.Key)), character.DrawableVariations.names, ClothingNames.Components)
                || Missing(character.PropVariations.props?.Select(p => new KeyValuePair<int, int>(p.Key, p.Value.Key)), character.PropVariations.names, ClothingNames.Props));

        private static bool Wants(PedInfo info) =>
            info.version == 1 && info.isMpPed && (Missing(info.drawableVariations, info.drawableNames, ClothingNames.Components) || Missing(info.props, info.propNames, ClothingNames.Props));

        private static bool Missing(IEnumerable<KeyValuePair<int, int>> numbers, Dictionary<int, string> names, int slots) =>
            numbers != null && numbers.Any(p => p.Value >= 0 && p.Key >= 0 && p.Key < slots && (names == null || !names.ContainsKey(p.Key)));

        private static PedInfo Read(string key)
        {
            try
            {
                return JsonToPedInfo(GetResourceKvpString(key) ?? "{}");
            }
            catch (JsonException)
            {
                return new PedInfo();
            }
        }

        private static List<string> Keys(string prefix)
        {
            var keys = new List<string>();
            var handle = StartFindKvp(prefix);
            for (var key = FindKvp(handle); !string.IsNullOrEmpty(key); key = FindKvp(handle)) keys.Add(key);
            EndFindKvp(handle);
            return keys;
        }
    }
}
