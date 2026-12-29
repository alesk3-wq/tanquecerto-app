const { validationResult } = require('express-validator');
const db = require('../config/db');
const { findReviewable } = require('../services/reviewEligibilityService');

async function create(req, res, next) {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const { station_id, refuel_id, sentiment, comment } = req.body;

    const [station] = await db.query('SELECT id FROM stations WHERE id = ?', [station_id]);
    if (!station.length) return res.status(404).json({ error: 'Posto não encontrado.' });

    // Mesma regra do combustível, em trilha independente: um abastecimento pode
    // ter uma das avaliações pendente, as duas ou nenhuma.
    const eligible = await findReviewable('service', req.user.id, station_id, refuel_id);
    if (!eligible) {
      return res.status(403).json({ error: 'Você precisa registrar um abastecimento neste posto antes de avaliar o atendimento.' });
    }

    const [result] = await db.query(
      `INSERT INTO service_reviews (user_id, station_id, sentiment, comment, covers_until)
       SELECT user_id, station_id, ?, ?, created_at FROM refuels WHERE id = ?`,
      [sentiment, comment || null, eligible.id]
    );

    res.status(201).json({ id: result.insertId, station_id, sentiment, comment: comment || null });
  } catch (err) {
    next(err);
  }
}

module.exports = { create };
