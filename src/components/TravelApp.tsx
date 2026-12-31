"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  copyText,
  deleteHistoryItem,
  fileToJpegDataUrl,
  isStandalone,
  pickRecorderMime,
  readHistory,
  saveHistoryItem,
  speakWithFallback,
} from "@/lib/browser";
import { TranslatedPhoto } from "@/components/TranslatedPhoto";
import { findDishImage } from "@/lib/dishImage";
import { analyzePhoto, GeminiError, transcribeAudio, translateText } from "@/lib/gemini";
import { clearGeminiKey, looksLikeGeminiKey, readGeminiKey, saveGeminiKey } from "@/lib/key";
import { LANGUAGES, languageByCode } from "@/lib/languages";
import { ORDER_PHRASE, PHRASE_CATEGORIES, PHRASES } from "@/lib/phrases";
import type { Dish, HistoryItem, PhotoResult } from "@/lib/types";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

type Tab = "foto" | "voce" | "testo" | "frasi" | "storia";

const ALLERGENS = ["arachidi", "crostacei", "glutine", "soia", "uova", "latte", "pesce", "sesamo", "frutta a guscio"];

export function TravelApp() {
  const [tab, setTab] = useState<Tab>("foto");
  const [theme, setTheme] = useState<"auto" | "light" | "dark">("auto");
  const [target, setTarget] = useState("it");
  const [source, setSource] = useState("ja");
  const [textSource, setTextSource] = useState("auto");
  const [myAllergens, setMyAllergens] = useState<string[]>([]);
  const [hasKey, setHasKey] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [error, setError] = useState("");
  const [errorDetail, setErrorDetail] = useState("");
  const [busy, setBusy] = useState("");
  const [showInstall, setShowInstall] = useState(false);
  const [offline, setOffline] = useState(false);
  const [japaneseOpen, setJapaneseOpen] = useState(false);

  const [photos, setPhotos] = useState<{ id: string; dataUrl: string; result?: PhotoResult }[]>([]);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [orderOpen, setOrderOpen] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);

  const [voiceSide, setVoiceSide] = useState<"me" | "them">("me");
  const [recording, setRecording] = useState(false);
  const [heard, setHeard] = useState("");
  const [voiceOut, setVoiceOut] = useState("");
  const [voiceRomaji, setVoiceRomaji] = useState("");
  const [flipped, setFlipped] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [textIn, setTextIn] = useState("");
  const [textOut, setTextOut] = useState("");
  const [textRomaji, setTextRomaji] = useState("");
  const [textNotes, setTextNotes] = useState("");

  const [phraseCategory, setPhraseCategory] = useState<string>("Ristorante");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [dishImages, setDishImages] = useState<Record<string, string>>({});

  const current = photos[photoIndex];

  function clearError() {
    setError("");
    setErrorDetail("");
  }

  function reportError(err: unknown, fallback: string) {
    setError(err instanceof Error ? err.message : fallback);
    setErrorDetail(err instanceof GeminiError ? err.detail : "");
  }

  useEffect(() => {
    const savedTheme = localStorage.getItem("tabi-theme");
    if (savedTheme === "light" || savedTheme === "dark" || savedTheme === "auto") setTheme(savedTheme);
    const savedAllergens = localStorage.getItem("tabi-allergens");
    if (savedAllergens) setMyAllergens(JSON.parse(savedAllergens) as string[]);
    setShowInstall(!isStandalone());
    setHasKey(Boolean(readGeminiKey()));
    setOffline(!navigator.onLine);
    const syncOnline = () => setOffline(!navigator.onLine);
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/` || "./" }).catch(() => undefined);
    }
    readHistory<HistoryItem>().then(setHistory).catch(() => undefined);
    return () => {
      window.removeEventListener("online", syncOnline);
      window.removeEventListener("offline", syncOnline);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem("tabi-theme", theme);
    if (theme === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("tabi-allergens", JSON.stringify(myAllergens));
  }, [myAllergens]);

  useEffect(() => {
    const dishes = current?.result?.dishes ?? [];
    for (const dish of dishes) {
      if (dishImages[dish.id] || !dish.imageQuery) continue;
      findDishImage(dish.imageQuery)
        .then((url) => {
          if (url) setDishImages((prev) => ({ ...prev, [dish.id]: url }));
        })
        .catch(() => undefined);
    }
  }, [current, dishImages]);

  const expenses = useMemo(
    () => history.filter((item) => item.expenseTotal).map((item) => ({ id: item.id, title: item.title, total: item.expenseTotal as string })),
    [history],
  );

  async function remember(item: HistoryItem) {
    await saveHistoryItem(item);
    setHistory(await readHistory<HistoryItem>());
  }

  function needKey(): boolean {
    if (readGeminiKey()) return true;
    setSettingsOpen(true);
    setError("Per tradurre serve la tua chiave Gemini gratuita. Le istruzioni sono qui sotto.");
    setErrorDetail("");
    return false;
  }

  async function analyzeDataUrl(dataUrl: string) {
    if (!needKey()) return;
    clearError();
    setBusy("Sto leggendo la foto, anche il testo scritto a mano…");
    setSelected([]);
    try {
      const result = await analyzePhoto(dataUrl, target, myAllergens);
      const id = crypto.randomUUID();
      setPhotos((prev) => {
        const next = [...prev, { id, dataUrl, result }];
        setPhotoIndex(next.length - 1);
        return next;
      });
      await remember({
        id,
        createdAt: Date.now(),
        kind: "foto",
        title: result.title,
        original: result.originalText,
        translation: result.translation || result.summary,
        favorite: false,
        photo: dataUrl,
        result,
        expenseTotal: result.receipt?.total ?? undefined,
      });
    } catch (err) {
      reportError(err, "Lettura non riuscita.");
    } finally {
      setBusy("");
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const dataUrl = await fileToJpegDataUrl(file);
      await analyzeDataUrl(dataUrl);
    } catch (err) {
      reportError(err, "Non riesco ad aprire la foto.");
    }
  }

  async function startCamera() {
    clearError();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOn(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setError("Per usare la fotocamera, consenti l’accesso quando iPhone lo chiede. Se l’hai negato: Impostazioni → Safari → Fotocamera.");
      setErrorDetail("");
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }

  async function snap() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    stopCamera();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
    if (!blob) {
      setError("Non riesco a salvare lo scatto. Riprova.");
      setErrorDetail("");
      return;
    }
    const dataUrl = await fileToJpegDataUrl(blob);
    await analyzeDataUrl(dataUrl);
  }

  async function startRecording() {
    clearError();
    if (!needKey()) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Questo iPhone non può registrare l’audio da qui. Aggiorna iOS e riprova.");
      setErrorDetail("");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickRecorderMime();
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        void finishRecording(recorder.mimeType || mime || "audio/mp4");
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      window.setTimeout(() => {
        if (recorderRef.current === recorder && recorder.state === "recording") recorder.stop();
      }, 45000);
    } catch {
      setError("Per parlare, consenti il microfono. Se l’hai negato: Impostazioni → Safari → Microfono.");
      setErrorDetail("");
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    setRecording(false);
  }

  async function finishRecording(mime: string) {
    if (!needKey()) return;
    setBusy("Sto ascoltando…");
    try {
      const blob = new Blob(chunksRef.current, { type: mime });
      const spoken = voiceSide === "me" ? "it" : source === "auto" ? "ja" : source;
      const heardText = await transcribeAudio(blob, spoken);
      setHeard(heardText);
      const other = source === "auto" ? "ja" : source;
      const from = voiceSide === "me" ? "it" : other;
      const to = voiceSide === "me" ? other : target;
      const payload = await translateText(heardText, from, to);
      setVoiceOut(payload.translation);
      setVoiceRomaji(payload.romaji);
      setFlipped(voiceSide === "me");
      await remember({
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        kind: "voce",
        title: voiceSide === "me" ? "Tu hai parlato" : "Ha parlato l’altra persona",
        original: heardText,
        translation: payload.translation,
        favorite: false,
      });
      const speakLang = languageByCode(to)?.tts || to;
      await speakWithFallback(payload.translation, to, speakLang).catch(() => undefined);
    } catch (err) {
      reportError(err, "Conversazione non riuscita.");
    } finally {
      setBusy("");
      setRecording(false);
    }
  }

  async function translateTypedText() {
    if (!needKey()) return;
    clearError();
    setBusy("Traduco…");
    try {
      const payload = await translateText(textIn, textSource, target);
      setTextOut(payload.translation);
      setTextRomaji(payload.romaji);
      setTextNotes(payload.notes);
      await remember({
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        kind: "testo",
        title: "Traduzione testo",
        original: textIn,
        translation: payload.translation,
        favorite: false,
      });
    } catch (err) {
      reportError(err, "Traduzione non riuscita.");
    } finally {
      setBusy("");
    }
  }

  async function playPhrase(ja: string, it: string) {
    clearError();
    try {
      await speakWithFallback(ja, "ja", "ja-JP");
      await remember({
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        kind: "frase",
        title: it,
        original: ja,
        translation: it,
        favorite: false,
      });
    } catch (err) {
      reportError(err, "Audio non disponibile.");
    }
  }

  const chosenDishes = (current?.result?.dishes ?? []).filter((dish) => selected.includes(dish.id));

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1 className="brand">Tabi</h1>
          <p className="sub">Tokyo, Fuji, Kyoto, Osaka, Nara · 20 gen – 2 feb 2027</p>
        </div>
        <div className="row" style={{ flex: "0 0 auto" }}>
          <button className="icon-btn" type="button" onClick={() => setSettingsOpen(true)} aria-label="Impostazioni">Chiave</button>
          <button className="icon-btn" type="button" onClick={() => setTheme(theme === "dark" ? "light" : theme === "light" ? "auto" : "dark")} aria-label="Cambia tema">
            {theme === "dark" ? "Scuro" : theme === "light" ? "Chiaro" : "Auto"}
          </button>
        </div>
      </header>

      {!hasKey && (
        <div className="banner">Tabi è gratis e usa la tua chiave Gemini. Il frasario funziona subito; per foto, voce e testo apri Chiave e segui i passaggi.</div>
      )}
      {offline && <div className="banner">Sei offline. Frasario e cronologia restano su questo iPhone. Per tradurre serve la connessione.</div>}
      {error && (
        <div className="error" role="alert">
          {error}
          {errorDetail && <div className="error-detail">{errorDetail}</div>}
        </div>
      )}
      {busy && <div className="banner">{busy}</div>}

      {settingsOpen && (
        <div className="card stack">
          <strong>Chiave Gemini gratuita</strong>
          <p className="small">La chiave resta solo su questo iPhone. Non viene salvata nel sito e non serve un abbonamento.</p>
          <ol className="steps small">
            <li>Apri Safari e vai su <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>.</li>
            <li>Accedi con un account Google. Non serve la carta di credito.</li>
            <li>Tocca Crea chiave API, poi crea la chiave in un progetto nuovo se te lo chiede.</li>
            <li>Copia la chiave e incollala qui sotto.</li>
            <li>Tocca Salva. Poi puoi fotografare un menu, anche scritto a mano.</li>
          </ol>
          <label className="small">Incolla la chiave
            <input className="field" type="password" autoComplete="off" value={keyDraft} onChange={(event) => setKeyDraft(event.target.value)} placeholder="Incolla qui la chiave" />
          </label>
          <button className="btn" type="button" onClick={() => {
            if (!looksLikeGeminiKey(keyDraft)) {
              setError("La chiave sembra incompleta. Copiala tutta da Google AI Studio.");
              setErrorDetail("");
              return;
            }
            saveGeminiKey(keyDraft);
            setHasKey(true);
            setKeyDraft("");
            setSettingsOpen(false);
            clearError();
          }}>Salva la chiave</button>
          {hasKey && (
            <button className="btn secondary" type="button" onClick={() => {
              clearGeminiKey();
              setHasKey(false);
              setKeyDraft("");
            }}>Togli la chiave da questo iPhone</button>
          )}
          <button className="btn secondary" type="button" onClick={() => setSettingsOpen(false)}>Chiudi</button>
        </div>
      )}

      {tab === "foto" && (
        <section>
          {showInstall && (
            <div className="card">
              <strong>Aggiungi alla schermata Home</strong>
              <ol className="steps small">
                <li>Apri Tabi in Safari.</li>
                <li>Tocca Condividi, il quadrato con la freccia.</li>
                <li>Scegli Aggiungi alla schermata Home, poi Aggiungi.</li>
                <li>Apri Tabi dall’icona. Consenti fotocamera e microfono quando iPhone lo chiede.</li>
              </ol>
            </div>
          )}

          <div className="card stack">
            <label className="small">Traduci verso
              <select className="field" value={target} onChange={(event) => setTarget(event.target.value)}>
                {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.name}</option>)}
              </select>
            </label>
            <div>
              <div className="small muted">Le tue allergie, per evidenziarle</div>
              <div className="chips">
                {ALLERGENS.map((allergen) => (
                  <button
                    key={allergen}
                    type="button"
                    className={`chip ${myAllergens.includes(allergen) ? "warn" : ""}`}
                    onClick={() => setMyAllergens((prev) => prev.includes(allergen) ? prev.filter((item) => item !== allergen) : [...prev, allergen])}
                  >
                    {allergen}
                  </button>
                ))}
              </div>
            </div>
            <button className="btn" type="button" onClick={() => cameraInput.current?.click()}>Scatta una foto</button>
            <div className="row">
              <button className="btn secondary" type="button" onClick={() => libraryInput.current?.click()}>Dalla libreria</button>
              <button className="btn secondary" type="button" onClick={() => void startCamera()}>Fotocamera live</button>
            </div>
            <p className="small muted">Menu scritti a mano, lavagne, cartelli, etichette, scontrini, farmaci, biglietti, omikuji, musei. Inquadra il testo da vicino e con luce.</p>
            <input ref={cameraInput} hidden type="file" accept="image/*" capture="environment" onChange={(event) => void onFile(event.target.files?.[0])} />
            <input ref={libraryInput} hidden type="file" accept="image/*" onChange={(event) => void onFile(event.target.files?.[0])} />
          </div>

          {cameraOn && (
            <div className="card stack">
              <video ref={videoRef} className="video" playsInline muted autoPlay />
              <div className="row">
                <button className="btn" type="button" onClick={() => void snap()}>Scatta</button>
                <button className="btn secondary" type="button" onClick={stopCamera}>Chiudi</button>
              </div>
            </div>
          )}

          {photos.length > 1 && (
            <div className="row" style={{ marginBottom: 12 }}>
              <button className="btn secondary" type="button" disabled={photoIndex === 0} onClick={() => setPhotoIndex((value) => value - 1)}>Foto precedente</button>
              <button className="btn secondary" type="button" disabled={photoIndex >= photos.length - 1} onClick={() => setPhotoIndex((value) => value + 1)}>Foto successiva</button>
            </div>
          )}

          {current?.result && (
            <PhotoResultView
              photo={current.dataUrl}
              result={current.result}
              selected={selected}
              dishImages={dishImages}
              myAllergens={myAllergens}
              onToggle={(id) => setSelected((prev) => prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id])}
              onOrder={() => setOrderOpen(true)}
              onShowJapanese={() => setJapaneseOpen(true)}
              onDeletePhoto={() => {
                setPhotos((prev) => prev.filter((item) => item.id !== current.id));
                setPhotoIndex(0);
              }}
            />
          )}
        </section>
      )}

      {tab === "voce" && (
        <section className="stack">
          <div className="card stack">
            <div className="lang-grid">
              <label className="small">Loro parlano
                <select className="field" value={source} onChange={(event) => setSource(event.target.value)}>
                  {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.name}</option>)}
                </select>
              </label>
              <label className="small">Tu leggi
                <select className="field" value={target} onChange={(event) => setTarget(event.target.value)}>
                  {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.name}</option>)}
                </select>
              </label>
            </div>
            <div className="row">
              <button className={`btn ${voiceSide === "me" ? "" : "secondary"}`} type="button" onClick={() => setVoiceSide("me")}>Parlo io</button>
              <button className={`btn ${voiceSide === "them" ? "" : "secondary"}`} type="button" onClick={() => setVoiceSide("them")}>Parla l’altra persona</button>
            </div>
            <button className="btn" type="button" onClick={() => (recording ? stopRecording() : void startRecording())}>
              {recording ? "Tocca per fermare" : "Tocca per parlare"}
            </button>
            <p className="small muted">Su iPhone la registrazione viene trascritta con la tua chiave Gemini gratuita. Massimo 45 secondi.</p>
          </div>
          {(heard || voiceOut) && (
            <div className={`card ${flipped ? "flip" : ""}`}>
              <div className="small muted">Hai detto</div>
              <p>{heard}</p>
              <div className="small muted">Traduzione</div>
              <p className="big">{voiceOut}</p>
              {voiceRomaji && <p className="muted">{voiceRomaji}</p>}
              <div className="row">
                <button className="btn secondary" type="button" onClick={() => setFlipped((value) => !value)}>{flipped ? "Raddrizza" : "Gira verso l’altra persona"}</button>
                <button className="btn secondary" type="button" onClick={() => void speakWithFallback(voiceOut, voiceSide === "me" ? source : target, languageByCode(voiceSide === "me" ? source : target)?.tts || "ja-JP")}>Ascolta</button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === "testo" && (
        <section className="card stack">
          <div className="lang-grid">
            <label className="small">Da
              <select className="field" value={textSource} onChange={(event) => setTextSource(event.target.value)}>
                <option value="auto">Rileva lingua</option>
                {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.name}</option>)}
              </select>
            </label>
            <label className="small">A
              <select className="field" value={target} onChange={(event) => setTarget(event.target.value)}>
                {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.name}</option>)}
              </select>
            </label>
          </div>
          <textarea value={textIn} onChange={(event) => setTextIn(event.target.value)} placeholder="Scrivi in italiano, inglese o giapponese…" />
          <button className="btn" type="button" disabled={!textIn.trim() || Boolean(busy)} onClick={() => void translateTypedText()}>Traduci</button>
          {textOut && (
            <div>
              <p className="big">{textOut}</p>
              {textRomaji && <p className="muted">{textRomaji}</p>}
              {textNotes && <p className="small">{textNotes}</p>}
              <div className="row">
                <button className="btn secondary" type="button" onClick={() => void copyText(textOut)}>Copia</button>
                <button className="btn secondary" type="button" onClick={() => void speakWithFallback(textOut, target, languageByCode(target)?.tts || target)}>Ascolta</button>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === "frasi" && (
        <section>
          <div className="chips" style={{ marginBottom: 12 }}>
            {PHRASE_CATEGORIES.map((category) => (
              <button key={category} type="button" className={`chip ${phraseCategory === category ? "warn" : ""}`} onClick={() => setPhraseCategory(category)}>{category}</button>
            ))}
          </div>
          {PHRASES.filter((phrase) => phrase.category === phraseCategory).map((phrase) => (
            <article key={phrase.id} className="card">
              <strong>{phrase.it}</strong>
              <p className="big" style={{ fontSize: 26 }}>{phrase.ja}</p>
              <p className="muted">{phrase.romaji}</p>
              <button className="btn secondary" type="button" onClick={() => void playPhrase(phrase.ja, phrase.it)}>Ascolta in giapponese</button>
            </article>
          ))}
        </section>
      )}

      {tab === "storia" && (
        <section>
          <div className="row" style={{ marginBottom: 12 }}>
            <button className={`btn ${onlyFavorites ? "" : "secondary"}`} type="button" onClick={() => setOnlyFavorites((value) => !value)}>
              {onlyFavorites ? "Tutte" : "Solo preferiti"}
            </button>
          </div>
          {expenses.length > 0 && (
            <div className="card">
              <strong>Spese dagli scontrini</strong>
              {expenses.map((expense) => <p key={expense.id} className="small">{expense.title}: {expense.total}</p>)}
            </div>
          )}
          {history.filter((item) => !onlyFavorites || item.favorite).map((item) => (
            <article key={item.id} className="card history-item">
              <strong>{item.title}</strong>
              <p className="small">{item.original}</p>
              <p>{item.translation}</p>
              <div className="row">
                <button className="btn secondary" type="button" onClick={() => {
                  const next = { ...item, favorite: !item.favorite };
                  void saveHistoryItem(next).then(() => readHistory<HistoryItem>()).then(setHistory);
                }}>{item.favorite ? "Togli dai preferiti" : "Preferito"}</button>
                <button className="btn secondary" type="button" onClick={() => {
                  void deleteHistoryItem(item.id).then(() => readHistory<HistoryItem>()).then(setHistory);
                }}>Elimina</button>
              </div>
              {item.kind === "foto" && item.result && item.photo && (
                <button className="btn secondary" type="button" onClick={() => {
                  setPhotos([{ id: item.id, dataUrl: item.photo as string, result: item.result }]);
                  setPhotoIndex(0);
                  setTab("foto");
                }}>Riapri</button>
              )}
            </article>
          ))}
          {history.length === 0 && <p className="muted">Le traduzioni restano su questo iPhone.</p>}
        </section>
      )}

      {orderOpen && (
        <div className="order" role="dialog" aria-label="Mostra al cameriere">
          <p>Mostra al cameriere</p>
          <h2>{ORDER_PHRASE.ja}</h2>
          <p>{ORDER_PHRASE.romaji}</p>
          <p>{ORDER_PHRASE.it}</p>
          {chosenDishes.map((dish) => (
            <div key={dish.id}>
              <div className="ja">{dish.nameJa || dish.nameIt}</div>
              <div>{dish.romaji}</div>
            </div>
          ))}
          {chosenDishes.length === 0 && <p>Seleziona almeno un piatto.</p>}
          <button className="btn" type="button" style={{ marginTop: 24 }} onClick={() => setOrderOpen(false)}>Chiudi</button>
        </div>
      )}

      {japaneseOpen && current?.result && (
        <div className="order" role="dialog" aria-label="Trascrizione giapponese">
          <p>Mostra al personale</p>
          <h2>Testo originale</h2>
          <p className="ja" style={{ whiteSpace: "pre-wrap" }}>{current.result.originalText || current.result.dishes.map((dish) => dish.nameJa).join("\n")}</p>
          <button className="btn" type="button" style={{ marginTop: 24 }} onClick={() => setJapaneseOpen(false)}>Chiudi</button>
        </div>
      )}

      <nav className="tabs" aria-label="Sezioni">
        {([
          ["foto", "Foto"],
          ["voce", "Voce"],
          ["testo", "Testo"],
          ["frasi", "Frasi"],
          ["storia", "Cronologia"],
        ] as const).map(([id, label]) => (
          <button key={id} className="tab" type="button" aria-current={tab === id ? "page" : undefined} onClick={() => { clearError(); setTab(id); }}>{label}</button>
        ))}
      </nav>
    </div>
  );
}

function PhotoResultView({
  photo,
  result,
  selected,
  dishImages,
  myAllergens,
  onToggle,
  onOrder,
  onShowJapanese,
  onDeletePhoto,
}: {
  photo: string;
  result: PhotoResult;
  selected: string[];
  dishImages: Record<string, string>;
  myAllergens: string[];
  onToggle: (id: string) => void;
  onOrder: () => void;
  onShowJapanese: () => void;
  onDeletePhoto: () => void;
}) {
  const [picked, setPicked] = useState<number[]>([]);
  return (
    <div className="stack">
      <TranslatedPhoto photo={photo} blocks={result.blocks} />
      <div className="card">
        <h2 style={{ marginTop: 0 }}>{result.title}</h2>
        <p>{result.summary}</p>
        {result.romaji && <p className="muted">{result.romaji}</p>}
        <div className="pair">
          <div>
            <div className="small muted">Giapponese originale</div>
            <p className="ja-line">{result.originalText}</p>
          </div>
          <div>
            <div className="small muted">Italiano</div>
            <p>{result.translation}</p>
          </div>
        </div>
        <div className="row">
          <button className="btn secondary" type="button" onClick={() => void copyText(result.originalText)}>Copia originale</button>
          <button className="btn secondary" type="button" onClick={() => void copyText(result.translation || result.summary)}>Copia traduzione</button>
        </div>
        <button className="btn" type="button" onClick={onShowJapanese}>Mostra il giapponese al personale</button>
      </div>

      {result.blocks.length > 0 && (
        <div className="card">
          <strong>Seleziona e copia</strong>
          {result.blocks.map((block, index) => (
            <label key={`${block.translation}-${index}`} className="row" style={{ alignItems: "center", marginTop: 8 }}>
              <input className="check" type="checkbox" checked={picked.includes(index)} onChange={() => setPicked((prev) => prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index])} />
              <span>{block.original} → {block.translation}</span>
            </label>
          ))}
          <button className="btn secondary" type="button" style={{ marginTop: 10 }} onClick={() => void copyText(picked.map((index) => `${result.blocks[index].original} → ${result.blocks[index].translation}`).join("\n"))}>Copia selezione</button>
        </div>
      )}

      {result.dishes.length > 0 && (
        <div className="card">
          <strong>Piatti</strong>
          <p className="small muted">Gli allergeni sono una stima. Chiedi sempre al personale.</p>
          {result.dishes.map((dish) => (
            <DishRow key={dish.id} dish={dish} image={dishImages[dish.id]} checked={selected.includes(dish.id)} myAllergens={myAllergens} onToggle={() => onToggle(dish.id)} />
          ))}
          <button className="btn" type="button" onClick={onOrder}>Mostra al cameriere</button>
        </div>
      )}

      {result.product && (
        <div className="card stack">
          <strong>{result.product.name || "Prodotto"}</strong>
          <p>{result.product.whatItIs}</p>
          <p><b>Come si usa.</b> {result.product.howToUse}</p>
          {result.product.dosage && <p><b>Dose.</b> {result.product.dosage}</p>}
          {result.product.nutriScore && <p><b>Nutri-Score stimato.</b> {result.product.nutriScore}. {result.product.nutriReason}</p>}
          <p className="small">Ingredienti: {result.product.ingredients.join(", ") || "non indicati"}</p>
          <div className="chips">{result.product.allergens.map((item) => <span key={item} className="chip warn">{item}</span>)}</div>
          {result.product.warnings.map((warning) => <p key={warning} className="small">{warning}</p>)}
          <p className="small muted">Non è un consiglio medico. In farmacia chiedi al personale.</p>
        </div>
      )}

      {result.receipt && (
        <div className="card">
          <strong>{result.receipt.merchant || "Scontrino"}</strong>
          <p className="small muted">{result.receipt.date}</p>
          {result.receipt.items.map((item, index) => (
            <p key={`${item.nameIt}-${index}`}>{item.quantity} × {item.nameIt} <span className="muted">{item.nameJa}</span> — {item.price}</p>
          ))}
          {result.receipt.subtotal && <p>Subtotale: {result.receipt.subtotal}</p>}
          {result.receipt.tax && <p>Tasse: {result.receipt.tax}</p>}
          {result.receipt.total && <p><b>Totale: {result.receipt.total}</b></p>}
          {result.receipt.notes && <p className="small">{result.receipt.notes}</p>}
        </div>
      )}

      {result.culture && (
        <div className="card stack">
          <strong>Significato</strong>
          <p>{result.culture.meaning}</p>
          <p><b>Contesto.</b> {result.culture.background}</p>
          {result.culture.howToRead && <p><b>Come leggerlo.</b> {result.culture.howToRead}</p>}
          {result.culture.etiquette && <p><b>Sul posto.</b> {result.culture.etiquette}</p>}
        </div>
      )}

      {result.contextCards.map((card) => (
        <div key={card.term} className="card">
          <strong>{card.term}</strong>
          <p>{card.explanation}</p>
        </div>
      ))}

      <button className="btn secondary" type="button" onClick={onDeletePhoto}>Togli questa foto</button>
    </div>
  );
}

function DishRow({ dish, image, checked, myAllergens, onToggle }: { dish: Dish; image?: string; checked: boolean; myAllergens: string[]; onToggle: () => void }) {
  const hit = dish.allergens.some((allergen) => myAllergens.some((mine) => allergen.toLowerCase().includes(mine)));
  return (
    <div className="dish">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt={`Riferimento: ${dish.nameIt}`} />
      ) : <div className="ph" aria-hidden />}
      <div>
        <label className="row" style={{ alignItems: "center" }}>
          <input className="check" type="checkbox" checked={checked} onChange={onToggle} />
          <span><b>{dish.nameIt}</b></span>
        </label>
        <div className="ja-line">{dish.nameJa}</div>
        <div className="small muted">{dish.romaji} {dish.price ? `· ${dish.price}` : ""}</div>
        <p className="small">{dish.explanation}</p>
        <div className="chips">
          <span className="chip">Piccante {dish.spice}/3</span>
          {dish.calories && <span className="chip">{dish.calories}</span>}
          {dish.vegetarian && <span className="chip">Vegetariano</span>}
          {dish.allergens.map((allergen) => <span key={allergen} className={`chip ${hit ? "warn" : ""}`}>{allergen}</span>)}
        </div>
        {hit && <p className="small" style={{ color: "var(--accent)" }}>Possibile allergene tra quelli che hai indicato.</p>}
      </div>
    </div>
  );
}
