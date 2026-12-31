Config = {

    OutfitSharing = {
        CommandName = 'loadoutfitfromcode',
        CommandEnabled = false, -- Enable the /loadoutfitfromcode command
    },

    LoadoutSharing = {
        CommandName = 'loadloadoutfromcode',
        CommandEnabled = false, -- Enable the /loadloadoutfromcode command
    },

    Notify = function(title, msg, ntype, time)
        msg = msg:gsub('<C>', ''):gsub('</C>', ''):gsub("~%w~", "")
        lib.notify({
            id = (ntype or 'info') .. '_' .. msg:sub(1, 10),
            title = title,
            description = msg,
            type = ntype == 'alert' and 'warning' or ntype,
            duration = time,
        })
    end
}
