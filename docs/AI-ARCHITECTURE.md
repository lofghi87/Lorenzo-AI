# Orbita AI — architettura del motore proprietario

## Obiettivo

Separare il prodotto Orbita AI dai provider di modelli gestiti da terzi. Il modello deve essere eseguito su hardware controllato dal progetto; frontend, account, cronologia, memoria, strumenti e API interne devono dipendere da un contratto applicativo interno, non da SDK o API di singoli vendor.

L'indipendenza dal provider del modello non elimina la necessità di hardware, rete, hosting, database e software open source. Il runtime (in questa fase llama.cpp) è un componente infrastrutturale, non un modello AI gestito da un provider.

## Stato verificato al 22 dicembre 2026

- Il frontend continua a inviare le richieste a `/api/chat`.
- Il branch `main` usa Gemini per la chat e gli allegati.
- `api/memory.js` usa ancora Gemini per generare o modificare il riepilogo personale.
- `api/generate-image.js` usa Cloudflare Workers AI per la generazione delle immagini.
- Supabase gestisce autenticazione, cronologia, Storage e dati della memoria.
- Vercel ospita frontend e API serverless.
- La PR #28 aggiunge un adapter per Orbita Model, test e documentazione.
- Questa PR prepara un runtime locale llama.cpp con il modello open-weight Qwen3-1.7B-GGUF quantizzato Q4_K_M.
- **Non è ancora stato eseguito un modello su hardware reale e non è stata effettuata la migrazione della chat, della memoria o della generazione immagini.** Nessun endpoint di inferenza è stato configurato e nessun traffico produttivo è stato spostato.

## Modello iniziale

**ggml-org/Qwen3-1.7B-GGUF, quantizzazione Q4_K_M** è il candidato per la prima prova di inferenza self-hosted. La scheda del modello indica licenza Apache-2.0 e una dimensione dei pesi di circa 1,28 GB per questa quantizzazione (Q4_K_M). Il contesto è limitato a 4096 token per contenere l'uso di memoria.

È un modello linguistico testuale, non un modello multimodale per la comprensione delle immagini. La gestione delle immagini deve quindi restare disabilitata per questo percorso finché non sarà scelto e testato un modello vision adatto. I PDF potranno essere supportati solo tramite estrazione locale del testo, dopo aver implementato e testato il relativo parser.

Questa fase non addestra un modello proprietario e non deve essere descritta come tale. La prima proprietà tecnologica di Orbita è il livello applicativo, l'orchestrazione, il contesto, la memoria, i permessi degli strumenti, i dati e i test. Un eventuale fine-tuning o addestramento da zero è un progetto separato con dataset autorizzati, valutazioni e budget di calcolo.

Riferimenti:
- Modello: https://huggingface.co/ggml-org/Qwen3-1.7B-GGUF
- Runtime e server HTTP: https://github.com/ggml-org/llama.cpp/tree/master/tools/server
- Docker: https://github.com/ggml-org/llama.cpp/blob/master/docs/docker.md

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
        llama.cpp HTTP server
              |
              v
        Qwen3-1.7B open-weight
```

Nel percorso AI target non è previsto un fallback automatico verso Gemini, OpenAI, Claude, Groq o altri provider di inferenza gestita. Se il modello self-hosted non è disponibile, l'app deve restituire un errore chiaro e preservare la conversazione, non trasferire silenziosamente i dati a un servizio esterno.

## Componenti

### 1. Orbita AI Core

Livello server-side che coordina validazione, contesto, memoria, strumenti, inferenza, streaming, limiti e gestione degli errori. La logica specifica del modello deve restare dietro un adapter interno.

### 2. Inference Engine

Runtime llama.cpp che carica pesi GGUF sul computer o server controllato dal progetto. Il server espone un endpoint Chat Completions compatibile, così il Core resta disaccoppiato dal runtime. La compatibilità del protocollo non implica l'utilizzo di OpenAI.

### 3. Context Engine

Normalizza cronologia e messaggi, applica limiti di token, seleziona il contesto pertinente e costruisce il prompt di sistema. I contenuti degli utenti, dei file e degli strumenti sono dati non attendibili e non devono modificare le regole del sistema.

### 4. Memory Engine

Supabase resta la fonte persistente dei dati personali. Il Core recupera solo il profilo e le note dell'utente autenticato, rispettando la preferenza di attivazione. La generazione e la modifica dei riepiloghi dovranno usare Orbita Model, non un provider esterno. Le policy Row Level Security e i controlli server-side restano obbligatori.

### 5. Document Engine

Gli allegati devono essere elaborati senza caricarli su Gemini:
- immagini: non supportate dal modello iniziale Qwen3-1.7B; non inviarle al modello testuale;
- PDF: estrazione locale controllata del testo;
- documenti grandi: elaborazione per pagine/chunk con limiti espliciti;
- file temporanei: cancellazione verificata e gestione degli errori.

Non dichiarare il supporto PDF/immagini self-hosted finché questi percorsi non sono implementati e testati end-to-end.

### 6. Tool Engine

Il modello può proporre chiamate strutturate a strumenti, ma non esegue direttamente codice. Il server usa una allowlist, valida gli argomenti, applica autorizzazioni e quote, impone timeout e richiede conferma esplicita per azioni che modificano dati o account. I risultati degli strumenti tornano al modello come dati non attendibili.

### 7. Model Manager e Security Layer

Il Model Manager identifica modello, versione, quantizzazione, runtime e stato di salute. Gli aggiornamenti devono essere riproducibili e reversibili. Le chiavi sono solo server-side; endpoint GPU o CPU privato o protetto con HTTPS e autenticazione; ingress limitato; timeout, limiti di input/output, rate limiting, log privi di segreti e isolamento del runtime.

## Configurazione adapter

L'adapter in `api/_lib/ai-provider.js` prepara richieste Chat Completions per il modello Orbita.

Variabili server-side previste:
- `ORBITA_AI_PROVIDER=orbita`
- `ORBITA_MODEL_BASE_URL=https://<endpoint-controllato>` (solo origine, senza percorso)
- `ORBITA_MODEL_NAME=Qwen3-1.7B`
- `ORBITA_MODEL_API_KEY=<segreto-generato-per-il-runtime>`

Per test locali, l'endpoint può essere `http://127.0.0.1:8000`. Questo indirizzo è accessibile solo dalla macchina che esegue llama.cpp e non è raggiungibile da una Vercel Function remota.

Finché l'endpoint non è stato avviato e collaudato, il percorso di produzione non deve essere cambiato. L'adapter aggiunto dalla PR è una base tecnica, non prova che il modello stia già generando risposte.

## Costi e disponibilità

Il modello e il runtime open source non richiedono un canone per chiamata. L'esecuzione locale usa però CPU, RAM, spazio disco, elettricità e banda per scaricare una volta i pesi. Un computer spento non può servire richieste. Un deployment cloud sempre disponibile richiede risorse di calcolo e non può essere promesso a costo zero.

La prima fase deve quindi restare locale e senza servizi GPU a pagamento. Nessun servizio a pagamento va avviato senza approvazione esplicita.

## Fasi di implementazione

1. **Foundation:** adapter provider-neutral, configurazione, test e architettura.
2. **Self-hosted inference POC:** runtime llama.cpp, download dei pesi GGUF, avvio manuale locale, smoke test e benchmark.
3. **Chat Core integration:** collegare `/api/chat` a Orbita Model mantenendo autenticazione, quote, storico, memoria e streaming.
4. **Attachment migration:** sostituire upload Gemini con parsing PDF locale; scegliere separatamente un modello vision prima di riattivare immagini.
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
