# Set up a Chromebox

Do this once on the machine, while a keyboard and mouse are still plugged in. Then leave it alone.

1. Sign in with a normal account. Do not use Guest. A Guest session forgets the extension, the presets, and the copies of the pictures when it ends.
2. Leave the account signed in. Do not use a session that wipes the profile on shutdown.
3. Turn off the lock screen, and turn off sign-out when idle. In Settings, under **Security and privacy**, open the lock screen settings and turn off locking when the device sleeps or sits idle. A Chromebox with no keyboard cannot get past a lock screen after a reboot. The exact label varies by Chrome OS version. The goal is that a restart returns to the signed-in desktop, not to a password prompt.
4. Keep the display on. In Settings, under **Device** and **Power**, set idle to keep the display on. The extension can keep the display awake while switching is on. It cannot wake a panel Chrome OS has already put to sleep.
5. Install the extension, as described in [Install](../README.md#install), and pin it.
6. Open the pages this screen should show, and sign in to each one on this machine.
7. Open Advanced options. Set the list, the times, the hours, and the display options. For a wall, turn on **Keep display awake**, **Fullscreen on start**, **Hide cursor**, and **Start on browser startup**. Turn on **Resist mouse input** if someone can reach the screen. Turn on **Mute the window** if a page has sound.
8. If the screen shows pictures or videos, choose each file on this Chromebox with the picture button. A file named in a setup from another computer is only a name until you do.
9. Save a preset. **Start on browser startup** uses the preset you last saved or loaded. If you change a setting after that, save the preset again.
10. Click **Start**. When the screen is cycling, unplug the keyboard and mouse.

Use one window. A touch screen will pause the rotation whenever someone touches it, so a wall does not need one.

A power cut on this setup should come back to the same account, the same preset, and the same pictures and videos, because the extension keeps its own copy of each one. Add the files again with the picture button if the extension was removed and installed again, or installed a second time as a different copy. Guest mode, and a profile that clears itself on shutdown, will not come back this way.
