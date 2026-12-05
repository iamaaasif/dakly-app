# Release gates

Deploy an image tag only after the commit has green CI and the images for that tag have passed the release scan. A rollback should use the recorded healthy tag.

- The static job runs formatting, build, lint, type checks, migration drift, production dependency audit and operations script checks.
- The unit, integration and browser jobs pass. The secret scan and PR rules checks also pass.
- The container scan builds the API, worker, web and migration images and scans each with Grype. A High or Critical match fails the job. A failed scan or an invalid report also fails the job. CI and Deploy attach one JSON report per image. Reports collected before a failure remain available on the failed run.
- An automatic staging deploy starts only after successful CI on a push to main. The Deploy workflow checks out that commit, then runs the same image scan before logging in to the registry and pushing images. If main advances, the workflow skips deployment of the older commit. Confirm the successful staging deployment before selecting that tag for production.

The production dependency gate runs `pnpm audit --prod --audit-level high`. Keep existing dependency overrides and release-age handling in `pnpm-workspace.yaml` when updating a dependency.

The image build uses the Alpine Node base in both stages, installs available OS updates and removes the unused npm CLI from the runtime stage. It installs the Bengali font used by rendered post images. The container scan uses the pinned Linux amd64 Grype release archive and checks its published SHA-256 digest. Run `node --test scripts/check-release-scan.test.mjs` to verify the gate without a Docker build. The synthetic High finding must be rejected. Run `bash scripts/build-and-scan-images.sh dakly-local "$(git rev-parse HEAD)"` to build and scan all four images locally. Pass a third argument with a directory path to keep the reports.

The scan ignores CVE-2026-38753, CVE-2026-38754 and CVE-2026-38755 in the Alpine `busybox`, `busybox-binsh` and `ssl_client` packages, as the owner approved on 5 Dec 2026. Alpine had no fixed busybox, and the font packages require it. Remove the exception from `scripts/build-and-scan-images.sh` as soon as a fixed busybox is published.

In the GitHub ruleset for `main`, add `container-scan` from GitHub Actions to the required status checks alongside the existing CI checks. Record any failed check and the commit that fixed it in the release PR.
