import BottomSheet from './BottomSheet';
import PendingReviewList from './PendingReviewList';
import useSheet from '../hooks/useSheet';

// Bomba vermelha flutuante do mapa: lembra das avaliações que ficaram pra trás.
// Tocar sempre abre a lista (mesmo com uma só), pra a pessoa ver posto e data
// antes de avaliar. O card fica na URL, então o voltar do Android o fecha.
export default function PendingReviewPump({ items }) {
  const [open, openSheet, closeSheet] = useSheet('pendentes');
  if (!items.length) return null;

  const text = items.length === 1 ? 'Avaliação do último posto pendente' : `${items.length} avaliações pendentes`;

  return (
    <>
      <button
        type="button"
        onClick={() => openSheet('1')}
        aria-label={`${text}. Ver lista`}
        className="flex items-center gap-3 cursor-pointer active:scale-[0.97] transition-transform"
      >
        <span className="relative bg-rep-bad text-white text-xs font-bold leading-snug rounded-xl px-3 py-2 max-w-[150px] text-left shadow-xl">
          {text}
          <span className="absolute -right-1 top-1/2 -translate-y-1/2 rotate-45 w-2.5 h-2.5 bg-rep-bad" aria-hidden="true" />
        </span>
        <span className="pump-pulse relative w-14 h-14 rounded-full bg-rep-bad border-2 border-white flex items-center justify-center flex-shrink-0">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" />
            <path d="M2.5 21h13" />
            <path d="M7 7h4v4H7z" />
            <path d="M14 12h1.5a2 2 0 0 1 2 2v2.5a1.75 1.75 0 0 0 3.5 0V9l-3.5-3.5" />
          </svg>
          <span className="absolute -top-1.5 -right-1.5 min-w-6 h-6 px-1 rounded-full bg-white text-rep-bad text-xs font-extrabold flex items-center justify-center" aria-hidden="true">
            {items.length}
          </span>
        </span>
      </button>

      <BottomSheet
        open={!!open}
        onClose={closeSheet}
        title="Avaliações pendentes"
        subtitle="Confira o posto e a data antes de avaliar."
      >
        <PendingReviewList items={items} />
      </BottomSheet>
    </>
  );
}
