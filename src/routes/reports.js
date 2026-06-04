const express = require('express');
const { db } = require('../models/database');
const auth = require('../middleware/auth');

const router = express.Router();

// Dashboard stats
router.get('/dashboard', auth, (req, res) => {
  try {
    const users = db.prepare('SELECT COUNT(*) as count FROM users').get();
    const companies = db.prepare('SELECT COUNT(*) as count FROM companies').get();
    const licenses = db.prepare('SELECT COUNT(*) as count FROM licenses').get();
    const activeLicenses = db.prepare("SELECT COUNT(*) as count FROM licenses WHERE status = 'active' OR status = 'activated'").get();
    
    res.json({
      totalUsers: users.count,
      totalCompanies: companies.count,
      totalLicenses: licenses.count,
      activeLicenses: activeLicenses.count
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch dashboard stats' });
  }
});

// User activity report
router.get('/users', auth, (req, res) => {
  try {
    const users = db.prepare(`
      SELECT u.id, u.name, u.email, u.created_at, u.is_active,
             COUNT(l.id) as license_count,
             c.name as company_name
      FROM users u
      LEFT JOIN licenses l ON u.id = l.user_id
      LEFT JOIN companies c ON u.company_id = c.id
      GROUP BY u.id
      ORDER BY u.created_at DESC
    `).all();
    
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch user report' });
  }
});

// License report
router.get('/licenses', auth, (req, res) => {
  try {
    const licenses = db.prepare(`
      SELECT l.*, u.name as user_name, u.email as user_email, s.plan_name
      FROM licenses l
      LEFT JOIN users u ON l.user_id = u.id
      LEFT JOIN subscriptions s ON l.subscription_id = s.id
      ORDER BY l.created_at DESC
    `).all();
    
    res.json(licenses);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch license report' });
  }
});

module.exports = router;