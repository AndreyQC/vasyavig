import {beforeEach, describe, expect, it, vi} from "vitest";
import {openPaths} from "./openPaths";
import {useFileStore} from "../store/fileStore";

// Моки по образцу agentStore.test.ts: i18n тянет gravity-ui (externalized,
// мимо stub-css), а full-list useTauriFS закрывает импорты fileStore.
// Реальные действия стора подменяются через setState — invoke не нужен.
vi.mock("../lib/i18n", () => ({
  default: {t: (key: string) => key},
}));

vi.mock("./useTauriFS", () => ({
  convertToMarkdown: vi.fn(),
  createDir: vi.fn(async () => {}),
  createFile: vi.fn(async () => {}),
  deletePath: vi.fn(async () => {}),
  getFileMetadata: vi.fn(),
  grantAssetScope: vi.fn(async () => {}),
  listDirectory: vi.fn(async () => []),
  openFileDialog: vi.fn(async () => null),
  openFolderDialog: vi.fn(async () => null),
  readFile: vi.fn(async () => ""),
  readFileLatin1: vi.fn(async () => ""),
  readFileTextAuto: vi.fn(async () => ""),
  renamePath: vi.fn(async () => {}),
  saveWorkspaceFileDialog: vi.fn(async () => null),
  unwatchFolder: vi.fn(async () => {}),
  watchFolder: vi.fn(async () => {}),
  writeFile: vi.fn(async () => {}),
}));

import {getFileMetadata} from "./useTauriFS";

const getFileMetadataMock = vi.mocked(getFileMetadata);

const openFileMock = vi.fn();
const addRootMock = vi.fn();
const setErrorMock = vi.fn();

describe("openPaths (drag-and-drop + «Открыть с помощью»)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useFileStore.setState({
      openFile: openFileMock,
      addRootInteractive: addRootMock,
      setError: setErrorMock,
    } as unknown as Partial<ReturnType<typeof useFileStore.getState>>);
  });

  it("папка → addRootInteractive", async () => {
    getFileMetadataMock.mockResolvedValue({isDir: true} as never);
    await openPaths(["C:\\repo"]);
    expect(addRootMock).toHaveBeenCalledWith("C:\\repo");
    expect(openFileMock).not.toHaveBeenCalled();
    expect(setErrorMock).not.toHaveBeenCalled();
  });

  it("файл → openFile", async () => {
    getFileMetadataMock.mockResolvedValue({isDir: false} as never);
    await openPaths(["C:\\repo\\note.md"]);
    expect(openFileMock).toHaveBeenCalledWith("C:\\repo\\note.md");
    expect(addRootMock).not.toHaveBeenCalled();
  });

  it("ошибка metadata → setError, остальные пути продолжаются", async () => {
    getFileMetadataMock
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValue({isDir: false} as never);
    await openPaths(["C:\\bad", "C:\\ok.md"]);
    expect(setErrorMock).toHaveBeenCalledTimes(1);
    expect(setErrorMock.mock.calls[0][0]).toContain("boom");
    expect(openFileMock).toHaveBeenCalledWith("C:\\ok.md");
  });

  it("список путей открывается в порядке следования", async () => {
    getFileMetadataMock.mockResolvedValue({isDir: false} as never);
    await openPaths(["C:\\a.md", "C:\\b.md", "C:\\c.md"]);
    expect(openFileMock.mock.calls.map((c) => c[0])).toEqual(["C:\\a.md", "C:\\b.md", "C:\\c.md"]);
  });
});
