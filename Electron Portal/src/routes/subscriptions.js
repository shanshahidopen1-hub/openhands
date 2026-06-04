const express = require('express');
const { db } = require('../models/database');
const { v4: uuidv4 } = require('uuid');
const auth = require('../middleware/auth');

const router = express.Router();

// Get all subscriptions
router.get('/', auth, (req, res) => {
  try {
    const subscriptions = db.prepare(`
      SELECT s.*, c.name as company_name 
      FROM subscriptions s 
      LEFT JOIN companies c ON s.company_id = c.id 
      ORDER BY s.created_at DESC
    `).all();
    res.json(subscriptions);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch subscriptions' });
  }
});

// Create subscription
router.post('/', auth, (req, res) => {
  try {
    const { companyId, planName, startDate, endDate } = req.body;
    if (!companyId || !planName) return res.status(400).json({ error: 'Company and plan required' });
    
    const id = uuidv4();
    db.prepare('INSERT INTO subscriptions (id, company_id, plan_name, start_date, end_date, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, companyId, planName, startDate, endDate, new Date().toISOString());
    res.json({ id, companyId, planName });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create subscription' });
  }
});

// Update subscription
router.put('/:id', auth, (req, res) => {
  try {
    const { planName, status, startDate, endDate } = req.body;
    db.prepare('UPDATE subscriptions SET plan_name = ?, status = ?, start_date = ?, end_date = ? WHERE id = ?').run(planName, status, startDate, endDate, req.params.id);
    res.json({ message: 'Subscription updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update subscription' });
  }
});

module.exports = router;