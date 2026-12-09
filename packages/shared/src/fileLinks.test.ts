import { describe, expect, it } from "vite-plus/test";
import {
  buildFileLinkParentSuffixByPath,
  fileLinkLabel,
  fileLinkRecovery,
  fileLinkLabelParts,
  parseFileUrlHref,
  splitFilePathPosition,
  resolveMarkdownLinkPath,
  resolvePathLinkTarget,
} from "./fileLinks.ts";

describe("fileLinkRecovery", () => {
  it("reopens only a unique candidate from a complete search", () => {
    expect(
      fileLinkRecovery(
        {
          failure: "file_not_found",
          candidates: ["repo/src/file.ts"],
          candidatesTruncated: false,
        },
        "src/file.ts",
      ).automaticPath,
    ).toBe("repo/src/file.ts");
  });

  it.each([
    { failure: "file_not_found", candidates: [], candidatesTruncated: false },
    {
      failure: "file_not_found",
      candidates: ["repo/file.ts", "worktree/file.ts"],
      candidatesTruncated: false,
    },
    { failure: "file_not_found", candidates: ["repo/file.ts"], candidatesTruncated: true },
    { failure: "file_not_found", candidates: ["repo/file.ts"] },
    { failure: "operation_failed", candidates: ["repo/file.ts"], candidatesTruncated: false },
    { failure: "binary_file", candidates: ["repo/file.ts"], candidatesTruncated: false },
    {},
    null,
  ])(
    "does not choose automatically with ambiguity, partial data, or another failure: %j",
    (error) => {
      expect(fileLinkRecovery(error, "file.ts").automaticPath).toBeNull();
    },
  );

  it.each([
    "/outside/file.ts",
    "C:\\outside\\file.ts",
    "~/file.ts",
    "~\\file.ts",
    "../file.ts",
    "repo/../file.ts",
    "./file.ts",
    "file.ts",
    "",
  ])("rejects unsafe or self-referencing candidate %s", (candidate) => {
    const recovery = fileLinkRecovery(
      {
        failure: "file_not_found",
        candidates: [candidate],
        candidatesTruncated: false,
      },
      "file.ts",
    );
    expect(recovery.candidates).toEqual([]);
    expect(recovery.automaticPath).toBeNull();
  });

  it("does not hide ambiguity by filtering or deduplicating bad server suggestions", () => {
    for (const candidates of [
      ["repo/file.ts", "../file.ts"],
      ["repo/file.ts", "repo/file.ts"],
    ]) {
      expect(
        fileLinkRecovery(
          {
            failure: "file_not_found",
            candidates,
            candidatesTruncated: false,
          },
          "file.ts",
        ).automaticPath,
      ).toBeNull();
    }
  });
});

describe("buildFileLinkParentSuffixByPath", () => {
  it.each([
    {
      paths: ["/repo/src/index.ts", "/repo/test/index.ts"],
      suffixes: [
        ["/repo/src/index.ts", "repo/src"],
        ["/repo/test/index.ts", "repo/test"],
      ],
    },
    {
      paths: ["/repo/a/src/index.ts", "/repo/b/src/index.ts"],
      suffixes: [
        ["/repo/a/src/index.ts", "a/src"],
        ["/repo/b/src/index.ts", "b/src"],
      ],
    },
  ])("preserves suffixes for $paths", ({ paths, suffixes }) => {
    expect([...buildFileLinkParentSuffixByPath(paths)]).toEqual(suffixes);
  });
});

describe("fileLinkLabelParts", () => {
  it.each([
    { file: { path: "/repo/src/app.ts" }, folder: undefined, parts: ["app.ts"] },
    { file: { path: "/repo/src/app.ts", line: 12 }, folder: "repo/src", parts: ["app.ts", "12"] },
    {
      file: { path: "/repo/L1.ts", line: 3, endLine: 40 },
      folder: undefined,
      parts: ["L1.ts", "3", "40"],
    },
    {
      file: { path: "/repo/a b.ts", line: 7, column: 9 },
      folder: undefined,
      parts: ["a b.ts", "7"],
    },
  ])("finds the name and lines in the label of $file", ({ file, folder, parts }) => {
    const label = fileLinkLabel(file, new Map(folder ? [[file.path, folder]] : []));
    expect(fileLinkLabelParts(label).map((part) => label.slice(part.start, part.end))).toEqual(
      parts,
    );
  });
});

describe("parseFileUrlHref", () => {
  it.each([
    [
      "file:///D:/Programme/t3code/OpenInPicker.tsx#L69",
      "D:/Programme/t3code/OpenInPicker.tsx",
      "#L69",
    ],
    ["file://localhost/home/me/notes.md", "/home/me/notes.md", ""],
  ])("parses %s", (href, path, hash, localHostname?: string) => {
    expect(parseFileUrlHref(href, localHostname)).toEqual({ path, hash });
  });
});

describe("splitFilePathPosition", () => {
  it.each([
    ["src/main.ts:12:5", "", { path: "src/main.ts", line: 12, column: 5 }],
    ["src/main.ts", "#L18C2", { path: "src/main.ts", line: 18, column: 2 }],
    ["src/main.ts:42-64", "", { path: "src/main.ts", line: 42, endLine: 64 }],
  ])("splits %s%s", (path, hash, expected) => {
    expect(splitFilePathPosition(path, hash)).toEqual(expected);
  });
});

describe("resolveMarkdownLinkPath", () => {
  it.each([
    ["../operations/a.md", "/repo/docs/internals", "/repo/docs/operations/a.md"],
    ["./a/./b/../c/", "/repo/docs/", "/repo/docs/a/c/"],
    [String.raw`..\..\b.ts`, String.raw`C:\repo\a`, String.raw`C:\b.ts`],
    ["../x.ts", String.raw`\\server\share\a`, String.raw`\\server\share\x.ts`],
  ])("collapses %s against %s", (path, baseDir, expected) => {
    expect(resolveMarkdownLinkPath(path, baseDir)).toBe(expected);
  });

  it.each([
    // Above the root there is no folder to name, and a share's host must not change.
    ["../../../b.ts", "/repo/a", "/repo/a/../../../b.ts"],
    ["../../x.ts", String.raw`\\server\share\a`, String.raw`\\server\share\a\..\..\x.ts`],
    // Collapsed, this would read as a network path, which Windows signs in to.
    [String.raw`../\evil\share\x.txt`, "/repo", String.raw`/repo/../\evil\share\x.txt`],
  ])("leaves %s against %s uncollapsed", (path, baseDir, expected) => {
    expect(resolveMarkdownLinkPath(path, baseDir)).toBe(expected);
  });

  // An absolute or home target is not joined to anything, so a symlinked `link/..` in it
  // still reaches the filesystem.
  it.each([
    "/tmp/artifacts/link/../only.txt",
    String.raw`C:\artifacts\link\..\only.txt`,
    "~/link/../only.txt",
  ])("returns %s as written", (path) => {
    expect(resolveMarkdownLinkPath(path, "/repo/docs")).toBe(path);
  });
});

describe("resolvePathLinkTarget", () => {
  // regression: #21199 Windows terminal file links resolve against a Windows cwd
  it.each([
    [
      String.raw`src\index.ts:12:7`,
      String.raw`C:\Users\Jane Doe\project`,
      String.raw`C:\Users\Jane Doe\project\src\index.ts:12:7`,
    ],
    ["src/index.ts:12", "/home/jane/project", "/home/jane/project/src/index.ts:12"],
    ["./reports/draft.md:2", "/home/jane/project", "/home/jane/project/reports/draft.md:2"],
    ["~/notes.md:3", "/root/project", "/root/notes.md:3"],
    ["~/notes.md:3", "/rootfs/project", "~/notes.md:3"],
    // A terminal path keeps `..`: through a symlinked `link` it names a file the text does not.
    ["link/../only.txt", "/workspace", "/workspace/link/../only.txt"],
  ])("resolves %s using the connected environment cwd %s", (path, cwd, expected) => {
    expect(resolvePathLinkTarget(path, cwd)).toBe(expected);
  });

  it("keeps Windows absolute paths with forward slashes unchanged", () => {
    expect(
      resolvePathLinkTarget("C:/Users/julius/project/src/main.ts:12", "C:\\Users\\julius\\project"),
    ).toBe("C:/Users/julius/project/src/main.ts:12");
  });

  // regression: #19627 Windows home paths match case-insensitively
  it.each([["C:\\users\\alice\\project", "C:\\users\\alice\\notes.md:3"]])(
    "resolves home paths against the Windows cwd %s",
    (cwd, expected) => {
      expect(resolvePathLinkTarget("~/notes.md:3", cwd)).toBe(expected);
    },
  );
});
