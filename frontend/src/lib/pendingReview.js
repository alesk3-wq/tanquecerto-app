import { FUEL_LABELS } from '../constants/fuels';

const DAY_MS = 24 * 60 * 60 * 1000;

export function pendingReviewPath(item) {
  const page = item.kind === 'service' ? 'service-review' : 'report';
  return `/stations/${item.station_id}/${page}?abastecimento=${item.refuel_id}`;
}

// "Combustível (Gasolina)" ou "Atendimento"
export function pendingReviewLabel(item) {
  return item.kind === 'service' ? 'Atendimento' : `Combustível (${FUEL_LABELS[item.fuel_type] ?? item.fuel_type})`;
}

// "22/12, há 7 dias" — data e distância juntas pra não confundir abastecimentos
export function refuelDateLabel(refueledAt) {
  const date = new Date(refueledAt);
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((midnight(new Date()) - midnight(date)) / DAY_MS);
  const ago = days <= 0 ? 'hoje' : days === 1 ? 'ontem' : `há ${days} dias`;
  return `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${ago}`;
}
