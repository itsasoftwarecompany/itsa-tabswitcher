<p><img src="icons/icon120.png" alt="Itsa Tab Switcher icon" width="120" height="120"></p>

# Itsa Tab Switcher

Itsa Tab Switcher cycles the tabs of one Chrome window. It is meant for a NOC wall, a lobby or break room in a small office, or a single screen that shows still pictures, such as a simple menu. One computer, one window, no server.

The ? on Advanced options explains each section in the page. The ? at the upper right of the popup, and the ? at the right of the Advanced options title, open that longer explanation inside the extension. This file is the full version, including how to install it.

The popup, Advanced options, the help, the notes on the page, and the page opened from the title ? follow Chrome's language. That covers English, Spanish, French, Portuguese as used in Brazil and in Portugal, Italian, Romanian, German, German as used in Switzerland, Dutch, Swedish, Danish, Norwegian Bokmål, Greek, Serbian, Polish, Japanese, Korean, Indonesian, Simplified Chinese, Hindi, Vietnamese, Thai, and Swahili. In every other language the interface stays English. The name Itsa Tab Switcher does not change. The green ON badge stays as it is.

## Install

### From the Chrome Web Store

1. Open [Itsa Tab Switcher on the Chrome Web Store](https://chromewebstore.google.com/detail/itsa-tab-switcher/gebhbpbgdccdddbienkjjoclkjgigkfn).
2. Click **Add to Chrome**, then **Add extension**.
3. Pin Itsa Tab Switcher from the puzzle-piece menu.

Chrome keeps the extension up to date on its own.

Each computer needs its own install, and its own sign-in to the pages it shows. A setup file does not carry logins.

### From the files

Use this on a computer that does not use the Chrome Web Store.

1. Unzip `dist/itsa-tab-switcher-1.0.0.zip`. The folder must contain `manifest.json` at its top level.
2. Open `chrome://extensions`.
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose that folder.
5. Pin Itsa Tab Switcher from the puzzle-piece menu.

Leave that folder where it is. Chrome reads the extension from it. Moving or deleting the folder turns the extension off until you load it again. An extension loaded this way does not update itself. Load a newer release the same way to update it.

Each computer needs its own copy of the folder.

### Chromebox

To leave a Chromebox running a screen on its own, see [Set up a Chromebox](docs/HOWTO_CHROMEBOX.md).

## Start and stop

1. Click the Itsa Tab Switcher icon.
2. Set **Seconds**. The default is 10. The range is 1 to 3600.
3. Click **Start**. The popup closes. The icon shows a green **ON** badge, and Chrome cycles the tabs in that window.
4. Click **Stop** to end it.

Press Enter in the seconds field to start. Changing the number while it is running applies on the next countdown. Closing the window that is switching turns it off.

Move the mouse or press a key on a normal web page and switching pauses for 3 seconds. The upper right of the page says Paused. The lower right shows Previous, Next, Pause, and Play. Previous and Next jump one page, with no animation, and stay paused. Pause keeps this page up until Play, and its button turns red only then. Play resumes the full interval on the page that is up. With **Fullscreen on start** on, Play puts the window back into fullscreen if you left it. Further input starts those 3 seconds over, unless Pause was clicked. Chrome's own pages, such as the new tab page, cannot pause it.

**Resist mouse input**, in Advanced options, is for a screen people can reach. It takes about a second of steady movement before a pause, so a bump does nothing. A keypress still pauses at once.

If a page does not load, for example because the network is down, the screen skips it and shows the next one. It tries that page again after 30 seconds, then after 1, 2, and 5 minutes, and every 5 minutes after that, and brings the page back as soon as it loads. When the network returns, it tries again within a few seconds. A skipped page is marked in the list in Advanced options. Its name is grey, its icon is a broken link, and one red line says the page is broken and will be tried again on the next pass. If the page on screen is the only one that loaded, it stays up. A page that loads but shows a server error, such as a 500 page, counts as loaded, so it keeps its turn.

## The screen

These are in the popup, except where noted.

- **Keep display awake** stops the display from sleeping while switching is on, including while the screen is black for the hours. Chrome cannot turn a monitor off, and it cannot wake one that the computer has already put to sleep.
- **Fullscreen on start** makes the window fullscreen when you press Start, and when **Start on browser startup** starts it. If you leave fullscreen while the screen is paused, **Play** puts it back. It does not do this when Chrome merely restores a window that was already running.
- **Hide cursor** hides the pointer on the page while switching, until you move the mouse or press a key. It works only in a fullscreen window. The pointer can still show over the tab strip and address bar in a normal window.
- **Background color**, in the popup and under Switching in Advanced options, is the space behind a picture or video, and the gaps in Flip and Cube transitions, on a web page as well. The button shows the current color and opens 24 colors in four rows of six. Hovering a color, or moving to it with the keyboard, shows its name. Under those, a custom color can be chosen or typed as six digits, such as #3a7d8c. While that color is in use, its code shows beside Background color. Black is the default. A window and fullscreen use the same color. The circled ? in the popup says what the color is for.
- **Mute the window**, in Advanced options, mutes every tab in the switching window while switching is on. Stop unmutes the tabs this setting muted. A tab you muted yourself stays muted.
- Each web page and each video in **Tabs** has a sound button between the zoom and the ×. It mutes that page on its own. A picture has none, because it is silent. Mute the window shows every row that has a speaker as muted. Turning one row back on turns Mute the window off and leaves the other rows muted. This applies only while switching is running.
- Check **Set a zoom for each page** to show a zoom button on each web page. The button sets how big that page looks while switching is on. 100% leaves it at Chrome's own zoom. Another size zooms just that page, so two pages on the same site can differ, and Stop puts each page back. Unchecking the box leaves those sizes saved and uses Chrome's own zoom until you check it again. A picture or a video has no zoom button, because those are sized to fit the screen.
- **Start on browser startup**, in Advanced options, starts switching when Chrome opens, in the window that has focus. On a Chromebox that is the window Chrome restored. It applies the preset you last saved or loaded, then starts. With no preset, it starts with the settings already on this computer. Save the preset again after the screen is the way you want it. A later change that was not saved is replaced the next time Chrome opens.

**Transition** is the animation between tabs. **None** is an instant cut. **Random** picks from the checked effects. Each checked effect can play twice in a round, and a round ends once every checked effect has played once. The same effect does not play twice in a row when another choice is left. **Transition length** is 1 to 10 seconds, in steps of half a second. The default is 2. It is greyed out while None is selected.

With any transition except None, the tab you just left reloads in the background so it does not flash the end of the animation when it returns. The switch does not wait. A video reloads then too, and comes back on its first frame. With None, nothing reloads unless **Reload each tab after leaving it** is checked. A video does not reload when None is selected. Use that when a dashboard should refresh while it is off screen. The tab on screen is not reloaded.

Transitions are best for dashboards, images, video, and static web pages. A page that animates, or that looks different after it reloads, can flicker. A heavy web page with content that keeps changing can blink. Choose **None** for that kind of page. The ? beside Transition in Advanced options has a preview you can open. The ? beside Transition in the popup keeps Transition Preview open.

## Pages

**Advanced options**, the link under Start, opens in a new tab. The *Advanced Options* page is never included in the slideshow, so you can keep it open and change the settings when you need to. **Tabs** lists the web pages open in the window being switched, or in this window if switching has not been started.

Until you change the list, switching uses the first 60 tabs in the window and nothing is saved. Add, Remove, reorder, or a time saves the list. The first time an address is saved, choose **Allow**. The address is kept as the site and path only. The part after the question mark or the `#` is left off. It stays on this computer.

After that, switching uses only those pages, in that order. Closing a tab removes that page. Closing the window leaves the list, and the next start opens a saved page that is not already open. With a transition selected, a page opened then is shown for a moment so its picture can be taken, then the screen goes back to the page it was on. The next change onto that page animates. Drag the dots at the left of a row, select them and press the up or down arrow key, or double-click the number and type a new place. Double-click an address to change it. The row keeps its place, its time, its mute, and its zoom, and that tab opens the new address. The tabs in the browser move to match. A tab that is not on the list stays where it is. When the list is longer than 15, it shows 15 rows at a time. The page and its arrows sit on a line under the description, above the list, at the right. The number on a row stays its place in the whole list. The list holds 60 pages. If adding more would go past that, nothing from that add is put on the list, and a note says so.

A blank time uses Seconds. A number keeps that page up for a different time. A time change applies from the next switch. **Use every open tab** clears the list on screen and goes back to whatever is open. It does not delete presets. A line under that row says nothing is saved. Changing the list removes the line.

## Pictures

The picture button on the same bar as Add opens one file picker for pictures and videos. Choose one or more files. A picture is JPEG, PNG, GIF, or WebP, up to 30 MB. A video is MP4, MOV, or WebM, up to 1 minute, 400 MB, and 4K. Each file is its own row. A copy is kept in Chrome's storage on this computer, so it still shows after a restart. The original is not changed, and you can move or delete it afterwards. The list keeps the file name. Removing the row deletes the copy once no list or preset still names that file. Removing the extension deletes the copies. Neither deletes the original.

A picture larger than the window is scaled down until the whole picture fits. A smaller picture stays its own size, centered. A wide picture has bars above and below. A tall picture has bars on the sides. Those bars, and the space around a video, use **Background color**. Black is the default. Fullscreen and a normal window use the same rule.

Two files with the same name share one row. The one you picked last is the one that shows. Remove closes the tab. Replacing the original on disk does not change what is on screen. Choose the file again for the new copy to show. Every picture or video row has a picture button next to its ×. A picture has no sound button, so the picture button sits in that spot. On a video it sits between the sound button and the ×. It replaces that file, working or not. It takes any picture or video you choose, even under a different name, and puts it in that row's place. The list, the row's time, mute, and zoom, and any saved preset that named the old file, follow it.

On another computer, the name is on the list until you choose that file there. Chrome will not open a picture or a video from the name alone.

## Hours of operation

Off by default. Check **Only run during set hours**. Each day has its own switch and times. A short Saturday and a closed Sunday are two different days.

Outside those hours the screen fades to black and switching stops. The display stays awake, so it is lit when the hours begin. Move the mouse or press a key and the page comes back, so the machine can be worked on. Switching stays off. After 60 seconds with no input, the screen fades to black again. With Resist mouse input on, one bump is not enough to bring the page back. When the hours begin, every tab reloads, the screen fades up, and switching resumes.

An end time has to be later than the start. 12:00 AM is midnight. Ending a day there runs until midnight, and starting the next day there continues straight on. Both times at 12:00 AM means that whole day. 8:00 AM to 8:00 AM is not a window. The computer's clock sets the hours.

The hours do not swap one set of pages for another. They turn the whole screen black, or they leave it running.

## Presets

**Presets** saves every setting on the Advanced options page under a name: seconds, transition, the Random checklist, Display, Hours of operation, and the Tabs list with any times, per-page zoom, and per-row mute. It does not remember whether switching is on, or which window it runs in. Saving the same name replaces that preset. **Load** puts those settings back and opens any listed page that is not already open. If a picture or video is no longer on this computer, a dialog lists the file names. **Continue** loads the preset. Closing the dialog leaves things as they are. The row is marked, and the screen skips that file until you add it again, with the picture button on that row or the one next to *Add*. **Delete** removes the preset and leaves the current settings as they are.

The preset you last saved or loaded is the one Start on browser startup uses. Once a preset exists, the menu lists None above the names. Choose None and then Load to clear that choice. Deleting the remembered preset also clears it. Presets stay on this computer.

**Save to file** downloads that preset as a YAML file. Type a name first, or choose a saved preset. The file is named after it, for example `lobby-weekdays.yaml`. **Load from file** applies a file you choose, opens any listed page that is not already open, and adds the preset to the list under the name in the file. A preset with the same name is replaced. A preset with no name uses its file name. The preset is in the list after a power cut.

The extension does not send the file. Copy it to another computer yourself, then load it there. The picture and video files are not in the YAML. On that other computer, choose each file again. Page addresses are the site and path only. Logins do not travel. A file with page addresses asks you to choose Allow the first time.

The field-by-field format is in `INSTALL.md`. Four example files are in `samples/`: `noc-wall.yaml`, `lobby-weekdays.yaml`, `break-room-showcase.yaml`, and `hours-edge-cases.yaml`.

## Limitations

### Tabs

The list holds up to 60 tabs or pages. Pictures and videos count toward that 60. If adding more would go past 60, nothing from that add is put on the list. With no saved list, switching uses the first 60 tabs in the window. A time on a row can be from 1 second to 3600 seconds, which is one hour. Seconds for every page uses the same range.

### Images

A picture is a JPEG, PNG, GIF, or WebP file, up to 30 MB. A file that is larger, empty, or a different type is not added. Two files with the same name are one row.

### Video

A video is an MP4, MOV, or WebM file. It has to be 1 minute or shorter, 400 MB or smaller, and no larger than 4K. MKV and AVI are not accepted since Chrome cannot play them.

The seconds on a video row start at the length of the clip, rounded up to the next whole second, and never more than 60. You can lower that number. You cannot raise it past the length of the clip.

### Transitions

Transitions are best for dashboards, images, video, and static web pages. A heavy web page with content that keeps changing can blink. Choose **None** for that kind of page.

### Self healing

A page that does not load is skipped, and its row is marked. The screen tries that page again and shows it once it loads.

A picture or video is copied when you add it, and the screen keeps using that copy. Deleting the original while a show is running does not change the show. If the cached copy is missing, the slide is skipped and the row is marked. Use the picture button on that row, or the one next to *Add*, to restore a broken picture or video.

### When to upgrade

This extension runs one Chrome window on one computer. It does not manage a set of screens from one place, and it does not keep logs or send alerts. It fits a wall of dashboards, a lobby or break room, and a simple menu of pictures: the pages stay signed in on that machine, the pictures stay on that computer, and hours and a preset are enough for that one screen. Screens that need remote monitoring and logging, or centralized management, need a different tool.
