import {describe, expect, it} from "vitest";
import type {LlmRequestConfig, RuntimeLlmModel} from "./config";
import {buildChatBody, runChat, type ChatTransport, type ChatTransportRequest} from "./provider";

const REQUEST_CONFIG: LlmRequestConfig = {timeoutMs: 5000, retries: 0, retryBackoffMs: 1};

function model(tools: boolean): RuntimeLlmModel {
  return {
    label: "Test",
    baseUrl: "http://127.0.0.1:1/v1",
    model: "test-model",
    apiKey: "",
    temperature: 0.1,
    maxTokens: 100,
    contextLimit: 1000,
    timeoutMs: 5000,
    capabilities: {streaming: true, jsonMode: false, tools},
    dataScope: "perimeter",
  };
}

const TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "search_documents",
      description: "search",
      parameters: {type: "object", properties: {query: {type: "string"}}, required: ["query"]},
    },
  },
];

function sseTransport(chunks: string[], bodies: unknown[] = []): ChatTransport {
  return {
    async send(req: ChatTransportRequest): Promise<void> {
      bodies.push(req.body);
      const encoder = new TextEncoder();
      for (const chunk of chunks) req.onBytes(encoder.encode(chunk));
    },
  };
}

describe("provider tool_calls (VSV-REQ-00022)", () => {
  it("собирает streaming tool_calls по index и передаёт tools только при capability", async () => {
    const bodies: unknown[] = [];
    const transport = sseTransport(
      [
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"search_documents","arguments":"{\\"que"}}]}}]}\n\n',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ry\\":\\"alpha\\"}"}}]}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
        "data: [DONE]\n\n",
      ],
      bodies,
    );
    const result = await runChat({
      model: model(true),
      requestConfig: REQUEST_CONFIG,
      messages: [{role: "user", content: "найди alpha"}],
      tools: TOOLS,
      transport,
    });
    expect(result.ok).toBe(true);
    expect(result.toolCalls).toEqual([
      {
        id: "call_1",
        type: "function",
        function: {name: "search_documents", arguments: '{"query":"alpha"}'},
      },
    ]);
    const body = bodies[0] as Record<string, unknown>;
    expect(body.tools).toEqual(TOOLS);
    expect(body.tool_choice).toBe("auto");
  });

  it("не передаёт tools, если capability tools выключена", async () => {
    const bodies: unknown[] = [];
    const transport = sseTransport(
      ['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', "data: [DONE]\n\n"],
      bodies,
    );
    const result = await runChat({
      model: model(false),
      requestConfig: REQUEST_CONFIG,
      messages: [{role: "user", content: "hi"}],
      tools: TOOLS,
      transport,
    });
    expect(result.ok).toBe(true);
    expect((bodies[0] as Record<string, unknown>).tools).toBeUndefined();
  });

  it("поддерживает non-stream ответ с message.tool_calls", async () => {
    const transport: ChatTransport = {
      async send(req) {
        const body = JSON.stringify({
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "call_2",
                    type: "function",
                    function: {name: "list_tasks", arguments: "{}"},
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        });
        req.onBytes(new TextEncoder().encode(body));
      },
    };
    const result = await runChat({
      model: {...model(true), capabilities: {streaming: false, jsonMode: false, tools: true}},
      requestConfig: REQUEST_CONFIG,
      messages: [{role: "user", content: "задачи"}],
      tools: TOOLS,
      transport,
    });
    expect(result.ok).toBe(true);
    expect(result.toolCalls?.[0]).toMatchObject({
      id: "call_2",
      function: {name: "list_tasks", arguments: "{}"},
    });
  });

  it("buildChatBody добавляет tools и tool_choice", () => {
    const body = buildChatBody(
      {
        model: model(true),
        messages: [{role: "user", content: "hi"}],
        tools: TOOLS,
      },
      true,
      false,
      true,
    );
    expect(body.tools).toEqual(TOOLS);
    expect(body.tool_choice).toBe("auto");
  });
});
