# Lorenzo AI — configurazione monetizzazione

Questa implementazione è una base tecnica. Non attivare pagamenti reali finché il titolare adulto non ha completato la configurazione, i test e la verifica degli obblighi commerciali e fiscali.

## Stripe

1. Il titolare adulto apre e verifica l'account Stripe. Per un utente minorenne, Stripe richiede un rappresentante adulto/tutore legale prima di accettare addebiti e trasferire fondi.
2. Creare un prodotto "Lorenzo AI Premium" con un prezzo ricorrente di **4,99 EUR al mese** (importo Stripe: **499 centesimi**, valuta **EUR**, intervallo **month**).
3. Copiare l'ID del prezzo Stripe, nel formato price_...
4. Configurare su Vercel (Production e Preview separatamente):
   - STRIPE_SECRET_KEY
   - STRIPE_WEBHOOK_SECRET
   - STRIPE_PREMIUM_PRICE_ID
   - APP_URL (URL canonico del sito, senza slash finale)
   - SUPABASE_SERVICE_ROLE_KEY
   - SUPABASE_PUBLISHABLE_KEY (facoltativa se si usa la chiave pubblicabile già presente nel progetto)
5. In Stripe creare un webhook verso /api/stripe-webhook e sottoscrivere:
   - checkout.session.completed
   - customer.subscription.created
   - customer.subscription.updated
   - customer.subscription.deleted
6. Applicare la migration supabase/migrations/202612190001_premium_subscriptions.sql al progetto Supabase.
7. Testare con Stripe test mode: primo acquisto, rinnovo, annullamento a fine periodo, pagamento fallito, account non autenticato, webhook con firma errata e riinvio dello stesso evento.
8. Passare alla modalità live solo dopo aver verificato webhook, prezzo, termini, privacy, contatti del titolare, rimborsi e requisiti fiscali/consumeristici con il genitore/tutore e un professionista competente.

Il backend accetta esclusivamente un prezzo Stripe attivo di **4,99 EUR al mese**: configurare un Price diverso rende il checkout non disponibile, evitando discrepanze tra importo scelto e importo addebitato.

## Piani configurati nel codice

- Free: 40 richieste chat e 5 immagini al giorno.
- Premium: 200 richieste chat e 25 immagini al giorno.
- Prezzo Premium: 4,99 EUR al mese.
- L'accesso Premium viene riconosciuto solo con stato Stripe active o trialing e periodo non scaduto.
- Le quote sono applicate lato server; il browser non può auto-attribuirsi Premium.

Se si cambiano i limiti, aggiornare sia il backend sia la pagina /pricing.html.

## Google AdSense

1. Il genitore/tutore deve usare il proprio Account Google per richiedere AdSense e ricevere i pagamenti, dato che il publisher deve avere almeno 18 anni.
2. La registrazione non garantisce l'approvazione: Google valuta qualità, originalità, navigazione e conformità del sito.
3. Non aggiungere lo script o gli slot pubblicitari finché l'account non è approvato e non sono disponibili il Publisher ID e gli slot.
4. Prima di mostrare annunci agli utenti nello Spazio economico europeo, verificare gli obblighi di consenso e usare una CMP certificata da Google, oltre ad aggiornare l'informativa privacy e la gestione dei cookie.
5. Prevedere l'esclusione degli annunci per gli utenti Premium solo quando la relativa logica di visualizzazione è stata testata.

## Variabili e segreti

Non inserire mai chiavi Stripe segrete, webhook secrets o SUPABASE_SERVICE_ROLE_KEY nel repository o nel codice del browser. Conservare solo le chiavi pubblicabili nel client.
