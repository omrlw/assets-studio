# Code signing policy

**Open Canvas 2.4.0 is unsigned.** We are preparing to apply to SignPath Foundation for Windows code signing. The following attribution applies only to future releases explicitly marked as signed.

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## Windows releases

Download `OpenCanvasSetup.exe` from [GitHub Releases](https://github.com/omrlw/open-canvas/releases/latest). For a release marked as signed, check **Properties → Digital Signatures** on the installer. Select **SignPath Foundation**, open **Details** and check that Windows reports a valid signature. The installed `Open Canvas.exe` must also be signed. The included Node.js runtime retains its original upstream signature.

## Responsibilities

| Role | Maintainer |
| --- | --- |
| Committer and reviewer | [@omrlw](https://github.com/omrlw) |
| Signing approver | [@omrlw](https://github.com/omrlw) |

The maintainer reviews outside contributions, including changes to build scripts and workflows. All project members must use multi-factor authentication for GitHub and SignPath. Each signing request requires manual approval after checking its source commit, version and build. The [Windows workflow](.github/workflows/windows-signing.yml) accepts only this repository's launcher and installer for signing.

## Privacy

Open Canvas previews files on your computer. The server listens on the loopback interface. The app has no analytics or model connection. Project files, recent paths, browser preferences and optional local snapshots stay on the device. **Copy to AI** puts text on your clipboard. You choose what to paste and send to your agent.

External links and user-selected services such as [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) and [Ko-fi](https://ko-fi.com/privacy) have their own privacy policies. Signing happens during release preparation. Running Open Canvas does not contact SignPath.
