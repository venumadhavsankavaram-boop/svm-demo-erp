BIOMETRIC HELPER (office computer)

What it does: every 5 minutes it reads the new punches from the fingerprint device(s) and sends them to the ERP.
It only reads. It never clears or changes anything on the devices.

First time:
 1. Install Python (python.org/downloads). Tick "Add python.exe to PATH".
 2. In the ERP: Staff > Attendance > Biometric Sync > "Make the key". Copy the key.
 3. Open config.json in Notepad. Paste the key between the quotes after "apiKey". Save.
 4. Double-click TEST-NOW.bat. It must list the users and punches of each device. It sends nothing.
 5. Double-click RUN-NOW.bat once. It sends the punches. Check the ERP Biometric Sync tab.
 6. Double-click INSTALL-AUTO-RUN.bat so it runs by itself every 5 minutes.

Keep the computer on during school hours and connected to the same network as the devices.
The file bridge.log shows what happened each time.
