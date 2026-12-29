-- What the character editor needs from the rest of the server: which character is being played, the
-- HUD out of the way, and the pictures and names of clothes. The editor itself is in the C# client.

-- Which character is being played -------------------------------------------------------------

local function tellCitizen(character)
    if type(character) == 'table' and character.id then
        local name = ('%s %s'):format(character.name or '', character.surname or '')
        TriggerEvent('vMenu:citizen', math.tointeger(character.id) or 0, (name:gsub('%s+', ' '):match('^%s*(.-)%s*$')))
    else
        TriggerEvent('vMenu:citizen', 0, '')
    end
end

AddStateBagChangeHandler('activeCitizen', ('player:%s'):format(GetPlayerServerId(PlayerId())), function(_, _, value)
    tellCitizen(value)
end)

CreateThread(function()
    -- For when vMenu restarts while someone is playing. The C# side needs a moment to listen.
    Wait(2000)
    tellCitizen(LocalPlayer.state.activeCitizen)
end)

RegisterNUICallback('characterPhoto', function(data, cb)
    cb('ok')
    TriggerEvent('nsrp-characters:photo', data.citizen, data.image)
    TriggerEvent('vMenu:photoTaken')
end)

-- Clothes ------------------------------------------------------------------------------------

AddEventHandler('vMenu:editor', function(open)
    if GetResourceState('nsrp-hud') == 'started' then
        pcall(function() exports['nsrp-hud']:CanSeeHud(not open, not open) end)
    end
    if open then TriggerServerEvent('vMenu:clothing:load') end
end)

RegisterNetEvent('vMenu:clothing:loaded', function(clothing)
    clothing.action = 'clothing'
    SendNUIMessage(clothing)
end)

local asked, asking = 0, {}

RegisterNUICallback('clothingWanted', function(data, cb)
    asked = asked + 1
    local id = asked
    asking[id] = cb
    TriggerServerEvent('vMenu:clothing:get', id, data.names)
    SetTimeout(10000, function()
        if not asking[id] then return end
        asking[id] = nil
        cb({ pictures = {} })
    end)
end)

RegisterNetEvent('vMenu:clothing:got', function(id, pictures)
    local cb = asking[id]
    if not cb then return end
    asking[id] = nil
    cb({ pictures = pictures })
end)

RegisterNUICallback('clothingLabel', function(data, cb)
    cb('ok')
    TriggerServerEvent('vMenu:clothing:label', data.key, data.name, data.tag)
end)

-- /clothingpictures [male|female] [redo] photographs every texture of every item of clothing on a
-- mannequin of its own, high above the player, in front of a green wall. The page takes away the wall and
-- the head, which cannot be hidden, by comparing with a picture of the mannequin wearing nothing.
-- Pictures that exist are skipped, so after adding clothes it only makes the new ones. Staff only.

local BODIES = {
    m = { model = `mp_m_freemode_01`, blend = 0, pose = 'move_m@generic' },
    f = { model = `mp_f_freemode_01`, blend = 21, pose = 'move_f@generic' },
}

-- How far above the ped's middle to look, how many metres to show, and which way the ped is turned.
local SHOTS = {
    { 'c', 11, 0.24, 1.0, 0 }, { 'c', 8, 0.24, 1.0, 0 }, { 'c', 3, 0.1, 1.25, 0 }, { 'c', 4, -0.45, 1.25, 0 }, { 'c', 6, -0.88, 0.42, -25 },
    { 'c', 9, 0.24, 1.0, 0 }, { 'c', 5, 0.24, 1.0, 180 }, { 'c', 7, 0.36, 0.7, 0 }, { 'c', 10, 0.24, 1.0, 0 },
    { 'c', 1, 0.68, 0.44, -15 }, { 'c', 2, 0.68, 0.44, -25 },
    { 'p', 0, 0.74, 0.44, -25 }, { 'p', 1, 0.68, 0.32, -20 }, { 'p', 2, 0.68, 0.32, 75 }, { 'p', 6, -0.05, 0.4, -75 }, { 'p', 7, -0.05, 0.4, 75 },
}

local FOV = 30.0
local working = false
local answered, seen

RegisterNUICallback('clothingPicture', function(data, cb)
    cb('ok')
    -- Slowly enough for the server not to mind.
    if data.image then TriggerLatentServerEvent('vMenu:clothing:picture', 1000000, data.key, data.image) end
    answered, seen = data.key, data.image and true or false
end)

local function ahead(heading)
    local angle = math.rad(heading)
    return vector3(-math.sin(angle), math.cos(angle), 0.0)
end

local function wall(at, right)
    local up = vector3(0.0, 0.0, 6.0)
    local a, b = at - right * 6.0 - up, at + right * 6.0 - up
    local c, d = at + right * 6.0 + up, at - right * 6.0 + up
    for _, t in ipairs({ { a, b, c }, { a, c, d } }) do
        -- A polygon is only seen from one side, so it is drawn both ways round.
        DrawPoly(t[1], t[2], t[3], 0, 255, 0, 255)
        DrawPoly(t[3], t[2], t[1], 0, 255, 0, 255)
    end
end

local function undress(ped)
    ClearAllPedProps(ped)
    for _, i in ipairs({ 2, 3, 4, 6, 8, 11 }) do SetPedComponentVariation(ped, i, -1, 0, 0) end
    for _, i in ipairs({ 0, 1, 5, 7, 9, 10 }) do SetPedComponentVariation(ped, i, 0, 0, 0) end
end

--- Puts one thing on and waits until it has loaded.
local function wear(ped, kind, index, value, texture)
    local limit = GetGameTimer() + 2000
    if kind == 'c' then
        SetPedPreloadVariationData(ped, index, value, texture)
        while not HasPedPreloadVariationDataFinished(ped) and GetGameTimer() < limit do Wait(0) end
        SetPedComponentVariation(ped, index, value, texture, 0)
        ReleasePedPreloadVariationData(ped)
    else
        SetPedPreloadPropData(ped, index, value, texture)
        while not HasPedPreloadPropDataFinished(ped) and GetGameTimer() < limit do Wait(0) end
        SetPedPropIndex(ped, index, value, texture, true)
        ReleasePedPreloadPropData(ped)
    end
    Wait(0)
    while not HaveAllStreamingRequestsCompleted(ped) and GetGameTimer() < limit do Wait(0) end
end

--- Has the page take a picture. Returns whether there was anything on it.
local function shoot(key, done, total)
    -- The picture reaches the page a few frames later.
    Wait(60)
    answered = nil
    SendNUIMessage({ action = 'clothingShot', key = key, done = done, total = total })
    local limit = GetGameTimer() + 2000
    while answered ~= key and GetGameTimer() < limit do Wait(0) end
    return answered == key and seen
end

--- What to photograph: every item first, then their other textures, so that a run that is stopped is useful.
local function findJobs(sexes, peds, have)
    local first, rest, looked = {}, {}, 0
    for _, sex in ipairs(sexes) do
        local ped = peds[sex]
        for _, shot in ipairs(SHOTS) do
            local component, index = shot[1] == 'c', shot[2]
            local count = component and GetNumberOfPedDrawableVariations(ped, index) or GetNumberOfPedPropDrawableVariations(ped, index)
            for i = 0, count - 1 do
                -- The add-on and the number within it, which stay the same when other clothes are added.
                local addon = component and GetPedCollectionNameFromDrawable(ped, index, i) or not component and GetPedCollectionNameFromProp(ped, index, i) or ''
                local number = component and GetPedCollectionLocalIndexFromDrawable(ped, index, i) or not component and GetPedCollectionLocalIndexFromProp(ped, index, i) or i
                local textures = component and GetNumberOfPedTextureVariations(ped, index, i) or not component and GetNumberOfPedPropTextureVariations(ped, index, i) or 1
                for texture = 0, math.max(textures, 1) - 1 do
                    local key = ('%s_%s%d_%s_%d_%d'):format(sex, shot[1], index, addon:gsub('[^%w_]', '_'), number, texture)
                    if not have[key] then
                        local list = texture == 0 and first or rest
                        list[#list + 1] = { key = key, sex = sex, shot = shot, value = i, texture = texture }
                    end
                end
                looked = looked + 1
                if looked % 400 == 0 then Wait(0) end
            end
        end
    end
    table.move(rest, 1, #rest, #first + 1, first)
    return first
end

local function photograph(sexes, have)
    local spot = GetEntityCoords(PlayerPedId()) + vector3(0.0, 0.0, 120.0)
    local peds = {}
    for _, sex in ipairs(sexes) do
        local body = BODIES[sex]
        lib.requestModel(body.model, 10000)
        lib.requestAnimDict(body.pose, 10000)
        local ped = CreatePed(4, body.model, spot.x, spot.y, spot.z, 0.0, false, false)
        SetModelAsNoLongerNeeded(body.model)
        FreezeEntityPosition(ped, true)
        SetEntityInvincible(ped, true)
        SetEntityVisible(ped, false, false)
        SetBlockingOfNonTemporaryEvents(ped, true)
        SetPedCanPlayAmbientAnims(ped, false)
        SetPedHeadBlendData(ped, body.blend, body.blend, 0, 0, 0, 0, 0.5, 0.5, 0.0, false)
        undress(ped)
        -- Perfectly still, so that two pictures only differ by what is worn.
        TaskPlayAnim(ped, body.pose, 'idle', 8.0, -8.0, -1, 1, 0.0, false, false, false)
        Wait(200)
        SetEntityAnimSpeed(ped, body.pose, 'idle', 0.0)
        RemoveAnimDict(body.pose)
        peds[sex] = ped
    end
    local jobs = findJobs(sexes, peds, have)

    local cam = CreateCam('DEFAULT_SCRIPTED_CAMERA', true)
    SetCamFov(cam, FOV)
    RenderScriptCams(true, false, 0, true, true)
    FreezeEntityPosition(PlayerPedId(), true)

    local current
    CreateThread(function()
        local towards, right = ahead(0.0), ahead(90.0)
        while working do
            HideHudAndRadarThisFrame()
            if current then
                local shot, ped = current.shot, peds[current.sex]
                local at = GetEntityCoords(ped)
                local from = at + towards * (shot[4] / 2 / math.tan(math.rad(FOV / 2)) + 0.12)
                SetEntityHeading(ped, shot[5] + 0.0)
                SetCamCoord(cam, from.x, from.y, at.z + shot[3])
                SetCamRot(cam, 0.0, 0.0, 180.0, 2)
                local key, fill = at + towards * 2.0 + right * 1.2, at + towards * 1.6 - right * 1.6
                DrawLightWithRange(key.x, key.y, at.z + 1.0, 255, 255, 255, 5.0, 2.0)
                DrawLightWithRange(fill.x, fill.y, at.z + 0.2, 255, 255, 255, 5.0, 1.4)
                wall(at - towards * 1.4, right)
            end
            Wait(0)
        end
    end)

    local held, taken, since = 0, 0, 0
    for index, job in ipairs(jobs) do
        local ped, shot = peds[job.sex], job.shot
        -- The light changes during a long run, so the mannequin with nothing on is photographed again now and then.
        if not current or current.sex ~= job.sex or current.shot ~= shot or since >= 60 then
            for sex, other in pairs(peds) do SetEntityVisible(other, sex == job.sex, false) end
            current, since = job, 0
            undress(ped)
            Wait(200)
            shoot('nothing', index - 1, #jobs)
        end
        since = since + 1
        wear(ped, shot[1], shot[2], job.value, job.texture)
        local ok = shoot(job.key, index, #jobs)
        if not ok then
            -- Some items are empty. Others only needed longer to load.
            Wait(250)
            ok = shoot(job.key, index, #jobs)
        end
        if ok then taken = taken + 1 end

        held = IsControlPressed(0, 177) and held + 1 or 0
        if held >= 3 or IsEntityDead(PlayerPedId()) then break end
    end

    working = false
    SendNUIMessage({ action = 'clothingShot' })
    RenderScriptCams(false, false, 0, true, true)
    DestroyCam(cam, false)
    for _, ped in pairs(peds) do DeleteEntity(ped) end
    FreezeEntityPosition(PlayerPedId(), false)
    lib.notify({
        type = 'success',
        title = 'Clothing pictures',
        description = #jobs == 0 and 'Every item already has a picture.'
            or ('%d of %d taken. Everyone sees them the next time they open the editor.'):format(taken, #jobs),
        duration = 9000,
    })
end

RegisterCommand('clothingpictures', function(_, args)
    if working then return end
    TriggerServerEvent('vMenu:clothing:start', args[1], args[2] or args[1])
end, false)

RegisterNetEvent('vMenu:clothing:begin', function(sexes, pictures)
    if working then return end
    working = true
    local have = {}
    for _, key in ipairs(pictures) do have[key] = true end
    local ok, problem = pcall(photograph, sexes, have)
    if not ok then
        working = false
        RenderScriptCams(false, false, 0, true, true)
        FreezeEntityPosition(PlayerPedId(), false)
        SendNUIMessage({ action = 'clothingShot' })
        lib.print.error('Clothing pictures stopped:', problem)
    end
end)

RegisterNetEvent('vMenu:clothing:refused', function(message)
    lib.notify({ type = 'error', title = 'Clothing', description = message })
end)
