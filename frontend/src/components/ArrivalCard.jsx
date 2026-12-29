import { useState } from 'react';
import BottomSheet, { SheetButton } from './BottomSheet';
import Icon from './Icon';
import { repConfig } from '../constants/reputation';

const COPY = {
  good:    { icon: '✅', title: 'Boas avaliações por aqui',  text: 'Motoristas aprovaram o combustível deste posto.' },
  suspect: { icon: '⚠️', title: 'Atenção',                   text: 'As avaliações deste posto são divididas.' },
  bad:     { icon: '⛔', title: 'Cuidado',                   text: 'Motoristas relataram problemas com o combustível deste posto.' },
  unknown: { icon: '❔', title: 'Ainda sem dados suficientes', text: 'Este posto tem poucas avaliações. Se abastecer, conte como foi e ajude a comunidade.' },
};

// Card que aparece quando o app é aberto num posto: diz se dá pra confiar e
// leva pro registro do abastecimento.
export default function ArrivalCard({ stations, onRefuel, onDismiss }) {
  const [chosenId, setChosenId] = useState(null);
  const station = stations.find((s) => s.id === chosenId) ?? stations[0];
  const others = stations.filter((s) => s.id !== station.id).slice(0, 3);
  const copy = COPY[station.reputation] ?? COPY.unknown;
  const { color, label } = repConfig(station.reputation);

  return (
    <BottomSheet
      open
      onClose={onDismiss}
      title="Vai abastecer aqui?"
      subtitle={[station.name, station.brand].filter(Boolean).join(' • ')}
    >
      <div
        className="rounded-2xl p-4 flex items-start gap-3.5"
        style={{ background: `${color}1f`, border: `1.5px solid ${color}80` }}
      >
        <span className="text-3xl leading-none mt-0.5" aria-hidden="true">{copy.icon}</span>
        <div className="min-w-0">
          <p
            className="inline-block text-[11px] font-bold uppercase tracking-[0.07em] rounded-full px-2.5 py-0.5 mb-1.5 text-navy-950"
            style={{ background: station.reputation === 'unknown' ? '#94a3b8' : color }}
          >
            {label}
          </p>
          <p className="font-bold text-slate-100 text-base leading-snug">{copy.title}</p>
          <p className="text-sm text-slate-300 mt-1 leading-relaxed">{copy.text}</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 mt-5">
        <SheetButton variant="primary" onClick={() => onRefuel(station)}>
          <Icon name="combustivel" size={16} />Vou abastecer
        </SheetButton>
        <SheetButton onClick={onDismiss}>Não vou abastecer</SheetButton>
      </div>

      {others.length > 0 && (
        <div className="mt-5 pt-4 border-t border-navy-600">
          <p className="text-xs text-slate-400 mb-2.5">Está em outro posto?</p>
          <div className="flex flex-col gap-2">
            {others.map((s) => (
              <SheetButton key={s.id} onClick={() => setChosenId(s.id)}>
                <span className="truncate">{[s.name, s.brand].filter(Boolean).join(' • ')}</span>
              </SheetButton>
            ))}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
