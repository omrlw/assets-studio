# Windows release signing

[Public policy](../../CODE_SIGNING.md) · [Workflow](../workflows/windows-signing.yml) · [Run on GitHub](https://github.com/omrlw/open-canvas/actions/workflows/windows-signing.yml)

## Before enrollment

Run **Windows signing → Run workflow** on `main`. Manual runs only test the build. They need no signing credentials and never submit a request. GitHub keeps the two unsigned inputs as temporary workflow artifacts for inspection.

Read the [Foundation terms](https://signpath.org/terms) and verify MFA on the maintainer's account. Use the [application form](https://signpath.org/apply) with the public repository, download page, policy and a successful Windows build. Describe actual adoption separately from build verification.

## Once approved

1. Enable MFA in SignPath. Link [GitHub.com as a trusted build system](https://docs.signpath.io/trusted-build-systems/github) to this repository. Grant the SignPath GitHub App access only to this repository if required for audit verification.
2. Create two [artifact configurations](https://docs.signpath.io/artifact-configuration/syntax) with the exact slugs `windows-launcher` and `windows-installer`. Use [windows-launcher.xml](windows-launcher.xml) and [windows-installer.xml](windows-installer.xml). Each expects one file inside the ZIP created by GitHub Actions. The required `version` parameter is the four-part Windows version derived from `package.json`.
3. Require manual approval on the release signing policy. Limit submissions to GitHub-hosted builds of this repository and workflow for release tags. Restrict release tag creation and changes to trusted maintainers. Configure the maintainer as approver and issue a separate submit-only token for the workflow.
4. Under **Settings → Secrets and variables → Actions**, create the repository secret `SIGNPATH_API_TOKEN`. Set repository variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG` and `SIGNPATH_SIGNING_POLICY_SLUG` from the SignPath policy page. Check that the certificate's publisher matches [verify.ps1](verify.ps1). Set `SIGNPATH_ENABLED` to `true` last. Remove it to pause automatic requests.

## For each release

1. Check the tests and review the release commit on `main`. Push a new tag matching `v` plus the numeric version in `package.json`. The workflow checks ancestry, version and the existing Node.js signature.
2. Review and approve the **launcher** request in SignPath. The workflow validates the publisher and timestamp, then embeds the signed launcher in the installer. Node.js is never submitted for re-signing.
3. Review and approve the **installer** request for that same version and commit. Each request waits up to 30 minutes. Rejection, timeout or verification failure stops the job.
4. After a successful run, download the `signed-windows-x64` artifact and extract `OpenCanvasSetup.exe`. Check **Digital Signatures**. The workflow has read-only repository permissions and cannot publish a release. Attach only the verified installer for Windows. Set its release label to **OpenCanvas-windows-x64-setup.exe** and keep the filename `OpenCanvasSetup.exe` for existing download links.

Copy the [release template](../release-template.md) and replace `TAG` and `PREVIOUS` with the two version tags. Attach only the five downloads in the table. GitHub lists source archives and SHA-256 digests automatically. Keep the internal ZIP, npm tarball and checksum list out of release attachments. Change the signing status only after verifying the published file.
