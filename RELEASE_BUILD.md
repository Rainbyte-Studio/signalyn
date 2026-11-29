# Signalyn production release build

This recipe is for the Cloud Run web service. The existing migration Dockerfile
and Cloud Build file package a different entrypoint and remain independent.
Approval to review this recipe does not trigger a build, publish, or deployment.

- Select the exact approved GitHub main commit after the workspace, startup
  safety, and recipe changes land. Use Linux amd64 and the pinned Node.js
  image in Dockerfile.release. The release uses package-lock.json and the npm
  bundled with the pinned base.
- The pre-build gate is required. From a trusted checkout of the reviewed
  release tooling, run the following before any builder receives the archive.
  Use the full commit SHA and a new output path outside the repository.

  ```sh
  node scripts/release-context.mjs stage "$SOURCE_SHA" /secure/staging/context.tar
  node scripts/release-context.mjs verify "$SOURCE_SHA" /secure/staging/context.tar
  ```

  Save the sanitized JSON audit, including the SHA-256 and enumerated files.
  Stop on any failure. In the approved build job, use these same verified tar
  bytes as the sole input context (Docker context stdin), select
  `-f Dockerfile.release`, and pass the audit's `source` and
  `sourceCommitTimestamp` as `SOURCE_SHA` and `SOURCE_COMMIT_TIMESTAMP`.
  Keep the archive private and unchanged between verification and submission.
  Direct working-directory builds are outside this release workflow.
- The Git tree and tar entries are independently checked against exact paths.
  For a newly required source file, review and add its exact path to
  Dockerfile.release.dockerignore along with its importing code. Never
  substitute a source-directory wildcard. Run the gate tests with
  `node --test scripts/release-context.test.mjs`.

- The frontend stage produces dist/index.html, static assets, and the release
  manifest. The server runs the selected TypeScript source with the locked tsx
  dependency. The Cloud Run container port must be 8080. There is no alternate
  server entrypoint. Before publishing, smoke-test the final runtime image on an
  isolated network with mocked or emulator dependencies.
- The build context excludes .env files, historical runtime data, and AI Studio
  attachments. The tracked Firebase web configuration is public browser
  configuration. The gate checks the configuration fields and their formats. Independently verify that its API identifier is restricted to the expected
  Firebase uses and that no privileged credential appears in the archive,
  image layers, or output. Supply Gemini and other privileged credentials only
  at runtime. Legacy admin operations requiring .data inputs need explicitly
  staged inputs before use.
- Use a release-only Artifact Registry repository or namespace in us-west1.
  Publish under an immutable commit/release tag and record the resolved digest.
  Use the approved builder's artifact publishing integration for provenance.
  Record source SHA, base digest, lockfile hash, builder details, runtime
  command and image digest. Preserve all serving and rollback digests through
  the approved retention window. Test cleanup rules in dry-run mode first.
- Deploy only by digest with zero traffic initially. Retain the previous
  revision, its image and runtime secret-version references. After separately
  approved health, authentication, and acceptance checks, move traffic in
  controlled increments. Roll back by explicitly routing all traffic to the
  previous known-good revision and validating the published URL and logs.
  Roll back any approved data changes independently.

Pinned inputs and recorded provenance make builds traceable and repeatable.
Byte-for-byte reproducibility requires two independent builds with matching
image digests and has not been established.

## Foundation verification, 29 November 2026

The audited main revision was `a87b035dfde875a8d8daca16ec243b54aabfe8f5`.
Its release context was rejected because the exact allowlist omitted 20 tracked
source files. The allowlist now names those files individually. Both the stage
and verify commands accepted a local Git snapshot of the updated release inputs.

The lockfile had drifted from the manifest. It omitted Cheerio and Vitest and
still locked esbuild to 0.25.12. On Windows with Node.js 22.23.5 and npm 10.9.9,
a repeated lockfile-only install produced the same SHA-256. From the verified
archive, the frontend clean install, production frontend build, and manifest
SHA check passed. A separate production-only install and
`node --import tsx -e 'void 0'` passed as well.

The pinned Linux amd64 image build and isolated runtime smoke test still require
a Docker-capable Linux environment. The Windows checks establish Node and
dependency compatibility on that host. The repository-wide TypeScript check
also remains a separate outstanding gate. It failed on the audited baseline
with the repaired dependency set and still failed at the end of Phase 2.

## Linux amd64 verification for Phase 2.1

The repository-wide TypeScript check passes on Node.js 22.23.5 with the
repaired lockfile. Linux container validation remains pending. Run the
following on a Docker-capable Linux amd64 host from a trusted checkout
of the approved candidate. Keep this verification local and use an empty
credential environment. The shell must have Node.js, Git, jq, and Docker.

```sh
set -eu
test "$(uname -m)" = x86_64
test "$(node --version)" = v22.23.5
source_sha="$(git rev-parse HEAD)"
scratch="$(mktemp -d)"
archive="$scratch/context.tar"
node scripts/release-context.mjs stage "$source_sha" "$archive" > "$scratch/stage.json"
node scripts/release-context.mjs verify "$source_sha" "$archive" > "$scratch/verify.json"
source_timestamp="$(jq -er '.sourceCommitTimestamp' "$scratch/stage.json")"
image="signalyn-release-local:$source_sha"

docker build --platform linux/amd64 --file Dockerfile.release \
  --build-arg "SOURCE_SHA=$source_sha" \
  --build-arg "SOURCE_COMMIT_TIMESTAMP=$source_timestamp" \
  --tag "$image" - < "$archive"
test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" = linux/amd64
test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" = "$source_sha"

container="$(docker run --detach --network none "$image")"
trap 'docker rm -f "$container" >/dev/null' EXIT
docker exec "$container" node -e '
(async () => {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const response = await fetch("http://127.0.0.1:8080/api/health", { signal: AbortSignal.timeout(1000) });
      if (response.ok && (await response.json()).status === "ok") return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  process.exitCode = 1;
})()'
docker exec "$container" node -e '
const manifest = require("./dist/release-metadata.json");
if (manifest.commitSha !== process.argv[1] || manifest.buildTimestamp !== process.argv[2]) process.exit(1);
' "$source_sha" "$source_timestamp"
docker logs "$container" > "$scratch/startup.log" 2>&1
```

The build runs both clean-install stages and exercises the Linux-native
frontend toolchain. The container smoke test uses the production entry
point with no network or credentials. Pair this smoke test with
`productionStartupReadOnly.test.ts` using its in-memory Firestore fixtures
and with `p2324SchedulerSafetyGate.test.ts` using its mocked interval. The
fixture assertions verify that startup does not invoke writes, catalog
seeding, or inference. Review the local startup log for unexpected work
before accepting the image. No container startup or smoke test requires
production credentials.
