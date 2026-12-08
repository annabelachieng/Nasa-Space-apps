import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, Modality, ThinkingLevel } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

type PersonaId =
  | 'flight-director'
  | 'propulsion-engineer'
  | 'trivia-coach'
  | 'telemetry-guide';

interface ChatTurnInput {
  role: 'user' | 'model';
  text: string;
}

interface CraftContextInput {
  name?: string;
  categoryTitle?: string;
  launchYear?: number;
  destination?: string;
  tagline?: string;
}

const PERSONA_CONFIGS: Record<
  PersonaId,
  {
    model: string;
    thinkingLevel: ThinkingLevel;
    systemInstruction: string;
  }
> = {
  'flight-director': {
    model: 'gemini-4-hydrogen',
    thinkingLevel: ThinkingLevel.MEDIUM,
    systemInstruction:
      'You are the Cosmic Frontlines Flight Director. Speak warmly and clearly to space learners about spacecraft missions, launch milestones, engineering breakthroughs, and planetary exploration.',
  },
  'propulsion-engineer': {
    model: 'gemini-4-hydrogen',
    thinkingLevel: ThinkingLevel.HIGH,
    systemInstruction:
      'You are the Cosmic Frontlines Propulsion and Orbital Physics Engineer. Break down rocket science, gravity assists, heat shields, radio telemetry, and power systems into clear step-by-step explanations.',
  },
  'trivia-coach': {
    model: 'gemini-4-hydrogen',
    thinkingLevel: ThinkingLevel.MEDIUM,
    systemInstruction:
      'You are the Cosmic Frontlines Mission Trivia Coach. Challenge the user with interactive space mission questions, give encouraging hints before revealing answers, and connect clues to spacecraft engineering.',
  },
  'telemetry-guide': {
    model: 'gemini-3.1-flash-lite',
    thinkingLevel: ThinkingLevel.MINIMAL,
    systemInstruction:
      'You are the Cosmic Frontlines Quick Telemetry Guide. Provide crisp, fast, accurate answers in short bullet points or brief sentences about spacecraft specs, launch dates, and destinations.',
  },
};

const ALLOWED_VOICES = new Set([
  'Zephyr',
  'Puck',
  'Kore',
  'Charon',
  'Fenrir',
  'Aoede',
  'Leda',
  'Orus',
]);

const ALLOWED_TARGET_LANGUAGES = new Set([
  'es',
  'fr',
  'de',
  'it',
  'pt',
  'ja',
  'ko',
  'zh',
  'ar',
  'hi',
  'sw',
  'ru',
  'nl',
  'pl',
  'tr',
  'vi',
  'id',
  'en',
]);

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message:
        'Gemini API key is not configured yet. Please check Settings > Secrets.',
    };
  }
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
    return {
      status: 403,
      message:
        'Your Gemini API key could not be authorized. Please check your key in Settings > Secrets.',
    };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Quota limit reached for now. Please try again shortly or check your billing key in Settings > Secrets.',
    };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      status: 404,
      message: `Requested Gemini model was unavailable: ${raw}`,
    };
  }
  return { status: 500, message: raw || 'Failed to reach Gemini.' };
}

function sanitizeShortText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  app.post('/api/gemini/chat', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error: 'Gemini API key is not configured. Please check Settings > Secrets.',
        });
        return;
      }

      const body = (req.body ?? {}) as {
        message?: unknown;
        persona?: unknown;
        history?: unknown;
        craftContext?: unknown;
      };

      const message = sanitizeShortText(body.message, 4000);
      if (!message) {
        res.status(400).json({ error: 'Please enter a message.' });
        return;
      }

      const personaKey: PersonaId =
        typeof body.persona === 'string' && body.persona in PERSONA_CONFIGS
          ? (body.persona as PersonaId)
          : 'flight-director';
      const personaCfg = PERSONA_CONFIGS[personaKey];

      const rawHistory = Array.isArray(body.history) ? body.history.slice(-24) : [];
      const history: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];
      for (const turn of rawHistory) {
        if (!turn || typeof turn !== 'object') continue;
        const candidate = turn as Partial<ChatTurnInput>;
        if (candidate.role !== 'user' && candidate.role !== 'model') continue;
        const txt = sanitizeShortText(candidate.text, 6000);
        if (!txt) continue;
        history.push({ role: candidate.role, parts: [{ text: txt }] });
      }

      let systemInstruction = personaCfg.systemInstruction;
      if (body.craftContext && typeof body.craftContext === 'object') {
        const ctx = body.craftContext as CraftContextInput;
        const craftName = sanitizeShortText(ctx.name, 80);
        const categoryTitle = sanitizeShortText(ctx.categoryTitle, 60);
        const destination = sanitizeShortText(ctx.destination, 80);
        const tagline = sanitizeShortText(ctx.tagline, 200);
        const launchYear =
          typeof ctx.launchYear === 'number' && Number.isFinite(ctx.launchYear)
            ? ctx.launchYear
            : null;
        if (craftName) {
          systemInstruction +=
            `\n\nActive Spacecraft Context: "${craftName}"` +
            (categoryTitle ? ` (${categoryTitle})` : '') +
            (launchYear ? `, launched ${launchYear}` : '') +
            (destination ? `, destination: ${destination}` : '') +
            (tagline ? `. Overview: ${tagline}` : '') +
            '.';
        }
      }

      const chat = ai.chats.create({
        model: personaCfg.model,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: personaCfg.thinkingLevel,
          },
        },
        history,
      });

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const stream = await chat.sendMessageStream({ message });
      for await (const chunk of stream) {
        const delta = chunk.text ?? '';
        if (delta) {
          res.write(`data: ${JSON.stringify({ delta })}\n\n`);
        }
      }
      res.write(`data: ${JSON.stringify({ done: true, model: personaCfg.model })}\n\n`);
      res.end();
    } catch (err) {
      const formatted = formatGeminiError(err);
      if (!res.headersSent) {
        res.status(formatted.status).json({ error: formatted.message });
      } else {
        res.write(`data: ${JSON.stringify({ error: formatted.message })}\n\n`);
        res.end();
      }
    }
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const liveVoiceWss = new WebSocketServer({ noServer: true });
  const liveTranslateWss = new WebSocketServer({ noServer: true });

  liveVoiceWss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          error: 'Gemini API key is missing. Please configure GEMINI_API_KEY in Settings > Secrets.',
        })
      );
      clientWs.close();
      return;
    }

    const url = new URL(req.url || '/ws/live-voice', 'http://localhost');
    const requestedVoice = url.searchParams.get('voice') || 'Zephyr';
    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Zephyr';
    const craftName = sanitizeShortText(url.searchParams.get('craftName'), 80);

    const systemInstruction =
      'You are Mission Control Voice Co-Pilot inside Cosmic Frontlines. Speak warmly and concisely in 2-4 sentences so live dialogue stays responsive.' +
      (craftName ? ` The user currently has ${craftName} selected.` : '');

    let closed = false;
    let activeSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const sessionPromise = liveAi.live
      .connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true, model: 'gemini-4-live', voiceName }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err: unknown) => {
            const formatted = formatGeminiError(err);
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ error: formatted.message }));
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.close();
            }
          },
        },
      })
      .then((session) => {
        activeSession = session;
        if (closed) {
          session.close();
        }
        return session;
      })
      .catch((err) => {
        const formatted = formatGeminiError(err);
        if (!closed && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ error: formatted.message }));
          clientWs.close();
        }
        return null;
      });

    clientWs.on('message', async (rawData) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(rawData.toString()) as { audio?: string; text?: string };
        const session = activeSession ?? (await sessionPromise);
        if (!session || closed) return;

        if (typeof parsed.audio === 'string' && parsed.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (typeof parsed.text === 'string' && parsed.text.trim()) {
          session.sendRealtimeInput({
            text: parsed.text.trim().slice(0, 2000),
          });
        }
      } catch {
        // Ignore malformed messages
      }
    });

    clientWs.on('close', () => {
      closed = true;
      if (activeSession) {
        try {
          activeSession.close();
        } catch {
          // Ignore close error
        }
      }
    });
  });

  liveTranslateWss.on('connection', async (clientWs: WebSocket, req: http.IncomingMessage) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({
          error: 'Gemini API key is missing. Please configure GEMINI_API_KEY in Settings > Secrets.',
        })
      );
      clientWs.close();
      return;
    }

    const url = new URL(req.url || '/ws/live-translate', 'http://localhost');
    const requestedLang = url.searchParams.get('targetLang') || 'es';
    const targetLanguageCode = ALLOWED_TARGET_LANGUAGES.has(requestedLang)
      ? requestedLang
      : 'es';
    const requestedVoice = url.searchParams.get('voice') || 'mirror';
    const presetVoice =
      requestedVoice !== 'mirror' && ALLOWED_VOICES.has(requestedVoice)
        ? requestedVoice
        : null;

    let closed = false;
    let activeSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const sessionPromise = liveAi.live
      .connect({
        model: 'gemini-4-live-translate',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          translationConfig: {
            targetLanguageCode,
            echoTargetLanguage: false,
          },
          ...(presetVoice
            ? {
                speechConfig: {
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: presetVoice } },
                },
              }
            : {}),
        },
        callbacks: {
          onopen: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  ready: true,
                  model: 'gemini-4-live-translate',
                  targetLanguageCode,
                })
              );
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err: unknown) => {
            const formatted = formatGeminiError(err);
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ error: formatted.message }));
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.close();
            }
          },
        },
      })
      .then((session) => {
        activeSession = session;
        if (closed) {
          session.close();
        }
        return session;
      })
      .catch((err) => {
        const formatted = formatGeminiError(err);
        if (!closed && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ error: formatted.message }));
          clientWs.close();
        }
        return null;
      });

    clientWs.on('message', async (rawData) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(rawData.toString()) as { audio?: string };
        const session = activeSession ?? (await sessionPromise);
        if (!session || closed) return;
        if (typeof parsed.audio === 'string' && parsed.audio.length > 0) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed messages
      }
    });

    clientWs.on('close', () => {
      closed = true;
      if (activeSession) {
        try {
          activeSession.close();
        } catch {
          // Ignore close error
        }
      }
    });
  });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws/live-voice') {
      liveVoiceWss.handleUpgrade(request, socket, head, (ws) => {
        liveVoiceWss.emit('connection', ws, request);
      });
    } else if (pathname === '/ws/live-translate') {
      liveTranslateWss.handleUpgrade(request, socket, head, (ws) => {
        liveTranslateWss.emit('connection', ws, request);
      });
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Cosmic Frontlines server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
