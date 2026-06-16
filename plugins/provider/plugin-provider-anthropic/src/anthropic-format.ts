import type { LLMResponse, Message, Tool, ToolCall } from '@tinyclaw/types';

// ---------------------------------------------------------------------------
// Anthropic wire types
// ---------------------------------------------------------------------------

interface AnthropicTextBlock {
  type: 'text';
  text: string;
}

interface AnthropicToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
}

interface AnthropicToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
}

type AnthropicContentBlock = AnthropicTextBlock | AnthropicToolUseBlock | AnthropicToolResultBlock;

export interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

export interface AnthropicTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface AnthropicResponseBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Conversion: Tiny Claw messages → Anthropic format
// ---------------------------------------------------------------------------

export interface AnthropicMessagesPayload {
  system?: string;
  messages: AnthropicMessage[];
}

/**
 * Splits a Message[] into an optional system string and an array of
 * Anthropic-formatted messages.
 *
 * Consecutive `tool` role messages are merged into a single user turn as
 * an array of tool_result content blocks, which the Anthropic API requires.
 */
export function toAnthropicMessages(messages: Message[]): AnthropicMessagesPayload {
  const systemParts = messages.filter((m) => m.role === 'system').map((m) => m.content);
  const system = systemParts.length > 0 ? systemParts.join('\n\n') : undefined;

  const nonSystem = messages.filter((m) => m.role !== 'system');
  const result: AnthropicMessage[] = [];

  for (const msg of nonSystem) {
    if (msg.role === 'tool') {
      const resultBlock: AnthropicToolResultBlock = {
        type: 'tool_result',
        tool_use_id: msg.toolCallId ?? '',
        content: msg.content,
      };

      // Append to the previous user message if it already holds tool_result blocks
      const last = result[result.length - 1];
      if (last?.role === 'user' && Array.isArray(last.content)) {
        last.content.push(resultBlock);
      } else {
        result.push({ role: 'user', content: [resultBlock] });
      }
    } else if (msg.role === 'assistant') {
      const blocks: AnthropicContentBlock[] = [];

      if (msg.content) {
        blocks.push({ type: 'text', text: msg.content });
      }

      for (const tc of msg.toolCalls ?? []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.arguments });
      }

      // Use a plain string when the only block is text — keeps the payload minimal
      const content: string | AnthropicContentBlock[] =
        blocks.length === 1 && blocks[0].type === 'text'
          ? (blocks[0] as AnthropicTextBlock).text
          : blocks;

      result.push({ role: 'assistant', content });
    } else {
      // user
      result.push({ role: 'user', content: msg.content });
    }
  }

  return { system, messages: result };
}

// ---------------------------------------------------------------------------
// Conversion: Tool[] → Anthropic tools
// ---------------------------------------------------------------------------

export function toAnthropicTools(tools: Tool[]): AnthropicTool[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  }));
}

// ---------------------------------------------------------------------------
// Conversion: Anthropic response content blocks → LLMResponse
// ---------------------------------------------------------------------------

export function parseAnthropicResponse(content: AnthropicResponseBlock[]): LLMResponse {
  const toolUseBlocks = content.filter((b) => b.type === 'tool_use');
  const textBlocks = content.filter((b) => b.type === 'text');

  if (toolUseBlocks.length > 0) {
    const toolCalls: ToolCall[] = toolUseBlocks.map((b) => ({
      id: b.id ?? '',
      name: b.name ?? '',
      arguments: b.input ?? {},
    }));

    const text = textBlocks.map((b) => b.text ?? '').join('') || undefined;
    return { type: 'tool_calls', content: text, toolCalls };
  }

  const text = textBlocks.map((b) => b.text ?? '').join('');
  return { type: 'text', content: text };
}
