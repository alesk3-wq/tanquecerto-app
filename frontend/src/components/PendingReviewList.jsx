import { useNavigate } from 'react-router-dom';
import { pendingReviewLabel, pendingReviewPath, refuelDateLabel } from '../lib/pendingReview';

export default function PendingReviewList({ items }) {
  const navigate = useNavigate();

  return (
    <ul className="space-y-3 list-none">
      {items.map((item) => (
        <li key={`${item.kind}-${item.refuel_id}`}>
          <button
            type="button"
            onClick={() => navigate(pendingReviewPath(item))}
            className="w-full text-left bg-navy-800 border border-rep-bad/50 rounded-xl p-4 flex items-center gap-3 cursor-pointer hover:bg-navy-750 active:scale-[0.98] transition-all"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-slate-100 truncate">{item.station_name}</span>
              {(item.station_brand || item.station_address) && (
                <span className="block text-xs text-slate-400 truncate mt-0.5">
                  {[item.station_brand, item.station_address].filter(Boolean).join(' • ')}
                </span>
              )}
              <span className="block text-xs text-slate-300 mt-1.5">{pendingReviewLabel(item)}</span>
              <span className="block text-xs font-semibold text-rep-suspect mt-0.5">
                Abastecido em {refuelDateLabel(item.refueled_at)}
              </span>
            </span>
            <span className="flex-shrink-0 bg-rep-bad text-white text-xs font-bold rounded-lg px-3 py-2">Avaliar</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
