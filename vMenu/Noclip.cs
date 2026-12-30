using System;
using System.Collections.Generic;
using System.Threading.Tasks;

using CitizenFX.Core;

using MenuAPI;

using static CitizenFX.Core.Native.API;

using static vMenuShared.ConfigManager;
using static vMenuClient.CommonFunctions;

namespace vMenuClient
{
    public class NoClip : BaseScript
    {
        private static bool NoclipActive { get; set; } = false;
        private static int MovingSpeed { get; set; } = 0;
        private const string HINTS = "noclip";
        private static bool FollowCamMode { get; set; } = true;


        private readonly List<string> speeds = new()
        {
            "12.5%",
            "25%",
            "37.5%",
            "50%",
            "62.5%",
            "75%",
            "87.5%",
            "100%"
        };

        public NoClip()
        {
            Tick += NoClipHandler;
        }

        internal static void SetNoclipActive(bool active)
        {

            if (!CanDoInteraction("noclip"))
            {
                return;
            }

            NoclipActive = active;
            var actionData = new Dictionary<string, object>
            {
                ["enabled"] = NoclipActive
            };
            TriggerEvent("vMenu:Integrations:Action", "noclip", actionData);

            if (!active)
            {
                MenuNui.ClearHints(HINTS);
            }
        }

        internal static bool IsNoclipActive()
        {
            return NoclipActive;
        }

        private static KeyValuePair<int, string> Hint(Control control, string label) => new((int)control, label);

        private async Task NoClipHandler()
        {
            if (!NoclipActive) return;

            var mapping = GetSettingsString(Setting.vmenu_keymapping_id);
            // GTA knows the player's own binding by the hash of its command, with the top bit set.
            var toggleControl = GetHashKey($"vMenu:{(string.IsNullOrWhiteSpace(mapping) ? "Default" : mapping)}:NoClip") | int.MinValue;

            while (NoclipActive)
            {
                if (IsHudHidden() || Game.IsPaused)
                {
                    MenuNui.ClearHints(HINTS);
                }
                else
                {
                    var hints = new List<KeyValuePair<int, string>> { Hint(Control.MoveUpDown, "Move") };
                    if (!FollowCamMode) hints.Add(Hint(Control.MoveLeftRight, "Turn"));
                    hints.Add(Hint(Control.Cover, "Up"));
                    hints.Add(Hint(Control.MultiplayerInfo, "Down"));
                    hints.Add(Hint(Control.Sprint, $"Speed {speeds[MovingSpeed]}"));
                    hints.Add(Hint(Control.VehicleHeadlight, FollowCamMode ? "Unlock from camera" : "Follow camera"));
                    hints.Add(new KeyValuePair<int, string>(Game.CurrentInputMode == InputMode.GamePad ? (int)Control.PhoneCancel : toggleControl, "Exit noclip"));
                    MenuNui.SetHints(HINTS, hints.ToArray());
                }

                var noclipEntity = Game.PlayerPed.IsInVehicle() ? Game.PlayerPed.CurrentVehicle.Handle : Game.PlayerPed.Handle;

                FreezeEntityPosition(noclipEntity, true);
                SetEntityInvincible(noclipEntity, true);

                Vector3 newPos;
                Game.DisableControlThisFrame(0, Control.MoveUpOnly);
                Game.DisableControlThisFrame(0, Control.MoveUp);
                Game.DisableControlThisFrame(0, Control.MoveUpDown);
                Game.DisableControlThisFrame(0, Control.MoveDown);
                Game.DisableControlThisFrame(0, Control.MoveDownOnly);
                Game.DisableControlThisFrame(0, Control.MoveLeft);
                Game.DisableControlThisFrame(0, Control.MoveLeftOnly);
                Game.DisableControlThisFrame(0, Control.MoveLeftRight);
                Game.DisableControlThisFrame(0, Control.MoveRight);
                Game.DisableControlThisFrame(0, Control.MoveRightOnly);
                Game.DisableControlThisFrame(0, Control.Cover);
                Game.DisableControlThisFrame(0, Control.MultiplayerInfo);
                Game.DisableControlThisFrame(0, Control.VehicleHeadlight);
                if (Game.PlayerPed.IsInVehicle())
                {
                    Game.DisableControlThisFrame(0, Control.VehicleRadioWheel);
                }

                var yoff = 0.0f;
                var zoff = 0.0f;

                if (Game.CurrentInputMode == InputMode.MouseAndKeyboard && UpdateOnscreenKeyboard() != 0 && !Game.IsPaused)
                {
                    if (Game.IsControlJustPressed(0, Control.Sprint))
                    {
                        MovingSpeed++;
                        if (MovingSpeed == speeds.Count)
                        {
                            MovingSpeed = 0;
                        }
                    }

                    if (Game.IsDisabledControlPressed(0, Control.MoveUpOnly))
                    {
                        yoff = 0.5f;
                    }
                    if (Game.IsDisabledControlPressed(0, Control.MoveDownOnly))
                    {
                        yoff = -0.5f;
                    }
                    if (!FollowCamMode && Game.IsDisabledControlPressed(0, Control.MoveLeftOnly))
                    {
                        SetEntityHeading(Game.PlayerPed.Handle, GetEntityHeading(Game.PlayerPed.Handle) + 3f);
                    }
                    if (!FollowCamMode && Game.IsDisabledControlPressed(0, Control.MoveRightOnly))
                    {
                        SetEntityHeading(Game.PlayerPed.Handle, GetEntityHeading(Game.PlayerPed.Handle) - 3f);
                    }
                    if (Game.IsDisabledControlPressed(0, Control.Cover))
                    {
                        zoff = 0.21f;
                    }
                    if (Game.IsDisabledControlPressed(0, Control.MultiplayerInfo))
                    {
                        zoff = -0.21f;
                    }
                    if (Game.IsDisabledControlJustPressed(0, Control.VehicleHeadlight))
                    {
                        FollowCamMode = !FollowCamMode;
                    }
                }
                // The left stick moves, faster the further it goes. The D-pad and the face buttons are the menu's while one is open.
                else if (Game.CurrentInputMode == InputMode.GamePad && UpdateOnscreenKeyboard() != 0 && !Game.IsPaused && !IsNuiFocused())
                {
                    var forward = -GetDisabledControlNormal(0, (int)Control.MoveUpDown);
                    var side = GetDisabledControlNormal(0, (int)Control.MoveLeftRight);
                    if (Math.Abs(forward) > 0.15f)
                    {
                        yoff = forward * 0.5f;
                    }
                    if (!FollowCamMode && Math.Abs(side) > 0.15f)
                    {
                        SetEntityHeading(Game.PlayerPed.Handle, GetEntityHeading(Game.PlayerPed.Handle) - side * 3f);
                    }
                    if (Game.IsDisabledControlPressed(0, Control.Cover))
                    {
                        zoff = 0.21f;
                    }
                    if (!MenuController.IsAnyMenuOpen())
                    {
                        // GTA's own actions on B, A and D-pad down.
                        Game.DisableControlThisFrame(0, Control.PhoneCancel);
                        Game.DisableControlThisFrame(0, Control.Reload);
                        Game.DisableControlThisFrame(0, Control.MeleeAttackLight);
                        Game.DisableControlThisFrame(0, Control.VehicleCinCam);
                        Game.DisableControlThisFrame(0, Control.CharacterWheel);
                        Game.DisableControlThisFrame(0, Control.Sprint);
                        if (Game.IsDisabledControlPressed(0, Control.MultiplayerInfo))
                        {
                            zoff = -0.21f;
                        }
                        if (Game.IsDisabledControlJustPressed(0, Control.Sprint))
                        {
                            MovingSpeed = (MovingSpeed + 1) % speeds.Count;
                        }
                        if (Game.IsDisabledControlJustPressed(0, Control.VehicleHeadlight))
                        {
                            FollowCamMode = !FollowCamMode;
                        }
                        if (Game.IsDisabledControlJustPressed(0, Control.PhoneCancel))
                        {
                            MainMenu.NoClipEnabled = false;
                        }
                    }
                }
                float moveSpeed = MovingSpeed;
                if (MovingSpeed > speeds.Count / 2)
                {
                    moveSpeed *= 1.8f;
                }
                moveSpeed = moveSpeed / (1f / GetFrameTime()) * 60;
                newPos = GetOffsetFromEntityInWorldCoords(noclipEntity, 0f, yoff * (moveSpeed + 0.3f), zoff * (moveSpeed + 0.3f));

                var heading = GetEntityHeading(noclipEntity);
                SetEntityVelocity(noclipEntity, 0f, 0f, 0f);
                SetEntityRotation(noclipEntity, 0f, 0f, 0f, 0, false);
                SetEntityHeading(noclipEntity, FollowCamMode ? GetGameplayCamRelativeHeading() : heading);
                SetEntityCollision(noclipEntity, false, false);
                SetEntityCoordsNoOffset(noclipEntity, newPos.X, newPos.Y, newPos.Z, true, true, true);

                SetEntityVisible(noclipEntity, false, false);
                SetLocalPlayerVisibleLocally(true);
                SetEntityAlpha(noclipEntity, (int)(255 * 0.2), 0);

                SetEveryoneIgnorePlayer(Game.PlayerPed.Handle, true);
                SetPoliceIgnorePlayer(Game.PlayerPed.Handle, true);

                // After the next game tick, reset the entity properties.
                await Delay(0);
                FreezeEntityPosition(noclipEntity, false);
                SetEntityInvincible(noclipEntity, false);
                SetEntityCollision(noclipEntity, true, true);

                // If the player is not set as invisible by PlayerOptions or if the noclip entity is not the player ped, reset the visibility
                if (MainMenu.PlayerOptionsMenu == null || !MainMenu.PlayerOptionsMenu.PlayerInvisible || (MainMenu.PlayerOptionsMenu.PlayerInvisible && noclipEntity == Game.PlayerPed.Handle))
                {
                    SetEntityVisible(noclipEntity, true, false);
                    SetLocalPlayerVisibleLocally(true);
                }

                // Always reset the alpha.
                ResetEntityAlpha(noclipEntity);

                SetEveryoneIgnorePlayer(Game.PlayerPed.Handle, false);
                SetPoliceIgnorePlayer(Game.PlayerPed.Handle, false);
            }

            await Task.FromResult(0);
        }
    }
}
