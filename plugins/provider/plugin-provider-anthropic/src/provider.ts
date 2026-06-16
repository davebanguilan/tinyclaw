import { logger } from '@tinyclaw/logger';
import type {
  LLMResponse,
  Message,
  Provider,
  SecretsManagerInterface,
  Tool,
} from '@tinyclaw/types';
import {
  parseAnthropicResponse,
  toAnthropicMessages,
  toAnthropicTools,
} from './anthropic-format.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AnthropicProviderConfig {
  secrets: SecretsManagerInterface;
  /** Model to use (default: 'claude-sonnet-4-6'). */
  model?: string;
  /** Base URL for the API (default: 'https://api.anthropic.com'). */
  baseUrl?: string;
  /** Maximum tokens in the response (required by Anthropic; default: 8096). */
  maxTokens?: number;
}

// ---------------------------------------------------------------------------
// Provider factory
// ---------------------------------------------------------------------------

const ANTHROPIC_API_VERSION = '2023-06-01';
const DEFAULT_MODEL = 'claude-sonnet-4-6';
const DEFAULT_MAX_TOKENS = 8096;

export function createAnthropicProvider(config: AnthropicProviderConfig): Provider {
  const baseUrl = config.baseUrl ?? 'https://api.anthropic.com';
  const model = config.model ?? DEFAULT_MODEL;
  const maxTokens = config.maxTokens ?? DEFAULT_MAX_TOKENS;

  return {
    id: 'anthropic',
    name: `Anthropic (${model})`,

    async chat(messages: Message[], tools?: Tool[]): Promise<LLMResponse> {
      try {
        const apiKey = await config.secrets.resolveProviderKey('anthropic');
        if (!apiKey) {
          throw new Error(
            'No API key available for Anthropic. ' +
              'Store one with: store_secret key="provider.anthropic.apiKey" value="sk-ant-..."',
          );
        }

        const { system, messages: anthropicMessages } = toAnthropicMessages(messages);

        const body: Record<string, unknown> = {
          model,
          max_tokens: maxTokens,
          messages: anthropicMessages,
        };

        if (system) {
          body.system = system;
        }

        if (tools?.length) {
          body.tools = toAnthropicTools(tools);
        }

        const response = await fetch(`${baseUrl}/v1/messages`, {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': ANTHROPIC_API_VERSION,
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
        });

        if (!response.ok) {
          const errorBody = await response.text();
          throw new Error(
            `Anthropic API error: ${response.status} ${response.statusText} — ${errorBody}`,
          );
        }

        const data = (await response.json()) as {
          content: {
            type: string;
            text?: string;
            id?: string;
            name?: string;
            input?: Record<string, unknown>;
          }[];
        };

        logger.debug('Anthropic raw response:', JSON.stringify(data).slice(0, 500));

        if (!data.content?.length) {
          throw new Error('Anthropic API returned no content');
        }

        return parseAnthropicResponse(data.content);
      } catch (error) {
        logger.error('Anthropic provider error:', error);
        throw error;
      }
    },

    async isAvailable(): Promise<boolean> {
      try {
        const apiKey = await config.secrets.resolveProviderKey('anthropic');
        if (!apiKey) return false;

        const response = await fetch(`${baseUrl}/v1/models`, {
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': ANTHROPIC_API_VERSION,
          },
        });
        return response.ok;
      } catch {
        return false;
      }
    },
  };
}
