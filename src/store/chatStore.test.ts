// @vitest-environment jsdom
import {beforeEach, describe, expect, it, vi} from "vitest";
import {createToolBudget} from "../lib/agent/policy";

vi.mock("../lib/i18n", () => ({
  default: {t: (key: string) => key},
}));

vi.mock("../lib/agent/provider", () => ({
  runChat: vi.fn(),
  cancelChatRun: vi.fn(),
  createRunId: vi.fn(() => "chat-run-1"),
}));

vi.mock("../hooks/useTauriFS", () => ({
  convertToMarkdown: vi.fn(async () => {}),
  createDir: vi.fn(async () => {}),
  createFile: vi.fn(async () => {}),
  deletePath: vi.fn(async () => {}),
  getFileMetadata: vi.fn(async () => {
    throw new Error("missing");
  }),
  grantAssetScope: vi.fn(async () => {}),
  listDirectory: vi.fn(async () => []),
  openFileDialog: vi.fn(async () => null),
  openFolderDialog: vi.fn(async () => null),
  readFile: vi.fn(async () => ""),
  readFileLatin1: vi.fn(async () => ""),
  renamePath: vi.fn(async () => {}),
  saveEmailHtmlDialog: vi.fn(async () => null),
  saveFileDialog: vi.fn(async () => null),
  saveWorkspaceFileDialog: vi.fn(async () => null),
  unwatchFolder: vi.fn(async () => {}),
  validateCreateTarget: vi.fn(async () => ({absolutePath: "C:\\ws\\x.md"})),
  watchFolder: vi.fn(async () => {}),
  writeFile: vi.fn(async () => {}),
}));

const {useChatStore} = await import("./chatStore");
const {useAgentStore} = await import("./agentStore");
const {useConfigStore} = await import("./configStore");
const provider = await import("../lib/agent/provider");

const runChatMock = vi.mocked(provider.runChat);
const ULID_A = "01JG2S4H6K" + "A".repeat(16);
const ULID_UNKNOWN = "01JG2S4H6K" + "Z".repeat(16);

function setupModel(tools = true): void {
  useConfigStore.setState({
    selectedModel: "m1",
    models: {
      m1: {
        label: "M1",
        baseUrl: "http://127.0.0.1:1/v1",
        model: "test-model",
        apiKey: "",
        temperature: 0.1,
        maxTokens: 512,
        contextLimit: 8000,
        timeoutMs: 1000,
        capabilities: {streaming: true, jsonMode: false, tools},
        dataScope: "perimeter",
      },
    },
  });
  const config = structuredClone(useConfigStore.getState().config);
  config.app.assistant.masking.mode = "off";
  useConfigStore.setState({config});
}

function chatResult(text: string, extra: Record<string, unknown> = {}) {
  return {ok: true, text, cancelled: false, attempts: 1, streaming: false, jsonMode: false, ...extra};
}

beforeEach(() => {
  useChatStore.getState().clear();
  setupModel(true);
  useAgentStore.setState({
    proposals: [],
    toolCalls: [],
    budget: createToolBudget(),
    lastError: null,
  });
  runChatMock.mockReset();
  vi.mocked(provider.cancelChatRun).mockReset();
});

describe("chatStore: tool-loop и цитаты (VSV-REQ-00022)", () => {
  it("модель вызывает search_documents, получает результат и отвечает с источниками", async () => {
    const runTool = vi.fn(async () => ({
      ok: true,
      name: "search_documents",
      result: [
        {
          source: "registry",
          path: "docs/a.md",
          title: "Alpha",
          snippet: "needle",
          ulid: ULID_A,
        },
      ],
    }));
    useAgentStore.setState({runTool});
    runChatMock
      .mockResolvedValueOnce(
        chatResult("", {
          toolCalls: [
            {
              id: "call_1",
              type: "function",
              function: {name: "search_documents", arguments: '{"query":"needle"}'},
            },
          ],
        }) as never,
      )
      .mockResolvedValueOnce(
        chatResult(`Найдено в docs/a.md (harness-ulid:${ULID_A})`) as never,
      );

    const ok = await useChatStore.getState().send("найди needle");
    expect(ok).toBe(true);
    const state = useChatStore.getState();
    expect(runTool).toHaveBeenCalledWith(
      "search_documents",
      {query: "needle"},
      "read",
      {modelId: "m1"},
    );
    const assistant = state.messages.find((entry) => entry.role === "assistant");
    expect(assistant?.content).toContain("docs/a.md");
    expect(assistant?.sources).toEqual([
      expect.objectContaining({path: "docs/a.md", ulid: ULID_A}),
    ]);
    expect(assistant?.unconfirmedCitation).toBe(false);
    expect(assistant?.tools).toContain("search_documents");
    // второй вызов модели получил tool-сообщение с результатом инструмента
    const secondCall = runChatMock.mock.calls[1][0];
    expect(secondCall.messages.some((message) => message.role === "tool" && message.tool_call_id === "call_1")).toBe(true);
    expect(secondCall.tools?.some((tool) => tool.function.name === "search_documents")).toBe(true);
  });

  it("ссылка, не подтверждённая результатами инструментов, помечается", async () => {
    useAgentStore.setState({
      runTool: vi.fn(async () => ({
        ok: true,
        name: "search_documents",
        result: [{source: "registry", path: "docs/a.md", title: "Alpha", snippet: "", ulid: ULID_A}],
      })),
    });
    runChatMock
      .mockResolvedValueOnce(
        chatResult("", {
          toolCalls: [
            {id: "c1", type: "function", function: {name: "search_documents", arguments: '{"query":"x"}'}},
          ],
        }) as never,
      )
      .mockResolvedValueOnce(chatResult(`См. harness-ulid:${ULID_UNKNOWN}`) as never);
    await useChatStore.getState().send("вопрос");
    const assistant = useChatStore.getState().messages.find((entry) => entry.role === "assistant");
    expect(assistant?.unconfirmedCitation).toBe(true);
  });

  it("модель без capability tools — понятная ошибка, runChat не вызывается", async () => {
    setupModel(false);
    const ok = await useChatStore.getState().send("привет");
    expect(ok).toBe(false);
    expect(runChatMock).not.toHaveBeenCalled();
    expect(useChatStore.getState().notice?.key).toBe("assistant.chat.noTools");
    expect(useChatStore.getState().messages).toHaveLength(0);
  });

  it("отмена помечает ответ и показывает notice", async () => {
    runChatMock.mockResolvedValue(
      chatResult("", {ok: false, error: "Запрос отменён", cancelled: true}) as never,
    );
    await useChatStore.getState().send("вопрос");
    const assistant = useChatStore.getState().messages.find((entry) => entry.role === "assistant");
    expect(assistant?.cancelled).toBe(true);
    expect(useChatStore.getState().notice?.key).toBe("assistant.chat.cancelled");
  });

  it("ошибка модели показывается notice, чат остаётся доступным", async () => {
    runChatMock.mockResolvedValue(
      chatResult("", {ok: false, error: "HTTP 500", cancelled: false}) as never,
    );
    await useChatStore.getState().send("вопрос");
    expect(useChatStore.getState().notice).toMatchObject({
      key: "assistant.chat.error",
      params: {error: "HTTP 500"},
    });
    expect(useChatStore.getState().running).toBe(false);
  });

  it("clear очищает сессионную историю", async () => {
    runChatMock.mockResolvedValue(chatResult("ответ") as never);
    await useChatStore.getState().send("вопрос");
    expect(useChatStore.getState().messages.length).toBeGreaterThan(0);
    useChatStore.getState().clear();
    expect(useChatStore.getState().messages).toEqual([]);
  });
});

describe("chatStore: маскирование (preview) и периметр", () => {
  it("в режиме preview сначала показывает превью, модель не вызывается до подтверждения", async () => {
    setupModel(true);
    const config = structuredClone(useConfigStore.getState().config);
    config.app.assistant.masking.mode = "preview";
    useConfigStore.setState({config});
    runChatMock.mockResolvedValue(chatResult("готово") as never);

    const ok = await useChatStore.getState().send("почта user@example.com");
    expect(ok).toBe(true);
    expect(runChatMock).not.toHaveBeenCalled();
    const preview = useChatStore.getState().maskPreview;
    expect(preview?.entities).toBeGreaterThan(0);
    expect(preview?.maskedText).not.toContain("user@example.com");

    await useChatStore.getState().confirmMasked();
    expect(runChatMock).toHaveBeenCalledTimes(1);
    const sent = runChatMock.mock.calls[0][0].messages.find((message) => message.role === "user");
    expect(sent?.content).not.toContain("user@example.com");
    expect(sent?.content).toContain("[[VAS_");
    expect(useChatStore.getState().maskPreview).toBeNull();
  });

  it("отмена превью не вызывает модель", async () => {
    setupModel(true);
    const config = structuredClone(useConfigStore.getState().config);
    config.app.assistant.masking.mode = "preview";
    useConfigStore.setState({config});
    await useChatStore.getState().send("почта user@example.com");
    useChatStore.getState().cancelMasked();
    expect(runChatMock).not.toHaveBeenCalled();
    expect(useChatStore.getState().notice?.key).toBe("assistant.chat.maskCancelled");
  });
});
