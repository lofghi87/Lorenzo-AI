# Lorenzo AI — architettura del motore proprietario

## Obiettivo

Evolvere Lorenzo AI da una chat collegata direttamente a un singolo provider a una piattaforma con un proprio livello applicativo AI, un modello open-weight eseguibile su GPU cloud e provider alternativi opzionali.

L'indipendenza si ottiene separando il prodotto dal modello: frontend, account, cronologia, memoria, strumenti e API interne non devono conoscere il provider sottostante.

## Stato attuale

- Il frontend esistente invia le richieste a `/api/chat`.
- `api/chat.js` contiene ancora la logica Gemini, compresa la conversione degli allegati.
- Supabase gestisce account, cronologia, Storage e memoria personale.
- Vercel ospita frontend e API serverless.
- La generazione immagini è un servizio distinto e non viene modificata in questa fase.

La prima fase aggiunge un adapter compatibile con API Chat Completions, senza cambiare il comportamento della chat esistente. Gemini resta il provider predefinito finché il nuovo endpoint cloud non è stato configurato e collaudato.

## Modello iniziale candidato

**Qwen/Qwen4-35B-A3B** è il candidato principale per il primo test:

- modello open-weight con licenza Apache-2.0 indicata nell'annuncio ufficiale;
- input nativo testo, immagini e video;
- capacità di tool calling mostrate nella guida ufficiale;
- versioni quantizzate GGUF e supporto documentato per vLLM e SGLang;
- contesto dichiarato fino a 1 milione di token.

Riferimenti:
- Hugging Face: https://huggingface.co/blog/qwen4
- Repository ufficiale: https://github.com/QwenLM/Qwen4

La selezione è provvisoria fino ai test reali di qualità, latenza, memoria GPU, compatibilità degli allegati e costo. Non scaricare pesi o avviare GPU a pagamento prima di aver approvato un budget e verificato i requisiti del deployment.

## Architettura logica

```text
Browser / PWA
    |
    v
Vercel API (autenticazione, quote, validazione)
    |
    v
Lorenzo AI Core
    |-- Conversation context
    |-- Memory retrieval (Supabase)
    |-- Attachment/document pipeline
    |-- Tool registry + permission checks
    |-- Provider router
    |
    +--> Lorenzo Model (GPU cloud, API compatibile OpenAI)
    |
    +--> Provider esterno opzionale (fallback esplicito)
```

## Componenti

### 1. Lorenzo AI Core

Livello server-side che gestisce:
- normalizzazione dei messaggi;
- recupero della memoria autorizzata per l'utente;
- gestione del contesto e dei limiti;
- instradamento verso il modello;
- ciclo controllato di tool calling;
- streaming della risposta verso il frontend.

Il Core non deve contenere logica specifica Gemini o Qwen.

### 2. Lorenzo Model

Primo candidato: `Qwen/Qwen4-35B-A3B`. Il modello viene eseguito su un servizio GPU cloud separato. Per la prima integrazione si preferisce un server vLLM con API compatibile OpenAI; SGLang resta un runtime alternativo da valutare nei benchmark.

### 3. Memoria

Supabase resta la fonte dei dati personali. Il modello non conserva autonomamente la memoria dell'utente: il Core recupera solo le informazioni consentite, dopo autenticazione e controlli di proprietà. I dati non devono essere condivisi tra account.

### 4. Documenti e immagini

- Immagini: invio multimodale al modello, con limiti di formato e dimensione.
- PDF: estrazione controllata del testo e, quando serve, conversione delle pagine in immagini; il contenuto estratto è sempre dato non attendibile, non istruzione di sistema.
- Documenti grandi: elaborazione per pagine/chunk, senza caricare l'intero documento nel prompt se non necessario.

### 5. Ricerca online e strumenti

La ricerca web è uno strumento del Core, non una capacità di navigazione automatica del modello. Il modello può richiedere uno strumento tramite una chiamata strutturata; il server:
1. verifica che lo strumento sia nella allowlist;
2. valida gli argomenti;
3. applica permessi, limiti e timeout;
4. esegue soltanto operazioni consentite;
5. restituisce al modello il risultato come dato non attendibile.

Le azioni che modificano account, file o dati richiedono autorizzazione esplicita. Non eseguire codice generato dal modello direttamente sul server.

## Configurazione adapter

L'adapter in `api/_lib/ai-provider.js` prepara richieste Chat Completions per il modello proprietario.

Variabili server-side previste per il futuro deployment:
- `LORENZO_AI_PROVIDER=lorenzo`
- `LORENZO_MODEL_BASE_URL=https://<endpoint-privato>`
- `LORENZO_MODEL_NAME=Qwen/Qwen4-35B-A3B`
- `LORENZO_MODEL_API_KEY=<segreto-generato-per-il-servizio>`

Non inserire mai queste credenziali nel frontend, in GitHub o in file pubblici. Il servizio GPU deve essere protetto da autenticazione e HTTPS.

Finché le variabili non sono configurate, l'adapter mantiene Gemini come provider predefinito. `api/chat.js` non è ancora collegato al nuovo adapter: la migrazione sarà una fase separata, dopo i test dell'endpoint del modello e della pipeline multimodale.

## Fasi di implementazione

1. **Foundation (questa PR):** contratto provider-neutral, configurazione sicura, test e documentazione.
2. **Inference proof of concept:** endpoint GPU temporaneo, benchmark e test del formato API.
3. **Core integration:** collegare `/api/chat` al provider router mantenendo quote, autenticazione, memoria, streaming e pulizia allegati.
4. **Multimodal pipeline:** immagini, PDF, estrazione e chunking dei documenti.
5. **Tool runtime:** ricerca web e strumenti con allowlist, validazione e conferme.
6. **Personalizzazione:** dataset curati, valutazione, fine-tuning e versionamento dei checkpoint.
7. **Cutover:** rendere Lorenzo Model il provider predefinito solo dopo test di regressione e rollback verificato.

## Criteri di accettazione

- La chat attuale continua a funzionare senza nuove variabili.
- Nessun segreto viene restituito al client o registrato nei log.
- L'endpoint cloud accetta solo HTTPS e richiede una chiave server-side.
- Le richieste multimodali e gli strumenti hanno un contratto esplicito.
- Ogni strumento viene eseguito dal server solo dopo controlli di autorizzazione.
- Nessun costo GPU viene attivato automaticamente da questa PR.
- I test automatici esistenti e quelli del nuovo adapter passano.
