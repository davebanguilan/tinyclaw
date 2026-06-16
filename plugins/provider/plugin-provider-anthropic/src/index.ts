/**
 * @tinyclaw/plugin-provider-anthropic
 *
 * Anthropic Claude provider plugin for Tiny Claw. Adds Claude models as a
 * provider option. Routes via the smart provider routing system based on
 * query complexity tiers.
 *
 * Pairing flow:
 *   1. Plugin is added to `plugins.enabled` (manually or via set_config)
 *   2. On next boot, pairing tools (`anthropic_pair`, `anthropic_unpair`) appear
 *   3. User provides API key via `anthropic_pair` → stored securely, tier mapping updated
 *   4. Agent calls `tinyclaw_restart` → supervisor respawns with new configuration
 */

import type {
  ConfigManagerInterface,
  ProviderPlugin,
  SecretsManagerInterface,
  Tool,
} from '@tinyclaw/types';
import { createAnthropicPairingTools } from './pairing.js';
import { createAnthropicProvider } from './provider.js';

const anthropicPlugin: ProviderPlugin = {
  id: '@tinyclaw/plugin-provider-anthropic',
  name: 'Anthropic',
  description: 'Anthropic Claude models (claude-sonnet-4-6, claude-opus-4-8, etc.)',
  type: 'provider',
  version: '0.1.0',

  async createProvider(secrets: SecretsManagerInterface) {
    return createAnthropicProvider({ secrets });
  },

  getPairingTools(secrets: SecretsManagerInterface, configManager: ConfigManagerInterface): Tool[] {
    return createAnthropicPairingTools(secrets, configManager);
  },
};

export default anthropicPlugin;
