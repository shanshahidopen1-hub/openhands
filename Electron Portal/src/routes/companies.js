const express = require('express');
const { db } = require('../models/database');
const { v4: uuidv4 } = require('uuid');
const auth = require('../middleware/auth');

const router = express.Router();

// Get all companies
router.get('/', auth, (req, res) => {
  try {
    const companies = db.prepare('SELECT * FROM companies ORDER BY created_at DESC').all();
    res.json(companies);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch companies' });
  }
});

// Get company by ID
router.get('/:id', auth, (req, res) => {
  try {
    const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(req.params.id);
    if (!company) return res.status(404).json({ error: 'Company not found' });
    res.json(company);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch company' });
  }
});

// Create company
router.post('/', auth, (req, res) => {
  try {
    const { name, address, phone, email } = req.body;
    if (!name) return res.status(400).json({ error: 'Company name required' });
    
    const id = uuidv4();
    db.prepare('INSERT INTO companies (id, name, address, phone, email, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, name, address, phone, email, new Date().toISOString());
    res.json({ id, name, address, phone, email });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create company' });
  }
});

// Update company
router.put('/:id', auth, (req, res) => {
  try {
    const { name, address, phone, email, isActive } = req.body;
    db.prepare('UPDATE companies SET name = ?, address = ?, phone = ?, email = ?, is_active = ?, updated_at = ? WHERE id = ?').run(name, address, phone, email, isActive ? 1 : 0, new Date().toISOString(), req.params.id);
    res.json({ message: 'Company updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update company' });
  }
});

// Delete company
router.delete('/:id', auth, (req, res) => {
  try {
    db.prepare('DELETE FROM companies WHERE id = ?').run(req.params.id);
    res.json({ message: 'Company deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete company' });
  }
});

module.exports = router;