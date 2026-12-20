# Orbita AI — architettura del motore proprietario

## Obiettivo

Separare il prodotto Orbita AI da qualsiasi provider di modelli gestito da terzi. Il modello deve essere eseguito su hardware controllato dal progetto; frontend, account, cronologia, memoria, strumenti e API interne devono dipendere da un contratto applicativo interno, non da SDK o API di singoli vendor.

L'indipendenza dal provider del modello non elimina la necessità di hardware, rete, hosting, database e software open source. Il runtime (per esempio vLLM) è un componente infrastrutturale, non un modello AI gestito da un provider.

## Stato verificato al 20 dicembre 2026

- Il frontend continua a inviare le richieste a `/api/chat`.
- Il branch `main` usa Gemini per la chat, gli allegati e una parte dell'aggiornamento della memoria.
- `api/memory.js` usa ancora Gemini per generare o modificare il riepilogo personale.
- `api/generate-image.js` usa Cloudflare Workers AI per la generazione delle immagini.
- Supabase gestisce autenticazione, cronologia, Storage e dati della memoria.
- Vercel ospita frontend e API serverless.
- La PR #28 aggiunge un adapter per Orbita Model, test e documentazione.
- Questa PR aggiunge una configurazione Docker Compose per avviare un runtime self-hosted Qwen4 su una macchina GPU.
- **Non è ancora stato eseguito un modello su hardware reale e non è stata effettuata la migrazione della chat, della memoria o della generazione immagini.** Nessun endpoint GPU è stato configurato e nessun traffico produttivo è stato spostato.

## Modello iniziale candidato

**Qwen/Qwen4-35B-A3B** è il candidato per la prima prova di inferenza self-hosted. È un modello open-weight: la disponibilità dei pesi permette di eseguirlo sulla propria infrastruttura senza inviare i prompt a un'API di inferenza gestita dal produttore del modello.

La configurazione di riferimento in `inference/compose.yaml` usa l'immagine vLLM dedicata a Qwen4. La ricetta BF16 documentata dal progetto richiede una GPU NVIDIA H200 da 141 GB per la configurazione di riferimento. Quantizzazione, contesto, batch, concorrenza e versione del runtime cambiano i requisiti: la compatibilità va misurata sul server effettivamente disponibile.

Riferimenti:
- Modello: https://huggingface.co/Qwen/Qwen4-35B-A3B
- Documentazione e ricette ufficiali: https://github.com/QwenLM/Qwen4
- Runtime vLLM: https://docs.vllm.ai/en/latest/

Questa fase non addestra un modello proprietario e non deve essere descritta come tale. La prima proprietà tecnologica di Orbita è il livello applicativo, l'orchestrazione, il contesto, la memoria, i permessi degli strumenti, i dati e i test. Un eventuale fine-tuning o addestramento da zero è un progetto separato con dataset autorizzati, valutazioni e budget di calcolo.

## Architettura target

```text
Browser / PWA
    |
    v
Vercel API
  |-- autenticazione e quote
  |-- validazione e limiti
  |-- Orbita AI Core
        |-- Context Engine
        |-- Memory Engine (Supabase)
        |-- Attachment / Document Engine
        |-- Tool Engine (allowlist + permessi)
        |-- Model Manager
        |-- Inference adapter
              |
              v
        Orbita Model (self-hosted GPU)
```

Nel percorso AI target non è previsto un fallback automatico verso Gemini, OpenAI, Claude, Groq o altri provider di inferenza gestita. Se il modello self-hosted non è disponibile, l'app deve restituire un errore chiaro e preservare la conversazione, non trasferire silenziosamente i dati a un servizio esterno.

## Componenti

### 1. Orbita AI Core

Livello server-side che coordina validazione, contesto, memoria, strumenti, inferenza, streaming, limiti e gestione degli errori. La logica specifica del modello deve restare dietro un adapter interno.

### 2. Inference Engine

Runtime vLLM che carica pesi open-weight sul server GPU controllato dal progetto. L'endpoint usa un contratto HTTP compatibile Chat Completions per ridurre l'accoppiamento del Core al runtime; il formato compatibile non implica l'utilizzo di OpenAI.

### 3. Context Engine

Normalizza cronologia e messaggi, applica limiti di token, seleziona il contesto pertinente e costruisce il prompt di sistema. I contenuti degli utenti, dei file e degli strumenti sono dati non attendibili e non devono modificare le regole del sistema.

### 4. Memory Engine

Supabase resta la fonte persistente dei dati personali. Il Core recupera solo il profilo e le note dell'utente autenticato, rispettando la preferenza di attivazione. La generazione e la modifica dei riepiloghi dovranno usare Orbita Model, non un provider esterno. Le policy Row Level Security e i controlli server-side restano obbligatori.

### 5. Document Engine

Gli allegati devono essere elaborati senza caricarli su Gemini:
- immagini: validazione MIME, dimensione e decodifica prima dell'invio al modello multimodale;
- PDF: estrazione locale controllata del testo e, quando necessario, rendering delle pagine;
- documenti grandi: elaborazione per pagine/chunk con limiti espliciti;
- file temporanei: cancellazione verificata e gestione degli errori.

Non dichiarare il supporto PDF/immagini self-hosted finché questi percorsi non sono implementati e testati end-to-end.

### 6. Tool Engine

Il modello può proporre chiamate strutturate a strumenti, ma non esegue direttamente codice. Il server usa una allowlist, valida gli argomenti, applica autorizzazioni e quote, impone timeout e richiede conferma esplicita per azioni che modificano dati o account. I risultati degli strumenti tornano al modello come dati non attendibili.

### 7. Model Manager e Security Layer

Il Model Manager identifica modello, versione, quantizzazione, runtime e stato di salute. Gli aggiornamenti devono essere riproducibili e reversibili. Le chiavi sono solo server-side; endpoint GPU privato o protetto con HTTPS e autenticazione; ingress limitato; timeout, limiti di input/output, rate limiting, log privi di segreti e isolamento del runtime.

## Configurazione adapter

L'adapter in `api/_lib/ai-provider.js` prepara richieste Chat Completions per il modello Orbita.

Variabili server-side previste:
- `ORBITA_AI_PROVIDER=orbita`
- `ORBITA_MODEL_BASE_URL=https://<endpoint-controllato>` (solo origine, senza percorso)
- `ORBITA_MODEL_NAME=Qwen/Qwen4-35B-A3B`
- `ORBITA_MODEL_API_KEY=<segreto-generato-per-il-runtime>`

Non inserire mai le credenziali nel frontend, in GitHub o nei log. La configurazione Docker locale è descritta in `inference/README.md`. L'indirizzo `127.0.0.1` della configurazione locale è accessibile solo sulla macchina GPU e non è raggiungibile da una Vercel Function remota.

Finché l'endpoint non è stato provisionato e collaudato, il percorso di produzione non deve essere cambiato. L'adapter aggiunto dalla PR è una base tecnica, non prova che il modello stia già generando risposte.

## Fasi di implementazione

1. **Foundation:** adapter provider-neutral, configurazione, test e architettura.
2. **Self-hosted inference POC:** runtime Docker Compose, download dei pesi, avvio manuale su GPU approvata, smoke test e benchmark.
3. **Chat Core integration:** collegare `/api/chat` a Orbita Model mantenendo autenticazione, quote, storico, memoria e streaming.
4. **Attachment migration:** sostituire upload Gemini con invio multimodale locale e parsing PDF locale; aggiungere test per file validi, invalidi, grandi e per errori.
5. **Memory migration:** migrare `api/memory.js` e l'aggiornamento automatico del profilo su Orbita Model; preservare preferenze, note, privacy e cancellazione.
6. **Tool runtime:** registro degli strumenti, validazione, permessi, rate limiting e conferme.
7. **Image generation:** sostituire separatamente Cloudflare Workers AI con un modello d'immagine self-hosted, oppure dichiarare esplicitamente che quella funzione resta dipendente da Cloudflare. Non rimuovere la funzione esistente prima di avere una sostituzione testata.
8. **Cutover:** impostare Orbita Model come unico motore AI predefinito solo dopo test di regressione, benchmark, sicurezza, prova di rollback e approvazione dell'infrastruttura.

## Criteri di accettazione per il cutover

- Nessuna chiamata a endpoint di inferenza Gemini o altri provider AI gestiti nel percorso chat/memoria.
- Gli allegati non vengono inviati a API esterne di modelli.
- Il modello self-hosted risponde a richieste reali e supera i benchmark concordati.
- Streaming, contesto, cronologia e memoria sono preservati.
- Le funzioni tool sono limitate, validate e autorizzate.
- Autenticazione, Row Level Security, quote, Stripe e UI continuano a funzionare.
- La generazione immagini è stata migrata o il suo limite è dichiarato; non si afferma indipendenza completa finché usa un servizio AI esterno.
- Nessun segreto è pubblico o registrato nei log.
- I test automatici e i test manuali su un deployment di prova passano.
- Nessun servizio GPU a pagamento viene avviato senza approvazione esplicita.
