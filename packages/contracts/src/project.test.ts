import { assert, it as effectIt } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { OrchestrationProjectShell } from "./orchestrationProject.ts";

import { ProjectFaviconPath, ProjectReadFileError, ReceivedProjectIcon } from "./project.ts";

describe("project RPC errors", () => {
  it("round-trips bounded missing-file suggestions without exposing the platform cause", () => {
    const decode = Schema.decodeUnknownSync(ProjectReadFileError);
    const error = new ProjectReadFileError({
      cwd: "/workspace",
      relativePath: "src/file.ts",
      failure: "file_not_found",
      resolvedPath: "/workspace/src/file.ts",
      candidates: ["repo/src/file.ts"],
      candidatesTruncated: false,
      cause: new Error("sensitive platform detail"),
    });
    const decoded = decode(JSON.parse(JSON.stringify(error)));
    expect(decoded.candidates).toEqual(["repo/src/file.ts"]);
    expect(decoded.candidatesTruncated).toBe(false);
    expect(decoded.message).not.toContain("sensitive platform detail");
  });
});

const decodeFaviconPath = Schema.decodeUnknownEffect(ProjectFaviconPath);

effectIt.effect("project favicon paths accept only supported image files", () =>
  Effect.gen(function* () {
    assert.strictEqual(yield* decodeFaviconPath("brand/icon.svg"), "brand/icon.svg");
    assert.strictEqual(
      yield* decodeFaviconPath("Resources/AppIcon.icns"),
      "Resources/AppIcon.icns",
    );
    assert.strictEqual((yield* Effect.exit(decodeFaviconPath(".env")))._tag, "Failure");
  }),
);
const decodeReceivedIcon = Schema.decodeUnknownEffect(ReceivedProjectIcon);
const decodeProjectShell = Schema.decodeUnknownEffect(OrchestrationProjectShell);

effectIt.effect("an icon kind from a newer server shows the default icon", () =>
  Effect.gen(function* () {
    assert.isNull(yield* decodeReceivedIcon({ kind: "image", url: "https://example.com/a.png" }));
    const shell = yield* decodeProjectShell({
      id: "project-1",
      title: "Project",
      workspaceRoot: "/tmp/project",
      defaultModelSelection: null,
      scripts: [],
      projectIcon: { kind: "image", url: "https://example.com/a.png" },
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    assert.isNull(shell.projectIcon);
    const broken = yield* Effect.exit(decodeReceivedIcon({ kind: "emoji" }));
    assert.strictEqual(broken._tag, "Failure");
  }),
);
