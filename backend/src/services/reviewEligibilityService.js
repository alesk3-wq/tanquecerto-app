const db = require('../config/db');

// As duas trilhas de avaliação têm a mesma regra, cada uma na sua tabela.
const TABLES = { fuel: 'reports', service: 'service_reviews' };

// Dias até o abastecimento mais recente virar pendência sozinho, sem o
// usuário ter abastecido de novo.
const DAYS_TO_REMIND = 2;

// Um abastecimento está avaliado se existe avaliação do usuário naquele posto
// que cobre o instante em que ele foi registrado. `covers_until` é o
// created_at do abastecimento avaliado: avaliar um abastecimento dá baixa nele
// e nos anteriores do mesmo posto, nunca nos mais novos. NULL = avaliação
// anterior à coluna, vale a data da própria avaliação.
function notReviewedSql(kind) {
  return `NOT EXISTS (
    SELECT 1 FROM ${TABLES[kind]} rev
    WHERE rev.user_id = r.user_id AND rev.station_id = r.station_id
      AND COALESCE(rev.covers_until, rev.created_at) >= r.created_at
  )`;
}

const HAS_LATER_SQL = 'EXISTS (SELECT 1 FROM refuels later WHERE later.user_id = r.user_id AND later.id > r.id)';

// Abastecimento que pode ser avaliado neste posto. Com refuelId, só aquele;
// sem, o mais recente ainda não avaliado.
async function findReviewable(kind, userId, stationId, refuelId) {
  const id = parseInt(refuelId);
  const byId = Number.isInteger(id);
  const [[refuel]] = await db.query(
    `SELECT r.id, r.fuel_type, r.refueled_at, s.name AS station_name, s.brand AS station_brand,
            s.address AS station_address, ${HAS_LATER_SQL} AS has_later
     FROM refuels r
     JOIN stations s ON s.id = r.station_id
     WHERE r.user_id = ? AND r.station_id = ? ${byId ? 'AND r.id = ?' : ''}
       AND ${notReviewedSql(kind)}
     ORDER BY r.id DESC
     LIMIT 1`,
    byId ? [userId, stationId, id] : [userId, stationId]
  );
  if (!refuel) return null;
  return { ...refuel, has_later: !!refuel.has_later };
}

// Pendências do usuário, da mais recente pra mais antiga. O abastecimento
// recém-registrado fica de fora: só entra quando o usuário abastece de novo ou
// depois de DAYS_TO_REMIND dias (combustível só dá pra julgar rodando).
// No máximo uma por posto e trilha, porque avaliar uma dá baixa nas anteriores.
async function listPending(userId) {
  const select = (kind, extra = '') => `
    SELECT r.id AS refuel_id, r.station_id, s.name AS station_name, s.brand AS station_brand,
           s.address AS station_address, r.fuel_type, r.refueled_at, '${kind}' AS kind
    FROM refuels r
    JOIN stations s ON s.id = r.station_id
    WHERE r.user_id = ?
      AND (r.created_at <= NOW() - INTERVAL ${DAYS_TO_REMIND} DAY OR ${HAS_LATER_SQL})
      AND ${notReviewedSql(kind)} ${extra}`;

  // Combustível tem limite de 1 avaliação por posto por dia: não listar o que
  // o envio recusaria hoje (volta a aparecer amanhã).
  const notReportedToday = `AND NOT EXISTS (
    SELECT 1 FROM reports t
    WHERE t.user_id = r.user_id AND t.station_id = r.station_id AND DATE(t.created_at) = CURDATE()
  )`;

  const [rows] = await db.query(
    `SELECT * FROM (${select('fuel', notReportedToday)} UNION ALL ${select('service')}) pending
     ORDER BY refuel_id DESC, kind ASC`,
    [userId, userId]
  );

  const seen = new Set();
  return rows.filter((row) => {
    const key = `${row.kind}_${row.station_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

module.exports = { findReviewable, listPending };
