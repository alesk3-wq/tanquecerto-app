import { FUEL_LABELS } from '../constants/fuels';
import { refuelDateLabel } from '../lib/pendingReview';

// Cabeçalho das telas de avaliação: deixa bem claro qual posto e qual
// abastecimento estão sendo avaliados, pra não avaliar o posto errado.
export default function ReviewTarget({ refuel, showFuel }) {
  return (
    <div className="bg-navy-800 rounded-2xl border-2 border-rep-suspect shadow-lg shadow-black/20 p-4">
      <p className="text-rep-suspect text-[11px] font-bold uppercase tracking-[0.07em] mb-2">
        {refuel.has_later ? 'Abastecimento anterior, não o último' : 'Você está avaliando'}
      </p>
      <p className="font-bold text-lg leading-snug text-slate-100">{refuel.station_name}</p>
      {(refuel.station_brand || refuel.station_address) && (
        <p className="text-sm text-slate-400 mt-0.5">
          {[refuel.station_brand, refuel.station_address].filter(Boolean).join(' • ')}
        </p>
      )}
      <p className="text-sm text-slate-200 mt-2">
        {showFuel && <><strong className="text-accent">{FUEL_LABELS[refuel.fuel_type] ?? refuel.fuel_type}</strong>{' • '}</>}
        Abastecido em <strong>{refuelDateLabel(refuel.refueled_at)}</strong>
      </p>
    </div>
  );
}
