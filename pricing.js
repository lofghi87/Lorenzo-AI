(() => {
  const SUPABASE_URL = 'https://bknkgctmpgiuxvahbbzs.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_rZEaUwMU4CCl7kUPdUlvuw_cuX2n9hB';
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const $ = id => document.getElementById(id);
  const message = value => { $('pageMessage').textContent = value || ''; };
  let session = null;

  async function authorizedPost(path) {
    if (!session?.access_token) {
      window.location.href = '/login.html';
      return null;
    }
    const response = await fetch(path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + session.access_token }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Operazione non riuscita.');
    return data;
  }

  async function load() {
    try {
      const [{ data }, configResponse] = await Promise.all([
        client.auth.getSession(),
        fetch('/api/billing-config', { cache: 'no-store' })
      ]);
      session = data.session;
      const config = await configResponse.json().catch(() => ({}));
      if (config.configured && Number.isFinite(config.unitAmount)) {
        const amount = new Intl.NumberFormat('it-IT', {
          style: 'currency', currency: config.currency || 'EUR'
        }).format(config.unitAmount / 100);
        $('premiumPrice').innerHTML = amount + ' <small>/ mese</small>';
        $('subscribeButton').textContent = 'Passa a Premium';
        $('subscribeButton').disabled = false;
      } else {
        $('premiumPrice').textContent = 'In configurazione';
        $('subscribeButton').textContent = 'Abbonamento non disponibile';
        $('subscribeButton').disabled = true;
      }

      if (session?.access_token) {
        $('accountPanel').hidden = false;
        const response = await fetch('/api/subscription-status', {
          headers: { Authorization: 'Bearer ' + session.access_token },
          cache: 'no-store'
        });
        const status = await response.json().catch(() => ({}));
        if (response.ok && status.plan === 'premium') {
          $('subscriptionTitle').textContent = 'Hai Premium attivo';
          const end = status.currentPeriodEnd
            ? new Date(status.currentPeriodEnd).toLocaleDateString('it-IT')
            : '';
          $('subscriptionDetails').textContent = status.cancelAtPeriodEnd
            ? 'Il rinnovo è disattivato. L’accesso resta attivo fino al ' + end + '.'
            : 'Il tuo abbonamento è attivo' + (end ? ' fino al ' + end + '.' : '.');
          $('manageButton').hidden = false;
        } else {
          $('subscriptionTitle').textContent = 'Piano Free';
          $('subscriptionDetails').textContent = 'Non risulta un abbonamento Premium attivo.';
        }
      }

      const params = new URLSearchParams(window.location.search);
      if (params.get('checkout') === 'success') {
        message('Pagamento ricevuto. Stiamo verificando l’attivazione: aggiorna la pagina tra qualche secondo.');
      } else if (params.get('checkout') === 'cancelled') {
        message('Pagamento annullato. Non è stato attivato alcun abbonamento.');
      }
    } catch (error) {
      message(error.message || 'Impossibile caricare le informazioni del piano.');
    }
  }

  $('subscribeButton').addEventListener('click', async () => {
    $('subscribeButton').disabled = true;
    message('Apertura del pagamento sicuro…');
    try {
      const result = await authorizedPost('/api/create-checkout-session');
      if (result?.url) window.location.assign(result.url);
    } catch (error) {
      message(error.message);
      $('subscribeButton').disabled = false;
    }
  });

  $('manageButton').addEventListener('click', async () => {
    $('manageButton').disabled = true;
    message('Apertura della gestione abbonamento…');
    try {
      const result = await authorizedPost('/api/create-portal-session');
      if (result?.url) window.location.assign(result.url);
    } catch (error) {
      message(error.message);
      $('manageButton').disabled = false;
    }
  });

  load();
})();
