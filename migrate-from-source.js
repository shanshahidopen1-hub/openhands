// Migration: SIM_DB (SQLite) + UAE Leave (PostgreSQL) → Portal (SQLite)
// Run from the Electron Portal directory: node migrate-from-source.js

const Database = require('better-sqlite3');
const path = require('path');

const PORTAL_DB = path.join(__dirname, 'data', 'portal.db');
const SIM_DB_PATH = '/home/ubuntu/Desktop/sim&propertymanagementApp/sim_management.db';

const SIM_DB = new Database(SIM_DB_PATH, { readonly: true });
const PORTAL = new Database(PORTAL_DB);

PORTAL.pragma('journal_mode = WAL');
PORTAL.pragma('foreign_keys = OFF'); // faster bulk insert

// Track ID mappings: source_id → portal_id
const maps = {
  departments: {},
  designations: {},
  employees: {},
  sim_types: {},
  sim_packages: {},
  sim_status: {},
  sim_current_status: {},
  sim_custody: {},
  sim_remarks: {},
  sim_system_data: {},
  pm_properties: {},
  pm_rooms: {},
  pm_companies: {},
  pm_categories: {},
  pm_ownerships: {},
  pm_property_statuses: {},
  pm_final_statuses: {},
  pm_utility_providers: {},
  pm_utility_ownerships: {},
  pm_additional_emirates: {},
};

function migrate() {
  console.log('🔄 Starting migration...\n');

  // ── 1. Departments ──
  console.log('📦 Migrating departments...');
  const simDepts = SIM_DB.prepare('SELECT * FROM master_departments ORDER BY name').all();
  const insertDept = PORTAL.prepare('INSERT OR IGNORE INTO departments (name, description) VALUES (?, ?)');
  simDepts.forEach(d => {
    const r = insertDept.run(d.name, `Imported from SIM app`);
    if (r.changes > 0) maps.departments[d.id] = r.lastInsertRowid;
  });
  console.log(`  → ${Object.keys(maps.departments).length} departments migrated`);

  // ── 2. Designations ──
  console.log('📦 Migrating designations...');
  const simDesgs = SIM_DB.prepare('SELECT * FROM master_designations ORDER BY name').all();
  const insertDesg = PORTAL.prepare('INSERT OR IGNORE INTO designations (title, description) VALUES (?, ?)');
  simDesgs.forEach(d => {
    const r = insertDesg.run(d.name, `Imported from SIM app`);
    if (r.changes > 0) maps.designations[d.id] = r.lastInsertRowid;
  });
  console.log(`  → ${Object.keys(maps.designations).length} designations migrated`);

  // ── 3. Employees ──
  console.log('📦 Migrating employees...');
  const simEmps = SIM_DB.prepare('SELECT * FROM master_employees ORDER BY id').all();
  const insertEmp = PORTAL.prepare(`
    INSERT OR IGNORE INTO employees (employee_id, full_name, email, phone, department_id, designation_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  simEmps.forEach(e => {
    const deptId = maps.departments[e.department_id] || null;
    const desgId = maps.designations[e.designation_id] || null;
    const r = insertEmp.run(e.employee_code || `SIM-${e.id}`, e.name, e.email || null, e.mobile || null, deptId, desgId);
    if (r.changes > 0) maps.employees[e.id] = r.lastInsertRowid;
  });
  console.log(`  → ${Object.keys(maps.employees).length} employees migrated`);

  // ── 4. SIM Master Data ──
  console.log('📦 Migrating SIM masters...');

  const migrateMaster = (srcTable, portalTable, nameCol, mapKey) => {
    const items = SIM_DB.prepare(`SELECT * FROM ${srcTable} ORDER BY name`).all();
    const insert = PORTAL.prepare(`INSERT OR IGNORE INTO ${portalTable} (name) VALUES (?)`);
    items.forEach(i => {
      const r = insert.run(i[nameCol]);
      if (r.changes > 0) maps[mapKey][i.id] = r.lastInsertRowid;
    });
    console.log(`  → ${srcTable}: ${Object.keys(maps[mapKey]).length} items`);
  };

  migrateMaster('master_types', 'sim_types', 'name', 'sim_types');
  migrateMaster('master_packages', 'sim_packages', 'name', 'sim_packages');
  migrateMaster('master_sim_status', 'sim_status', 'name', 'sim_status');
  migrateMaster('master_current_status', 'sim_current_status', 'name', 'sim_current_status');
  migrateMaster('master_custody', 'sim_custody', 'name', 'sim_custody');
  migrateMaster('master_remarks', 'sim_remarks', 'name', 'sim_remarks');
  migrateMaster('master_system_data', 'sim_current_status', 'name', 'sim_system_data');

  // ── 5. SIM Records ──
  console.log('📦 Migrating SIM records...');
  const simRecords = SIM_DB.prepare('SELECT * FROM sim_records ORDER BY id').all();
  const insertSim = PORTAL.prepare(`
    INSERT OR IGNORE INTO sim_records (sim_number, sim_type_id, sim_package_id, sim_status_id,
      current_status_id, custody_id, remarks_id, employee_id, assigned_date, notes,
      entry_date, system_data, issuance_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let simCount = 0;
  simRecords.forEach(r => {
    const portalEmpId = maps.employees[r.employee_id] || null;
    const simNum = r.account_number || `SIM-${r.id}`;
    const entry = insertSim.run(
      simNum,
      maps.sim_types[r.type_id] || null,
      maps.sim_packages[r.package_id] || null,
      maps.sim_status[r.sim_status_id] || null,
      maps.sim_current_status[r.current_status_id] || null,
      maps.sim_custody[r.custody_id] || null,
      maps.sim_remarks[r.remarks_id] || null,
      portalEmpId,
      r.issuance_date || null,
      r.notes || null,
      r.entry_date || null,
      null, // system_data_id → system_data text mapping (simplified)
      r.issuance_date || null
    );
    if (entry.changes > 0) { simCount++; maps.sim_records = maps.sim_records || {}; maps.sim_records[r.id] = entry.lastInsertRowid; }
  });
  console.log(`  → ${simCount} SIM records migrated`);

  // ── 6. SIM Transfers ──
  console.log('📦 Migrating SIM transfers...');
  const transfers = SIM_DB.prepare('SELECT * FROM sim_transfer_history ORDER BY id').all();
  const insertTransfer = PORTAL.prepare(`
    INSERT OR IGNORE INTO sim_transfers (sim_id, from_employee_id, to_employee_id, transfer_date, notes,
      new_designation, new_department, new_package)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let trCount = 0;
  transfers.forEach(t => {
    const simPortalId = maps.sim_records?.[t.sim_record_id] || null;
    if (!simPortalId) return;
    const entry = insertTransfer.run(
      simPortalId,
      maps.employees[t.from_employee_id] || null,
      maps.employees[t.to_employee_id] || null,
      t.transfer_date || null,
      t.notes || null,
      null, null, null
    );
    if (entry.changes > 0) trCount++;
  });
  console.log(`  → ${trCount} SIM transfers migrated`);

  // ── 7. Property Masters ──
  console.log('📦 Migrating Property masters...');
  const migratePmMaster = (srcTable, portalCol, mapKey) => {
    const items = SIM_DB.prepare(`SELECT * FROM ${srcTable} ORDER BY name`).all();
    items.forEach(i => {
      maps[mapKey][i.id] = i.name; // just store the name value, not a portal ID
    });
    console.log(`  → ${srcTable}: ${items.length} items (stored as text values)`);
  };

  migratePmMaster('pm_categories', 'category', 'pm_categories');
  migratePmMaster('pm_companies', 'company', 'pm_companies');
  migratePmMaster('pm_ownerships', 'ownership', 'pm_ownerships');
  migratePmMaster('pm_property_statuses', 'property_status', 'pm_property_statuses');
  migratePmMaster('pm_final_statuses', 'final_status', 'pm_final_statuses');
  migratePmMaster('pm_additional_emirates', 'emirates', 'pm_additional_emirates');
  migratePmMaster('pm_utility_providers', 'utility_provider', 'pm_utility_providers');
  migratePmMaster('pm_utility_ownerships', 'utility_ac_owner', 'pm_utility_ownerships');

  // ── 8. Properties ──
  console.log('📦 Migrating properties...');
  const simProps = SIM_DB.prepare('SELECT * FROM pm_properties ORDER BY id').all();
  const insertProp = PORTAL.prepare(`
    INSERT OR IGNORE INTO pm_properties (property_code, property_name, address, property_type, total_rooms, notes,
      emirates, category, company, ownership, property_start_date, contract_start_date, contract_end_date,
      contract_frequency, monthly_rent, contract_amount, annual_rent, security_deposit, space_per_room,
      utility_provider, utility_ac_owner, utility_ac_no, utility_deposit, property_status, final_status,
      real_estate_name, real_estate_contact, real_estate_email, real_estate_phone, registered_plot_no,
      camp_supervisor, attachment)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let propCount = 0;
  simProps.forEach(p => {
    const entry = insertProp.run(
      p.property_number, p.property_name, p.area_name || '', p.category || '',
      p.total_rooms, '', p.emirates || '', p.category || '', p.company_name || '',
      p.ownership || '', p.property_start_date, p.contract_start_date, p.contract_end_date,
      p.contract_frequency, p.monthly_rent, p.contract_amount, p.annual_rent,
      p.security_deposit, null, p.utility_provider || '', p.utility_account_ownership || '',
      p.utility_account_no || '', p.utility_deposit, p.property_status || '',
      p.final_status || '', p.realestate_name || '', p.realestate_contact_person || '',
      p.realestate_email || '', p.realestate_phone || '', p.registered_plot_number || '',
      null, p.attachment_path || ''
    );
    if (entry.changes > 0) {
      propCount++;
      maps.pm_properties[p.id] = entry.lastInsertRowid;
    }
  });
  console.log(`  → ${propCount} properties migrated`);

  // ── 9. Rooms ──
  console.log('📦 Migrating rooms...');
  const simRooms = SIM_DB.prepare('SELECT * FROM pm_rooms ORDER BY id').all();
  const insertRoom = PORTAL.prepare(`
    INSERT OR IGNORE INTO pm_rooms (property_id, room_number, room_type, monthly_rent, notes,
      room_name, capacity, status, length_m, width_m)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let roomCount = 0;
  simRooms.forEach(r => {
    const portalPropId = maps.pm_properties[r.property_id] || null;
    if (!portalPropId) return;
    const entry = insertRoom.run(
      portalPropId, r.room_number, null, 0, r.notes || '',
      r.room_name || '', r.capacity, r.status || '', r.length_m, r.width_m
    );
    if (entry.changes > 0) { roomCount++; maps.pm_rooms[r.id] = entry.lastInsertRowid; }
  });
  console.log(`  → ${roomCount} rooms migrated`);

  // ── 10. Room Allocations ──
  console.log('📦 Migrating room allocations...');
  const simAllocs = SIM_DB.prepare('SELECT * FROM pm_room_allocations ORDER BY id').all();
  const insertAlloc = PORTAL.prepare(`
    INSERT OR IGNORE INTO pm_room_allocations (room_id, employee_id, tenant_name, start_date, end_date,
      monthly_rent, deposit, emirates_id, id_expiry, passport_no, passport_expiry, visa_no, visa_expiry,
      mobile, email, nationality, company, designation, department, allocation_date, notes, attachments)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let allocCount = 0;
  simAllocs.forEach(a => {
    const portalRoomId = maps.pm_rooms[a.room_id] || null;
    if (!portalRoomId) return;
    const entry = insertAlloc.run(
      portalRoomId, null, a.person_name || '', a.allocation_date || null, a.release_date || null,
      a.monthly_rent || 0, 0, a.emirates_id || '', a.id_expiry_date,
      a.passport_number || '', a.passport_expiry, a.visa_number || '', a.visa_expiry,
      a.mobile || '', a.email || '', a.nationality || '', a.company_name || '',
      a.designation || '', a.department || '', a.allocation_date || '',
      a.notes || '', ''
    );
    if (entry.changes > 0) allocCount++;
  });
  console.log(`  → ${allocCount} allocations migrated`);

  // ── Done ──
  PORTAL.close();
  SIM_DB.close();
  console.log('\n✅ Migration complete!');
  console.log('📊 Summary:');
  console.log(`  Departments: ${Object.keys(maps.departments).length}`);
  console.log(`  Designations: ${Object.keys(maps.designations).length}`);
  console.log(`  Employees: ${Object.keys(maps.employees).length}`);
  console.log(`  SIM Records: ${Object.keys(maps.sim_records || {}).length}`);
  console.log(`  SIM Transfers: ${trCount}`);
  console.log(`  Properties: ${propCount}`);
  console.log(`  Rooms: ${roomCount}`);
  console.log(`  Allocations: ${allocCount}`);
}

try {
  migrate();
} catch (e) {
  console.error('❌ Migration failed:', e.message);
  console.error(e.stack);
  process.exit(1);
}
