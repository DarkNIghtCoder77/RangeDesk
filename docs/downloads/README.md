# Install RangeDesk for Windows

[RangeDesk 0.1.12](https://github.com/DarkNIghtCoder77/RangeDesk/releases/tag/v0.1.12) runs on 64-bit Windows 10 and 11 with the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Most Windows PCs already have the runtime. Both desktop downloads include the browser helper, Chrome extension, video tools and illustrated setup guide.

| Download | Choose this if… | How to start |
| --- | --- | --- |
| [Windows installer · 46.0 MiB](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.12/RangeDesk-0.1.12-windows-x64-unsigned-setup.exe) | You want a Start menu shortcut and a normal installation. | Verify the file, close any running copy of RangeDesk and run the installer. Open RangeDesk from Start. |
| [Portable ZIP · 61.0 MiB](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.12/RangeDesk-0.1.12-windows-x64-portable.zip) | You want to choose the application folder yourself. | Right-click the ZIP, choose **Extract All** and launch `rangedesk.exe` from the extracted folder. Keep the whole folder together. |
| [Chrome extension · 27.4 KiB](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.12/RangeDesk-0.1.12-chrome-extension.zip) | You need a separate copy of the extension for an existing desktop installation. | Extract the ZIP to a permanent folder. Follow the steps below to connect it. |

The portable edition still uses your Windows user profile for settings, history and browser registration. To update it, exit the app first, extract the new version to a clean folder and reconnect the browser if the path changed.

## Verify a download

These Windows builds are unsigned. Windows may show an unknown publisher warning. Open [SHA256SUMS.txt](https://github.com/DarkNIghtCoder77/RangeDesk/releases/download/v0.1.12/SHA256SUMS.txt) and compare the entire hash against the one calculated by PowerShell. For the installer saved in your default Downloads folder, run the following command.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath "$HOME\Downloads\RangeDesk-0.1.12-windows-x64-unsigned-setup.exe"
```

For either ZIP, use its filename in the same command. Letter case does not matter. If the values differ, stop and download a fresh copy from the [official release](https://github.com/DarkNIghtCoder77/RangeDesk/releases/tag/v0.1.12). A checksum checks that the file matches the release. The Windows binaries have no digital publisher signature.

## Connect Chrome

1. Open RangeDesk and select **Add to Chrome**. This registers the native helper and copies the bundled extension folder path.
2. In Chrome, open `chrome://extensions`, enable **Developer mode** and click **Load unpacked**.
3. Paste the copied path and choose **Select Folder**. For a separately downloaded extension, choose the extracted folder containing `manifest.json` instead. Load only one copy.
4. Confirm the RangeDesk switch is on and refresh any open pages where you want download controls.

[See the setup screenshots and permissions](../browser-setup.md#chrome)

## Troubleshooting

- **The app cannot find a component.** Extract the whole ZIP before launching the app. If the window remains blank, check that WebView2 is installed.
- **The browser cannot reach RangeDesk.** Open the desktop app and repeat **Add to Chrome**. In Chrome’s extension manager, use the reload button on the RangeDesk card and refresh the website.
- **The download contains project files.** GitHub's **Code → Download ZIP** and the automatically generated **Source code** archives are for developers. Choose a Windows download in the table above.

[User guide](../using-rangedesk.md) · [Privacy](../privacy.md) · [Security](../../SECURITY.md) · [Build from source](../build.md)
