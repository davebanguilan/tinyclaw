import type { ConfigManagerInterface, SecretsManagerInterface, Tool } from '@tinyclaw/types';

/** Secret key for the Anthropic API key. */
export const ANTHROPIC_SECRET_KEY = 'provider.anthropic.apiKey';
/** Config key for the model setting. */
export const ANTHROPIC_MODEL_CONFIG_KEY = 'providers.anthropic.model';
/** The plugin's package ID. */
export const ANTHROPIC_PLUGIN_ID = '@tinyclaw/plugin-provider-anthropic';
/** The provider ID used in tier mapping. */
export const ANTHROPIC_PROVIDER_ID = 'anthropic';
/** Default model. */
export const ANTHROPIC_DEFAULT_MODEL = 'claude-sonnet-4-6';

export function createAnthropicPairingTools(
  secrets: SecretsManagerInterface,
  configManager: ConfigManagerInterface,
): Tool[] {
  return [
    {
      name: 'anthropic_pair',
      description:
        'Pair Tiny Claw with Anthropic as a provider. ' +
        'Stores the API key securely, configures the model, enables the plugin, ' +
        'and routes complex/reasoning queries to Anthropic Claude. ' +
        'After pairing, call tinyclaw_restart to apply the changes. ' +
        'To get an API key: go to https://console.anthropic.com/settings/keys and create one.',
      parameters: {
        type: 'object',
        properties: {
          apiKey: {
            type: 'string',
            description: 'Anthropic API key (starts with sk-ant-)',
          },
          model: {
            type: 'string',
            description:
              'Anthropic model to use (default: claude-sonnet-4-6). ' +
              'Examples: claude-sonnet-4-6, claude-opus-4-8, claude-haiku-4-5-20251001',
          },
        },
        required: ['apiKey'],
      },
      async execute(args: Record<string, unknown>): Promise<string> {
        const apiKey = args.apiKey as string;
        if (!apiKey || apiKey.trim() === '') {
          return 'Error: apiKey must be a non-empty string.';
        }

        const model = (args.model as string)?.trim() || ANTHROPIC_DEFAULT_MODEL;

        try {
          // 1. Store API key in secrets engine
          await secrets.store(ANTHROPIC_SECRET_KEY, apiKey.trim());

          // 2. Set model in config
          configManager.set(ANTHROPIC_MODEL_CONFIG_KEY, model);

          // 3. Add plugin to enabled list (deduplicated)
          const current = configManager.get<string[]>('plugins.enabled') ?? [];
          if (!current.includes(ANTHROPIC_PLUGIN_ID)) {
            configManager.set('plugins.enabled', [...current, ANTHROPIC_PLUGIN_ID]);
          }

          // 4. Update tier mapping — route complex + reasoning to Anthropic
          configManager.set('routing.tierMapping.complex', ANTHROPIC_PROVIDER_ID);
          configManager.set('routing.tierMapping.reasoning', ANTHROPIC_PROVIDER_ID);

          return (
            `Anthropic provider paired successfully! ` +
            `Model: ${model}. API key stored securely. ` +
            `Complex and reasoning queries will be routed to Anthropic. ` +
            `Use the tinyclaw_restart tool now to apply the changes.`
          );
        } catch (err) {
          return `Error pairing Anthropic: ${(err as Error).message}`;
        }
      },
    },

    {
      name: 'anthropic_unpair',
      description:
        'Disconnect Anthropic provider and disable the plugin. ' +
        'Resets routing so all queries go back to the default provider. ' +
        'The API key is kept in secrets for safety. Call tinyclaw_restart after.',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
      async execute(): Promise<string> {
        try {
          // 1. Remove from plugins.enabled
          const current = configManager.get<string[]>('plugins.enabled') ?? [];
          configManager.set(
            'plugins.enabled',
            current.filter((id) => id !== ANTHROPIC_PLUGIN_ID),
          );

          // 2. Reset tier mapping entries that point to 'anthropic'
          const tiers = ['simple', 'moderate', 'complex', 'reasoning'] as const;
          for (const tier of tiers) {
            const key = `routing.tierMapping.${tier}`;
            const val = configManager.get<string>(key);
            if (val === ANTHROPIC_PROVIDER_ID) {
              configManager.set(key, 'ollama-cloud');
            }
          }

          return (
            'Anthropic provider disabled. ' +
            'All queries will route to the default provider. ' +
            'Use the tinyclaw_restart tool now to apply the changes. ' +
            'The API key is still stored in secrets — use list_secrets to manage it.'
          );
        } catch (err) {
          return `Error unpairing Anthropic: ${(err as Error).message}`;
        }
      },
    },
  ];
}
