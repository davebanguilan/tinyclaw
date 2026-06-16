# @tinyclaw/plugin-provider-anthropic

Anthropic Claude provider plugin for Tiny Claw. Adds Claude models as an LLM provider, routed via the smart complexity-tier system.

## Setup

1. Obtain an API key from <https://console.anthropic.com/settings/keys>
2. Enable the plugin in your config (or ask the agent directly):

   ```json
   { "plugins.enabled": ["@tinyclaw/plugin-provider-anthropic"] }
   ```

3. Start Tiny Claw and ask the agent to pair Anthropic:

   > "Connect my Anthropic account"

4. Provide the API key when prompted — the agent calls `anthropic_pair` internally.
5. Restart the agent with `tinyclaw_restart` to apply the changes.

## Pairing Tools

| Tool | Description |
|------|-------------|
| `anthropic_pair` | Store the API key, configure model, enable plugin, update tier mapping |
| `anthropic_unpair` | Disable plugin and reset tier mapping (key is kept in secrets) |

### Example: pairing via the agent

```
User: Connect my Anthropic account
Agent: Sure! Please provide your Anthropic API key (starts with sk-ant-).
User: sk-ant-api03-...
Agent: [calls anthropic_pair] Anthropic provider paired. Use tinyclaw_restart to apply.
```

### Example: specifying a model

```
User: Pair Anthropic with claude-opus-4-8
Agent: [calls anthropic_pair with model="claude-opus-4-8"] Done.
```

## Configuration Keys

| Key | Default | Description |
|-----|---------|-------------|
| `provider.anthropic.apiKey` | — | API key (stored in secrets engine) |
| `providers.anthropic.model` | `claude-sonnet-4-6` | Model to use |
| `providers.anthropic.maxTokens` | `8096` | Max tokens per response |
| `routing.tierMapping.complex` | (set by pair) | Maps to `anthropic` after pairing |
| `routing.tierMapping.reasoning` | (set by pair) | Maps to `anthropic` after pairing |

## Supported Models

| Model ID | Description |
|----------|-------------|
| `claude-sonnet-4-6` | Balanced performance (default) |
| `claude-opus-4-8` | Most capable |
| `claude-haiku-4-5-20251001` | Fastest, lowest cost |

## License

GPLv3
