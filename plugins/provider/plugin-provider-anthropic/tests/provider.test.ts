import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import type { Message, SecretsManagerInterface, Tool } from '@tinyclaw/types';
import {
  parseAnthropicResponse,
  toAnthropicMessages,
  toAnthropicTools,
} from '../src/anthropic-format.js';
import { createAnthropicProvider } from '../src/provider.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeSecrets(apiKey: string | null): SecretsManagerInterface {
  return {
    store: mock(async () => {}),
    check: mock(async () => apiKey !== null),
    retrieve: mock(async () => apiKey),
    list: mock(async () => []),
    resolveProviderKey: mock(async () => apiKey),
    close: mock(async () => {}),
  };
}

function makeJsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Bad Request',
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

let originalFetch: typeof globalThis.fetch;

beforeEach(() => {
  originalFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

// ---------------------------------------------------------------------------
// anthropic-format: toAnthropicMessages
// ---------------------------------------------------------------------------

describe('toAnthropicMessages', () => {
  test('extracts system messages into the system field', () => {
    const messages: Message[] = [
      { role: 'system', content: 'You are helpful.' },
      { role: 'user', content: 'Hello' },
    ];
    const { system, messages: out } = toAnthropicMessages(messages);
    expect(system).toBe('You are helpful.');
    expect(out).toHaveLength(1);
    expect(out[0].role).toBe('user');
    expect(out[0].content).toBe('Hello');
  });

  test('concatenates multiple system messages', () => {
    const messages: Message[] = [
      { role: 'system', content: 'Part 1.' },
      { role: 'system', content: 'Part 2.' },
      { role: 'user', content: 'Hi' },
    ];
    const { system } = toAnthropicMessages(messages);
    expect(system).toBe('Part 1.\n\nPart 2.');
  });

  test('returns no system field when no system messages', () => {
    const messages: Message[] = [{ role: 'user', content: 'Hi' }];
    const { system } = toAnthropicMessages(messages);
    expect(system).toBeUndefined();
  });

  test('converts assistant message with tool calls to content blocks', () => {
    const messages: Message[] = [
      { role: 'user', content: 'Call a tool' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'tc1', name: 'my_tool', arguments: { x: 1 } }],
      },
    ];
    const { messages: out } = toAnthropicMessages(messages);
    const asst = out[1];
    expect(asst.role).toBe('assistant');
    expect(Array.isArray(asst.content)).toBe(true);
    const blocks = asst.content as { type: string }[];
    expect(blocks[0].type).toBe('tool_use');
  });

  test('uses plain string for text-only assistant message', () => {
    const messages: Message[] = [
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
    ];
    const { messages: out } = toAnthropicMessages(messages);
    expect(typeof out[1].content).toBe('string');
    expect(out[1].content).toBe('Hello!');
  });

  test('merges consecutive tool messages into one user turn', () => {
    const messages: Message[] = [
      { role: 'user', content: 'Go' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [
          { id: 'tc1', name: 'tool_a', arguments: {} },
          { id: 'tc2', name: 'tool_b', arguments: {} },
        ],
      },
      { role: 'tool', content: 'result_a', toolCallId: 'tc1' },
      { role: 'tool', content: 'result_b', toolCallId: 'tc2' },
    ];
    const { messages: out } = toAnthropicMessages(messages);
    // Should be: user, assistant, single-user-with-two-tool-results
    expect(out).toHaveLength(3);
    expect(out[2].role).toBe('user');
    expect(Array.isArray(out[2].content)).toBe(true);
    const blocks = out[2].content as { type: string; tool_use_id?: string }[];
    expect(blocks).toHaveLength(2);
    expect(blocks[0].type).toBe('tool_result');
    expect(blocks[1].type).toBe('tool_result');
    expect(blocks[0].tool_use_id).toBe('tc1');
    expect(blocks[1].tool_use_id).toBe('tc2');
  });
});

// ---------------------------------------------------------------------------
// anthropic-format: toAnthropicTools
// ---------------------------------------------------------------------------

describe('toAnthropicTools', () => {
  test('converts Tool[] to Anthropic tool format', () => {
    const tools: Tool[] = [
      {
        name: 'get_weather',
        description: 'Get the weather',
        parameters: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
        execute: async () => 'sunny',
      },
    ];
    const out = toAnthropicTools(tools);
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe('get_weather');
    expect(out[0].description).toBe('Get the weather');
    expect(out[0].input_schema).toEqual(tools[0].parameters);
  });
});

// ---------------------------------------------------------------------------
// anthropic-format: parseAnthropicResponse
// ---------------------------------------------------------------------------

describe('parseAnthropicResponse', () => {
  test('returns text response for text-only content', () => {
    const result = parseAnthropicResponse([{ type: 'text', text: 'Hello!' }]);
    expect(result.type).toBe('text');
    expect(result.content).toBe('Hello!');
  });

  test('returns tool_calls response when tool_use blocks are present', () => {
    const result = parseAnthropicResponse([
      { type: 'text', text: 'Calling tool...' },
      { type: 'tool_use', id: 'tu1', name: 'my_tool', input: { arg: 'val' } },
    ]);
    expect(result.type).toBe('tool_calls');
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls?.[0].id).toBe('tu1');
    expect(result.toolCalls?.[0].name).toBe('my_tool');
    expect(result.toolCalls?.[0].arguments).toEqual({ arg: 'val' });
    expect(result.content).toBe('Calling tool...');
  });

  test('sets content to undefined when no text accompanies tool_use', () => {
    const result = parseAnthropicResponse([
      { type: 'tool_use', id: 'tu2', name: 'tool_b', input: {} },
    ]);
    expect(result.type).toBe('tool_calls');
    expect(result.content).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// createAnthropicProvider: chat
// ---------------------------------------------------------------------------

describe('createAnthropicProvider.chat', () => {
  test('returns text response for a text reply', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    globalThis.fetch = mock(() =>
      Promise.resolve(makeJsonResponse({ content: [{ type: 'text', text: 'Hi there!' }] })),
    ) as unknown as typeof fetch;

    const messages: Message[] = [{ role: 'user', content: 'Hello' }];
    const result = await provider.chat(messages);
    expect(result.type).toBe('text');
    expect(result.content).toBe('Hi there!');
  });

  test('returns tool_calls response when model uses a tool', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    globalThis.fetch = mock(() =>
      Promise.resolve(
        makeJsonResponse({
          content: [
            { type: 'tool_use', id: 'tu1', name: 'search', input: { query: 'test' } },
          ],
        }),
      ),
    ) as unknown as typeof fetch;

    const tools: Tool[] = [
      {
        name: 'search',
        description: 'Search',
        parameters: { type: 'object', properties: {}, required: [] },
        execute: async () => 'results',
      },
    ];
    const result = await provider.chat([{ role: 'user', content: 'Search for test' }], tools);
    expect(result.type).toBe('tool_calls');
    expect(result.toolCalls?.[0].name).toBe('search');
    expect(result.toolCalls?.[0].arguments).toEqual({ query: 'test' });
  });

  test('throws when API key is missing', async () => {
    const secrets = makeSecrets(null);
    const provider = createAnthropicProvider({ secrets });

    await expect(provider.chat([{ role: 'user', content: 'Hi' }])).rejects.toThrow(
      'No API key available for Anthropic',
    );
  });

  test('throws on non-OK API response', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    globalThis.fetch = mock(() =>
      Promise.resolve(
        makeJsonResponse({ error: { message: 'Invalid API key' } }, false, 401),
      ),
    ) as unknown as typeof fetch;

    await expect(provider.chat([{ role: 'user', content: 'Hi' }])).rejects.toThrow(
      'Anthropic API error: 401',
    );
  });

  test('throws when content array is empty', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    globalThis.fetch = mock(() =>
      Promise.resolve(makeJsonResponse({ content: [] })),
    ) as unknown as typeof fetch;

    await expect(provider.chat([{ role: 'user', content: 'Hi' }])).rejects.toThrow(
      'Anthropic API returned no content',
    );
  });

  test('includes system in request body when system messages are present', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = mock((_url: string, init: RequestInit) => {
      capturedBody = JSON.parse(init.body as string) as Record<string, unknown>;
      return Promise.resolve(makeJsonResponse({ content: [{ type: 'text', text: 'ok' }] }));
    }) as unknown as typeof fetch;

    await provider.chat([
      { role: 'system', content: 'Be helpful.' },
      { role: 'user', content: 'Hi' },
    ]);

    expect(capturedBody.system).toBe('Be helpful.');
  });

  test('includes tools in request body when tools are provided', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    let capturedBody: Record<string, unknown> = {};
    globalThis.fetch = mock((_url: string, init: RequestInit) => {
      capturedBody = JSON.parse(init.body as string) as Record<string, unknown>;
      return Promise.resolve(makeJsonResponse({ content: [{ type: 'text', text: 'ok' }] }));
    }) as unknown as typeof fetch;

    const tools: Tool[] = [
      {
        name: 'my_tool',
        description: 'Does a thing',
        parameters: { type: 'object', properties: {}, required: [] },
        execute: async () => '',
      },
    ];

    await provider.chat([{ role: 'user', content: 'Use the tool' }], tools);

    const sentTools = capturedBody.tools as { name: string }[];
    expect(sentTools).toHaveLength(1);
    expect(sentTools[0].name).toBe('my_tool');
  });
});

// ---------------------------------------------------------------------------
// createAnthropicProvider: isAvailable
// ---------------------------------------------------------------------------

describe('createAnthropicProvider.isAvailable', () => {
  test('returns false when no API key', async () => {
    const secrets = makeSecrets(null);
    const provider = createAnthropicProvider({ secrets });
    expect(await provider.isAvailable()).toBe(false);
  });

  test('returns true when API key exists and models endpoint responds ok', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    globalThis.fetch = mock(() =>
      Promise.resolve({ ok: true } as Response),
    ) as unknown as typeof fetch;

    expect(await provider.isAvailable()).toBe(true);
  });

  test('returns false when models endpoint responds with error', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    globalThis.fetch = mock(() =>
      Promise.resolve({ ok: false, status: 401 } as Response),
    ) as unknown as typeof fetch;

    expect(await provider.isAvailable()).toBe(false);
  });

  test('returns false when fetch throws', async () => {
    const secrets = makeSecrets('sk-ant-test');
    const provider = createAnthropicProvider({ secrets });

    globalThis.fetch = mock(() =>
      Promise.reject(new Error('Network error')),
    ) as unknown as typeof fetch;

    expect(await provider.isAvailable()).toBe(false);
  });
});
