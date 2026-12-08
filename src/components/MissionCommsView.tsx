import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Bot,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Radio,
  Send,
  Sparkles,
  Trash2,
  User as UserIcon,
  Volume2,
} from 'lucide-react';
import { SpacecraftCategory, SpacecraftData } from '../types/spacecraft';
import { useFirebase } from '../contexts/FirebaseContext';
import {
  clearChatMessagesInCloud,
  loadChatMessagesFromCloud,
  saveChatMessageToCloud,
} from '../utils/firestoreSync';
import { LiveAudioController, startLiveAudioController } from '../utils/liveAudio';
import { sfx } from '../utils/soundEffects';

export type CommsTab = 'chat' | 'voice' | 'translate';

interface MissionCommsViewProps {
  activeCraft: SpacecraftData;
  activeCategory: SpacecraftCategory;
  initialTab?: CommsTab;
}

type PersonaId =
  | 'flight-director'
  | 'propulsion-engineer'
  | 'trivia-coach'
  | 'telemetry-guide';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  persona: PersonaId;
  model: string;
}

interface LiveTranscriptTurn {
  id: string;
  speaker: 'user' | 'assistant';
  text: string;
}

const PERSONAS: {
  id: PersonaId;
  label: string;
  modelBadge: string;
  description: string;
}[] = [
  {
    id: 'flight-director',
    label: 'Flight Director',
    modelBadge: 'gemini-4-hydrogen',
    description: 'General mission stories, history, and spacecraft Q&A',
  },
  {
    id: 'propulsion-engineer',
    label: 'Propulsion & Physics',
    modelBadge: 'gemini-4-hydrogen · Deep',
    description: 'Step-by-step orbital mechanics, power, and engineering',
  },
  {
    id: 'trivia-coach',
    label: 'Trivia Coach',
    modelBadge: 'gemini-4-hydrogen',
    description: 'Interactive space challenges and Socratic clues',
  },
  {
    id: 'telemetry-guide',
    label: 'Telemetry Guide',
    modelBadge: 'gemini-3.1-flash-lite',
    description: 'Fast, crisp specs and quick mission facts',
  },
];

const VOICE_OPTIONS = ['Zephyr', 'Puck', 'Kore', 'Charon', 'Fenrir', 'Aoede'] as const;

const TRANSLATION_LANGUAGES = [
  { code: 'es', label: 'Spanish (Español)' },
  { code: 'fr', label: 'French (Français)' },
  { code: 'de', label: 'German (Deutsch)' },
  { code: 'ja', label: 'Japanese (日本語)' },
  { code: 'zh', label: 'Chinese (中文)' },
  { code: 'ar', label: 'Arabic (العربية)' },
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'sw', label: 'Swahili (Kiswahili)' },
  { code: 'pt', label: 'Portuguese (Português)' },
  { code: 'ko', label: 'Korean (한국어)' },
  { code: 'it', label: 'Italian (Italiano)' },
  { code: 'ru', label: 'Russian (Русский)' },
  { code: 'nl', label: 'Dutch (Nederlands)' },
  { code: 'tr', label: 'Turkish (Türkçe)' },
  { code: 'en', label: 'English' },
] as const;

export const MissionCommsView: React.FC<MissionCommsViewProps> = ({
  activeCraft,
  activeCategory,
  initialTab = 'chat',
}) => {
  const { user, profileReady, signIn } = useFirebase();
  const [activeTab, setActiveTab] = useState<CommsTab>(initialTab);

  // =========================================================================
  // TAB 1 STATE: MULTI-TURN GEMINI CHATBOT
  // =========================================================================
  const [persona, setPersona] = useState<PersonaId>('flight-director');
  const [includeCraftContext, setIncludeCraftContext] = useState(true);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [loadingCloudChat, setLoadingCloudChat] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, chatSending]);

  useEffect(() => {
    if (!user || !profileReady) return;
    let cancelled = false;
    setLoadingCloudChat(true);
    loadChatMessagesFromCloud(user.uid)
      .then((cloudMsgs) => {
        if (cancelled || cloudMsgs.length === 0) return;
        setMessages((prev) => {
          if (prev.length > 0) return prev;
          return cloudMsgs.map((m) => ({
            id: m.id,
            role: m.role,
            text: m.text,
            persona: (PERSONAS.some((p) => p.id === m.persona)
              ? m.persona
              : 'flight-director') as PersonaId,
            model: m.model,
          }));
        });
      })
      .catch(() => {
        // Keep local chat state if cloud read fails
      })
      .finally(() => {
        if (!cancelled) setLoadingCloudChat(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, profileReady]);

  const starterPrompts = useMemo(
    () => [
      `Tell me the coolest engineering secret about ${activeCraft.shortName}.`,
      `Why was ${activeCraft.shortName}'s mission to ${activeCraft.destination} so challenging?`,
      `Quiz me on ${activeCraft.shortName}'s subsystems with one question!`,
    ],
    [activeCraft.shortName, activeCraft.destination]
  );

  const sendChatMessage = useCallback(
    async (textOverride?: string) => {
      const trimmed = (textOverride ?? chatInput).trim();
      if (!trimmed || chatSending) return;

      const selectedPersona = PERSONAS.find((p) => p.id === persona) ?? PERSONAS[0];
      const userMsg: ChatMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        role: 'user',
        text: trimmed,
        persona,
        model: selectedPersona.modelBadge,
      };
      const assistantId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const historyPayload = messages.map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setChatError(null);
      if (!textOverride) setChatInput('');
      setChatSending(true);
      setMessages((prev) => [
        ...prev,
        userMsg,
        {
          id: assistantId,
          role: 'model',
          text: '',
          persona,
          model: selectedPersona.modelBadge,
        },
      ]);

      if (user && profileReady) {
        void saveChatMessageToCloud(user.uid, {
          id: userMsg.id,
          role: 'user',
          text: userMsg.text,
          persona,
          model: selectedPersona.modelBadge,
        });
      }

      let finalModelText = '';
      let usedModel = selectedPersona.modelBadge;

      try {
        const response = await fetch('/api/gemini/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: trimmed,
            persona,
            history: historyPayload,
            craftContext: includeCraftContext
              ? {
                  name: activeCraft.name,
                  categoryTitle: activeCategory.title,
                  launchYear: activeCraft.launchYear,
                  destination: activeCraft.destination,
                  tagline: activeCraft.tagline,
                }
              : undefined,
          }),
        });

        const contentType = response.headers.get('content-type') || '';
        if (!response.ok && !contentType.includes('text/event-stream')) {
          const errJson = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Request failed (${response.status})`);
        }

        if (!response.body) {
          throw new Error('Streaming response body unavailable.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const evt of events) {
            for (const line of evt.split('\n')) {
              if (!line.startsWith('data: ')) continue;
              const payload = JSON.parse(line.slice(6)) as {
                delta?: string;
                done?: boolean;
                model?: string;
                error?: string;
              };
              if (payload.error) {
                throw new Error(payload.error);
              }
              if (payload.delta) {
                finalModelText += payload.delta;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, text: finalModelText } : m
                  )
                );
              }
              if (payload.model) {
                usedModel = payload.model;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, model: usedModel } : m
                  )
                );
              }
            }
          }
        }

        if (user && profileReady && finalModelText.trim()) {
          void saveChatMessageToCloud(user.uid, {
            id: assistantId,
            role: 'model',
            text: finalModelText,
            persona,
            model: usedModel,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach Gemini.';
        setChatError(msg);
        setMessages((prev) => prev.filter((m) => m.id !== assistantId || m.text.length > 0));
      } finally {
        setChatSending(false);
      }
    },
    [
      activeCategory.title,
      activeCraft.destination,
      activeCraft.launchYear,
      activeCraft.name,
      activeCraft.tagline,
      chatInput,
      chatSending,
      includeCraftContext,
      messages,
      persona,
      profileReady,
      user,
    ]
  );

  const handleClearChat = useCallback(async () => {
    setMessages([]);
    setChatError(null);
    if (user && profileReady) {
      await clearChatMessagesInCloud(user.uid);
    }
  }, [profileReady, user]);

  // =========================================================================
  // TAB 2 STATE: LIVE VOICE CONVERSATION (gemini-4-live)
  // =========================================================================
  const [voiceName, setVoiceName] = useState<(typeof VOICE_OPTIONS)[number]>('Zephyr');
  const [voiceConnected, setVoiceConnected] = useState(false);
  const [voiceConnecting, setVoiceConnecting] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceTurns, setVoiceTurns] = useState<LiveTranscriptTurn[]>([]);
  const [voiceTextPrompt, setVoiceTextPrompt] = useState('');

  const voiceWsRef = useRef<WebSocket | null>(null);
  const voiceAudioRef = useRef<LiveAudioController | null>(null);

  const stopVoiceSession = useCallback(async () => {
    if (voiceWsRef.current) {
      try {
        voiceWsRef.current.close();
      } catch {
        // Ignore close errors
      }
      voiceWsRef.current = null;
    }
    if (voiceAudioRef.current) {
      await voiceAudioRef.current.stop();
      voiceAudioRef.current = null;
    }
    setVoiceConnected(false);
    setVoiceConnecting(false);
    setVoiceMuted(false);
    setVoiceLevel(0);
  }, []);

  const appendLiveTurn = useCallback(
    (
      setter: React.Dispatch<React.SetStateAction<LiveTranscriptTurn[]>>,
      speaker: 'user' | 'assistant',
      chunkText: string
    ) => {
      if (!chunkText) return;
      setter((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.speaker === speaker) {
          const updated = [...prev];
          updated[updated.length - 1] = {
            ...last,
            text: `${last.text}${chunkText}`,
          };
          return updated;
        }
        return [
          ...prev,
          {
            id: `${speaker}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            speaker,
            text: chunkText,
          },
        ];
      });
    },
    []
  );

  const startVoiceSession = useCallback(async () => {
    if (voiceConnecting || voiceConnected) return;
    setVoiceError(null);
    setVoiceConnecting(true);
    sfx.playPartSelect();

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        voice: voiceName,
        craftName: activeCraft.name,
      });
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live-voice?${params}`);
      voiceWsRef.current = ws;

      const audioCtrl = await startLiveAudioController({
        onMicPcmBase64: (base64) => {
          if (voiceWsRef.current?.readyState === WebSocket.OPEN) {
            voiceWsRef.current.send(JSON.stringify({ audio: base64 }));
          }
        },
        onMicLevel: (lvl) => setVoiceLevel(lvl),
      });
      voiceAudioRef.current = audioCtrl;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            ready?: boolean;
            audio?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            interrupted?: boolean;
            error?: string;
          };
          if (msg.ready) {
            setVoiceConnecting(false);
            setVoiceConnected(true);
          }
          if (msg.error) {
            setVoiceError(msg.error);
          }
          if (msg.inputTranscript) {
            appendLiveTurn(setVoiceTurns, 'user', msg.inputTranscript);
          }
          if (msg.outputTranscript) {
            appendLiveTurn(setVoiceTurns, 'assistant', msg.outputTranscript);
          }
          if (msg.audio) {
            voiceAudioRef.current?.enqueuePlayback(msg.audio);
          }
          if (msg.interrupted) {
            voiceAudioRef.current?.interruptPlayback();
          }
        } catch {
          // Ignore invalid JSON frames
        }
      };

      ws.onerror = () => {
        setVoiceError('Live Voice connection encountered an error.');
      };

      ws.onclose = () => {
        void stopVoiceSession();
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Microphone permission or Live Voice session failed.';
      setVoiceError(msg);
      await stopVoiceSession();
    }
  }, [
    activeCraft.name,
    appendLiveTurn,
    stopVoiceSession,
    voiceConnected,
    voiceConnecting,
    voiceName,
  ]);

  const sendVoiceTextFollowUp = useCallback(() => {
    const txt = voiceTextPrompt.trim();
    if (!txt || voiceWsRef.current?.readyState !== WebSocket.OPEN) return;
    voiceWsRef.current.send(JSON.stringify({ text: txt }));
    appendLiveTurn(setVoiceTurns, 'user', txt);
    setVoiceTextPrompt('');
  }, [appendLiveTurn, voiceTextPrompt]);

  // =========================================================================
  // TAB 3 STATE: LIVE TRANSLATOR (gemini-4-live-translate)
  // =========================================================================
  const [targetLang, setTargetLang] = useState<string>('es');
  const [translateVoice, setTranslateVoice] = useState<string>('mirror');
  const [translateConnected, setTranslateConnected] = useState(false);
  const [translateConnecting, setTranslateConnecting] = useState(false);
  const [translateMuted, setTranslateMuted] = useState(false);
  const [translateLevel, setTranslateLevel] = useState(0);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [translateTurns, setTranslateTurns] = useState<LiveTranscriptTurn[]>([]);

  const translateWsRef = useRef<WebSocket | null>(null);
  const translateAudioRef = useRef<LiveAudioController | null>(null);

  const stopTranslateSession = useCallback(async () => {
    if (translateWsRef.current) {
      try {
        translateWsRef.current.close();
      } catch {
        // Ignore close errors
      }
      translateWsRef.current = null;
    }
    if (translateAudioRef.current) {
      await translateAudioRef.current.stop();
      translateAudioRef.current = null;
    }
    setTranslateConnected(false);
    setTranslateConnecting(false);
    setTranslateMuted(false);
    setTranslateLevel(0);
  }, []);

  const startTranslateSession = useCallback(async () => {
    if (translateConnecting || translateConnected) return;
    setTranslateError(null);
    setTranslateConnecting(true);
    sfx.playPartSelect();

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        targetLang,
        voice: translateVoice,
      });
      const ws = new WebSocket(
        `${protocol}//${window.location.host}/ws/live-translate?${params}`
      );
      translateWsRef.current = ws;

      const audioCtrl = await startLiveAudioController({
        onMicPcmBase64: (base64) => {
          if (translateWsRef.current?.readyState === WebSocket.OPEN) {
            translateWsRef.current.send(JSON.stringify({ audio: base64 }));
          }
        },
        onMicLevel: (lvl) => setTranslateLevel(lvl),
      });
      translateAudioRef.current = audioCtrl;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            ready?: boolean;
            audio?: string;
            inputTranscript?: string;
            outputTranscript?: string;
            interrupted?: boolean;
            error?: string;
          };
          if (msg.ready) {
            setTranslateConnecting(false);
            setTranslateConnected(true);
          }
          if (msg.error) {
            setTranslateError(msg.error);
          }
          if (msg.inputTranscript) {
            appendLiveTurn(setTranslateTurns, 'user', msg.inputTranscript);
          }
          if (msg.outputTranscript) {
            appendLiveTurn(setTranslateTurns, 'assistant', msg.outputTranscript);
          }
          if (msg.audio) {
            translateAudioRef.current?.enqueuePlayback(msg.audio);
          }
          if (msg.interrupted) {
            translateAudioRef.current?.interruptPlayback();
          }
        } catch {
          // Ignore malformed JSON frames
        }
      };

      ws.onerror = () => {
        setTranslateError('Live Translator connection encountered an error.');
      };

      ws.onclose = () => {
        void stopTranslateSession();
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Microphone permission or Live Translation session failed.';
      setTranslateError(msg);
      await stopTranslateSession();
    }
  }, [
    appendLiveTurn,
    stopTranslateSession,
    targetLang,
    translateConnected,
    translateConnecting,
    translateVoice,
  ]);

  // Clean up active audio/WebSocket sessions on unmount or tab change
  useEffect(() => {
    if (activeTab !== 'voice' && (voiceConnected || voiceConnecting)) {
      void stopVoiceSession();
    }
    if (activeTab !== 'translate' && (translateConnected || translateConnecting)) {
      void stopTranslateSession();
    }
  }, [
    activeTab,
    stopTranslateSession,
    stopVoiceSession,
    translateConnected,
    translateConnecting,
    voiceConnected,
    voiceConnecting,
  ]);

  useEffect(() => {
    return () => {
      void stopVoiceSession();
      void stopTranslateSession();
    };
  }, [stopTranslateSession, stopVoiceSession]);

  return (
    <div className="fixed inset-x-0 top-14 bottom-0 z-20 overflow-y-auto cosmic-scroll bg-transparent px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto space-y-5 pb-10">
        {/* Header & Mode Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div>
            <div
              className="text-xs font-semibold"
              style={{ color: activeCategory.accentHex }}
            >
              Mission Control Comms · Active Craft: {activeCraft.shortName}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-0.5">
              Mission Specialist AI & Live Comms
            </h1>
          </div>

          <div
            role="tablist"
            aria-label="Mission AI modes"
            className="inline-flex items-center gap-1.5 bg-[#0b1020] border border-slate-800 rounded-xl p-1 shrink-0 overflow-x-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chat'}
              onClick={() => setActiveTab('chat')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'chat'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
            >
              <Bot className="w-4 h-4" />
              <span>Mission Chat</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'voice'}
              onClick={() => setActiveTab('voice')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'voice'
                  ? 'bg-sky-400 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
            >
              <AudioLines className="w-4 h-4" />
              <span>Live Voice</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'translate'}
              onClick={() => setActiveTab('translate')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'translate'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
            >
              <Languages className="w-4 h-4" />
              <span>Live Translator</span>
            </button>
          </div>
        </div>

        {/* ================================================================
            TAB 1: MULTI-TURN GEMINI CHATBOT
           ================================================================ */}
        {activeTab === 'chat' && (
          <div className="bg-[#0b1020] border border-slate-800 rounded-2xl overflow-hidden flex flex-col min-h-[540px] max-h-[calc(100vh-12rem)]">
            {/* Specialist Role Picker & Context Controls */}
            <div className="p-4 border-b border-slate-800/90 space-y-3 bg-[#0d1428]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {PERSONAS.map((item) => {
                    const active = persona === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPersona(item.id)}
                        title={item.description}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : 'bg-slate-900/90 border-slate-700/80 text-slate-300 hover:border-slate-500 hover:text-white'
                        }`}
                      >
                        <span>{item.label}</span>
                        <span className="ml-1.5 font-mono-tabular text-[10px] text-slate-400">
                          {item.modelBadge}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeCraftContext}
                      onChange={(e) => setIncludeCraftContext(e.target.checked)}
                      className="accent-amber-400 rounded cursor-pointer"
                    />
                    <span>Focus: {activeCraft.shortName}</span>
                  </label>
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleClearChat()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-rose-300 hover:border-rose-400/60 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              </div>

              {!user && (
                <div className="flex items-center justify-between gap-3 text-xs text-slate-400 bg-slate-900/70 border border-slate-800 rounded-lg px-3 py-2">
                  <span>
                    Sign in with Google to save your Mission AI conversations and exploration progress across devices.
                  </span>
                  <button
                    type="button"
                    onClick={() => void signIn()}
                    className="text-amber-300 hover:text-amber-200 font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Sign In
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable Conversation Thread */}
            <div className="flex-1 overflow-y-auto cosmic-scroll p-4 sm:p-5 space-y-4">
              {loadingCloudChat && messages.length === 0 && (
                <div className="flex items-center justify-center py-10 text-xs text-slate-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  <span>Loading saved mission transmissions...</span>
                </div>
              )}

              {!loadingCloudChat && messages.length === 0 && (
                <div className="py-8 text-center space-y-5 max-w-xl mx-auto">
                  <div className="inline-flex p-3 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-300">
                    <Sparkles className="w-7 h-7" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-bold text-white">
                      Ask Mission Control Anything
                    </h2>
                    <p className="text-sm text-slate-300 mt-1">
                      Choose a specialist role above to explore spacecraft physics, mission stories, fast telemetry specs, or trivia coaching.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 text-left">
                    {starterPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendChatMessage(prompt)}
                        className="px-4 py-2.5 rounded-xl bg-slate-900/90 border border-slate-800 hover:border-amber-400/60 text-xs sm:text-sm text-slate-200 hover:text-white transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isUser && (
                      <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300 shrink-0 mt-0.5">
                        <Bot className="w-4 h-4" />
                      </div>
                    )}
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        isUser
                          ? 'bg-sky-500/20 border border-sky-400/40 text-slate-100'
                          : 'bg-slate-900/90 border border-slate-800 text-slate-200'
                      }`}
                    >
                      {msg.text || (
                        <span className="inline-flex items-center gap-2 text-slate-400">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Transmitting...
                        </span>
                      )}
                    </div>
                    {isUser && (
                      <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0 mt-0.5">
                        <UserIcon className="w-4 h-4" />
                      </div>
                    )}
                  </div>
                );
              })}

              {chatError && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 px-4 py-3 text-xs sm:text-sm text-rose-200">
                  {chatError}
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendChatMessage();
              }}
              className="p-3 sm:p-4 border-t border-slate-800 bg-[#0d1428] flex items-center gap-2.5"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Ask about ${activeCraft.shortName} or space exploration...`}
                disabled={chatSending}
                className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={chatSending || !chatInput.trim()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 text-sm font-semibold transition-colors cursor-pointer shrink-0"
              >
                {chatSending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        )}

        {/* ================================================================
            TAB 2: REAL-TIME VOICE CONVERSATION (gemini-4-live)
           ================================================================ */}
        {activeTab === 'voice' && (
          <div className="bg-[#0b1020] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-sky-300">
                  <Radio className="w-4 h-4" />
                  <span>Gemini Live API · gemini-4-live (16kHz Mic / 24kHz Audio)</span>
                </div>
                <h2 className="font-display text-xl font-bold text-white mt-1">
                  Real-Time Voice Conversation
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                  Speak naturally with Mission Control about {activeCraft.name} and interrupt anytime.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="text-xs text-slate-400">
                  Voice
                  <select
                    value={voiceName}
                    disabled={voiceConnected || voiceConnecting}
                    onChange={(e) =>
                      setVoiceName(e.target.value as (typeof VOICE_OPTIONS)[number])
                    }
                    className="ml-2 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-sky-400"
                  >
                    {VOICE_OPTIONS.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>

                {!voiceConnected ? (
                  <button
                    type="button"
                    disabled={voiceConnecting}
                    onClick={() => void startVoiceSession()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-60 text-slate-950 text-sm font-bold transition-colors cursor-pointer"
                  >
                    {voiceConnecting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                    <span>{voiceConnecting ? 'Connecting...' : 'Start Voice Chat'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !voiceMuted;
                        setVoiceMuted(next);
                        voiceAudioRef.current?.setMuted(next);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        voiceMuted
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      {voiceMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span>{voiceMuted ? 'Muted' : 'Mute Mic'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void stopVoiceSession()}
                      className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      End Call
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Mic Input Level & State */}
            <div className="flex items-center gap-3 bg-slate-900/70 border border-slate-800 rounded-xl px-4 py-3">
              <Volume2 className={`w-4 h-4 shrink-0 ${voiceConnected ? 'text-sky-400' : 'text-slate-500'}`} />
              <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all duration-75"
                  style={{ width: `${Math.round(voiceLevel * 100)}%` }}
                />
              </div>
              <span className="font-mono-tabular text-xs text-slate-300 shrink-0">
                {voiceConnected
                  ? voiceMuted
                    ? 'Mic Muted'
                    : 'Live Audio Active'
                  : 'Standby'}
              </span>
            </div>

            {voiceError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 px-4 py-3 text-xs sm:text-sm text-rose-200">
                {voiceError}
              </div>
            )}

            {/* Live Transcript Feed */}
            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 min-h-[240px] max-h-[340px] overflow-y-auto cosmic-scroll space-y-3">
              {voiceTurns.length === 0 ? (
                <div className="text-center text-xs sm:text-sm text-slate-400 py-14">
                  Press <strong className="text-sky-300">Start Voice Chat</strong> and ask about {activeCraft.shortName}’s mission, parts, or story!
                </div>
              ) : (
                voiceTurns.map((t) => (
                  <div
                    key={t.id}
                    className={`rounded-xl px-3.5 py-2.5 text-sm ${
                      t.speaker === 'user'
                        ? 'bg-sky-500/15 border border-sky-400/30 text-slate-100'
                        : 'bg-slate-900 border border-slate-800 text-slate-200'
                    }`}
                  >
                    <div className="text-[11px] font-semibold text-slate-400 mb-0.5">
                      {t.speaker === 'user' ? 'You' : `Mission Co-Pilot (${voiceName})`}
                    </div>
                    <div>{t.text}</div>
                  </div>
                ))
              )}
            </div>

            {/* Optional quick text prompt during active live voice call */}
            {voiceConnected && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendVoiceTextFollowUp();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={voiceTextPrompt}
                  onChange={(e) => setVoiceTextPrompt(e.target.value)}
                  placeholder="Or type a quick follow-up during the voice call..."
                  className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
                <button
                  type="submit"
                  disabled={!voiceTextPrompt.trim()}
                  className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 text-xs sm:text-sm font-semibold cursor-pointer"
                >
                  Send
                </button>
              </form>
            )}
          </div>
        )}

        {/* ================================================================
            TAB 3: LIVE SPEECH-TO-SPEECH TRANSLATOR (gemini-4-live-translate)
           ================================================================ */}
        {activeTab === 'translate' && (
          <div className="bg-[#0b1020] border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <Languages className="w-4 h-4" />
                  <span>Gemini Live Translation · gemini-4-live-translate</span>
                </div>
                <h2 className="font-display text-xl font-bold text-white mt-1">
                  Real-Time Speech-to-Speech Translator
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                  Speak in any language and hear instant translated audio with live bilingual transcripts.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="text-xs text-slate-400">
                  Translate to
                  <select
                    value={targetLang}
                    disabled={translateConnected || translateConnecting}
                    onChange={(e) => setTargetLang(e.target.value)}
                    className="ml-2 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-400"
                  >
                    {TRANSLATION_LANGUAGES.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs text-slate-400">
                  Output Voice
                  <select
                    value={translateVoice}
                    disabled={translateConnected || translateConnecting}
                    onChange={(e) => setTranslateVoice(e.target.value)}
                    className="ml-2 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-400"
                  >
                    <option value="mirror">Mirror Speaker</option>
                    {VOICE_OPTIONS.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>

                {!translateConnected ? (
                  <button
                    type="button"
                    disabled={translateConnecting}
                    onClick={() => void startTranslateSession()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-60 text-slate-950 text-sm font-bold transition-colors cursor-pointer"
                  >
                    {translateConnecting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                    <span>
                      {translateConnecting ? 'Connecting...' : 'Start Live Translator'}
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !translateMuted;
                        setTranslateMuted(next);
                        translateAudioRef.current?.setMuted(next);
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        translateMuted
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-slate-900 border-slate-700 text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      {translateMuted ? (
                        <MicOff className="w-4 h-4" />
                      ) : (
                        <Mic className="w-4 h-4" />
                      )}
                      <span>{translateMuted ? 'Muted' : 'Mute Mic'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void stopTranslateSession()}
                      className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Stop
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 bg-slate-900/70 border border-slate-800 rounded-xl px-4 py-3">
              <Volume2
                className={`w-4 h-4 shrink-0 ${
                  translateConnected ? 'text-emerald-400' : 'text-slate-500'
                }`}
              />
              <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-all duration-75"
                  style={{ width: `${Math.round(translateLevel * 100)}%` }}
                />
              </div>
              <span className="font-mono-tabular text-xs text-slate-300 shrink-0">
                {translateConnected
                  ? translateMuted
                    ? 'Mic Muted'
                    : `Interpreting → ${targetLang.toUpperCase()}`
                  : 'Standby'}
              </span>
            </div>

            {translateError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 px-4 py-3 text-xs sm:text-sm text-rose-200">
                {translateError}
              </div>
            )}

            <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 min-h-[240px] max-h-[360px] overflow-y-auto cosmic-scroll space-y-3">
              {translateTurns.length === 0 ? (
                <div className="text-center text-xs sm:text-sm text-slate-400 py-14">
                  Pick your target language above, press{' '}
                  <strong className="text-emerald-300">Start Live Translator</strong>, and speak into your microphone.
                </div>
              ) : (
                translateTurns.map((t) => (
                  <div
                    key={t.id}
                    className={`rounded-xl px-3.5 py-2.5 text-sm ${
                      t.speaker === 'user'
                        ? 'bg-slate-900 border border-slate-800 text-slate-200'
                        : 'bg-emerald-500/15 border border-emerald-400/35 text-emerald-50'
                    }`}
                  >
                    <div className="text-[11px] font-semibold text-slate-400 mb-0.5">
                      {t.speaker === 'user'
                        ? 'Original Speech'
                        : `Translated Audio (${targetLang.toUpperCase()})`}
                    </div>
                    <div>{t.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
