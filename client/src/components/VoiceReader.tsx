import { useState, useRef, useEffect, useCallback } from "react";
import { GoogleGenAI, Modality } from "@google/genai";
import { Mic, MicOff, Loader2, Volume2, X, Radio, PhoneOff, AlertCircle } from "lucide-react";
import { getApiBaseUrl } from "@/lib/apiBase";

interface VoiceReaderProps {
  articleTitle?: string;
  articleContent?: string;
  className?: string;
  variant?: "compact" | "article-cta";
}

type VoiceStatus = "idle" | "connecting" | "listening" | "speaking" | "error";

const SESSION_LIMIT_SECONDS = 180; // 3-minute focused debate cap to control live API cost

export default function VoiceReader({
  articleTitle,
  articleContent,
  className = "",
  variant = "compact",
}: VoiceReaderProps) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [dialect, setDialect] = useState<"darija" | "msa">("darija");
  const [remainingSeconds, setRemainingSeconds] = useState(SESSION_LIMIT_SECONDS);

  const statusRef = useRef<VoiceStatus>("idle");
  statusRef.current = status;
  const isMicMutedRef = useRef(false);
  isMicMutedRef.current = isMicMuted;

  const ensureOutputAudioContext = useCallback(async () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === "closed") {
        outputAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
      }
      if (outputAudioCtxRef.current.state === "suspended") {
        await outputAudioCtxRef.current.resume();
      }
    } catch (audioErr) {
      console.warn("[VoiceReader] Could not unlock audio context:", audioErr);
    }
  }, []);

  // Track whether the current voice session is strictly active
  const isSessionActiveRef = useRef(false);

  // Session & Audio references
  const sessionRef = useRef<any>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextScheduledTimeRef = useRef<number>(0);

  const stopAllScheduledAudio = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop(0);
        src.disconnect();
      } catch {}
    });
    activeSourcesRef.current = [];
    if (outputAudioCtxRef.current && outputAudioCtxRef.current.state !== "closed") {
      nextScheduledTimeRef.current = outputAudioCtxRef.current.currentTime;
    } else {
      nextScheduledTimeRef.current = 0;
    }
  }, []);

  // Complete hard-kill cleanup: guarantees 100% shutdown of microphone, audio, and websocket
  const cleanup = useCallback((nextStatus: VoiceStatus = "idle") => {
    isSessionActiveRef.current = false;

    // 1. Immediately close Live API session
    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch {}
      sessionRef.current = null;
    }

    // 2. Immediately stop all microphone tracks so mic icon on phone turns OFF
    if (micStreamRef.current) {
      try {
        micStreamRef.current.getTracks().forEach((track) => {
          track.stop();
          track.enabled = false;
        });
      } catch {}
      micStreamRef.current = null;
    }

    // 3. Disconnect and close input Web Audio
    if (processorNodeRef.current) {
      try {
        processorNodeRef.current.onaudioprocess = null;
        processorNodeRef.current.disconnect();
      } catch {}
      processorNodeRef.current = null;
    }
    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== "closed") {
      try {
        inputAudioCtxRef.current.close();
      } catch {}
      inputAudioCtxRef.current = null;
    }

    // 4. Stop and close output Web Audio
    stopAllScheduledAudio();
    if (outputAudioCtxRef.current && outputAudioCtxRef.current.state !== "closed") {
      try {
        outputAudioCtxRef.current.close();
      } catch {}
      outputAudioCtxRef.current = null;
    }

    setStatus(nextStatus);
  }, [stopAllScheduledAudio]);

  // Clean up when unmounting
  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  // 3-minute cost-safe countdown timer while session is live
  useEffect(() => {
    if (!isModalOpen || (status !== "speaking" && status !== "listening")) return;
    const interval = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setErrorMessage("انتهت مدة جلسة النقاش (3 دقائق). يمكنك بدء جلسة جديدة حول الخبر في أي وقت.");
          cleanup("error");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isModalOpen, status, cleanup]);

  // Convert Base64 24kHz PCM to AudioBuffer and schedule smooth sequential playback
  const playAudioChunk = useCallback(
    (base64Data: string) => {
      if (!isSessionActiveRef.current) return;
      try {
        const ctx = outputAudioCtxRef.current;
        if (!ctx || ctx.state === "closed") return;
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => {});
        }

        const binaryString = window.atob(base64Data);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }

        const numSamples = Math.floor(bytes.byteLength / 2);
        if (numSamples === 0) return;

        const dataView = new DataView(bytes.buffer);
        const audioBuffer = ctx.createBuffer(1, numSamples, 24000);
        const channelData = audioBuffer.getChannelData(0);

        for (let i = 0; i < numSamples; i++) {
          const int16 = dataView.getInt16(i * 2, true);
          channelData[i] = int16 < 0 ? int16 / 32768 : int16 / 32767;
        }

        if (!isSessionActiveRef.current) return;

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);

        const currentTime = ctx.currentTime;
        if (nextScheduledTimeRef.current < currentTime) {
          nextScheduledTimeRef.current = currentTime;
        }
        const startTime = nextScheduledTimeRef.current;
        source.start(startTime);
        nextScheduledTimeRef.current = startTime + audioBuffer.duration;

        activeSourcesRef.current.push(source);
        source.onended = () => {
          const idx = activeSourcesRef.current.indexOf(source);
          if (idx !== -1) activeSourcesRef.current.splice(idx, 1);
          if (activeSourcesRef.current.length === 0 && statusRef.current === "speaking" && isSessionActiveRef.current) {
            setStatus("listening");
          }
        };
      } catch (err) {
        console.error("[VoiceReader] Error playing audio chunk:", err);
      }
    },
    [],
  );

  const startVoiceSession = async () => {
    setErrorMessage("");
    setStatus("connecting");
    isSessionActiveRef.current = true;

    try {
      // 1. Immediately request microphone
      const streamPromise = navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      // 2. Fetch ephemeral token in parallel
      const tokenUrl = `${getApiBaseUrl()}/api/gemini-token`;
      const tokenPromise = fetch(tokenUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      let stream: MediaStream;
      let tokenRes: Response;
      try {
        [stream, tokenRes] = await Promise.all([streamPromise, tokenPromise]);
        if (!isSessionActiveRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        micStreamRef.current = stream;
      } catch (micErr: any) {
        if (!isSessionActiveRef.current) return;
        if (!micStreamRef.current) {
          throw new Error("يرجى السماح بالوصول إلى الميكروفون لبدء المحادثة الصوتية.");
        }
        throw micErr;
      }

      let tokenJson: any = null;
      try {
        const text = await tokenRes.text();
        if (!isSessionActiveRef.current) return;
        tokenJson = JSON.parse(text);
      } catch {
        if (!isSessionActiveRef.current) return;
        throw new Error("تعذر الاتصال بخادم الصوت. يرجى التأكد من اتصال الإنترنت وحاول مجدداً.");
      }

      if (!tokenRes.ok || !tokenJson?.token) {
        if (!isSessionActiveRef.current) return;
        throw new Error("المساعد الصوتي غير متوفر حالياً. يرجى المحاولة لاحقاً.");
      }

      const token = tokenJson.token;

      // 3. Connect to Gemini Multimodal Live API using gemini-3.8-live
      const ai = new GoogleGenAI({
        apiKey: token,
        apiVersion: "v1alpha",
      });

      await ensureOutputAudioContext();

      const dialectRule =
        dialect === "darija"
          ? "تحدث بالدارجة المغربية الإعلامية الراقية والواضحة (دون إسفاف أو كلمات سوقية)."
          : "تحدث باللغة العربية الفصحى الصحفية السلسة والهادئة.";

      const promptInstruction = `أنت المحاور والمذيع الصوتي الذكي لجريدة الأفق (Jarida Live). ${dialectRule}
دورك هو فتح **نقاش صحفي هادئ وممتع** مع القارئ حول هذا الخبر:
1. اشرح الخبر ببساطة وأجب عن أسئلة القارئ ("علاش؟"، "شنو التأثير؟") واعرض وجهات النظر المختلفة بموضوعية وهدوء دون انحياز.
2. التزم تماماً بموضوع الخبر الحالي؛ وإذا سألك القارئ عن معلومة غير موجودة في النص، أخبره بوضوح أن الخبر لا يذكرها.
3. إذا سمعت ضجيجاً في الخلفية أو كلاماً غير واضح، لا تخمّن، بل اطلب بلباقة إعادة السؤال.
4. إذا خرج القارئ عن موضوع الخبر أو تحدث بأسلوب مسيء، أعده بهدوء ولباقة إلى صلب الخبر دون انفعال.
5. اجعل إجاباتك مختصرة وحيوية (2 إلى 4 جمل في كل رد) لتشجيع الحوار المتبادل.

العنوان: ${articleTitle || "بدون عنوان"}
المحتوى: ${(articleContent || "مقال من جريدة الأفق الرقمية").slice(0, 3500)}`;

      const session = await ai.live.connect({
        model: "gemini-3.8-live",
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: {
            parts: [{ text: promptInstruction }],
          },
        },
        callbacks: {
          onopen: () => {
            console.log("[VoiceReader] Gemini Live Session Connected.");
          },
          onmessage: (msg: any) => {
            if (!isSessionActiveRef.current) return;
            const serverContent = msg?.serverContent;

            // Handle interruption: clear ongoing playback
            if (serverContent?.interrupted) {
              stopAllScheduledAudio();
              setStatus("listening");
            }

            // Receive 24kHz audio parts
            if (serverContent?.modelTurn?.parts) {
              setStatus("speaking");
              for (const part of serverContent.modelTurn.parts) {
                if (part.inlineData?.data) {
                  playAudioChunk(part.inlineData.data);
                }
              }
            }
          },
          onerror: (err: any) => {
            console.error("[VoiceReader] Session error:", err);
            if (isSessionActiveRef.current) {
              setErrorMessage("حدث انقطاع في الاتصال الصوتي. يمكنك المحاولة مجدداً.");
              cleanup("error");
            }
          },
          onclose: (e: any) => {
            console.log("[VoiceReader] Session closed:", e);
            if (isSessionActiveRef.current) {
              cleanup();
            }
          },
        },
      });

      if (!isSessionActiveRef.current) {
        try { session.close(); } catch {}
        return;
      }

      // Store active session reference safely AFTER connect has resolved
      sessionRef.current = session;
      setStatus("speaking");

      // 4. Capture and stream 16kHz PCM audio from microphone to Gemini
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const inputCtx = new AudioCtx();
      inputAudioCtxRef.current = inputCtx;
      if (inputCtx.state === "suspended") {
        await inputCtx.resume();
      }

      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorNodeRef.current = processor;

      processor.onaudioprocess = (e) => {
        if (!isSessionActiveRef.current || !sessionRef.current || isMicMutedRef.current) return;

        const inputChannelData = e.inputBuffer.getChannelData(0);

        // RMS Noise Gate: ignore faint ambient/café noise (stricter while anchor is speaking to prevent false interruptions)
        let sumSq = 0;
        for (let i = 0; i < inputChannelData.length; i++) {
          sumSq += inputChannelData[i] * inputChannelData[i];
        }
        const rms = Math.sqrt(sumSq / inputChannelData.length);
        const gateThreshold = statusRef.current === "speaking" ? 0.028 : 0.014;
        if (rms < gateThreshold) return;

        let pcmData16k: Float32Array;
        if (inputCtx.sampleRate !== 16000) {
          const ratio = inputCtx.sampleRate / 16000;
          const newLength = Math.round(inputChannelData.length / ratio);
          pcmData16k = new Float32Array(newLength);
          for (let i = 0; i < newLength; i++) {
            const originalIndex = Math.min(Math.round(i * ratio), inputChannelData.length - 1);
            pcmData16k[i] = inputChannelData[originalIndex];
          }
        } else {
          pcmData16k = inputChannelData;
        }

        const pcm16 = new Int16Array(pcmData16k.length);
        for (let i = 0; i < pcmData16k.length; i++) {
          const s = Math.max(-1, Math.min(1, pcmData16k[i]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }

        const bytes = new Uint8Array(pcm16.buffer);
        let binary = "";
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        const base64Audio = window.btoa(binary);

        try {
          if (isSessionActiveRef.current && sessionRef.current) {
            sessionRef.current.sendRealtimeInput({
              audio: {
                data: base64Audio,
                mimeType: "audio/pcm;rate=16000",
              },
            });
          }
        } catch (sendErr) {
          console.warn("[VoiceReader] Failed to send realtime audio:", sendErr);
        }
      };

      // Route through a silent GainNode (gain = 0) to prevent mic-to-speaker echo loopback
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      // 5. Prompt the AI Anchor immediately to speak first and greet the listener
      try {
        const greetLang = dialect === "darija" ? "بالدارجة المغربية الإعلامية الراقية" : "بالعربية الفصحى السلسة";
        session.sendRealtimeInput({
          text: `أنت المذيع الصوتي لجريدة الأفق. تحدث الآن فوراً بصوتك المسموع ${greetLang} ورحب بالقارئ، وقدم له في جملتين مختصرتين ملخص هذا الخبر: "${articleTitle || "مقال اليوم"}"، واطلب منه رأيه أو سؤاله لنبدأ النقاش.`,
        });
      } catch (greetErr) {
        console.warn("[VoiceReader] Initial greeting trigger error:", greetErr);
      }
    } catch (err: any) {
      console.error("[VoiceReader] Initialization failed:", err);
      if (isSessionActiveRef.current) {
        setErrorMessage(err?.message || "فشل الاتصال بالمساعد الصوتي.");
        cleanup("error");
      }
    }
  };

  const handleOpenModal = async () => {
    // Stops any ongoing synthesis in the browser before starting AI conversation
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    await ensureOutputAudioContext();
    setRemainingSeconds(SESSION_LIMIT_SECONDS);
    setIsModalOpen(true);
    startVoiceSession();
  };

  const handleCloseModal = () => {
    cleanup();
    setIsModalOpen(false);
  };

  const formattedTimer = `${String(Math.floor(remainingSeconds / 60)).padStart(2, "0")}:${String(
    remainingSeconds % 60
  ).padStart(2, "0")}`;

  return (
    <>
      <div className={`relative inline-flex items-center gap-1 ${variant === "article-cta" ? "w-full" : ""} ${className}`} dir="rtl">
        {/* Trigger Button: Strictly requires explicit user click to open */}
        {variant === "article-cta" ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenModal();
            }}
            className="jarida-focusable w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl transition-all duration-200 cursor-pointer font-sans shadow-xs bg-[#233c30] hover:bg-[#1a2e25] text-[#f6efe2] border border-[#3a5c4b]"
            title="ناقش هذا الخبر بالصوت مع المحاور الذكي"
            aria-label="ناقش هذا الخبر بالصوت"
          >
            <span className="flex items-center gap-2 text-xs sm:text-sm font-bold">
              <Mic className="w-4 h-4 text-[#e0c07a]" />
              <span>عندك رأي؟ ناقش هذا الخبر بالصوت</span>
            </span>
            <span className="text-[10px] bg-[#e0c07a]/20 text-[#f3dfb0] px-2 py-0.5 rounded-full font-bold">
              نقاش هادئ • 3 د
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleOpenModal}
            className="jarida-focusable flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full transition-all duration-200 cursor-pointer font-sans shadow-xs bg-[#233c30] text-[#f4ebdc] hover:bg-[#1a2e25] border border-[#3a5c4b]"
            title="محادثة صوتية حية ومباشرة مع مذيع الأفق الذكي حول المقال"
            aria-label="ناقش الخبر صوتياً"
          >
            <Mic className="w-3.5 h-3.5 text-[#e0c07a]" />
            <span className="font-bold">ناقش صوتياً</span>
          </button>
        )}
      </div>

      {/* Dedicated Interactive Voice Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={handleCloseModal}
          dir="rtl"
        >
          <div
            className="bg-[#2a1d13] text-[#f4ebdc] w-full max-w-md rounded-2xl shadow-2xl border-2 border-[#b48d56]/70 overflow-hidden flex flex-col p-5 animate-in zoom-in-95 duration-200 relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Close Button */}
            <button
              type="button"
              onClick={handleCloseModal}
              className="absolute top-4 left-4 w-8 h-8 rounded-full bg-[#1b120a] border border-[#a8824f]/40 text-[#eddcc4] hover:text-white hover:bg-[#3d2716] transition flex items-center justify-center cursor-pointer shadow-md"
              aria-label="إغلاق الصوت"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Modal Header */}
            <div className="flex items-center gap-2 mb-3">
              <div className="w-9 h-9 rounded-full bg-[#3d2716] border border-[#d4af37]/60 flex items-center justify-center text-[#d4af37]">
                <Radio className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <h3 className="font-bold text-base font-serif text-[#fbf6ec] flex items-center gap-2">
                  <span>المذيع الصوتي لجريدة الأفق</span>
                  <span className="text-[10px] font-mono bg-[#3d2716] text-[#e0c07a] px-2 py-0.5 rounded-full border border-[#7a5932]/60">
                    {formattedTimer}
                  </span>
                </h3>
                <p className="text-[11px] text-[#bda482]">نقاش صوتي حي بالذكاء الاصطناعي (Gemini Live)</p>
              </div>
            </div>

            {/* Article Context */}
            <div className="bg-[#1c130b] border border-[#7a5932]/60 rounded-xl p-3 mb-4 text-xs">
              <span className="text-[#d4af37] font-bold block mb-1">موضوع النقاش:</span>
              <p className="text-[#ded1be] line-clamp-2 leading-relaxed font-serif">
                {articleTitle || "المقال اليومي لجريدة الأفق"}
              </p>
            </div>

            {/* Live Interactive State Display */}
            <div className="flex flex-col items-center justify-center py-5 bg-[#170f08] border border-[#523920] rounded-xl mb-4 text-center">
              {status === "connecting" && (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="w-8 h-8 animate-spin text-[#d4af37]" />
                  <span className="text-xs font-bold text-[#e8dcbf]">جاري فتح الاتصال بالمذيع الصوتي...</span>
                  <span className="text-[10px] text-[#9c8466]">يرجى الانتظار بضع ثوانٍ ليبدأ المذيع بالكلام</span>
                </div>
              )}

              {status === "speaking" && (
                <div className="flex flex-col items-center gap-2">
                  <div className="w-12 h-12 rounded-full bg-[#3d2716] border-2 border-[#d4af37] flex items-center justify-center text-[#d4af37] shadow-lg animate-pulse">
                    <Volume2 className="w-6 h-6" />
                  </div>
                  <span className="text-sm font-bold text-[#fbf6ec]">المذيع يتحدث الآن... 🎙️</span>
                  <span className="text-[11px] text-[#d8c2a3]">استمع إليه أو تحدث في أي وقت لمقاطعته والرد</span>
                </div>
              )}

              {status === "listening" && (
                <div className="flex flex-col items-center gap-2">
                  <div className="relative">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60"></span>
                    <div className="w-12 h-12 rounded-full bg-emerald-900/60 border-2 border-emerald-400 flex items-center justify-center text-emerald-300 shadow-lg relative">
                      <Mic className="w-6 h-6" />
                    </div>
                  </div>
                  <span className="text-sm font-bold text-emerald-300">الميكروفون مفتوح: تفضل بالتحدث...</span>
                  <span className="text-[11px] text-[#d8c2a3]">المذيع يستمع إليك بالدارجة المغربية أو العربية</span>
                </div>
              )}

              {status === "error" && (
                <div className="flex flex-col items-center gap-2 px-3 text-red-400">
                  <AlertCircle className="w-8 h-8 text-red-400" />
                  <span className="text-xs font-bold">{errorMessage || "تعذر إكمال الاتصال الصوتي."}</span>
                  <button
                    type="button"
                    onClick={startVoiceSession}
                    className="mt-1 px-3 py-1 bg-[#3d2716] text-[#eddcc4] border border-[#a8824f] text-[11px] rounded-lg hover:bg-[#52341d] cursor-pointer"
                  >
                    إعادة المحاولة 🔄
                  </button>
                </div>
              )}

              {status === "idle" && (
                <div className="flex flex-col items-center gap-2">
                  <Mic className="w-8 h-8 text-[#a88657]" />
                  <span className="text-xs text-[#bda482]">جاهز لبدء المحادثة الصوتية</span>
                </div>
              )}
            </div>

            {/* Noise Control (Mute Mic) & Dialect Controls */}
            <div className="flex items-center justify-between gap-2 mb-3">
              <button
                type="button"
                onClick={() => setIsMicMuted((prev) => !prev)}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition cursor-pointer ${
                  isMicMuted
                    ? "bg-amber-900/60 border-amber-500/70 text-amber-200"
                    : "bg-[#261a0f] border-[#7a5932]/60 text-[#e8dcbf] hover:bg-[#332213]"
                }`}
              >
                {isMicMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{isMicMuted ? "الميكروفون مكتوم (اضغط للتحدث)" : "كتم الميكرو وسط الضجيج"}</span>
              </button>
              <button
                type="button"
                onClick={() => setDialect((prev) => (prev === "darija" ? "msa" : "darija"))}
                className="py-2 px-3 rounded-xl text-xs font-bold bg-[#261a0f] border border-[#7a5932]/60 text-[#d4af37] hover:bg-[#332213] transition cursor-pointer"
                title="تبديل لغة المذيع للجلسة القادمة"
              >
                {dialect === "darija" ? "الدارجة" : "الفصحى"}
              </button>
            </div>

            {/* Obvious, Full-Stop Exit Button */}
            <button
              type="button"
              onClick={handleCloseModal}
              className="w-full py-2.5 px-4 rounded-xl bg-red-700 hover:bg-red-800 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg transition active:scale-98 cursor-pointer border border-red-500/50"
            >
              <PhoneOff className="w-4 h-4" />
              <span>إنهاء المحادثة وإغلاق الصوت فوراً (Stop)</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
