// Migration 2: UAE Leave Management (PostgreSQL) → Portal (SQLite)
const { Client } = require('pg');
const Database = require('better-sqlite3');

const PORTAL = new Database('./data/portal.db');
PORTAL.pragma('foreign_keys = OFF');

async function migrate() {
  const pg = new Client({ host: 'localhost', port: 5432, user: 'postgres', password: 'postgres123', database: 'uae_leave_management' });
  await pg.connect();
  console.log('🔄 Migrating UAE Leave Management data...\n');

  // 1. Departments
  console.log('📦 Departments...');
  const pgDepts = (await pg.query("SELECT DISTINCT department FROM employees WHERE department IS NOT NULL ORDER BY department")).rows;
  const existingDepts = PORTAL.prepare('SELECT name FROM departments').all().map(r => r.name);
  const insertDept = PORTAL.prepare('INSERT OR IGNORE INTO departments (name, description) VALUES (?, ?)');
  let deptCount = 0;
  for (const d of pgDepts) {
    if (!existingDepts.includes(d.department)) {
      insertDept.run(d.department, 'Imported from UAE Leave');
      deptCount++;
    }
  }
  console.log(`  → ${deptCount} departments imported`);

  // 2. Employees — map PG columns to Portal columns
  console.log('📦 Employees...');
  const pgEmps = (await pg.query("SELECT * FROM employees ORDER BY id")).rows;
  const existingEmps = PORTAL.prepare('SELECT employee_id FROM employees').all().map(r => r.employee_id);

  // Build dept name→id map for portal
  const portalDeptByName = {};
  PORTAL.prepare('SELECT id, name FROM departments').all().forEach(r => portalDeptByName[r.name] = r.id);
  const portalDesgByName = {};
  PORTAL.prepare('SELECT id, title FROM designations').all().forEach(r => portalDesgByName[r.title] = r.id);

  const insertEmp = PORTAL.prepare(`
    INSERT OR IGNORE INTO employees (employee_id, full_name, email, phone, department_id, designation_id, joining_date, is_active, basic_salary)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  let empCount = 0;
  for (const e of pgEmps) {
    if (existingEmps.includes(e.employee_id)) {
      console.log(`  ⏭ Skip ${e.employee_id} (${e.name}) — already exists`);
      continue;
    }
    const deptId = portalDeptByName[e.department] || null;
    const desgId = portalDesgByName[e.job_title] || null;
    const vals = [
      String(e.employee_id || ''),
      String(e.name || ''),
      e.email ? String(e.email) : null,
      null, // phone — not in PG
      deptId,
      desgId,
      e.joining_date ? new Date(e.joining_date).toISOString().split('T')[0] : null,
      e.basic_salary ? parseFloat(e.basic_salary) : null
    ];
    insertEmp.run(...vals);
    empCount++;
    console.log(`  → ${e.employee_id} (${e.name})`);
  }
  console.log(`  → ${empCount} employees imported`);

  // Build portal emp lookup by PG employee_id (code)
  const portalEmpByCode = {};
  PORTAL.prepare('SELECT id, employee_id FROM employees').all().forEach(r => portalEmpByCode[r.employee_id] = r.id);

  // 3. Leave Applications
  console.log('\n📦 Leave Applications...');
  const pgLeaves = (await pg.query("SELECT * FROM leave_applications ORDER BY id")).rows;
  const insertLeave = PORTAL.prepare(`
    INSERT INTO leave_applications (employee_id, leave_type_id, from_date, to_date, total_days, reason, status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  // Map leave type enum string to portal leave type id
  // Portal has: "Annual Leave"(1), "Sick Leave"(2), "Maternity Leave"(3)
  const ltMap = { 'annual': 1, 'sick': 2, 'maternity': 3, 'emergency': 4, 'compensatory': 5, 'unpaid': 6 };

  let leaveCount = 0;
  for (const l of pgLeaves) {
    // Find portal employee by matching PG employee_id code
    const pgEmp = pgEmps.find(e => e.id === l.employee_id);
    if (!pgEmp) { console.log(`  ⚠️ Skip leave ${l.id}: employee_id ${l.employee_id} not found in PG`); continue; }
    const empId = portalEmpByCode[pgEmp.employee_id] || null;
    if (!empId) { console.log(`  ⚠️ Skip leave ${l.id}: ${pgEmp.employee_id} (${pgEmp.name}) not in portal`); continue; }
    const ltId = ltMap[l.leave_type] || null;
    const fromDate = l.start_date ? new Date(l.start_date).toISOString().split('T')[0] : null;
    const toDate = l.end_date ? new Date(l.end_date).toISOString().split('T')[0] : null;
    insertLeave.run(empId, ltId, fromDate, toDate, l.days_count || 0, l.reason || '', l.status || 'pending');
    leaveCount++;
    console.log(`  → ${pgEmp.name}: ${l.leave_type} ${fromDate} to ${toDate} (${l.status})`);
  }
  console.log(`  → ${leaveCount} leave applications imported`);

  // 4. Final Settlements
  console.log('\n📦 Final Settlements...');
  const pgSettlements = (await pg.query("SELECT * FROM final_settlements ORDER BY id")).rows;
  const insertSettlement = PORTAL.prepare(`
    INSERT INTO settlements (employee_id, settlement_date, last_working_day, total_amount, leave_encashment, gratuity,
      other_dues, deductions, net_amount, notes, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let settleCount = 0;
  for (const s of pgSettlements) {
    const pgEmp = pgEmps.find(e => e.id === s.employee_id);
    if (!pgEmp) continue;
    const empId = portalEmpByCode[pgEmp.employee_id] || null;
    if (!empId) continue;
    const settleDate = s.settlement_date ? new Date(s.settlement_date).toISOString().split('T')[0] : null;
    const lastDay = s.last_working_day ? new Date(s.last_working_day).toISOString().split('T')[0] : null;
    insertSettlement.run(empId, settleDate, lastDay, s.total_amount, s.leave_encashment, s.gratuity_amount,
      s.other_deductions || 0, s.total_deductions || 0, s.net_payable, s.notes || '', s.status || 'pending');
    settleCount++;
    console.log(`  → ${pgEmp.name}: ${settleDate} net=${s.net_payable}`);
  }
  console.log(`  → ${settleCount} settlements imported`);

  await pg.end();
  PORTAL.close();

  console.log('\n✅ UAE Leave migration complete!');
  console.log(`  Departments: ${deptCount} new`);
  console.log(`  Employees: ${empCount} new`);
  console.log(`  Leave Applications: ${leaveCount}`);
  console.log(`  Settlements: ${settleCount}`);
}

migrate().catch(e => {
  console.error('❌ Migration failed:', e.message);
  console.error(e.stack);
  process.exit(1);
});
