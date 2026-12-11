using System;
using System.Collections.Generic;
using System.Linq;

using CitizenFX.Core;

using static CitizenFX.Core.Native.API;

namespace vMenuServer
{
    /// <summary>
    /// Reads a player's identifiers in a way that works on both FiveM Legacy and FiveM for GTAV Enhanced.
    ///
    /// On Enhanced, vMenu runs in the C# legacy compatibility mode, where <see cref="Player.Identifiers"/>
    /// throws ("Native GetNumPlayerIdentifiers not found") because the compat layer passes the player
    /// handle as a string. The Lua runtime calls the same natives correctly, so the identifiers are read
    /// (without C# 'dynamic', which the compat sandbox blocks) through the <c>getPlayerIdentifiersCompat</c> export in <c>server/identifiers.lua</c>, with the
    /// legacy property kept as a fallback for Legacy servers.
    /// </summary>
    internal static class PlayerIdentifiersCompat
    {
        internal static ExportDictionary Exports;

        internal static List<string> Get(Player player)
        {
            if (player == null)
            {
                return new List<string>();
            }

            if (Exports != null && int.TryParse(player.Handle, out var handle))
            {
                try
                {
                    object exportSet = Exports[GetCurrentResourceName()];
                    var result = vMenuShared.ExportCaller.Invoke(exportSet, "getPlayerIdentifiersCompat", handle);
                    if (result is IEnumerable<object> list)
                    {
                        return list
                            .Select(id => id?.ToString())
                            .Where(id => !string.IsNullOrEmpty(id))
                            .ToList();
                    }
                }
                catch (Exception)
                {
                    // Export unavailable: fall through to the legacy property.
                }
            }

            try
            {
                return player.Identifiers.ToList();
            }
            catch (Exception)
            {
                return new List<string>();
            }
        }
    }
}
