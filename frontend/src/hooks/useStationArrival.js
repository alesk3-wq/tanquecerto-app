import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../api/api';
import { REFUEL_CHECK_RADIUS_KM } from '../constants/map';
import { haversineKm } from '../lib/distance';

const STORAGE_KEY = 'octa_arrival_answered';
// Respondeu o card de um posto: não pergunta de novo ali por 3h (mesmo prazo
// do cooldown de abastecimento).
const SILENCE_MS = 3 * 60 * 60 * 1000;

function readAnswered() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

function markAnswered(stations) {
  const now = Date.now();
  const recent = Object.entries(readAnswered()).filter(([, at]) => now - at < SILENCE_MS);
  const map = Object.fromEntries(recent);
  for (const s of stations) map[s.id] = now;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
}

function getFreshPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('sem GPS')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(p.coords),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

// Detecta que o usuário abriu o app (ou voltou pra ele) parado num posto.
// Nunca usa a posição salva no localStorage: ela pode ser do posto de ontem.
// `stations` vem do mais próximo pro mais distante — mais de um quando há
// postos vizinhos, pra o usuário poder corrigir qual é o dele.
export default function useStationArrival({ enabled, user }) {
  const [stations, setStations] = useState([]);
  const checking = useRef(false);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;

    async function check() {
      if (checking.current || document.visibilityState !== 'visible') return;
      checking.current = true;
      try {
        const { latitude, longitude, accuracy } = await getFreshPosition();
        // Sinal impreciso demais pra afirmar em qual posto a pessoa está
        if (accuracy > REFUEL_CHECK_RADIUS_KM * 1000) return;

        const { data } = await api.get('/stations/near', {
          params: { lat: latitude, lng: longitude, radius: REFUEL_CHECK_RADIUS_KM },
        });
        const here = data
          .map((s) => ({ ...s, km: haversineKm(latitude, longitude, parseFloat(s.latitude), parseFloat(s.longitude)) }))
          .filter((s) => s.km <= REFUEL_CHECK_RADIUS_KM)
          .sort((a, b) => a.km - b.km);
        if (!here.length) { if (!cancelled) setStations([]); return; }

        const answeredAt = readAnswered()[here[0].id];
        if (answeredAt && Date.now() - answeredAt < SILENCE_MS) return;

        // Acabou de abastecer aqui (inclusive por outro caminho): não pergunta
        if (user) {
          const { data: cooldown } = await api.get(`/stations/${here[0].id}/refuel-cooldown`);
          if (cooldown.blocked) return;
        }
        if (!cancelled) setStations(here);
      } catch {
        // Sem GPS ou sem rede: o mapa já avisa, o card só não aparece
      } finally {
        checking.current = false;
      }
    }

    check();
    document.addEventListener('visibilitychange', check);
    return () => {
      cancelled = true;
      // Libera a próxima montagem mesmo com um GPS ainda em andamento
      checking.current = false;
      document.removeEventListener('visibilitychange', check);
    };
  }, [enabled, user]);

  const answer = useCallback(() => {
    markAnswered(stations);
    setStations([]);
  }, [stations]);

  return { stations, answer };
}
