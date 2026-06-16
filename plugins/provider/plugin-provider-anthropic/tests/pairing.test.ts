import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { ConfigManagerInterface, SecretsManagerInterface, Tool } from '@tinyclaw/types';
import {
  ANTHROPIC_DEFAULT_MODEL,
  ANTHROPIC_MODEL_CONFIG_KEY,
  ANTHROPIC_PLUGIN_ID,
  ANTHROPIC_PROVIDER_ID,
  ANTHROPIC_SECRET_KEY,
  createAnthropicPairingTools,
} from '../src/pairing.js';

// ---------------------------------------------------------------------------
// Minimal in-memory fakes
// ---------------------------------------------------------------------------

function makeSecrets(): SecretsManagerInterface & { stored: Map<string, string> } {
  const stored = new Map<string, string>();
  return {
    stored,
    store: mock(async (key: string, value: string) => {
      stored.set(key, value);
    }),
    check: mock(async (key: string) => stored.has(key)),
    retrieve: mock(async (key: string) => stored.get(key) ?? null),
    list: mock(async () => [...stored.keys()]),
    resolveProviderKey: mock(async (name: string) => stored.get(`provider.${name}.apiKey`) ?? null),
    close: mock(async () => {}),
  };
}

function makeConfig(): ConfigManagerInterface & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: mock(<V>(key: string, defaultValue?: V) => (data.get(key) ?? defaultValue) as V | undefined),
    has: mock((key: string) => data.has(key)),
    set: mock((keyOrObj: string | Record<string, unknown>, value?: unknown) => {
      if (typeof keyOrObj === 'string') {
        data.set(keyOrObj, value);
      } else {
        for (const [k, v] of Object.entries(keyOrObj)) {
          data.set(k, v);
        }
      }
    }),
    delete: mock((key: string) => {
      data.delete(key);
    }),
    reset: mock(() => {}),
    clear: mock(() => {
      data.clear();
    }),
    get store() {
      return Object.fromEntries(data);
    },
    get size() {
      return data.size;
    },
    get path() {
      return '/tmp/fake-config';
    },
    onDidChange: mock(() => () => {}),
    onDidAnyChange: mock(() => () => {}),
    close: mock(() => {}),
  };
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

let secrets: ReturnType<typeof makeSecrets>;
let config: ReturnType<typeof makeConfig>;
let tools: Tool[];
let pairTool: Tool;
let unpairTool: Tool;

beforeEach(() => {
  secrets = makeSecrets();
  config = makeConfig();
  tools = createAnthropicPairingTools(secrets, config);
  pairTool = tools.find((t) => t.name === 'anthropic_pair')!;
  unpairTool = tools.find((t) => t.name === 'anthropic_unpair')!;
});

// ---------------------------------------------------------------------------
// Tool shape
// ---------------------------------------------------------------------------

describe('createAnthropicPairingTools', () => {
  test('returns exactly two tools', () => {
    expect(tools).toHaveLength(2);
  });

  test('tools are named anthropic_pair and anthropic_unpair', () => {
    const names = tools.map((t) => t.name);
    expect(names).toContain('anthropic_pair');
    expect(names).toContain('anthropic_unpair');
  });

  test('all tools have description, parameters, and execute', () => {
    for (const tool of tools) {
      expect(tool.description).toBeTruthy();
      expect(tool.parameters).toBeDefined();
      expect(typeof tool.execute).toBe('function');
    }
  });
});

// ---------------------------------------------------------------------------
// anthropic_pair
// ---------------------------------------------------------------------------

describe('anthropic_pair', () => {
  test('stores the API key in secrets', async () => {
    await pairTool.execute({ apiKey: 'sk-ant-abc123' });
    expect(secrets.stored.get(ANTHROPIC_SECRET_KEY)).toBe('sk-ant-abc123');
  });

  test('trims whitespace from the API key', async () => {
    await pairTool.execute({ apiKey: '  sk-ant-trimmed  ' });
    expect(secrets.stored.get(ANTHROPIC_SECRET_KEY)).toBe('sk-ant-trimmed');
  });

  test('sets model config to the default when model is not provided', async () => {
    await pairTool.execute({ apiKey: 'sk-ant-abc123' });
    expect(config.data.get(ANTHROPIC_MODEL_CONFIG_KEY)).toBe(ANTHROPIC_DEFAULT_MODEL);
  });

  test('sets model config to the provided model', async () => {
    await pairTool.execute({ apiKey: 'sk-ant-abc123', model: 'claude-opus-4-8' });
    expect(config.data.get(ANTHROPIC_MODEL_CONFIG_KEY)).toBe('claude-opus-4-8');
  });

  test('adds plugin to plugins.enabled', async () => {
    await pairTool.execute({ apiKey: 'sk-ant-abc123' });
    const enabled = config.data.get('plugins.enabled') as string[];
    expect(enabled).toContain(ANTHROPIC_PLUGIN_ID);
  });

  test('deduplicates plugins.enabled when plugin already present', async () => {
    config.data.set('plugins.enabled', [ANTHROPIC_PLUGIN_ID, 'other-plugin']);
    await pairTool.execute({ apiKey: 'sk-ant-abc123' });
    const enabled = config.data.get('plugins.enabled') as string[];
    expect(enabled.filter((id) => id === ANTHROPIC_PLUGIN_ID)).toHaveLength(1);
  });

  test('sets complex and reasoning tier mapping to anthropic', async () => {
    await pairTool.execute({ apiKey: 'sk-ant-abc123' });
    expect(config.data.get('routing.tierMapping.complex')).toBe(ANTHROPIC_PROVIDER_ID);
    expect(config.data.get('routing.tierMapping.reasoning')).toBe(ANTHROPIC_PROVIDER_ID);
  });

  test('returns error message for empty apiKey', async () => {
    const result = await pairTool.execute({ apiKey: '' });
    expect(result).toContain('Error');
  });

  test('returns error message for whitespace-only apiKey', async () => {
    const result = await pairTool.execute({ apiKey: '   ' });
    expect(result).toContain('Error');
  });

  test('returns success message on valid pair', async () => {
    const result = await pairTool.execute({ apiKey: 'sk-ant-abc123' });
    expect(result).toContain('paired successfully');
    expect(result).toContain('tinyclaw_restart');
  });
});

// ---------------------------------------------------------------------------
// anthropic_unpair
// ---------------------------------------------------------------------------

describe('anthropic_unpair', () => {
  beforeEach(async () => {
    await pairTool.execute({ apiKey: 'sk-ant-abc123' });
  });

  test('removes plugin from plugins.enabled', async () => {
    await unpairTool.execute({});
    const enabled = config.data.get('plugins.enabled') as string[];
    expect(enabled).not.toContain(ANTHROPIC_PLUGIN_ID);
  });

  test('resets complex tier mapping to ollama-cloud', async () => {
    await unpairTool.execute({});
    expect(config.data.get('routing.tierMapping.complex')).toBe('ollama-cloud');
  });

  test('resets reasoning tier mapping to ollama-cloud', async () => {
    await unpairTool.execute({});
    expect(config.data.get('routing.tierMapping.reasoning')).toBe('ollama-cloud');
  });

  test('does not reset tier entries belonging to a different provider', async () => {
    config.data.set('routing.tierMapping.simple', 'some-other-provider');
    await unpairTool.execute({});
    expect(config.data.get('routing.tierMapping.simple')).toBe('some-other-provider');
  });

  test('keeps the API key in secrets after unpair', async () => {
    await unpairTool.execute({});
    expect(secrets.stored.has(ANTHROPIC_SECRET_KEY)).toBe(true);
  });

  test('returns success message on unpair', async () => {
    const result = await unpairTool.execute({});
    expect(result).toContain('disabled');
    expect(result).toContain('tinyclaw_restart');
  });
});
