import { useEffect, useState } from 'react';
import api from '../api/api';

// Avaliações pendentes do usuário (GET /refuels/pending-reviews). `refreshKey`
// refaz a busca quando muda; com `enabled` falso, não busca nada.
export default function usePendingReviews({ enabled, refreshKey }) {
  const [pending, setPending] = useState([]);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    api.get('/refuels/pending-reviews')
      .then(({ data }) => { if (!cancelled) setPending(data); })
      .catch(() => {}); // lembrete é secundário: sem rede, só não aparece
    return () => { cancelled = true; };
  }, [enabled, refreshKey]);

  return enabled ? pending : [];
}
