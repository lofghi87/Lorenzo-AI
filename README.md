# Orbita AI

Orbita AI è un assistente web con conversazioni in streaming, analisi di immagini e PDF, cronologia per account, memoria personale, strumenti di chat e generazione di immagini.

## Stato del motore AI

La migrazione verso un motore self-hosted è in corso. Il branch di questa Pull Request include una prima base di architettura provider-neutral, un adapter per un runtime controllato dal progetto e una configurazione Docker Compose per testare Qwen3-1.7B in formato GGUF con llama.cpp, inizialmente in locale su CPU.

**La migrazione non è ancora completata:** il percorso produttivo di `api/chat.js` e `api/memory.js` continua a contenere chiamate Gemini. La generazione di immagini in `api/generate-image.js` continua a usare Cloudflare Workers AI. Non è stato avviato alcun server GPU e il traffico produttivo non è stato spostato. Non rimuovere le credenziali Gemini o Cloudflare finché le rispettive funzioni non sono state migrate e testate.

La guida del proof of concept è in [inference/README.md](inference/README.md); l'architettura target e le fasi di cutover sono in [docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md).

## Componenti

- **Frontend:** HTML, CSS e JavaScript; PWA responsive per iPhone, iPad e desktop.
- **Autenticazione, database, Storage e memoria:** Supabase.
- **Hosting e API serverless:** Vercel.
- **Abbonamenti e pagamenti:** Stripe.
- **Generazione immagini attuale:** Cloudflare Workers AI (da migrare separatamente per ottenere indipendenza completa dai provider AI).
- **Test:** Node.js `node --test`, eseguiti da GitHub Actions.

## Variabili d'ambiente

Configura le variabili esclusivamente lato server e negli ambienti Vercel corretti:

- `SUPABASE_SERVICE_ROLE_KEY`: chiave amministrativa server-side di Supabase. Non inserirla nel frontend, in file pubblici o in messaggi.
- `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN`: richieste dalla generazione immagini attuale.
- `GEMINI_API_KEY`: ancora richiesta dal percorso chat/memoria esistente finché la migrazione non viene completata.
- `ORBITA_AI_PROVIDER`, `ORBITA_MODEL_BASE_URL`, `ORBITA_MODEL_NAME`, `ORBITA_MODEL_API_KEY`: configurazione server-side prevista per l'endpoint self-hosted; non abilitarla in produzione prima di avere un endpoint reale collaudato.

La chiave Supabase publishable presente nel frontend è una chiave pubblica destinata a essere esposta. Le tabelle e i bucket devono comunque avere policy Row Level Security/Storage corrette: una chiave pubblica non sostituisce le policy di accesso.

## Database: migrazioni richieste

Le migrazioni SQL in `supabase/migrations/` vanno eseguite nel **SQL Editor** del progetto Supabase, nell'ordine del nome file:

1. `202610270001_image_generation_daily_limits.sql` — contatore immagini giornaliero.
2. `202610270002_ai_chat_daily_limits.sql` — contatore persistente delle richieste chat per account o visitatore anonimo.
3. `202610270003_private_chat_and_storage_policies.sql` — policy di accesso alla cronologia e agli allegati privati.
4. `202610290001_user_memories.sql` — tabella privata delle vecchie note di memoria e policy Row Level Security.
5. `202610290002_user_memory_profiles.sql` — profilo riassuntivo personale.
6. `202610290003_user_memory_enabled.sql` — preferenza persistente per attivare o disattivare la memoria.
7. `202612190001_premium_subscriptions.sql` — supporto ai dati delle sottoscrizioni Premium.

Per usare la memoria, il riepilogo generato e l'interruttore attiva/disattiva, applica le migration quarta, quinta e sesta. Il riepilogo viene costruito dal profilo già salvato, dalle note precedenti e dai messaggi recenti dell'utente nelle sue chat. “Elimina e disattiva la memoria” rimuove il profilo e le vecchie note e spegne la memoria. Disattivare la memoria senza eliminarla conserva il profilo ma impedisce al backend di usarlo o aggiornarlo nelle nuove risposte. La memoria è disponibile solo agli utenti autenticati. Evita di salvare password, chiavi API e dati molto sensibili.

La seconda migrazione è necessaria per i limiti persistenti e per il pannello di utilizzo chat. Senza account sono consentite al massimo 5 richieste al giorno e 3 ogni 15 minuti; con account restano 40 richieste al giorno (200 per Premium, se correttamente configurato). Se la tabella non è stata creata, l'API usa temporaneamente limiti in memoria per istanza, non distribuiti.

## Test

Con Node.js 20 o successivo:

```sh
npm test
```

GitHub Actions esegue i test su ogni pull request verso `main` e a ogni push su `main`.

## Checklist prima del lancio

1. Applica le migration SQL nell'ordine e verifica policy e Row Level Security.
2. Verifica le variabili server-side Vercel; dopo ogni modifica, esegui un nuovo deployment.
3. Il bucket `lorenzo-attachments` deve essere privato e gli oggetti devono trovarsi in cartelle che iniziano con l'ID del proprietario. Prima della migration Storage, controlla eventuali policy generiche troppo permissive su `storage.objects`.
4. Completa e fai controllare `privacy.html` e `terms.html`: sono bozze iniziali, non un parere legale.
5. Esegui i test manuali sotto con un account di prova e ripeti con una seconda registrazione per verificare la separazione dei dati.

## Test manuale consigliato

- Creare un account, uscire e accedere nuovamente.
- Inviare messaggi brevi e lunghi e verificare lo streaming.
- Copiare e rigenerare una risposta; simulare un errore e verificare che la risposta precedente resti disponibile.
- Caricare immagini e PDF, rimuovere un allegato prima dell'invio e verificare gli errori.
- Generare un'immagine, aggiornare la pagina e riaprire la chat per verificare che immagine e cronologia siano ancora disponibili.
- Eliminare una chat, controllare il contatore d'uso e visualizzare l'orario del reset.
- Eliminare un account di prova e verificare che non possa più accedere e che i dati collegati siano stati rimossi.
- Ripetere i controlli da iPhone e da browser desktop, con tema scuro e chiaro.
- Per la migrazione self-hosted, verificare anche autenticazione al server modello, risposta reale, streaming, gestione timeout, contesto e assenza di chiamate a provider AI esterni.

## Limiti noti

- Le risposte AI possono essere inesatte; le informazioni importanti vanno verificate.
- Le quote temporanee in memoria non sono distribuite tra le istanze serverless.
- La cancellazione di dati su servizi esterni può fallire; il sito non deve dichiarare i dati rimossi se il servizio non conferma.
- I test automatici non garantiscono il corretto funzionamento in ogni browser e configurazione. Il collaudo manuale sul deployment reale resta necessario.
