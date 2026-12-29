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

RegisterNUICallback('clothingLabel', function(data, cb)
    cb('ok')
    TriggerServerEvent('vMenu:clothing:label', data.key, data.name, data.tag)
end)

-- /clothingpictures [male|female] [redo] photographs every item of clothing on a ped of its own, high
-- above the player, in front of a green wall that the page removes. Staff only; the server checks.

local BODIES = {
    m = { model = `mp_m_freemode_01`, blend = 0, base = { [3] = 15, [4] = 61, [6] = 34, [8] = 15, [11] = 15 } },
    f = { model = `mp_f_freemode_01`, blend = 21, base = { [3] = 15, [4] = 17, [6] = 35, [8] = 14, [11] = 18 } },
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
local answered

RegisterNUICallback('clothingPicture', function(data, cb)
    cb('ok')
    TriggerServerEvent('vMenu:clothing:picture', data.key, data.image)
    answered = data.key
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

local function dress(ped, body)
    ClearAllPedProps(ped)
    for i = 0, 11 do SetPedComponentVariation(ped, i, body.base[i] or 0, 0, 0) end
end

local function photograph(sexes, have)
    local jobs = {}
    local spot = GetEntityCoords(PlayerPedId()) + vector3(0.0, 0.0, 120.0)
    local peds = {}
    for _, sex in ipairs(sexes) do
        local body = BODIES[sex]
        lib.requestModel(body.model, 10000)
        local ped = CreatePed(4, body.model, spot.x, spot.y, spot.z, 0.0, false, false)
        SetModelAsNoLongerNeeded(body.model)
        FreezeEntityPosition(ped, true)
        SetEntityInvincible(ped, true)
        SetEntityVisible(ped, false, false)
        SetBlockingOfNonTemporaryEvents(ped, true)
        SetPedHeadBlendData(ped, body.blend, body.blend, 0, 0, 0, 0, 0.5, 0.5, 0.0, false)
        peds[sex] = ped
        for _, shot in ipairs(SHOTS) do
            local count = shot[1] == 'c' and GetNumberOfPedDrawableVariations(ped, shot[2]) or GetNumberOfPedPropDrawableVariations(ped, shot[2])
            for i = 0, count - 1 do
                local key = ('%s_%s%d_%d'):format(sex, shot[1], shot[2], i)
                if not have[key] then jobs[#jobs + 1] = { key = key, sex = sex, shot = shot, value = i } end
            end
        end
    end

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

    local held, taken = 0, 0
    for index, job in ipairs(jobs) do
        local body, ped, shot = BODIES[job.sex], peds[job.sex], job.shot
        if not current or current.sex ~= job.sex then
            for sex, other in pairs(peds) do SetEntityVisible(other, sex == job.sex, false) end
        end
        current = job
        dress(ped, body)
        if shot[1] == 'c' then
            SetPedComponentVariation(ped, shot[2], job.value, 0, 0)
        else
            SetPedPropIndex(ped, shot[2], job.value, 0, true)
        end

        local limit = GetGameTimer() + 2000
        Wait(50)
        while not HaveAllStreamingRequestsCompleted(ped) and GetGameTimer() < limit do Wait(0) end
        Wait(60)
        answered = nil
        SendNUIMessage({ action = 'clothingShot', key = job.key, done = index, total = #jobs })
        limit = GetGameTimer() + 2000
        while answered ~= job.key and GetGameTimer() < limit do Wait(0) end
        if answered == job.key then taken = taken + 1 end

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
            or ('%d of %d taken. Restart vMenu so that everyone gets them.'):format(taken, #jobs),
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

-- The menu keeps its own pictures of clothes on every player's PC. This makes them again, after changing EUP files.
RegisterCommand('clothingrefresh', function()
    SendNUIMessage({ action = 'clothingForget' })
    lib.notify({ type = 'success', title = 'Clothing', description = 'The pictures of clothes will be made again.' })
end, false)

RegisterNetEvent('vMenu:clothing:refused', function(message)
    lib.notify({ type = 'error', title = 'Clothing', description = message })
end)
