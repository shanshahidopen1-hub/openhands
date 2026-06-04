const express = require('express');
const { db } = require('../models/database');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const auth = require('../middleware/auth');

const router = express.Router();

// Generate license key
function generateLicenseKey() {
  const key = crypto.randomBytes(16).toString('hex').toUpperCase();
  return key.match(/.{4}/g).join('-');
}

// Get all licenses
router.get('/', auth, (req, res) => {
  try {
    const licenses = db.prepare(`
      SELECT l.*, u.name as user_name, u.email as user_email
      FROM licenses l
      LEFT JOIN users u ON l.user_id = u.id
      ORDER BY l.created_at DESC
    `).all();
    res.json(licenses);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch licenses' });
  }
});

// Create license
router.post('/', auth, (req, res) => {
  try {
    const { userId, subscriptionId, expiresAt } = req.body;
    if (!userId) return res.status(400).json({ error: 'User required' });
    
    const id = uuidv4();
    const licenseKey = generateLicenseKey();
    
    db.prepare('INSERT INTO licenses (id, user_id, subscription_id, license_key, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, userId, subscriptionId || null, licenseKey, expiresAt, new Date().toISOString());
    res.json({ id, licenseKey });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create license' });
  }
});

// Activate license
router.post('/activate', (req, res) => {
  try {
    const { licenseKey, machineId } = req.body;
    if (!licenseKey) return res.status(400).json({ error: 'License key required' });
    
    const license = db.prepare('SELECT * FROM licenses WHERE license_key = ?').get(licenseKey);
    if (!license) return res.status(404).json({ error: 'Invalid license key' });
    if (license.status !== 'active') return res.status(400).json({ error: 'License is not active' });
    
    db.prepare('UPDATE licenses SET machine_id = ?, activated_at = ?, status = ? WHERE id = ?').run(machineId, new Date().toISOString(), 'activated', license.id);
    res.json({ message: 'License activated successfully', license });
  } catch (error) {
    res.status(500).json({ error: 'Failed to activate license' });
  }
});

// Validate license
router.get('/validate/:key', (req, res) => {
  try {
    const license = db.prepare(`
      SELECT l.*, u.name as user_name 
      FROM licenses l 
      LEFT JOIN users u ON l.user_id = u.id 
      WHERE l.license_key = ?
    `).get(req.params.key);
    
    if (!license) return res.status(404).json({ valid: false, error: 'Invalid license' });
    if (license.status !== 'active' && license.status !== 'activated') return res.status(400).json({ valid: false, error: 'License not active' });
    
    res.json({ valid: true, license });
  } catch (error) {
    res.status(500).json({ error: 'Failed to validate license' });
  }
});

module.exports = router;