import axios from 'axios';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export const api = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (memoryToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${memoryToken}`;
  }
  return config;
});

export interface StreamHandlers {
  onMeta?: (data: { conversationId: string; userMessageId: string }) => void;
  onTrace?: (step: { agent: string; action: string; detail: string; latencyMs: number }) => void;
  onDelta?: (text: string) => void;
  onDone?: (payload: any) => void;
  onError?: (errMsg: string) => void;
}

export async function streamChatMessage(
  body: { conversationId?: string; message: string },
  handlers: StreamHandlers
): Promise<void> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(memoryToken ? { Authorization: `Bearer ${memoryToken}` } : {}),
    },
    body: JSON.stringify({ ...body, stream: true }),
  });

  if (!response.ok || !response.body) {
    let message = 'Failed to send chat message.';
    try {
      const errJson = await response.json();
      message = errJson.error || message;
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      if (!block.trim()) continue;
      let eventName = 'message';
      let dataStr = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;

      try {
        const parsed = JSON.parse(dataStr);
        if (eventName === 'meta') handlers.onMeta?.(parsed);
        else if (eventName === 'trace') handlers.onTrace?.(parsed);
        else if (eventName === 'delta') handlers.onDelta?.(parsed.text || '');
        else if (eventName === 'done') handlers.onDone?.(parsed);
        else if (eventName === 'error') handlers.onError?.(parsed.error || 'Stream error');
      } catch {
        // ignore partial JSON chunks
      }
    }
  }
}
