-- FiveM for GTAV Enhanced: vMenu's C# code runs in the legacy compatibility mode, where
-- Player.Identifiers fails ("Native GetNumPlayerIdentifiers not found"). The Lua runtime
-- calls these natives correctly, so the C# side reads identifiers through this export
-- (see vMenuServer/PlayerIdentifiersCompat.cs).
exports('getPlayerIdentifiersCompat', function(source)
    local src = tonumber(source)
    if not src then return {} end

    local identifiers = {}
    local count = GetNumPlayerIdentifiers(src) or 0
    for index = 0, count - 1 do
        local identifier = GetPlayerIdentifier(src, index)
        if identifier then
            identifiers[#identifiers + 1] = identifier
        end
    end
    return identifiers
end)
