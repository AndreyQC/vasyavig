import {describe, expect, it} from "vitest";
import {
  parseConfig,
  resolveRuntimeModels,
  type LlmRequestConfig,
  type RuntimeLlmModel,
} from "./config";
import {
  buildAnthropicBody,
  runChat,
  type ChatToolDefinition,
  type ChatTransport,
  type ChatTransportRequest,
} from "./provider";

const REQUEST_CONFIG: LlmRequestConfig = {timeoutMs: 5000, retries: 0, retryBackoffMs: 1};

const TOOLS: ChatToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "search_documents",
      description: "search",
      parameters: {type: "object", properties: {query: {type: "string"}}, required: ["query"]},
    },
  },
];

function anthropicModel(overrides: Partial<RuntimeLlmModel> = {}): RuntimeLlmModel {
  return {
    label: "Zen Go",
    baseUrl: "https://opencode.ai/inference/go/anthropic/v1",
    model: "deepseek-v4.1-flash",
    apiKey: "crypto__TEST__token",
    temperature: 0.2,
    maxTokens: 2048,
    contextLimit: 128000,
    timeoutMs: 5000,
    capabilities: {streaming: true, jsonMode: false, tools: true},
    dataScope: "external",
    apiFormat: "anthropic_messages",
    auth: "bearer",
    anthropicVersion: "2023-06-01",
    headers: {"x-opencode-session": "ses-1"},
    ...overrides,
  };
}

function captureTransport(chunks: string[]): {transport: ChatTransport; requests: ChatTransportRequest[]} {
  const requests: ChatTransportRequest[] = [];
  const encoder = new TextEncoder();
  return {
    requests,
    transport: {
      async send(req: ChatTransportRequest): Promise<void> {
        requests.push(req);
        for (const chunk of chunks) req.onBytes(encoder.encode(chunk));
      },
    },
  };
}

describe("buildAnthropicBody", () => {
  it("конвертирует system, tool_calls, tool_result, tools и клампит temperature", () => {
    const body = buildAnthropicBody(
      {
        model: anthropicModel({temperature: 1.7}),
        maxTokens: 300,
        messages: [
          {role: "system", content: "Ты — агент."},
          {role: "user", content: "найди alpha"},
          {
            role: "assistant",
            content: "",
            tool_calls: [
              {
                id: "call_1",
                type: "function",
                function: {name: "search_documents", arguments: '{"query":"alpha"}'},
              },
            ],
          },
          {role: "tool", tool_call_id: "call_1", content: '{"rows":1}'},
          {role: "assistant", content: "Готово"},
        ],
        tools: TOOLS,
      },
      true,
      true,
    );

    expect(body).toMatchObject({
      model: "deepseek-v4.1-flash",
      max_tokens: 300,
      stream: true,
      system: "Ты — агент.",
      temperature: 1,
    });
    expect(body.tool_choice).toEqual({type: "auto"});
    expect(body.tools).toEqual([
      {
        name: "search_documents",
        description: "search",
        input_schema: TOOLS[0].function.parameters,
      },
    ]);
    const messages = body.messages as Array<Record<string, unknown>>;
    expect(messages[0]).toEqual({
      role: "user",
      content: [{type: "text", text: "найди alpha"}],
    });
    expect(messages[1]).toEqual({
      role: "assistant",
      content: [{type: "tool_use", id: "call_1", name: "search_documents", input: {query: "alpha"}}],
    });
    expect(messages[2]).toEqual({
      role: "user",
      content: [{type: "tool_result", tool_use_id: "call_1", content: '{"rows":1}'}],
    });
    expect(messages[3]).toEqual({
      role: "assistant",
      content: [{type: "text", text: "Готово"}],
    });
  });

  it("не добавляет tools без capability и не выставляет response_format", () => {
    const body = buildAnthropicBody(
      {
        model: anthropicModel(),
        messages: [{role: "user", content: "hi"}],
        tools: TOOLS,
      },
      false,
      false,
    );
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    expect(body.stream).toBe(false);
    expect(body.response_format).toBeUndefined();
    expect(body.max_tokens).toBe(2048);
  });
});

describe("anthropic_messages в runChat", () => {
  it("парсит SSE text_delta и input_json_delta и передаёт параметры формата в транспорт", async () => {
    const {transport, requests} = captureTransport([
      'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1"}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Привет"}}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"search_documents","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"query\\":"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"alpha\\"}"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ]);
    const deltas: string[] = [];
    const result = await runChat({
      model: anthropicModel(),
      requestConfig: REQUEST_CONFIG,
      messages: [{role: "user", content: "найди alpha"}],
      tools: TOOLS,
      transport,
      onDelta: (delta) => deltas.push(delta),
    });

    expect(result.ok).toBe(true);
    expect(result.text).toBe("Привет");
    expect(deltas).toEqual(["Привет"]);
    expect(result.toolCalls).toEqual([
      {
        id: "toolu_1",
        type: "function",
        function: {name: "search_documents", arguments: '{"query":"alpha"}'},
      },
    ]);

    const req = requests[0];
    expect(req.format).toBe("anthropic_messages");
    expect(req.auth).toBe("bearer");
    expect(req.anthropicVersion).toBe("2023-06-01");
    expect(req.headers).toEqual({"x-opencode-session": "ses-1"});
    expect(req.body).toMatchObject({model: "deepseek-v4.1-flash", stream: true});
    expect((req.body as Record<string, unknown>).tools).toEqual([
      {
        name: "search_documents",
        description: "search",
        input_schema: TOOLS[0].function.parameters,
      },
    ]);
  });

  it("поддерживает non-stream JSON Anthropic (content[] и tool_use)", async () => {
    const response = JSON.stringify({
      id: "msg_2",
      type: "message",
      role: "assistant",
      content: [
        {type: "text", text: "Ответ"},
        {type: "tool_use", id: "toolu_2", name: "list_tasks", input: {limit: 5}},
      ],
      stop_reason: "tool_use",
    });
    const {transport, requests} = captureTransport([response]);
    const result = await runChat({
      model: anthropicModel(),
      requestConfig: REQUEST_CONFIG,
      messages: [{role: "user", content: "задачи"}],
      tools: TOOLS,
      stream: false,
      transport,
    });

    expect(result.ok).toBe(true);
    expect(result.streaming).toBe(false);
    expect(result.text).toBe("Ответ");
    expect(result.toolCalls).toEqual([
      {
        id: "toolu_2",
        type: "function",
        function: {name: "list_tasks", arguments: '{"limit":5}'},
      },
    ]);
    expect((requests[0].body as Record<string, unknown>).stream).toBe(false);
  });

  it("возвращает ошибку из Anthropic SSE", async () => {
    const {transport} = captureTransport([
      'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"overloaded"}}\n\n',
    ]);
    const result = await runChat({
      model: anthropicModel(),
      requestConfig: REQUEST_CONFIG,
      messages: [{role: "user", content: "hi"}],
      transport,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe("overloaded");
  });

  it("даёт явную ошибку для openai_responses", async () => {
    let called = false;
    const transport: ChatTransport = {
      async send() {
        called = true;
      },
    };
    const result = await runChat({
      model: anthropicModel({apiFormat: "openai_responses"}),
      requestConfig: REQUEST_CONFIG,
      messages: [{role: "user", content: "hi"}],
      transport,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/openai_responses/);
    expect(called).toBe(false);
  });
});

describe("resolveRuntimeModels: api_format и headers", () => {
  it("наследует apiFormat/auth/anthropicVersion/headers от провайдера с override модели", () => {
    const config = parseConfig(`
version: 1
llm:
  default_model: zen
  providers:
    zen_go:
      label: OpenCode Zen (Go)
      base_url: https://opencode.ai/inference/go/anthropic/v1
      api_format: anthropic_messages
      api_key: crypto__TEST__key
      auth: bearer
      anthropic_version: "2023-06-01"
      headers:
        x-opencode-session: ses-1
        x-shared: provider
  models:
    zen:
      provider: zen_go
      label: DeepSeek V4.1 Flash (Zen Go)
      model: deepseek-v4.1-flash
      enabled: true
      api_path: /messages
      headers:
        x-shared: model
      capabilities:
        streaming: true
        json_mode: false
        tools: true
retry: {max_attempts: 1, delay_seconds: 1}
neo4j: {uri: "bolt://localhost:7687", user: neo4j, password: "", enabled: false}
`);
    const models = resolveRuntimeModels(config.llm);
    expect(models.zen).toMatchObject({
      apiFormat: "anthropic_messages",
      apiPath: "/messages",
      auth: "bearer",
      anthropicVersion: "2023-06-01",
      headers: {"x-opencode-session": "ses-1", "x-shared": "model"},
      capabilities: {streaming: true, jsonMode: false, tools: true},
    });
  });
});
