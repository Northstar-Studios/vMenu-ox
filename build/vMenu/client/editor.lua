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

-- /clothingpictures [male|female|test] [redo] photographs every texture of every item of clothing. A group of
-- mannequins stands high above the player, each wearing something else, before a wall that is blue for one
-- picture and red for the next. From the difference the page knows exactly what to cut out, even of thin cloth.
-- Their heads cannot be hidden. For masks and the like they get another skin for the second picture, which
-- tells them apart; for the rest the page compares with the mannequins wearing nothing.
-- Pictures that exist are skipped, so after adding clothes it only makes the new ones. `test` shows a few of
-- each kind without saving them. Staff only.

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

local FOV = 20.0
local SHAPE = 384 / 268     -- of a picture
local ROWS, PITCH = 2, 1.45 -- room between the rows, for long coats
local VIEW = PITCH + 1      -- how many pictures fit above each other in the view
local BRIGHT = 165          -- how bright the skin of a mannequin should be, 0 to 255
-- What is worn on the head and neck.
local ON_HEAD = { c1 = true, c2 = true, c7 = true, p0 = true, p1 = true, p2 = true }
local WALLS = { { 0, 0, 255 }, { 156, 0, 0 } } -- equally bright, so that the game does not adjust to them

local working = false
local wallNow = 1
local toDark -- set while the heads have to change between the two pictures
local shotAnswer
local sending, takenCount, empty = 0, 0, {}
local testing, waitingFor = false, 0

RegisterNUICallback('clothingWall', function(data, cb)
    cb('ok')
    if toDark then toDark() end
    wallNow = data.wall
end)

RegisterNUICallback('clothingShot', function(data, cb)
    cb('ok')
    shotAnswer = data
end)

RegisterNUICallback('clothingPictures', function(data, cb)
    cb('ok')
    waitingFor = waitingFor - 1
    local good = {}
    for _, item in ipairs(data.items) do
        if item.image then good[#good + 1] = item else empty[item.key] = true end
    end
    if testing then
        takenCount = takenCount + #good
    elseif #good > 0 then
        sending = sending + 1
        TriggerLatentServerEvent('vMenu:clothing:pictures', 4000000, good)
    end
end)

RegisterNetEvent('vMenu:clothing:kept', function(count)
    sending = math.max(0, sending - 1)
    takenCount = takenCount + count
end)

local function ahead(heading)
    local angle = math.rad(heading)
    return vector3(-math.sin(angle), math.cos(angle), 0.0)
end

local function drawWall(at, right)
    local colour = WALLS[wallNow]
    local up = vector3(0.0, 0.0, 9.0)
    local a, b = at - right * 14.0 - up, at + right * 14.0 - up
    local c, d = at + right * 14.0 + up, at - right * 14.0 + up
    for _, t in ipairs({ { a, b, c }, { a, c, d } }) do
        -- A polygon is only seen from one side, so it is drawn both ways round.
        DrawPoly(t[1], t[2], t[3], colour[1], colour[2], colour[3], 255)
        DrawPoly(t[3], t[2], t[1], colour[1], colour[2], colour[3], 255)
    end
end

local function undress(ped)
    ClearAllPedProps(ped)
    for _, i in ipairs({ 2, 3, 4, 6, 8, 11 }) do SetPedComponentVariation(ped, i, -1, 0, 0) end
    for _, i in ipairs({ 0, 1, 5, 7, 9, 10 }) do SetPedComponentVariation(ped, i, 0, 0, 0) end
end

--- Dresses a mannequin for each of these jobs, all at the same time, and waits until everything has loaded.
local function wear(peds, jobs, patience)
    local kind, index = jobs[1].shot[1], jobs[1].shot[2]
    local component = kind == 'c'
    local limit = GetGameTimer() + patience
    for i, job in ipairs(jobs) do
        if component then SetPedPreloadVariationData(peds[i], index, job.value, job.texture)
        else SetPedPreloadPropData(peds[i], index, job.value, job.texture) end
    end
    for i, job in ipairs(jobs) do
        local ped = peds[i]
        if component then
            while not HasPedPreloadVariationDataFinished(ped) and GetGameTimer() < limit do Wait(0) end
            SetPedComponentVariation(ped, index, job.value, job.texture, 0)
            ReleasePedPreloadVariationData(ped)
        else
            while not HasPedPreloadPropDataFinished(ped) and GetGameTimer() < limit do Wait(0) end
            SetPedPropIndex(ped, index, job.value, job.texture, true)
            ReleasePedPreloadPropData(ped)
        end
    end
    Wait(0)
    for i = 1, #jobs do
        while not HaveAllStreamingRequestsCompleted(peds[i]) and GetGameTimer() < limit do Wait(0) end
    end
    Wait(0)
end

--- Gives every mannequin a skin: one for all, or a list.
local function setSkin(peds, shape, skin)
    for i, ped in ipairs(peds) do
        local own = type(skin) == 'table' and (skin[i] or skin[1]) or skin
        SetPedHeadBlendData(ped, shape, shape, 0, own, own, 0, 0.5, 0.5, 0.0, false)
    end
end

local function waitForSkin(peds)
    local limit = GetGameTimer() + 2000
    Wait(0)
    for _, ped in ipairs(peds) do
        while not HasPedHeadBlendFinished(ped) and GetGameTimer() < limit do Wait(0) end
    end
    Wait(100)
end

--- Has the page take both pictures. Returns its answer, or nothing when it cannot see the game.
local function shoot(message)
    shotAnswer = nil
    wallNow = 1
    message.action = 'clothingShot'
    SendNUIMessage(message)
    local limit = GetGameTimer() + 9000
    while not shotAnswer and GetGameTimer() < limit do Wait(0) end
    return shotAnswer and shotAnswer.ok and shotAnswer or nil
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

--- A few of every kind, spread over the list.
local function fewOf(jobs, count)
    local kinds, few = {}, {}
    for _, job in ipairs(jobs) do
        if job.texture == 0 then
            kinds[job.shot] = kinds[job.shot] or {}
            table.insert(kinds[job.shot], job)
        end
    end
    for _, shot in ipairs(SHOTS) do
        local all = kinds[shot] or {}
        for i = 1, math.min(count, #all) do few[#few + 1] = all[math.floor((i - 0.5) * #all / math.min(count, #all)) + 1] end
    end
    return few
end

local function makePeds(sex, count, spot)
    local body, peds = BODIES[sex], {}
    lib.requestModel(body.model, 10000)
    lib.requestAnimDict(body.pose, 10000)
    for i = 1, count do
        local ped = CreatePed(4, body.model, spot.x, spot.y, spot.z, 0.0, false, false)
        FreezeEntityPosition(ped, true)
        SetEntityCollision(ped, false, false)
        SetEntityInvincible(ped, true)
        SetBlockingOfNonTemporaryEvents(ped, true)
        SetPedCanPlayAmbientAnims(ped, false)
        SetPedLodMultiplier(ped, 10.0)
        SetPedHeadBlendData(ped, body.blend, body.blend, 0, 0, 0, 0, 0.5, 0.5, 0.0, false)
        undress(ped)
        TaskPlayAnim(ped, body.pose, 'idle', 8.0, -8.0, -1, 1, 0.0, false, false, false)
        peds[i] = ped
    end
    SetModelAsNoLongerNeeded(body.model)
    Wait(300)
    -- Perfectly still, so that two pictures only differ by what is worn.
    for _, ped in ipairs(peds) do
        SetEntityAnimSpeed(ped, body.pose, 'idle', 0.0)
        SetEntityAnimCurrentTime(ped, body.pose, 'idle', 0.0)
    end
    RemoveAnimDict(body.pose)
    Wait(100)
    return peds
end

local function photograph(sexes, have, studio)
    local spot = GetEntityCoords(PlayerPedId()) + vector3(0.0, 0.0, 120.0)
    local towards, right = ahead(0.0), ahead(90.0)
    local aspect = GetAspectRatio(false)
    local columns = math.max(1, math.floor(VIEW * aspect / SHAPE + 0.02))
    local cells = {}
    for row = 1, ROWS do
        for column = 1, columns do
            cells[#cells + 1] = { x = (column - 0.5) / columns, y = 0.5 + (row - 1.5) * PITCH / VIEW, w = SHAPE / VIEW / aspect, h = 1 / VIEW, row = row }
        end
    end

    -- One of each to count the clothes with.
    local counters = {}
    for _, sex in ipairs(sexes) do counters[sex] = makePeds(sex, 1, spot - vector3(0.0, 0.0, 20.0))[1] end
    local jobs = findJobs(sexes, counters, have)
    for _, ped in pairs(counters) do DeleteEntity(ped) end
    if testing then jobs = fewOf(jobs, #cells) end

    TriggerEvent('vMenu:studio', true)
    studio.cam = CreateCam('DEFAULT_SCRIPTED_CAMERA', true)
    SetCamFov(studio.cam, FOV)
    RenderScriptCams(true, false, 0, true, true)
    FreezeEntityPosition(PlayerPedId(), true)
    Wait(1500) -- the sky

    local shown, back, light = nil, 5.0, 3.0
    CreateThread(function()
        while working do
            HideHudAndRadarThisFrame()
            HideHudComponentThisFrame(14) -- the crosshair
            SetRainLevel(0.0)
            if shown then
                -- Far lights, so that they fall the same on every mannequin.
                local middle = spot - towards * back
                local key, fill, rim = middle + towards * 9.0 + right * 6.0, middle + towards * 9.0 - right * 7.0, middle - towards * 4.0
                DrawLightWithRange(key.x, key.y, spot.z + 5.0, 255, 252, 246, 30.0, light)
                DrawLightWithRange(fill.x, fill.y, spot.z + 1.0, 246, 250, 255, 30.0, light * 0.55)
                DrawLightWithRange(rim.x, rim.y, spot.z + 7.0, 255, 255, 255, 30.0, light * 0.7)
                drawWall(middle - towards * 2.5, right)
            end
            Wait(0)
        end
    end)

    --- Puts the camera and everybody where this kind of clothing is seen best.
    local function arrange(shot)
        local tall = VIEW * shot[4]
        back = tall / 2 / math.tan(math.rad(FOV / 2))
        SetCamCoord(studio.cam, spot.x, spot.y, spot.z)
        SetCamRot(studio.cam, 0.0, 0.0, 180.0, 2)
        for i, cell in ipairs(cells) do
            -- The lower row stands further back: nobody's head is in front of somebody else's trousers.
            local depth = back + (cell.row - 1) * 0.3 * shot[4]
            local scale = depth / back
            local aside = (cell.x - 0.5) * aspect * tall * scale
            local at = spot - towards * depth + right * aside
            SetEntityCoordsNoOffset(studio.peds[i], at.x, at.y, spot.z + (0.5 - cell.y) * tall * scale - shot[3], false, false, false)
            SetEntityHeading(studio.peds[i], shot[5] - math.deg(math.atan(aside, depth)))
            undress(studio.peds[i])
        end
        shown = shot
        Wait(250)
    end

    local index, held, sex, again, since = 1, 0, nil, false, 0
    empty, sending, takenCount, waitingFor = {}, 0, 0, 0
    local total, blind = #jobs, false
    local shape, pale, dark = 0, 0, 0
    while index <= #jobs do
        local job = jobs[index]
        if job.sex ~= sex then
            for _, ped in ipairs(studio.peds or {}) do DeleteEntity(ped) end
            studio.peds = makePeds(job.sex, #cells, spot)
            sex, shown = job.sex, nil
            shape, toDark = BODIES[sex].blend, nil
            arrange({ 'p', 1, 0.68, 0.32, 0 })
            local function levels()
                local answer = shoot({ step = 'bare', cells = cells, done = index - 1, total = total })
                return answer and answer.levels
            end
            -- The lights are set by how bright a face is, once the lightest and the darkest skin are known.
            local lightest, darkest = 0, 255
            for from = 0, 23, #cells do
                local skins = {}
                for i = 1, #cells do skins[i] = math.min(from + i - 1, 45) end
                setSkin(studio.peds, shape, skins)
                waitForSkin(studio.peds)
                for i, level in ipairs(levels() or {}) do
                    if level > lightest then lightest, pale = level, skins[i] end
                    if level > 0 and level < darkest then darkest, dark = level, skins[i] end
                end
            end
            setSkin(studio.peds, shape, pale)
            waitForSkin(studio.peds)
            for _ = 1, 6 do
                local all = levels()
                local level = all and all[1] or 0
                if level <= 0 or math.abs(level - BRIGHT) < 6 then break end
                light = math.max(0.2, math.min(40.0, light * math.max(0.4, math.min(2.5, (BRIGHT / level) ^ 2.2))))
                Wait(150)
            end
            shown = nil
        end
        if shown ~= job.shot or since >= 40 then
            arrange(job.shot)
            since = 0
            local swapped = ON_HEAD[job.shot[1] .. job.shot[2]]
            toDark = swapped and function()
                setSkin(studio.peds, shape, dark)
                waitForSkin(studio.peds)
            end or nil
            setSkin(studio.peds, shape, pale)
            waitForSkin(studio.peds)
            if not shoot({ step = 'bare', cells = cells, done = index - 1, total = total }) then
                blind = true
                break
            end
        end
        since = since + 1
        -- While the clothes load.
        if toDark then setSkin(studio.peds, shape, pale) end

        local batch, keys = {}, {}
        while #batch < #cells and jobs[index] and jobs[index].sex == sex and jobs[index].shot == shown do
            batch[#batch + 1], keys[#keys + 1] = jobs[index], jobs[index].key
            index = index + 1
        end
        wear(studio.peds, batch, again and 6000 or 2500)
        if toDark then waitForSkin(studio.peds) end
        if again then Wait(400) end
        waitingFor = waitingFor + 1
        if not shoot({ step = 'worn', cells = cells, keys = keys, swapped = toDark ~= nil, done = again and total or index - 1, total = total, test = testing }) then
            blind = true
            break
        end

        -- Not too far ahead of the cutting out and the server.
        local limit = GetGameTimer() + 15000
        while (waitingFor > 2 or sending > 3) and GetGameTimer() < limit do Wait(0) end

        held = IsControlPressed(0, 177) and held + 1 or 0
        if held >= 3 or IsEntityDead(PlayerPedId()) then break end

        if index > #jobs and not again then
            -- Some items are empty. Others only needed longer to load, so those get a second chance.
            limit = GetGameTimer() + 10000
            while waitingFor > 0 and GetGameTimer() < limit do Wait(0) end
            again = true
            local missed = {}
            for _, one in ipairs(jobs) do if empty[one.key] then missed[#missed + 1] = one end end
            jobs, index, shown = missed, 1, nil
        end
    end

    local limit = GetGameTimer() + 20000
    while not blind and (waitingFor > 0 or sending > 0) and GetGameTimer() < limit do Wait(0) end
    if testing and not blind then
        SendNUIMessage({ action = 'clothingShot', step = 'look' })
        while IsControlPressed(0, 177) do Wait(0) end
        while not IsControlJustPressed(0, 177) and not IsEntityDead(PlayerPedId()) do Wait(0) end
    end
    return blind and 'The page could not see the game, so no pictures were taken.'
        or testing and ('%d test pictures. Nothing was saved.'):format(takenCount)
        or total == 0 and 'Every item already has a picture.'
        or ('%d of %d taken. Everyone sees them the next time they open the editor.'):format(takenCount, total), blind
end

RegisterCommand('clothingpictures', function(_, args)
    if working then return end
    TriggerServerEvent('vMenu:clothing:start', args[1], args[2] or args[1])
end, false)

RegisterNetEvent('vMenu:clothing:begin', function(sexes, pictures, test)
    if working then return end
    working, testing = true, test
    local have, studio = {}, {}
    for _, key in ipairs(pictures) do have[key] = true end
    local ok, result, blind = pcall(photograph, sexes, have, studio)

    working, toDark = false, nil
    SetRainLevel(-1.0)
    TriggerEvent('vMenu:studio', false)
    SendNUIMessage({ action = 'clothingShot', step = 'end' })
    RenderScriptCams(false, false, 0, true, true)
    if studio.cam then DestroyCam(studio.cam, false) end
    for _, ped in ipairs(studio.peds or {}) do DeleteEntity(ped) end
    FreezeEntityPosition(PlayerPedId(), false)
    if not ok then lib.print.error('Clothing pictures stopped:', result) end
    lib.notify({
        type = ok and not blind and 'success' or 'error',
        title = 'Clothing pictures',
        description = ok and result or 'Something went wrong. The F8 console says what.',
        duration = 9000,
    })
end)

RegisterNetEvent('vMenu:clothing:refused', function(message)
    lib.notify({ type = 'error', title = 'Clothing', description = message })
end)
